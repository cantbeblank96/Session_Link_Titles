export interface Settings {
  autoPaste: boolean;
  browserFallback: boolean;
  cookieImportEnabled: boolean;
  browserDomains: string;
  httpTimeoutMs: number;
  browserTimeoutMs: number;
  cacheMinutes: number;
  maxTitleLength: number;
}

export const DEFAULT_SETTINGS: Settings = {
  autoPaste: true, browserFallback: true,
  cookieImportEnabled: false,
  browserDomains: 'zhihu.com\nbilibili.com\nb23.tv',
  httpTimeoutMs: 6000, browserTimeoutMs: 20000, cacheMinutes: 5, maxTitleLength: 240,
};

export function normalizeSettings(value: unknown): Settings {
  const v = value && typeof value === 'object' ? value as Partial<Settings> : {};
  const num = (x: unknown, def: number, min: number, max: number) =>
    typeof x === 'number' && Number.isFinite(x) ? Math.max(min, Math.min(max, x)) : def;
  return {
    autoPaste: typeof v.autoPaste === 'boolean' ? v.autoPaste : true,
    browserFallback: typeof v.browserFallback === 'boolean' ? v.browserFallback : true,
    cookieImportEnabled: v.cookieImportEnabled === true,
    browserDomains: typeof v.browserDomains === 'string' ? v.browserDomains : DEFAULT_SETTINGS.browserDomains,
    httpTimeoutMs: num(v.httpTimeoutMs, 6000, 1000, 30000),
    browserTimeoutMs: num(v.browserTimeoutMs, 20000, 3000, 60000),
    cacheMinutes: num(v.cacheMinutes, 5, 0, 60),
    maxTitleLength: num(v.maxTitleLength, 240, 20, 1000),
  };
}

export function httpUrl(value: string): string | null {
  try {
    const u = new URL(value);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
    return u.href;
  } catch { return null; }
}

// Keep the query and fragment: both may select a different article or video part.
export function urlKey(value: string): string { return httpUrl(value) ?? value; }

export function domainAllowed(url: string, domains: string): boolean {
  if (!httpUrl(url)) return false;
  const host = new URL(url).hostname.toLowerCase();
  return domains.split(/[\s,]+/).some(raw => {
    const d = raw.trim().toLowerCase().replace(/^\./, '');
    return /^[a-z\d](?:[a-z\d.-]*[a-z\d])?$/.test(d) && (host === d || host.endsWith('.' + d));
  });
}

export function validTitle(value: unknown, url: string): value is string {
  if (typeof value !== 'string') return false;
  const t = value.replace(/\s+/g, ' ').trim();
  if (!t || t === url || /^https?:\/\//i.test(t)) return false;
  if (/^(about:blank|知乎|bilibili|哔哩哔哩|哔哩哔哩_bilibili|new web viewer|新建 Web viewer)$/i.test(t)) return false;
  return !/^(?:出错啦|错误号|访问异常|访问受限|安全验证|安全检查|验证码|正在加载|just a moment|access denied|checking your browser|sign in|log in|login)(?:\b|[\s!！:：.。-]|$)/i.test(t)
    && !/^(?:知乎.*登录|登录.*知乎|哔哩哔哩.*登录|登录.*哔哩哔哩)$/.test(t);
}

export function cleanTitle(value: string, maxLength: number): string {
  const t = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(t).slice(0, maxLength).join('');
}

export function markdownLink(title: string, url: string): string {
  const label = title.replace(/[\\\[\]*_`<>|]/g, '\\$&').replace(/[\r\n]+/g, ' ');
  const target = url.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/</g, '%3C').replace(/>/g, '%3E');
  return `[${label}](${target})`;
}

export function pasteUrls(text: string): string[] | null {
  const parts = text.trim().split(/\s+/);
  return parts.length > 0 && parts.length <= 20 && parts.every(p => /^https?:\/\//i.test(p) && httpUrl(p)) ? parts : null;
}

export function protectedContext(text: string, offset: number): boolean {
  const prefix = text.slice(0, offset);
  const lines = prefix.split('\n');
  let frontmatter = text.startsWith('---\n') || text.startsWith('---\r\n');
  let fence: { char: string; length: number } | null = null;
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i];
    if (frontmatter) { if (i > 0 && /^---\s*$/.test(line)) frontmatter = false; continue; }
    const m = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!m) continue;
    if (!fence) fence = { char: m[1][0], length: m[1].length };
    else if (m[1][0] === fence.char && m[1].length >= fence.length && !m[2].trim()) fence = null;
  }
  if (frontmatter || fence) return true;
  const current = lines.at(-1) ?? '';
  let inline: number | null = null;
  for (const m of current.matchAll(/`+/g)) {
    if (inline === null) inline = m[0].length;
    else if (m[0].length === inline) inline = null;
  }
  return inline !== null || /\]\([^)]*$/.test(current) || /<https?:\/\/[^>]*$/.test(current) || /^\s{4}|^\t/.test(current);
}

export interface UrlRange { from: number; to: number; url: string }
export function findUrls(text: string): UrlRange[] {
  const ranges: UrlRange[] = [];
  for (const match of text.matchAll(/https?:\/\/[^\s<>]+/g)) {
    const from = match.index!;
    let url = match[0].replace(/[.,;!?，。；！？]+$/, '');
    while (url.endsWith(')') && (url.match(/\)/g)?.length ?? 0) > (url.match(/\(/g)?.length ?? 0)) url = url.slice(0, -1);
    if (httpUrl(url) && !protectedContext(text, from)) ranges.push({ from, to: from + url.length, url });
  }
  return ranges;
}

export function replaceUnique(text: string, marker: string, replacement: string): string {
  const at = text.indexOf(marker);
  return at < 0 || text.indexOf(marker, at + marker.length) >= 0 ? text : text.slice(0, at) + replacement + text.slice(at + marker.length);
}

export interface TitleResult { title: string; source: 'http' | 'browser' }
export class TitleService {
  private cache = new Map<string, { result: TitleResult; until: number }>();
  private pending = new Map<string, Promise<TitleResult | null>>();
  private stopped = false;
  constructor(
    private settings: () => Settings,
    private http: (url: string) => Promise<string | null>,
    private browser: (url: string) => Promise<string | null>,
    private now = () => Date.now(),
  ) {}
  get(url: string): Promise<TitleResult | null> {
    if (this.stopped || !httpUrl(url)) return Promise.resolve(null);
    const id = urlKey(url);
    const cached = this.cache.get(id);
    if (cached && cached.until > this.now()) return Promise.resolve(cached.result);
    const existing = this.pending.get(id);
    if (existing) return existing;
    const job = this.resolve(url).finally(() => this.pending.delete(id));
    this.pending.set(id, job);
    return job;
  }
  private async resolve(url: string): Promise<TitleResult | null> {
    let title: string | null = null;
    let source: TitleResult['source'] = 'http';
    try { title = await this.http(url); } catch { /* Fall back only when configured. */ }
    if (this.stopped) return null;
    const settings = this.settings();
    if (!validTitle(title, url) && settings.browserFallback && domainAllowed(url, settings.browserDomains)) {
      source = 'browser';
      try { title = await this.browser(url); } catch { title = null; }
    }
    if (this.stopped || !validTitle(title, url)) return null;
    const cleaned = cleanTitle(title, settings.maxTitleLength);
    if (!validTitle(cleaned, url)) return null;
    const result = { title: cleaned, source };
    if (this.cache.size >= 200) this.cache.delete(this.cache.keys().next().value!);
    if (settings.cacheMinutes > 0) this.cache.set(urlKey(url), { result, until: this.now() + settings.cacheMinutes * 60000 });
    return result;
  }
  clear(): void { this.cache.clear(); }
  stop(): void { this.stopped = true; this.clear(); }
}
