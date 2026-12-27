/** @jest-environment node */
import { randomUUID } from 'node:crypto';
import { GET, POST } from '../route';
import { createMockRequest, mockAuthenticatedSession } from '@/lib/test/apiTestUtils';
import { resetPrismaMocks } from '@/lib/test/prismaTestUtils';
import prisma from '@/lib/db';

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/db', () => require('@/lib/test/prismaTestUtils').createMockPrisma());
jest.mock('@/lib/api/igdb', () => ({}));
jest.mock('@/lib/api/hltb', () => ({}));

let user, gameId;
beforeEach(() => {
  resetPrismaMocks(prisma);
  prisma.userGame.findMany.mockResolvedValue([]);
  user = { id: randomUUID() };
  gameId = randomUUID();
  mockAuthenticatedSession(user);
});

it('rejects adding to another user’s queue without writing', async () => {
  const queueId = randomUUID();
  prisma.gameQueue.findFirst.mockResolvedValue(null);
  const response = await POST(createMockRequest('POST', { body: { gameId, queueId } }));
  expect(response.status).toBe(404);
  expect(prisma.gameQueue.findFirst).toHaveBeenCalledWith({ where: { id: queueId, userId: user.id } });
  expect(prisma.userGame.create).not.toHaveBeenCalled();
  expect(prisma.userGame.update).not.toHaveBeenCalled();
});

it.each(['WISHLIST', 'INVALID', 'toString', null, 1])('rejects invalid status %s without writing', async status => {
  const response = await POST(createMockRequest('POST', { body: { gameId, status } }));
  expect(response.status).toBe(400);
  expect(prisma.userGame.create).not.toHaveBeenCalled();
  expect(prisma.userGame.update).not.toHaveBeenCalled();
});

it('returns the existing completed entry without changing any library data', async () => {
  const existing = {
    id: randomUUID(), userId: user.id, gameId, status: 'COMPLETED',
    progressPercent: 100, queueId: randomUUID(), queuePosition: 3,
    completedAt: new Date(), systems: [{ systemId: randomUUID() }],
  };
  const saved = structuredClone(existing);
  const queueId = randomUUID();
  prisma.gameQueue.findFirst.mockResolvedValue({ id: queueId, userId: user.id });
  prisma.system.count.mockResolvedValue(0);
  prisma.userGame.findUnique.mockResolvedValue(existing);
  const response = await POST(createMockRequest('POST', { body: { gameId, queueId, systemIds: [] } }));
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: 'Game is already in your library', userGameId: existing.id });
  expect(prisma.userGame.findUnique).toHaveBeenCalledWith({ where: { userId_gameId: { userId: user.id, gameId } } });
  expect(existing).toEqual(saved);
  expect(prisma.userGame.create).not.toHaveBeenCalled();
  expect(prisma.userGame.update).not.toHaveBeenCalled();
});

it('returns a conflict if a concurrent add creates the entry first', async () => {
  const userGameId = randomUUID();
  prisma.userGame.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: userGameId });
  prisma.userGame.create.mockRejectedValue({ code: 'P2002' });
  const response = await POST(createMockRequest('POST', { body: { gameId } }));
  expect(response.status).toBe(409);
  expect((await response.json()).userGameId).toBe(userGameId);
  expect(prisma.userGame.update).not.toHaveBeenCalled();
});

it('rejects unsupported status filters before querying the database', async () => {
  const response = await GET(createMockRequest('GET', { searchParams: { status: 'WISHLIST' } }));
  expect(response.status).toBe(400);
  expect(prisma.userGame.findMany).not.toHaveBeenCalled();
});

it('queries backlog without naming any legacy status and combines no-system filtering', async () => {
  const response = await GET(createMockRequest('GET', { searchParams: { status: 'BACKLOG', system: 'none' } }));
  expect(response.status).toBe(200);
  expect(prisma.userGame.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId: user.id, status: { notIn: ['CURRENTLY_PLAYING', 'COMPLETED', 'ABANDONED'] }, systems: { none: {} } },
  }));
});
