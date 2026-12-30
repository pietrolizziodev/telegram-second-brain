// Runs the JavaScript of an n8n Code node exactly as it is written in the workflow JSON, with invented input.
import { readFileSync } from 'node:fs';

export const main = JSON.parse(readFileSync(new URL('../../workflows/telegram-second-brain.json', import.meta.url), 'utf8'));
const items = (list) => list.map((json) => ({ json }));
const now = { setZone: () => ({ toFormat: () => '2026-12-30 10:00' }) }; // stands in for Luxon

export function run(name, nodes, input = []) {
  const node = main.nodes.find((n) => n.name === name);
  if (!node) throw new Error('No node named ' + name);
  const $ = (other) => {
    if (!(other in nodes)) throw new Error(`"${name}" reads "${other}", which the test did not provide`);
    const list = items(nodes[other]);
    return { all: () => list, first: () => list[0] };
  };
  const result = new Function('$', '$input', '$now', node.parameters.jsCode)($, { all: () => items(input), first: () => items(input)[0] }, now);
  return result.map((i) => i.json);
}

export const ME = 111;
export const settings = (over = {}) => ({ ...run('Settings', {})[0], allowedUsers: [String(ME)], folderId: 'folder', ...over });
export const message = (over = {}) => ({ message: { message_id: 1, from: { id: ME }, chat: { id: ME, type: 'private' }, ...over } });
export const read = (over, s = settings()) => run('Read the message', { Settings: [s], 'Telegram': [message(over)] })[0];
export const files = (...titles) => (titles.length ? titles.map((t) => ({ name: t + '.md' })) : [{}]);

// From a message and an answer of the model to the note and the reply.
export function write(over, answer, titles = [], s = settings()) {
  const m = typeof over === 'string' ? read({ text: over }, s) : read(over, s);
  return run('Write the note', { Settings: [s], 'Read the message': [m], 'Notes in the folder': files(...titles) }, [answer])[0];
}
export const gemini = (fields, { opened = ['SUCCESS'], finishReason = 'STOP' } = {}) => ({
  candidates: [{
    content: { parts: [{ text: JSON.stringify({ readable: true, problem: '', title: 'A title', category: 'code', tags: ['one tag'], summary: 'A summary.', key_points: ['A point'], tools: [], check: [], related: [], complete: true, last_heading: '', ...fields }) }] },
    finishReason,
    urlContextMetadata: { urlMetadata: opened.map((o) => ({ retrievedUrl: 'https://example.com/', urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_' + o })) },
  }],
});
