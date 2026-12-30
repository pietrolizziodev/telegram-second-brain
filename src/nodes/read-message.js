// Decides who is writing and what arrived. Nobody outside allowedUsers gets an answer.
const s = $('Settings').first().json;
const m = $('Telegram').first().json.message;
if (!m || !m.from || !m.chat || m.chat.type !== 'private') return [];

const userId = String(m.from.id);
const base = { chatId: String(m.chat.id), messageId: m.message_id };
const answer = (reply) => [{ json: { ...base, kind: 'reply', reply } }];

const allowed = (s.allowedUsers || []).map(String);
if (allowed.includes('YOUR_TELEGRAM_USER_ID')) return answer('Almost there. Your Telegram id is <code>' + userId + '</code>. Put it in <b>allowedUsers</b>, in the Settings node, then publish the workflow again.');
if (!allowed.includes(userId)) return [];
if (!s.folderId || s.folderId === 'YOUR_GOOGLE_DRIVE_FOLDER_ID') return answer('I know who you are, but not where to write. Put the id of your Drive folder in <b>folderId</b>, in the Settings node.');

const HELP = 'Send me a video (20 MB at most), the link of a web page or of a YouTube video, or a few words. I read it, summarize it and save a note in your folder.';
const text = String(m.text || m.caption || '').trim();
const raw = String(m.text || m.caption || '');
const forwarded = Boolean(m.forward_origin || m.forward_from || m.forward_date);

// ---- the first link in the message
function firstLink() {
  for (const e of m.entities || m.caption_entities || []) {
    if (e.type === 'text_link') return { shown: '', address: e.url };
    if (e.type === 'url') { const shown = raw.slice(e.offset, e.offset + e.length); return { shown, address: /^[a-z][a-z0-9+.-]*:\/\//i.test(shown) ? shown : 'https://' + shown }; }
  }
  const found = (text.match(/https?:\/\/[^\s<>"]+/i) || [''])[0].replace(/[.,;:!?'"\]]+$/, '');
  return found ? { shown: found, address: found } : null;
}

// Only public web addresses. Gemini opens the page, not this server, but an address that points inside a network is refused anyway.
// Written by hand because the URL class does not exist inside an n8n Code node.
function check(address) {
  const refused = { refused: 'I only open public web addresses, and that is not one.' };
  const [, authority, path, query] = String(address).match(/^https?:\/\/([^/?#\s\\]+)([^?#\s\\]*)(\?[^#\s\\]*)?(?:#[^\s\\]*)?$/i) || [];
  if (!authority) return refused;
  const host = authority.normalize('NFKC').toLowerCase().replace(/\.$/, ''); // no user names and no ports: @ and : are not in the list below
  if (!/^[\p{L}\p{M}\p{N}_-]+(\.[\p{L}\p{M}\p{N}_-]+)+$/u.test(host)) return refused;
  if (/(^|\.)(\d+|0x[0-9a-f]*)$/.test(host)) return refused; // every way to write an IP address
  if (/\.(localhost|local|internal|intranet|lan|home|corp|private|test|invalid|onion|home\.arpa)$/.test(host)) return refused;
  const id = /(^|\.)youtube\.com$/.test(host) ? (path === '/watch' ? (query || '').match(/[?&]v=([\w-]{11})(?=&|$)/) : path.match(/^\/(?:shorts|live|embed)\/([\w-]{11})\/?$/))
    : host === 'youtu.be' ? path.match(/^\/([\w-]{11})\/?$/) : null;
  if (id) return { kind: 'youtube', url: 'https://www.youtube.com/watch?v=' + id[1] };
  return { kind: 'page', url: address.match(/^https?/i)[0].toLowerCase() + '://' + host + (path || '/') + (query || '') };
}

const link = firstLink();
const checked = link ? check(link.address) : null;
const common = { ...base, forwarded, source: checked && checked.url ? checked.url : '' };

const file = m.video || m.video_note || (m.document && String(m.document.mime_type || '').startsWith('video/') ? m.document : null);
if (file) {
  if (Number(file.file_size || 0) > 20 * 1024 * 1024) return answer('That video is over 20 MB, and Telegram does not let bots download more. Send a shorter one, or a link.');
  return [{ json: { ...common, kind: 'video', fileId: file.file_id, words: text } }];
}
if (!text) return answer('I cannot read this kind of message. ' + HELP);
if (text.startsWith('/')) return answer(HELP);

if (link) {
  const words = (link.shown ? text.replace(link.shown, ' ') : text).replace(/[ \t]+/g, ' ').trim();
  // A long text with a link in it is a note about something, not a page to read.
  if (words.length <= 300) return checked.refused ? answer(checked.refused) : [{ json: { ...common, kind: checked.kind, words } }];
}
return [{ json: { ...common, kind: 'note', words: text } }];
