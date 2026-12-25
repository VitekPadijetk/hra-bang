// Zátěž „hra jen botů": základ, jednotlivá rozšíření a matice rozšíření × 3–8 hráčů.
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
const vosCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.udoli_stinu.json', 'utf8'));
const { buildCtx, pumpToWinner } = require('./_botHarness.js');

before(() => { console.log = () => {}; console.warn = () => {}; });

// ── B4: zátěž – mnoho her jen botů vždy doběhne bez nouzové akce ───────────────
// Počty 3–8: hra pro 3 má vlastní pravidla (odkryté role, cíle v kruhu) a 8 hráčů má dva
// odpadlíky, takže obojí prochází jinými větvemi bota než klasické 4–7.
test('60 her jen botů (3–8) vždy doběhne bez stallu', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    try {
        for (let k = 0; k < 60; k++) {
            const n = 3 + (k % 6);
            const gs = new GameState();
            gs.cardData = cardData;
            const room = { id: 'stress' + k, players: [], gameState: gs, maxPlayers: n, options: {} };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), {});
            // bez autoSelectAllCharacters – výběr postav řídí také policy (CHARACTER_SELECT)
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 6000, `hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci (žádný stall)');
});

test('20 her jen botů se zapnutým Dodge City vždy doběhne (zelené karty v balíčku)', () => {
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
            const opts = { expansions: { dodge_city: true } };
            const room = { id: 'dc' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `DC hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 6000, `DC hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani s Dodge City');
});

test('20 her jen botů se zapnutým High Noon vždy doběhne (události v každém kole)', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    try {
        for (let k = 0; k < 20; k++) {
            const n = 3 + (k % 6);
            const gs = new GameState();
            gs.cardData = cardData;
            gs.highNoonCardData = highNoonCardData;
            const opts = { expansions: { high_noon: true } };
            const room = { id: 'hn' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `HN hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 6000, `HN hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani s High Noon');
});

test('20 her jen botů se všemi rozšířeními (vč. Fistfulu) vždy doběhne', () => {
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
            const opts = { expansions: { dodge_city: true, high_noon: true, fistful: true },
                           highNoonExtra: true };
            const room = { id: 'ff' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `FF hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 6000, `FF hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            // Obě řady událostí se opravdu odkrývaly (ne že by rozšíření bylo tiše vypnuté).
            assert.ok(gs.ffPile.length > 0 || gs.ffDeck.length === 15,
                'balíček Fistfulu se buď odkrýval, nebo hra skončila v prvním kole');
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani s Fistfulem');
});

// Úplná matice rozšíření × počty hráčů. Testy výš míří na KONKRÉTNÍ karty; tenhle hlídá,
// že se hra vůbec rozjede a doběhne v každé z osmi kombinací zapnutých rozšíření pro
// 3–8 hráčů – včetně těch, které dosud vlastní test neměly (Fistful sám, Fistful+DC,
// Fistful+HN). Nejtěsnější je 8 hráčů bez rozšíření: 8×2 nabídky = přesně 16 postav,
// tedy nulová rezerva. Zároveň se ověřuje, že zapnuté rozšíření opravdu doteklo do stavu
// (velikost obou balíčků událostí), ne že by bylo tiše vypnuté a hra „prošla" naprázdno.
test('matice rozšíření × 3–8 hráčů: každá kombinace doběhne bez stallu', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    // Údolí stínů (F9) je čtvrtý rozměr: jeho karty jdou do HLAVNÍHO balíčku a postavy do
    // výběru, takže se s každým z ostatních rozšíření potkávají jinde (Laso, Soudce,
    // Pravé poledne, přibalené karty High Noonu, zelené karty Dodge City).
    const COMBOS = [];
    for (const dodge_city of [false, true])
        for (const high_noon of [false, true])
            for (const fistful of [false, true])
                for (const udoli_stinu of [false, true]) COMBOS.push({ dodge_city, high_noon, fistful, udoli_stinu });

    try {
        COMBOS.forEach((exp, ci) => {
            for (let n = 3; n <= 8; n++) {
                const gs = new GameState();
                gs.cardData = cardData;
                gs.dodgeCityCardData = dodgeCityCardData;
                gs.highNoonCardData = highNoonCardData;
                gs.fistfulCardData = fistfulCardData;
                gs.vosCardData = vosCardData;
                // highNoonExtra schválně vypnuté: se zapnutým Fistfulem se přibalené
                // karty přidávají samy (_hnExtraOn), což je tímhle taky pokryté.
                const opts = { expansions: { ...exp }, highNoonExtra: false };
                const tag = Object.keys(exp).filter(k => exp[k]).join('+') || 'základ';
                const room = { id: `mx${ci}_${n}`, players: [], gameState: gs, maxPlayers: n, options: opts };
                ctx.rooms.set(room.id, room);
                gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);

                // Rozšíření opravdu doteklo do stavu (jinak by test „procházel" naprázdno).
                assert.equal(gs.ffDeck.length, exp.fistful ? 15 : 0, `${tag} (${n}p): balíček Fistfulu`);
                assert.equal(gs.eventDeck.length, exp.high_noon ? (exp.fistful ? 15 : 13) : 0,
                    `${tag} (${n}p): balíček High Noon (s Fistfulem i přibalené karty)`);
                // Údolí stínů: všech 16 karet je v balíčku nebo už v rukou.
                const vosCards = gs.deck.cards.concat(...gs.players.map(p => p.hand))
                    .filter(c => c.exp === 'udoli_stinu').length;
                assert.equal(vosCards, exp.udoli_stinu ? vosCardData.length : 0, `${tag} (${n}p): karty Údolí stínů`);

                gs.players.forEach(p => ctx.createBot(room, p.name));
                const guard = pumpToWinner(ctx, room);
                assert.ok(gs.winner, `${tag} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
                assert.ok(guard < 8000, `${tag} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            }
        });
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci v žádné kombinaci');
});

// Divoký západ (třetí balíček událostí) je nezávislý na ostatních dvou a otáčí se jinak
// (Dostavníkem / Wells Fargem, tedy kdykoli uprostřed cizí fáze 2). Matici výš se kvůli
// době běhu nezdvojnásobuje – tenhle test místo toho projede rozšíření samotné pro 3–8
// hráčů a k tomu obě mezní kombinace se všemi třemi balíčky naráz.
test('Divoký západ: hra jen botů doběhne sama i vedle obou ostatních balíčků', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const COMBOS = [];
    for (let n = 3; n <= 8; n++) COMBOS.push({ n, all: false });
    COMBOS.push({ n: 4, all: true }, { n: 7, all: true });

    let flipped = 0;
    try {
        COMBOS.forEach(({ n, all }, ci) => {
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = dodgeCityCardData;
            gs.highNoonCardData = highNoonCardData;
            gs.fistfulCardData = fistfulCardData;
            gs.wwsCardData = wwsCardData;
            const opts = { expansions: { dodge_city: all, high_noon: all, fistful: all,
                                         divoky_zapad: true } };
            const tag = `${all ? 'vše' : 'jen DZ'} (${n}p)`;
            const room = { id: `wws${ci}`, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            assert.equal(gs.wwsDeck.length, 10, `${tag}: balíček Divokého západu`);
            assert.equal(gs.activeWws, null, `${tag}: na začátku hry žádná událost neplatí`);

            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `${tag} doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `${tag} nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.wwsPile.length) flipped++;
        });
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci');
    assert.ok(flipped > 0, 'aspoň v jedné hře někdo zahrál Dostavník / Wells Fargo a otočil kartu');
});

// Zlatá horečka (fáze 0) – zapnuté rozšíření nesmí hru rozbít a valouny musí opravdu
// přibývat SKUTEČNOU cestou zranění (`handleDamage`), ne jen v jednotkovém testu.
// Fáze 0 nepřidává žádnou fázi ani akci, takže bot nemá co nového dělat – právě proto
// je tohle ta správná pojistka: kdyby se zisk valounu zavěsil špatně, hra doběhne, ale
// nikdo nikdy nic nevydělá.
test('matice Zlaté horečky × 3–8 hráčů: hra doběhne a valouny přibývají', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const COMBOS = [];
    for (let n = 3; n <= 8; n++) COMBOS.push({ n, all: false });
    COMBOS.push({ n: 4, all: true }, { n: 7, all: true });

    let earned = 0;
    try {
        COMBOS.forEach(({ n, all }, ci) => {
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = dodgeCityCardData;
            gs.highNoonCardData = highNoonCardData;
            gs.fistfulCardData = fistfulCardData;
            gs.wwsCardData = wwsCardData;
            gs.gearCardData = gearCardData;
            const opts = { expansions: { dodge_city: all, high_noon: all, fistful: all,
                                         divoky_zapad: all, zlata_horecka: true } };
            const tag = `${all ? 'vše' : 'jen ZH'} (${n}p)`;
            const room = { id: `zh${ci}`, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            // Valouny se dají utratit (bot v obchodě nakupuje), takže „někdo si vydělal"
            // se z konce hry nepozná – čte se z proudu událostí pravidel (gs._onEvent).
            let gained = false;
            gs._onEvent = (e) => { if (e && e.ev === 'nuggets' && e.gain) gained = true; };
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Fází 5 je GEAR_READY (logic/goldRush.js) úplný, takže se rozdává všech
            // 15 druhů ve všech 24 kusech; tři z nich hned leží v obchodě. Počet se čte
            // z dat, ať test hlídá „nic nechybí", ne konkrétní číslo.
            const gearPieces = gs.gearCardData.reduce((a, k) => a + Math.max(1, k.copies || 1), 0);
            assert.equal(gs.gearDeck.length + gs.gearRow.filter(Boolean).length, gearPieces,
                         `${tag}: balíček vybavení`);
            assert.equal(gs.gearRow.filter(Boolean).length, 3, `${tag}: obchod je plný`);
            assert.ok(gs.players.every(p => p.nuggets === 0), `${tag}: začíná se bez valounů`);

            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `${tag} doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `${tag} nebyla patologicky dlouhá (guard=${guard})`);
            if (gained) earned++;
        });
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani se Zlatou horečkou');
    assert.equal(earned, COMBOS.length, 'v každé hře někdo někoho zranil, takže si vydělal valoun');
});

// Zlatá horečka – varianta Stínoví pistolníci (fáze 7). Vyřazení hrají dál na každý
// svůj tah, takže se hra prodlužuje – a stín je jediný hráč u stolu s nulou životů,
// který je NA TAHU. Kdyby mu kdekoli chybělo zrcadlo (léčení, na které se bot ptá jinak
// než server), zasekl by se tady stall guard. Varianta jde i bez rozšíření, takže se
// hraje v obou podobách.
test('Stínoví pistolníci × 3–8 hráčů: hra doběhne a stíny doopravdy hrají', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    let shadowTurns = 0, sided = 0;
    try {
        for (let rep = 0; rep < 3; rep++) {
            for (let n = 3; n <= 8; n++) {
                const all = rep === 2;
                const gs = new GameState();
                gs.cardData = cardData;
                gs.dodgeCityCardData = dodgeCityCardData;
                gs.highNoonCardData = highNoonCardData;
                gs.fistfulCardData = fistfulCardData;
                gs.wwsCardData = wwsCardData;
                gs.gearCardData = gearCardData;
                const opts = { shadowGunslingers: true,
                               expansions: { dodge_city: all, high_noon: all, fistful: all,
                                             divoky_zapad: all, zlata_horecka: rep >= 1 } };
                const tag = `stíny r${rep} (${n}p)`;
                const room = { id: `sh${rep}_${n}`, players: [], gameState: gs, maxPlayers: n, options: opts };
                ctx.rooms.set(room.id, room);
                gs._onEvent = (e) => {
                    if (e && e.card === 'Stínoví pistolníci' && /vrací/.test(e.msg || '')) {
                        shadowTurns++;
                        if (/stínový/.test(e.msg)) sided++;
                    }
                };
                gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
                gs.players.forEach(p => ctx.createBot(room, p.name));
                const guard = pumpToWinner(ctx, room);
                assert.ok(gs.winner, `${tag} doběhla (guard=${guard}, phase=${gs.phase})`);
                assert.ok(guard < 8000, `${tag} nebyla patologicky dlouhá (guard=${guard})`);
                assert.ok(gs.players.every(p => !p._shadow || gs.players[gs.currentPlayerIndex] === p),
                          `${tag}: stín je jen ten, kdo je na tahu`);
            }
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci');
    assert.ok(shadowTurns > 0, 'aspoň jeden vyřazený hrál jako stín');
    assert.ok(sided > 0, 'aspoň jeden odpadlík se jako stín přidal ke straně');
});

// Zlatá horečka (fáze 2) – pasivní černé vybavení. Bot ho kupuje ze stejného `consider`
// jako všechno ostatní, jenže valouny se vydělávají pomalu, takže by se v běžné hře
// dražší kusy protočily jen občas. Tady se všem valouny doplňují po každém broadcastu:
// nákupy černých karet se tím spolehlivě rozjedou a s nimi i větve, které z nich plynou
// (fáze BOOTS_DRAW za ztracený život, výběr karty u sejmutí s Podkovou, vynucené
// odhození cizího vybavení). Kdyby některé z nich chyběl handler nebo větev bota,
// projeví se to tady jako stall, ne až v ostré hře.
// Kolik partií se na to odehraje. Dole se tvrdí „tahle karta aspoň jednou vedla na svou
// fázi", což je VZORKOVÁNÍ: jestli zrovna majitel Bot ztratí život nebo majitel Podkovy
// bude na něco snímat, je náhoda. Při šesti partiích to padalo ~1× z 10 běhů (a s každou
// další kartou v balíčku se šance ředí), takže vzorek musí být větší – partie je levná
// (jednotky ms). Samotná pravidla obou karet drží deterministicky test/goldRush.cards.test.js;
// tady jde o to, že se k jejich fázím bot v reálné hře DOSTANE a nezasekne se na nich.
const GEAR_STRESS_GAMES = 24;

test('Zlatá horečka: s plnou kapsou valounů se protočí nákupy i fáze z vybavení', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };

    let bought = 0, bootsSeen = 0, pickSeen = 0, panSeen = 0;
    // Fáze 4: hnědé karty s volbou (Láhev/Komplic), Rum a tah navíc za Zlatou horečku.
    let modeSeen = 0, rumSeen = 0, extraTurnSeen = 0;
    // Fáze 5: Wanted se vyloží na cizí hráče a odměna padne, až ho někdo vyřadí.
    let wantedSeen = 0, bountySeen = 0;
    try {
        for (let ci = 0; ci < GEAR_STRESS_GAMES; ci++) {
            const n = 4 + (ci % 4);
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = dodgeCityCardData;
            gs.highNoonCardData = highNoonCardData;
            gs.fistfulCardData = fistfulCardData;
            gs.wwsCardData = wwsCardData;
            gs.gearCardData = gearCardData;
            const opts = { expansions: { zlata_horecka: true } };
            const room = { id: `zhrich${ci}`, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            // Rýžovací mísa (fáze 3) i karty fáze 4 se poznají z proudu událostí pravidel.
            gs._onEvent = (e) => {
                if (!e) return;
                if (e.ev === 'gear' && e.act === 'pan') panSeen++;
                if (e.ev === 'gear' && e.act === 'mode') modeSeen++;
                if (e.ev === 'gear' && e.act === 'rum') rumSeen++;
                if (e.ev === 'event' && e.card === 'Zlatá horečka') extraTurnSeen++;
                if (e.ev === 'gear' && e.act === 'wanted_place' && e.target) wantedSeen++;
                if (e.ev === 'gear' && e.act === 'wanted') bountySeen++;
            };
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Boty a Podkova se nasadí do obchodu ROVNOU: v balíčku je 24 karet, takže
            // do řady se samy dostat nemusí – a právě ony vedou na klikací fáze
            // (BOOTS_DRAW za ztracený život, výběr karty u sejmutí). Zbytek nabídky
            // se doplňuje normálně z balíčku.
            ['ZH_BOTY', 'ZH_PODKOVA'].forEach((eff, k) => {
                if (gs.gearRow.some(c => c && c.effect === eff)) return;
                const i = gs.gearDeck.findIndex(c => c.effect === eff);
                if (i === -1) return;
                const displaced = gs.gearRow[k];
                gs.gearRow[k] = gs.gearDeck.splice(i, 1)[0];
                if (displaced) gs.gearDeck.push(displaced);
            });
            gs.players.forEach(p => ctx.createBot(room, p.name));
            let topped = null;
            const guard = pumpToWinner(ctx, room, () => {
                // Kapsa se doplňuje průběžně – nákup je akce ve fázi PLAY, takže stačí
                // hlídat, aby na ni bot vždycky měl. Jen prvních 60 tahů: s nekonečnou
                // kapsou léčí Batoh (fáze 3) bez konce a souboj 1 na 1 by nikdy neskončil.
                // A jen JEDNOU za tah: jinak by Jacky Murieta v jediném tahu střílel donekonečna.
                if (gs.turnId <= 60 && gs.turnId !== topped && (topped = gs.turnId, true)) gs.players.forEach(p => { if (p.nuggets < 6) p.nuggets = 6; });
                if (gs.phase === 'BOOTS_DRAW') bootsSeen++;
                if (gs.luckyDukeState?.via === 'Podkova') pickSeen++;
                bought += gs.players.filter(p => (p.gear || []).length).length;
            });
            assert.ok(gs.winner, `hra ${ci} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `hra ${ci} nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci');
    assert.ok(bought > 0, 'někdo si koupil černé vybavení (leží před ním)');
    assert.ok(bootsSeen > 0, 'Boty aspoň jednou vedly na klikané líznutí');
    assert.ok(pickSeen > 0, 'Podkova aspoň jednou vedla na výběr karty u sejmutí');
    assert.ok(panSeen > 0, 'někdo aspoň jednou rýžoval (Rýžovací mísa → líznutí)');
    // Fáze 4: Láhev/Komplic jdou existujícími cestami (RESPOND, výběr karty soupeře,
    // hokynářství), Rum snímá 4–6 karet a Zlatá horečka rozjede tah navíc. Kdyby se
    // některá z nich s pravidly rozešla, projeví se to tady jako stall.
    assert.ok(modeSeen > 0, 'někdo zahrál Láhev / Komplice „jako" jinou kartu');
    assert.ok(rumSeen > 0, 'někdo si koupil Rum (sejmutí 4 karet)');
    assert.ok(extraTurnSeen > 0, 'někdo si Zlatou horečkou zaplatil tah navíc');
    // Fáze 5: Wanted je levné (2) a bot ho věší na nepřítele, kdykoli je v obchodě, takže
    // obojí padá v desítkách – vyložení i vyplacená odměna za vyřazení jeho majitele.
    assert.ok(wantedSeen > 0, 'někdo vyložil Wanted na jiného hráče');
    assert.ok(bountySeen > 0, 'a někdo za vyřazení jeho majitele dostal odměnu');
    // Batoh se tu schválně nevynucuje: bot ho bere jen se zraněním a Panák léčí levněji,
    // takže vyjde 0–9× na šest partií – jako podmínka by test byl flaky. Obě jeho cesty
    // (v tahu i záchrana) pokrývá deterministicky test/goldRush.paid.test.js; tady jde
    // o to, že se na něm hra nezasekne.
});
