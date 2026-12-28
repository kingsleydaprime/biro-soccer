// Plays against a running server: `npm run dev` first, then `npm test`.
import assert from 'node:assert/strict';
const HOST = process.env.HOST ?? 'localhost:8787', TLS = HOST.startsWith('localhost') ? '' : 's';
const code = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[Math.random() * 23 | 0]).join('');
const token = () => Array.from({ length: 32 }, () => '0123456789abcdef'[Math.random() * 16 | 0]).join('');
function player(room) {
  const ws = new WebSocket(`ws${TLS}://${HOST}/ws/${room}`), got = [], waiting = [];
  ws.onmessage = e => { const m = JSON.parse(e.data), i = waiting.findIndex(w => w.t === m.t); i < 0 ? got.push(m) : waiting.splice(i, 1)[0].ok(m); };
  const p = {
    ws, send: m => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
    get: t => { const i = got.findIndex(m => m.t === t); if (i >= 0) return Promise.resolve(got.splice(i, 1)[0]); return new Promise((ok, no) => { const w = { t, ok }; waiting.push(w); setTimeout(() => no(new Error('no ' + t)), 5000).unref(); }); },
    join: async (tk, create) => { await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); p.send({ t: 'join', token: tk, create }); return p; }
  };
  return p;
}
const tests = {
  async 'a full match, scored by the server, then a rematch'() {
    const c = code(), ta = token(), tb = token(), A = await player(c).join(ta, true); assert.equal((await A.get('state')).me, 0);
    A.send({ t: 'flick', d: 0, nx: 1, ny: 0, power: 1 }); assert.equal((await A.get('state')).started, false, 'no flick before a friend joins');
    const B = await player(c).join(tb, false); assert.equal((await B.get('state')).me, 1);
    B.send({ t: 'flick', d: 0, nx: 1, ny: 0, power: 1 }); assert.equal((await B.get('state')).turn, 0, 'cannot flick out of turn');
    for (const bad of [{ d: 'x', nx: 1, ny: 0, power: 1 }, { d: 0, nx: 0, ny: 0, power: 1 }, { d: 0, nx: 1, ny: 0, power: -5 }]) { A.send({ t: 'flick', ...bad }); assert.deepEqual((await A.get('state')).score, [0, 0]); }
    A.send('not json'); A.send('null');
    let shot; for (let i = 1; i <= 3; i++) {             // Blue throws itself off the near edge three times
      A.send({ t: 'flick', d: 0, nx: -1, ny: 0, power: 99 }); shot = await B.get('shot'); assert.deepEqual(await A.get('shot'), shot);
      assert.equal(shot.power, 1); assert.equal(shot.after[0].off, true); assert.deepEqual(shot.next.score, [0, i]);
    }
    assert.equal(shot.next.over, 1);
    A.send({ t: 'flick', d: 0, nx: 1, ny: 0, power: 1 }); assert.equal((await A.get('state')).over, 1, 'match is over');
    B.send({ t: 'rematch' }); const s = await A.get('state'); assert.deepEqual([s.score, s.turn, s.over], [[0, 0], 0, -1]);
    A.ws.close(); B.ws.close();
  },
  async 'seats: wrong code, third player, coming back'() {
    const c = code(), ta = token(), tb = token();
    assert.equal((await (await player(c).join(token(), false)).get('error')).why, 'missing');
    const A = await player(c).join(ta, true); await A.get('state'); const B = await player(c).join(tb, false); await B.get('state'); await A.get('here');
    assert.equal((await (await player(c).join(token(), false)).get('error')).why, 'full');
    assert.equal((await (await player(c).join(token(), true)).get('error')).why, 'taken');
    B.ws.close(); assert.deepEqual((await A.get('here')).here, [true, false]);
    const B2 = await player(c).join(tb, false); assert.equal((await B2.get('state')).me, 1); assert.deepEqual((await A.get('here')).here, [true, true]);
    const closed = new Promise(ok => A.ws.onclose = e => ok(e.code)); const A2 = await player(c).join(ta, false); await A2.get('state'); assert.equal(await closed, 4000);
    A2.ws.close(); B2.ws.close();
  },
  async 'other sites and odd paths are refused'() {
    const h = { Upgrade: 'websocket', Connection: 'Upgrade' };
    assert.equal((await fetch(`http${TLS}://${HOST}/ws/ABCDE`)).status, 426); assert.equal((await fetch(`http${TLS}://${HOST}/ws/abc`, {})).status, 404);
    assert.equal((await fetch(`http${TLS}://${HOST}/src/worker.js`)).status, 404); assert.equal((await fetch(`http${TLS}://${HOST}/`)).status, 200); void h;
  }
};
let bad = 0;
await Promise.all(Object.entries(tests).map(async ([n, f]) => { try { await f(); console.log('ok  ', n); } catch (e) { bad++; console.log('FAIL', n, '\n', e.message); } }));
process.exit(bad ? 1 : 0);
