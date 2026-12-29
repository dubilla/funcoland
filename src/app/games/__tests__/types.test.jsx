import { randomUUID } from 'crypto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GamesPage from '../page';
import useSystems from '@/lib/hooks/useSystems';

const mockPush = jest.fn();
let mockSearchParams = '';

jest.mock('@/lib/hooks/useSystems');
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mockSearchParams),
  useRouter: () => ({ push: mockPush }),
}));

const system = { id: randomUUID(), name: 'PS5', position: 0 };
const games = [
  { title: 'Story backlog', status: 'BACKLOG', tags: ['story', 'adventure'], systems: [] },
  { title: 'Story on PS5', status: 'BACKLOG', tags: ['story'], systems: [{ system }] },
  { title: 'Finished story', status: 'COMPLETED', tags: ['story'], systems: [] },
  { title: 'Puzzle backlog', status: 'BACKLOG', tags: ['puzzle'], systems: [] },
].map(({ title, tags, ...game }) => ({
  id: randomUUID(),
  progressPercent: 0,
  ...game,
  tags: tags.map(tag => ({ tag })),
  game: { title, coverImageUrl: null },
}));

beforeEach(() => {
  jest.resetAllMocks();
  mockSearchParams = '';
  useSystems.mockReturnValue({ systems: [system], loading: false, error: '', reload: jest.fn() });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ userGames: games }) });
});

it('filters by type alone after loading and after a reload', async () => {
  mockSearchParams = 'type=story';
  const view = render(<GamesPage />);
  await screen.findByRole('heading', { name: 'Story backlog' });
  expect(screen.getByRole('heading', { name: 'Story on PS5' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Finished story' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Puzzle backlog' })).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Type' })).toHaveValue('story');

  view.unmount();
  render(<GamesPage />);
  await screen.findByRole('heading', { name: 'Story backlog' });
  expect(screen.getByRole('combobox', { name: 'Type' })).toHaveValue('story');
  expect(screen.queryByRole('heading', { name: 'Puzzle backlog' })).not.toBeInTheDocument();
});

it('combines type, status, and no-system filters while listing types across the collection', async () => {
  mockSearchParams = 'status=BACKLOG&system=none&type=story';
  render(<GamesPage />);
  await screen.findByRole('heading', { name: 'Story backlog' });
  for (const title of ['Story on PS5', 'Finished story', 'Puzzle backlog']) {
    expect(screen.queryByRole('heading', { name: title })).not.toBeInTheDocument();
  }
  const typeFilter = screen.getByRole('combobox', { name: 'Type' });
  expect(within(typeFilter).getAllByRole('option').map(option => option.textContent)).toEqual([
    'All types', 'adventure', 'puzzle', 'story',
  ]);
  expect(screen.getByRole('checkbox', { name: 'No system yet' })).toBeChecked();
});

it('keeps other URL filters when changing or clearing types and when changing status or system', async () => {
  const user = userEvent.setup();
  mockSearchParams = 'status=BACKLOG&system=none&from=backlog';
  const view = render(<GamesPage />);
  await screen.findByRole('heading', { name: 'Story backlog' });
  await user.selectOptions(screen.getByRole('combobox', { name: 'Type' }), 'story');
  expect(mockPush).toHaveBeenLastCalledWith('/games?status=BACKLOG&system=none&from=backlog&type=story', { scroll: false });

  mockSearchParams = 'status=BACKLOG&system=none&from=backlog&type=story';
  view.rerender(<GamesPage />);
  await user.click(screen.getByRole('button', { name: 'COMPLETED' }));
  expect(mockPush).toHaveBeenLastCalledWith('/games?status=COMPLETED&system=none&from=backlog&type=story', { scroll: false });
  await user.click(screen.getByRole('checkbox', { name: 'No system yet' }));
  expect(mockPush).toHaveBeenLastCalledWith('/games?status=BACKLOG&from=backlog&type=story', { scroll: false });
  await user.selectOptions(screen.getByRole('combobox', { name: 'Type' }), '');
  expect(mockPush).toHaveBeenLastCalledWith('/games?status=BACKLOG&system=none&from=backlog', { scroll: false });
});
