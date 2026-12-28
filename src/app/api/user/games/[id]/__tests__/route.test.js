/**
 * @jest-environment node
 */
import { PATCH } from '../route';
import { randomUUID } from 'crypto';
import {
  createMockRequest,
  mockAuthenticatedSession,
  mockUnauthenticatedSession,
  expectErrorResponse,
} from '@/lib/test/apiTestUtils';
import { resetPrismaMocks } from '@/lib/test/prismaTestUtils';
import prisma from '@/lib/db';

jest.mock('next-auth', () => ({
  getServerSession: jest.fn(),
}));

jest.mock('@/lib/db', () => require('@/lib/test/prismaTestUtils').createMockPrisma());

jest.mock('@/lib/services/gameService', () => ({
  updateGameProgress: jest.fn(),
  transitionUserGameState: jest.fn(),
  isValidTransition: jest.fn(() => true),
  getValidTransitions: jest.fn(() => []),
}));

const mockUser = { id: 'user1', email: 'test@example.com' };

beforeEach(() => {
  jest.clearAllMocks();
  resetPrismaMocks(prisma);
});

describe('PATCH /api/user/games/[id] — legacy wishlist games', () => {
  it.each(['BACKLOG', 'CURRENTLY_PLAYING'])(
    'preserves the wishlist tag when saving status %s',
    async status => {
      const userId = randomUUID();
      const id = randomUUID();
      const legacyGame = { id, userId, status: 'WISHLIST', backlogPosition: 7 };
      mockAuthenticatedSession({ ...mockUser, id: userId });
      prisma.userGame.findUnique
        .mockResolvedValueOnce(legacyGame)
        .mockResolvedValueOnce(legacyGame)
        .mockResolvedValueOnce({
          ...legacyGame, status, tags: [{ tag: 'wishlist' }],
        });
      prisma.userGame.findMany.mockResolvedValue([legacyGame]);

      const response = await PATCH(createMockRequest('PATCH', {
        body: { status, progressPercent: 10 },
      }), { params: { id } });

      expect(response.status).toBe(200);
      expect((await response.json()).userGame.tags).toEqual([{ tag: 'wishlist' }]);
      expect(prisma.userGameTag.createMany).toHaveBeenCalledWith({
        data: [{ userGameId: id, tag: 'wishlist' }], skipDuplicates: true,
      });
      expect(prisma.userGame.update).toHaveBeenCalledWith({
        where: { id, userId },
        data: expect.objectContaining({ status, progressPercent: 10 }),
      });
      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: 'Serializable', timeout: 30000,
      });
    }
  );
});

it('returns 401 when not authenticated', async () => {
  mockUnauthenticatedSession();
  const response = await PATCH(createMockRequest('PATCH', {
    body: { progressPercent: 10 },
  }), { params: { id: randomUUID() } });
  await expectErrorResponse(response, 401, 'Not authenticated');
});
