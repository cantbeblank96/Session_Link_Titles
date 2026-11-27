import { requestUrl } from 'obsidian';
import { validTitle } from './core';

export async function httpTitle(url: string, timeoutMs: number): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout>;
  try {
    const response = await Promise.race([
      requestUrl({ url, headers: { Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' }, throw: false }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Request timed out')), timeoutMs); }),
    ]);
    if (response.status >= 400 || response.arrayBuffer.byteLength > 2 * 1024 * 1024) return null;
    const contentType = Object.entries(response.headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? '';
    if (contentType && !/html|xhtml/i.test(contentType)) return null;
    let charset = /charset\s*=\s*["']?([^\s;"']+)/i.exec(contentType)?.[1];
    if (!charset) {
      const head = new TextDecoder('utf-8').decode(response.arrayBuffer.slice(0, 4096));
      charset = /<meta[^>]+charset\s*=\s*["']?([^\s;"'/>]+)/i.exec(head)?.[1];
    }
    let html: string;
    try { html = new TextDecoder(charset || 'utf-8').decode(response.arrayBuffer); }
    catch { html = response.text; }
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const candidates = [
      doc.querySelector('meta[property="og:title"]')?.getAttribute('content'),
      doc.querySelector('meta[name="twitter:title"]')?.getAttribute('content'),
      doc.querySelector('title')?.textContent,
    ];
    return candidates.find(t => validTitle(t, url))?.trim() ?? null;
  } finally { clearTimeout(timer!); }
}
