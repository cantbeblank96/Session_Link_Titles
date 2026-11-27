import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, normalizeSettings, domainAllowed, httpUrl, validTitle, cleanTitle, markdownLink, pasteUrls, protectedContext, findUrls, replaceUnique, TitleService } from '../src/core';
import { BrowserBridge, samePage, browserUrl } from '../src/browser';
import type { App } from 'obsidian';

test('URLs require HTTP(S), reject embedded credentials and enforce domain boundaries', () => {
  assert.equal(httpUrl('javascript:alert(1)'), null);
  assert.equal(httpUrl('https://user:secret@zhihu.com/'), null);
  assert.ok(domainAllowed('https://zhuanlan.zhihu.com/p/1', 'zhihu.com'));
  assert.equal(domainAllowed('https://zhihu.com.evil.example/', 'zhihu.com'), false);
  assert.equal(domainAllowed('https://evilzhihu.com/', 'zhihu.com'), false);
  assert.equal(domainAllowed('https://zhihu.com/', 'https://zhihu.com'), false);
});

test('settings reject invalid types and bound waits and cache size', () => {
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
  const value = normalizeSettings({ autoPaste: 'yes', browserTimeoutMs: 900000, cacheMinutes: -1, httpTimeoutMs: NaN });
  assert.equal(value.autoPaste, true);
  assert.equal(value.browserTimeoutMs, 60000);
  assert.equal(value.cacheMinutes, 0);
  assert.equal(value.httpTimeoutMs, 6000);
});

test('error/interstitial titles are rejected without filtering ordinary articles about login', () => {
  for (const title of ['', '出错啦! - bilibili.com', '安全验证', 'Just a moment...', '知乎 - 登录', 'about:blank']) assert.equal(validTitle(title, 'https://example.com'), false, title);
  assert.ok(validTitle('How to implement login in a web app', 'https://example.com'));
  assert.ok(validTitle('百川的大模型KnowHow - 知乎', 'https://zhuanlan.zhihu.com/p/1'));
  assert.equal(cleanTitle('  A\n B 😀😀 ', 6), 'A B 😀😀');
});

test('Markdown links escape labels and URL delimiters', () => {
  assert.equal(markdownLink('A [B] | _C_ \\ D', 'https://example.com/a(b)'), '[A \\[B\\] \\| \\_C\\_ \\\\ D](https://example.com/a%28b%29)');
  assert.equal(markdownLink('Line\nTwo', 'https://example.com/'), '[Line Two](https://example.com/)');
});

test('automatic paste only consumes URL-only text and limits batch size', () => {
  assert.deepEqual(pasteUrls('https://example.com/\nhttps://zhihu.com/'), ['https://example.com/', 'https://zhihu.com/']);
  assert.equal(pasteUrls('Read https://example.com/ please'), null);
  assert.equal(pasteUrls('https://user:pass@example.com/'), null);
  assert.equal(pasteUrls(Array(21).fill('https://example.com/').join('\n')), null);
});

test('code, frontmatter, inline code and Markdown link targets are protected', () => {
  const protectedPrefixes = ['---\nsource: ', '```js\n', '~~~\n', '````\n```\n', 'a `code ', '[label](', '![image](', '    code '];
  for (const prefix of protectedPrefixes) assert.ok(protectedContext(prefix, prefix.length), prefix);
  for (const prefix of ['---\nsource: x\n---\n', '```js\nx\n```\n', 'a `code` ']) assert.equal(protectedContext(prefix, prefix.length), false, prefix);
});

test('commands find plain URLs, preserve balanced parentheses and skip existing Markdown', () => {
  const text = 'Read https://example.com/a(b).\n[label](https://example.com/existing)\n`https://example.com/code`\nhttps://example.org/next';
  assert.deepEqual(findUrls(text).map(x => x.url), ['https://example.com/a(b)', 'https://example.org/next']);
});

test('asynchronous replacement never overwrites an edited, removed or duplicated marker', () => {
  const marker = '[Fetching title… id](https://example.com/)';
  assert.equal(replaceUnique('before\n' + marker + '\nafter', marker, '[Title](https://example.com/)'), 'before\n[Title](https://example.com/)\nafter');
  assert.equal(replaceUnique('User edited the title', marker, 'new'), 'User edited the title');
  assert.equal(replaceUnique(marker + marker, marker, 'new'), marker + marker);
});

test('HTTP success avoids the browser; failed requests use only approved domains', async () => {
  let browserRequests = 0;
  const browser = async () => { browserRequests++; return 'Browser title'; };
  const success = new TitleService(() => DEFAULT_SETTINGS, async () => 'HTTP title', browser);
  assert.deepEqual(await success.get('https://example.com/'), { title: 'HTTP title', source: 'http' });
  assert.equal(browserRequests, 0);
  const fail = new TitleService(() => DEFAULT_SETTINGS, async () => { throw Error('403'); }, browser);
  assert.equal(await fail.get('https://example.com/'), null);
  assert.deepEqual(await fail.get('https://zhuanlan.zhihu.com/p/1'), { title: 'Browser title', source: 'browser' });
  assert.equal(browserRequests, 1);
  const off = new TitleService(() => ({ ...DEFAULT_SETTINGS, browserFallback: false }), async () => null, browser);
  assert.equal(await off.get('https://zhuanlan.zhihu.com/p/2'), null);
  assert.equal(browserRequests, 1);
});

test('request deduplication, expiry, query separation and failed-result retry', async () => {
  let requests = 0, now = 0;
  const service = new TitleService(() => DEFAULT_SETTINGS, async () => { requests++; return 'Title'; }, async () => null, () => now);
  await Promise.all([service.get('https://example.com/?p=1'), service.get('https://example.com/?p=1')]);
  assert.equal(requests, 1);
  await service.get('https://example.com/?p=1');
  assert.equal(requests, 1);
  await service.get('https://example.com/?p=2');
  assert.equal(requests, 2);
  now = 300001;
  await service.get('https://example.com/?p=1');
  assert.equal(requests, 3);
  let failed = 0;
  const retry = new TitleService(() => DEFAULT_SETTINGS, async () => { failed++; return null; }, async () => null);
  await retry.get('https://example.com/'); await retry.get('https://example.com/');
  assert.equal(failed, 2);
});

test('shutdown suppresses late title results and prevents new requests', async () => {
  let resolve!: (title: string) => void;
  const service = new TitleService(() => DEFAULT_SETTINGS, () => new Promise<string>(r => { resolve = r; }), async () => 'wrong');
  const pending = service.get('https://example.com/');
  service.stop(); resolve('Late title');
  assert.equal(await pending, null);
  assert.equal(await service.get('https://example.com/new'), null);
});

test('browser page matching accepts canonical slashes and bounded b23 redirects', () => {
  assert.equal(browserUrl('https://www.bilibili.com/video/BV16Z421e7yb?p=2'), 'https://www.bilibili.com/video/BV16Z421e7yb/?p=2');
  assert.equal(browserUrl('https://example.com/video/BV123'), 'https://example.com/video/BV123');
  assert.ok(samePage('https://www.bilibili.com/video/BV123', 'https://www.bilibili.com/video/BV123/'));
  assert.equal(samePage('https://www.bilibili.com/video/BV123?p=1', 'https://www.bilibili.com/video/BV123?p=2'), false);
  assert.equal(samePage('https://zhihu.com/p/1', 'https://zhihu.com/signin'), false);
  assert.ok(samePage('https://b23.tv/abc', 'https://www.bilibili.com/video/BV123/'));
  assert.equal(samePage('https://b23.tv/abc', 'https://evil.example/video/BV123'), false);
  assert.equal(samePage('', ''), false);
});

test('browser reuses an existing tab without opening, navigating, or closing it', async () => {
  let newTabs = 0, detaches = 0;
  const url = 'https://zhuanlan.zhihu.com/p/1';
  const leaf = { view: { getState: () => ({ url }), webview: { getURL: () => url, getTitle: () => 'Article title' } }, detach: () => { detaches++; } };
  const app = { workspace: { getLeavesOfType: () => [leaf], getLeaf: () => { newTabs++; throw Error('Unexpected new tab'); } } } as unknown as App;
  const bridge = new BrowserBridge(app, () => 3000);
  assert.equal(await bridge.get(url), 'Article title');
  bridge.stop();
  assert.equal(newTabs, 0);
  assert.equal(detaches, 0);
  assert.equal(await bridge.get(url), null);
});
