import type { StorageBackend } from '../../src/persistence/backend';

/** In-memory StorageBackend. `data` is the whole "device" and can be inspected or seeded. */
export class MemoryBackend implements StorageBackend {
  readonly data: Map<string, string>;
  /** Every successful setItem, in order: [key, value]. */
  readonly writes: [string, string][] = [];
  /** After every successful write: the whole storage, serialized (what a reader would see). */
  readonly states: string[] = [];

  constructor(seed: Record<string, string> = {}) {
    this.data = new Map(Object.entries(seed));
  }

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value);
    this.writes.push([key, value]);
    this.states.push(JSON.stringify([...this.data.entries()].sort()));
  }

  removeItem(key: string): void {
    this.data.delete(key);
    this.states.push(JSON.stringify([...this.data.entries()].sort()));
  }

  keys(): string[] {
    return [...this.data.keys()];
  }

  json(key: string): unknown {
    const raw = this.data.get(key);
    return raw === undefined ? undefined : JSON.parse(raw);
  }
}

/** A DOMException-like quota error, as browsers throw from setItem. */
export function quotaError(): Error {
  const e = new Error('The quota has been exceeded.');
  e.name = 'QuotaExceededError';
  return e;
}

/** Reads work; writes throw QuotaExceededError while `full` is true. */
export class FullBackend extends MemoryBackend {
  full = true;

  override setItem(key: string, value: string): void {
    if (this.full) throw quotaError();
    super.setItem(key, value);
  }
}

/** Every operation throws, like a blocked or disabled localStorage. */
export const blockedBackend: StorageBackend = {
  getItem: () => {
    throw new Error('SecurityError: The operation is insecure.');
  },
  setItem: () => {
    throw new Error('SecurityError: The operation is insecure.');
  },
  removeItem: () => {
    throw new Error('SecurityError: The operation is insecure.');
  },
  keys: () => {
    throw new Error('SecurityError: The operation is insecure.');
  },
};
