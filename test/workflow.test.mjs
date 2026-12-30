import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { files, render } from '../src/build.mjs';
import { main } from './helpers/run-node.mjs';

const nodes = main.nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote');
const names = new Set(nodes.map((n) => n.name));
const links = Object.entries(main.connections).flatMap(([from, { main: outputs }]) => outputs.flatMap((o, output) => o.map((c) => ({ from, output, to: c.node }))));
const trigger = nodes.find((n) => /Trigger$/.test(n.type));

test('the JSON file is exactly what the sources produce', () => {
  for (const [path, build] of Object.entries(files)) assert.equal(readFileSync(new URL('../src/' + path, import.meta.url), 'utf8'), render(build), path);
});
test('it has the fields n8n needs to import it', () => {
  for (const key of ['name', 'nodes', 'connections', 'settings']) assert.ok(main[key], key);
  assert.equal(new Set(main.nodes.map((n) => n.id)).size, main.nodes.length, 'ids are unique');
  assert.equal(names.size, nodes.length, 'names are unique');
  for (const n of main.nodes) {
    assert.match(n.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/, n.name);
    assert.ok(typeof n.typeVersion === 'number' && n.position.length === 2 && n.position.every(Number.isFinite), n.name);
  }
});
test('every link goes from a real node to a real node, and every node is reached', () => {
  for (const l of links) assert.ok(names.has(l.from) && names.has(l.to), `${l.from} -> ${l.to}`);
  const reached = new Set([trigger.name]);
  for (let size = 0; size !== reached.size;) { size = reached.size; for (const l of links) if (reached.has(l.from)) reached.add(l.to); }
  assert.deepEqual([...names].filter((n) => !reached.has(n)), []);
});
test('nodes that read another node come after it', () => {
  const before = (name, seen = new Set()) => { for (const l of links) if (l.to === name && !seen.has(l.from)) { seen.add(l.from); before(l.from, seen); } return seen; };
  for (const n of nodes) for (const [, other] of JSON.stringify(n.parameters).matchAll(/\$\('([^']+)'\)/g)) assert.ok(before(n.name).has(other), `${n.name} reads ${other}`);
});
test('the trigger has a name without spaces, or n8n registers an address that answers 404', () => assert.match(trigger.name, /^[A-Za-z]+$/));
test('the code uses nothing that is missing inside an n8n Code node', () => {
  for (const n of nodes.filter((x) => x.type === 'n8n-nodes-base.code')) {
    assert.doesNotThrow(() => new Function('$', '$input', '$now', n.parameters.jsCode), n.name);
    assert.doesNotMatch(n.parameters.jsCode, /\brequire\(|\bprocess\.|\$env|\beval\(|\bfetch\(|new URL(SearchParams)?\(/, n.name);
  }
});
test('a step that can fail tells you', () => {
  const told = new Set(links.filter((l) => l.to === 'Tell me it failed').map((l) => l.from));
  assert.deepEqual([...told].sort(), ['Download the video', 'Notes in the folder', 'Save in Drive', 'Send the video to Gemini', 'Write the note']);
});
test('it only calls Gemini by address, and it only writes to the chat the message came from', () => {
  const hosts = new Set([...JSON.stringify(main).matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]));
  assert.deepEqual([...hosts].sort(), ['drive.google.com', 'generativelanguage.googleapis.com', 'www.youtube.com']);
  for (const n of nodes.filter((x) => /telegram$/.test(x.type) && x.parameters.text)) assert.equal(n.parameters.chatId, "={{ $('Read the message').first().json.chatId }}", n.name);
});
test('it ships without credentials, pinned data or ids of an instance', () => {
  assert.deepEqual(main.pinData, {});
  for (const key of ['id', 'versionId', 'active', 'tags', 'shared', 'owner']) assert.ok(!(key in main), key);
  for (const n of main.nodes) assert.ok(!('credentials' in n) && !('webhookId' in n), n.name);
});

test('no secrets and no personal data in any file of the repository', () => {
  const skip = new Set(['.git', 'node_modules', 'media']);
  const list = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (skip.has(e.name) ? [] : e.isDirectory() ? list(new URL(e.name + '/', dir)) : [new URL(e.name, dir)]));
  const rules = {
    'Google API key': /AIza[0-9A-Za-z_-]{35}/, 'Telegram bot token': /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/, 'private key': /-----BEGIN [A-Z ]*PRIVATE KEY/, 'OpenAI or Anthropic key': /\bsk-[A-Za-z0-9_-]{20,}/,
    'GitHub token': /\bgh[pousr]_[A-Za-z0-9]{36}/, 'Google OAuth client': /\d{6,}-[a-z0-9]{20,}\.apps\.googleusercontent\.com/, 'JSON web token': /\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}/, 'bearer header': /Bearer [A-Za-z0-9._-]{20,}/,
    'Google Drive id': /\/(d|folders)\/[A-Za-z0-9_-]{25,}/, 'email address': /[A-Za-z0-9._%+-]+@(?!example\.(com|org|net)\b)[A-Za-z][A-Za-z0-9-]*\.[A-Za-z]{2,}/, 'public IP address': /\b(?!127\.|0\.|10\.|192\.168\.|169\.254\.)\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/,
    'home folder': /\/(home|Users)\/[A-Za-z0-9]+/, 'tunnel address': /ngrok/i,
  };
  for (const file of list(new URL('../', import.meta.url))) {
    const text = readFileSync(file, 'utf8');
    for (const [what, re] of Object.entries(rules)) if (!(what === 'tunnel address' && file.pathname.endsWith('workflow.test.mjs'))) assert.doesNotMatch(text, re, `${what} in ${file.pathname}`);
  }
});
