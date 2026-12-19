# Telemetry OBS Overlay for Star Citizen

Unofficial. This is an independent project. RSI and Cloud Imperium Games don't endorse or support it.

It shows a live info panel in OBS with your location, jurisdiction, ship, speed, altitude, heading, hull, shields, fuel and quantum travel ETA. It uses the official Star Citizen Game Telemetry service that arrived in 5.0. It only reads data. It never sends game actions, and nothing is logged or saved.

## Setup (game on one PC, OBS on the streaming PC)

The bridge runs on your **gaming PC** next to Star Citizen. OBS on the streaming PC picks the banner up over your home network.

**On the gaming PC:**

1. Install **Node.js LTS** from nodejs.org.
2. In Star Citizen, go to **Options > Comms, FOIP, VR & Head Tracking** and scroll to the bottom:
   - Set **Game Telemetry** to **Yes**.
   - Set **Game Telemetry Debug Info** to **Yes**. This is optional and adds FPS and ping.
   - Leave **Game Telemetry Actions** on **No**, and **Local Services Access** on **Local Only**.
   - Click **Game Telemetry Passphrase** to copy it, and paste it into `config.json` as `passphrase`. `start.bat` creates `config.json` from `config.example.json` the first time it runs. `config.json` is git-ignored, so your passphrase never ends up on GitHub.
3. Double-click `start.bat`. The first time, it installs what it needs. It then prints a line like:
   `Overlay (streaming PC / OBS): http://192.168.1.50:8642/`
4. If Windows Firewall asks about Node.js, tick **Private networks** only and allow it.

**On the streaming PC, in OBS:** add a **Browser Source** with:
- URL: the `http://192.168.x.x:8642/` address that `start.bat` printed
- Width 1080, height 50

It's a black banner. When you're not in the game or the menu is open, it stays as a plain black bar. During quantum travel, the destination and ETA replace altitude and heading. To see connection status while you set it up, add `?debug` to the end of the URL. The older panel is at `/panel` (size 1920 × 1080).

**Tip:** in your router, give the gaming PC a fixed (reserved) IP address so the OBS URL doesn't change.

### Settings in config.json

- `overlayHost`: use `"lan"` to share the banner with other PCs on your home network (only private addresses such as 192.168.x.x can connect), or `"127.0.0.1"` for this PC only.
- `overlayPort`: `8642` by default.
- `gameHost` / `gamePort`: where Star Citizen's telemetry is. Leave this as `127.0.0.1` when the bridge runs on the gaming PC.

## Testing without the game

1. Set `passphrase` to `test` in `config.json`.
2. Run `npm run mock` in one window and `start.bat` in another.
3. You'll see fake data: a Cutlass near Lorville, then a quantum jump to ArcCorp every 20 seconds.

## Files

- `bridge.js` connects to the game and serves the overlay to OBS on this PC only.
- `public/overlay.html` is the banner, and `public/panel.html` is the older panel. Edit the colours at the top to match your stream branding.
- `proto/` holds CIG's telemetry schemas, copied unchanged from the Star Citizen SDK. See `NOTICE.md`. They can change in any game patch.
- `LICENSE-StarCitizen-Developer-Terms.txt` is CIG's licence for the schemas. It must stay with copies.

## Licence

The `.proto` files under `proto/` are RSI materials under the Star Citizen Developer Terms (`LICENSE-StarCitizen-Developer-Terms.txt`). The rest of the code belongs to this project's author.
