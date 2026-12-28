import { randomUUID } from "crypto";
import { render, screen } from "@testing-library/react";
import Dashboard from "../page";
import prisma from "@/lib/db";
import { getServerSession } from "next-auth";

jest.mock("next-auth", () => ({ getServerSession: jest.fn() }));
jest.mock("@/lib/auth", () => ({ authOptions: {} }));
jest.mock("@/components/PlayingSystemControl", () => () => null);
jest.mock("@/lib/db", () => ({
  userGame: { findMany: jest.fn(), aggregate: jest.fn() },
  $queryRaw: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  getServerSession.mockResolvedValue({ user: { id: randomUUID(), name: "Player" } });
  prisma.userGame.aggregate.mockResolvedValue({ _count: { id: 8 } });
  prisma.$queryRaw.mockResolvedValue([]);
});

it("shows the first six Up Next games in backlog order, with creation date as the fallback", async () => {
  const make = (title, overrides = {}) => ({
    id: randomUUID(), status: "BACKLOG", backlogPosition: null,
    createdAt: new Date("2026-01-01"), game: { title }, ...overrides,
  });
  const first = make("First", { backlogPosition: 0, status: "WISHLIST" });
  const second = make("Second", { backlogPosition: 1 });
  const missing = Array.from({ length: 5 }, (_, index) => make(`Missing ${index}`, {
    createdAt: new Date(`2026-01-0${index + 1}`),
  }));
  prisma.userGame.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
    ...[...missing].reverse(), second, first,
  ]);

  render(await Dashboard());

  expect(screen.getByRole("heading", { name: /Up Next/ })).toBeInTheDocument();
  expect(screen.getAllByRole("heading", { level: 3 }).slice(0, 6).map(el => el.textContent)).toEqual([
    "First", "Second", "Missing 0", "Missing 1", "Missing 2", "Missing 3",
  ]);
  expect(screen.queryByText("Missing 4")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View All →" })).toHaveAttribute("href", "/backlog");
  expect(screen.queryByText(/Queues/)).not.toBeInTheDocument();
});

it("provides an add-game action when Up Next is empty", async () => {
  prisma.userGame.findMany.mockResolvedValue([]);
  render(await Dashboard());
  expect(screen.getByRole("link", { name: /Add Your First Game/ })).toHaveAttribute("href", "/games/add");
});

it("queries Up Next by excluding active statuses without naming WISHLIST", async () => {
  prisma.userGame.findMany.mockResolvedValue([]);

  await Dashboard();

  const backlogQuery = prisma.userGame.findMany.mock.calls[1][0];
  expect(backlogQuery.where).toEqual({
    userId: expect.any(String),
    status: { notIn: ["CURRENTLY_PLAYING", "COMPLETED", "ABANDONED"] },
  });
  expect(JSON.stringify(backlogQuery)).not.toContain("WISHLIST");
});
