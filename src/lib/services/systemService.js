import prisma from '../db';

export function systemError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

export function validateIds(ids, label) {
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== ids.length) {
    throw systemError(`${label} must be a list of unique IDs`);
  }
  return ids;
}

export async function validateSystemOwnership(userId, systemIds, db = prisma) {
  validateIds(systemIds, 'System IDs');
  const count = await db.system.count({ where: { userId, id: { in: systemIds } } });
  if (count !== systemIds.length) {
    throw systemError('System not found', 404);
  }
}

function systemName(name) {
  if (typeof name !== 'string' || !name.trim()) {
    throw systemError('System name is required');
  }
  return name.trim();
}

export function getUserSystems(userId, db = prisma) {
  return db.system.findMany({ where: { userId }, orderBy: [{ position: 'asc' }, { name: 'asc' }] });
}

export async function createSystem(userId, name) {
  name = systemName(name);
  const last = await prisma.system.findFirst({ where: { userId }, orderBy: { position: 'desc' } });
  return prisma.system.create({ data: { userId, name, position: last ? last.position + 1 : 0 } });
}

export async function renameSystem(userId, id, name) {
  name = systemName(name);
  const system = await prisma.system.findFirst({ where: { id, userId } });
  if (!system) throw systemError('System not found', 404);
  return prisma.system.update({ where: { id, userId }, data: { name } });
}

export async function removeSystem(userId, id) {
  const system = await prisma.system.findFirst({ where: { id, userId } });
  if (!system) throw systemError('System not found', 404);
  await prisma.system.delete({ where: { id, userId } });
}

export async function reorderSystems(userId, systemIds) {
  validateIds(systemIds, 'System IDs');
  return prisma.$transaction(async db => {
    const systems = await getUserSystems(userId, db);
    if (systems.length !== systemIds.length || systems.some(system => !systemIds.includes(system.id))) {
      throw systemError('Provide all of your systems exactly once');
    }
    for (const [position, id] of systemIds.entries()) {
      await db.system.update({ where: { id, userId }, data: { position } });
    }
    return getUserSystems(userId, db);
  });
}

export async function setGameSystems(userId, userGameIds, systemIds) {
  validateIds(userGameIds, 'Game IDs');
  validateIds(systemIds, 'System IDs');
  if (!userGameIds.length) throw systemError('Select at least one game');
  return prisma.$transaction(async db => {
    await validateSystemOwnership(userId, systemIds, db);
    const count = await db.userGame.count({ where: { userId, id: { in: userGameIds } } });
    if (count !== userGameIds.length) throw systemError('Game not found', 404);
    await db.userGameSystem.deleteMany({ where: { userGameId: { in: userGameIds } } });
    if (systemIds.length) {
      await db.userGameSystem.createMany({
        data: userGameIds.flatMap(userGameId => systemIds.map(systemId => ({ userGameId, systemId }))),
      });
    }
    return db.userGame.findMany({
      where: { userId, id: { in: userGameIds } },
      include: { game: true, queue: true, tags: true, systems: { include: { system: true } } },
    });
  });
}
