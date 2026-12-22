const fs = require('node:fs');
const { mock } = require('node:test');
const { GameState } = require('../logic.js');
const { buildCtx, cardData } = require('./_botHarness.js');
const { pendingActor } = require('../core/pending.js');
const rd = (f) => JSON.parse(fs.readFileSync(__dirname + '/../' + f, 'utf8'));
const D = { dodgeCityCardData: rd('cards.dodge_city.json'), highNoonCardData: rd('cards.high_noon.json'),
  fistfulCardData: rd('cards.fistful.json'), wwsCardData: rd('cards.divoky_zapad.json'),
  gearCardData: rd('cards.zlata_horecka.json'), vosCardData: rd('cards.udoli_stinu.json'),
  adCardData: rd('cards.ozbrojeni.json'), gtrData: (() => { const d = rd('cards.vlakova_loupez.json'); return { ...d, railcars: d.railcars.filter(c => c.props.use !== 'permanent') }; })() };
const log0 = console.log; const err0 = console.error; console.log = () => {}; console.warn = () => {};
let clashMsg = null;
console.error = (...a) => { if (String(a[0]).includes('srážka')) clashMsg = a.join(' '); };
const ctx = buildCtx(); ctx.glog.system = () => {};
for (let run = 0; run < 600; run++) {
  for (const [n, all] of [[3,false],[4,false],[5,false],[6,false],[7,false],[8,false],[4,true],[6,true],[8,true]]) {
    const gs = new GameState(); gs.cardData = cardData; Object.assign(gs, D);
    const opts = { expansions: { dodge_city: all, high_noon: all, fistful: all, divoky_zapad: all,
      zlata_horecka: all, udoli_stinu: all, ozbrojeni: all, vlakova_loupez: true } };
    const room = { id: 'x' + run + n, players: [], gameState: gs, maxPlayers: n, options: opts };
    ctx.rooms.set(room.id, room);
    const ev = []; gs._onEvent = (e) => { ev.push(e); if (ev.length > 40) ev.shift(); };
    gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
    gs.players.forEach(p => ctx.createBot(room, p.name));
    let guard = 0;
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      while (!gs.winner && guard++ < 8000) {
        const pa = pendingActor(gs); if (!pa || !room.players[pa.idx]?.isBot) break;
        ctx.runBotTickOnce(room); mock.timers.runAll();
        if (gs._afterQueueClash) break;
      }
    } finally { mock.timers.reset(); }
    ctx.rooms.delete(room.id);
    if (gs._afterQueueClash) {
      log0(clashMsg, { run, n, all, phase: gs.phase, eotl: gs.pendingGtrEotl, aq: gs._afterQueue });
      log0(JSON.stringify(ev.slice(-25)).slice(0, 5000));
      process.exit(0);
    }
  }
}
log0('no clash');
