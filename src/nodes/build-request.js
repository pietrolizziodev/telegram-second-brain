// Builds one request for Gemini, the same for every kind of message. The model has a single tool: opening the page you sent.
const s = $('Settings').first().json;
const m = $('Read the message').first().json;
const PROMPT = __PROMPT__;

const titles = $('Notes in the folder').all().map((i) => String(i.json.name || '')).filter((n) => /\.md$/i.test(n)).map((n) => n.replace(/\.md$/i, ''));
const list = titles.slice(0, s.titlesToLink).map((t) => '- ' + t.replace(/\s+/g, ' ')).join('\n');

const parts = [];
if (m.kind === 'video') { const f = $('Send the video to Gemini').first().json; parts.push({ fileData: { fileUri: f.fileUri, mimeType: f.mimeType } }); }
if (m.kind === 'youtube') parts.push({ fileData: { fileUri: m.source } });
parts.push({ text: [
  m.kind === 'page' ? 'Open this page and file it: ' + m.source : m.kind === 'note' ? 'File this text.' : 'Watch and listen to this video and file it.',
  m.words ? (m.kind === 'note' ? 'The text:' : 'Words sent together with it:') + '\n"""\n' + m.words.slice(0, 20000) + '\n"""' : '',
  'Existing notes:\n' + (list || '(none yet)'),
  // Said again at the end: with the rule only at the top, an English page came back in English for someone who wanted Italian.
  'Write every field in ' + s.noteLanguage + ', with correct spelling and accents, also when the material is in another language. Keep only names, the titles in "related" and the transcript as they are.',
].filter(Boolean).join('\n\n') });

// Two fields exist only where they help. Long pages reach the model cut short, and it says so only when it is asked.
const EXTRA = {
  page: '- complete: false if the text you received stops before the end of the page, for example in the middle of a sentence or of a table of contents. Look at its last words before you answer.\n- last_heading: if it is not complete, the last heading you received.',
  video: '- transcript: the words spoken, in the original language. If they last more than three minutes, leave it empty.',
};
const text = { type: 'STRING' };
const texts = { type: 'ARRAY', items: text };
const properties = {
  readable: { type: 'BOOLEAN' }, problem: text,
  ...(m.kind === 'page' ? { complete: { type: 'BOOLEAN' }, last_heading: text } : {}),
  title: text, category: { type: 'STRING', enum: s.categories }, tags: texts, summary: text, key_points: texts, tools: texts, check: texts,
  ...(m.kind === 'video' ? { transcript: text } : {}),
  related: texts,
};
const rules = PROMPT.replace('{{LANGUAGE}}', s.noteLanguage).replace('{{CATEGORIES}}', s.categories.join(', ')).replace('{{EXTRA}}\n', EXTRA[m.kind] ? EXTRA[m.kind] + '\n' : '');
const body = {
  systemInstruction: { parts: [{ text: rules }] },
  contents: [{ role: 'user', parts }],
  generationConfig: {
    temperature: 0.2,
    maxOutputTokens: 8192,
    responseMimeType: 'application/json',
    responseSchema: { type: 'OBJECT', properties, required: Object.keys(properties) },
    ...(m.kind === 'youtube' ? { mediaResolution: 'MEDIA_RESOLUTION_LOW' } : {}), // long videos cost less
  },
  ...(m.kind === 'page' ? { tools: [{ urlContext: {} }] } : {}),
};
return [{ json: { model: s.model, body } }];
