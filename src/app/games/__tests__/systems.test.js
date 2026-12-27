import { randomUUID } from "crypto";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import GamesPage from "../page";
import useSystems from "@/lib/hooks/useSystems";

const mockPush = jest.fn();
let mockSearchParams = "";

jest.mock("@/lib/hooks/useSystems");
jest.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(mockSearchParams),
  useRouter: () => ({ push: mockPush }),
}));

const system = { id: randomUUID(), name: "Steam Deck", position: 0 };
const games = ["Celeste", "Hades"].map(title => ({
  id: randomUUID(),
  status: "BACKLOG",
  progressPercent: 0,
  systems: [],
  game: { title, coverImageUrl: null },
}));

beforeEach(() => {
  jest.resetAllMocks();
  mockSearchParams = "";
  useSystems.mockReturnValue({
    systems: [system],
    loading: false,
    error: "",
    reload: jest.fn(),
  });
});

it("sets systems on multiple selected games and displays refreshed badges after saving and reloading", async () => {
  const user = userEvent.setup();
  const updatedGames = games.map(game => ({
    ...game,
    systems: [{ systemId: system.id, system }],
  }));
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ userGames: games }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ count: games.length }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ userGames: updatedGames }),
    });
  const { unmount } = render(<GamesPage />);

  await user.click(
    await screen.findByRole("checkbox", { name: "Select Celeste" })
  );
  await user.click(screen.getByRole("checkbox", { name: "Select Hades" }));
  await user.click(screen.getByRole("checkbox", { name: "Steam Deck" }));
  await user.click(screen.getByRole("button", { name: "Set Systems" }));

  expect(await screen.findByRole("status")).toHaveTextContent(
    "Systems saved for 2 games."
  );
  expect(fetch).toHaveBeenNthCalledWith(2, "/api/user/games/systems", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userGameIds: games.map(game => game.id),
      systemIds: [system.id],
    }),
  });
  expect(fetch).toHaveBeenNthCalledWith(3, "/api/user/games");
  for (const game of games) {
    expect(
      within(
        screen.getByRole("link", { name: new RegExp(game.game.title) })
      ).getByText("Steam Deck")
    ).toBeInTheDocument();
  }

  unmount();
  fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ userGames: updatedGames }),
  });
  render(<GamesPage />);
  expect(await screen.findAllByText("Steam Deck")).toHaveLength(games.length);
});

it("allows bulk clearing systems and removes their badges after refresh", async () => {
  const user = userEvent.setup();
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        userGames: games.map(game => ({
          ...game,
          systems: [{ systemId: system.id, system }],
        })),
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ count: games.length }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ userGames: games }),
    });
  render(<GamesPage />);

  await user.click(
    await screen.findByRole("checkbox", { name: "Select all shown" })
  );
  await user.click(screen.getByRole("button", { name: "Set Systems" }));

  expect(await screen.findByRole("status")).toHaveTextContent(
    "Systems saved for 2 games."
  );
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
    userGameIds: games.map(game => game.id),
    systemIds: [],
  });
  expect(screen.queryByText("Steam Deck")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Celeste" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Hades" })).toBeInTheDocument();
});

it("keeps the collection usable with a prompt when no systems exist", async () => {
  useSystems.mockReturnValue({
    systems: [],
    loading: false,
    error: "",
    reload: jest.fn(),
  });
  global.fetch = jest
    .fn()
    .mockResolvedValue({ ok: true, json: async () => ({ userGames: games }) });
  render(<GamesPage />);

  expect(
    await screen.findByRole("heading", { name: "Celeste" })
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Add a system" })).toHaveAttribute(
    "href",
    "/systems"
  );
  expect(screen.getByRole("checkbox", { name: "No system yet" })).toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Select all shown" })).not.toBeInTheDocument();
});

it("combines the no-system filter with backlog status, including legacy statuses", async () => {
  mockSearchParams = "status=BACKLOG&system=none";
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ userGames: [
    { ...games[0], status: "WISHLIST" },
    { ...games[1], systems: [{ systemId: system.id, system }] },
    { ...games[1], id: randomUUID(), status: "COMPLETED", game: { title: "Finished" } },
  ] }) });
  render(<GamesPage />);

  const card = await screen.findByRole("link", { name: /Celeste/ });
  expect(within(card).getByText("No system yet")).toBeInTheDocument();
  expect(within(card).getByText("BACKLOG")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Hades" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Finished" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /wishlist/i })).not.toBeInTheDocument();
});

it("preserves the status when toggling the no-system filter and preserves the system filter when changing status", async () => {
  const user = userEvent.setup();
  mockSearchParams = "status=BACKLOG";
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ userGames: games }) });
  const view = render(<GamesPage />);
  await screen.findByRole("heading", { name: "Celeste" });
  await user.click(screen.getByRole("checkbox", { name: "No system yet" }));
  expect(mockPush).toHaveBeenLastCalledWith("/games?status=BACKLOG&system=none", { scroll: false });
  mockSearchParams = "status=BACKLOG&system=none";
  view.rerender(<GamesPage />);
  await user.click(screen.getByRole("button", { name: "COMPLETED" }));
  expect(mockPush).toHaveBeenLastCalledWith("/games?status=COMPLETED&system=none", { scroll: false });
  await user.click(screen.getByRole("checkbox", { name: "No system yet" }));
  expect(mockPush).toHaveBeenLastCalledWith("/games?status=BACKLOG", { scroll: false });
});
