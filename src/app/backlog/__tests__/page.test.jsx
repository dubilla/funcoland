import { randomUUID } from "crypto";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import BacklogPage from "../page";
import useSystems from "@/lib/hooks/useSystems";
import { useSearchParams, useRouter } from "next/navigation";

jest.mock("@/lib/hooks/useSystems");
jest.mock("next/navigation", () => ({
  useRouter: jest.fn(),
  useSearchParams: jest.fn(),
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
  useSearchParams.mockReturnValue(new URLSearchParams());
  useRouter.mockReturnValue({ refresh: jest.fn(), push: jest.fn() });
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
  expect(await screen.findAllByText("No system yet")).toHaveLength(2);
  await user.click(screen.getByRole("button", { name: "Move Second up" }));
  await waitFor(() =>
    expect(within(rows()[0]).getByText("Second")).toBeInTheDocument()
  );
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/user/backlog",
    expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({
        id: second.id,
        anchorId: first.id,
        placement: "before",
      }),
    })
  );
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
  await user.selectOptions(
    screen.getByRole("combobox", { name: /Which system/ }),
    system.id
  );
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

const linkedGame = (title, systems, overrides = {}) => ({
  ...game(title),
  systems: systems.map(system => ({ systemId: system.id, system })),
  ...overrides,
});
const section = name => screen.getByRole("region", { name });

it("filters both sections by URL, including unassigned playing games on every linked system", async () => {
  const user = userEvent.setup();
  const systems = [
    { id: randomUUID(), name: "Switch" },
    { id: randomUUID(), name: "Steam Deck" },
  ];
  const [switchSystem, deck] = systems;
  useSystems.mockReturnValue({ systems, loading: false, error: "" });
  const playing = (title, available, playingOnId = null) =>
    linkedGame(title, available, { status: "CURRENTLY_PLAYING", playingOnId });
  const data = {
    nowPlaying: [
      playing("Switch adventure", systems, switchSystem.id),
      playing("Deck adventure", systems, deck.id),
      playing("Unassigned adventure", systems),
      playing("Deck only adventure", [deck]),
      playing("No system adventure", []),
    ],
    upNext: [
      linkedGame("Hades", systems),
      linkedGame("Hidden", [deck]),
      linkedGame("Celeste", [switchSystem]),
      linkedGame("Unlinked", []),
    ],
  };
  fetch.mockResolvedValue(response(data));
  useSearchParams.mockReturnValue(
    new URLSearchParams({ system: switchSystem.id, extra: "keep" })
  );
  const view = render(<BacklogPage />);
  await screen.findByText("Switch adventure");
  expect(within(section(/Now Playing/)).getAllByRole("listitem")).toHaveLength(
    2
  );
  expect(screen.getByText("Unassigned adventure")).toBeInTheDocument();
  expect(screen.queryByText("Deck adventure")).not.toBeInTheDocument();
  expect(screen.queryByText("No system adventure")).not.toBeInTheDocument();
  expect(
    within(section(/Up Next/))
      .getAllByRole("listitem")
      .map(row => within(row).getByRole("link").textContent)
  ).toEqual(["Hades", "Celeste"]);
  expect(
    screen.getByRole("button", { name: "Switch", pressed: true })
  ).toBeInTheDocument();

  await user.click(
    screen.getByRole("button", { name: "Steam Deck", exact: true })
  );
  expect(useRouter().push).toHaveBeenLastCalledWith(
    `/backlog?system=${deck.id}&extra=keep`,
    { scroll: false }
  );
  useSearchParams.mockReturnValue(
    new URLSearchParams({ system: deck.id, extra: "keep" })
  );
  view.rerender(<BacklogPage />);
  expect(screen.getByText("Deck adventure")).toBeInTheDocument();
  expect(screen.getByText("Unassigned adventure")).toBeInTheDocument();
  expect(screen.getByText("Deck only adventure")).toBeInTheDocument();
  expect(screen.queryByText("Switch adventure")).not.toBeInTheDocument();
  expect(screen.queryByText("Celeste")).not.toBeInTheDocument();

  view.unmount();
  render(<BacklogPage />);
  expect(await screen.findByText("Deck adventure")).toBeInTheDocument();
  expect(
    screen.getByRole("button", {
      name: "Steam Deck",
      exact: true,
      pressed: true,
    })
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "All", exact: true }));
  expect(useRouter().push).toHaveBeenLastCalledWith("/backlog?extra=keep", {
    scroll: false,
  });
  useSearchParams.mockReturnValue(new URLSearchParams());
});

it.each(["up", "down"])(
  "anchors filtered %s moves to the visible neighbor and shows the saved overall order under All",
  async direction => {
    const user = userEvent.setup();
    const system = { id: randomUUID(), name: "Switch" };
    useSystems.mockReturnValue({
      systems: [system],
      loading: false,
      error: "",
    });
    useSearchParams.mockReturnValue(new URLSearchParams({ system: system.id }));
    const hades = linkedGame("Hades", [system]);
    const hidden = [
      linkedGame("Hidden first", []),
      linkedGame("Hidden second", []),
    ];
    const celeste = linkedGame("Celeste", [system]);
    const original = [hades, ...hidden, celeste];
    const moved =
      direction === "up"
        ? [celeste, hades, ...hidden]
        : [...hidden, celeste, hades];
    fetch
      .mockResolvedValueOnce(response({ nowPlaying: [], upNext: original }))
      .mockResolvedValueOnce(response({ nowPlaying: [], upNext: moved }));
    const view = render(<BacklogPage />);
    const moving = direction === "up" ? celeste : hades;
    const anchor = direction === "up" ? hades : celeste;
    await user.click(
      await screen.findByRole("button", {
        name: `Move ${moving.game.title} ${direction}`,
      })
    );
    await screen.findByText("Backlog order saved.");
    expect(fetch).toHaveBeenLastCalledWith(
      "/api/user/backlog",
      expect.objectContaining({
        body: JSON.stringify({
          id: moving.id,
          anchorId: anchor.id,
          placement: direction === "up" ? "before" : "after",
        }),
      })
    );
    expect(
      screen.getByRole("button", { name: "Move Celeste up" })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Move Hades down" })
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "All", exact: true }));
    expect(useRouter().push).toHaveBeenLastCalledWith("/backlog", {
      scroll: false,
    });
    useSearchParams.mockReturnValue(new URLSearchParams());
    view.rerender(<BacklogPage />);
    expect(
      rows().map(row => within(row).getByRole("link").textContent)
    ).toEqual(moved.map(item => item.game.title));
  }
);

it("explains empty sections for a selected system and offers a way to add games", async () => {
  const system = { id: randomUUID(), name: "Switch" };
  useSystems.mockReturnValue({ systems: [system], loading: false, error: "" });
  useSearchParams.mockReturnValue(new URLSearchParams({ system: system.id }));
  fetch.mockResolvedValue(
    response({
      nowPlaying: [game("Elsewhere", "CURRENTLY_PLAYING")],
      upNext: [game("Hidden")],
    })
  );
  render(<BacklogPage />);
  expect(
    await screen.findByText(/Nothing playing on Switch/)
  ).toBeInTheDocument();
  expect(screen.getByText(/Nothing next on Switch/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Add games" })).toHaveAttribute(
    "href",
    "/games/add"
  );
  expect(screen.queryByText("Hidden")).not.toBeInTheDocument();
});

it("can retry loading system filters without losing the backlog", async () => {
  const user = userEvent.setup();
  const reload = jest.fn();
  useSystems.mockReturnValue({
    systems: [],
    loading: false,
    error: "Could not load your systems.",
    reload,
  });
  fetch.mockResolvedValue(
    response({ nowPlaying: [], upNext: [game("Adventure")] })
  );
  render(<BacklogPage />);
  await screen.findByText("Adventure");
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Could not load your systems."
  );
  await user.click(
    screen.getByRole("button", { name: "Retry loading systems" })
  );
  expect(reload).toHaveBeenCalled();
});

it("combines type and system filters across both sections, preserves URL state, and reloads", async () => {
  const user = userEvent.setup();
  const system = { id: randomUUID(), name: "PS5" };
  useSystems.mockReturnValue({ systems: [system], loading: false, error: "" });
  const story = (title, linked = [system], overrides = {}) =>
    linkedGame(title, linked, {
      tags: [{ tag: "story" }, { tag: "rpg" }],
      ...overrides,
    });
  const data = {
    types: ["puzzle", "rpg", "story"],
    nowPlaying: [
      story("Playing story", [system], {
        status: "CURRENTLY_PLAYING",
        playingOnId: system.id,
      }),
      story("Story elsewhere", [], { status: "CURRENTLY_PLAYING" }),
      linkedGame("Playing puzzle", [system], {
        status: "CURRENTLY_PLAYING",
        tags: [{ tag: "puzzle" }],
      }),
    ],
    upNext: [
      story("Next story"),
      story("Other story", []),
      linkedGame("Puzzle", [system], { tags: [{ tag: "puzzle" }] }),
    ],
  };
  fetch.mockResolvedValue(response(data));
  useSearchParams.mockReturnValue(
    new URLSearchParams({ type: "story", extra: "keep" })
  );
  const view = render(<BacklogPage />);
  await screen.findByText("Playing story");
  expect(screen.getByText("Story elsewhere")).toBeInTheDocument();
  expect(screen.getByText("Other story")).toBeInTheDocument();
  expect(screen.queryByText("Playing puzzle")).not.toBeInTheDocument();
  expect(screen.queryByText("Puzzle")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "PS5", exact: true }));
  expect(useRouter().push).toHaveBeenLastCalledWith(
    `/backlog?type=story&extra=keep&system=${system.id}`,
    { scroll: false }
  );
  useSearchParams.mockReturnValue(
    new URLSearchParams({ type: "story", extra: "keep", system: system.id })
  );
  view.rerender(<BacklogPage />);
  expect(screen.queryByText("Story elsewhere")).not.toBeInTheDocument();
  expect(screen.queryByText("Other story")).not.toBeInTheDocument();
  expect(screen.getByText("Next story")).toBeInTheDocument();
  view.unmount();
  render(<BacklogPage />);
  expect(await screen.findByText("Next story")).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Type" })).toHaveValue("story");
  expect(
    screen.getByRole("button", { name: "PS5", exact: true, pressed: true })
  ).toBeInTheDocument();
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Type" }),
    "rpg"
  );
  expect(useRouter().push).toHaveBeenLastCalledWith(
    `/backlog?type=rpg&extra=keep&system=${system.id}`,
    { scroll: false }
  );
  await user.selectOptions(screen.getByRole("combobox", { name: "Type" }), "");
  expect(useRouter().push).toHaveBeenLastCalledWith(
    `/backlog?extra=keep&system=${system.id}`,
    { scroll: false }
  );
});

it.each(["up", "down"])(
  "anchors combined-filter %s moves to the visible neighbor and restores the overall order",
  async direction => {
    const user = userEvent.setup();
    const system = { id: randomUUID(), name: "PS5" };
    useSystems.mockReturnValue({
      systems: [system],
      loading: false,
      error: "",
    });
    useSearchParams.mockReturnValue(
      new URLSearchParams({ type: "story", system: system.id })
    );
    const first = linkedGame("First story", [system], {
      tags: [{ tag: "story" }],
    });
    const last = linkedGame("Last story", [system], {
      tags: [{ tag: "story" }],
    });
    const hidden = [
      linkedGame("Other type", [system], { tags: [{ tag: "puzzle" }] }),
      linkedGame("Other system", [], { tags: [{ tag: "story" }] }),
    ];
    const original = [first, ...hidden, last];
    const moved =
      direction === "up" ? [last, first, ...hidden] : [...hidden, last, first];
    fetch
      .mockResolvedValueOnce(
        response({
          nowPlaying: [],
          upNext: original,
          types: ["puzzle", "story"],
        })
      )
      .mockResolvedValueOnce(
        response({ nowPlaying: [], upNext: moved, types: ["puzzle", "story"] })
      );
    const view = render(<BacklogPage />);
    const moving = direction === "up" ? last : first;
    const anchor = direction === "up" ? first : last;
    await user.click(
      await screen.findByRole("button", {
        name: `Move ${moving.game.title} ${direction}`,
      })
    );
    await screen.findByText("Backlog order saved.");
    expect(fetch).toHaveBeenLastCalledWith(
      "/api/user/backlog",
      expect.objectContaining({
        body: JSON.stringify({
          id: moving.id,
          anchorId: anchor.id,
          placement: direction === "up" ? "before" : "after",
        }),
      })
    );
    expect(
      rows().map(row => within(row).getByRole("link").textContent)
    ).toEqual(["Last story", "First story"]);
    useSearchParams.mockReturnValue(new URLSearchParams());
    view.rerender(<BacklogPage />);
    expect(
      rows().map(row => within(row).getByRole("link").textContent)
    ).toEqual(moved.map(row => row.game.title));
  }
);

it("keeps an unavailable type selected until it is cleared", async () => {
  const user = userEvent.setup();
  useSearchParams.mockReturnValue(new URLSearchParams({ type: "deleted" }));
  fetch.mockResolvedValue(
    response({ nowPlaying: [], upNext: [game("Hidden")], types: [] })
  );
  render(<BacklogPage />);
  expect(
    await screen.findByText(/Nothing next with these filters/)
  ).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Type" })).toHaveValue("deleted");
  await user.selectOptions(screen.getByRole("combobox", { name: "Type" }), "");
  expect(useRouter().push).toHaveBeenLastCalledWith("/backlog", {
    scroll: false,
  });
});
