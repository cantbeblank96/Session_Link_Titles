import type { App, View, WorkspaceLeaf } from 'obsidian';
import { domainAllowed, httpUrl, validTitle } from './core';

// Obsidian does not yet publish a Web viewer API. Keep the version-sensitive
// bridge isolated here, never weaken browser security or read the cookie store.
interface WebElement extends HTMLElement { getTitle(): string; getURL(): string }
interface BrowserView extends View { webview?: WebElement }
interface BrowserHost extends App {
  internalPlugins: { getEnabledPluginById(id: string): unknown };
}
function pageKey(url: string): string {
  const normalized = httpUrl(url);
  if (!normalized) return '';
  const u = new URL(normalized);
  u.pathname = u.pathname.replace(/\/+$/, '') || '/';
  return u.href;
}
export function browserUrl(url: string): string {
  const u = new URL(url);
  if (domainAllowed(url, 'bilibili.com') && /^\/video\/(?:BV[a-z\d]+|av\d+)$/i.test(u.pathname)) u.pathname += '/';
  return u.href;
}
export function samePage(requested: string, loaded: string): boolean {
  if (!httpUrl(requested) || !httpUrl(loaded)) return false;
  if (pageKey(requested) === pageKey(loaded)) return true;
  // A newly created b23 tab may follow its normal redirect to a video page.
  return new URL(requested).hostname === 'b23.tv' && domainAllowed(loaded, 'bilibili.com') && /^\/video\/(BV|av)/i.test(new URL(loaded).pathname);
}

export class BrowserBridge {
  private stopped = false;
  private tail: Promise<unknown> = Promise.resolve();
  private owned = new Map<WorkspaceLeaf, string>();
  constructor(private app: App, private timeout: () => number) {}
  get(url: string): Promise<string | null> {
    const job = this.tail.then(() => this.stopped ? null : this.read(url));
    this.tail = job.catch(() => null);
    return job;
  }
  private title(leaf: WorkspaceLeaf, url: string, allowRedirect = false): string | null {
    try {
      const browser = (leaf.view as BrowserView).webview;
      if (!browser || !(allowRedirect ? samePage(url, browser.getURL()) : pageKey(url) === pageKey(browser.getURL()))) return null;
      const title = browser.getTitle();
      return validTitle(title, url) ? title.trim() : null;
    } catch { return null; }
  }
  private async read(url: string): Promise<string | null> {
    const workspace = this.app.workspace;
    let leaf = workspace.getLeavesOfType('webviewer').find(l => pageKey(String(l.view.getState().url ?? '')) === pageKey(url));
    if (leaf) {
      const title = this.title(leaf, url);
      if (title) return title;
      // Do not navigate a user's existing error/login page. Try a fresh tab in
      // the same session instead; the existing page remains available to them.
      leaf = undefined;
    }
    if (!leaf && !(this.app as BrowserHost).internalPlugins?.getEnabledPluginById('webviewer')) return null;
    const previous = workspace.activeLeaf;
    const created = !leaf;
    let success = false;
    try {
      if (!leaf) {
        leaf = workspace.getLeaf('tab');
        this.owned.set(leaf, url);
        await leaf.setViewState({ type: 'webviewer', active: false, state: { url: browserUrl(url), navigate: true } });
        await leaf.loadIfDeferred();
        if (previous?.parent && workspace.activeLeaf === leaf) workspace.setActiveLeaf(previous, { focus: false });
      }
      const deadline = Date.now() + this.timeout();
      let last = '', since = 0;
      while (!this.stopped && Date.now() < deadline && leaf.parent) {
        const title = this.title(leaf, url, created);
        if (title) {
          if (title !== last) { last = title; since = Date.now(); }
          else if (Date.now() - since >= 1000) { success = true; return title; }
        } else { last = ''; since = 0; }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      return null;
    } finally {
      if (created && leaf) {
        this.owned.delete(leaf);
        // Keep failed pages available for manual login/verification. Never close
        // an existing user tab, or a temporary tab the user navigated elsewhere.
        if (success || this.stopped) {
          const stateUrl = String(leaf.view.getState().url ?? '');
          if (samePage(url, stateUrl)) {
            const active = workspace.activeLeaf === leaf;
            leaf.detach();
            if (active && previous?.parent) workspace.setActiveLeaf(previous, { focus: false });
          }
        }
      }
    }
  }
  stop(): void {
    this.stopped = true;
    for (const [leaf, url] of this.owned) {
      if (samePage(url, String(leaf.view.getState().url ?? ''))) leaf.detach();
    }
    this.owned.clear();
  }
}
