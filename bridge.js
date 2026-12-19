// SC Stream Overlay - bridge
// Unofficial. Independent project, not endorsed or supported by RSI or Cloud Imperium Games.
//
// Connects to the Star Citizen Game Telemetry service (gRPC), keeps only the
// fields the overlay shows, and serves them to an OBS browser source on this PC.
// Read-only: it never calls TriggerGameAction. Nothing is logged or saved.

const path = require('path');
const fs = require('fs');
const http = require('http');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');

const cfgPath = path.join(__dirname, 'config.json');
if (!fs.existsSync(cfgPath)) {
  fs.copyFileSync(path.join(__dirname, 'config.example.json'), cfgPath);
  console.log('Created config.json - paste your Game Telemetry Passphrase into it, then run again.');
  process.exit(0);
}
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

const def = protoLoader.loadSync('sc/game/telemetry/v1/api.proto', {
  includeDirs: [path.join(__dirname, 'proto')],
  keepCase: true,
  longs: Number,
  enums: String,
  defaults: false,
  oneofs: true,
});
const pkg = grpc.loadPackageDefinition(def).sc.game.telemetry.v1;

// ---- state shown on the overlay (only what it needs) ----
let overlay = { connected: false, status: 'Starting…' };
const clients = new Set();

function publish() {
  const msg = `data: ${JSON.stringify(overlay)}\n\n`;
  for (const res of clients) res.write(msg);
}

function pick(frame) {
  const out = { connected: true, status: 'Live' };
  const g = frame.game || {};
  out.gameState = g.state || 'GAME_STATE_UNSPECIFIED';
  out.menuOpen = !!g.menu_open;
  if (g.debug) {
    out.fps = g.debug.fps;
    if (g.debug.network) out.ping = g.debug.network.ping_ms;
  }

  const a = frame.actor && frame.actor.state;
  if (a) {
    const loc = a.location;
    out.location = loc && loc.hierarchy ? loc.hierarchy.map(l => l.display_name).filter(Boolean) : [];
    out.jurisdiction = loc && loc.jurisdiction ? loc.jurisdiction.display_name : null;
    out.armistice = !!(loc && loc.armistice_zone);
    out.locomotion = a.locomotion || null;
    out.crimeStat = a.crime_stat || 0;
  }

  const v = frame.vehicle && frame.vehicle.state;
  if (v) {
    const fi = v.flight && v.flight.instruments;
    out.ship = {
      name: v.name || v.class_name || '',
      manufacturer: v.manufacturer || '',
      health: v.health,
      shields: v.shields ? v.shields.level : undefined,
      speed: fi ? fi.speed || 0 : undefined,
      altitude: fi ? fi.altitude : undefined,
      radarAltitude: fi ? fi.radar_altitude : undefined,
      vsi: fi ? fi.vertical_speed_indicator : undefined,
      heading: fi ? fi.heading : undefined,
      fuel: fi ? fi.hydrogen_fuel : undefined,
      qfuel: fi ? fi.quantum_fuel : undefined,
      landed: !!(v.flight && v.flight.state && v.flight.state.is_landed),
    };
    const qt = v.quantum_travel;
    if (qt) {
      out.ship.quantum = {
        state: qt.state,
        destination: qt.destination ? qt.destination.display_name : null,
        eta: qt.eta_seconds,
        remaining: qt.remaining_distance_m,
      };
    }
  }
  return out;
}

// ---- telemetry connection with reconnect ----
let backoff = 1000;
function connect() {
  const client = new pkg.GameTelemetryService(`${cfg.gameHost}:${cfg.gamePort}`, grpc.credentials.createInsecure());
  const md = new grpc.Metadata();
  md.set('authorization', `Bearer ${cfg.passphrase}`);

  const stream = client.TelemetryStream({}, md);
  let lastPush = 0;

  stream.on('data', frame => {
    backoff = 1000;
    overlay = pick(frame);
    const now = Date.now();
    if (now - lastPush >= 100) { lastPush = now; publish(); } // ~10 updates/s is plenty for a stream
  });

  const retry = (why) => {
    overlay = { connected: false, status: why };
    publish();
    client.close();
    setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 15000);
  };

  stream.on('error', err => {
    const c = grpc.status;
    let why = 'Waiting for Star Citizen…';
    if (err.code === c.UNAUTHENTICATED) why = 'Wrong passphrase - check config.json';
    else if (err.code === c.UNAVAILABLE && /passphrase/i.test(err.details || '')) why = 'Game has no passphrase yet';
    else if (err.code === c.RESOURCE_EXHAUSTED) why = 'Too many bad passphrases - waiting';
    console.log(`[telemetry] ${why} (${err.code}: ${err.details})`);
    retry(why);
  });
  stream.on('end', () => retry('Stream ended - reconnecting'));
}

// ---- local web server for the OBS browser source ----
function isLocalClient(addr) {
  addr = (addr || '').replace(/^::ffff:/, '');
  return addr === '127.0.0.1' || addr === '::1' || /^10\./.test(addr) || /^192\.168\./.test(addr) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(addr);
}

const server = http.createServer((req, res) => {
  if (!isLocalClient(req.socket.remoteAddress)) { res.writeHead(403); return res.end(); }
  if (req.url === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify(overlay)}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  const route = req.url.split('?')[0];
  const file = route === '/' ? 'overlay.html' : route === '/panel' ? 'panel.html' : null;
  if (!file) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(path.join(__dirname, 'public', file)).pipe(res);
});

// "overlayHost": "127.0.0.1" = this PC only, "lan" = other PCs on your home network too
const os = require('os');
function lanIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const n of list || []) if (n.family === 'IPv4' && !n.internal) out.push(n.address);
  return out;
}
const lan = (cfg.overlayHost || '127.0.0.1').toLowerCase() === 'lan';
const bindHost = lan ? '0.0.0.0' : (cfg.overlayHost || '127.0.0.1');

server.listen(cfg.overlayPort, bindHost, () => {
  console.log(`Overlay (this PC): http://127.0.0.1:${cfg.overlayPort}/`);
  if (lan) for (const ip of lanIPs())
    console.log(`Overlay (streaming PC / OBS): http://${ip}:${cfg.overlayPort}/`);
  console.log(`Telemetry: ${cfg.gameHost}:${cfg.gamePort}`);
  connect();
});
