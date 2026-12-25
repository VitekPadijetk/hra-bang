// Zátěž k auditu pravidel: hry jen botů s jedním společným balíčkem událostí High Noonu
// a Fistfulu (volba „Události ve dvou balíčcích" vypnutá). Vlastní soubor = běží souběžně.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { GameState } = require('../logic.js');
const { buildCtx, pumpToWinner, cardData } = require('./_botHarness.js');

before(() => { console.log = () => {}; });
const rd = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));

test('jeden balíček událostí: hry jen botů doběhnou pro 3–8 hráčů', () => {
    const ctx = buildCtx();
    let stalls = 0, ffPlayed = 0, hnPlayed = 0;
    const orig = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    try {
        for (let k = 0; k < 18; k++) {
            const n = 3 + (k % 6);
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = rd('cards.dodge_city.json');
            gs.highNoonCardData = rd('cards.high_noon.json');
            gs.fistfulCardData = rd('cards.fistful.json');
            const opts = { expansions: { dodge_city: k % 2 === 0, high_noon: true, fistful: true }, twoEventDecks: false };
            const room = { id: 'one' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            assert.equal(gs.eventDeck.length, 13);
            assert.equal(gs.ffDeck.length, 0);
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `hra ${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase}, událost=${gs.activeEvent?.key})`);
            gs.eventPile.forEach(c => { if (c.ff) ffPlayed++; else hnPlayed++; });
        }
    } finally { ctx.glog.system = orig; }
    assert.equal(stalls, 0);
    assert.ok(ffPlayed > 0 && hnPlayed > 0, 'odkrývaly se karty obou rozšíření');
});
