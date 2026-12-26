import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { test } from 'node:test';
import manifest from '../../src/assets/manifest.json' with { type: 'json' };
import english from '../../src/assets/_locales/en/messages.json' with { type: 'json' };

await test('ships only packaged MV3 assets with optional HTTP hosts', () => {
  const files = readdirSync('.', { recursive: true, encoding: 'utf8' })
    .filter((path) => statSync(path).isFile())
    .map((path) => path.replaceAll('\\', '/'));
  const assets = [
    'manifest.json',
    'LICENSE',
    'PREACT-LICENSE',
    'background.js',
    'content.js',
    'options.html',
    'popup.html',
    '_locales/en/messages.json',
    '_locales/ja/messages.json',
    ...Object.values(manifest.icons),
  ];
  for (const file of assets) assert.ok(files.includes(file), `Missing asset: ${file}`);
  for (const file of files) {
    assert.ok(
      assets.includes(file) || /^assets\/[\w.-]+\.(js|css)$/.test(file),
      `Unexpected asset: ${file}`
    );
    assert.ok(statSync(file).size > 0, `Empty asset: ${file}`);
  }
  const packed: unknown = JSON.parse(readFileSync('manifest.json', 'utf8'));
  assert.deepEqual(packed, manifest);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.equal(manifest.options_page, 'options.html');
  assert.equal(manifest.default_locale, 'en');
  assert.match(manifest.minimum_chrome_version, /^[1-9]\d*$/);
  assert.match(manifest.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.notEqual(manifest.version, '0.0.0');
  assert.ok(manifest.version.split('.').every((part) => Number(part) <= 65535));
  assert.deepEqual(manifest.permissions, ['activeTab', 'storage', 'scripting']);
  assert.deepEqual(manifest.optional_host_permissions, ['http://*/*', 'https://*/*']);
  assert.ok(!('host_permissions' in manifest));
  assert.ok(!('content_scripts' in manifest));
  for (const page of ['popup.html', 'options.html']) {
    const links = [...readFileSync(page, 'utf8').matchAll(/(?:src|href)="([^"]+)"/g)];
    assert.ok(links.length > 0);
    for (const [, link] of links)
      assert.ok(link && files.includes(link.replace(/^\.\//, '')), `Missing dependency ${link}`);
  }
});

await test('includes correctly sized PNG icons', () => {
  assert.ok(manifest.icons['128']);
  for (const [size, path] of Object.entries(manifest.icons)) {
    const bytes = readFileSync(path);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(bytes.toString('ascii', 12, 16), 'IHDR');
    assert.equal(bytes.readUInt32BE(16), Number(size));
    assert.equal(bytes.readUInt32BE(20), Number(size));
  }
});

await test('provides complete English and Japanese controls and store descriptions', () => {
  for (const locale of ['en', 'ja']) {
    const messages: unknown = JSON.parse(readFileSync(`_locales/${locale}/messages.json`, 'utf8'));
    assert.ok(messages && typeof messages === 'object');
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(english).sort());
    for (const key of Object.keys(english)) {
      const entry: unknown = Reflect.get(messages, key);
      assert.ok(
        entry &&
          typeof entry === 'object' &&
          'message' in entry &&
          typeof entry.message === 'string' &&
          entry.message.trim(),
        `Missing ${locale}:${key}`
      );
      if (key === 'description') assert.ok(entry.message.length <= 132);
    }
  }
  assert.equal(manifest.description, '__MSG_description__');
  assert.ok(manifest.name.length <= 75);
});
