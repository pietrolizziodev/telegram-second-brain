// Optional check: starts a real n8n, publishes the workflow, sends it Telegram messages and looks at the notes it writes.
//   N8N_BIN=/path/to/n8n npm run test:n8n
// Needs n8n and openssl. No account and no key: every HTTPS call is redirected to test/n8n/fake-apis.mjs, on this computer.
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gemini } from '../helpers/run-node.mjs';
import { startFakeApis } from './fake-apis.mjs';

const bin = process.env.N8N_BIN || 'n8n';
const port = Number(process.env.N8N_TEST_PORT || 5690);
const token = '1:x';
const dir = mkdtempSync(join(tmpdir(), 'brain-n8n-'));
const file = (name) => join(dir, name);
const hosts = ['api.telegram.org', 'generativelanguage.googleapis.com', 'www.googleapis.com', 'oauth2.googleapis.com'];
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=fake-apis', '-addext', 'subjectAltName=' + hosts.map((h) => 'DNS:' + h).join(','), '-keyout', file('key.pem'), '-out', file('cert.pem')], { stdio: 'ignore' });
const apis = await startFakeApis({ key: readFileSync(file('key.pem')), cert: readFileSync(file('cert.pem')), token });

const env = {
  ...process.env, N8N_USER_FOLDER: dir, N8N_ENCRYPTION_KEY: 'only-for-this-test', N8N_PORT: String(port), N8N_LISTEN_ADDRESS: '127.0.0.1', N8N_RUNNERS_BROKER_PORT: String(port + 1), WEBHOOK_URL: 'https://bot.example.com/',
  N8N_DIAGNOSTICS_ENABLED: 'false', N8N_VERSION_NOTIFICATIONS_ENABLED: 'false', N8N_TEMPLATES_ENABLED: 'false', N8N_PERSONALIZATION_ENABLED: 'false', N8N_MCP_REGISTRY_ENABLED: 'false',
  NODE_EXTRA_CA_CERTS: file('cert.pem'), FAKE_API_PORT: String(apis.port), NODE_OPTIONS: '--require ' + JSON.stringify(fileURLToPath(new URL('./redirect.cjs', import.meta.url))),
};
for (const k of Object.keys(env)) if (/proxy/i.test(k) || k === 'SSL_CERT_FILE') delete env[k]; // stay on this computer
const n8n = (...args) => new Promise((ok, ko) => execFile(bin, args, { env, maxBuffer: 1 << 28 }, (err, out, errOut) => (err ? ko(new Error(args.join(' ') + '\n' + (out + errOut).slice(-1500))) : ok(out))));

const credentials = [
  { id: 'telegram1', name: 'Fake Telegram', type: 'telegramApi', data: { accessToken: token, baseUrl: 'https://api.telegram.org' } },
  { id: 'gemini1', name: 'Fake Gemini', type: 'googlePalmApi', data: { host: 'https://generativelanguage.googleapis.com', apiKey: 'x' } },
  { id: 'drive1', name: 'Fake Google Drive', type: 'googleDriveOAuth2Api', data: { clientId: 'x', clientSecret: 'x', oauthTokenData: { access_token: 'x', refresh_token: 'x', token_type: 'Bearer', expires_in: 3600 } } },
];
const shipped = readFileSync(new URL('../../workflows/telegram-second-brain.json', import.meta.url), 'utf8');
// What a person does after importing: pick the credentials and fill in the placeholders. The first copy still has them.
const ready = (id, text) => {
  const w = JSON.parse(text);
  const ref = (n) => { const c = credentials.find((x) => x.id === n); return { [c.type]: { id: c.id, name: c.name } }; };
  for (const n of w.nodes) {
    if (/telegram(Trigger)?$/.test(n.type)) n.credentials = ref('telegram1');
    if (/googleGemini$/.test(n.type) || n.parameters.nodeCredentialType) n.credentials = ref('gemini1');
    if (/googleDrive$/.test(n.type)) n.credentials = ref('drive1');
  }
  return { ...w, id };
};

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (what, test, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(200)) { const v = await test(); if (v) return v; } throw new Error('Waited too long for ' + what + '\nLast calls:\n' + apis.calls.slice(-6).map((c) => c.method + ' ' + c.host + c.path + ' ' + JSON.stringify(c.body).slice(0, 200)).join('\n') + '\nn8n says:\n' + log.split('\n').filter((l) => !/altnames|^ {4}at |Strapi/.test(l)).join('\n').slice(-900)); };
let server = null, log = '';
const start = async () => {
  log = '';
  server = spawn(bin, ['start'], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  for (const s of [server.stdout, server.stderr]) s.on('data', (d) => { log += d; });
  await until('n8n to publish the bot', () => /Activated workflow|Editor is now accessible/.test(log) && apis.state.webhook);
  await until('the address of the bot', () => fetch(`http://127.0.0.1:${port}${new URL(apis.state.webhook.url).pathname}`, { method: 'POST' }).then((r) => r.status !== 404, () => false));
};
// n8n starts itself again as a child process, so the whole group has to stop before the port is free.
const group = (signal) => { try { process.kill(-server.pid, signal); return true; } catch { return false; } };
const stop = async () => {
  if (!server || !group('SIGTERM')) return;
  for (let i = 0; i < 100 && group(0); i++) await wait(200);
  group('SIGKILL');
};

let count = 0;
const texts = () => apis.calls.filter((c) => c.host === 'api.telegram.org' && /sendMessage$/.test(c.path)).map((c) => c.body);
// Sends one message as Telegram would and waits for the last reply.
async function send(message, { replies = 1, from = 111 } = {}) {
  const before = texts().length;
  const hook = new URL(apis.state.webhook.url);
  const res = await fetch(`http://127.0.0.1:${port}${hook.pathname}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(apis.state.webhook.secret ? { 'x-telegram-bot-api-secret-token': apis.state.webhook.secret } : {}) },
    body: JSON.stringify({ update_id: ++count, message: { message_id: count, date: 1, from: { id: from, is_bot: false, first_name: 'Test' }, chat: { id: from, type: 'private' }, ...message } }),
  });
  assert.equal(res.status, 200);
  if (replies) await until('a reply', () => texts().length >= before + replies);
  else await wait(3000);
  return texts().slice(before).map((b) => b.text);
}

let failed = false;
const step = async (name, fn) => { try { const extra = await fn(); console.log('  ok   ' + name + (extra ? ' (' + extra + ')' : '')); } catch (err) { failed = true; console.log('  FAIL ' + name + '\n' + (err.stack || err)); } };
const asked = [];
apis.state.answer = (body) => { asked.push(body); return { value: gemini({}) }; };
try {
  writeFileSync(file('credentials.json'), JSON.stringify(credentials));
  console.log('n8n ' + (await n8n('--version')).trim().split('\n').pop());
  await step('the file as shipped imports without changes', () => n8n('import:workflow', '--input=' + fileURLToPath(new URL('../../workflows/telegram-second-brain.json', import.meta.url))).then(() => ''));
  await n8n('import:credentials', '--input=' + file('credentials.json'));

  writeFileSync(file('new.json'), JSON.stringify(ready('brainTest0000001', shipped)));
  await n8n('import:workflow', '--input=' + file('new.json'));
  await n8n('publish:workflow', '--id=brainTest0000001');
  await start();
  await step('before the settings are filled in, the bot tells you your id', async () => {
    const [reply] = await send({ text: '/start' });
    assert.match(reply, /Your Telegram id is <code>111<\/code>/);
  });
  await stop();
  await n8n('unpublish:workflow', '--id=brainTest0000001');

  apis.state.webhook = null;
  writeFileSync(file('ready.json'), JSON.stringify(ready('brainTest0000002', shipped.replace('YOUR_TELEGRAM_USER_ID', '111').replace('YOUR_GOOGLE_DRIVE_FOLDER_ID', 'folder1'))));
  await n8n('import:workflow', '--input=' + file('ready.json'));
  await n8n('publish:workflow', '--id=brainTest0000002');
  await start();

  await step('a stranger gets no answer and reaches nothing', async () => {
    const before = apis.calls.length;
    assert.deepEqual(await send({ text: 'https://example.com/' }, { from: 999, replies: 0 }), []);
    assert.equal(apis.calls.length, before);
  });
  await step('a page becomes a Markdown file in the folder', async () => {
    apis.state.answer = (body) => { asked.push(body); return { value: gemini({ title: 'Slip boxes', category: 'other', tags: ['note taking'], summary: 'How a slip box works: "one idea, one card" — è semplice.' }) }; };
    const [working, reply] = await send({ text: 'https://example.com/slip-box' }, { replies: 2 });
    assert.match(working, /Reading it/);
    assert.match(reply, /^<b>Slip boxes<\/b>[\s\S]*https:\/\/drive\.google\.com\/file\/d\/file1\/view/);
    assert.deepEqual(asked.at(-1).tools, [{ urlContext: {} }]);
    const [note] = apis.drive;
    assert.deepEqual([note.name, note.parents, note.mimeType], ['Slip boxes.md', ['folder1'], 'text/markdown']);
    assert.match(note.text, /^---\ntitle: "Slip boxes"\ncreated: \d{4}-\d\d-\d\d \d\d:\d\d\ntype: page\nsource: "https:\/\/example\.com\/slip-box"\ntags: \[other, note-taking\]\n---\n/);
    assert.match(note.text, /è semplice/);
  });
  await step('the next note links to the first, and not to a title the model made up', async () => {
    apis.state.answer = (body) => { asked.push(body); return { value: gemini({ title: 'Index cards', related: ['Slip boxes', 'A note that does not exist'] }) }; };
    await send({ text: 'Try index cards for a week' });
    assert.match(asked.at(-1).contents[0].parts[0].text, /Existing notes:\n- Slip boxes/);
    assert.match(apis.drive[1].text, /## Related\n- \[\[Slip boxes\]\]\n$/);
  });
  await step('a page that did not open is not saved, even when the model writes a summary', async () => {
    apis.state.answer = () => ({ value: gemini({ title: 'A famous book', summary: 'I know this one.' }, { opened: ['ERROR'] }) });
    const replies = await send({ text: 'https://example.com/book' }, { replies: 2 });
    assert.match(replies[1], /^<b>Not saved\.<\/b> The page did not open/);
    assert.equal(apis.drive.length, 2);
  });
  await step('a video goes from Telegram to Gemini to a note', async () => {
    apis.state.answer = (body) => { asked.push(body); return { value: gemini({ title: 'A clip', transcript: 'Hello there' }) }; };
    await send({ video: { file_id: 'v', file_size: 1000, mime_type: 'video/mp4' }, caption: 'look at the end' }, { replies: 2 });
    assert.equal(apis.state.uploads, 1);
    assert.deepEqual(asked.at(-1).contents[0].parts[0], { fileData: { fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/abc', mimeType: 'video/mp4' } });
    assert.match(apis.drive[2].text, /## My words\nlook at the end\n\n## Transcript\n> Hello there/);
  });
  await step('when Gemini is busy it tries again', async () => {
    let n = 0;
    apis.state.answer = () => (++n < 3 ? { status: 503, value: { error: { code: 503, message: 'high demand', status: 'UNAVAILABLE' } } } : { value: gemini({ title: 'Third time' }) });
    await send({ text: 'https://example.com/busy' }, { replies: 2 });
    assert.equal(apis.drive[3].name, 'Third time.md');
    return n + ' calls';
  });
  await step('when Gemini refuses, your own words are saved anyway', async () => {
    apis.state.answer = () => ({ status: 429, value: { error: { code: 429, message: 'quota', status: 'RESOURCE_EXHAUSTED' } } });
    const [reply] = await send({ text: 'Call the printer on Monday' });
    assert.match(reply, /Saved as you wrote it[\s\S]*free quota/);
    assert.match(apis.drive[4].text, /## Text\nCall the printer on Monday\n$/);
  });
  await step('when Drive refuses, the bot says so', async () => {
    apis.state.driveDown = true;
    const replies = await send({ text: 'This one will not be saved' });
    apis.state.driveDown = false;
    assert.match(replies[0], /^<b>Not saved\.<\/b> A step of the workflow failed/);
    return replies[0].slice(0, 160);
  });
  await step('no call went to a host outside the list', () => assert.deepEqual([...new Set(apis.calls.map((c) => c.host))].filter((h) => !hosts.includes(h)), []));
} catch (err) { failed = true; console.log('  FAIL set-up\n' + (err.stack || err)); } finally {
  await stop();
  apis.close();
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
  else console.log('kept: ' + dir);
}
process.exit(failed ? 1 : 0);
