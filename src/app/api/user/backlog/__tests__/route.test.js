/** @jest-environment node */
import { randomUUID } from "node:crypto";
import { GET, PATCH } from "../route";
import {
  createMockRequest,
  mockAuthenticatedSession,
  mockUnauthenticatedSession,
} from "@/lib/test/apiTestUtils";
import prisma from "@/lib/db";
import { writeBacklog } from "@/lib/services/backlogService";

jest.mock("next-auth", () => ({ getServerSession: jest.fn() }));
jest.mock("@/lib/db", () => ({ userGame: { findMany: jest.fn() } }));
jest.mock("@/lib/services/backlogService", () => ({
  ...jest.requireActual("@/lib/services/backlogService"),
  writeBacklog: jest.fn(),
}));

let user;
beforeEach(() => {
  jest.clearAllMocks();
  user = { id: randomUUID(), email: "test@example.com" };
  mockAuthenticatedSession(user);
});

it("requires authentication before reads and writes", async () => {
  mockUnauthenticatedSession();
  expect((await GET()).status).toBe(401);
  expect((await PATCH(createMockRequest("PATCH", { body: {} }))).status).toBe(
    401
  );
  expect(prisma.userGame.findMany).not.toHaveBeenCalled();
  expect(writeBacklog).not.toHaveBeenCalled();
});

it("shows Now Playing and every eligible game, including wishlist and unpositioned games", async () => {
  const make = (status, backlogPosition = null) => ({
    id: randomUUID(),
    userId: user.id,
    status,
    backlogPosition,
    createdAt: new Date(),
    game: {},
    tags: [],
  });
  const wishlist = make("WISHLIST", 0);
  const backlog = make("BACKLOG");
  const playing = make("CURRENTLY_PLAYING");
  prisma.userGame.findMany.mockResolvedValue([
    backlog,
    playing,
    make("COMPLETED"),
    wishlist,
    make("ABANDONED"),
  ]);
  const result = await GET();
  const body = await result.json();
  expect(body.nowPlaying.map(game => game.id)).toEqual([playing.id]);
  expect(body.upNext.map(game => game.id)).toEqual([wishlist.id, backlog.id]);
  expect(prisma.userGame.findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: { userId: user.id } })
  );
});

it("delegates relative placement to the service and returns the refreshed list", async () => {
  const command = {
    id: randomUUID(),
    anchorId: randomUUID(),
    placement: "after",
  };
  prisma.userGame.findMany.mockResolvedValue([]);
  const result = await PATCH(createMockRequest("PATCH", { body: command }));
  expect(result.status).toBe(200);
  expect(writeBacklog).toHaveBeenCalledWith(prisma, user.id, {
    type: "reorder",
    ...command,
  });
  expect(await result.json()).toEqual({
    nowPlaying: [],
    upNext: [],
    types: [],
  });
});

it("preserves ownership and validation errors from the order service", async () => {
  writeBacklog.mockRejectedValueOnce(
    Object.assign(new Error("Game not found"), { status: 404 })
  );
  const result = await PATCH(
    createMockRequest("PATCH", { body: { id: randomUUID() } })
  );
  expect(result.status).toBe(404);
  expect(await result.json()).toEqual({ error: "Game not found" });
  expect(prisma.userGame.findMany).not.toHaveBeenCalled();
});

it("rejects malformed JSON without writing", async () => {
  const result = await PATCH({
    json: async () => {
      throw new Error("Invalid JSON");
    },
  });
  expect(result.status).toBe(400);
  expect(writeBacklog).not.toHaveBeenCalled();
});

it("lists unique types from the whole collection, including completed games", async () => {
  prisma.userGame.findMany.mockResolvedValue([
    {
      id: randomUUID(),
      status: "COMPLETED",
      tags: [{ tag: "story" }, { tag: "rpg" }],
    },
    { id: randomUUID(), status: "ABANDONED", tags: [{ tag: "story" }] },
  ]);
  const body = await (await GET()).json();
  expect(body.types).toEqual(["rpg", "story"]);
  expect(body.upNext).toEqual([]);
});
