import { describe, expect, it, vi } from 'vitest';
import { currentDurability, requestDurability } from '../../../src/persistence/durability';
import { isQuotaError, webStorageBackend } from '../../../src/persistence/backend';

describe('persistent storage requests', () => {
  it('reports unknown without the API, and never claims persistence', async () => {
    expect(await currentDurability(null)).toBe('unknown');
    expect(await requestDurability(null)).toBe('unknown');
    expect(await requestDurability({})).toBe('unknown');
  });

  it('checks without asking, and asks only when not already persistent', async () => {
    const persist = vi.fn(() => Promise.resolve(true));
    expect(await currentDurability({ persisted: () => Promise.resolve(false), persist })).toBe(
      'best-effort',
    );
    expect(persist).not.toHaveBeenCalled();

    expect(await requestDurability({ persisted: () => Promise.resolve(true), persist })).toBe(
      'persistent',
    );
    expect(persist).not.toHaveBeenCalled();

    expect(await requestDurability({ persisted: () => Promise.resolve(false), persist })).toBe(
      'persistent',
    );
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('reports best-effort when the browser declines', async () => {
    const manager = {
      persisted: () => Promise.resolve(false),
      persist: () => Promise.resolve(false),
    };
    expect(await requestDurability(manager)).toBe('best-effort');
  });

  it('treats errors as "no promise made"', async () => {
    const manager = {
      persisted: () => Promise.resolve(false),
      persist: () => Promise.reject(new Error('nope')),
    };
    expect(await requestDurability(manager)).toBe('best-effort');
    expect(await currentDurability({ persisted: () => Promise.reject(new Error('x')) })).toBe(
      'unknown',
    );
  });
});

describe('web storage backend', () => {
  it('reaches storage lazily, so a blocked localStorage throws per call instead of at startup', () => {
    const get = vi.fn(() => {
      throw new Error('SecurityError');
    });
    const backend = webStorageBackend(get);
    expect(get).not.toHaveBeenCalled();
    expect(() => backend.getItem('k')).toThrow('SecurityError');
  });

  it('lists keys', () => {
    const data = new Map([
      ['a', '1'],
      ['b', '2'],
    ]);
    const backend = webStorageBackend(() => ({
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => data.set(k, v),
      removeItem: (k) => data.delete(k),
      key: (i) => [...data.keys()][i] ?? null,
      get length() {
        return data.size;
      },
    }));
    expect(backend.keys()).toEqual(['a', 'b']);
  });

  it.each([
    [{ name: 'QuotaExceededError' }, true],
    [{ name: 'NS_ERROR_DOM_QUOTA_REACHED' }, true],
    [{ code: 22 }, true],
    [{ name: 'SecurityError' }, false],
    ['string', false],
  ])('isQuotaError(%j) → %s', (error, expected) => {
    expect(isQuotaError(error)).toBe(expected);
  });
});
