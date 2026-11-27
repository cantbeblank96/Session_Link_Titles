import { PluginSettingTab, Setting } from 'obsidian';
import type SessionLinkTitles from './main';

export class TitleSettingsTab extends PluginSettingTab {
  constructor(private plugin: SessionLinkTitles) { super(plugin.app, plugin); }
  display(): void {
    const el = this.containerEl;
    el.empty();
    new Setting(el).setName('Automatic titles on paste').setDesc('Only handles pasted text containing URLs alone. Plain-text paste bypasses conversion.')
      .addToggle(t => t.setValue(this.plugin.settings.autoPaste).onChange(async value => { this.plugin.settings.autoPaste = value; await this.plugin.saveSettings(); }));
    new Setting(el).setName('Browser fallback').setDesc('If an HTTP request fails, load allowed sites in the core Web viewer using its existing session. Websites execute their own scripts; no cookies are exported.')
      .addToggle(t => t.setValue(this.plugin.settings.browserFallback).onChange(async value => { this.plugin.settings.browserFallback = value; await this.plugin.saveSettings(); }));
    new Setting(el).setName('Browser domains').setDesc('One domain per line; includes subdomains. Full browser loading is limited to this list. Enable the core Web viewer separately.')
      .addTextArea(t => t.setValue(this.plugin.settings.browserDomains).onChange(async value => { this.plugin.settings.browserDomains = value; await this.plugin.saveSettings(); }));
    new Setting(el).setName('HTTP timeout').setDesc('Seconds before trying the browser. The underlying Obsidian HTTP request cannot be cancelled.')
      .addSlider(t => t.setLimits(1, 30, 1).setValue(this.plugin.settings.httpTimeoutMs / 1000).setDynamicTooltip().onChange(async value => { this.plugin.settings.httpTimeoutMs = value * 1000; await this.plugin.saveSettings(); }));
    new Setting(el).setName('Browser timeout').setDesc('Seconds per browser attempt. Failed tabs stay open for inspection and manual login.')
      .addSlider(t => t.setLimits(3, 60, 1).setValue(this.plugin.settings.browserTimeoutMs / 1000).setDynamicTooltip().onChange(async value => { this.plugin.settings.browserTimeoutMs = value * 1000; await this.plugin.saveSettings(); }));
    new Setting(el).setName('Cache duration').setDesc('Minutes; zero disables caching. Cache stays in memory, never in the vault.')
      .addSlider(t => t.setLimits(0, 60, 1).setValue(this.plugin.settings.cacheMinutes).setDynamicTooltip().onChange(async value => { this.plugin.settings.cacheMinutes = value; await this.plugin.saveSettings(); }));
    new Setting(el).setName('Maximum title length')
      .addSlider(t => t.setLimits(20, 500, 10).setValue(this.plugin.settings.maxTitleLength).setDynamicTooltip().onChange(async value => { this.plugin.settings.maxTitleLength = value; await this.plugin.saveSettings(); }));
    new Setting(el).setName('Clear title cache').addButton(b => b.setButtonText('Clear').onClick(() => this.plugin.service.clear()));
    el.createEl('p', { cls: 'session-link-titles-note', text: 'Desktop alpha. Browser fallback relies on an internal Web viewer interface and may need updates after Obsidian changes. Disable other automatic title plugins to avoid paste conflicts.' });
  }
}
