import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCookies, CookieImporter, type SessionCookie } from '../src/cookies';

const fixture = { domain: '.bilibili.com', path: '/', name: 'SESSDATA', value: 'fake-test-only', secure: true, httpOnly: true, expirationDate: 9999999999 };
test('JSON imports only Bilibili domains, deduplicates, skips expiry and removes persistence', () => {
  const batch = parseCookies(JSON.stringify({ cookies: [fixture, { ...fixture, value: 'replacement' }, { ...fixture, domain: 'www.bilibili.com', hostOnly: true }, { ...fixture, domain: 'bilibili.com.evil.test' }, { ...fixture, expirationDate: 1 }] }), 100);
  assert.equal(batch.cookies.length, 2);
  assert.equal(batch.skipped, 2);
  assert.equal(batch.cookies[0].value, 'replacement');
  assert.equal(batch.cookies[0].httpOnly, true);
  assert.equal(batch.cookies[1].domain, undefined);
  assert.equal(batch.cookies[1].url, 'https://www.bilibili.com/');
  assert.ok(batch.cookies.every(c => !('expirationDate' in c)));
});
test('Netscape HttpOnly and host-only flags are preserved without displaying values', () => {
  const batch = parseCookies('# Netscape HTTP Cookie File\n#HttpOnly_.bilibili.com\tTRUE\t/\tTRUE\t9999999999\tSESSDATA\tfake-only\nwww.bilibili.com\tFALSE\t/video\tFALSE\t0\tfoo\tbar');
  assert.equal(batch.cookies[0].httpOnly, true);
  assert.equal(batch.cookies[0].secure, true);
  assert.equal(batch.cookies[1].domain, undefined);
  assert.equal(batch.cookies[1].path, '/video');
});
test('malformed, oversized and dangerous exports fail before writing and errors omit values', () => {
  for (const input of ['[{"value":"private-marker"', JSON.stringify([{ ...fixture, name: 'bad\nname' }]), JSON.stringify([{ ...fixture, path: '//evil.test/?x' }]), JSON.stringify([{ ...fixture, value: 'private-marker\n' }]), JSON.stringify([{ ...fixture, expirationDate: 'tomorrow' }]), JSON.stringify(Array(201).fill(fixture)), 'x'.repeat(1024 * 1024 + 1)]) {
    assert.throws(() => parseCookies(input), error => error instanceof Error && !error.message.includes('private-marker'));
  }
  assert.equal(parseCookies(JSON.stringify([{ ...fixture, domain: '.evil-bilibili.com' }, { ...fixture, domain: 'bilibili.com:443' }])).cookies.length, 0);
});
test('import is opt-in, serialized, scoped and retains only removal metadata', async () => {
  const writes: SessionCookie[] = [], removes: string[] = [];
  let enabled = false;
  const importer = new CookieImporter(() => ({ set: async c => { writes.push(c); }, remove: async (url, name) => { removes.push(url + ' ' + name); } }), () => enabled);
  const batch = parseCookies(JSON.stringify([fixture]));
  await assert.rejects(importer.import(batch), /Enable/);
  assert.equal(writes.length, 0);
  enabled = true;
  const importing = importer.import(batch), clearing = importer.clear();
  assert.deepEqual(await importing, { imported: 1, failed: 0 });
  assert.equal(await clearing, 0);
  assert.deepEqual(removes, ['https://bilibili.com/ SESSDATA']);
  const foreign = { cookies: [{ ...batch.cookies[0], domain: '.example.com', url: 'https://example.com/' }], skipped: 0 };
  assert.deepEqual(await importer.import(foreign), { imported: 0, failed: 1 });
  assert.equal(writes.length, 1);
  assert.ok(!('expirationDate' in writes[0]));
});
test('native failures are summarized and failed removals can be retried', async () => {
  let failRemove = true;
  const importer = new CookieImporter(() => ({ set: async c => { if (c.name === 'fail') throw new Error('secret-from-native'); }, remove: async () => { if (failRemove) throw new Error('secret-from-native'); } }), () => true);
  assert.deepEqual(await importer.import(parseCookies(JSON.stringify([fixture, { ...fixture, name: 'fail' }]))), { imported: 1, failed: 1 });
  assert.equal(await importer.clear(), 1);
  failRemove = false;
  assert.equal(await importer.clear(), 0);
});
