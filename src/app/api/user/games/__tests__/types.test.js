/** @jest-environment node */
import { randomUUID } from "crypto";
import { POST } from "../route";
import prisma from "@/lib/db";
import { resetPrismaMocks } from "@/lib/test/prismaTestUtils";
import {
  createMockRequest,
  mockAuthenticatedSession,
} from "@/lib/test/apiTestUtils";

jest.mock("next-auth", () => ({ getServerSession: jest.fn() }));
jest.mock("@/lib/db", () =>
  require("@/lib/test/prismaTestUtils").createMockPrisma()
);

beforeEach(() => {
  resetPrismaMocks(prisma);
  mockAuthenticatedSession({ id: randomUUID() });
  prisma.userGame.findMany.mockResolvedValue([]);
});

it("persists submitted types and returns them with the new game", async () => {
  const userGame = { id: randomUUID(), tags: [{ tag: "story" }] };
  prisma.userGame.create.mockResolvedValue(userGame);
  const response = await POST(
    createMockRequest("POST", {
      body: { gameId: randomUUID(), status: "BACKLOG", tags: ["Story"] },
    })
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ userGame });
  expect(prisma.userGame.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ tags: { create: [{ tag: "story" }] } }),
    })
  );
});

it("returns a validation error for malformed types without creating a game", async () => {
  const response = await POST(
    createMockRequest("POST", {
      body: { gameId: randomUUID(), tags: [null] },
    })
  );
  expect(response.status).toBe(400);
  expect((await response.json()).error).toBe(
    "Types must be a list of non-empty strings"
  );
  expect(prisma.userGame.create).not.toHaveBeenCalled();
});
