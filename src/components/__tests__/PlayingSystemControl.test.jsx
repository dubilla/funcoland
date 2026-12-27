import { randomUUID } from "crypto";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PlayingSystemControl from "../PlayingSystemControl";
import useSystems from "@/lib/hooks/useSystems";

jest.mock("@/lib/hooks/useSystems");
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));

const systems = [
  { id: randomUUID(), name: "Switch" },
  { id: randomUUID(), name: "PC" },
];
const game = (available = []) => ({
  id: randomUUID(),
  game: { title: "Adventure" },
  systems: available.map(system => ({ systemId: system.id, system })),
});

beforeEach(() => {
  jest.resetAllMocks();
  useSystems.mockReturnValue({
    systems,
    loading: false,
    error: "",
    reload: jest.fn(),
  });
});

it("starts on the only available system without opening a picker", async () => {
  const user = userEvent.setup();
  const onSave = jest.fn();
  render(
    <PlayingSystemControl
      userGame={game([systems[0]])}
      starting
      onSave={onSave}
    />
  );
  await user.click(screen.getByRole("button", { name: "Start playing" }));
  expect(onSave).toHaveBeenCalledWith(systems[0].id);
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});

it("requires a choice when starting a game on several systems", async () => {
  const user = userEvent.setup();
  const onSave = jest.fn();
  render(
    <PlayingSystemControl userGame={game(systems)} starting onSave={onSave} />
  );
  await user.click(screen.getByRole("button", { name: "Start playing" }));
  expect(onSave).not.toHaveBeenCalled();
  expect(
    screen.getByRole("button", { name: "Start on this system" })
  ).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: "Skip for now" })
  ).not.toBeInTheDocument();
  await user.selectOptions(screen.getByRole("combobox"), systems[1].id);
  await user.click(
    screen.getByRole("button", { name: "Start on this system" })
  );
  expect(onSave).toHaveBeenCalledWith(systems[1].id);
});

it.each(["pick", "skip"])(
  "allows a game with no availability to %s a system",
  async choice => {
    const user = userEvent.setup();
    const onSave = jest.fn();
    render(<PlayingSystemControl userGame={game()} starting onSave={onSave} />);
    await user.click(screen.getByRole("button", { name: "Start playing" }));
    if (choice === "pick") {
      await user.selectOptions(screen.getByRole("combobox"), systems[0].id);
      await user.click(
        screen.getByRole("button", { name: "Start on this system" })
      );
      expect(onSave).toHaveBeenCalledWith(systems[0].id);
    } else {
      await user.click(screen.getByRole("button", { name: "Skip for now" }));
      expect(onSave).toHaveBeenCalledWith(null);
    }
  }
);

it("can skip when the user has no systems and offers a way to add one", async () => {
  const user = userEvent.setup();
  useSystems.mockReturnValue({
    systems: [],
    loading: false,
    error: "",
    reload: jest.fn(),
  });
  const onSave = jest.fn();
  render(<PlayingSystemControl userGame={game()} starting onSave={onSave} />);
  await user.click(screen.getByRole("button", { name: "Start playing" }));
  expect(screen.getByRole("link", { name: "Add a system" })).toHaveAttribute(
    "href",
    "/systems"
  );
  await user.click(screen.getByRole("button", { name: "Skip for now" }));
  expect(onSave).toHaveBeenCalledWith(null);
});

it("shows an existing playing game as Pick a system and lets it select any user system", async () => {
  const user = userEvent.setup();
  const onSave = jest.fn();
  render(
    <PlayingSystemControl userGame={game([systems[0]])} onSave={onSave} />
  );
  await user.click(screen.getByRole("button", { name: "Pick a system" }));
  await user.selectOptions(screen.getByRole("combobox"), systems[1].id);
  await user.click(screen.getByRole("button", { name: "Save system" }));
  expect(onSave).toHaveBeenCalledWith(systems[1].id);
});

it("keeps the choice and shows an error when saving fails", async () => {
  const user = userEvent.setup();
  const onSave = jest
    .fn()
    .mockRejectedValueOnce(new Error("Could not save system"))
    .mockResolvedValueOnce();
  render(
    <PlayingSystemControl userGame={game(systems)} starting onSave={onSave} />
  );
  await user.click(screen.getByRole("button", { name: "Start playing" }));
  await user.selectOptions(screen.getByRole("combobox"), systems[0].id);
  await user.click(
    screen.getByRole("button", { name: "Start on this system" })
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not save system"
  );
  expect(screen.getByRole("combobox")).toHaveValue(systems[0].id);
  await user.click(
    screen.getByRole("button", { name: "Start on this system" })
  );
  await waitFor(() =>
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  );
});

it("reports system load errors, retries, and allows skipping when none are linked", async () => {
  const user = userEvent.setup();
  const reload = jest.fn();
  const onSave = jest.fn();
  useSystems.mockReturnValue({
    systems: [],
    loading: false,
    error: "Could not load systems",
    reload,
  });
  render(<PlayingSystemControl userGame={game()} starting onSave={onSave} />);
  await user.click(screen.getByRole("button", { name: "Start playing" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Could not load systems");
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(reload).toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Skip for now" }));
  expect(onSave).toHaveBeenCalledWith(null);
});
