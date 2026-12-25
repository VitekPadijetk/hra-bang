// Zátěž „hra jen botů": celý stůl hraje tutéž postavu (Divoký západ, Zlatá horečka).
// Vlastní soubor, aby běžel souběžně s ostatními (node --test pouští soubory paralelně
// a délku sady určuje nejdelší z nich). Harness: test/_botHarness.js.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { GameState } = require('../logic.js');
const cardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.json', 'utf8'));
const dodgeCityCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.dodge_city.json', 'utf8'));
const highNoonCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.high_noon.json', 'utf8'));
const fistfulCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.fistful.json', 'utf8'));
const wwsCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.divoky_zapad.json', 'utf8'));
const gearCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.zlata_horecka.json', 'utf8'));
const { GOLD_RUSH_CHARACTERS } = require('../logic/entities.js');
const { buildCtx, pumpToWinner } = require('./_botHarness.js');

before(() => { console.log = () => {}; console.warn = () => {}; });

// Teren Kill pozastavuje VYŘAZENÍ – jediný trychtýř, kterým prochází každá smrt ve hře.
// Náhodně vylosovaný by se do zátěže dostal jen občas, takže ho tady dostane každý:
// každá jednotlivá smrt v partii pak jde přes sejmutí (fronta → CHECK_DRAW → CHECKING),
// a hra to musí ustát ze všech stran (Bang!, hromadné útoky, dynamit, Pravé poledne,
// Ruská ruleta, Fistful of Cards) i s tím, že se vyřazený hráč nakonec vrátí do hry.
test('20 her jen botů, ve kterých jsou VŠICHNI Teren Kill', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    try {
        for (let k = 0; k < 20; k++) {
            const n = 3 + (k % 6);
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = dodgeCityCardData;
            gs.highNoonCardData = highNoonCardData;
            gs.fistfulCardData = fistfulCardData;
            gs.wwsCardData = wwsCardData;
            const opts = { expansions: { dodge_city: true, high_noon: k % 2 === 0,
                                         fistful: k % 3 === 0, divoky_zapad: true } };
            const room = { id: 'terenk' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Výběr postav ještě neproběhl (dělají ho boti) → stačí přepsat nabídku.
            gs.players.forEach(p => { p.charChoices = ['Teren Kill', 'Teren Kill']; });
            gs.players.forEach(p => ctx.createBot(room, p.name));
            // Nejdřív jen výběr postav – dál by Nová identita (High Noon) postavu vyměnila.
            for (let g = 0; g < 50 && gs.phase === 'CHARACTER_SELECT'; g++) ctx.runBotTickOnce(room);
            assert.ok(gs.players.every(pl => pl.character === 'Teren Kill'),
                `TK hra #${k}: všichni opravdu dostali Terena`);
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `TK hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `TK hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani se samými Tereny');
});

// ── Divoký západ: stůl samých Greygoryů Decků ──────────────────────────────
// Nejtvrdší případ poolu postav (R12): osm hráčů × 2 líznuté karty = přesně 16 postav
// základní hry, takže se pool vyprázdní a někdo skončí tah BEZ schopnosti. „Smůla" je
// legální stav a nesmí zaseknout ani nabídku, ani fázi lízání – a s Novou identitou
// (přibalené karty High Noonu) ubývají karty z téhož balíčku ještě rychleji.
test('20 her jen botů, ve kterých jsou VŠICHNI Greygory Deck', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    try {
        for (let k = 0; k < 20; k++) {
            const n = 3 + (k % 6);
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = dodgeCityCardData;
            gs.highNoonCardData = highNoonCardData;
            gs.fistfulCardData = fistfulCardData;
            gs.wwsCardData = wwsCardData;
            const opts = { expansions: { dodge_city: true, high_noon: k % 2 === 0,
                                         fistful: k % 3 === 0, divoky_zapad: true } };
            const room = { id: 'greyg' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            gs.players.forEach(p => { p.charChoices = ['Greygory Deck', 'Greygory Deck']; });
            gs.players.forEach(p => ctx.createBot(room, p.name));
            for (let g = 0; g < 50 && gs.phase === 'CHARACTER_SELECT'; g++) ctx.runBotTickOnce(room);
            assert.ok(gs.players.every(pl => pl.character === 'Greygory Deck'),
                `GD hra #${k}: všichni opravdu dostali Greygoryho`);
            // Dvojice se rozdaly hned na začátku hry a nikdo nedrží tutéž kartu dvakrát.
            const held = gs.players.flatMap(pl => pl._greygoryChars || []);
            assert.equal(new Set(held).size, held.length, `GD hra #${k}: karty postav se nesmí zdvojit`);
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `GD hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `GD hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani se samými Greygory');
});

// ── Zlatá horečka: stůl samých postav rozšíření (fáze 6) ───────────────────
// Osm postav, z toho čtyři s vlastní fází nebo akcí (Dutch Will, Josh McCloud,
// Jacky Murieta, Raddie Snake) a jedna na konci tahu (Don Bell). Kdyby kterékoli
// z nich chyběla větev bota nebo handler, projeví se to tady jako stall – a stůl
// samých stejných postav to vyvolá spolehlivě, na rozdíl od náhodného výběru.
// Valouny se průběžně doplňují: bez nich by se placené schopnosti nerozjely vůbec.
test('hry jen botů, ve kterých mají VŠICHNI tutéž postavu Zlaté horečky', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const seen = { dutch: 0, josh: 0, jacky: 0, raddie: 0, bell: 0, yto: 0 };
    // Tři partie na postavu: hra pro tři hráče umí skončit po pár tazích, takže by se
    // z jediné nedalo tvrdit „bot se ke schopnosti dostal" (Don Bell snímá až na KONCI
    // svého tahu). Partie je levná, jednotky ms.
    try {
        for (let k = 0; k < GOLD_RUSH_CHARACTERS.length * 3; k++) {
            const name = GOLD_RUSH_CHARACTERS[k % GOLD_RUSH_CHARACTERS.length];
            const n = 3 + (k % 5);
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = dodgeCityCardData;
            gs.highNoonCardData = highNoonCardData;
            gs.fistfulCardData = fistfulCardData;
            gs.wwsCardData = wwsCardData;
            gs.gearCardData = gearCardData;
            const opts = { expansions: { zlata_horecka: true, dodge_city: k % 2 === 0,
                                         high_noon: k % 3 === 0, fistful: k % 4 === 0 } };
            const room = { id: 'grchar' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs._onEvent = (e) => {
                if (e && e.ev === 'bang' && e.card === 'Jacky Murieta') seen.jacky++;
                if (!e || e.ev !== 'special') return;
                if (e.card === 'Dutch Will') seen.dutch++;
                if (e.card === 'Josh McCloud') seen.josh++;
                if (e.card === 'Raddie Snake') seen.raddie++;
                if (e.card === 'Madam Yto') seen.yto++;
            };
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            gs.players.forEach(p => { p.charChoices = [name, name]; });
            gs.players.forEach(p => ctx.createBot(room, p.name));
            for (let g = 0; g < 50 && gs.phase === 'CHARACTER_SELECT'; g++) ctx.runBotTickOnce(room);
            assert.ok(gs.players.every(pl => pl.character === name),
                `${name}: všichni opravdu dostali tuhle postavu`);
            let topped = null;
            const guard = pumpToWinner(ctx, room, () => {
                // Stejný trik jako u stresu vybavení: bez valounů by placené schopnosti
                // (Jacky, Josh, Raddie) v běžné hře padly jen výjimečně. Jen prvních 60
                // tahů, ať se souboj 1 na 1 nedá léčit donekonečna – a jen JEDNOU za tah:
                // dosypávání při každém kroku by Jackymu dalo nekonečno výstřelů a obránci
                // nekonečno Batohů, takže by jediný tah nikdy neskončil.
                if (gs.turnId <= 60 && gs.turnId !== topped && (topped = gs.turnId, true)) gs.players.forEach(p => { if (p.nuggets < 6) p.nuggets = 6; });
                if (gs.phase === 'CHECK_DRAW' && gs.pendingCheckDraw?.reason === 'DON_BELL') seen.bell++;
            });
            assert.ok(gs.winner, `${name}: hra (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `${name}: hra nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani s postavami Zlaté horečky');
    // Že se bot ke každé schopnosti doopravdy dostal (jinak by test nic nehlídal).
    assert.ok(seen.dutch > 0, 'Dutch Will aspoň jednou odhodil líznutou kartu');
    assert.ok(seen.josh > 0, 'Josh McCloud si aspoň jednou lízl vybavení');
    assert.ok(seen.jacky > 0, 'Jacky Murieta aspoň jednou zaplatil za BANG! navíc');
    assert.ok(seen.raddie > 0, 'Raddie Snake aspoň jednou proměnil valoun v kartu');
    assert.ok(seen.bell > 0, 'Don Bell aspoň jednou snímal na konci tahu');
    assert.ok(seen.yto > 0, 'Madam Yto aspoň jednou lízla za zahrané Pivo');
});
