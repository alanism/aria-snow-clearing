# Aria Snow Clearing

[Play Cozy Plow](https://ariasnow.web.app/) in a desktop or tablet browser. Choose Alan, Aria, Charlotte, Olivia, Binh or Julianne. Drive through the snow to grow your snowball. Clear 90% of the snow and beat every boss to unlock the next stage.

| Action | Desktop | Touch |
| --- | --- | --- |
| Select a pilot | Arrow keys, F1–F6 or click | Tap a portrait |
| Drive | WASD or arrow keys | Left stick |
| Smash | Space or left click | Smash |
| Pilot ability | E | Rightmost action |
| Invite friends | Room or P | Room |

Share an invite link from the room panel to play together. Room state lasts only while the multiplayer process and session remain active.

## Run locally

Use Node.js 24. The server runs the client and multiplayer together. Three.js loads from cdnjs, so the browser needs internet access.

```sh
npm ci --legacy-peer-deps
npm run dev
```

Open [localhost on port 3000](http://localhost:3000/). The server also accepts `HOST` and `PORT`. No API key is needed.

## Verify

```sh
npm run lint
npm run build
node --test tests/hosting.cjs
```

The optional browser checks in `tests/game.browser.cjs` use Playwright with Chromium or WebKit installed separately. Set `PLOW_URL` to your local server URL and run the script with no arguments for desktop, `--touch` for tablet simulation or `--webkit` for WebKit.

## Deployment layout

Firebase Hosting serves `dist/` at `ariasnow.web.app`. The game connects to the Node WebSocket server on Cloud Run in Singapore. Keep the service at a single instance because rooms live in memory. A service restart can reset a room.

For a separate deployment, replace the project and site in `.firebaserc` and `firebase.json`, the two hosted origins in `server.ts`, and the hosted WebSocket URL and hostnames in `index.html`. Update the matching deployment checks in `tests/hosting.cjs`. Cloud Run builds the server from the Dockerfile. Build the frontend before deploying Hosting.
