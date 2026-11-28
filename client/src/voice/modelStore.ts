// Keeps the natural voice's model files in the browser's Origin Private File System, so the ~330 MB download
// happens once per browser and later visits load it from disk.
//
// Transformers.js's default store is Cache Storage, and Chrome often refuses a single 300+ MB `cache.put`
// ("Unexpected internal error"), so the model was fetched again on every visit. OPFS is made for large files: the
// body is streamed to disk chunk by chunk, and a `.done` marker is written only after the last byte, so an
// interrupted download is never mistaken for a complete one. Without OPFS it falls back to Cache Storage.

const DIR = 'stackhouse-voice';
const DONE = '.done';

type SyncHandle = {
  truncate(size: number): void;
  write(data: Uint8Array, opts: { at: number }): number;
  flush(): void;
  close(): void;
};
type Writable = { write(data: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> };
type FileHandle = FileSystemFileHandle & {
  createSyncAccessHandle?: () => Promise<SyncHandle>;
  createWritable?: () => Promise<Writable>;
};

/** A file name for a cache key (the model file's URL). Pure, for tests. */
export function storedName(key: string): string {
  return key
    .replace(/^https?:\/\//, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(-180);
}

const keyOf = (key: RequestInfo | URL | string): string =>
  typeof key === 'string' ? key : key instanceof URL ? key.href : (key as Request).url;

export const opfsAvailable = () =>
  typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function';

async function folder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(DIR, { create: true });
}

/** The stored file for a key, only if it was written completely. */
export async function readStored(key: string): Promise<File | null> {
  if (!opfsAvailable()) return null;
  try {
    const dir = await folder();
    const name = storedName(key);
    await dir.getFileHandle(name + DONE);
    return await (await dir.getFileHandle(name)).getFile();
  } catch {
    return null;
  }
}

/** Streams a body to disk, then marks it complete. Throws if it can't (quota, no OPFS). */
export async function writeStored(key: string, body: ReadableStream<Uint8Array>): Promise<void> {
  const dir = await folder();
  const name = storedName(key);
  await dir.removeEntry(name + DONE).catch(() => undefined);
  const handle = (await dir.getFileHandle(name, { create: true })) as FileHandle;
  const reader = body.getReader();
  if (handle.createSyncAccessHandle) {
    // Workers: the fastest and most widely supported way to write a big file.
    const sync = await handle.createSyncAccessHandle();
    try {
      sync.truncate(0);
      let at = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        at += sync.write(value, { at });
      }
      sync.flush();
    } finally {
      sync.close();
    }
  } else if (handle.createWritable) {
    const out = await handle.createWritable();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        await out.write(value as Uint8Array<ArrayBuffer>);
      }
      await out.close();
    } catch (err) {
      await out.abort().catch(() => undefined);
      throw err;
    }
  } else {
    throw new Error('This browser can’t write files for the voice model');
  }
  await dir.getFileHandle(name + DONE, { create: true });
}

/** Whether a complete copy of a file whose name ends with `suffix` (e.g. `model.onnx`) is stored. */
export async function hasStored(suffix: string): Promise<boolean> {
  if (!opfsAvailable()) return false;
  try {
    const dir = (await folder()) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    for await (const name of dir.keys()) if (name.endsWith(storedName(suffix) + DONE)) return true;
  } catch {
    // no OPFS access (private window)
  }
  return false;
}

const BROWSER_CACHE = 'transformers-cache';

/**
 * A cache with the `match`/`put` shape Transformers.js accepts as `env.customCache`: OPFS first, the old Cache
 * Storage entry (from before this store) as a fallback, and a put that never throws.
 */
export const voiceModelCache = {
  async match(key: RequestInfo | URL | string): Promise<Response | undefined> {
    const url = keyOf(key);
    const file = await readStored(url);
    if (file) return new Response(file, { headers: { 'content-length': String(file.size) } });
    try {
      return (await (await caches.open(BROWSER_CACHE)).match(url)) ?? undefined;
    } catch {
      return undefined;
    }
  },

  async put(key: RequestInfo | URL | string, response: Response): Promise<void> {
    const url = keyOf(key);
    try {
      if (!opfsAvailable() || !response.body) throw new Error('no OPFS');
      await writeStored(url, response.body);
    } catch (err) {
      try {
        await (await caches.open(BROWSER_CACHE)).put(url, response);
      } catch {
        console.warn('[StackHouse Voice] Could not keep the voice model; it will download again next time.', err);
      }
    }
  },
};
