import { randomUUID } from "crypto";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import EditGame from "../page";
import useSystems from "@/lib/hooks/useSystems";

jest.mock("@/lib/hooks/useSystems");
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));
jest.mock("@/components/GameSystemsEditor", () => ({
  __esModule: true,
  default: () => null,
}));

function mockRequests(userGame, patchResponse) {
  global.fetch = jest.fn(async (_url, options) => {
    if (options?.method === "PATCH") return patchResponse;
    if (_url === "/api/user/tags")
      return { ok: true, json: async () => ({ tags: [] }) };
    return { ok: true, json: async () => ({ userGame }) };
  });
}

beforeEach(() => {
  useSystems.mockReturnValue({
    systems: [],
    loading: false,
    error: "",
    reload: jest.fn(),
  });
});

it("only changes a backlog game to playing after a successful start", async () => {
  const user = userEvent.setup();
  const system = { id: randomUUID(), name: "Steam Deck" };
  const userGame = {
    id: randomUUID(),
    status: "BACKLOG",
    progressPercent: 0,
    game: { title: "Celeste" },
    systems: [{ systemId: system.id, system }],
  };
  mockRequests(userGame, {
    ok: false,
    json: async () => ({ error: "Could not start game" }),
  });
  render(<EditGame params={{ id: userGame.id }} />);
  await user.click(
    await screen.findByRole("button", { name: "Start playing" })
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not start game"
  );
  expect(
    screen.getByRole("button", { name: "Start playing" })
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Update Progress" })
  ).not.toBeInTheDocument();
  expect(
    JSON.parse(
      fetch.mock.calls.find(([, options]) => options?.method === "PATCH")[1]
        .body
    )
  ).toMatchObject({ status: "CURRENTLY_PLAYING", playingOnId: system.id });
});

it("requires the system selection when changing another status to playing", async () => {
  const user = userEvent.setup();
  const systems = ["Steam Deck", "Switch"].map(name => ({
    id: randomUUID(),
    name,
  }));
  useSystems.mockReturnValue({
    systems,
    loading: false,
    error: "",
    reload: jest.fn(),
  });
  const userGame = {
    id: randomUUID(),
    status: "COMPLETED",
    progressPercent: 50,
    game: { title: "Celeste" },
    systems: systems.map(system => ({ systemId: system.id, system })),
  };
  mockRequests(userGame, {
    ok: true,
    json: async () => ({
      userGame: {
        ...userGame,
        status: "CURRENTLY_PLAYING",
        playingOnId: systems[1].id,
        playingOn: systems[1],
      },
    }),
  });
  render(<EditGame params={{ id: userGame.id }} />);
  await screen.findByRole("button", { name: "Update Progress" });
  const statusSelect = screen.getByRole("combobox", { name: "Status" });
  await user.selectOptions(statusSelect, "CURRENTLY_PLAYING");
  fireEvent.submit(statusSelect.closest("form"));
  expect(
    fetch.mock.calls.filter(([, options]) => options?.method === "PATCH")
  ).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "Start playing" }));
  const picker = screen.getByRole("combobox", {
    name: "Which system are you playing Celeste on?",
  });
  await user.selectOptions(picker, systems[1].id);
  await user.click(
    screen.getByRole("button", { name: "Start on this system" })
  );
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Playing on Switch" })
    ).toBeInTheDocument()
  );
  expect(
    JSON.parse(
      fetch.mock.calls.find(([, options]) => options?.method === "PATCH")[1]
        .body
    )
  ).toMatchObject({ status: "CURRENTLY_PLAYING", playingOnId: systems[1].id });
});
