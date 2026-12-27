const { PrismaClient } = require('@prisma/client');

async function backfillUser(prisma, userId, { write = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async db => {
        const games = await db.userGame.findMany({
          where: { userId, status: 'WISHLIST' },
          include: { tags: true },
        });
        const tags = games
          .filter(game => !game.tags.some(tag => tag.tag === 'wishlist'))
          .map(game => ({ userGameId: game.id, tag: 'wishlist' }));
        if (write) {
          if (tags.length) await db.userGameTag.createMany({ data: tags, skipDuplicates: true });
          for (const game of games) {
            await db.userGame.update({
              where: { id: game.id, userId },
              data: { status: 'BACKLOG' },
            });
          }
        }
        return { games: games.length, tags: tags.length };
      }, { isolationLevel: 'Serializable', timeout: 30000 });
    } catch (error) {
      if (error.code === 'P2034' && attempt < 3) continue;
      throw error;
    }
  }
}

async function backfill(prisma, { write = false, log = console.log } = {}) {
  const users = await prisma.user.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
  for (const user of users) {
    const counts = await backfillUser(prisma, user.id, { write });
    log(`${write ? 'WRITE' : 'DRY RUN'} user=${user.id} games=${counts.games} tags=${counts.tags}`);
  }
}

if (require.main === module) {
  const flags = process.argv.slice(2);
  if (flags.some(flag => flag !== '--write')) {
    console.error('Usage: node prisma/backfills/wishlist.js [--write]');
    process.exitCode = 1;
  } else {
    const prisma = new PrismaClient();
    backfill(prisma, { write: flags.includes('--write') })
      .catch(error => { console.error(error); process.exitCode = 1; })
      .finally(() => prisma.$disconnect());
  }
}

module.exports = { backfill, backfillUser };
