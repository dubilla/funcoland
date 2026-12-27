import { randomUUID } from "crypto";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import GameSystemsEditor from "../GameSystemsEditor";
import useSystems from "@/lib/hooks/useSystems";

jest.mock("@/lib/hooks/useSystems");

const systems = [
  { id: randomUUID(), name: "Steam Deck", position: 0 },
  { id: randomUUID(), name: "Switch", position: 1 },
];

beforeEach(() => {
  jest.resetAllMocks();
  useSystems.mockReturnValue({
    systems,
    loading: false,
    error: "",
    reload: jest.fn(),
  });
});

it("loads saved systems, saves a changed selection and restores it on remount", async () => {
  const user = userEvent.setup();
  const userGame = { id: randomUUID(), systems: [{ systemId: systems[0].id }] };
  const updatedGame = { ...userGame, systems: [{ systemId: systems[1].id }] };
  const onUpdate = jest.fn();
  global.fetch = jest
    .fn()
    .mockResolvedValue({
      ok: true,
      json: async () => ({ userGame: updatedGame }),
    });
  const { unmount } = render(
    <GameSystemsEditor userGame={userGame} onUpdate={onUpdate} />
  );

  expect(screen.getByRole("checkbox", { name: "Steam Deck" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Switch" })).not.toBeChecked();
  await user.click(screen.getByRole("checkbox", { name: "Steam Deck" }));
  await user.click(screen.getByRole("checkbox", { name: "Switch" }));
  await user.click(screen.getByRole("button", { name: "Save Systems" }));

  expect(await screen.findByRole("status")).toHaveTextContent("Systems saved.");
  expect(fetch).toHaveBeenCalledWith(`/api/user/games/${userGame.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ systemIds: [systems[1].id] }),
  });
  expect(onUpdate).toHaveBeenCalledWith(updatedGame);

  unmount();
  render(<GameSystemsEditor userGame={updatedGame} onUpdate={onUpdate} />);
  expect(
    screen.getByRole("checkbox", { name: "Steam Deck" })
  ).not.toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Switch" })).toBeChecked();
});

it("selects a newly added playing system when the saved game changes", async () => {
  const user = userEvent.setup();
  const userGame = { id: randomUUID(), systems: [{ systemId: systems[0].id }] };
  const updatedGame = {
    ...userGame,
    playingOnId: systems[1].id,
    systems: systems.map(system => ({ systemId: system.id })),
  };
  const onUpdate = jest.fn();
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ userGame: updatedGame }),
  });
  const { rerender } = render(
    <GameSystemsEditor userGame={userGame} onUpdate={onUpdate} />
  );

  expect(screen.getByRole("checkbox", { name: "Switch" })).not.toBeChecked();
  rerender(<GameSystemsEditor userGame={updatedGame} onUpdate={onUpdate} />);

  expect(screen.getByRole("checkbox", { name: "Steam Deck" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Switch" })).toBeChecked();
  await user.click(screen.getByRole("button", { name: "Save Systems" }));

  expect(await screen.findByRole("status")).toHaveTextContent("Systems saved.");
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
    systemIds: systems.map(system => system.id),
  });
});

it("allows clearing every system from a game", async () => {
  const user = userEvent.setup();
  const userGame = { id: randomUUID(), systems: [{ systemId: systems[0].id }] };
  global.fetch = jest
    .fn()
    .mockResolvedValue({
      ok: true,
      json: async () => ({ userGame: { ...userGame, systems: [] } }),
    });
  render(<GameSystemsEditor userGame={userGame} onUpdate={jest.fn()} />);

  await user.click(screen.getByRole("checkbox", { name: "Steam Deck" }));
  await user.click(screen.getByRole("button", { name: "Save Systems" }));

  expect(await screen.findByRole("status")).toHaveTextContent("Systems saved.");
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ systemIds: [] });
});

it("offers a systems link when the user has none", () => {
  useSystems.mockReturnValue({
    systems: [],
    loading: false,
    error: "",
    reload: jest.fn(),
  });
  render(
    <GameSystemsEditor
      userGame={{ id: randomUUID(), systems: [] }}
      onUpdate={jest.fn()}
    />
  );

  expect(screen.getByRole("link", { name: "Add a system" })).toHaveAttribute(
    "href",
    "/systems"
  );
  expect(screen.getByRole("button", { name: "Save Systems" })).toBeDisabled();
});
