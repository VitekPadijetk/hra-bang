const { test } = require('node:test');
const assert = require('node:assert/strict');
const installIntroService = require('../server/intro.js');

function mkIo() {
    const sockets = new Map();
    const emits = [];
    const io = {
        sockets: { sockets },
        emit(ev, p) { emits.push({ scope: 'io', ev, payload: p }); },
        to(k) { return { emit(ev, p) { emits.push({ scope: 'to:' + k, ev, payload: p }); } }; },
    };
    function addSocket(id) {
        const s = { id, emit(ev, p) { emits.push({ scope: 'socket:' + id, ev, payload: p }); } };
        sockets.set(id, s);
        return s;
    }
    return { io, addSocket, emits };
}

function mkRoom() {
    return {
        id: 'game1',
        players: [
            { socketId: 's0', playerIdx: 0, name: 'A' },
            { socketId: 's1', playerIdx: 1, name: 'B' },
        ],
        gameState: { players: [{ role: 'Sheriff', charChoices: ['X', 'Y'] }, { role: 'Outlaw', charChoices: ['Z', 'W'] }] },
    };
}

test('installIntroService vystaví intro funkce na ctx', () => {
    const { io } = mkIo();
    const ctx = { io, broadcastRoom() {} };
    installIntroService(ctx);
    for (const fn of ['emitIntro', 'emitIntroRole', 'emitIntroChars', 'runIntroSequence',
                      'introStartCharPhase', 'introStartDeckPhase',
                      'runNextGameIntro', 'introKeepResult', 'introAfterRoles']) {
        assert.equal(typeof ctx[fn], 'function', 'chybí ' + fn);
    }
});

test('emitIntro pošle intro_phase všem hráčům i divákům s myIndex', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1');
    const ctx = { io, broadcastRoom() {} };
    installIntroService(ctx);
    ctx.emitIntro(mkRoom(), { sub: 'init' });
    const p0 = emits.find(e => e.scope === 'socket:s0' && e.ev === 'intro_phase');
    const p1 = emits.find(e => e.scope === 'socket:s1' && e.ev === 'intro_phase');
    const spec = emits.find(e => e.scope === 'to:game1_spectators' && e.ev === 'intro_phase');
    assert.equal(p0.payload.myIndex, 0);
    assert.equal(p1.payload.myIndex, 1);
    assert.equal(p0.payload.sub, 'init');
    assert.equal(spec.payload.myIndex, null);
});

// ── Navazující hra ───────────────────────────────────────────────────────────
const noopGlog = { system() {}, error() {} };

function mkNextGameRoom() {
    // 3 hráči: #0 přeživší (Willy the Kid, 2 životy), #1 a #2 mrtví z minulé hry.
    return {
        id: 'game1',
        players: [
            { socketId: 's0', playerIdx: 0, name: 'A' },
            { socketId: 's1', playerIdx: 1, name: 'B' },
            { socketId: 's2', playerIdx: 2, name: 'C' },
        ],
        gameState: {
            deck: { cards: new Array(80).fill(0) },
            players: [
                { role: 'Sheriff', character: null, _survivorChar: 'Willy the Kid', _survivorHealth: 2, _awaitingKeepChoice: true },
                { role: 'Outlaw', character: null, charChoices: ['Z', 'W'] },
                { role: 'Renegade', character: null, charChoices: ['Q', 'R'] },
            ],
        },
    };
}

test('runNextGameIntro pošle init s přeživšími a balíčkem postav bez jejich karet', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1'); addSocket('s2');
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    const room = mkNextGameRoom();
    ctx.runNextGameIntro(room);

    const init = emits.find(e => e.scope === 'socket:s0' && e.ev === 'intro_phase');
    assert.equal(init.payload.sub, 'init');
    assert.equal(init.payload.nextGame, true);
    assert.equal(init.payload.roleCount, 3);
    assert.equal(init.payload.charCount, 4);          // 2 hráči bez postavy × 2
    assert.equal(init.payload.deckCount, 80);
    assert.deepEqual(init.payload.survivors, [{ idx: 0, char: 'Willy the Kid', health: 2 }]);
    // Rozdávání rolí se zatím NEspustí – čeká se na rozhodnutí přeživších.
    assert.equal(emits.some(e => e.payload?.sub === 'shuffle_roles'), false);
    assert.equal(room._keepPhase, true);
});

test('runNextGameIntro bez přeživších jede rovnou klasickou sekvenci rolí', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1'); addSocket('s2');
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    const room = mkNextGameRoom();
    room.gameState.players[0]._awaitingKeepChoice = false;
    ctx.runNextGameIntro(room);
    assert.equal(emits.some(e => e.payload?.sub === 'shuffle_roles'), true);
    assert.ok(!room._keepPhase);
});

test('introKeepResult rozešle rozhodnutí a zapamatuje si, kdo si postavu nechal', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1'); addSocket('s2');
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    const room = mkNextGameRoom();
    ctx.runNextGameIntro(room);

    // Přeživší si postavu nechal (logic by nastavil character + zrušil _awaitingKeepChoice).
    room.gameState.players[0].character = 'Willy the Kid';
    room.gameState.players[0]._awaitingKeepChoice = false;
    ctx.introKeepResult(room, 0, true);

    const res = emits.filter(e => e.scope === 'socket:s1' && e.payload?.sub === 'keep_result');
    assert.equal(res.length, 1);
    assert.equal(res[0].payload.playerIdx, 0);
    assert.equal(res[0].payload.keep, true);
    assert.ok(room._introKeepers.has(0));
    assert.equal(room._keepPhase, false);
});

test('introStartCharPhase přeskočí hráče, kteří si postavu nechali', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1'); addSocket('s2');
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    const room = mkNextGameRoom();
    room.gameState.players[0].character = 'Willy the Kid';
    room._introKeepers = new Set([0]);

    ctx.introStartCharPhase(room);
    const sh = emits.find(e => e.scope === 'socket:s0' && e.payload?.sub === 'shuffle_chars');
    assert.equal(sh.payload.charCount, 4);   // jen #1 a #2 × 2 karty
});

test('introStartCharPhase v klasické hře rozdá postavy všem (keepers prázdné)', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1'); addSocket('s2');
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    const room = mkNextGameRoom();
    room.gameState.players[0]._awaitingKeepChoice = false;

    ctx.introStartCharPhase(room);
    const sh = emits.find(e => e.scope === 'socket:s0' && e.payload?.sub === 'shuffle_chars');
    assert.equal(sh.payload.charCount, 6);
});

// Míchá se CELÝ balíček postav (základ 16, s Dodge City 31), ne jen tolik karet,
// kolik se rozdá – zbytek pak na klientu odletí ze stolu jako celek.
test('introStartCharPhase zamíchá celý balíček postav, ne jen rozdávané karty', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1'); addSocket('s2');
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    const room = mkNextGameRoom();
    room.gameState.players[0]._awaitingKeepChoice = false;
    room.gameState.options = {};
    room.gameState._characterPool = () => new Array(16).fill('X');

    ctx.introStartCharPhase(room);
    const sh = emits.find(e => e.scope === 'socket:s0' && e.payload?.sub === 'shuffle_chars');
    assert.equal(sh.payload.charCount, 16);
});

test('introStartCharPhase: balíček postav je bez těch, které si přeživší nechali', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1'); addSocket('s2');
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    const room = mkNextGameRoom();
    room.gameState.players[0].character = 'Willy the Kid';
    room.gameState.options = { expansions: { dodge_city: true } };
    room.gameState._characterPool = () => new Array(31).fill('X');
    room._introKeepers = new Set([0]);

    ctx.introStartCharPhase(room);
    const sh = emits.find(e => e.scope === 'socket:s0' && e.payload?.sub === 'shuffle_chars');
    assert.equal(sh.payload.charCount, 30);
});

// 8 hráčů bez rozšíření: 16 postav, 8×2 rozdáno – balíček dojde a nezbude nic, co by
// mělo odletět. Klient na to spoléhá (_introFlyAwayCharDeck).
test('introStartCharPhase: 8 hráčů bez rozšíření vyčerpá balíček postav beze zbytku', () => {
    const { io, addSocket, emits } = mkIo();
    const players = [];
    const gsPlayers = [];
    for (let i = 0; i < 8; i++) {
        addSocket('s' + i);
        players.push({ socketId: 's' + i, playerIdx: i, name: 'P' + i });
        gsPlayers.push({ role: i === 0 ? 'Sheriff' : 'Outlaw', charChoices: ['A', 'B'] });
    }
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    const room = {
        id: 'game1', players,
        gameState: { players: gsPlayers, options: {}, _characterPool: () => new Array(16).fill('X') },
    };
    ctx.introStartCharPhase(room);
    const sh = emits.find(e => e.scope === 'socket:s0' && e.payload?.sub === 'shuffle_chars');
    assert.equal(sh.payload.charCount, 16);   // 8 × 2 = přesně celý balíček
});

test('emitIntroRole pošle roli soukromě jen danému hráči', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1');
    const ctx = { io, broadcastRoom() {} };
    installIntroService(ctx);
    ctx.emitIntroRole(mkRoom(), 1, 'Outlaw');
    const sent = emits.filter(e => e.ev === 'intro_role');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].scope, 'socket:s1');
    assert.equal(sent[0].payload.role, 'Outlaw');
    assert.equal(sent[0].payload.playerIdx, 1);
});

// ── Rozšíření High Noon: intro beat s balíčkem událostí ──────────────────────
// Balíček se zamíchá po zamíchání hracích karet a Pravé poledne se pak zasune vespod.
// Časovače se přeskočí přes fake setTimeout (voláme callbacky hned).
// Časovače s virtuálními hodinami: callbacky běží v pořadí svého času a každý emit
// dostane `t` = čas, kdy odešel. Tím jde ověřit, co jde NARÁZ a co až po čem.
function runWithClock(fn, emits) {
    const realSetTimeout = global.setTimeout;
    let now = 0, seq = 0;
    const q = [];
    const tag = () => { for (const e of emits) if (e.t === undefined) e.t = now; };
    global.setTimeout = (cb, ms) => { q.push({ at: now + (ms || 0), seq: seq++, cb }); return 0; };
    try {
        fn(); tag();
        while (q.length) {
            q.sort((a, b) => a.at - b.at || a.seq - b.seq);
            const it = q.shift();
            now = it.at; it.cb(); tag();
        }
    } finally { global.setTimeout = realSetTimeout; }
}
const introAt = (emits, sub) => emits.find(e => e.scope === 'socket:s0' && e.ev === 'intro_phase' && e.payload.sub === sub);

function runWithInstantTimers(fn) {
    const realSetTimeout = global.setTimeout;
    let depth = 0;
    global.setTimeout = (cb, ms) => { if (depth++ < 200) cb(); depth--; return 0; };
    try { fn(); } finally { global.setTimeout = realSetTimeout; }
}

test('introStartDeckPhase se zapnutým High Noon zamíchá balíček událostí a zasune Pravé poledne', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1');
    const room = mkRoom();
    room.gameState = {
        players: [{ role: 'Sheriff', hand: [], _baseHealth: 4 }, { role: 'Outlaw', hand: [], _baseHealth: 4 }],
        deck: { cards: [] },
        eventDeck: new Array(13).fill(0).map((_, i) => ({ id: 300 + i })),
    };
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    runWithClock(() => ctx.introStartDeckPhase(room), emits);

    const subs = emits.filter(e => e.scope === 'socket:s0' && e.ev === 'intro_phase').map(e => e.payload.sub);
    assert.ok(subs.includes('highnoon_top'), 'chybí sejmutí vrchní karty (Pravé poledne)');
    assert.ok(subs.includes('shuffle_highnoon'), 'chybí míchání balíčku událostí');
    assert.ok(subs.includes('highnoon_bottom'), 'chybí zasunutí Pravého poledne');
    // Hrací balíček jde jako první zpráva (uklízí sprity), ale ve STEJNÝ okamžik.
    assert.ok(subs.indexOf('shuffle_deck') < subs.indexOf('highnoon_top'), 'nejdřív hrací balíček');
    assert.equal(introAt(emits, 'highnoon_top').t, introAt(emits, 'shuffle_deck').t, 'míchá se naráz s hracím balíčkem');
    // Pořadí beatů: kompletní balíček → sejmutí vrchní → míchání zbytku → vespod.
    assert.ok(subs.indexOf('highnoon_top') < subs.indexOf('shuffle_highnoon'), 'nejdřív se ukáže vrchní karta');
    assert.ok(subs.indexOf('shuffle_highnoon') < subs.indexOf('highnoon_bottom'), 'míchá se před zasunutím');
    assert.ok(subs.indexOf('highnoon_bottom') < subs.indexOf('deal_cards'), 'rozdává se až potom');
    // Oba beaty nesou PLNÝ počet karet – klient si sám odečte odloženou kartu.
    const top = emits.find(e => e.ev === 'intro_phase' && e.payload.sub === 'highnoon_top');
    assert.equal(top.payload.hnCount, 13);
    const hn = emits.find(e => e.ev === 'intro_phase' && e.payload.sub === 'shuffle_highnoon');
    assert.equal(hn.payload.hnCount, 13);
});

test('introStartDeckPhase míchá všechny tři balíčky událostí naráz', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1');
    const room = mkRoom();
    room.gameState = {
        players: [{ role: 'Sheriff', hand: [], _baseHealth: 4 }, { role: 'Outlaw', hand: [], _baseHealth: 4 }],
        deck: { cards: [] },
        eventDeck: new Array(15).fill(0).map((_, i) => ({ id: 300 + i })),
        ffDeck: new Array(15).fill(0).map((_, i) => ({ id: 400 + i })),
        wwsDeck: new Array(10).fill(0).map((_, i) => ({ id: 500 + i })),
    };
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    runWithClock(() => ctx.introStartDeckPhase(room), emits);

    const subs = emits.filter(e => e.scope === 'socket:s0' && e.ev === 'intro_phase').map(e => e.payload.sub);
    ['wws_top', 'shuffle_wws', 'wws_bottom'].forEach(sub =>
        assert.ok(subs.includes(sub), `chybí beat ${sub}`));
    // Všechny tři trojice beatů jdou souběžně a s hracím balíčkem (dřív za sebou, >20 s).
    const t0 = introAt(emits, 'shuffle_deck').t;
    ['highnoon_top', 'fistful_top', 'wws_top'].forEach(sub =>
        assert.equal(introAt(emits, sub).t, t0, `${sub} naráz s hracím balíčkem`));
    assert.equal(introAt(emits, 'shuffle_fistful').t, introAt(emits, 'shuffle_highnoon').t);
    assert.equal(introAt(emits, 'shuffle_wws').t, introAt(emits, 'shuffle_highnoon').t);
    assert.ok(subs.indexOf('wws_top') < subs.indexOf('shuffle_wws'));
    assert.ok(subs.indexOf('shuffle_wws') < subs.indexOf('wws_bottom'));
    // Rozdává se až po posledním zasunutí (u každého balíčku i jeho míchání doběhne).
    const deal = introAt(emits, 'deal_cards').t;
    ['highnoon_bottom', 'fistful_bottom', 'wws_bottom'].forEach(sub =>
        assert.ok(introAt(emits, sub).t < deal, `${sub} před rozdáváním`));
    assert.ok(deal - t0 < 9000, `fáze míchání trvá ${deal - t0} ms`);
    // Beaty nesou PLNÝ počet karet – klient si sám odečte odloženou kartu.
    const top = emits.find(e => e.ev === 'intro_phase' && e.payload.sub === 'wws_top');
    assert.equal(top.payload.wwsCount, 10);
});

test('introStartDeckPhase rozdává s rozestupem, který posílá klientovi', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1');
    const room = mkRoom();
    room.gameState = {
        players: [{ role: 'Sheriff', hand: [], _baseHealth: 4 }, { role: 'Outlaw', hand: [], _baseHealth: 3 }],
        deck: { cards: [] },
    };
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    runWithClock(() => ctx.introStartDeckPhase(room), emits);
    const deals = emits.filter(e => e.scope === 'socket:s0' && e.ev === 'intro_phase' && e.payload.sub === 'deal_cards_to');
    assert.equal(deals.length, 2);
    const gap = deals[0].payload.gap;
    assert.ok(gap > 0 && gap < 200, 'rozdává se svižněji než dřív (200 ms na kartu)');
    // Druhý hráč dostává až po kartách prvního (4 karty × rozestup + pauza).
    assert.ok(deals[1].t - deals[0].t >= 4 * gap);
    // Konec intra až po doletu poslední karty (klient: (n-1)*gap + 320 ms let + přesun balíčku).
    const done = introAt(emits, 'done');
    assert.ok(done.t - deals[1].t >= 2 * gap + 320 + 350 + 600);
});

test('introStartDeckPhase bez rozšíření beat s událostmi vůbec nepošle', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1');
    const room = mkRoom();
    room.gameState = {
        players: [{ role: 'Sheriff', hand: [], _baseHealth: 4 }, { role: 'Outlaw', hand: [], _baseHealth: 4 }],
        deck: { cards: [] },
        eventDeck: [],
    };
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    runWithInstantTimers(() => ctx.introStartDeckPhase(room));
    const subs = emits.filter(e => e.ev === 'intro_phase').map(e => e.payload.sub);
    assert.ok(!subs.includes('highnoon_top'));
    assert.ok(!subs.includes('shuffle_highnoon'));
    assert.ok(!subs.includes('wws_top'));
    assert.ok(!subs.includes('shuffle_gear'));
    assert.ok(subs.includes('deal_cards'));
});

test('introStartDeckPhase se Zlatou horečkou zamíchá balíček vybavení naráz s hracími kartami', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1');
    const room = mkRoom();
    room.gameState = {
        players: [{ role: 'Sheriff', hand: [], _baseHealth: 4 }, { role: 'Outlaw', hand: [], _baseHealth: 4 }],
        deck: { cards: [] },
        eventDeck: new Array(13).fill(0).map((_, i) => ({ id: 300 + i })),
        // Obchod (gearRow) na stole neleží – míchá se jen to, co pak ukazuje deska.
        gearDeck: new Array(9).fill(0).map((_, i) => ({ id: 6000 + i })),
        gearRow: [{ id: 6100 }, { id: 6101 }, { id: 6102 }],
        gearPile: [],
    };
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    runWithClock(() => ctx.introStartDeckPhase(room), emits);

    const subs = emits.filter(e => e.scope === 'socket:s0' && e.ev === 'intro_phase').map(e => e.payload.sub);
    assert.ok(subs.includes('shuffle_gear'), 'chybí míchání balíčku vybavení');
    assert.ok(subs.indexOf('shuffle_deck') < subs.indexOf('shuffle_gear'), 'nejdřív hrací balíček');
    assert.equal(introAt(emits, 'shuffle_gear').t, introAt(emits, 'shuffle_deck').t, 'vybavení se míchá naráz s hracím balíčkem');
    assert.ok(subs.indexOf('shuffle_gear') < subs.indexOf('deal_cards'), 'rozdává se až potom');
    const gear = emits.find(e => e.ev === 'intro_phase' && e.payload.sub === 'shuffle_gear');
    assert.equal(gear.payload.gearCount, 9);
});

test('introStartDeckPhase s Velkou vlakovou loupeží zamíchá stanice a vagony a rozdá trať i vlak', () => {
    const { gtrLayoutTimes } = require('../core/trainAnim.js');
    const { io, addSocket, emits } = mkIo();
    addSocket('s0'); addSocket('s1');
    const room = mkRoom();
    room.gameState = {
        players: [{ role: 'Sheriff', hand: [], _baseHealth: 4 }, { role: 'Outlaw', hand: [], _baseHealth: 4 }],
        deck: { cards: [], railcars: new Array(13).fill(0).map((_, i) => ({ id: 1103 + i })) },
        gtrStations: [{ key: 'a' }, { key: 'b' }],
        gtrStationPile: new Array(11).fill(0).map((_, i) => ({ key: 'p' + i })),
        gtrTrain: { pos: 1, loco: 'LELAND', cars: [{ id: 1100 }, { id: 1101 }, { id: 1102 }] },
    };
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    runWithClock(() => ctx.introStartDeckPhase(room), emits);
    assert.equal(introAt(emits, 'shuffle_gtr_st').payload.gtrStCount, 13);
    assert.equal(introAt(emits, 'shuffle_gtr_cars').payload.gtrCarCount, 16);
    const lay = introAt(emits, 'gtr_layout');
    assert.ok(introAt(emits, 'shuffle_gtr_cars').t < lay.t, 'rozdává se až po zamíchání');
    assert.deepEqual(lay.payload.stations, ['a', 'b']);
    assert.deepEqual(lay.payload.cars, [1100, 1101, 1102]);
    assert.equal(lay.payload.loco, 'LELAND');
    assert.ok(!JSON.stringify(lay.payload).includes('p0'), 'pořadí balíčku stanic neuteče');
    assert.ok(introAt(emits, 'done').t >= lay.t + gtrLayoutTimes(2, 3).total, 'intro počká na dosednutí vlaku');
});

// ── Hra pro 3 (Město duchů): role jsou veřejné už během intra ────────────────
// Role smí jít do BROADCASTU jen ve hře pro 3; u ostatních počtů je tajná a chodí
// výhradně soukromým intro_role svému hráči.
function mkRoom3p(mode3p) {
    return {
        id: 'game3',
        players: [
            { socketId: 's0', playerIdx: 0, name: 'A' },
            { socketId: 's1', playerIdx: 1, name: 'B' },
            { socketId: 's2', playerIdx: 2, name: 'C' },
        ],
        gameState: {
            mode3p,
            players: [{ role: 'Deputy' }, { role: 'Outlaw' }, { role: 'Renegade' }],
            deck: { cards: [] },
        },
    };
}

function rolesInBroadcast(mode3p) {
    const { io, addSocket, emits } = mkIo();
    ['s0', 's1', 's2'].forEach(addSocket);
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    installIntroService(ctx);
    const room = mkRoom3p(mode3p);
    const origTimeout = global.setTimeout;
    global.setTimeout = (fn) => { fn(); return 0; };   // sekvence proběhne synchronně
    try { ctx.runIntroSequence(room); } finally { global.setTimeout = origTimeout; }
    return emits.filter(e => e.scope === 'socket:s0' && e.ev === 'intro_phase' &&
                             e.payload.sub === 'role_card_fly');
}

test('runIntroSequence pro 3 hráče posílá roli i v broadcastu (role jsou odkryté)', () => {
    const flies = rolesInBroadcast(true);
    assert.equal(flies.length, 3);
    assert.deepEqual(flies.map(e => e.payload.role).sort(),
        ['Deputy', 'Outlaw', 'Renegade']);
});

test('runIntroSequence mimo hru pro 3 roli v broadcastu NEposílá (je tajná)', () => {
    const flies = rolesInBroadcast(false);
    assert.equal(flies.length, 3);
    assert.ok(flies.every(e => e.payload.role === undefined),
        'role unikla do broadcastu: ' + JSON.stringify(flies.map(e => e.payload)));
});

// ── Uzavření fáze rolí čeká na dorozdání ───────────────────────────────
// Boti potvrzují roli hned, jak vznikne _introRoleConfirmed (tick po intro emitu) –
// u stolu jen botů je tedy „potvrzeno všemi“ dřív, než první karta role vzlétne.
// Míchání postav se pak rozjelo přes rozdávání rolí.
function mkClock() {
    const orig = global.setTimeout;
    let now = 0, seq = 0;
    const q = [];
    global.setTimeout = (fn, ms = 0) => { q.push({ at: now + ms, seq: seq++, fn }); return 0; };
    return {
        runAll() {
            while (q.length) {
                q.sort((a, b) => a.at - b.at || a.seq - b.seq);
                const t = q.shift();
                now = t.at;
                t.fn();
            }
        },
        restore() { global.setTimeout = orig; },
    };
}

test('fáze rolí se neuzavře, dokud se rozdává (stůl jen botů)', () => {
    const { io, addSocket, emits } = mkIo();
    ['s0', 's1', 's2'].forEach(addSocket);
    const room = mkRoom3p(false);
    const ctx = { io, broadcastRoom() {}, glog: noopGlog };
    // Driver botů: jakmile Set vznikne, všechna sedadla roli hned potvrdí.
    ctx.afterIntroEmit = () => {
        if (!room._introRoleConfirmed) return;
        room.players.forEach(rp => room._introRoleConfirmed.add(rp.playerIdx));
        ctx.closeRolePhase(room);
    };
    installIntroService(ctx);
    const clock = mkClock();
    try { ctx.runIntroSequence(room); clock.runAll(); } finally { clock.restore(); }
    const subs = emits.filter(e => e.scope === 'socket:s0' && e.ev === 'intro_phase')
                      .map(e => e.payload.sub);
    const lastFly = subs.lastIndexOf('role_card_fly');
    const chars = subs.indexOf('shuffle_chars');
    assert.equal(subs.filter(x => x === 'role_card_fly').length, 3, 'rozdat se musí všechny tři role');
    assert.ok(chars > lastFly, 'míchání postav začalo během rozdávání rolí: ' + subs.join(', '));
});
