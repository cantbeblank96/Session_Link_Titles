import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildSync } from 'esbuild';

// Exercise the actual paste handler/editor update code, with only the Obsidian
// host replaced. No network requests or user's vault are touched by these tests.
const bundle = buildSync({ entryPoints: ['src/main.ts'], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['obsidian'] }).outputFiles[0].text;
class MarkdownView { constructor(public file: { path: string }, public editor: FakeEditor) {} }
class FakeEditor {
  text = '';
  getValue() { return this.text; }
  getCursor() { return { line: 0, ch: 0 }; }
  listSelections() { return [{}]; }
  getSelection() { return ''; }
  posToOffset(pos: { line: number; ch: number }) {
    return this.text.split('\n').slice(0, pos.line).reduce((total, line) => total + line.length + 1, 0) + pos.ch;
  }
  offsetToPos(offset: number) { const lines = this.text.slice(0, offset).split('\n'); return { line: lines.length - 1, ch: lines.at(-1)!.length }; }
  replaceSelection(text: string) { this.text = text + this.text; }
  replaceRange(text: string, from: { line: number; ch: number }, to: { line: number; ch: number }) {
    const a = this.posToOffset(from), b = this.posToOffset(to);
    this.text = this.text.slice(0, a) + text + this.text.slice(b);
  }
}
function setup() {
  const sandbox = { module: { exports: {} }, exports: {}, require: () => ({ Plugin: class {}, MarkdownView, PluginSettingTab: class {}, Modal: class {}, Notice: class {} }), crypto, URL, console, setTimeout, clearTimeout };
  vm.runInNewContext(bundle, sandbox);
  // TypeScript private methods remain callable in this isolated host simulation.
  const Constructor = (sandbox.module.exports as { default: new () => any }).default;
  const plugin = new Constructor();
  const editor = new FakeEditor(), file = { path: 'note.md' };
  const views = [new MarkdownView(file, editor)];
  let disk = '';
  plugin.alive = true;
  plugin.app = {
    workspace: { getLeavesOfType: () => views.map(view => ({ view })) },
    vault: { getAbstractFileByPath: (path: string) => path === file.path ? file : null,
      process: async (_: unknown, change: (text: string) => string) => { disk = change(disk); } },
  };
  let complete!: (result: unknown) => void;
  plugin.service = { get: () => new Promise(resolve => { complete = resolve; }), stop() {} };
  plugin.browser = { stop() {} };
  const paste = (text: string, prevented = false) => {
    const event = { defaultPrevented: prevented, clipboardData: { getData: () => text }, preventDefault() { this.defaultPrevented = true; } };
    plugin.onPaste(event, editor, { file });
    return event;
  };
  return { plugin, editor, file, views, paste, resolve: (value: unknown) => complete(value), setDisk: (text: string) => { disk = text; }, getDisk: () => disk };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('automatic paste inserts a marker and writes the resolved title through the editor', async () => {
  const ctx = setup();
  assert.ok(ctx.paste('https://example.com/').defaultPrevented);
  assert.match(ctx.editor.text, /Fetching title/);
  ctx.resolve({ title: 'Actual title', source: 'browser' });
  await settle();
  assert.equal(ctx.editor.text, '[Actual title](https://example.com/)');
});

test('an edit or undo during fetching is preserved rather than overwritten', async () => {
  const ctx = setup();
  ctx.paste('https://example.com/');
  ctx.editor.text = 'My replacement';
  ctx.resolve({ title: 'Late title', source: 'http' });
  await settle();
  assert.equal(ctx.editor.text, 'My replacement');
});

test('after switching notes, only the captured original file is processed', async () => {
  const ctx = setup();
  ctx.paste('https://example.com/');
  ctx.setDisk(ctx.editor.text);
  ctx.file.path = 'renamed.md';
  ctx.views.length = 0;
  ctx.editor.text = 'Unrelated note now using the editor';
  ctx.resolve({ title: 'Title', source: 'browser' });
  await settle();
  assert.equal(ctx.editor.text, 'Unrelated note now using the editor');
  assert.equal(ctx.getDisk(), '[Title](https://example.com/)');
});

test('failed requests and plugin unload restore the original URL', async () => {
  const failed = setup();
  failed.paste('https://example.com/'); failed.resolve(null); await settle();
  assert.equal(failed.editor.text, 'https://example.com/');
  const unloaded = setup();
  unloaded.paste('https://example.com/'); unloaded.plugin.onunload(); await settle();
  assert.equal(unloaded.editor.text, 'https://example.com/');
  unloaded.resolve({ title: 'Late', source: 'http' }); await settle();
  assert.equal(unloaded.editor.text, 'https://example.com/');
});

test('mixed text, code contexts and pastes claimed by another plugin are untouched', () => {
  const ctx = setup();
  assert.equal(ctx.paste('Read https://example.com/').defaultPrevented, false);
  assert.equal(ctx.editor.text, '');
  ctx.paste('https://example.com/', true);
  assert.equal(ctx.editor.text, '');
  ctx.editor.text = '---\nurl: ';
  assert.equal(ctx.paste('https://example.com/').defaultPrevented, false);
  assert.equal(ctx.editor.text, '---\nurl: ');
});
