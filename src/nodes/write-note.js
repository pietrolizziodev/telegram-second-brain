// Turns the answer into a Markdown note, or into an honest "I could not read it".
// The model describes, the code decides: what was really opened, which links between notes exist, what text is safe to save.
const s = $('Settings').first().json;
const m = $('Read the message').first().json;
const r = $input.first().json || {};
const existing = $('Notes in the folder').all().map((i) => String(i.json.name || '')).filter((n) => /\.md$/i.test(n)).map((n) => n.replace(/\.md$/i, ''));

const html = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cut = (v, n) => { const t = String(v ?? '').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };
// Text from strangers: no HTML, no embedded images, no links between notes, no tags and no code blocks that a notes app would run.
const clean = (v) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/</g, '‹').replace(/>/g, '›').replace(/!\[/g, '[').replace(/\[\[/g, '[').replace(/\]\]/g, ']').replace(/`{3,}|~{3,}/g, "'''").replace(/(^|\s)#(?=\S)/g, '$1\\#').replace(/%%/g, '%');
const line = (v) => clean(v).replace(/\s+/g, ' ').trim();
const lines = (v) => (Array.isArray(v) ? v : []).map(line).filter(Boolean);

// ---- did it really read the thing?
const candidate = (r.candidates || [])[0] || {};
let a = null;
try { a = JSON.parse(((candidate.content || {}).parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('')); } catch (e) { a = null; }

// Gemini reports each address it tried. When the page fails it sometimes tries the home page instead, so one failure is enough to say no.
const tried = ((candidate.urlContextMetadata || {}).urlMetadata || []).map((u) => u.urlRetrievalStatus);
const opened = tried.length > 0 && tried.every((t) => t === 'URL_RETRIEVAL_STATUS_SUCCESS');
const error = r.error || {};
const status = Number(error.httpCode || (String((error.cause || {}).message || error.message || '').match(/^(\d{3})\b/) || [])[1] || 0);

let problem = '';
if (r.error) {
  problem = status === 429 ? 'Gemini says the free quota is used up for now. Try again later.'
    : m.kind === 'youtube' && status >= 400 && status < 500 ? 'Gemini cannot open that video. It has to be public, and not too long.'
      : status >= 400 && status < 500 ? 'Gemini refused the request (error ' + status + '). If it happens every time, check the key and the model name in the Settings node.'
        : 'Gemini did not answer. Try again in a few minutes.';
} else if (m.kind === 'page' && !opened) problem = 'The page did not open. It may need a login, block robots, or not exist.';
else if (candidate.finishReason === 'MAX_TOKENS') problem = 'There was too much to write down in one answer.';
else if (!a) problem = 'Gemini did not give a usable answer.';
else if (!a.readable) problem = line(a.problem) || 'There was nothing to read.';

// Your own words are never lost. A link or a video that could not be read is not saved as if it had been.
if (problem && !m.words) return [{ json: { save: false, reply: '<b>Not saved.</b> ' + html(problem) } }];
if (problem) a = {};
const partial = m.kind === 'page' && a.complete === false ? 'Only the beginning of this page was read' + (line(a.last_heading) ? ', up to "' + cut(line(a.last_heading), 80) + '".' : '.') : '';

// ---- the name of the note is also what other notes link to
const fromWords = m.words.split('\n')[0];
let title = line(a.title || cut(fromWords, 70) || 'Untitled').replace(/["\\/:*?|‹›#^[\]]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 90).trim() || 'Untitled';
const taken = new Set(existing.map((n) => n.toLowerCase()));
if (taken.has(title.toLowerCase())) { let n = 2; while (taken.has((title + ' ' + n).toLowerCase())) n++; title += ' ' + n; }

const category = s.categories.includes(a.category) ? a.category : 'other';
const tag = (t) => line(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
const tags = [...new Set([category, ...(a.tags || []).slice(0, 4)].map(tag).filter((t) => t && !/^[\d-]+$/.test(t)))];
const byName = new Map(existing.map((n) => [n.toLowerCase(), n]));
const related = [...new Set((a.related || []).map((t) => byName.get(String(t).trim().toLowerCase())).filter((n) => n && !/[[\]|#^]/.test(n)))].slice(0, 5);

const section = (name, items) => (items.length ? ['', '## ' + name, ...items.map((i) => '- ' + i)] : []);
const quote = (v) => v.split('\n').map((l) => ('> ' + l).trimEnd());
const words = m.forwarded ? clean(m.words) : m.words;
const note = [
  '---',
  'title: "' + title + '"',
  'created: ' + $now.setZone(s.timezone).toFormat('yyyy-MM-dd HH:mm'),
  'type: ' + m.kind,
  ...(m.source ? ['source: "' + m.source.replace(/"/g, '%22') + '"'] : []),
  'tags: [' + tags.join(', ') + ']',
  '---',
  '',
  ...(problem && m.kind !== 'note' ? ['Not read: ' + line(problem), ''] : []),
  ...(partial ? [partial, ''] : []),
  ...(line(a.summary) ? [line(a.summary)] : []),
  ...section('Key points', lines(a.key_points)),
  ...section('Tools and links', lines(a.tools)),
  ...section('Check before you use it', lines(a.check)),
  ...(m.words ? ['', m.kind === 'note' ? '## Text' : m.forwarded ? '## Sent with it' : '## My words', ...(m.forwarded ? quote(words) : [words])] : []),
  ...(m.kind === 'video' && clean(a.transcript).trim() ? ['', '## Transcript', ...quote(clean(a.transcript).trim())] : []),
  ...section('Related', related.map((n) => '[[' + n + ']]')),
].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';

const reply = [
  '<b>' + html(title) + '</b>',
  ...(problem ? [m.kind === 'note' ? 'Saved as you wrote it, without title and tags from the model. ' + html(problem) : 'Saved only your words. ' + html(problem)] : []),
  ...(partial ? ['<i>' + html(partial) + '</i>'] : []),
  ...(line(a.summary) ? [html(cut(line(a.summary), 900))] : []),
  tags.map((t) => '#' + html(t.replace(/-/g, '_'))).join(' '),
  ...(related.length ? ['Linked to: ' + html(related.join(', '))] : []),
  ...(lines(a.check).length ? ['To check: ' + html(cut(lines(a.check).join(' '), 400))] : []),
].join('\n\n');

return [{
  json: { save: true, fileName: title + '.md', reply, note },
  binary: { note: { data: Buffer.from(note, 'utf8').toString('base64'), mimeType: 'text/markdown', fileName: title + '.md', fileExtension: 'md' } },
}];
