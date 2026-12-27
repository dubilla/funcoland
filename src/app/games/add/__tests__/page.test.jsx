import { randomUUID } from 'crypto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AddGame from '../page';
import useSystems from '@/lib/hooks/useSystems';

jest.mock('@/lib/hooks/useSystems');
jest.mock('@/components/GameSearch', () => ({
  __esModule: true,
  default: ({ onGameSelect }) => <button onClick={() => onGameSelect({ id: require('crypto').randomUUID(), title: 'Celeste' })}>Select Celeste</button>,
  getGameMeta: () => [],
}));

it('shows a duplicate message and link to the existing library entry instead of reporting success', async () => {
  const user = userEvent.setup();
  const userGameId = randomUUID();
  useSystems.mockReturnValue({ systems: [], loading: false, error: '', reload: jest.fn() });
  window.matchMedia = jest.fn(() => ({ matches: false }));
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ queues: [] }) })
    .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: 'Game is already in your library', userGameId }) });
  render(<AddGame />);
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/user/queues'));
  await user.click(screen.getByRole('button', { name: 'Select Celeste' }));
  await user.click(screen.getByRole('button', { name: 'Add to Collection' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Celeste is already in your library.');
  expect(screen.getByRole('link', { name: 'View game in your library →' })).toHaveAttribute('href', `/games/${userGameId}/edit`);
  expect(screen.queryByText('Recently Added')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Select Celeste' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
