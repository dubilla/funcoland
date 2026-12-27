/** @jest-environment node */
import { randomUUID } from 'node:crypto';
import { GET, POST, PATCH } from '../route';
import { PATCH as rename, DELETE } from '../[id]/route';
import { createMockRequest, mockAuthenticatedSession, mockUnauthenticatedSession } from '@/lib/test/apiTestUtils';
import { resetPrismaMocks } from '@/lib/test/prismaTestUtils';
import prisma from '@/lib/db';

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/db', () => require('@/lib/test/prismaTestUtils').createMockPrisma());

let user, system, otherSystem;
beforeEach(() => {
  resetPrismaMocks(prisma);
  user = { id: randomUUID(), email: 'test@example.com' };
  system = { id: randomUUID(), userId: user.id, name: 'Steam Deck', position: 0 };
  otherSystem = { ...system, id: randomUUID(), name: 'Switch', position: 1 };
  mockAuthenticatedSession(user);
});

it.each([
  ['GET', GET], ['POST', POST], ['PATCH', PATCH], ['PATCH', rename], ['DELETE', DELETE],
])('%s requires authentication', async (method, handler) => {
  mockUnauthenticatedSession();
  expect((await handler(createMockRequest(method, { body: {} }), { params: { id: system.id } })).status).toBe(401);
});

it('lists only the signed-in user’s systems in their saved order', async () => {
  prisma.system.findMany.mockResolvedValue([system, otherSystem]);
  const response = await GET();
  expect(await response.json()).toEqual({ systems: [system, otherSystem] });
  expect(prisma.system.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: user.id } }));
});

it('creates free-form names after the last system', async () => {
  prisma.system.findFirst.mockResolvedValue({ ...otherSystem, position: 4 });
  prisma.system.create.mockResolvedValue({ ...system, position: 5 });
  const response = await POST(createMockRequest('POST', { body: { name: ' Steam Deck ' } }));
  expect(response.status).toBe(201);
  expect(prisma.system.create).toHaveBeenCalledWith({ data: { userId: user.id, name: system.name, position: 5 } });
});

it('rejects blank system names without a write', async () => {
  expect((await POST(createMockRequest('POST', { body: { name: '  ' } }))).status).toBe(400);
  expect(prisma.system.create).not.toHaveBeenCalled();
});

it('reports duplicate names as a conflict', async () => {
  prisma.system.create.mockRejectedValue({ code: 'P2002' });
  expect((await POST(createMockRequest('POST', { body: { name: system.name } }))).status).toBe(409);
});

it('renames an owned system', async () => {
  prisma.system.findFirst.mockResolvedValue(system);
  prisma.system.update.mockResolvedValue({ ...system, name: 'Living room PS5' });
  const response = await rename(createMockRequest('PATCH', { body: { name: 'Living room PS5' } }), { params: { id: system.id } });
  expect(response.status).toBe(200);
  expect((await response.json()).system.name).toBe('Living room PS5');
});

it.each([['rename', rename, 'PATCH'], ['delete', DELETE, 'DELETE']])('rejects %s of another user’s system', async (_, handler, method) => {
  prisma.system.findFirst.mockResolvedValue(null);
  const response = await handler(createMockRequest(method, { body: { name: 'Renamed' } }), { params: { id: system.id } });
  expect(response.status).toBe(404);
  expect(prisma.system.findFirst).toHaveBeenCalledWith({ where: { id: system.id, userId: user.id } });
  expect(prisma.system.update).not.toHaveBeenCalled();
  expect(prisma.system.delete).not.toHaveBeenCalled();
});

it('deletes an owned system without deleting any games', async () => {
  prisma.system.findFirst.mockResolvedValue(system);
  const response = await DELETE(createMockRequest('DELETE'), { params: { id: system.id } });
  expect(response.status).toBe(200);
  expect(prisma.system.delete).toHaveBeenCalledWith({ where: { id: system.id, userId: user.id } });
  expect(prisma.userGame.delete).not.toHaveBeenCalled();
  expect(prisma.game.delete).not.toHaveBeenCalled();
});

it('reorders every owned system in one transaction', async () => {
  prisma.system.findMany.mockResolvedValueOnce([system, otherSystem]).mockResolvedValueOnce([
    { ...otherSystem, position: 0 }, { ...system, position: 1 },
  ]);
  const response = await PATCH(createMockRequest('PATCH', { body: { systemIds: [otherSystem.id, system.id] } }));
  expect(response.status).toBe(200);
  expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  expect(prisma.system.update).toHaveBeenCalledWith({ where: { id: otherSystem.id, userId: user.id }, data: { position: 0 } });
});

it('rejects a mixed ownership reorder before changing positions', async () => {
  prisma.system.findMany.mockResolvedValue([system, otherSystem]);
  const response = await PATCH(createMockRequest('PATCH', { body: { systemIds: [system.id, randomUUID()] } }));
  expect(response.status).toBe(400);
  expect(prisma.system.update).not.toHaveBeenCalled();
});
