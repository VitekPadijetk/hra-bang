// Zátěž „hra jen botů": balíček samých X pro rizikové karty A Fistful of Cards a High Noonu.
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
const { buildCtx, pumpToWinner } = require('./_botHarness.js');

before(() => { console.log = () => {}; console.warn = () => {}; });

// Cílená zátěž na fázi 2 Fistfulu: v balíčku jsou JEN Léčka, Laso a Soudce, takže platí
// po celou partii. Právě tady hrozí, že bot bude posílat akci, kterou server odmítne
// (aktivace zelené karty nebo obrana zelenou Vedle! pod Lasem, vyložení modré pod
// Soudcem) – stav se nezmění, bot pošle totéž znovu a hra se zastaví.
test('20 her jen botů jede i s balíčkem samých Léček/Las/Soudců', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const ffEv = (key) => {
        const c = fistfulCardData.find(x => x.key === key);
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
            const opts = { expansions: { dodge_city: true, high_noon: false, fistful: true } };
            const room = { id: 'ff2_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → karta „vespod" zůstává na indexu 0.
            const deck = [ffEv('FISTFUL_OF_CARDS')];
            for (let i = 0; i < 12; i++) deck.push(ffEv(['LECKA', 'LASO', 'SOUDCE'][i % 3]));
            gs.ffDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `FF2 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `FF2 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.ffPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 15, `události se opravdu odkrývaly (jen ${flipped} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani u Léčky/Lasa/Soudce');
});

// Cílená zátěž na fázi 3 Fistfulu: v balíčku jsou JEN Pálenka a Právo západu. Právo
// západu je nejrizikovější karta rozšíření – server odmítá ukončit tah, dokud hráč
// nezahraje odkrytou kartu, takže každý rozchod mezi lawForcedCard (tryEndTurn) a botem
// znamená nekonečné posílání end_turn. Běží spolu se Želízky z High Noonu, které do
// hratelnosti karet mluví taky.
test('20 her jen botů jede i s balíčkem samých Pálenek a Práv západu', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const ffEv = (key) => {
        const c = fistfulCardData.find(x => x.key === key);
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
            const opts = { expansions: { dodge_city: true, high_noon: true, fistful: true },
                           highNoonExtra: true };
            const room = { id: 'ff3_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → karta „vespod" zůstává na indexu 0.
            const deck = [ffEv('FISTFUL_OF_CARDS')];
            for (let i = 0; i < 12; i++) deck.push(ffEv(i % 2 ? 'PALENKA' : 'PRAVO_ZAPADU'));
            gs.ffDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `FF3 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `FF3 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.ffPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 15, `události se opravdu odkrývaly (jen ${flipped} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani u Pálenky/Práva západu');
});

// Cílená zátěž na fázi 4 Fistfulu: v balíčku jsou JEN Peyote a Ranč. Obě přidávají novou
// fázi mezi lízání a hraní (PEYOTE, RANCH) – kdyby pro ně policy neměla větev, bot by
// nevrátil žádnou akci a hra jen botů by se zastavila. Peyote navíc umí natáhnout fázi
// lízání na libovolně mnoho karet, takže test hlídá i to, že hra nezdegeneruje do délky.
test('20 her jen botů jede i s balíčkem samých Peyote a Rančů', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const ffEv = (key) => {
        const c = fistfulCardData.find(x => x.key === key);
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
            const opts = { expansions: { dodge_city: true, high_noon: true, fistful: true },
                           highNoonExtra: true };
            const room = { id: 'ff4_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → karta „vespod“ zůstává na indexu 0.
            const deck = [ffEv('FISTFUL_OF_CARDS')];
            for (let i = 0; i < 12; i++) deck.push(ffEv(i % 2 ? 'PEYOTE' : 'RANC'));
            gs.ffDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `FF4 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `FF4 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.ffPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 15, `události se opravdu odkrývaly (jen ${flipped} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani u Peyote/Ranče');
});

// Cílená zátěž na fázi 5 Fistfulu: v balíčku je JEN Opuštěný důl. Prohodí dobírací
// balíček s odhozem pro úplně všechno (lízání, kontrolní sejmutí, hokynářství, odměny,
// pozůstalost vyřazeného), takže se tady projeví každá cesta, která si na hromádku sáhla
// mimo trychtýř draw()/discard(). Hlídá se i to, že se hra na došlém odhozu nezasekne:
// důl se má sám vypnout a dohrát klasicky.
test('20 her jen botů jede i s balíčkem samých Opuštěných dolů', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const ffEv = (key) => {
        const c = fistfulCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    let flipped = 0, mined = 0;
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
            const room = { id: 'ff5_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → karta „vespod" zůstává na indexu 0.
            const deck = [ffEv('FISTFUL_OF_CARDS')];
            for (let i = 0; i < 12; i++) deck.push(ffEv('OPUSTENY_DUL'));
            gs.ffDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `FF5 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `FF5 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.ffPile.length) flipped++;
            if (gs.ffPile.some(c => c.key === 'OPUSTENY_DUL')) mined++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 15, `události se opravdu odkrývaly (jen ${flipped} z 20 her)`);
    assert.ok(mined >= 15, `Opuštěný důl se opravdu hrál (jen ${mined} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani u Opuštěného dolu');
});

// Cílená zátěž na fázi 6 Fistfulu: v balíčku jsou JEN Pokrevní bratři, Mrtvý muž
// a Fistful of Cards. Všechny tři sahají do startu tahu: Pokrevní bratři přidávají
// novou fázi (BLOOD_BROTHERS – bez větve v policy by se hra zastavila), Fistful of
// Cards posílá sérii zásahů bez útočníka (každý přes RESPOND, mezi nimi fronta
// odložených akcí) a Mrtvý muž vrací vyřazeného hráče zpátky do pořadí tahů.
test('20 her jen botů jede i s balíčkem samých Pokrevních bratrů/Mrtvých mužů', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const ffEv = (key) => {
        const c = fistfulCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    let flipped = 0, returned = 0;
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
            const room = { id: 'ff6_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → karta „vespod" zůstává na indexu 0.
            const deck = [ffEv('FISTFUL_OF_CARDS')];
            for (let i = 0; i < 12; i++) deck.push(ffEv(['POKREVNI_BRATRI', 'MRTVY_MUZ', 'FISTFUL_OF_CARDS'][i % 3]));
            gs.ffDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `FF6 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `FF6 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.ffPile.length) flipped++;
            if (gs._deadManUsed) returned++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 15, `události se opravdu odkrývaly (jen ${flipped} z 20 her)`);
    assert.ok(returned >= 5, `Mrtvý muž se opravdu vracel (jen ${returned} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani u fáze 6');
});

test('20 her jen botů s High Noon + Dodge City zároveň vždy doběhne', () => {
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
            const opts = { expansions: { dodge_city: true, high_noon: true }, highNoonExtra: false };
            const room = { id: 'both' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `HN+DC hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 6000, `HN+DC hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani s oběma rozšířeními');
});

// Cílená zátěž na fázi 7 Fistfulu: v balíčku jsou JEN Ruská ruleta a Vendeta. Obě sahají
// mimo běžný tah – ruleta má vlastní fázi mimo pořadí (chybějící větev bota = zaseknutá
// hra) a Vendeta vrací TÉHOŽ hráče do dalšího tahu, takže se snadno rozejde krokovač
// startu tahu. Běží spolu s High Noonem, jehož Město duchů i Zlatá horečka do pořadí
// tahů mluví taky.
test('20 her jen botů jede i s balíčkem samých Ruských ruletí a Vendet', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const ffEv = (key) => {
        const c = fistfulCardData.find(x => x.key === key);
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
            const opts = { expansions: { dodge_city: true, high_noon: true, fistful: true },
                           highNoonExtra: true };
            const room = { id: 'ff7_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → karta „vespod" zůstává na indexu 0.
            const deck = [ffEv('FISTFUL_OF_CARDS')];
            for (let i = 0; i < 12; i++) deck.push(ffEv(i % 2 ? 'RUSKA_RULETA' : 'VENDETA'));
            gs.ffDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `FF7 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `FF7 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.ffPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 15, `události se opravdu odkrývaly (jen ${flipped} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani u fáze 7');
});

// Cílená zátěž na fázi 8 Fistfulu: v balíčku jsou JEN Odstřelovač a Odražená střela.
// Obě mění, co smí bot s kartou Bang! udělat – Odstřelovač jde přes fázi DISCARD_ANOTHER
// (cenou MUSÍ být druhá karta Bang!, jinak server klik ignoruje) a Odražená střela dělá
// z karty Bang! hratelnou kartu i s vyčerpaným limitem, což je přesně to, na čem se
// klient/bot a server můžou rozejít = zaseknutá hra.
test('20 her jen botů jede i s balíčkem samých Odstřelovačů a Odražených střel', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const ffEv = (key) => {
        const c = fistfulCardData.find(x => x.key === key);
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
            const opts = { expansions: { dodge_city: true, high_noon: true, fistful: true },
                           highNoonExtra: true };
            const room = { id: 'ff8_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → karta „vespod" zůstává na indexu 0.
            const deck = [ffEv('FISTFUL_OF_CARDS')];
            for (let i = 0; i < 12; i++) deck.push(ffEv(i % 2 ? 'ODSTRELOVAC' : 'ODRAZENA_STRELA'));
            gs.ffDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `FF8 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `FF8 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            if (gs.ffPile.length) flipped++;
        }
    } finally { ctx.glog.system = origSystem; }
    assert.ok(flipped >= 15, `události se opravdu odkrývaly (jen ${flipped} z 20 her)`);
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani u fáze 8');
});

// Cílená zátěž na etapu 3: balíček událostí obsahuje JEN Daltonové / Kocovinu /
// Zlatou horečku (vespod Pravé poledne), takže se všechny tři odehrají v každé hře.
// Náhodný balíček je pustí jen občas – tady se hlídá, že ani jedna nezasekne bota
// (Daltonové vybírají kartu za KAŽDÉHO hráče, Kocovina ruší schopnosti, Zlatá horečka
// obrací směr hry, tedy i podmínku „tah se posouvá").
test('20 her jen botů jede i s balíčkem samých Daltonů/Kocovin/Zlatých horeček', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const KEYS = ['DALTONOVE', 'KOCOVINA', 'ZLATA_HORECKA'];
    const ev = (key) => {
        const c = highNoonCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    try {
        for (let k = 0; k < 20; k++) {
            const n = 3 + (k % 6);
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = dodgeCityCardData;
            gs.highNoonCardData = highNoonCardData;
            const opts = { expansions: { dodge_city: true, high_noon: true } };
            const room = { id: 'hn3_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → Pravé poledne musí zůstat na indexu 0.
            const deck = [ev('PRAVE_POLEDNE')];
            for (let i = 0; i < 12; i++) deck.push(ev(KEYS[(i + k) % 3]));
            gs.eventDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `HN3 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `HN3 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani u Daltonů/Kocoviny/Zlaté horečky');
});

// Cílená zátěž na etapu 4: v balíčku je JEN Město duchů (vespod Pravé poledne), takže
// se vyřazení hráči vracejí do hry po celý zbytek partie. Hlídá se, že hra pořád dojde
// k vítězi – duch má 0 životů, nemůže umřít a na konci tahu ze hry zase odchází, takže
// právě tady hrozí, že se tah přestane posouvat nebo že se výhra nikdy nevyhodnotí.
test('20 her jen botů jede i s balíčkem samých Měst duchů', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const ev = (key) => {
        const c = highNoonCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    try {
        for (let k = 0; k < 20; k++) {
            const n = 3 + (k % 6);
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = dodgeCityCardData;
            gs.highNoonCardData = highNoonCardData;
            const opts = { expansions: { dodge_city: k % 2 === 0, high_noon: true } };
            const room = { id: 'hn4_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → Pravé poledne musí zůstat na indexu 0.
            const deck = [ev('PRAVE_POLEDNE')];
            for (let i = 0; i < 12; i++) deck.push(ev('MESTO_DUCHU'));
            gs.eventDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `HN4 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `HN4 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
            // Duch smí zůstat označený jen tehdy, když hra skončila přímo v jeho tahu.
            const ghosts = gs.players.filter(p => p._ghost);
            assert.ok(ghosts.length === 0 || (ghosts.length === 1 && gs.players[gs.currentPlayerIndex]._ghost),
                `HN4 hra #${k}: po hře nezůstal viset duch mimo svůj tah`);
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani u Města duchů');
});

// Cílená zátěž na etapu 5: balíček obsahuje JEN přibalené karty (Želízka / Nová
// identita), takže se obě odehrají v každé hře. Želízka omezují, co smí bot zahrát
// (musí mu vždy zbýt legální akce = ukončit tah), Nová identita přidává rozhodovací
// fázi na začátku tahu – obojí je typický kandidát na zaseknutí hry jen botů.
test('20 her jen botů jede i s balíčkem samých Želízek/Nových identit', () => {
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const KEYS = ['ZELIZKA', 'NOVA_IDENTITA'];
    const ev = (key) => {
        const c = highNoonCardData.find(x => x.key === key);
        return { id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null };
    };
    try {
        for (let k = 0; k < 20; k++) {
            const n = 3 + (k % 6);
            const gs = new GameState();
            gs.cardData = cardData;
            gs.dodgeCityCardData = dodgeCityCardData;
            gs.highNoonCardData = highNoonCardData;
            const opts = { expansions: { dodge_city: k % 2 === 0, high_noon: true }, highNoonExtra: true };
            const room = { id: 'hn5_' + k, players: [], gameState: gs, maxPlayers: n, options: opts };
            ctx.rooms.set(room.id, room);
            gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
            // Líže se pop() z konce → Pravé poledne musí zůstat na indexu 0.
            const deck = [ev('PRAVE_POLEDNE')];
            for (let i = 0; i < 12; i++) deck.push(ev(KEYS[(i + k) % 2]));
            gs.eventDeck = deck;
            gs.players.forEach(p => ctx.createBot(room, p.name));
            const guard = pumpToWinner(ctx, room);
            assert.ok(gs.winner, `HN5 hra #${k} (${n}p) doběhla (guard=${guard}, phase=${gs.phase})`);
            assert.ok(guard < 8000, `HN5 hra #${k} (${n}p) nebyla patologicky dlouhá (guard=${guard})`);
        }
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci ani u Želízek/Nové identity');
});
