/** @jest-environment node */
const { randomUUID } = require('crypto');
const { backfill, backfillUser } = require('../wishlist');

const game = (userId, overrides = {}) => ({
  id: randomUUID(), userId, status: 'WISHLIST', backlogPosition: null,
  queueId: randomUUID(), queuePosition: 7, tags: [], ...overrides,
});

function client(initialGames, users = [...new Set(initialGames.map(row => row.userId))]) {
  const games = structuredClone(initialGames);
  const db = {
    user: { findMany: jest.fn(async () => users.map(id => ({ id }))) },
    userGame: {
      findMany: jest.fn(async ({ where }) => structuredClone(games.filter(
        row => row.userId === where.userId && row.status === where.status
      ))),
      update: jest.fn(async ({ where, data }) => {
        const row = games.find(item => item.id === where.id && item.userId === where.userId);
        if (!row) throw new Error('Record not found');
        Object.assign(row, data);
        return structuredClone(row);
      }),
    },
    userGameTag: {
      createMany: jest.fn(async ({ data }) => {
        for (const tag of data) {
          const row = games.find(item => item.id === tag.userGameId);
          if (!row.tags.some(existing => existing.tag === tag.tag)) row.tags.push({ ...tag });
        }
      }),
    },
  };
  db.$transaction = jest.fn(async callback => {
    const before = structuredClone(games);
    try {
      return await callback(db);
    } catch (error) {
      games.splice(0, games.length, ...before);
      throw error;
    }
  });
  return { db, games };
}

describe('wishlist backfill', () => {
  it('defaults to dry run and reports each user without writing', async () => {
    const users = [randomUUID(), randomUUID(), randomUUID()];
    const { db, games } = client([
      game(users[0]),
      game(users[1], { tags: [{ tag: 'wishlist' }] }),
    ], users);
    const before = structuredClone(games);
    const log = jest.fn();
    await backfill(db, { log });
    expect(games).toEqual(before);
    expect(db.userGame.update).not.toHaveBeenCalled();
    expect(db.userGameTag.createMany).not.toHaveBeenCalled();
    expect(log.mock.calls).toEqual([
      [`DRY RUN user=${users[0]} games=1 tags=1`],
      [`DRY RUN user=${users[1]} games=1 tags=0`],
      [`DRY RUN user=${users[2]} games=0 tags=0`],
    ]);
    expect(db.user.findMany).toHaveBeenCalledWith({ select: { id: true }, orderBy: { id: 'asc' } });
  });

  it('tags and converts only wishlist games for all users, preserves positions, and runs twice safely', async () => {
    const users = [randomUUID(), randomUUID()];
    const rows = [
      game(users[0], { backlogPosition: 42, tags: [{ tag: 'rpg' }] }),
      game(users[0], { backlogPosition: -5, tags: [{ tag: 'wishlist' }] }),
      game(users[1]),
      ...['BACKLOG', 'CURRENTLY_PLAYING', 'COMPLETED', 'ABANDONED'].map(status =>
        game(users[0], { status, backlogPosition: 8 })
      ),
    ];
    const { db, games } = client(rows);
    const log = jest.fn();
    await backfill(db, { write: true, log });
    for (const [index, row] of rows.entries()) {
      expect(games[index]).toEqual(index < 3 ? {
        ...row, status: 'BACKLOG', tags: row.tags.some(tag => tag.tag === 'wishlist')
          ? row.tags : [...row.tags, { userGameId: row.id, tag: 'wishlist' }],
      } : row);
    }
    expect(db.$transaction).toHaveBeenCalledTimes(users.length);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'Serializable', timeout: 30000,
    });
    const afterFirstRun = structuredClone(games);
    db.userGame.update.mockClear();
    db.userGameTag.createMany.mockClear();
    await backfill(db, { write: true, log });
    expect(games).toEqual(afterFirstRun);
    expect(db.userGame.update).not.toHaveBeenCalled();
    expect(db.userGameTag.createMany).not.toHaveBeenCalled();
    for (const userId of users) expect(log).toHaveBeenCalledWith(`WRITE user=${userId} games=0 tags=0`);
  });

  it('rolls back tags and statuses for a user when a write fails', async () => {
    const userId = randomUUID();
    const { db, games } = client([game(userId), game(userId)]);
    const before = structuredClone(games);
    const update = db.userGame.update.getMockImplementation();
    const failure = new Error('Write failed');
    db.userGame.update.mockImplementationOnce(update).mockRejectedValueOnce(failure);
    await expect(backfillUser(db, userId, { write: true })).rejects.toBe(failure);
    expect(games).toEqual(before);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it('retries serialization conflicts and stops after four attempts', async () => {
    const userId = randomUUID();
    const { db, games } = client([game(userId)]);
    const conflict = Object.assign(new Error('Conflict'), { code: 'P2034' });
    db.userGame.update.mockRejectedValueOnce(conflict);
    await expect(backfillUser(db, userId, { write: true })).resolves.toEqual({ games: 1, tags: 1 });
    expect(db.$transaction).toHaveBeenCalledTimes(2);
    expect(games[0].status).toBe('BACKLOG');
    expect(games[0].tags).toHaveLength(1);
    db.$transaction.mockClear().mockRejectedValue(conflict);
    await expect(backfillUser(db, userId, { write: true })).rejects.toBe(conflict);
    expect(db.$transaction).toHaveBeenCalledTimes(4);
  });
});
