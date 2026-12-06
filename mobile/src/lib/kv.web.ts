/**
 * Browser stand-in for `expo-sqlite/kv-store`, used only by the web preview.
 * Same surface as the native store, backed by localStorage.
 */
function read(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, value);
  } catch {
    // Storage can be unavailable in private windows; the preview keeps working without it.
  }
}

const Storage = {
  getItem: async (key: string) => read(key),
  setItem: async (key: string, value: string) => write(key, value),
  removeItem: async (key: string) => write(key, null),
  getItemSync: (key: string) => read(key),
  setItemSync: (key: string, value: string) => write(key, value),
  removeItemSync: (key: string) => write(key, null),
};

export default Storage;
