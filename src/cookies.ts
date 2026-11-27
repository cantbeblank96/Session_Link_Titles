// Imported secrets stay in memory and are passed only to the Web viewer cookie jar.
export interface SessionCookie {
  url: string; name: string; value: string; domain?: string; path: string;
  secure: boolean; httpOnly: boolean;
  sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
}
export interface CookieJar {
  set(cookie: SessionCookie): Promise<void>;
  remove(url: string, name: string): Promise<void>;
}
export interface CookieBatch { cookies: SessionCookie[]; skipped: number }

export function parseCookies(text: string, now = Date.now() / 1000): CookieBatch {
  if (new TextEncoder().encode(text).length > 1024 * 1024) throw new Error('Cookie file exceeds 1 MiB.');
  let records: Record<string, unknown>[];
  try {
    if (/^\s*[\[{]/.test(text)) {
      const parsed = JSON.parse(text);
      records = Array.isArray(parsed) ? parsed : parsed.cookies;
    } else {
      records = text.split(/\r?\n/).filter(line => line.trim() && (!line.startsWith('#') || line.startsWith('#HttpOnly_'))).map(line => {
        const httpOnly = line.startsWith('#HttpOnly_');
        const fields = (httpOnly ? line.slice(10) : line).split('\t');
        if (fields.length !== 7 || !/^(TRUE|FALSE)$/i.test(fields[1]) || !/^(TRUE|FALSE)$/i.test(fields[3])) throw new Error();
        return { domain: fields[0], hostOnly: fields[1].toUpperCase() === 'FALSE', path: fields[2], secure: fields[3].toUpperCase() === 'TRUE', expirationDate: Number(fields[4]), name: fields[5], value: fields[6], httpOnly };
      });
    }
    if (!Array.isArray(records) || records.length > 200) throw new Error();
  } catch { throw new Error('Use a JSON cookie export or Netscape cookies.txt containing at most 200 records.'); }
  const unique = new Map<string, SessionCookie>();
  let skipped = 0;
  for (const r of records) {
    if (!r || typeof r !== 'object' || typeof r.domain !== 'string') throw new Error('Each cookie must include a domain.');
    const domain = r.domain.toLowerCase();
    const host = domain.replace(/^\./, '');
    if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*bilibili\.com$/.test(host)) { skipped++; continue; }
    const expiry = r.expirationDate ?? r.expires;
    if (expiry !== undefined && (typeof expiry !== 'number' || !Number.isFinite(expiry))) throw new Error('Invalid cookie expiry.');
    if (typeof expiry === 'number' && expiry > 0 && expiry <= now) { skipped++; continue; }
    if (typeof r.name !== 'string' || !/^[!#$%&'*+\-.^_`|~a-zA-Z0-9]+$/.test(r.name) || r.name.length > 256 ||
        typeof r.value !== 'string' || r.value.length > 4096 || /[\x00-\x20\x7f;]/.test(r.value)) throw new Error('Invalid cookie name or value.');
    const path = r.path === undefined ? '/' : r.path;
    if (typeof path !== 'string' || !path.startsWith('/') || /[\x00-\x20\x7f?#]/.test(path) || path.length > 1024) throw new Error('Invalid cookie path.');
    for (const flag of ['secure', 'httpOnly', 'hostOnly']) if (r[flag] !== undefined && typeof r[flag] !== 'boolean') throw new Error('Invalid cookie flags.');
    const sameSites: Record<string, SessionCookie['sameSite']> = { unspecified: 'unspecified', no_restriction: 'no_restriction', none: 'no_restriction', lax: 'lax', strict: 'strict' };
    const sameSite = typeof r.sameSite === 'string' ? sameSites[r.sameSite.toLowerCase()] : undefined;
    if (r.sameSite !== undefined && !sameSite) throw new Error('Invalid SameSite value.');
    const cookie: SessionCookie = { url: `https://${host}${path}`, name: r.name, value: r.value, path, secure: r.secure === true, httpOnly: r.httpOnly === true, sameSite };
    if (r.hostOnly !== true) cookie.domain = domain;
    // Deliberately omit expirationDate: imported cookies are session cookies.
    unique.set(`${domain}\n${path}\n${r.name}`, cookie);
  }
  return { cookies: [...unique.values()], skipped };
}

export class CookieImporter {
  private imported = new Map<string, { url: string; name: string }>();
  private tail: Promise<unknown> = Promise.resolve();
  constructor(private jar: () => CookieJar, private enabled: () => boolean) {}
  import(batch: CookieBatch): Promise<{ imported: number; failed: number }> {
    const run = this.tail.then(async () => {
      if (!this.enabled()) throw new Error('Enable Bilibili cookie import first.');
      const jar = this.jar();
      let imported = 0, failed = 0;
      for (const cookie of batch.cookies) {
        // Validate again at the write boundary; callers cannot extend the domain scope.
        const checked = parseCookies(JSON.stringify([{ ...cookie, domain: cookie.domain ?? new URL(cookie.url).hostname, hostOnly: !cookie.domain }]));
        if (!checked.cookies.length) { failed++; continue; }
        try {
          await jar.set(checked.cookies[0]);
          this.imported.set(`${cookie.domain ?? new URL(cookie.url).hostname}\n${cookie.path}\n${cookie.name}`, { url: checked.cookies[0].url, name: cookie.name });
          imported++;
        } catch { failed++; } // Native errors may contain secrets; never display them.
      }
      return { imported, failed };
    });
    this.tail = run.catch(() => undefined);
    return run;
  }
  clear(): Promise<number> {
    const run = this.tail.then(async () => {
      if (!this.imported.size) return 0;
      const jar = this.jar();
      let failed = 0;
      for (const [key, cookie] of this.imported) {
        try { await jar.remove(cookie.url, cookie.name); this.imported.delete(key); } catch { failed++; }
      }
      return failed;
    });
    this.tail = run.catch(() => undefined);
    return run;
  }
}
