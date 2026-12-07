import fs from 'node:fs';
import path from 'node:path';

/**
 * Where lasting things (the wish lanterns, the address-hash salt) are kept.
 *
 * - With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set: in Upstash Redis, over its REST API
 *   (plain fetch, no extra packages). This survives redeploys and restarts on hosts whose disk doesn't
 *   last, like Render's free plan.
 * - Otherwise: as files in `dataDir` (fine locally, or on a host with a persistent disk).
 */
export interface Store {
  readonly kind: string;
  /** The stored value, or null if there's none yet. Throws if the store can't be reached. */
  load(key: string): Promise<string | null>;
  /** `ttlS`: gone by itself after that many seconds (Upstash; the files kept here locally just stay). */
  save(key: string, value: string, ttlS?: number): Promise<void>;
  /** Every key starting so (for an admin's look over the accounts: slow over many, not for the game itself). */
  keys(prefix: string): Promise<string[]>;
}

export function openStore(dataDir: string): Store {
  const url = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/, ''), token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    /** A command as a JSON array, to the root (for options a path can't carry, like SET's EX). */
    const command = async (args: string[]) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`upstash ${args[0]} ${res.status}`);
      return ((await res.json()) as { result: unknown }).result;
    };
    const call = async (cmd: string, key: string, body?: string) => {
      const res = await fetch(`${url}/${cmd}/${encodeURIComponent('temple:' + key)}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { authorization: `Bearer ${token}` },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`upstash ${cmd} ${res.status}`);
      return ((await res.json()) as { result: string | null }).result;
    };
    return {
      kind: 'Upstash Redis',
      load: (key) => call('get', key),
      keys: async (prefix) => {
        const out: string[] = [];
        let cursor = '0';
        do {
          const [next, found] = (await command(['SCAN', cursor, 'MATCH', `temple:${prefix}*`, 'COUNT', '1000'])) as [string, string[]];
          for (const k of found) out.push(k.slice('temple:'.length));
          cursor = next;
        } while (cursor !== '0');
        return out;
      },
      // '' (used for "deleted": a spent link, an ended session) is a DEL: an empty request body isn't a value to
      // Upstash (SET with no value fails), which failed every confirmation link, sign-out and reset link
      save: async (key, value, ttlS) => {
        if (value === '') await call('del', key);
        else if (ttlS && ttlS > 0) await command(['SET', 'temple:' + key, value, 'EX', String(Math.ceil(ttlS))]);
        else await call('set', key, value);
      },
    };
  }
  // Keys use ':' (acct:id, sess:hash…): fine in Redis, but on Windows `acct:foo` is an NTFS alternate stream and rename
  // fails with EINVAL. Map those characters to ones that are legal in a file name.
  // Only there: on a Mac or Linux the names stay as they were (acct:…, sess:…), so what's already kept is still found.
  const file = (key: string) => path.join(dataDir, process.platform === 'win32' ? key.replace(/[<>:"/\\|?*]/g, '_') : key);
  let tmpN = 0;
  return {
    kind: `files in ${dataDir}`,
    keys: async (prefix) => {
      const p = process.platform === 'win32' ? prefix.replace(/[<>:"/\\|?*]/g, '_') : prefix;
      try { return fs.readdirSync(dataDir).filter((n) => n.startsWith(p) && !n.endsWith('.tmp')); } catch { return []; }
    },
    load: async (key) => {
      try {
        return fs.readFileSync(file(key), 'utf8');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    // (written beside it and then renamed over it: a crash halfway leaves the old file whole, not a cut-off one that
    // then fails every load)
    save: async (key, value) => {
      fs.mkdirSync(dataDir, { recursive: true });
      const tmp = `${file(key)}.${process.pid}.${++tmpN}.tmp`; // (its own: two saves of one key at once shared one, and the second rename failed)
      await fs.promises.writeFile(tmp, value);
      await fs.promises.rename(tmp, file(key));
    },
  };
}
