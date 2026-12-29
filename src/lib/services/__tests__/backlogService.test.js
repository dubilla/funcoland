/** @jest-environment node */
const { randomUUID } = require("crypto");
const { orderBacklog, writeBacklog } = require("../backlogService");
const { backfill } = require("../../../../prisma/backfills/backlog-position");

const date = day =>
  new Date(`2026-01-${String(day).padStart(2, "0")}T00:00:00Z`);
const game = (userId, overrides = {}) => ({
  id: randomUUID(),
  userId,
  status: "BACKLOG",
  backlogPosition: null,
  createdAt: date(1),
  tags: [],
  ...overrides,
});
const ids = games => games.map(item => item.id);

// This stateful fake checks persisted results across calls; it does not model database isolation.
function client(
  initialGames,
  users = [...new Set(initialGames.map(item => item.userId))]
) {
  const games = initialGames.map(item => ({ ...item, tags: [...item.tags] }));
  const db = {
    user: { findMany: jest.fn(async () => users.map(id => ({ id }))) },
    userGame: {
      findMany: jest.fn(async ({ where }) =>
        games
          .filter(item => item.userId === where.userId)
          .map(item => ({ ...item }))
      ),
      findUnique: jest.fn(async ({ where }) =>
        games.find(item => item.id === where.id && item.userId === where.userId)
      ),
      update: jest.fn(async ({ where, data }) => {
        const item = games.find(
          row => row.id === where.id && row.userId === where.userId
        );
        if (!item) throw new Error("Record not found");
        Object.assign(item, data);
        return { ...item };
      }),
      create: jest.fn(async ({ data }) => {
        const item = game(data.userId, data);
        games.push(item);
        return { ...item };
      }),
    },
    userGameTag: {
      createMany: jest.fn(async ({ data }) => {
        for (const tag of data) {
          const item = games.find(row => row.id === tag.userGameId);
          if (!item.tags.some(existing => existing.tag === tag.tag))
            item.tags.push({ ...tag });
        }
      }),
    },
    system: { count: jest.fn(async () => 0) },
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
  return {
    db,
    games,
    ordered: userId =>
      orderBacklog(games.filter(item => item.userId === userId)),
  };
}

describe("backlog ordering", () => {
  it("keeps positions first, falls back to creation date, and excludes inactive games", () => {
    const userId = randomUUID();
    const first = game(userId, { createdAt: date(2), status: "WISHLIST" });
    const second = game(userId, { createdAt: date(3) });
    const tied = [game(userId), game(userId)].sort((a, b) =>
      a.id.localeCompare(b.id)
    );
    const positioned = game(userId, { backlogPosition: 10 });
    const earlierPositioned = game(userId, { backlogPosition: 2 });
    const excluded = ["CURRENTLY_PLAYING", "COMPLETED", "ABANDONED"].map(
      status => game(userId, { status, backlogPosition: 0 })
    );
    expect(
      ids(
        orderBacklog([
          second,
          positioned,
          ...excluded,
          first,
          earlierPositioned,
          ...[...tied].reverse(),
        ])
      )
    ).toEqual(ids([earlierPositioned, positioned, ...tied, first, second]));
  });

  it("places a game directly before or after a nonadjacent anchor and persists the visible missing order", async () => {
    const userId = randomUUID();
    const rows = [
      game(userId, { backlogPosition: 9 }),
      game(userId, { createdAt: date(2) }),
      game(userId, { createdAt: date(3) }),
      game(userId, { createdAt: date(4) }),
    ];
    const { db, games, ordered } = client([...rows].reverse());
    await writeBacklog(db, userId, {
      type: "reorder",
      id: rows[3].id,
      anchorId: rows[1].id,
      placement: "before",
    });
    expect(ids(ordered(userId))).toEqual(
      ids([rows[0], rows[3], rows[1], rows[2]])
    );
    expect(games.every(item => item.backlogPosition !== null)).toBe(true);
    await writeBacklog(db, userId, {
      type: "reorder",
      id: rows[0].id,
      anchorId: rows[1].id,
      placement: "after",
    });
    expect(ids(ordered(userId))).toEqual(
      ids([rows[3], rows[1], rows[0], rows[2]])
    );
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "Serializable",
      timeout: 30000,
    });
  });

  it.each(["before", "after"])(
    "persists filtered placement %s a visible anchor while keeping hidden games in order",
    async placement => {
      const userId = randomUUID();
      const systemId = randomUUID();
      const visible = title =>
        game(userId, { game: { title }, systems: [{ systemId }] });
      const hades = visible("Hades");
      const celeste = visible("Celeste");
      const hidden = [game(userId), game(userId)];
      const original = [hades, ...hidden, celeste].map(
        (row, backlogPosition) => ({ ...row, backlogPosition })
      );
      const { db, ordered } = client(original);
      await writeBacklog(db, userId, {
        type: "reorder",
        id: placement === "before" ? celeste.id : hades.id,
        anchorId: placement === "before" ? hades.id : celeste.id,
        placement,
      });
      expect(ids(ordered(userId))).toEqual(
        ids(
          placement === "before"
            ? [celeste, hades, ...hidden]
            : [...hidden, celeste, hades]
        )
      );
      expect(
        ids(
          ordered(userId).filter(row =>
            row.systems?.some(system => system.systemId === systemId)
          )
        )
      ).toEqual(ids([celeste, hades]));
      expect(
        ids(
          ordered(userId).filter(row => hidden.some(item => item.id === row.id))
        )
      ).toEqual(ids(hidden));
    }
  );

  it.each(["before", "after"])(
    "persists combined type and system placement %s the visible neighbor",
    async placement => {
      const userId = randomUUID();
      const systemId = randomUUID();
      const visible = () =>
        game(userId, {
          systems: [{ systemId }],
          tags: [{ tag: "story" }, { tag: "rpg" }],
        });
      const first = visible();
      const last = visible();
      const hidden = [
        game(userId, { systems: [{ systemId }], tags: [{ tag: "puzzle" }] }),
        game(userId, {
          systems: [{ systemId: randomUUID() }],
          tags: [{ tag: "story" }],
        }),
      ];
      const original = [first, ...hidden, last].map((row, backlogPosition) => ({
        ...row,
        backlogPosition,
      }));
      const { db, ordered } = client(original);
      const matches = row =>
        row.tags.some(tag => tag.tag === "story") &&
        row.systems.some(system => system.systemId === systemId);
      const filtered = ordered(userId).filter(matches);
      expect(ids(filtered)).toEqual(ids([first, last]));
      await writeBacklog(db, userId, {
        type: "reorder",
        id: filtered[placement === "before" ? 1 : 0].id,
        anchorId: filtered[placement === "before" ? 0 : 1].id,
        placement,
      });
      expect(ids(ordered(userId))).toEqual(
        ids(
          placement === "before"
            ? [last, first, ...hidden]
            : [...hidden, last, first]
        )
      );
      expect(ids(ordered(userId).filter(matches))).toEqual(ids([last, first]));
      expect(
        ids(
          ordered(userId).filter(row => hidden.some(item => item.id === row.id))
        )
      ).toEqual(ids(hidden));
    }
  );

  it("appends new games after positioned and missing games", async () => {
    const userId = randomUUID();
    const positioned = game(userId, { backlogPosition: 7 });
    const missing = game(userId);
    const { db, ordered } = client([missing, positioned]);
    const added = await writeBacklog(db, userId, {
      type: "create",
      data: { status: "BACKLOG" },
    });
    expect(ids(ordered(userId))).toEqual(ids([positioned, missing, added]));
    expect(added.status).toBe("BACKLOG");
  });

  it.each(["CURRENTLY_PLAYING", "COMPLETED", "ABANDONED"])(
    "removes %s games and returns them to the top",
    async status => {
      const userId = randomUUID();
      const first = game(userId, { backlogPosition: 0 });
      const second = game(userId, { backlogPosition: 1 });
      const { db, games, ordered } = client([first, second]);
      await writeBacklog(db, userId, {
        type: "update",
        id: second.id,
        data: { status },
      });
      expect(ids(ordered(userId))).toEqual([first.id]);
      expect(
        games.find(item => item.id === second.id).backlogPosition
      ).toBeNull();
      await writeBacklog(db, userId, {
        type: "update",
        id: second.id,
        data: { status: "BACKLOG" },
      });
      expect(ids(ordered(userId))).toEqual([second.id, first.id]);
    }
  );

  it("ignores direct position input and preserves order when normalizing a legacy status to backlog", async () => {
    const userId = randomUUID();
    const row = game(userId, { status: "WISHLIST", backlogPosition: 4 });
    const { db, games } = client([row]);
    await writeBacklog(db, userId, {
      type: "update",
      id: row.id,
      data: { status: "BACKLOG", backlogPosition: -100 },
    });
    expect(games[0].backlogPosition).toBe(4);
    expect(games[0].tags).toEqual([{ userGameId: row.id, tag: "wishlist" }]);
  });

  it.each(["BACKLOG", "CURRENTLY_PLAYING"])(
    "preserves wishlist classification when changing a legacy game to %s, including repeated saves",
    async status => {
      const userId = randomUUID();
      const row = game(userId, {
        status: "WISHLIST",
        backlogPosition: 4,
        tags: [{ tag: "rpg" }],
      });
      const { db, games } = client([row]);
      const action = { type: "update", id: row.id, data: { status } };
      await writeBacklog(db, userId, action);
      await writeBacklog(db, userId, action);
      expect(games[0].status).toBe(status);
      expect(games[0].tags).toEqual([
        { tag: "rpg" },
        { userGameId: row.id, tag: "wishlist" },
      ]);
      expect(games[0].backlogPosition).toBe(status === "BACKLOG" ? 4 : null);
      expect(db.userGameTag.createMany).toHaveBeenCalledTimes(1);
    }
  );

  it("keeps existing wishlist tags without duplication when normalizing", async () => {
    const userId = randomUUID();
    const row = game(userId, {
      status: "WISHLIST",
      tags: [{ tag: "wishlist" }],
    });
    const { db, games } = client([row]);
    await writeBacklog(db, userId, {
      type: "update",
      id: row.id,
      data: { status: "BACKLOG" },
    });
    expect(games[0].tags).toEqual([{ tag: "wishlist" }]);
    expect(db.userGameTag.createMany).toHaveBeenCalledWith({
      data: [{ userGameId: row.id, tag: "wishlist" }],
      skipDuplicates: true,
    });
  });

  it("rolls back wishlist tag preservation on failure and retries serialization conflicts safely", async () => {
    const userId = randomUUID();
    const row = game(userId, { status: "WISHLIST", backlogPosition: 4 });
    const { db, games } = client([row]);
    const action = { type: "update", id: row.id, data: { status: "BACKLOG" } };
    const failure = new Error("Update failed");
    db.userGame.update.mockRejectedValueOnce(failure);
    await expect(writeBacklog(db, userId, action)).rejects.toBe(failure);
    expect(games).toEqual([row]);
    db.userGame.update.mockRejectedValueOnce(
      Object.assign(new Error("Conflict"), { code: "P2034" })
    );
    await writeBacklog(db, userId, action);
    expect(games[0]).toEqual({
      ...row,
      status: "BACKLOG",
      tags: [{ userGameId: row.id, tag: "wishlist" }],
    });
  });

  it("rejects another user’s moving game, anchor and status update without writes", async () => {
    const userId = randomUUID();
    const mine = game(userId);
    const foreign = game(randomUUID());
    const { db } = client([mine, foreign]);
    for (const [id, anchorId] of [
      [foreign.id, mine.id],
      [mine.id, foreign.id],
    ]) {
      await expect(
        writeBacklog(db, userId, {
          type: "reorder",
          id,
          anchorId,
          placement: "before",
        })
      ).rejects.toMatchObject({ status: 404 });
    }
    await expect(
      writeBacklog(db, userId, {
        type: "update",
        id: foreign.id,
        data: { status: "CURRENTLY_PLAYING" },
      })
    ).rejects.toMatchObject({ status: 404 });
    expect(db.userGame.update).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated writes and invalid reorder requests", async () => {
    const userId = randomUUID();
    const mine = game(userId);
    const { db } = client([mine]);
    await expect(
      writeBacklog(db, null, { type: "backfill" })
    ).rejects.toMatchObject({ status: 401 });
    for (const action of [
      { id: mine.id, anchorId: mine.id, placement: "before" },
      { id: mine.id, anchorId: randomUUID(), placement: "swap" },
    ])
      await expect(
        writeBacklog(db, userId, { type: "reorder", ...action })
      ).rejects.toMatchObject({ status: 400 });
    expect(db.userGame.update).not.toHaveBeenCalled();
  });

  it("checks system ownership when creating games", async () => {
    const userId = randomUUID();
    const { db } = client([]);
    await expect(
      writeBacklog(db, userId, {
        type: "create",
        data: {
          status: "BACKLOG",
          systems: { create: [{ systemId: randomUUID() }] },
        },
      })
    ).rejects.toMatchObject({ status: 404 });
    expect(db.userGame.create).not.toHaveBeenCalled();
  });

  it("retries serialization conflicts and stops after four attempts", async () => {
    const userId = randomUUID();
    const { db } = client([]);
    const conflict = Object.assign(new Error("Conflict"), { code: "P2034" });
    db.$transaction.mockRejectedValueOnce(conflict);
    await expect(
      writeBacklog(db, userId, { type: "backfill" })
    ).resolves.toEqual({ positions: 0 });
    expect(db.$transaction).toHaveBeenCalledTimes(2);
    db.$transaction.mockClear().mockRejectedValue(conflict);
    await expect(writeBacklog(db, userId, { type: "backfill" })).rejects.toBe(
      conflict
    );
    expect(db.$transaction).toHaveBeenCalledTimes(4);
  });
});

describe("backlog position backfill", () => {
  it("defaults to dry run, reports each user and makes no changes", async () => {
    const users = [randomUUID(), randomUUID()];
    const { db, games } = client(
      users.map(userId => game(userId)),
      users
    );
    const before = JSON.stringify(games);
    const log = jest.fn();
    await backfill(db, { log });
    expect(JSON.stringify(games)).toBe(before);
    expect(db.userGame.update).not.toHaveBeenCalled();
    expect(db.userGameTag.createMany).not.toHaveBeenCalled();
    for (const userId of users)
      expect(log).toHaveBeenCalledWith(`DRY RUN user=${userId} positions=1`);
  });

  it("is idempotent, preserves existing positions and tags, and fills missing positions by creation date", async () => {
    const userId = randomUUID();
    const positioned = game(userId, {
      backlogPosition: 42,
      tags: [{ tag: "rpg" }],
    });
    const first = game(userId, { createdAt: date(2) });
    const second = game(userId, { createdAt: date(3) });
    const completed = game(userId, { status: "COMPLETED" });
    const { db, games, ordered } = client([
      second,
      completed,
      first,
      positioned,
    ]);
    const log = jest.fn();
    await backfill(db, { write: true, log });
    expect(ids(ordered(userId))).toEqual(ids([positioned, first, second]));
    expect(games.find(item => item.id === positioned.id)).toMatchObject({
      backlogPosition: 42,
      tags: [{ tag: "rpg" }],
    });
    expect(
      games.find(item => item.id === completed.id).backlogPosition
    ).toBeNull();
    expect(db.userGameTag.createMany).not.toHaveBeenCalled();
    expect(log).toHaveBeenLastCalledWith(`WRITE user=${userId} positions=2`);
    const afterFirstRun = JSON.stringify(games);
    db.userGame.update.mockClear();
    await backfill(db, { write: true, log });
    expect(JSON.stringify(games)).toBe(afterFirstRun);
    expect(db.userGame.update).not.toHaveBeenCalled();
    expect(log).toHaveBeenLastCalledWith(`WRITE user=${userId} positions=0`);
  });
});

describe("playing system selection", () => {
  const setup = (available = [], overrides = {}) => {
    const userId = randomUUID();
    const row = game(userId, {
      playingOnId: null,
      systems: available.map(systemId => ({ systemId })),
      ...overrides,
    });
    const state = client([row]);
    const owned = [...available, randomUUID()];
    state.db.system.count.mockImplementation(async ({ where }) => {
      const requested = typeof where.id === "string" ? [where.id] : where.id.in;
      return where.userId === userId
        ? requested.filter(id => owned.includes(id)).length
        : 0;
    });
    const update = data =>
      writeBacklog(state.db, userId, { type: "update", id: row.id, data });
    return { ...state, userId, row, owned, update };
  };

  it("automatically selects the only available system and persists it across writes", async () => {
    const systemId = randomUUID();
    const { update, games } = setup([systemId]);
    await update({ status: "CURRENTLY_PLAYING" });
    await update({ progressPercent: 20 });
    expect(games[0]).toMatchObject({
      status: "CURRENTLY_PLAYING",
      playingOnId: systemId,
      progressPercent: 20,
    });
  });

  it("requires an explicit system when starting with several available systems", async () => {
    const available = [randomUUID(), randomUUID()];
    const { update, db } = setup(available);
    await expect(update({ status: "CURRENTLY_PLAYING" })).rejects.toMatchObject(
      { status: 400 }
    );
    await expect(
      update({ status: "CURRENTLY_PLAYING", playingOnId: null })
    ).rejects.toMatchObject({ status: 400 });
    expect(db.userGame.update).not.toHaveBeenCalled();
    await expect(
      update({ status: "CURRENTLY_PLAYING", playingOnId: available[1] })
    ).resolves.toMatchObject({ playingOnId: available[1] });
  });

  it("allows starting with no availability and skipping the system", async () => {
    const { update } = setup();
    await expect(
      update({ status: "CURRENTLY_PLAYING" })
    ).resolves.toMatchObject({ playingOnId: null });
  });

  it("adds availability when selecting an owned system while starting or already playing", async () => {
    for (const status of ["BACKLOG", "CURRENTLY_PLAYING"]) {
      const { update, owned, db } = setup([], { status });
      const playingOnId = owned[0];
      await update({ status: "CURRENTLY_PLAYING", playingOnId });
      expect(db.userGame.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            playingOnId,
            systems: { create: [{ systemId: playingOnId }] },
          }),
        })
      );
    }
  });

  it("rejects another user’s system before writing any changes", async () => {
    const { update, db } = setup();
    await expect(
      update({ status: "CURRENTLY_PLAYING", playingOnId: randomUUID() })
    ).rejects.toMatchObject({ status: 404 });
    expect(db.userGame.update).not.toHaveBeenCalled();
  });

  it("rejects invalid playing system values and selection on a game outside Now Playing", async () => {
    const { update, owned } = setup();
    await expect(update({ playingOnId: owned[0] })).rejects.toMatchObject({
      status: 400,
    });
    for (const playingOnId of [42, "", {}]) {
      await expect(
        update({ status: "CURRENTLY_PLAYING", playingOnId })
      ).rejects.toMatchObject({ status: 400 });
    }
  });

  it.each(["BACKLOG", "COMPLETED", "ABANDONED"])(
    "clears the playing system when moving to %s",
    async status => {
      const playingOnId = randomUUID();
      const { update } = setup([playingOnId], {
        status: "CURRENTLY_PLAYING",
        playingOnId,
      });
      await expect(update({ status })).resolves.toMatchObject({
        status,
        playingOnId: null,
      });
    }
  );

  it("preserves a legacy playing game without selecting its only available system", async () => {
    const { update } = setup([randomUUID()], { status: "CURRENTLY_PLAYING" });
    await expect(update({ progressPercent: 30 })).resolves.toMatchObject({
      playingOnId: null,
    });
  });

  it("keeps the chosen system available when replacing availability", async () => {
    const playingOnId = randomUUID();
    const { update, db } = setup([playingOnId], {
      status: "CURRENTLY_PLAYING",
      playingOnId,
    });
    await update({ systems: { deleteMany: {}, create: [] } });
    expect(db.userGame.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          systems: { deleteMany: {}, create: [{ systemId: playingOnId }] },
        },
      })
    );
  });

  it("applies the same automatic selection and foreign-system rejection when creating a playing game", async () => {
    const { db, userId, owned } = setup();
    const systemId = owned[0];
    await expect(
      writeBacklog(db, userId, {
        type: "create",
        data: {
          status: "CURRENTLY_PLAYING",
          systems: { create: [{ systemId }] },
        },
      })
    ).resolves.toMatchObject({ playingOnId: systemId });
    db.userGame.create.mockClear();
    await expect(
      writeBacklog(db, userId, {
        type: "create",
        data: { status: "CURRENTLY_PLAYING", playingOnId: randomUUID() },
      })
    ).rejects.toMatchObject({ status: 404 });
    expect(db.userGame.create).not.toHaveBeenCalled();
  });
});
