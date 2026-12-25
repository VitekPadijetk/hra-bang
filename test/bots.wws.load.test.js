// Zátěž „hra jen botů": balíček samých X pro rizikové karty Divokého západu.
// Vlastní soubor, aby běžel souběžně s ostatními (node --test pouští soubory paralelně
// a délku sady určuje nejdelší z nich). Harness: test/_botHarness.js.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { GameState } = require('../logic.js');
const { pendingActor } = require('../core/botPolicy.js');
const cardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.json', 'utf8'));
const dodgeCityCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.dodge_city.json', 'utf8'));
const highNoonCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.high_noon.json', 'utf8'));
const fistfulCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.fistful.json', 'utf8'));
const wwsCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.divoky_zapad.json', 'utf8'));
const { buildCtx, pumpToWinner } = require('./_botHarness.js');

before(() => { console.log = () => {}; console.warn = () => {}; });

// Cílená zátěž na Zúčtování (Divoký západ, fáze 2): pod ním je jako Bang! hratelná
// KAŽDÁ karta v ruce a jako Vedle! každá karta Bang!. Tím se rozšiřuje výčet, který se
// musí shodovat na serveru, u klienta i u bota (playsAsBang/playsAsMissed) – rozejít se
// nesmí, jinak server akci mlčky odmítne a bot ji posílá donekonečna.
test('20 her jen botů jede i s balíčkem samých Zúčtování', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const wwsEv = (key) => {
        const c = wwsCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    let flipped = 0;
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
            const room = { id: 'wws2_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → karta „vespod" (Divoký západ) zůstává na indexu 0.
            const deck = [wwsEv('DIVOKY_ZAPAD')];
            for (let i = 0; i < 12; i++) deck.push(wwsEv('ZUCTOVANI'));
            gs.wwsDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `WWS2 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `WWS2 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.wwsPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 10, `Zúčtování se opravdu odkrývalo (jen ${flipped} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani pod Zúčtováním');
});

test('20 her jen botů jede i s balíčkem samých Miláčků Valentýnů a Madam Zuzan', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const wwsEv = (key) => {
        const c = wwsCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    let flipped = 0;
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
            const room = { id: 'wws3_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → karta „vespod" (Divoký západ) zůstává na indexu 0.
            const deck = [wwsEv('DIVOKY_ZAPAD')];
            for (let i = 0; i < 12; i++) deck.push(wwsEv(i % 2 ? 'MADAM_ZUZANA' : 'MILACEK_VALENTYN'));
            gs.wwsDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `WWS3 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `WWS3 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.wwsPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 10, `karty se opravdu odkrývaly (jen ${flipped} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci');
});

// Sacagaway mění REDAKCI stavu, ne pravidla – bot čte gameState napřímo, takže mu
// nesmí nic přidat ani vzít. Zároveň se pod ní na každé krádeži z ruky drží boti o
// gesto z FAQ Q17 (holdForSacaSteal), takže se hra nesmí zpomalit do patologie.
test('20 her jen botů jede i s balíčkem samých Sacagaway', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const wwsEv = (key) => {
        const c = wwsCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    let flipped = 0;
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
            const room = { id: 'wws4_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → karta „vespod" (Divoký západ) zůstává na indexu 0.
            const deck = [wwsEv('DIVOKY_ZAPAD')];
            for (let i = 0; i < 12; i++) deck.push(wwsEv('SACAGAWAY'));
            gs.wwsDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `WWS4 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `WWS4 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.wwsPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 10, `Sacagaway se opravdu odkrývala (jen ${flipped} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani pod Sacagaway');
});

// Lady Růže z Texasu je riziková jinak než ostatní: neposouvá stav dopředu, ale MĚNÍ
// SEDADLA. Kdyby se na některém indexovém poli zapomnělo, hra by se rozjela za špatného
// hráče; a bez pojistky „nikdo nepřijde o dva tahy za sebou" (`_roseSkippedLast`) se
// stůl střídá v tom, koho přeskočí, a hra neskončí NIKDY.
test('20 her jen botů jede i s balíčkem samých Lady Růží (a nepřesedávají donekonečna)', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const wwsEv = (key) => {
        const c = wwsCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    let flipped = 0;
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
            const room = { id: 'wws7_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            const deck = [wwsEv('DIVOKY_ZAPAD')];
            for (let i = 0; i < 12; i++) deck.push(wwsEv('LADY_RUZE_Z_TEXASU'));
            gs.wwsDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `WWS7 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `WWS7 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            // Sedadlo je index a `room.players` ho drzí ve stejném pořadí jako `gs.players`
            // (tudy chodí myIndex do klienta). Kdyby výměna prohodila jen jedno z nich,
            // viděli by oba hráči desku očima toho druhého – a guard by jim akce zahazoval.
            assert.equal(new Set(gs.players.map(p => p.name)).size, n,
                         `WWS7 hra #${k}: výměna sedadel nikoho neztratila ani nezdvojila`);
            room.players.forEach((rp, i) => assert.equal(gs.players[i].name, rp.name,
                         `WWS7 hra #${k}: sedadlo #${i} sedí v room.players i v gs.players`));
            if (gs.wwsPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 10, `Lady Růže se opravdu odkrývala (jen ${flipped} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani pod Lady Růží');
});

// Zuřivá Doroty je pravidlově nejdivčejší karta rozšíření: na dobu jedné karty se
// PROHODÍ, kdo je na tahu (poručený zahraje kartu „jako by byl na tahu"). Kdyby se
// sedadlo nevrátilo, čekala by fáze PLAY na špatného hráče – ten by tah ukončit
// nesměl a hra jen botů by zamrzla. K tomu strop poručení za tah: neúspěšné poručení
// (poručený kartu nemá) stav nezmení, takže bez stropu by ho bot posílal donekonečna.
test('20 her jen botů jede i s balíčkem samých Zuřivých Doroty', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const wwsEv = (key) => {
        const c = wwsCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    let flipped = 0, commanded = 0;
    try {
        for (let k = 0; k < 20; k++) {
            const n = 3 + (k % 6);
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = dodgeCityCardData;
            gs.highNoonCardData = highNoonCardData;
            gs.fistfulCardData = fistfulCardData;
            gs.wwsCardData = wwsCardData;
            const opts = { expansions: { dodge_city: k % 2 === 0, high_noon: k % 3 === 0,
                                         fistful: k % 4 === 0, divoky_zapad: true } };
            const room = { id: 'wws12_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            const deck = [wwsEv('DIVOKY_ZAPAD')];
            for (let i = 0; i < 12; i++) deck.push(wwsEv('ZURIVA_DOROTY'));
            gs.wwsDeck = deck;
            // Kolik poručení za hru padlo (ať test opravdu testuje kartu, ne prázdno).
            const origEvent = gs._onEvent;
            gs._onEvent = (e) => { if (e && e.card === 'Zuřivá Doroty') commanded++; if (origEvent) origEvent(e); };
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `WWS12 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `WWS12 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            // Vypůjčené sedadlo se vždycky vrátí – na konci hry po něm nesmí zbýt stopa.
            assert.equal(gs._dorothyOwnerIdx, null, `WWS12 hra #${k}: sedadlo se vrátilo`);
            if (gs.wwsPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 10, `Zuřivá Doroty se opravdu odkrývala (jen ${flipped} z 20 her)`);
    assert.ok(commanded > 0, 'bot kartu opravdu použil (jinak test nic netestuje)');
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani pod Zuřivou Doroty');
});

// Hřbitov je nejrizikovější karta rozšíření pro zaseknutí: vyřazení hráči se v pořadí
// NEPŘESKAKUJÍ a vracejí se do hry, takže by se stůl teoreticky nemusel nikdy vyprázdnit.
// Výhra se ale vyhodnocuje v okamžiku vyřazení (dřív, než Hřbitov kohokoli vrátí), takže
// hra doběhne. Helena Zontero k tomu přerozdává role živých – bot musí přežít i to, že
// se mu uprostřed hry změní role pod rukama (ledger se resetuje, dedukce začíná od nuly).
test('20 her jen botů jede i s balíčkem samých Hřbitovů a Helen Zontero', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const wwsEv = (key) => {
        const c = wwsCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    let flipped = 0;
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
            const room = { id: 'wws5_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → karta „vespod" (Divoký západ) zůstává na indexu 0.
            const deck = [wwsEv('DIVOKY_ZAPAD')];
            for (let i = 0; i < 12; i++) deck.push(wwsEv(i % 2 ? 'HELENA_ZONTERO' : 'HRBITOV'));
            gs.wwsDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `WWS5 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `WWS5 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.wwsPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 10, `karty se opravdu odkrývaly (jen ${flipped} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani pod Hřbitovem');
});

// Karta „Divoký západ“ (ta vespod balíčku) je pro bota nejrizikovější: přepisuje podmínku
// výhry na „zůstaň poslední ve hře“, takže přestává platit dělení na strany. Bez větve
// `lastManStanding` v roleHostility (core/beliefs.js) by strana šerifa v koncovce jen lízala
// a odhazovala – spojenec podle role není nepřítel – a hra by nikdy nedoběhla.
// Divoký západ – Roubík: promluvení stojí 1 život, a boti od fáze 9 do chatu opravdu
// mluví (core/botChat.js). Hra jen botů tedy musí doběhnout i tehdy, když si k zásahům
// od spoluhráčů přidávají pokuty za vlastní hlášky – a nikdo se přitom nesmí upovídat
// k smrti (bot na 1 životě pod Roubíkem mlčí). Hlášky se pouštějí ručně: broadcasty jsou
// v buildCtx no-op, takže by se hák `beforeBroadcast` (a s ním flushBotQuips) nespustil.
test('20 her jen botů jede i s balíčkem samých Roubíků (a nikdo se neupovídá k smrti)', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const wwsEv = (key) => {
        const c = wwsCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    let flipped = 0, quips = 0;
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
            const room = { id: 'wws7_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            const deck = [wwsEv('DIVOKY_ZAPAD')];
            for (let i = 0; i < 12; i++) deck.push(wwsEv('ROUBIK'));
            gs.wwsDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            let guard = 0;
            while (!gs.winner && guard++ < 8000) {
                const pa = pendingActor(gs);
                if (!pa || !room.players[pa.idx]?.isBot) break;
                ctx.runBotTickOnce(room);
                ctx.flushBotQuips(room);          // zastupuje hák beforeBroadcast
            }
            quips += Object.keys(room._quipTurn || {}).length;
            assert.ok(gs.winner, `WWS7 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `WWS7 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            // Nikdo nesmí ležet s nevybranou pokutou – ta by se ztratila i s tím, že mluvil.
            assert.ok(!(gs._gagPending || []).length || gs.winner, `WWS7 hra #${k}: pokuta nezůstala viset`);
            if (gs.wwsPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 10, `Roubík se opravdu odkrýval (jen ${flipped} z 20 her)`);
    assert.ok(quips > 0, 'boti se opravdu ozvali (jinak by test Roubík vůbec neprověřil)');
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani pod Roubíkem');
});

test('20 her jen botů jede i s balíčkem samých Divokých západů', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const wwsEv = (key) => {
        const c = wwsCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    let flipped = 0;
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
            const room = { id: 'wws6_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Samé Divoké západy: první Dostavník kartu odkryje a už se nevymění.
            gs.wwsDeck = new Array(13).fill(0).map(() => wwsEv('DIVOKY_ZAPAD'));
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `WWS6 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `WWS6 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.wwsPile.length) {
                flipped++;
                // Pod kartou vyhrává JEDEN hráč, a to jménem – ne strana.
                const alive = gs.players.filter(p => p.health > 0 || p._ghost);
                assert.equal(alive.length, 1, `WWS6 hra #${k}: zůstal jediný živý`);
                assert.equal(gs.winner, `${alive[0].name} vyhrál!`, `WWS6 hra #${k}: výhra je jmenná`);
            }
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 10, `Divoký západ se opravdu odkrýval (jen ${flipped} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani pod Divokým západem');
});
