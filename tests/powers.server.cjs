const {test} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {spawn} = require('node:child_process');
const WebSocket = require('ws');

test('only the host sets the diameter and only the correct pilot can use a rival power', {timeout:10000}, async t => {
  const server = spawn(process.execPath, ['server.ts'], {
    env: {...process.env, NODE_ENV:'production', HOST:'127.0.0.1', PORT:'5391'}, stdio:['ignore','pipe','inherit']
  });
  t.after(() => server.kill());
  await once(server.stdout, 'data');
  const send = (ws, data) => ws.send(JSON.stringify(data));
  async function join(pilot) {
    const ws = new WebSocket('ws://127.0.0.1:5391', {origin:'http://127.0.0.1:5391'});
    t.after(() => ws.terminate());
    await once(ws, 'open');
    send(ws, {type:'room:join', roomCode:'POWER', playerName:'Test'+pilot, preferredPilotIdx:pilot});
    const [data] = await once(ws, 'message');
    return {ws, state:JSON.parse(data)};
  }
  const host = await join(1);
  assert.equal(host.state.worldSize, 1);
  const changeSize = (client, worldSize) => send(client.ws, {type:'stage:change',worldSize,fullRestart:true,resetSnow:true});
  changeSize(host,5);
  const guest = await join(3);
  assert.equal(guest.state.worldSize, 5);
  changeSize(guest,2);
  // The larger maps need enough history to restore trails for late arrivals.
  const spots = Array.from({length: 1810}, (_, i) => ({
    x: i % 50, y: Math.floor(i / 50), z: 75, r: 1.2
  }));
  for (let i = 0; i < spots.length; i += 10) {
    send(host.ws, {type:'snow:carve', spots:spots.slice(i, i + 10)});
  }
  const actions = [];
  guest.ws.on('message', raw => {
    const data = JSON.parse(raw);
    if (data.type === 'player:action') actions.push(data.action);
  });
  const fire = action => send(host.ws,{type:'player:action',action,target:3});
  fire('THROW');
  fire('THROW');
  const alan = await join(0);
  assert.equal(alan.state.worldSize, 5);
  assert.equal(alan.state.carvedSpots.length, spots.length);
  fire('MELT');
  send(host.ws,{type:'player:action', action:'SMASH'});
  while (!actions.includes('SMASH')) await once(guest.ws, 'message');
  assert.deepEqual(actions,['THROW','SMASH']);
  const confirmed = new Promise(resolve => alan.ws.on('message', raw => {
    const msg = JSON.parse(raw);
    if (msg.type === 'player:pilot_confirmed') resolve(msg.pilotIdx);
  }));
  send(alan.ws, {type:'player:select_pilot', pilotIdx:4});
  assert.equal(await confirmed, 4);
  fire('MELT');
  fire('MELT');
  const received = [];
  host.ws.on('message', raw => {
    const data = JSON.parse(raw);
    if (data.type === 'player:action') received.push(data.action);
  });
  send(guest.ws,{type:'player:action', action:'THROW', target:1});
  send(guest.ws,{type:'player:action', action:'MELT', target:1});
  send(guest.ws,{type:'player:action', action:'SMASH'});
  while (!received.includes('SMASH')) await once(host.ws, 'message');
  send(host.ws,{type:'player:action', action:'SPECIAL'});
  while (!actions.includes('SPECIAL')) await once(guest.ws, 'message');
  assert.deepEqual(received,['SMASH']);
  assert.deepEqual(actions,['THROW','SMASH','MELT','SPECIAL']);
});
