import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8');

test('inline scripts parse', () => {
  const scripts = [...html.matchAll(/<script>([^]*?)<\/script>/g)];
  assert.ok(scripts.length >= 3);
  for (const [, source] of scripts) assert.doesNotThrow(() => new Function(source));
});

test('core and cloud UI are present', () => {
  for (const id of ['corePanel', 'orb', 'coreListen', 'voiceLanguage', 'chatView']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.ok(html.includes('api/status'));
  assert.ok(html.includes('api/chat'));
});
