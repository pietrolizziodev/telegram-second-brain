// Telegram, Gemini and Google Drive, faked on one local HTTPS port. The host header tells which one is meant.
import { createServer } from 'node:https';

const VIDEO = Buffer.from('not really a video');

export function startFakeApis({ key, cert, token }) {
  const calls = [];
  const drive = []; // { id, name, mimeType, parents, text }
  const state = { webhook: null, answer: null, driveDown: false, uploads: 0 };
  const server = createServer({ key, cert }, (req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const host = String(req.headers.host).split(':')[0];
      const url = new URL(req.url, 'https://' + host);
      const raw = Buffer.concat(chunks);
      const isJson = /json/.test(req.headers['content-type'] || '') && !/multipart/.test(req.headers['content-type'] || '');
      const body = isJson && raw.length ? JSON.parse(raw.toString('utf8')) : raw.toString('utf8');
      calls.push({ host, method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body });
      const send = (value, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(value)); };

      if (host === 'api.telegram.org') {
        if (url.pathname.startsWith('/file/')) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(VIDEO); }
        const method = url.pathname.replace(`/bot${token}/`, '');
        if (method === 'setWebhook') { state.webhook = { url: body.url, secret: body.secret_token }; return send({ ok: true, result: true }); }
        if (method === 'deleteWebhook') return send({ ok: true, result: true });
        if (method === 'getWebhookInfo') return send({ ok: true, result: { url: state.webhook?.url || '' } });
        if (method === 'getFile') return send({ ok: true, result: { file_id: 'v', file_unique_id: 'v', file_size: VIDEO.length, file_path: 'videos/file_1.mp4' } });
        return send({ ok: true, result: { message_id: 2, chat: { id: 1 }, text: body.text } });
      }
      if (host === 'generativelanguage.googleapis.com') {
        if (url.pathname === '/upload/v1beta/files') return send({}, 200, { 'x-goog-upload-url': 'https://generativelanguage.googleapis.com/upload-here' });
        if (url.pathname === '/upload-here') { state.uploads++; return send({ file: { name: 'files/abc', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc', mimeType: 'video/mp4', state: 'ACTIVE' } }); }
        const { status = 200, value } = state.answer(body);
        return send(value, status);
      }
      if (host === 'www.googleapis.com' || host === 'oauth2.googleapis.com') {
        if (state.driveDown) return send({ error: { code: 403, message: 'The folder is not there' } }, 403);
        if (req.method === 'GET' && url.pathname === '/drive/v3/files') return send({ files: drive.map(({ id, name }) => ({ id, name })) });
        if (req.method === 'POST' && url.pathname === '/upload/drive/v3/files') {
          const [, meta, file] = raw.toString('utf8').split(/--[-\w]+(?:\r\n|--)/);
          const part = (p) => { const at = p.indexOf('\r\n\r\n'); return [p.slice(0, at), p.slice(at + 4).replace(/\r\n$/, '')]; };
          const { name, parents } = JSON.parse(part(meta)[1]);
          const [head, text] = part(file);
          drive.push({ id: 'file' + (drive.length + 1), name, parents, mimeType: head.match(/content-type: (.+)/i)[1].trim(), text });
          return send({ id: 'file' + drive.length });
        }
        if (req.method === 'PATCH') return send({ id: url.pathname.split('/').pop() });
      }
      return send({ error: 'unexpected call ' + req.method + ' ' + host + url.pathname }, 404);
    });
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ port: server.address().port, calls, drive, state, close: () => server.close() })));
}
