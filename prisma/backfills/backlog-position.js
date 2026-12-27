const { PrismaClient } = require('@prisma/client');
const { writeBacklog } = require('../../src/lib/services/backlogService');

async function backfill(prisma, { write = false, log = console.log } = {}) {
  const users = await prisma.user.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
  for (const user of users) {
    const counts = await writeBacklog(prisma, user.id, { type: 'backfill', write });
    log(`${write ? 'WRITE' : 'DRY RUN'} user=${user.id} positions=${counts.positions} tags=${counts.tags}`);
  }
}

if (require.main === module) {
  const flags = process.argv.slice(2);
  if (flags.some(flag => flag !== '--write')) {
    console.error('Usage: node prisma/backfills/backlog-position.js [--write]');
    process.exitCode = 1;
  } else {
    const prisma = new PrismaClient();
    backfill(prisma, { write: flags.includes('--write') })
      .catch(error => { console.error(error); process.exitCode = 1; })
      .finally(() => prisma.$disconnect());
  }
}

module.exports = { backfill };
