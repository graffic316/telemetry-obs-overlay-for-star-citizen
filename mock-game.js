// Fake telemetry server for testing the overlay without the game running.
// Run:  npm run mock   (then in config.json set passphrase to "test")
const path = require('path');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');

const def = protoLoader.loadSync('sc/game/telemetry/v1/api.proto', {
  includeDirs: [path.join(__dirname, 'proto')], keepCase: true, enums: String,
});
const pkg = grpc.loadPackageDefinition(def).sc.game.telemetry.v1;

let seq = 0;
function frame(t) {
  const phase = Math.floor(t / 20) % 2; // switch every 20 s: flying near a planet, then quantum travel
  const speed = phase === 0 ? 180 + 40 * Math.sin(t / 3) : 0;
  return {
    header: { sequence: ++seq, game_time_unix_ms: Date.now() },
    game: { state: 'GAME_STATE_IN_GAME', menu_open: false, game_mode: 'SC_Default' },
    actor: {
      state: {
        locomotion: 'ACTOR_LOCOMOTION_STATE_SEATED',
        crime_stat: 0,
        location: {
          hierarchy: [
            { id: 'stanton', display_name: 'Stanton' },
            { id: 'hurston', display_name: 'Hurston' },
            { id: 'lorville', display_name: 'Lorville' },
          ],
          jurisdiction: { id: 'hurston_dynamics', display_name: 'Hurston Dynamics' },
          armistice_zone: false,
        },
      },
    },
    vehicle: {
      state: {
        name: 'Drake Cutlass Black', class_name: 'DRAK_Cutlass_Black', manufacturer: 'Drake Interplanetary',
        health: 0.86, shields: { level: 0.4 + 0.3 * Math.sin(t / 5) },
        flight: {
          state: { is_landed: false },
          instruments: {
            speed, hydrogen_fuel: 0.62, quantum_fuel: 0.9,
            altitude: phase === 0 ? 1200 + 300 * Math.sin(t / 7) : undefined,
            radar_altitude: 800, vertical_speed_indicator: 12, heading: (t * 6) % 360,
            atmospheric_density: 1.1,
          },
        },
        quantum_travel: phase === 1 ? {
          state: 'QUANTUM_TRAVEL_STATE_TRAVELING', spool_ratio: 1, calibration_ratio: 1,
          destination: { id: 'arccorp', display_name: 'ArcCorp' },
          eta_seconds: 20 - (t % 20), remaining_distance_m: 3.1e10 * (1 - (t % 20) / 20),
        } : { state: 'QUANTUM_TRAVEL_STATE_IDLE', spool_ratio: 0, calibration_ratio: 0 },
      },
    },
  };
}

const server = new grpc.Server();
server.addService(pkg.GameTelemetryService.service, {
  TelemetryStream(call) {
    const auth = call.metadata.get('authorization')[0];
    if (auth !== 'Bearer test') return call.destroy({ code: grpc.status.UNAUTHENTICATED, details: 'bad passphrase' });
    const t0 = Date.now();
    const iv = setInterval(() => call.write(frame((Date.now() - t0) / 1000)), 50);
    call.on('cancelled', () => clearInterval(iv));
  },
  ListTriggerableActions(call, cb) { cb(null, { actions: [] }); },
  TriggerGameAction(call, cb) { cb(null, { status: 'TRIGGER_GAME_ACTION_STATUS_FILTERED' }); },
});
server.bindAsync('127.0.0.1:2942', grpc.ServerCredentials.createInsecure(), () => {
  console.log('Mock Star Citizen telemetry on 127.0.0.1:2942 (passphrase: test)');
});
