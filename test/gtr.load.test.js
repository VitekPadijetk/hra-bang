// Zátěž rozšíření Velká vlaková loupež: hry jen botů 3–8 hráčů, samo i se vším. Ve vlastním
// souboru, aby běžela souběžně s ostatní zátěží (harness: test/_botHarness.js).
// Plán: docs/vlakova-loupez-plan.md §7. Fáze V0: vlak jezdí a na konečné se restartuje.
// Fáze V1: boti berou vagony (platba stanice, posun zdarma), vagony se kradou a odhazují.
// Fáze V2: konečná s efektem lokomotivy (Ironhorse, Leland), šance vzít vagon, Příští
// stanice, Plnou parou vpřed a Vodojem.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { GameState } = require('../logic.js');
const { buildCtx, pumpToWinner, cardData } = require('./_botHarness.js');

const rd = (f) => JSON.parse(fs.readFileSync(__dirname + '/../' + f, 'utf8'));
const dodgeCityCardData = rd('cards.dodge_city.json');
const highNoonCardData = rd('cards.high_noon.json');
const fistfulCardData = rd('cards.fistful.json');
const wwsCardData = rd('cards.divoky_zapad.json');
const gearCardData = rd('cards.zlata_horecka.json');
const vosCardData = rd('cards.udoli_stinu.json');
const adCardData = rd('cards.ozbrojeni.json');
const gtrData = rd('cards.vlakova_loupez.json');

before(() => { console.log = () => {}; console.warn = () => {}; });

// Invarianty vlaku po každé akci: vagon nikdy v ruce ani v odhozu, vlak nejvýš 3 vagony,
// lokomotiva za poslední stanicí jen během rozjeté konečné, žádný vagon se neztratí ani
// nezdvojí a řada má pořád N stanic.
function checkTrain(gs, tag) {
    const t = gs.gtrTrain;
    assert.ok(t, `${tag}: vlak existuje`);
    const maxPos = gs.pendingGtrEotl ? gs.gtrStationCount : gs.gtrStationCount - 1;
    assert.ok(t.pos >= 0 && t.pos <= maxPos, `${tag}: pos ${t.pos} mimo trať`);
    // Konečná stojí jen na lokomotivě za poslední stanicí; Ironhorse jen uvnitř konečné.
    if (gs.pendingGtrEotl) assert.equal(t.pos, gs.gtrStationCount, `${tag}: konečná mimo konečnou`);
    if (gs._gtrIronhorse) assert.ok(gs.pendingGtrEotl, `${tag}: Ironhorse bez konečné`);
    if (gs.phase === 'GTR_EOTL_TAKE') assert.ok(gs.pendingGtrEotl, `${tag}: šance bez konečné`);
    assert.ok(t.cars.length <= 3, `${tag}: vlak má ${t.cars.length} vagonů`);
    assert.equal(gs.gtrStations.length, gs.gtrStationCount, `${tag}: řada stanic`);
    assert.equal(gs.gtrStations.length + gs.gtrStationPile.length, 13, `${tag}: stanice se ztratila`);
    assert.ok(!gs.deck.discardPile.some(c => c && c.railcar), `${tag}: vagon v odhozu`);
    // „Vagon nikdy do ruky" – kontroluje se PŘED pojistkou _gtrNormalize (ta v harnessu
    // vůbec neběží, broadcast je no-op), takže chytí každou zapomenutou cestu.
    gs.players.forEach(p => assert.ok(!(p.hand || []).some(c => c && c.railcar), `${tag}: vagon v ruce`));
    // Žádný vagon se neztratí ani nezdvojí: vlak + balíček vagonů + vagony před hráči.
    const onBoards = [];
    gs.players.forEach(p => (p.board || []).forEach(c => { if (c && c.railcar) onBoards.push(c); }));
    const ids = t.cars.concat(gs.deck.railcars, onBoards).map(c => c.id);
    assert.equal(ids.length, 16, `${tag}: vagonů je ${ids.length}`);
    assert.equal(new Set(ids).size, 16, `${tag}: vagonů je ${ids.length} (${new Set(ids).size} různých)`);
    // Vlak má 3 vagony, kdykoli je v balíčku z čeho doplnit (R6 – průběžně).
    if (gs.deck.railcars.length) assert.equal(t.cars.length, 3, `${tag}: vlak se nedoplnil`);
    // Vagon nikdy jako zbraň (Výhybka ve V5 ho zbraní neudělá).
    gs.players.forEach(p => assert.ok(!(p.weapon && p.weapon.railcar), `${tag}: vagon jako zbraň`));
}

test('Velká vlaková loupež (V2): hra jen botů doběhne 3–8 hráčů, vlak jezdí i se vším', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const COMBOS = [];
    for (let n = 3; n <= 8; n++) COMBOS.push({ n, all: false });
    COMBOS.push({ n: 4, all: true }, { n: 6, all: true }, { n: 8, all: true });
    let advances = 0, restarts = 0, takes = 0, free = 0;
    const loco = { IRONHORSE: 0, LELAND: 0 }, cause = {};
    let eotlTakes = 0, eotlPass = 0, water = 0;
    try {
        COMBOS.forEach(({ n, all }, ci) => {
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = dodgeCityCardData;
            gs.highNoonCardData = highNoonCardData;
            gs.fistfulCardData = fistfulCardData;
            gs.wwsCardData = wwsCardData;
            gs.gearCardData = gearCardData;
            gs.vosCardData = vosCardData;
            gs.adCardData = adCardData;
            gs.gtrData = gtrData;
            const opts = { expansions: { dodge_city: all, high_noon: all, fistful: all, divoky_zapad: all,
                                         zlata_horecka: all, udoli_stinu: all, ozbrojeni: all,
                                         vlakova_loupez: true } };
            const tag = `${all ? 'vše' : 'jen vlak'} (${n}p)`;
            const room = { id: `gtr${ci}`, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs._onEvent = (e) => {
                if (!e || e.ev !== 'gtr') return;
                if (e.act === 'advance') advances++;
                if (e.act === 'restart') restarts++;
                if (e.act === 'take') { takes++; if (e.advance) free++; if (e.eotl) eotlTakes++; if (e.water) water++; }
                if (e.act === 'loco') loco[e.loco]++;
                if (e.act === 'eotl') cause[e.cause] = (cause[e.cause] || 0) + 1;
                if (e.act === 'eotl_pass') eotlPass++;
            };
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room, (st) => checkTrain(st, tag));
            assert.ok(gs.winner, `${tag} doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `${tag} nebyla patologicky dlouhá (guard=${guard})`);
        });
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci s vlakem');
    assert.ok(advances > 0, 'vlak se v zátěži ani jednou nepohnul');
    assert.ok(restarts > 0, 'vlak v zátěži ani jednou nedojel na konečnou');
    assert.ok(takes > 0, 'boti v zátěži ani jednou nevzali vagon');
    assert.ok(free > 0, 'boti v zátěži ani jednou nepoužili posun zdarma');
    // V2: konečná s oběma efekty lokomotivy a karty, které hýbou vlakem.
    assert.ok(loco.IRONHORSE > 0 && loco.LELAND > 0, `efekty lokomotivy: ${JSON.stringify(loco)}`);
    assert.ok(eotlTakes + eotlPass > 0, 'na konečné se nikdy nenabídla šance vzít vagon');
    assert.ok(cause.next_stop > 0 || cause.full_steam > 0, `konečná z karet: ${JSON.stringify(cause)}`);
    assert.ok(water > 0, 'boti nikdy nezahráli Vodojem');
});
