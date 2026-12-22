// Zátěž rozšíření Velká vlaková loupež: hry jen botů 3–8 hráčů, samo i se vším. Ve vlastním
// souboru, aby běžela souběžně s ostatní zátěží (harness: test/_botHarness.js).
// Plán: docs/vlakova-loupez-plan.md §7. Fáze V0: vlak jezdí a na konečné se restartuje.
// Fáze V1: boti berou vagony (platba stanice, posun zdarma), vagony se kradou a odhazují.
// Fáze V2: konečná s efektem lokomotivy (Ironhorse, Leland), šance vzít vagon, Příští
// stanice, Plnou parou vpřed a Vodojem.
// Fáze V3: vagony „odhoď" a obrana vagony; zvláštní běh s vlakem jen z těchto vagonů.
// Fáze V7b: náhodné kombinace ostatních rozšíření (pevné semínko).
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
    // (Salonní vůz: dva líznuté vagony čekají na rozhodnutí v pendingGtrLounge.)
    const lounge = (gs.pendingGtrLounge && gs.pendingGtrLounge.cars) || [];
    // (Vagon duchů, který šerif získal, čeká na předání ve frontě / v pendingGtrGhost.)
    const ghost = (gs.specialActionQueue || []).filter(a => a && a.type === 'GTR_GHOST_GIVE').map(a => a.card)
        .concat(gs.pendingGtrGhost ? [gs.pendingGtrGhost.card] : []);
    const ids = t.cars.concat(gs.deck.railcars, onBoards, lounge, ghost).map(c => c.id);
    const total = (gs.gtrData && gs.gtrData.railcars.length) || 16;
    assert.equal(ids.length, total, `${tag}: vagonů je ${ids.length}`);
    assert.equal(new Set(ids).size, total, `${tag}: vagonů je ${ids.length} (${new Set(ids).size} různých)`);
    // Vlak má 3 vagony, kdykoli je v balíčku z čeho doplnit (R6 – průběžně).
    if (gs.deck.railcars.length) assert.equal(t.cars.length, 3, `${tag}: vlak se nedoplnil`);
    // Vagon nikdy jako zbraň (Výhybka ve V5 ho zbraní neudělá).
    gs.players.forEach(p => assert.ok(!(p.weapon && p.weapon.railcar), `${tag}: vagon jako zbraň`));
}

test('Velká vlaková loupež (V2–V3): hra jen botů doběhne 3–8 hráčů, vlak jezdí i se vším', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const COMBOS = [];
    for (let n = 3; n <= 8; n++) COMBOS.push({ n, all: false });
    COMBOS.push({ n: 4, all: true }, { n: 6, all: true }, { n: 8, all: true });
    let advances = 0, restarts = 0, takes = 0, free = 0;
    const advCause = {};   // posuny vlaku podle příčiny (sheriff / free / next_stop / full_steam)
    const loco = { IRONHORSE: 0, LELAND: 0 }, cause = {};
    let eotlTakes = 0, eotlPass = 0, water = 0;
    // V3: použité vagony „odhoď" / Spací vůz (podle jména) a obrana vagonem.
    const used = {}; let reacts = 0;
    // V4: Vagon duchů – kolikrát někoho zachránil / vrátil do hry a kolikrát ho šerif předal.
    let ghostSaves = 0, ghostGives = 0;
    // Statistika níž (efekty lokomotivy, Vodojem, posun kartou…) je náhodná: kdyby po
    // základních hrách chyběla, dohrají se další (nejvýš 24), ať test nepadá na smůle.
    const statsOk = () => advances > 0 && restarts > 0 && takes > 0 && free > 0 &&
        loco.IRONHORSE > 0 && loco.LELAND > 0 && eotlTakes + eotlPass > 0 &&
        Object.keys(used).length >= 3 && (advCause.next_stop > 0 || advCause.full_steam > 0) && water > 0;
    for (let k = 0; k < 24; k++) COMBOS.push({ n: 3 + (k % 6), all: k % 3 === 2, extra: true });
    try {
        COMBOS.forEach(({ n, all, extra }, ci) => {
            if (extra && statsOk()) return;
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
                if (e.act === 'advance') { advances++; advCause[e.cause] = (advCause[e.cause] || 0) + 1; }
                if (e.act === 'restart') restarts++;
                if (e.act === 'take') { takes++; if (e.advance) free++; if (e.eotl) eotlTakes++; if (e.water) water++; }
                if (e.act === 'loco') loco[e.loco]++;
                if (e.act === 'eotl') cause[e.cause] = (cause[e.cause] || 0) + 1;
                if (e.act === 'eotl_pass') eotlPass++;
                if (e.act === 'use') used[e.card] = (used[e.card] || 0) + 1;
                if (e.act === 'react') reacts++;
                if (e.act === 'ghost_give') ghostGives++;
            };
            const origLog = gs.logEvent.bind(gs);
            gs.logEvent = (type, d) => {
                if (type === 'event' && d && d.card === 'Vagon duchů') ghostSaves++;
                return origLog(type, d);
            };
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room, (st) => checkTrain(st, tag));
            assert.ok(gs.winner, `${tag} doběhla (guard=${guard}, phase=${gs.phase}, ` +
                `lounge=${JSON.stringify(gs.pendingGtrLounge)}, cur=${gs.currentPlayerIndex}, ` +
                `hráči=${JSON.stringify(gs.players.map(p => [p.name, p.role, p.health, p.isBot]))})`);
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
    if (process.env.GTR_DEBUG) process.stderr.write(JSON.stringify({ used, reacts, ghostSaves, ghostGives }) + '\n');
    assert.ok(Object.keys(used).length >= 3, `boti skoro nepoužívají vagony: ${JSON.stringify(used)}`);
    // Karty s vlakem (Příští stanice, Plnou parou vpřed) vlak posouvají. Konečnou
    // vyvolají jen někdy (Příští stanice jen z předposlední stanice), takže se počítá
    // každý posun kartou – konečná z karty byla v 1 z ~50 běhů náhodou nulová.
    assert.ok(advCause.next_stop > 0 || advCause.full_steam > 0, `posun kartou: ${JSON.stringify(advCause)}`);
    assert.ok(water > 0, 'boti nikdy nezahráli Vodojem');
});

// V3: balíček vagonů jen z vagonů „odhoď" a reakčních (Zavazadlový, Spací, Služební…),
// ať se fáze Dobytčáku, Poštovního a Salonního vozu i Cirkusácký vagon protočí často.
test('Velká vlaková loupež (V3): vlak jen z vagonů „odhoď" a reakčních doběhne 3–8 hráčů', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const data = { ...gtrData, railcars: gtrData.railcars.filter(c => c.props.use !== 'permanent') };
    const used = {}; let reacts = 0;
    try {
        // Statistika (použité vagony, obrana) je náhodná: kdyby po základních osmi hrách
        // chyběla, dohrají se další (nejvýš 24), ať test nepadá na smůle v kostkách.
        const counts = [3, 4, 5, 6, 7, 8, 5, 6];
        for (let ci = 0; ci < counts.length + 24; ci++) {
            if (ci >= counts.length && reacts > 0 && Object.keys(used).length >= 5) break;
            const n = ci < counts.length ? counts[ci] : 3 + (ci % 6);
            const all = ci >= 6 && ci < counts.length;
            const gs = new GameState();
            gs.cardData = cardData;
            Object.assign(gs, { dodgeCityCardData, highNoonCardData, fistfulCardData, wwsCardData,
                                gearCardData, vosCardData, adCardData });
            gs.gtrData = data;
            const opts = { expansions: { dodge_city: all, high_noon: all, fistful: all, divoky_zapad: all,
                                         zlata_horecka: all, udoli_stinu: all, ozbrojeni: all,
                                         vlakova_loupez: true } };
            const tag = `V3 ${all ? 'vše' : 'jen vlak'} (${n}p)`;
            const room = { id: `gtr3_${ci}`, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs._onEvent = (e) => {
                if (!e || e.ev !== 'gtr') return;
                if (e.act === 'use') used[e.card] = (used[e.card] || 0) + 1;
                if (e.act === 'react') reacts++;
            };
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room, (st) => checkTrain(st, tag));
            assert.ok(gs.winner, `${tag} doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `${tag} nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    if (process.env.GTR_DEBUG) process.stderr.write(JSON.stringify({ used, reacts }) + '\n');
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci');
    assert.ok(Object.keys(used).length >= 5, `použité vagony: ${JSON.stringify(used)}`);
    assert.ok(reacts > 0, 'boti se nikdy nebránili vagonem');
});

// V4: Vagon duchů leží od začátku před náhodným nešerifem a vlak je jen z vagonů, které
// kradou (Osobní, Zavazadlový vůz) – ať se protočí záchrana, odchod Ducha, krádež
// šerifem i předání (GTR_GHOST_GIVE).
test('Velká vlaková loupež (V4): Vagon duchů ve hře od začátku – hry botů doběhnou', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const keep = ['GTR_GHOST_CAR', 'GTR_PASSENGER', 'GTR_BAGGAGE', 'GTR_CATTLE', 'GTR_MAIL'];
    const data = { ...gtrData, railcars: gtrData.railcars.filter(c => keep.includes(c.props.effect)) };
    let saves = 0, gives = 0;
    try {
        for (let ci = 0; ci < 18; ci++) {
            const n = 3 + (ci % 6);
            const all = ci >= 12;
            const gs = new GameState();
            gs.cardData = cardData;
            Object.assign(gs, { dodgeCityCardData, highNoonCardData, fistfulCardData, wwsCardData,
                                gearCardData, vosCardData, adCardData });
            gs.gtrData = data;
            const opts = { expansions: { dodge_city: all, high_noon: all, fistful: all, divoky_zapad: all,
                                         zlata_horecka: all, udoli_stinu: all, ozbrojeni: all,
                                         vlakova_loupez: true } };
            const tag = `V4 ${all ? 'vše' : 'jen vlak'} (${n}p)`;
            const room = { id: `gtr4_${ci}`, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs._onEvent = (e) => { if (e && e.ev === 'gtr' && e.act === 'ghost_give') gives++; };
            const origLog = gs.logEvent.bind(gs);
            gs.logEvent = (type, d) => {
                if (type === 'event' && d && d.card === 'Vagon duchů') saves++;
                return origLog(type, d);
            };
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Vagon duchů z vlaku / balíčku před prvního nešerifa (vlak se doplní).
            const t = gs.gtrTrain;
            let ghost = t.cars.find(c => c.effect === 'GTR_GHOST_CAR');
            if (ghost) { t.cars.splice(t.cars.indexOf(ghost), 1); gs._gtrRefill(); }
            else { ghost = gs.deck.railcars.find(c => c.effect === 'GTR_GHOST_CAR');
                   gs.deck.railcars.splice(gs.deck.railcars.indexOf(ghost), 1); }
            const holder = gs.players.findIndex(p => p.role !== 'Sheriff');
            gs.players[holder].board.push(ghost);
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room, (st) => checkTrain(st, tag));
            assert.ok(gs.winner, `${tag} doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `${tag} nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    if (process.env.GTR_DEBUG) process.stderr.write(JSON.stringify({ saves, gives }) + '\n');
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci');
    assert.ok(saves > 0, 'Vagon duchů v zátěži nikoho nezachránil');
});

// V7b: náhodné kombinace ostatních rozšíření (každé zvlášť s pravděpodobností 40 %, třetina
// her se vším) × 3–8 hráčů, pevné semínko. Soak téhož mixu (4000 her) našel dvě smyčky
// bota, které stall guard zachytil (~1 hra z 300): Revolver s nožem se zapnutým
// Bandalírem a Benny Brawler platící vagonem za stejně cenný vagon. Na ty jsou jednotkové
// testy (gtr.compat / gtr.chars) – tenhle vzorek hlídá hrubé regrese napříč mixem.
test('Velká vlaková loupež (V7b): náhodné kombinace rozšíření × 3–8 hráčů bez stallu', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    let seed = 20261222;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const EXP = ['dodge_city', 'high_noon', 'fistful', 'divoky_zapad', 'zlata_horecka', 'udoli_stinu', 'ozbrojeni'];
    try {
        for (let ci = 0; ci < 40; ci++) {
            const n = 3 + (ci % 6);
            const all = rnd() < 0.33;
            const ex = { vlakova_loupez: true };
            EXP.forEach(e => { ex[e] = all || rnd() < 0.4; });
            const gs = new GameState();
            gs.cardData = cardData;
            Object.assign(gs, { dodgeCityCardData, highNoonCardData, fistfulCardData, wwsCardData,
                                gearCardData, vosCardData, adCardData });
            gs.gtrData = gtrData;
            const opts = { expansions: ex };
            const tag = `V7b #${ci} (${n}p: ${EXP.filter(e => ex[e]).join(',') || 'jen vlak'})`;
            const room = { id: `gtr7_${ci}`, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const before = stalls;
            const guard = pumpToWinner(ctx, room, (st) => checkTrain(st, tag));
            assert.ok(gs.winner, `${tag} doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `${tag} nebyla patologicky dlouhá (guard=${guard})`);
            assert.equal(stalls, before, `${tag}: policy potřebovala nouzovou akci`);
            ctx.rooms.delete(room.id);
        }
    } finally { ctx.glog.system = origSystem; }
});
