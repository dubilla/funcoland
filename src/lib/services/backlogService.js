const { GAME_STATUSES, normalizeStatus } = require('../utils/gameStatus');
const isUpNext = game => normalizeStatus(game.status) === 'BACKLOG';
const compareId = (a, b) => a.id.localeCompare(b.id);
const compareDate = (a, b) => new Date(a).getTime() - new Date(b).getTime();

function legacyOrder(games) {
  return [...games].sort((a, b) => {
    const group = game => !game.queue ? 2 : game.queue.isDefault ? 0 : 1;
    const difference = group(a) - group(b);
    if (difference) return difference;
    if (a.queue && b.queue) {
      if (a.queue.id !== b.queue.id) {
        return compareDate(a.queue.createdAt, b.queue.createdAt) || compareId(a.queue, b.queue);
      }
      const position = (a.queuePosition ?? Infinity) - (b.queuePosition ?? Infinity);
      if (position) return position;
    }
    return compareDate(a.createdAt, b.createdAt) || compareId(a, b);
  });
}

function orderBacklog(games) {
  const eligible = games.filter(isUpNext);
  const positioned = eligible.filter(game => game.backlogPosition != null)
    .sort((a, b) => a.backlogPosition - b.backlogPosition || compareId(a, b));
  return [...positioned, ...legacyOrder(eligible.filter(game => game.backlogPosition == null))];
}

const backlogError = (message, status = 400) => Object.assign(new Error(message), { status });

// All position mutations, including deployment backfills, share this transaction boundary.
async function writeBacklog(prisma, userId, action) {
  if (!userId) throw backlogError('Not authenticated', 401);
  if (action.data?.status !== undefined && !GAME_STATUSES.includes(action.data.status)) {
    throw backlogError('Invalid game status');
  }
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async db => {
        const games = await db.userGame.findMany({
          where: { userId },
          include: { queue: true, tags: true },
        });
        const ordered = orderBacklog(games);
        const saveMissing = async () => {
          let position = Math.max(-1, ...ordered.map(game => game.backlogPosition ?? -1)) + 1;
          for (const game of ordered) {
            if (game.backlogPosition == null) {
              await db.userGame.update({
                where: { id: game.id, userId },
                data: { backlogPosition: position++ },
              });
            }
          }
          return position;
        };

        if (action.type === 'backfill') {
          const tags = games.flatMap(game => {
            const tag = game.queue && !game.queue.isDefault ? game.queue.name.trim().toLowerCase() : '';
            return tag && !game.tags.some(existing => existing.tag === tag)
              ? [{ userGameId: game.id, tag }] : [];
          });
          const counts = {
            positions: ordered.filter(game => game.backlogPosition == null).length,
            tags: tags.length,
          };
          if (action.write) {
            await saveMissing();
            if (tags.length) await db.userGameTag.createMany({ data: tags, skipDuplicates: true });
          }
          return counts;
        }

        if (action.type === 'create') {
          const data = { ...action.data, userId };
          if (data.queueId) {
            const queue = await db.gameQueue.findFirst({ where: { id: data.queueId, userId } });
            if (!queue) throw backlogError('Queue not found', 404);
          }
          const systemIds = data.systems?.create.map(system => system.systemId);
          if (systemIds?.length) {
            const count = await db.system.count({ where: { id: { in: systemIds }, userId } });
            if (count !== systemIds.length) throw backlogError('System not found', 404);
          }
          data.backlogPosition = isUpNext(data) ? await saveMissing() : null;
          return db.userGame.create({ data, include: action.include });
        }

        if (action.type === 'reorder') {
          const { id, anchorId, placement } = action;
          if (typeof id !== 'string' || typeof anchorId !== 'string' || id === anchorId || !['before', 'after'].includes(placement)) {
            throw backlogError('Choose two different games and before or after');
          }
          const moving = ordered.find(game => game.id === id);
          if (!moving || !ordered.some(game => game.id === anchorId)) {
            throw backlogError('Game not found in your backlog', 404);
          }
          const next = ordered.filter(game => game.id !== id);
          const anchorIndex = next.findIndex(game => game.id === anchorId);
          next.splice(anchorIndex + (placement === 'after' ? 1 : 0), 0, moving);
          for (const [position, game] of next.entries()) {
            await db.userGame.update({ where: { id: game.id, userId }, data: { backlogPosition: position } });
          }
          return true;
        }

        if (action.type === 'update') {
          const game = await db.userGame.findUnique({ where: { id: action.id, userId } });
          if (!game || game.userId !== userId) throw backlogError('Game not found', 404);
          if (action.expectedStatus !== undefined && game.status !== action.expectedStatus) {
            throw backlogError('Game status changed. Reload and try again.', 409);
          }
          const data = { ...action.data };
          delete data.backlogPosition;
          if (data.status && data.status !== game.status) {
            if (game.status === 'WISHLIST') {
              await db.userGameTag.createMany({
                data: [{ userGameId: game.id, tag: 'wishlist' }],
                skipDuplicates: true,
              });
            }
            if (!isUpNext({ status: data.status })) data.backlogPosition = null;
            else if (!isUpNext(game)) {
              data.backlogPosition = Math.min(0, ...ordered.map(item => item.backlogPosition ?? 0)) - 1;
            }
          }
          return db.userGame.update({ where: { id: action.id, userId }, data, ...(action.include && { include: action.include }) });
        }
        throw backlogError('Unknown backlog action');
      }, { isolationLevel: 'Serializable', timeout: 30000 });
    } catch (error) {
      if (error.code === 'P2034' && attempt < 3) continue;
      throw error;
    }
  }
}

module.exports = { isUpNext, legacyOrder, orderBacklog, writeBacklog };
