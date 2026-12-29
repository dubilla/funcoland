import { randomUUID } from "crypto";
import { addGameToUserCollection } from "../gameService";
import prisma from "@/lib/db";
import { resetPrismaMocks } from "@/lib/test/prismaTestUtils";

jest.mock("@/lib/db", () =>
  require("@/lib/test/prismaTestUtils").createMockPrisma()
);

beforeEach(() => {
  resetPrismaMocks(prisma);
  prisma.userGame.findMany.mockResolvedValue([]);
});

it("creates normalized, deduplicated types atomically with the collection entry", async () => {
  const userId = randomUUID();
  const gameId = randomUUID();
  const userGame = {
    id: randomUUID(),
    tags: [{ tag: "story" }, { tag: "rpg" }],
  };
  prisma.userGame.create.mockResolvedValue(userGame);
  await expect(
    addGameToUserCollection(userId, gameId, {
      tags: [" Story ", "RPG", "story"],
    })
  ).resolves.toEqual(userGame);
  expect(prisma.$transaction).toHaveBeenCalled();
  expect(prisma.userGame.create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      userId,
      gameId,
      tags: { create: [{ tag: "story" }, { tag: "rpg" }] },
    }),
    include: expect.objectContaining({ tags: true }),
  });
  expect(prisma.userGameTag.create).not.toHaveBeenCalled();
});

it.each([null, "story", [""], [" "], [null], [23], {}].map(tags => [tags]))(
  "rejects invalid types %j before writing a game",
  async tags => {
    await expect(
      addGameToUserCollection(randomUUID(), randomUUID(), { tags })
    ).rejects.toMatchObject({
      status: 400,
      message: "Types must be a list of non-empty strings",
    });
    expect(prisma.userGame.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  }
);

it("still adds games without types", async () => {
  await addGameToUserCollection(randomUUID(), randomUUID());
  expect(prisma.userGame.create.mock.calls[0][0].data).not.toHaveProperty(
    "tags"
  );
});
