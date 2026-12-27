import { randomUUID } from 'crypto';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameCard from '../GameCard';

it('shows a legacy status as backlog and starts the game with a supported status', async () => {
  const user = userEvent.setup();
  const userGame = { id: randomUUID(), game: { title: 'Adventure' }, status: 'WISHLIST', progressPercent: 0, systems: [] };
  const updated = { ...userGame, status: 'CURRENTLY_PLAYING' };
  const onUpdate = jest.fn();
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ userGame: updated }) });
  render(<GameCard userGame={userGame} onUpdate={onUpdate} onRemove={jest.fn()} />);

  expect(screen.getByText('Backlog')).toBeInTheDocument();
  expect(screen.getByText('No system yet')).toBeInTheDocument();
  expect(screen.queryByText('Wishlist')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Playing' }));
  expect(fetch).toHaveBeenCalledWith(`/api/user/games/${userGame.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'CURRENTLY_PLAYING' }),
  });
  expect(onUpdate).toHaveBeenCalledWith(updated);
});
