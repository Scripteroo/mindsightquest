/**
 * Persistent-storage requests (`navigator.storage`). Browsers may evict ordinary site data
 * (Safari after weeks without use, any browser under storage pressure); a granted request
 * protects it. The app only reports what the browser actually answered.
 */
export interface StorageManagerLike {
  readonly persist?: () => Promise<boolean>;
  readonly persisted?: () => Promise<boolean>;
}

/** `persistent`: the browser granted it. `best-effort`: may be cleared. `unknown`: no API. */
export type Durability = 'persistent' | 'best-effort' | 'unknown';

/** Current state, without asking the user anything. */
export async function currentDurability(manager: StorageManagerLike | null): Promise<Durability> {
  if (typeof manager?.persisted !== 'function') return 'unknown';
  try {
    return (await manager.persisted()) ? 'persistent' : 'best-effort';
  } catch {
    return 'unknown';
  }
}

/** Asks for persistent storage (some browsers show a prompt) unless already granted. */
export async function requestDurability(manager: StorageManagerLike | null): Promise<Durability> {
  const current = await currentDurability(manager);
  if (current === 'persistent' || typeof manager?.persist !== 'function') return current;
  try {
    return (await manager.persist()) ? 'persistent' : 'best-effort';
  } catch {
    return current;
  }
}
