// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { applyRealtimeEvent, syncStatusFromChannel, attachRefetchTriggers } from './data';

const t = (id, date, extras = {}) => ({
  id,
  etf: 'VOO',
  date,
  price: '100.00',
  quantity: '1',
  created_at: `${date}T00:00:00Z`,
  ...extras,
});

describe('applyRealtimeEvent', () => {
  it('INSERT: prepends a new row sorted by date desc, created_at desc', () => {
    const prev = [t('a', '2026-01-02'), t('b', '2026-01-01')];
    const next = applyRealtimeEvent(prev, {
      eventType: 'INSERT',
      new: t('c', '2026-01-03'),
    });
    expect(next.map((r) => r.id)).toEqual(['c', 'a', 'b']);
  });

  it('INSERT: inserts in the correct middle position by date', () => {
    const prev = [t('a', '2026-01-03'), t('b', '2026-01-01')];
    const next = applyRealtimeEvent(prev, {
      eventType: 'INSERT',
      new: t('c', '2026-01-02'),
    });
    expect(next.map((r) => r.id)).toEqual(['a', 'c', 'b']);
  });

  it('INSERT: returns prev unchanged when id already present (self-echo)', () => {
    const prev = [t('a', '2026-01-01')];
    const next = applyRealtimeEvent(prev, {
      eventType: 'INSERT',
      new: t('a', '2026-01-01'),
    });
    expect(next).toBe(prev);
  });

  it('UPDATE: replaces the row with the same id', () => {
    const prev = [t('a', '2026-01-02'), t('b', '2026-01-01')];
    const updated = { ...t('a', '2026-01-02'), price: '999.99' };
    const next = applyRealtimeEvent(prev, { eventType: 'UPDATE', new: updated });
    expect(next.find((r) => r.id === 'a').price).toBe('999.99');
    expect(next).toHaveLength(2);
  });

  it('UPDATE: re-sorts when the row date changes', () => {
    const prev = [t('a', '2026-01-03'), t('b', '2026-01-02'), t('c', '2026-01-01')];
    const moved = { ...t('c', '2026-01-04') };
    const next = applyRealtimeEvent(prev, { eventType: 'UPDATE', new: moved });
    expect(next.map((r) => r.id)).toEqual(['c', 'a', 'b']);
  });

  it('UPDATE: prepends the row when id is not found (cross-client race)', () => {
    const prev = [t('a', '2026-01-01')];
    const next = applyRealtimeEvent(prev, {
      eventType: 'UPDATE',
      new: t('z', '2026-01-05'),
    });
    expect(next.map((r) => r.id)).toEqual(['z', 'a']);
  });

  it('DELETE: removes the row with the matching id', () => {
    const prev = [t('a', '2026-01-02'), t('b', '2026-01-01')];
    const next = applyRealtimeEvent(prev, {
      eventType: 'DELETE',
      old: { id: 'a' },
    });
    expect(next.map((r) => r.id)).toEqual(['b']);
  });

  it('DELETE: returns prev unchanged when id is not present', () => {
    const prev = [t('a', '2026-01-01')];
    const next = applyRealtimeEvent(prev, {
      eventType: 'DELETE',
      old: { id: 'z' },
    });
    expect(next).toBe(prev);
  });

  it('ignores unknown event types', () => {
    const prev = [t('a', '2026-01-01')];
    const next = applyRealtimeEvent(prev, { eventType: 'TRUNCATE' });
    expect(next).toBe(prev);
  });
});

describe('syncStatusFromChannel', () => {
  it('maps SUBSCRIBED to live', () => {
    expect(syncStatusFromChannel('SUBSCRIBED')).toBe('live');
  });

  it('maps CHANNEL_ERROR, TIMED_OUT, and CLOSED to error', () => {
    expect(syncStatusFromChannel('CHANNEL_ERROR')).toBe('error');
    expect(syncStatusFromChannel('TIMED_OUT')).toBe('error');
    expect(syncStatusFromChannel('CLOSED')).toBe('error');
  });

  it('maps anything else to connecting', () => {
    expect(syncStatusFromChannel('JOINING')).toBe('connecting');
    expect(syncStatusFromChannel(undefined)).toBe('connecting');
  });
});

describe('attachRefetchTriggers', () => {
  const setVisibility = (state) => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => state,
    });
  };

  it('calls refetch when the document becomes visible', () => {
    const refetch = vi.fn();
    const detach = attachRefetchTriggers(refetch);
    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refetch).toHaveBeenCalledTimes(1);
    detach();
  });

  it('does not call refetch when the document becomes hidden', () => {
    const refetch = vi.fn();
    const detach = attachRefetchTriggers(refetch);
    setVisibility('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refetch).not.toHaveBeenCalled();
    detach();
  });

  it('calls refetch when the browser comes back online', () => {
    const refetch = vi.fn();
    const detach = attachRefetchTriggers(refetch);
    window.dispatchEvent(new Event('online'));
    expect(refetch).toHaveBeenCalledTimes(1);
    detach();
  });

  it('stops listening after detach', () => {
    const refetch = vi.fn();
    const detach = attachRefetchTriggers(refetch);
    detach();
    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    expect(refetch).not.toHaveBeenCalled();
  });
});
