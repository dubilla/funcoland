import { STATE_TRANSITIONS, isValidTransition, getValidTransitions } from '../gameService';

const statuses = ['BACKLOG', 'CURRENTLY_PLAYING', 'COMPLETED', 'ABANDONED'];

describe('State Machine', () => {
  it('offers only progress states', () => {
    expect(STATE_TRANSITIONS).toEqual({
      BACKLOG: ['CURRENTLY_PLAYING'],
      CURRENTLY_PLAYING: ['BACKLOG', 'COMPLETED', 'ABANDONED'],
      COMPLETED: ['CURRENTLY_PLAYING'],
      ABANDONED: ['BACKLOG', 'CURRENTLY_PLAYING'],
    });
  });

  it.each(statuses)('validates every transition from %s', from => {
    for (const to of statuses) {
      expect(isValidTransition(from, to)).toBe(STATE_TRANSITIONS[from].includes(to));
    }
    expect(getValidTransitions(from)).toEqual(STATE_TRANSITIONS[from]);
  });

  it.each(['WISHLIST', 'UNKNOWN', null])('treats stored status %s as backlog', from => {
    expect(getValidTransitions(from)).toEqual(['CURRENTLY_PLAYING']);
    expect(isValidTransition(from, 'CURRENTLY_PLAYING')).toBe(true);
    expect(isValidTransition(from, 'COMPLETED')).toBe(false);
  });

  it.each(['WISHLIST', 'UNKNOWN', 'toString', null])('rejects destination %s', to => {
    for (const from of statuses) expect(isValidTransition(from, to)).toBe(false);
  });
});
