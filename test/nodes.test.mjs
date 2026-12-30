import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ME, files, gemini, message, read, run, settings, write } from './helpers/run-node.mjs';

const kind = (over) => { const m = read(over); return m && [m.kind, m.source ?? '', m.words ?? m.reply]; };

// ---- who can write
test('a stranger, a group and an edited message get nothing', () => {
  assert.equal(read({ from: { id: 999 }, text: 'hello' }), undefined);
  assert.equal(read({ chat: { id: -5, type: 'group' }, text: 'hello' }), undefined);
  assert.deepEqual(run('Read the message', { Settings: [settings()], Telegram: [{ edited_message: message().message }] }), []);
});
test('with the placeholders still there, the bot helps you to replace them', () => {
  const fresh = run('Settings', {})[0];
  assert.match(read({ text: '/start' }, fresh).reply, new RegExp('<code>' + ME + '</code>'));
  assert.match(read({ text: 'hello' }, { ...fresh, allowedUsers: [ME] }).reply, /folderId/);
});
test('the id works as a number too', () => assert.equal(read({ text: 'hello' }, settings({ allowedUsers: [ME] })).kind, 'note'));

// ---- what arrived
test('a link alone is a page, also without https and with a full stop after it', () => {
  assert.deepEqual(kind({ text: 'https://example.com/a?b=1#c' }), ['page', 'https://example.com/a?b=1', '']);
  assert.deepEqual(kind({ text: 'example.com/a', entities: [{ type: 'url', offset: 0, length: 13 }] }), ['page', 'https://example.com/a', '']);
  assert.deepEqual(kind({ text: 'https://example.com/a.' }), ['page', 'https://example.com/a', '.']);
  assert.deepEqual(kind({ text: 'https://en.wikipedia.org/wiki/Mercury_(planet)', entities: [{ type: 'url', offset: 0, length: 46 }] })[1], 'https://en.wikipedia.org/wiki/Mercury_(planet)');
});
test('a link hidden behind a word is found', () => assert.deepEqual(kind({ text: 'read this', entities: [{ type: 'text_link', offset: 5, length: 4, url: 'https://example.com/x' }] }), ['page', 'https://example.com/x', 'read this']));
test('words next to a link are kept, a long text with a link stays a note', () => {
  assert.deepEqual(kind({ text: 'for the talk https://example.com/' }), ['page', 'https://example.com/', 'for the talk']);
  const long = 'word '.repeat(80) + 'https://example.com/';
  assert.deepEqual(kind({ text: long }).slice(0, 2), ['note', 'https://example.com/']);
});
test('every shape of a YouTube address gives the same one', () => {
  for (const a of ['https://www.youtube.com/watch?v=abcdefghijk&t=10s', 'https://youtu.be/abcdefghijk?si=1', 'https://m.youtube.com/watch?app=x&v=abcdefghijk', 'https://youtube.com/shorts/abcdefghijk', 'https://www.youtube.com/live/abcdefghijk']) assert.deepEqual(kind({ text: a }), ['youtube', 'https://www.youtube.com/watch?v=abcdefghijk', ''], a);
  assert.equal(kind({ text: 'https://www.youtube.com/@channel' })[0], 'page');
  assert.equal(kind({ text: 'https://notyoutube.com/watch?v=abcdefghijk' })[0], 'page');
});
test('addresses that are not public web pages are refused', () => {
  for (const a of [
    'http://localhost/', 'http://localhost:5678/', 'http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://192.168.1.1', 'http://[::1]/', 'http://2130706433/', 'http://0x7f000001/', 'http://0x7f.1/', 'http://127.1/',
    'http://intranet/', 'http://printer.local/', 'http://db.internal/', 'http://router.lan/', 'http://nas.home.arpa/', 'http://127.0.0.1./', 'http://１２７.0.0.1/', 'http://127。0。0。1/',
    'https://user:pass@example.com/', 'https://example.com@127.0.0.1/', 'https://example.com:8080/', 'http://example.com\\@127.0.0.1/', 'http://%31%32%37%2e0%2e0%2e1/', 'http://exa mple.com/',
  ]) assert.match(String(kind({ text: 'x', entities: [{ type: 'text_link', offset: 0, length: 1, url: a }] })[2]), /only open public/, a);
  for (const a of ['file:///etc/passwd', 'ftp://example.com/', 'tg://user?id=1', 'javascript:alert(1)']) assert.match(kind({ text: 'x', entities: [{ type: 'text_link', offset: 0, length: 1, url: a }] })[2], /only open public/, a);
});
test('an address with accents or another alphabet is fine', () => assert.equal(kind({ text: 'https://münchen.example.org/straße' })[1], 'https://münchen.example.org/straße'));
test('videos: normal, round, sent as a file; too big is explained', () => {
  const file_id = 'v';
  for (const over of [{ video: { file_id } }, { video_note: { file_id } }, { document: { file_id, mime_type: 'video/mp4' } }]) assert.equal(kind(over)[0], 'video');
  assert.deepEqual(kind({ video: { file_id }, caption: 'from https://example.com/v' }), ['video', 'https://example.com/v', 'from https://example.com/v']);
  assert.match(kind({ video: { file_id, file_size: 21 * 1024 * 1024 } })[2], /over 20 MB/);
});
test('commands, photos and voice messages get the help text', () => {
  for (const over of [{ text: '/start' }, { text: '/whatever' }, { photo: [{}] }, { voice: {} }, { document: { file_id: 'd', mime_type: 'application/pdf' } }]) assert.equal(read(over).kind, 'reply');
});

// ---- the request
const request = (over, titles = [], s = settings(), more = {}) => run('Build the request', { Settings: [s], 'Read the message': [read(over, s)], 'Notes in the folder': files(...titles), ...more })[0];
test('only a page gives the model a tool, and only a video asks for a transcript', () => {
  const page = request({ text: 'https://example.com/' }).body;
  assert.deepEqual(page.tools, [{ urlContext: {} }]);
  assert.ok('complete' in page.generationConfig.responseSchema.properties);
  const video = request({ video: { file_id: 'v' } }, [], settings(), { 'Send the video to Gemini': [{ fileUri: 'https://g/1', mimeType: 'video/mp4' }] }).body;
  assert.ok(!('tools' in video) && 'transcript' in video.generationConfig.responseSchema.properties);
  const youtube = request({ text: 'https://youtu.be/abcdefghijk' }).body;
  assert.deepEqual(youtube.contents[0].parts[0], { fileData: { fileUri: 'https://www.youtube.com/watch?v=abcdefghijk' } });
  assert.ok(!('tools' in youtube) && !('transcript' in youtube.generationConfig.responseSchema.properties));
  for (const b of [page, video, youtube]) assert.doesNotMatch(b.systemInstruction.parts[0].text, /\{\{/);
});
test('the language and the categories come from the settings', () => {
  const { body, model } = request({ text: 'ciao' }, [], settings({ noteLanguage: 'Italian', categories: ['casa', 'other'], model: 'm' }));
  assert.match(body.systemInstruction.parts[0].text, /Write in Italian\.[\s\S]*one of casa, other\./);
  assert.match(body.contents[0].parts[0].text, /Write every field in Italian[^\n]*$/);
  assert.deepEqual([model, body.generationConfig.responseSchema.properties.category.enum], ['m', ['casa', 'other']]);
});
test('it sees the titles of your notes, not your other files, and not more than you allow', () => {
  const nodes = { Settings: [settings({ titlesToLink: 2 })], 'Read the message': [read({ text: 'x' })], 'Notes in the folder': [{ name: 'a.md' }, { name: 'photo.jpg' }, { name: 'b.md' }, { name: 'c.md' }] };
  assert.match(run('Build the request', nodes)[0].body.contents[0].parts[0].text, /Existing notes:\n- a\n- b\n\n/);
  assert.match(request({ text: 'x' }).body.contents[0].parts[0].text, /\(none yet\)/);
});

// ---- the note
const LINK = 'https://example.com/a';
test('a note, whole', () => {
  const n = write('for the talk ' + LINK, gemini({ title: 'Slip boxes', tags: ['Note Taking', 'code'], tools: ['Obsidian - a notes app'], check: ['Saves two hours a day'], related: ['Index cards'] }), ['Index cards']);
  assert.equal(n.fileName, 'Slip boxes.md');
  assert.equal(n.note, `---
title: "Slip boxes"
created: 2026-12-30 10:00
type: page
source: "https://example.com/a"
tags: [code, note-taking]
---

A summary.

## Key points
- A point

## Tools and links
- Obsidian - a notes app

## Check before you use it
- Saves two hours a day

## My words
for the talk

## Related
- [[Index cards]]
`);
});
test('a page counts as read only if every address Gemini tried was opened', () => {
  const answer = (opened) => write(LINK, gemini({ title: 'Famous book', summary: 'From memory.' }, { opened }));
  for (const opened of [[], ['ERROR'], ['ERROR', 'SUCCESS'], ['PAYWALL'], ['UNSAFE'], ['UNSPECIFIED']]) { const n = answer(opened); assert.equal(n.save, false, opened.join()); assert.match(n.reply, /did not open/); }
  assert.equal(answer(['SUCCESS']).save, true);
});
test('a page that opened but shows nothing is not saved, with the reason', () => {
  assert.match(write(LINK, gemini({ readable: false, problem: 'It asks for <JavaScript>.' })).reply, /^<b>Not saved\.<\/b> It asks for ‹JavaScript›\.$/);
});
test('when only the beginning of a page was read, note and reply say so', () => {
  const n = write(LINK, gemini({ complete: false, last_heading: '4.1. URI References' }));
  for (const t of [n.note, n.reply]) assert.match(t, /Only the beginning of this page was read, up to (")?4\.1\. URI References/);
  assert.doesNotMatch(write(LINK, gemini({ complete: true, last_heading: 'x' })).note, /Only the beginning/);
});
test('your words next to a page that cannot be read are saved, without a summary', () => {
  const n = write('call them on Monday ' + LINK, gemini({ title: 'Invented', summary: 'Invented.' }, { opened: ['ERROR'] }));
  assert.equal(n.fileName, 'call them on Monday.md');
  assert.match(n.note, /Not read: The page did not open[\s\S]*## My words\ncall them on Monday/);
  assert.doesNotMatch(n.note + n.reply, /Invented/);
});
test('errors: busy, out of quota, a private video, a cut answer, an answer that is not JSON', () => {
  const error = (code) => ({ error: { message: 'no', cause: { message: code + ' - "{}"' } } });
  assert.match(write(LINK, error(503)).reply, /did not answer/);
  assert.match(write(LINK, error(429)).reply, /free quota/);
  assert.match(write(LINK, error(400)).reply, /error 400/);
  assert.match(write('https://youtu.be/abcdefghijk', error(403)).reply, /has to be public/);
  assert.match(write('https://youtu.be/abcdefghijk', error(503)).reply, /did not answer/);
  assert.match(write(LINK, gemini({}, { finishReason: 'MAX_TOKENS' })).reply, /too much/);
  assert.match(write(LINK, { candidates: [{ content: { parts: [{ text: 'Sorry' }] }, urlContextMetadata: gemini({}).candidates[0].urlContextMetadata }] }).reply, /usable/);
  assert.match(write(LINK, {}).reply, /Not saved/);
  assert.match(write('buy milk', error(503)).note, /## Text\nbuy milk/);
});
test('only notes that exist are linked, with their own spelling', () => {
  assert.match(write('x', gemini({ related: ['INDEX cards', 'Made up', 'Index cards', '[[Index cards]]'] }), ['Index cards']).note, /## Related\n- \[\[Index cards\]\]\n$/);
  assert.doesNotMatch(write('x', gemini({ related: ['Made up'] }), ['Index cards']).note, /Related/);
});
test('two things with the same title become two notes', () => {
  assert.equal(write('x', gemini({ title: 'Notes' }), ['notes', 'Notes 2']).fileName, 'Notes 3.md');
});
test('a title is always a valid file name and a valid link', () => {
  const name = (title) => write('x', gemini({ title })).fileName;
  assert.equal(name('A/B: "why?" [part #1] | <b>x</b>'), 'A B why part 1 b x b.md');
  assert.equal(name('../../etc/passwd'), 'etc passwd.md');
  assert.equal(name('...'), 'Untitled.md');
  assert.ok(name('long '.repeat(60)).length <= 93);
});
test('text from strangers cannot act inside the note', () => {
  const evil = 'Hi [[Private]] ![x](https://evil.example/p.png) <img src=x onerror=alert(1)> #hacked %%c%% ```dataviewjs\nx\n```';
  const n = write(LINK, gemini({ summary: evil, key_points: [evil], tools: [evil], check: [evil], tags: ['a]\nadmin: true', '#x'] }));
  assert.doesNotMatch(n.note, /\[\[|!\[|<|>(?! )|(^|\s)#hacked|```|%%/);
  assert.match(n.note, /\ntags: \[code, a-admin-true, x\]\n---\n/);
  assert.doesNotMatch(n.reply, /<img/);
  assert.match(write({ forward_origin: { type: 'user' }, text: 'see [[Private]] <b>' }, gemini({})).note, /## Text\n> see \[Private\] ‹b›/);
});
test('your own words are kept exactly as you wrote them', () => {
  assert.match(write('see [[Index cards]] #todo\n- one <2>', gemini({})).note, /## Text\nsee \[\[Index cards\]\] #todo\n- one <2>\n/);
});
test('the reply never breaks the HTML of Telegram and stays under its limit', () => {
  const long = 'a & b < c '.repeat(2000);
  const n = write(LINK, gemini({ title: long, summary: long, check: [long], related: [] }));
  assert.ok(n.reply.length < 4096);
  assert.doesNotMatch(n.reply.replace(/<\/?(b|i)>/g, '').replace(/&(amp|lt|gt);/g, ''), /[<>&]/);
});
