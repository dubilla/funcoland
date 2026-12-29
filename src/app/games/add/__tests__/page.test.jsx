import { randomUUID } from "crypto";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AddGame from "../page";
import useSystems from "@/lib/hooks/useSystems";

jest.mock("@/lib/hooks/useSystems");
jest.mock("@/components/GameSearch", () => ({
  __esModule: true,
  default: ({ onGameSelect }) => (
    <button
      onClick={() =>
        onGameSelect({ id: require("crypto").randomUUID(), title: "Celeste" })
      }
    >
      Select Celeste
    </button>
  ),
  getGameMeta: () => [],
}));

it("shows a duplicate message and link to the existing library entry instead of reporting success", async () => {
  const user = userEvent.setup();
  const userGameId = randomUUID();
  useSystems.mockReturnValue({
    systems: [],
    loading: false,
    error: "",
    reload: jest.fn(),
  });
  window.matchMedia = jest.fn(() => ({ matches: false }));
  global.fetch = jest.fn(async url =>
    url === "/api/user/tags"
      ? { ok: true, json: async () => ({ tags: ["story"] }) }
      : {
          ok: false,
          status: 409,
          json: async () => ({
            error: "Game is already in your library",
            userGameId,
          }),
        }
  );
  render(<AddGame />);
  expect(fetch).toHaveBeenCalledWith("/api/user/tags");
  expect(screen.queryByText("Queue")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Select Celeste" }));
  await user.click(screen.getByRole("button", { name: "Add to Collection" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Celeste is already in your library."
  );
  expect(
    screen.getByRole("link", { name: "View game in your library →" })
  ).toHaveAttribute("href", `/games/${userGameId}/edit`);
  expect(screen.queryByText("Recently Added")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Select Celeste" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));

it("adds a currently playing game with its only available system", async () => {
  const user = userEvent.setup();
  const system = { id: randomUUID(), name: "Steam Deck" };
  useSystems.mockReturnValue({
    systems: [system],
    loading: false,
    error: "",
    reload: jest.fn(),
  });
  window.matchMedia = jest.fn(() => ({ matches: false }));
  global.fetch = jest.fn(async url =>
    url === "/api/user/tags"
      ? { ok: true, json: async () => ({ tags: ["story"] }) }
      : {
          ok: true,
          json: async () => ({ userGame: { id: randomUUID() } }),
        }
  );
  render(<AddGame />);
  await user.click(screen.getByRole("button", { name: "Select Celeste" }));
  await user.selectOptions(
    screen.getAllByRole("combobox")[0],
    "CURRENTLY_PLAYING"
  );
  await user.click(screen.getByRole("checkbox", { name: "Steam Deck" }));
  await user.click(screen.getByRole("button", { name: "Start playing" }));
  expect(await screen.findByText("Recently Added")).toBeInTheDocument();
  expect(
    JSON.parse(
      fetch.mock.calls.find(([, options]) => options?.method === "POST")[1].body
    )
  ).toMatchObject({
    status: "CURRENTLY_PLAYING",
    systemIds: [system.id],
    playingOnId: system.id,
  });
});

it("adds multiple types with a game and offers new types for the next game", async () => {
  const user = userEvent.setup();
  useSystems.mockReturnValue({
    systems: [],
    loading: false,
    error: "",
    reload: jest.fn(),
  });
  window.matchMedia = jest.fn(() => ({ matches: false }));
  global.fetch = jest.fn(async url =>
    url === "/api/user/tags"
      ? { ok: true, json: async () => ({ tags: ["story"] }) }
      : { ok: true, json: async () => ({ userGame: { id: randomUUID() } }) }
  );
  render(<AddGame />);
  await user.click(screen.getByRole("button", { name: "Select Celeste" }));
  const input = screen.getByPlaceholderText("Add a type...");
  await user.click(input);
  await user.click(await screen.findByRole("button", { name: "story" }));
  await user.type(input, "  Platformer  {Enter}");
  await user.click(screen.getByRole("button", { name: "Add to Collection" }));
  expect(await screen.findByText("Recently Added")).toBeInTheDocument();
  const post = fetch.mock.calls.find(
    ([, options]) => options?.method === "POST"
  );
  expect(JSON.parse(post[1].body).tags).toEqual(["story", "platformer"]);

  await user.click(screen.getByRole("button", { name: "Select Celeste" }));
  await user.click(screen.getByPlaceholderText("Add a type..."));
  expect(
    screen.getByRole("button", { name: "platformer" })
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Remove story type" })
  ).not.toBeInTheDocument();
});
