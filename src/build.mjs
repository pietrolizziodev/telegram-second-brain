// Builds the importable workflow from the files in this folder.
//   node src/build.mjs           writes workflows/telegram-second-brain.json
//   node src/build.mjs --check   fails if that file is not what the sources produce
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(path, import.meta.url);
const prompt = readFileSync(at('prompt.md'), 'utf8').trimEnd();
const code = (name) => readFileSync(at(`nodes/${name}.js`), 'utf8').trimEnd().replace('__PROMPT__', () => JSON.stringify(prompt));

// Stable ids: the same name always gives the same id, so diffs stay readable.
const NAME = 'Telegram second brain';
const uuid = (text) => createHash('sha256').update(NAME + '/' + text).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-4$3-a$4-$5');

export function main() {
  const nodes = [];
  const connections = {};
  const node = (name, type, typeVersion, position, parameters, extra = {}) => nodes.push({ parameters, id: uuid(name), name, type: type.includes('.') ? type : 'n8n-nodes-base.' + type, typeVersion, position, ...extra });
  const js = (name, file, position, extra) => node(name, 'code', 2, position, { jsCode: code(file) }, extra);
  const note = (name, position, width, height, color, content) => node(name, 'stickyNote', 1, position, { content, height, width, color });
  const link = (from, to, output = 0) => {
    const outputs = ((connections[from] ??= {}).main ??= []);
    while (outputs.length <= output) outputs.push([]);
    outputs[output].push({ node: to, type: 'main', index: 0 });
  };
  const RETRY = { retryOnFail: true, maxTries: 3, waitBetweenTries: 3000 };
  const TELL = { onError: 'continueErrorOutput' }; // the second output goes to "Tell me it failed"
  const chat = "={{ $('Read the message').first().json.chatId }}";
  const telegram = (text) => ({ chatId: chat, text, additionalFields: { appendAttribution: false, disable_web_page_preview: true, parse_mode: 'HTML' } });
  const folder = { __rl: true, mode: 'id', value: "={{ $('Settings').first().json.folderId }}" };
  const kindIs = (...kinds) => ({
    outputKey: kinds[0], renameOutput: true,
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'or',
      conditions: kinds.map((k) => ({ id: uuid('kind ' + k), leftValue: '={{ $json.kind }}', rightValue: k, operator: { type: 'string', operation: 'equals' } })),
    },
  });

  note('Note: start', [-60, 0], 640, 230, 5, `## Start here
1. Pick your credentials: Telegram, Google Gemini, Google Drive.
2. Publish the workflow and send **/start** to your bot. It answers with your Telegram id.
3. Open **Settings**: put in that id and the id of your Drive folder.
4. Publish again. Send a link.

Only the people in **allowedUsers** get an answer.`);
  note('Note: read', [620, -200], 880, 760, 7, `## Get the thing
Videos are downloaded from Telegram and handed to Gemini. Web pages and YouTube videos are opened by Gemini itself, so this server never visits an address somebody sent.`);
  note('Note: write', [1540, 40], 660, 400, 4, `## Read it, then check
The model describes. The code in **Write the note** decides if the page was really opened, which links between notes exist, and what text is safe to save.`);
  note('Note: save', [2240, -60], 660, 720, 6, `## Save it
One Markdown file per message, in one Drive folder.`);

  // One word on purpose: without a webhook id n8n builds the address from this name, and a space in it gives 404.
  node('Telegram', 'telegramTrigger', 1.2, [0, 300], { updates: ['message'], additionalFields: {} });
  js('Settings', 'settings', [220, 300]);
  js('Read the message', 'read-message', [440, 300]);
  node('What is it?', 'switch', 3.2, [680, 280], { rules: { values: [kindIs('video'), kindIs('page', 'youtube'), kindIs('note'), kindIs('reply')] }, options: {} });

  node('Say I am on it', 'telegram', 1.2, [920, -60], telegram('Reading it. It can take a minute.'), { onError: 'continueRegularOutput' });
  node('Download the video', 'telegram', 1.2, [920, 110], { resource: 'file', operation: 'get', fileId: '={{ $json.fileId }}', download: true }, { ...RETRY, ...TELL });
  node('Send the video to Gemini', '@n8n/n8n-nodes-langchain.googleGemini', 1, [1140, 110], { resource: 'file', operation: 'upload', inputType: 'binary', binaryPropertyName: 'data' }, { ...RETRY, ...TELL });
  node('Notes in the folder', 'googleDrive', 3, [1340, 300], {
    resource: 'fileFolder', operation: 'search', searchMethod: 'query', queryString: '', returnAll: true,
    filter: { folderId: folder, whatToSearch: 'files' }, options: { fields: ['id', 'name'] },
  }, { ...RETRY, ...TELL, executeOnce: true, alwaysOutputData: true });

  js('Build the request', 'build-request', [1600, 300]);
  node('Ask Gemini', 'httpRequest', 4.2, [1800, 300], {
    method: 'POST', url: "={{ 'https://generativelanguage.googleapis.com/v1beta/models/' + $json.model + ':generateContent' }}",
    authentication: 'predefinedCredentialType', nodeCredentialType: 'googlePalmApi',
    sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.body) }}', options: { timeout: 300000 },
  }, { retryOnFail: true, maxTries: 5, waitBetweenTries: 5000, onError: 'continueRegularOutput' });
  js('Write the note', 'write-note', [2000, 300], TELL);

  node('Worth saving?', 'if', 2.2, [2280, 300], {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and',
      conditions: [{ id: uuid('save'), leftValue: '={{ $json.save }}', rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
    },
    options: {},
  });
  node('Save in Drive', 'googleDrive', 3, [2500, 120], {
    resource: 'file', operation: 'upload', inputDataFieldName: 'note', name: '={{ $json.fileName }}',
    driveId: { __rl: true, mode: 'list', value: 'My Drive' }, folderId: folder, options: {},
  }, { ...TELL }); // no retry: if only the answer got lost, a second try would save the note twice
  node('Tell me it is saved', 'telegram', 1.2, [2720, 120], telegram("={{ $('Write the note').first().json.reply + '\\n\\n<a href=\"https://drive.google.com/file/d/' + $json.id + '/view\">Open the note</a>' }}"), RETRY);
  node('Answer', 'telegram', 1.2, [2500, 320], telegram('={{ $json.reply }}'), RETRY);
  node('Tell me it failed', 'telegram', 1.2, [2500, 500], telegram("={{ '<b>Not saved.</b> A step of the workflow failed: ' + String($json.error?.message || $json.error || 'unknown error').slice(0, 300).replace(/&/g, '&amp;').replace(/</g, '&lt;') }}"), RETRY);

  const chain = (...names) => names.slice(1).forEach((to, i) => link(names[i], to));
  chain('Telegram', 'Settings', 'Read the message', 'What is it?');
  link('What is it?', 'Say I am on it', 0);
  link('What is it?', 'Download the video', 0);
  link('What is it?', 'Say I am on it', 1);
  link('What is it?', 'Notes in the folder', 1);
  link('What is it?', 'Notes in the folder', 2);
  link('What is it?', 'Answer', 3);
  chain('Download the video', 'Send the video to Gemini', 'Notes in the folder', 'Build the request', 'Ask Gemini', 'Write the note', 'Worth saving?', 'Save in Drive', 'Tell me it is saved');
  link('Worth saving?', 'Answer', 1);
  for (const n of nodes) if (n.onError === 'continueErrorOutput') link(n.name, 'Tell me it failed', 1);

  return { name: NAME, nodes, connections, settings: { executionOrder: 'v1', executionTimeout: 900 }, pinData: {}, meta: { templateCredsSetupCompleted: false } };
}

export const files = { '../workflows/telegram-second-brain.json': main };
export const render = (build) => JSON.stringify(build(), null, 2) + '\n';

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const check = process.argv.includes('--check');
  for (const [path, build] of Object.entries(files)) {
    if (!check) writeFileSync(at(path), render(build));
    else if (readFileSync(at(path), 'utf8') !== render(build)) { console.error(`${path} is out of date: run "npm run build"`); process.exitCode = 1; }
  }
  if (!process.exitCode) console.log(check ? 'workflows/ matches the sources' : 'workflows/ written');
}
