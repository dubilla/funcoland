import { randomUUID } from 'crypto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SystemsPage from '../page';

const response = data => ({ ok: true, json: async () => data });
const createSystem = (name, position) => ({ id: randomUUID(), name, position });

beforeEach(() => {
  global.fetch = jest.fn();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(() => jest.restoreAllMocks());

it('prompts for a first system and adds a free-form name', async () => {
  const user = userEvent.setup();
  const system = createSystem('Living room PC', 0);
  fetch.mockResolvedValueOnce(response({ systems: [] })).mockResolvedValueOnce(response({ system }));
  render(<SystemsPage />);

  expect(await screen.findByText('Add your first system')).toBeInTheDocument();
  await user.type(screen.getByLabelText('System name'), 'Living room PC');
  await user.click(screen.getByRole('button', { name: 'Add system' }));

  expect(await screen.findByDisplayValue(system.name)).toBeInTheDocument();
  expect(fetch).toHaveBeenLastCalledWith('/api/user/systems', expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: system.name }) }));
});

it('renames a system and persists the new name', async () => {
  const user = userEvent.setup();
  const system = createSystem('Switch', 0);
  fetch.mockResolvedValueOnce(response({ systems: [system] })).mockResolvedValueOnce(response({ system: { ...system, name: 'Switch OLED' } }));
  render(<SystemsPage />);

  const input = await screen.findByDisplayValue('Switch');
  await user.clear(input);
  await user.type(input, 'Switch OLED');
  await user.click(screen.getByRole('button', { name: 'Save name' }));

  expect(await screen.findByText('System renamed. Its game badges have been updated.')).toBeInTheDocument();
  expect(fetch).toHaveBeenLastCalledWith(`/api/user/systems/${system.id}`, expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'Switch OLED' }) }));
});

it('saves reordered systems and keeps the old order if the request fails', async () => {
  const user = userEvent.setup();
  const first = createSystem('PS5', 0);
  const second = createSystem('Steam Deck', 1);
  fetch.mockResolvedValueOnce(response({ systems: [first, second] }))
    .mockResolvedValueOnce(response({ systems: [second, first] }))
    .mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Please try again' }) });
  render(<SystemsPage />);

  await user.click(await screen.findByRole('button', { name: 'Move Steam Deck up' }));
  await waitFor(() => expect(within(screen.getAllByRole('listitem')[0]).getByDisplayValue('Steam Deck')).toBeInTheDocument());
  expect(fetch).toHaveBeenLastCalledWith('/api/user/systems', expect.objectContaining({ body: JSON.stringify({ systemIds: [second.id, first.id] }) }));

  await user.click(screen.getByRole('button', { name: 'Move Steam Deck down' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Please try again');
  expect(within(screen.getAllByRole('listitem')[0]).getByDisplayValue('Steam Deck')).toBeInTheDocument();
});

it('requires confirmation before removing a system and explains games are kept', async () => {
  const user = userEvent.setup();
  const system = createSystem('PS5', 0);
  fetch.mockResolvedValueOnce(response({ systems: [system] })).mockResolvedValueOnce(response({ success: true }));
  render(<SystemsPage />);

  await user.click(await screen.findByRole('button', { name: 'Remove PS5' }));
  const dialog = screen.getByRole('alertdialog');
  expect(within(dialog).getByText(/All games will stay in your collection/)).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1);
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(fetch).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole('button', { name: 'Remove PS5' }));
  await user.click(within(dialog).getByRole('button', { name: 'Remove system' }));
  expect(await screen.findByText('Add your first system')).toBeInTheDocument();
  expect(fetch).toHaveBeenLastCalledWith(`/api/user/systems/${system.id}`, { method: 'DELETE' });
});
