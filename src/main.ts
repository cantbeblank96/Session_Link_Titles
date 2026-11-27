import { Plugin, MarkdownView, Notice, Modal, Setting, type Editor, type TFile, type MarkdownFileInfo } from 'obsidian';
import { BrowserBridge } from './browser';
import { httpTitle } from './http';
import { CookieImporter } from './cookies';
import { CookieImportModal, webViewerCookieJar } from './cookie-modal';
import { TitleSettingsTab } from './settings';
import { DEFAULT_SETTINGS, normalizeSettings, TitleService, type Settings, pasteUrls, protectedContext, markdownLink, findUrls, replaceUnique, httpUrl } from './core';

interface EditJob { marker: string; url: string; file: TFile; editor: Editor }
export default class SessionLinkTitles extends Plugin {
  settings: Settings = { ...DEFAULT_SETTINGS };
  service!: TitleService;
  cookieImporter!: CookieImporter;
  private browser!: BrowserBridge;
  private alive = false;
  private plainUntil = 0;
  private jobs = new Map<string, EditJob>();

  async onload(): Promise<void> {
    this.settings = normalizeSettings(await this.loadData());
    this.alive = true;
    this.cookieImporter = new CookieImporter(() => webViewerCookieJar(this.app), () => this.alive && this.settings.cookieImportEnabled);
    this.browser = new BrowserBridge(this.app, () => this.settings.browserTimeoutMs);
    this.service = new TitleService(() => this.settings, url => httpTitle(url, this.settings.httpTimeoutMs), url => this.browser.get(url));
    this.addSettingTab(new TitleSettingsTab(this));
    this.registerDomEvent(document, 'keydown', event => {
      this.plainUntil = (event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'KeyV' ? Date.now() + 1000 : 0;
    }, { capture: true });
    this.registerEvent(this.app.workspace.on('editor-paste', (event, editor, info) => this.onPaste(event, editor, info)));
    this.addCommand({ id: 'title-url-at-cursor', name: 'Add a title to the URL at the cursor', editorCallback: (editor, info) => this.titleExisting(editor, info, false) });
    this.addCommand({ id: 'title-selected-urls', name: 'Add titles to selected URLs', editorCallback: (editor, info) => this.titleExisting(editor, info, true) });
    this.addCommand({ id: 'check-url', name: 'Check a URL', callback: () => new CheckUrlModal(this).open() });
    this.addCommand({ id: 'clear-cache', name: 'Clear title cache', callback: () => { this.service.clear(); new Notice('Title cache cleared.'); } });
    this.addCommand({ id: 'import-bilibili-cookies', name: 'Import Bilibili cookies', callback: () => this.openCookieImport() });
  }

  private onPaste(event: ClipboardEvent, editor: Editor, info: MarkdownView | MarkdownFileInfo): void {
    if (!this.alive || event.defaultPrevented || !this.settings.autoPaste || Date.now() < this.plainUntil || !info.file) return;
    if (editor.listSelections().length !== 1) return;
    const text = event.clipboardData?.getData('text/plain') ?? '';
    const urls = pasteUrls(text);
    const from = editor.getCursor('from');
    if (!urls || protectedContext(editor.getValue(), editor.posToOffset(from))) return;
    const selection = editor.getSelection();
    if (selection && urls.length === 1) {
      event.preventDefault();
      editor.replaceSelection(markdownLink(selection, urls[0]));
      return;
    }
    if (selection) return;
    event.preventDefault();
    const jobs: EditJob[] = [];
    const inserted = text.replace(/https?:\/\/\S+/gi, url => {
      const job = this.newJob(url, info.file!, editor);
      jobs.push(job);
      return job.marker;
    });
    editor.replaceSelection(inserted);
    for (const job of jobs) void this.finish(job);
  }

  private newJob(url: string, file: TFile, editor: Editor): EditJob {
    const id = crypto.randomUUID();
    const job = { url, file, editor, marker: `[Fetching title… ${id}](${url})` };
    this.jobs.set(id, job);
    return job;
  }

  private titleExisting(editor: Editor, info: MarkdownView | MarkdownFileInfo, selected: boolean): void {
    if (!info.file || !this.alive) return;
    const text = editor.getValue();
    const start = editor.posToOffset(editor.getCursor('from'));
    const end = editor.posToOffset(editor.getCursor('to'));
    if (selected && start === end) { new Notice('Select one or more plain URLs first.'); return; }
    const ranges = findUrls(text).filter(r => selected ? r.from >= start && r.to <= end : r.from <= start && r.to >= start).slice(0, 20);
    if (!ranges.length) { new Notice('No plain URL found here. Existing Markdown links are left unchanged.'); return; }
    const jobs: EditJob[] = [];
    for (const r of ranges.reverse()) {
      const job = this.newJob(r.url, info.file, editor);
      editor.replaceRange(job.marker, editor.offsetToPos(r.from), editor.offsetToPos(r.to));
      jobs.push(job);
    }
    for (const job of jobs) void this.finish(job);
  }

  private async finish(job: EditJob): Promise<void> {
    let replacement = job.url;
    try {
      const result = await this.service.get(job.url);
      if (this.alive && result) replacement = markdownLink(result.title, job.url);
    } catch { /* A failed fetch must always restore the original URL. */ }
    finally {
      await this.replaceJob(job, replacement);
      for (const [id, current] of this.jobs) if (current === job) this.jobs.delete(id);
    }
  }

  private async replaceJob(job: EditJob, replacement: string): Promise<void> {
    try {
      const views = this.app.workspace.getLeavesOfType('markdown').map(l => l.view).filter((v): v is MarkdownView => v instanceof MarkdownView && v.file === job.file);
      if (views.length) {
        for (const view of views) {
          const text = view.editor.getValue();
          if (replaceUnique(text, job.marker, replacement) === text) continue;
          const from = text.indexOf(job.marker);
          view.editor.replaceRange(replacement, view.editor.offsetToPos(from), view.editor.offsetToPos(from + job.marker.length));
        }
      } else if (this.app.vault.getAbstractFileByPath(job.file.path) === job.file) {
        await this.app.vault.process(job.file, text => replaceUnique(text, job.marker, replacement));
      }
    } catch { new Notice('Could not update a fetched link. The note may have been moved or deleted.'); }
  }

  async saveSettings(): Promise<void> { await this.saveData(this.settings); this.service.clear(); }
  openCookieImport(): void {
    if (!this.settings.cookieImportEnabled) { new Notice('Enable Bilibili cookie import in the plugin settings first.'); return; }
    new CookieImportModal(this).open();
  }
  async clearImportedCookies(): Promise<void> {
    try {
      const failed = await this.cookieImporter.clear();
      this.service.clear();
      new Notice(failed ? `Could not clear ${failed} imported cookies. Retry before restarting the app.` : 'Imported cookies cleared. Existing Bilibili login may be affected.');
    } catch { new Notice('Web viewer cookie access is unavailable.'); }
  }
  onunload(): void {
    this.alive = false;
    this.service?.stop();
    this.browser?.stop();
    void this.cookieImporter?.clear().catch(() => undefined);
    for (const job of this.jobs.values()) void this.replaceJob(job, job.url);
    this.jobs.clear();
  }
}

class CheckUrlModal extends Modal {
  constructor(private plugin: SessionLinkTitles) { super(plugin.app); }
  onOpen(): void {
    this.titleEl.setText('Check a URL');
    let url = '';
    new Setting(this.contentEl).setName('URL').addText(t => t.setPlaceholder('https://…').onChange(value => { url = value.trim(); }));
    const result = this.contentEl.createEl('p', { cls: 'session-link-titles-result', text: 'No request is sent until you click Check.' });
    new Setting(this.contentEl).addButton(b => b.setButtonText('Check').setCta().onClick(async () => {
      if (!httpUrl(url)) { result.setText('Enter an HTTP or HTTPS URL without embedded credentials.'); return; }
      b.setDisabled(true);
      result.setText('Fetching title…');
      try {
        const title = await this.plugin.service.get(url);
        result.setText(title ? `${title.title}\nSource: ${title.source}\n\n${markdownLink(title.title, url)}` : 'No valid title found. If a browser tab opened, inspect it manually, then retry.');
      } finally { b.setDisabled(false); }
    }));
  }
  onClose(): void { this.contentEl.empty(); }
}
