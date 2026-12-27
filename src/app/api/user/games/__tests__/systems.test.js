/** @jest-environment node */
import { randomUUID } from 'node:crypto';
import { POST, GET } from '../route';
import { PATCH, GET as getGame } from '../[id]/route';
import { createMockRequest, mockAuthenticatedSession } from '@/lib/test/apiTestUtils';
import { resetPrismaMocks } from '@/lib/test/prismaTestUtils';
import prisma from '@/lib/db';

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/db', () => require('@/lib/test/prismaTestUtils').createMockPrisma());
jest.mock('@/lib/api/igdb', () => ({}));
jest.mock('@/lib/api/hltb', () => ({}));

let user, game, systemIds;
beforeEach(() => {
  resetPrismaMocks(prisma);
  prisma.userGame.findMany.mockResolvedValue([]);
  user = { id: randomUUID(), email: 'test@example.com' };
  game = { id: randomUUID(), gameId: randomUUID(), userId: user.id, status: 'BACKLOG' };
  systemIds = [randomUUID()];
  mockAuthenticatedSession(user);
  prisma.system.count.mockResolvedValue(1);
});

it('adds a game with selected systems', async () => {
  prisma.userGame.create.mockResolvedValue({ ...game, systems: [{ systemId: systemIds[0] }] });
  const response = await POST(createMockRequest('POST', { body: { gameId: game.gameId, systemIds } }));
  expect(response.status).toBe(200);
  expect(prisma.userGame.create).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ userId: user.id, systems: { create: [{ systemId: systemIds[0] }] } }),
  }));
});

it('rejects foreign systems when adding a game before any write', async () => {
  prisma.system.count.mockResolvedValue(0);
  const response = await POST(createMockRequest('POST', { body: { gameId: game.gameId, systemIds } }));
  expect(response.status).toBe(404);
  expect(prisma.userGame.create).not.toHaveBeenCalled();
  expect(prisma.userGame.update).not.toHaveBeenCalled();
});

it('adds a game with no systems', async () => {
  prisma.system.count.mockResolvedValue(0);
  prisma.userGame.create.mockResolvedValue({ ...game, systems: [] });
  const response = await POST(createMockRequest('POST', { body: { gameId: game.gameId, systemIds: [] } }));
  expect(response.status).toBe(200);
  expect(prisma.userGame.create).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ systems: { create: [] } }),
  }));
});

it('updates selected systems alongside a status transition and other fields', async () => {
  prisma.userGame.findUnique.mockResolvedValue(game);
  const response = await PATCH(createMockRequest('PATCH', { body: { systemIds, status: 'CURRENTLY_PLAYING', customMainTime: 60 } }), { params: { id: game.id } });
  expect(response.status).toBe(200);
  expect(prisma.userGame.update).toHaveBeenCalledTimes(1);
  expect(prisma.userGame.update).toHaveBeenCalledWith({
    where: { id: game.id, userId: user.id },
    data: expect.objectContaining({
      status: 'CURRENTLY_PLAYING', customMainTime: 60, startedAt: expect.any(Date),
      systems: { deleteMany: {}, create: [{ systemId: systemIds[0] }] },
    }),
  });
});

it('rejects foreign systems when editing before any other requested changes', async () => {
  prisma.userGame.findUnique.mockResolvedValue(game);
  prisma.system.count.mockResolvedValue(0);
  const response = await PATCH(createMockRequest('PATCH', { body: { systemIds, status: 'CURRENTLY_PLAYING' } }), { params: { id: game.id } });
  expect(response.status).toBe(404);
  expect(prisma.userGame.update).not.toHaveBeenCalled();
});

it('rejects editing a foreign game before changing systems', async () => {
  prisma.userGame.findUnique.mockResolvedValue({ ...game, userId: randomUUID() });
  const response = await PATCH(createMockRequest('PATCH', { body: { systemIds } }), { params: { id: game.id } });
  expect(response.status).toBe(403);
  expect(prisma.userGame.update).not.toHaveBeenCalled();
  expect(prisma.system.count).not.toHaveBeenCalled();
});

it('clears systems when editing', async () => {
  prisma.userGame.findUnique.mockResolvedValue(game);
  prisma.system.count.mockResolvedValue(0);
  const response = await PATCH(createMockRequest('PATCH', { body: { systemIds: [] } }), { params: { id: game.id } });
  expect(response.status).toBe(200);
  expect(prisma.userGame.update).toHaveBeenCalledWith({ where: { id: game.id }, data: { systems: { deleteMany: {}, create: [] } } });
});

it('leaves systems untouched when the field is omitted', async () => {
  prisma.userGame.findUnique.mockResolvedValue(game);
  const response = await PATCH(createMockRequest('PATCH', { body: { progressPercent: 10 } }), { params: { id: game.id } });
  expect(response.status).toBe(200);
  expect(prisma.userGame.update).toHaveBeenCalledWith({ where: { id: game.id }, data: { progressPercent: 10 } });
});

it('returns saved badges on both collection and detail reloads', async () => {
  const saved = { ...game, systems: [{ systemId: systemIds[0], system: { id: systemIds[0], name: 'Steam Deck', position: 0 } }] };
  prisma.userGame.findMany.mockResolvedValue([saved]);
  prisma.userGame.findUnique.mockResolvedValue(saved);
  const listResponse = await GET(createMockRequest('GET'));
  const detailResponse = await getGame(createMockRequest('GET'), { params: { id: game.id } });
  expect((await listResponse.json()).userGames[0].systems).toEqual(saved.systems);
  expect((await detailResponse.json()).userGame.systems).toEqual(saved.systems);
  expect(prisma.userGame.findMany).toHaveBeenCalledWith(expect.objectContaining({ include: expect.objectContaining({ systems: { include: { system: true } } }) }));
  expect(prisma.userGame.findUnique).toHaveBeenCalledWith(expect.objectContaining({ include: expect.objectContaining({ systems: { include: { system: true } } }) }));
});
