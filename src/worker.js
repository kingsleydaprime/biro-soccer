import { DurableObject } from 'cloudflare:workers';
import { TAIL, CAP, NONE, startPens, flick, simulate, resolve } from '../public/game.js';

const IDLE = 24 * 60 * 60 * 1000;      // forget a match after a day without a flick
const fresh = () => ({ pens: startPens(), score: [0, 0], turn: 0, over: NONE });

export default {
  async fetch(req, env) {
    const url = new URL(req.url), code = url.pathname.match(/^\/ws\/([A-Z]{5})$/)?.[1];
    if (!code) return new Response('Not found', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const origin = req.headers.get('Origin');            // only our own page may connect from a browser
    if (origin && new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  }
};

// One match. The server runs every flick, so a player can only ask to flick, never say who fell.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => { this.room = await ctx.storage.get('room'); });
  }
  async fetch() {
    if (this.ctx.getWebSockets().length >= 8) return new Response('Busy', { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
  seat(ws) { return ws.deserializeAttachment()?.seat ?? NONE; }
  players(skip) { return this.ctx.getWebSockets().filter(ws => ws !== skip && this.seat(ws) !== NONE); }
  about(skip) {
    const seats = this.players(skip).map(ws => this.seat(ws));
    return { here: [seats.includes(0), seats.includes(1)], started: !!this.room.tokens[1] };
  }
  send(ws, m) { try { ws.send(JSON.stringify(m)); } catch {} }
  tell(m, skip) { for (const ws of this.players(skip)) this.send(ws, m); }
  async save() { await this.ctx.storage.put('room', this.room); await this.ctx.storage.setAlarm(Date.now() + IDLE); }
  state() { const { pens, score, turn, over } = this.room; return { t: 'state', pens, score, turn, over, ...this.about() }; }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 400) return ws.close(1009, 'too big');
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m?.t === 'join') return this.join(ws, m);
    const seat = this.seat(ws); if (seat === NONE || !this.room) return;
    if (m?.t === 'flick') return this.flick(ws, seat, m);
    if (m?.t === 'rematch' && this.room.over !== NONE) {
      Object.assign(this.room, fresh(), { turn: 1 - this.room.over });      // the loser flicks first
      await this.save(); this.tell(this.state());
    }
  }
  async join(ws, { token, create }) {
    const refuse = why => { this.send(ws, { t: 'error', why }); ws.close(4001, why); };
    if (typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token)) return refuse('bad');
    if (!this.room) {
      if (!create) return refuse('missing');
      this.room = { tokens: [token, null], ...fresh() };
    }
    const { tokens } = this.room; let seat = tokens.indexOf(token);
    if (seat < 0) {
      if (create) return refuse('taken');
      if (tokens[1]) return refuse('full');
      tokens[seat = 1] = token;
    }
    for (const old of this.players(ws)) if (this.seat(old) === seat) { old.serializeAttachment(null); old.close(4000, 'replaced'); }
    ws.serializeAttachment({ seat });
    await this.save();
    this.send(ws, { ...this.state(), me: seat });
    this.tell({ t: 'here', ...this.about() }, ws);
  }
  async flick(ws, seat, { d, nx, ny, power }) {
    const r = this.room, len = Math.hypot(nx, ny);
    const ok = [d, nx, ny, power].every(Number.isFinite) && len > 0.5 && len < 2 && power > 0 && seat === r.turn && r.tokens[1] && r.over === NONE;
    if (!ok) return this.send(ws, { ...this.state(), me: seat });           // put them back in step
    d = Math.max(TAIL + 3, Math.min(CAP - 3, d)); power = Math.min(1, power); nx /= len; ny /= len;
    const after = structuredClone(r.pens);
    flick(after[seat], d, nx, ny, power); simulate(after);
    const next = resolve(after, seat, r.score);
    Object.assign(r, next); await this.save();
    this.tell({ t: 'shot', by: seat, d, nx, ny, power, after, next });
  }
  async webSocketClose(ws, code) { this.gone(ws); try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch {} }
  async webSocketError(ws) { this.gone(ws); }
  gone(ws) { if (this.room && this.seat(ws) !== NONE) this.tell({ t: 'here', ...this.about(ws) }, ws); }
  async alarm() {
    for (const ws of this.ctx.getWebSockets()) ws.close(4001, 'expired');
    this.room = undefined; await this.ctx.storage.deleteAll();
  }
}
