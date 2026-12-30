// Loaded into n8n with NODE_OPTIONS=--require. Sends every HTTPS call to the fake APIs, so nothing leaves this computer.
const tls = require('node:tls');
const real = tls.connect;
const port = Number(process.env.FAKE_API_PORT);
tls.connect = function connect(...args) {
  const o = args[0];
  if (port && o && typeof o === 'object' && Number(o.port || 443) === 443 && !o.socket) {
    const name = o.servername || o.host || o.hostname;
    args[0] = { ...o, host: '127.0.0.1', hostname: '127.0.0.1', port, servername: name, lookup: undefined };
  }
  return real.apply(this, args);
};
