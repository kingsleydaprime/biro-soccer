# Biro soccer

The pen-flicking game we played on school desks, now in the browser. Two biros, one desk: knock the other one off.

**Play it:** https://biro-soccer.kingsleydaprime.workers.dev

![A blue biro being aimed at a red biro on a wooden school desk](docs/screenshot.png)

## How to play

Touch your biro where you want to hit it, pull back, and let go. Pull further to hit harder.

| Where you hit | What happens |
|---|---|
| **Bottom** | Spins round and sweeps the other biro. The safest hit up close. |
| **Middle** | Shoots straight and hits hard, but you may go off too. |
| **Cover** | Barely moves. |

- Knock the other biro off for a point. If only yours falls, they get the point.
- If both fall, nobody scores.
- The loser of each point flicks first in the next one. First to 3 wins.

Play with two people on one screen, or choose **Play online** and send a friend the link.

## How it works

**The physics is written from scratch**, with no game engine. Each biro is a rigid body whose balance point sits towards the cover. A flick far from that point turns into spin, and a flick near it turns into forward movement. The bottom gets a little extra snap and the cover is damped, to match how the real game feels. A biro falls when its balance point passes the edge, so it can hang half off the desk and survive.

**The server decides every online result.** A player sends only where they hit, the direction and the power. The server checks that it is their turn, runs the same physics code, and sends the outcome to both players. Your own flick is animated straight away while the server confirms it, so the game feels instant on a slow connection.

**Each online match is one Cloudflare Durable Object**, connected to both players by WebSocket. It saves the match after every flick, so a player who refreshes or drops out gets their biro back. Matches are deleted after a day without activity.

| File | What it does |
|---|---|
| `public/game.js` | Physics and rules, shared by the page and the server |
| `public/index.html` | Drawing, controls, sound and the online screens |
| `src/worker.js` | The match server |
| `test/online.mjs` | Tests that play against a running server |

To change how the game feels, edit the numbers in `T` at the top of `public/game.js`.

## Run it yourself

You need Node.js 22.19 or newer.

```bash
npm install
npm run dev      # http://localhost:8787
npm test         # in a second terminal, while dev is running
```

To put it on your own Cloudflare account:

```bash
npx wrangler login
npm run deploy
```
