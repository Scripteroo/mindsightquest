/**
 * Synchronous key/value storage. Any method may throw: storage can be unavailable (blocked,
 * private mode, disabled) or full (QuotaExceededError).
 */
export interface StorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  keys(): string[];
}

/** Web Storage minus what we don't use, so tests and other stores can stand in. */
export interface WebStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

/**
 * Wraps `localStorage`. `get` is called on every operation, because merely reading
 * `window.localStorage` throws in some browsers when storage is blocked.
 */
export function webStorageBackend(get: () => WebStorageLike): StorageBackend {
  return {
    getItem: (key) => get().getItem(key),
    setItem: (key, value) => {
      get().setItem(key, value);
    },
    removeItem: (key) => {
      get().removeItem(key);
    },
    keys: () => {
      const storage = get();
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key !== null) keys.push(key);
      }
      return keys;
    },
  };
}

/** True for the errors browsers throw when a write exceeds the storage quota. */
export function isQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, code } = error as { name?: unknown; code?: unknown };
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014
  );
}
