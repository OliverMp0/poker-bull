# poker-bull

## Online play across networks

Online mode is peer-to-peer (PeerJS/WebRTC). Players on different networks usually need a
TURN relay. PeerJS's old built-in relay is gone, so configure one at build time:

1. Create a free TURN account, e.g. [Metered](https://www.metered.ca/stun-turn) (free tier)
   and copy its credentials API URL:
   `https://<app>.metered.live/api/v1/turn/credentials?apiKey=<key>`
2. In GitHub: **Settings -> Secrets and variables -> Actions -> New repository secret**
   - `VITE_ICE_SERVERS_URL` = that URL, **or**
   - `VITE_ICE_SERVERS` = a JSON array, e.g.
     `[{"urls":"turn:host:443?transport=tcp","username":"u","credential":"p"}]`
3. Push to `main` (or re-run the workflow) to redeploy.

Locally, put the same variables in `.env.local` and run `npm run dev`.