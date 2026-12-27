// The slow part of a slow network, for the app proofs. It stands on port 3000, where the phone asks, and passes
// everything on to the website on port 3001. A proof may tell it to keep one kind of call: the call is held until
// the proof lets it go, so the screen can be read while the app waits. Only this machine can tell it to.
//
//   POST /hold     { method, path, side }   side `before`: the website has not seen the call. `after`: only the answer waits
//   GET  /holds    how many calls each hold has caught
//   POST /release  { id }                   lets go of what it holds, and of all that comes later
import http from 'node:http';

const holds = [];
const catches = async (side, req) => {
  const path = req.url.split('?')[0];
  for (const hold of holds) {
    if (hold.open || hold.side !== side || hold.method !== req.method || hold.path !== path) continue;
    hold.caught += 1;
    await hold.gate;
  }
};
const read = async (stream) => { const parts = []; for await (const part of stream) parts.push(part); return Buffer.concat(parts); };

http.createServer(async (req, res) => {
  try {
    const body = await read(req);
    await catches('before', req);
    const up = http.request({ host: '127.0.0.1', port: 3001, method: req.method, path: req.url, headers: req.headers }, async (answer) => {
      await catches('after', req);
      res.writeHead(answer.statusCode, answer.rawHeaders);
      answer.pipe(res);
    });
    up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    up.end(body);
  } catch { res.destroy(); }
}).listen(3000);

http.createServer(async (req, res) => {
  const said = JSON.parse((await read(req)).toString() || '{}');
  let answer = {};
  if (req.url === '/hold') {
    const hold = { ...said, caught: 0, open: false };
    hold.gate = new Promise((go) => { hold.go = go; });
    answer = { id: holds.push(hold) - 1 };
  } else if (req.url === '/release') {
    holds[said.id].open = true; holds[said.id].go();
  } else answer = holds.map(({ caught, open }) => ({ caught, open }));
  res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(answer));
}).listen(3002, '127.0.0.1');
