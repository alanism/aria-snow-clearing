// Run with Node 24. Keep production-only checks isolated on a loopback port.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const WebSocket = require('ws');

test('Hosting uploads only the game build to ariasnow', () => {
  const { hosting } = JSON.parse(readFileSync('firebase.json', 'utf8'));
  assert.equal(hosting.site, 'ariasnow');
  assert.equal(hosting.public, 'dist');
  assert.equal(JSON.parse(readFileSync('.firebaserc', 'utf8')).projects.default, 'uncommoncore');
  const html = readFileSync('dist/index.html', 'utf8');
  assert.ok(html.includes('rel="icon" href="data:image/svg+xml,'), 'Self-contained tab icon missing');
  assert.match(html, /ariasnow\.web\.app/);
  assert.match(html, /wss:\/\/aria-snow-clearing-[\w.-]+\.run\.app/);
});

test('Cloud Run serves the game sockets without publishing the room directory', { timeout: 10000 }, async t => {
  const origin = 'https://ariasnow.web.app';
  const server = spawn(process.execPath, ['server.ts'], {
    env: {...process.env, NODE_ENV: 'production', K_SERVICE: 'aria-snow-clearing', APP_URL: origin,
      HOST: '127.0.0.1', PORT: '5389'},
    stdio: ['ignore', 'pipe', 'inherit']
  });
  t.after(() => server.kill());
  await once(server.stdout, 'data');
  const res = await fetch('http://127.0.0.1:5389/api/rooms');
  assert.equal(res.status, 404);
  for (const site of [origin, 'https://ariasnow.firebaseapp.com']) {
    const ws = new WebSocket('ws://127.0.0.1:5389', {origin: site});
    t.after(() => ws.terminate());
    await once(ws, 'open');
    ws.send(JSON.stringify({type: 'room:join', roomCode: 'PLAY', playerName: site === origin ? 'Pilot1' : 'Pilot2'}));
    const [message] = await once(ws, 'message');
    assert.equal(JSON.parse(message).type, 'room:init');
  }
});
