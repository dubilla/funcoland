import { randomUUID } from "crypto";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import BacklogPage from "../page";
import useSystems from "@/lib/hooks/useSystems";

jest.mock("@/lib/hooks/useSystems");
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));

const response = data => ({ ok: true, json: async () => data });
const game = (title, status = "BACKLOG") => ({
  id: randomUUID(),
  status,
  game: { title },
});
const rows = () => within(screen.getByRole("list")).getAllByRole("listitem");

beforeEach(() => {
  global.fetch = jest.fn();
  useSystems.mockReturnValue({
    systems: [],
    loading: false,
    error: "",
    reload: jest.fn(),
  });
});
afterEach(() => jest.restoreAllMocks());

it("saves relative moves and loads the saved order again after a reload", async () => {
  const user = userEvent.setup();
  const first = game("First");
  const second = game("Second", "WISHLIST");
  const original = { nowPlaying: [], upNext: [first, second] };
  const moved = { nowPlaying: [], upNext: [second, first] };
  fetch
    .mockResolvedValueOnce(response(original))
    .mockResolvedValueOnce(response(moved))
    .mockResolvedValueOnce(response(moved));
  const view = render(<BacklogPage />);
  expect(await screen.findAllByText('No system yet')).toHaveLength(2);
  await user.click(screen.getByRole('button', { name: 'Move Second up' }));
  await waitFor(() => expect(within(rows()[0]).getByText('Second')).toBeInTheDocument());
  expect(fetch).toHaveBeenLastCalledWith('/api/user/backlog', expect.objectContaining({
    method: 'PATCH', body: JSON.stringify({ id: second.id, anchorId: first.id, placement: 'before' }),
  }));
  view.unmount();
  render(<BacklogPage />);
  await screen.findByText("Second");
  expect(within(rows()[0]).getByText("Second")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Move Second up" })).toBeDisabled();
});

it("moves down by placing the game after its neighbor and keeps the order on failure", async () => {
  const user = userEvent.setup();
  const first = game("First");
  const second = game("Second");
  fetch
    .mockResolvedValueOnce(
      response({ nowPlaying: [], upNext: [first, second] })
    )
    .mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "Please try again" }),
    });
  render(<BacklogPage />);
  await user.click(
    await screen.findByRole("button", { name: "Move First down" })
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Please try again"
  );
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/user/backlog",
    expect.objectContaining({
      body: JSON.stringify({
        id: first.id,
        anchorId: second.id,
        placement: "after",
      }),
    })
  );
  expect(within(rows()[0]).getByText("First")).toBeInTheDocument();
});

it("starts a wishlist game and refreshes Now Playing", async () => {
  const user = userEvent.setup();
  const next = game("Adventure", "WISHLIST");
  fetch
    .mockResolvedValueOnce(response({ nowPlaying: [], upNext: [next] }))
    .mockResolvedValueOnce(
      response({ userGame: { ...next, status: "CURRENTLY_PLAYING" } })
    )
    .mockResolvedValueOnce(
      response({
        nowPlaying: [{ ...next, status: "CURRENTLY_PLAYING" }],
        upNext: [],
      })
    );
  render(<BacklogPage />);
  await user.click(
    await screen.findByRole("button", { name: "Start playing" })
  );
  await user.click(screen.getByRole("button", { name: "Skip for now" }));
  expect(
    await screen.findByRole("button", { name: "Return to backlog" })
  ).toBeInTheDocument();
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    `/api/user/games/${next.id}`,
    expect.objectContaining({
      body: JSON.stringify({ status: "CURRENTLY_PLAYING", playingOnId: null }),
    })
  );
  expect(screen.queryByText("Wishlist")).not.toBeInTheDocument();
});

it("returns a playing game to the top of Up Next", async () => {
  const user = userEvent.setup();
  const playing = game("Playing", "CURRENTLY_PLAYING");
  const next = game("Next");
  fetch
    .mockResolvedValueOnce(response({ nowPlaying: [playing], upNext: [next] }))
    .mockResolvedValueOnce(
      response({ userGame: { ...playing, status: "BACKLOG" } })
    )
    .mockResolvedValueOnce(
      response({
        nowPlaying: [],
        upNext: [{ ...playing, status: "BACKLOG" }, next],
      })
    );
  render(<BacklogPage />);
  await user.click(
    await screen.findByRole("button", { name: "Return to backlog" })
  );
  await screen.findByText("Playing returned to the top of Up Next.");
  expect(within(rows()[0]).getByText("Playing")).toBeInTheDocument();
});

it("offers a retry when the backlog cannot load", async () => {
  const user = userEvent.setup();
  fetch
    .mockRejectedValueOnce(new Error("Could not load your games"))
    .mockResolvedValueOnce(response({ nowPlaying: [], upNext: [] }));
  render(<BacklogPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load your games"
  );
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(
    await screen.findByText(/Your Up Next list is clear/)
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Add games" })).toHaveAttribute(
    "href",
    "/games/add"
  );
});

it.each([
  ["Finish", "COMPLETED"],
  ["Abandon", "ABANDONED"],
])("removes a playing game when choosing %s", async (label, status) => {
  const user = userEvent.setup();
  const playing = game("Playing", "CURRENTLY_PLAYING");
  fetch
    .mockResolvedValueOnce(response({ nowPlaying: [playing], upNext: [] }))
    .mockResolvedValueOnce(response({ userGame: { ...playing, status } }))
    .mockResolvedValueOnce(response({ nowPlaying: [], upNext: [] }));
  render(<BacklogPage />);
  await user.click(await screen.findByRole("button", { name: label }));
  expect(
    await screen.findByText(/Nothing playing right now/)
  ).toBeInTheDocument();
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    `/api/user/games/${playing.id}`,
    expect.objectContaining({ body: JSON.stringify({ status }) })
  );
});

it("changes the system in Now Playing and restores it after reloading", async () => {
  const user = userEvent.setup();
  const system = { id: randomUUID(), name: "Steam Deck" };
  const playing = game("Adventure", "CURRENTLY_PLAYING");
  const updated = { ...playing, playingOnId: system.id, playingOn: system };
  useSystems.mockReturnValue({
    systems: [system],
    loading: false,
    error: "",
    reload: jest.fn(),
  });
  fetch
    .mockResolvedValueOnce(response({ nowPlaying: [playing], upNext: [] }))
    .mockResolvedValueOnce(response({ userGame: updated }))
    .mockResolvedValueOnce(response({ nowPlaying: [updated], upNext: [] }))
    .mockResolvedValueOnce(response({ nowPlaying: [updated], upNext: [] }));
  const view = render(<BacklogPage />);
  await user.click(
    await screen.findByRole("button", { name: "Pick a system" })
  );
  await user.selectOptions(screen.getByRole("combobox"), system.id);
  await user.click(screen.getByRole("button", { name: "Save system" }));
  expect(
    await screen.findByRole("button", { name: "Playing on Steam Deck" })
  ).toBeInTheDocument();
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    `/api/user/games/${playing.id}`,
    expect.objectContaining({
      body: JSON.stringify({ playingOnId: system.id }),
    })
  );
  view.unmount();
  render(<BacklogPage />);
  expect(
    await screen.findByRole("button", { name: "Playing on Steam Deck" })
  ).toBeInTheDocument();
});

it("starts automatically on the single linked system", async () => {
  const user = userEvent.setup();
  const system = { id: randomUUID(), name: "Switch" };
  const next = {
    ...game("Adventure"),
    systems: [{ systemId: system.id, system }],
  };
  const playing = {
    ...next,
    status: "CURRENTLY_PLAYING",
    playingOnId: system.id,
    playingOn: system,
  };
  fetch
    .mockResolvedValueOnce(response({ nowPlaying: [], upNext: [next] }))
    .mockResolvedValueOnce(response({ userGame: playing }))
    .mockResolvedValueOnce(response({ nowPlaying: [playing], upNext: [] }));
  render(<BacklogPage />);
  await user.click(
    await screen.findByRole("button", { name: "Start playing" })
  );
  expect(
    await screen.findByRole("button", { name: "Playing on Switch" })
  ).toBeInTheDocument();
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    `/api/user/games/${next.id}`,
    expect.objectContaining({
      body: JSON.stringify({
        status: "CURRENTLY_PLAYING",
        playingOnId: system.id,
      }),
    })
  );
});

it("keeps a game in Now Playing without a system after its system is removed", async () => {
  const playing = {
    ...game("Adventure", "CURRENTLY_PLAYING"),
    playingOnId: null,
    playingOn: null,
    systems: [],
  };
  fetch.mockResolvedValueOnce(response({ nowPlaying: [playing], upNext: [] }));
  render(<BacklogPage />);
  expect(
    await screen.findByRole("button", { name: "Pick a system" })
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Return to backlog" })
  ).toBeInTheDocument();
});
