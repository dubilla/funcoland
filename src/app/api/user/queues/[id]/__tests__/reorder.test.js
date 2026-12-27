/** @jest-environment node */
import { randomUUID } from 'node:crypto';
import { PATCH } from '../route';
import { reorderQueueGames } from '@/lib/services/gameService';
import { createMockRequest, mockAuthenticatedSession } from '@/lib/test/apiTestUtils';
import { createMockPrisma, resetPrismaMocks } from '@/lib/test/prismaTestUtils';
import prisma from '@/lib/db';

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/db', () => require('@/lib/test/prismaTestUtils').createMockPrisma());
jest.mock('@/lib/api/igdb', () => ({}));
jest.mock('@/lib/api/hltb', () => ({}));

let user, queueId, games, db;
beforeEach(() => {
  resetPrismaMocks(prisma);
  user = { id: randomUUID() };
  queueId = randomUUID();
  games = Array.from({ length: 2 }, () => ({ id: randomUUID(), userId: user.id, queueId }));
  mockAuthenticatedSession(user);
  prisma.gameQueue.findUnique.mockResolvedValue({ id: queueId, userId: user.id });
  db = createMockPrisma();
  db.gameQueue.findFirst.mockResolvedValue({ id: queueId, userId: user.id });
  db.userGame.count.mockImplementation(async ({ where }) => games.filter(game =>
    where.id.in.includes(game.id) && game.userId === where.userId && game.queueId === where.queueId
  ).length);
  prisma.$transaction.mockImplementation(callback => callback(db));
});

it.each(['foreign user', 'other queue', 'no queue'])('rejects a mixed reorder with a game belonging to %s before any writes', async kind => {
  if (kind === 'foreign user') games[1].userId = randomUUID();
  else games[1].queueId = kind === 'no queue' ? null : randomUUID();
  const gameOrders = games.map((game, position) => ({ id: game.id, position }));
  const response = await PATCH(createMockRequest('PATCH', { body: { gameOrders, name: 'Changed' } }), { params: { id: queueId } });
  expect(response.status).toBe(400);
  expect(db.userGame.count).toHaveBeenCalledWith({ where: { id: { in: games.map(game => game.id) }, userId: user.id, queueId } });
  expect(db.userGame.update).not.toHaveBeenCalled();
  expect(prisma.userGame.update).not.toHaveBeenCalled();
  expect(prisma.gameQueue.update).not.toHaveBeenCalled();
});

it('reorders owned queue games within one transaction using scoped updates', async () => {
  const gameOrders = games.map((game, index) => ({ id: game.id, position: games.length - index - 1 }));
  const response = await PATCH(createMockRequest('PATCH', { body: { gameOrders } }), { params: { id: queueId } });
  expect(response.status).toBe(200);
  expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  expect(db.userGame.update).toHaveBeenCalledTimes(games.length);
  for (const { id, position } of gameOrders) {
    expect(db.userGame.update).toHaveBeenCalledWith({ where: { id, userId: user.id, queueId }, data: { queuePosition: position } });
  }
  expect(prisma.userGame.update).not.toHaveBeenCalled();
});

it('rejects an unowned queue even when called directly', async () => {
  db.gameQueue.findFirst.mockResolvedValue(null);
  await expect(reorderQueueGames(user.id, queueId, [])).rejects.toMatchObject({ status: 404 });
  expect(db.userGame.update).not.toHaveBeenCalled();
});

it.each([null, {}, [{ position: 0 }], [{ id: randomUUID(), position: -1 }]])('rejects malformed orders without updates', async gameOrders => {
  const response = await PATCH(createMockRequest('PATCH', { body: { gameOrders } }), { params: { id: queueId } });
  expect(response.status).toBe(400);
  expect(db.userGame.update).not.toHaveBeenCalled();
});

it('rejects duplicate game IDs without updates', async () => {
  await expect(reorderQueueGames(user.id, queueId, [
    { id: games[0].id, position: 0 }, { id: games[0].id, position: 1 },
  ])).rejects.toMatchObject({ status: 400 });
  expect(db.userGame.update).not.toHaveBeenCalled();
});
