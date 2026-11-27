import { Modal, Notice, Setting, type App } from 'obsidian';
import type SessionLinkTitles from './main';
import { parseCookies, type CookieBatch, type CookieJar } from './cookies';

// These capabilities are internal to desktop Obsidian, so fail closed if absent.
export function webViewerCookieJar(app: App): CookieJar {
  const host = app as App & { getWebviewPartition?: () => string };
  const electron = (window as unknown as { electron?: { remote?: { session?: { fromPartition(partition: string): { cookies: CookieJar } } } } }).electron;
  if (!host.getWebviewPartition || !electron?.remote?.session?.fromPartition) throw new Error('Web viewer cookie access is unavailable in this Obsidian version.');
  return electron.remote.session.fromPartition(host.getWebviewPartition()).cookies;
}

export class CookieImportModal extends Modal {
  private batch?: CookieBatch;
  private busy = false;
  constructor(private plugin: SessionLinkTitles) { super(plugin.app); }
  onOpen(): void {
    this.setTitle('Import Bilibili cookies');
    this.contentEl.createEl('p', { text: 'Choose your own JSON export or Netscape cookies.txt. Only bilibili.com cookies are accepted. Imported cookies last for this app session; they may replace an existing login. Website checks can still fail.' });
    this.contentEl.createEl('p', { text: 'The source file contains account credentials. Keep it outside your vault and Git. This plugin does not copy or retain the file.' });
    const status = this.contentEl.createEl('p', { text: 'No file selected.' });
    const input = this.contentEl.createEl('input', { type: 'file', attr: { accept: '.json,.txt', 'aria-label': 'Cookie export file' } });
    const action = new Setting(this.contentEl).addButton(button => {
      button.setButtonText('Import into Web viewer').setDisabled(true).onClick(async () => {
        if (!this.batch || this.busy || !this.plugin.settings.cookieImportEnabled) return;
        this.busy = true; button.setDisabled(true); input.disabled = true;
        try {
          const result = await this.plugin.cookieImporter.import(this.batch);
          this.plugin.service.clear();
          status.setText(`Imported: ${result.imported}. Failed: ${result.failed}. Reload Bilibili pages before retrying title fetching.`);
        } catch { status.setText('Import unavailable. Check that this option is enabled and your desktop Obsidian supports Web viewer sessions.'); }
        finally { this.batch = undefined; this.busy = false; input.value = ''; input.disabled = false; }
      });
      input.addEventListener('change', async () => {
        this.batch = undefined; button.setDisabled(true);
        const file = input.files?.[0];
        if (!file) return;
        try {
          if (file.size > 1024 * 1024) throw new Error('Cookie file exceeds 1 MiB.');
          const parsed = parseCookies(await file.text());
          this.batch = parsed;
          status.setText(`Ready: ${parsed.cookies.length} Bilibili cookies. Skipped other domains/expired cookies: ${parsed.skipped}. Values are hidden.`);
          button.setDisabled(!parsed.cookies.length || !this.plugin.settings.cookieImportEnabled);
        } catch { status.setText('Cannot read this export. Use valid JSON/Netscape format with domain information, at most 1 MiB and 200 cookies.'); }
      });
    });
    action.setDesc('Review the counts above, then import explicitly.');
  }
  onClose(): void { this.batch = undefined; this.contentEl.empty(); }
}
