/** @jest-environment node */
import { randomUUID } from 'node:crypto';
import { PUT } from '../route';
import { createMockRequest, mockAuthenticatedSession, mockUnauthenticatedSession } from '@/lib/test/apiTestUtils';
import { resetPrismaMocks } from '@/lib/test/prismaTestUtils';
import prisma from '@/lib/db';

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/db', () => require('@/lib/test/prismaTestUtils').createMockPrisma());

let user, userGameIds, systemIds;
beforeEach(() => {
  resetPrismaMocks(prisma);
  user = { id: randomUUID(), email: 'test@example.com' };
  userGameIds = [randomUUID(), randomUUID()];
  systemIds = [randomUUID(), randomUUID()];
  mockAuthenticatedSession(user);
  prisma.system.count.mockResolvedValue(systemIds.length);
  prisma.userGame.count.mockResolvedValue(userGameIds.length);
  prisma.userGame.findMany.mockResolvedValue([]);
});
const request = body => createMockRequest('PUT', { body });

it('requires authentication', async () => {
  mockUnauthenticatedSession();
  expect((await PUT(request({ userGameIds, systemIds }))).status).toBe(401);
});

it('replaces systems on several games atomically', async () => {
  const userGames = userGameIds.map(id => ({ id, systems: systemIds.map(systemId => ({ systemId })) }));
  prisma.userGame.findMany.mockResolvedValue(userGames);
  const response = await PUT(request({ userGameIds, systemIds }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ userGames });
  expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  expect(prisma.userGameSystem.deleteMany).toHaveBeenCalledWith({ where: { userGameId: { in: userGameIds } } });
  expect(prisma.userGameSystem.createMany).toHaveBeenCalledWith({ data: userGameIds.flatMap(userGameId => systemIds.map(systemId => ({ userGameId, systemId }))) });
  expect(prisma.system.count).toHaveBeenCalledWith({ where: { userId: user.id, id: { in: systemIds } } });
  expect(prisma.userGame.count).toHaveBeenCalledWith({ where: { userId: user.id, id: { in: userGameIds } } });
});

it('allows clearing every assignment', async () => {
  prisma.system.count.mockResolvedValue(0);
  const response = await PUT(request({ userGameIds, systemIds: [] }));
  expect(response.status).toBe(200);
  expect(prisma.userGameSystem.deleteMany).toHaveBeenCalledTimes(1);
  expect(prisma.userGameSystem.createMany).not.toHaveBeenCalled();
});

it.each(['system', 'game'])('rejects a foreign %s among valid IDs before changing any assignments', async model => {
  if (model === 'system') prisma.system.count.mockResolvedValue(1);
  else prisma.userGame.count.mockResolvedValue(1);
  const response = await PUT(request({ userGameIds, systemIds }));
  expect(response.status).toBe(404);
  expect(prisma.userGameSystem.deleteMany).not.toHaveBeenCalled();
  expect(prisma.userGameSystem.createMany).not.toHaveBeenCalled();
});

it.each([
  [{ userGameIds: [], systemIds: [] }],
  [{ userGameIds: 'invalid', systemIds: [] }],
  [{ userGameIds: [null], systemIds: [] }],
  [{ userGameIds: [randomUUID()], systemIds: 'invalid' }],
])('rejects malformed input without writes', async body => {
  expect((await PUT(request(body))).status).toBe(400);
  expect(prisma.userGameSystem.deleteMany).not.toHaveBeenCalled();
});

it('rejects duplicate IDs', async () => {
  expect((await PUT(request({ userGameIds, systemIds: [systemIds[0], systemIds[0]] }))).status).toBe(400);
  expect(prisma.userGameSystem.deleteMany).not.toHaveBeenCalled();
});
