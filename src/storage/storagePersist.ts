export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!storage || typeof storage.persist !== 'function') {
      return false;
    }
    if (typeof storage.persisted === 'function') {
      const already = await storage.persisted();
      if (already) return true;
    }
    return await storage.persist();
  } catch {
    return false;
  }
}
