const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { GameState } = require('../logic.js');
const installAnimService = require('../server/anim.js');
const installLifecycle = require('../server/lifecycle.js');

const cardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.json', 'utf8'));

before(() => { console.log = () => {}; });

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

// ── anim ────────────────────────────────────────────────────────────────────
test('emitAnim pošle card_animation hráčům i divákům', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0');
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    const room = { id: 'g1', players: [{ socketId: 's0' }] };
    ctx.emitAnim(room, { type: 'draw', playerIdx: 0 });
    assert.ok(emits.some(e => e.scope === 'socket:s0' && e.ev === 'card_animation'));
    assert.ok(emits.some(e => e.scope === 'to:g1_spectators' && e.ev === 'card_animation'));
});

test('emitDeathAnim: bez Vulture Sama pošle player_death_discard', () => {
    const { io, emits } = mkIo();
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    const gs = { players: [{ character: 'Bart Cassidy', health: 0 }, { character: 'Willy the Kid', health: 4 }],
        _deathAnimData: { 0: { blue: [], weapon: null, hand: [] } } };
    ctx.emitDeathAnim({ id: 'g1', players: [] }, gs, 0);
    const a = emits.find(e => e.ev === 'card_animation');
    assert.equal(a.payload.type, 'player_death_discard');
});

test('emitDeathAnim: bez dat (už odeslané) neemituje nic – žádný falešný Colt fade-out', () => {
    const { io, emits } = mkIo();
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    const gs = { players: [{ character: 'Bart Cassidy', health: 0 }, { character: 'Willy the Kid', health: 4 }] };
    ctx.emitDeathAnim({ id: 'g1', players: [] }, gs, 0);
    assert.equal(emits.find(e => e.ev === 'card_animation'), undefined);
});

test('emitDeathAnim: s živým Vulture Samem pošle vulture_sam_steal', () => {
    const { io, emits } = mkIo();
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    const gs = { players: [{ character: 'Bart Cassidy', health: 0 }, { character: 'Vulture Sam', health: 3 }],
        _deathAnimData: { 0: { blue: [], weapon: null, hand: [] } } };
    ctx.emitDeathAnim({ id: 'g1', players: [] }, gs, 0);
    const a = emits.find(e => e.ev === 'card_animation');
    assert.equal(a.payload.type, 'vulture_sam_steal');
    assert.equal(a.payload.toPlayerIdx, 1);
});

test('emitDeathAnim nastaví _deathBlockUntil na délku celé cinematiky (boti čekají)', () => {
    const { io } = mkIo();
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    const { deathSequenceMs } = require('../core/deathAnim.js');
    const gs = { players: [{ character: 'Bart Cassidy', health: 0 }, { character: 'Willy the Kid', health: 4 }],
        _deathAnimData: { 0: { blue: [{ id: 1 }], weapon: { id: 2 }, hand: [{ id: 3 }, { id: 4 }] } } };
    const room = { id: 'g1', players: [] };
    const t0 = Date.now();
    ctx.emitDeathAnim(room, gs, 0);
    // 1 modrá + zbraň/Colt (vždy jedna položka) + 2 z ruky = 4 karty
    const want = deathSequenceMs(4);
    assert.ok(room._deathBlockUntil >= t0 + want, 'bot nesmí hrát dřív, než cinematika doběhne');
    assert.ok(room._deathBlockUntil <= Date.now() + want);
});

// Zlatá horečka: vybavení mrtvého letí v cinematice pod balíček vybavení – i když karty
// sebere Vulture Sam. Počítá se do délky sekvence (klient počítá stejně, _animDurationMs).
test('emitDeathAnim: vybavení jde v payloadu a prodlouží cinematiku', () => {
    const { io, emits } = mkIo();
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    const { deathSequenceMs } = require('../core/deathAnim.js');
    const gear = [{ id: 6000, effect: 'ZH_PODKOVA' }, { id: 6001, effect: 'ZH_BOTY' }];
    const gs = { players: [{ character: 'Bart Cassidy', health: 0 }, { character: 'Vulture Sam', health: 3 }],
        _deathAnimData: { 0: { blue: [], weapon: null, hand: [{ id: 3 }], gear } } };
    const room = { id: 'g1', players: [] };
    const t0 = Date.now();
    ctx.emitDeathAnim(room, gs, 0);
    const a = emits.find(e => e.ev === 'card_animation');
    assert.equal(a.payload.type, 'vulture_sam_steal');
    assert.deepEqual(a.payload.gear, gear);
    // Colt + 1 z ruky + 2 vybavení = 4 položky
    assert.ok(room._deathBlockUntil >= t0 + deathSequenceMs(4));
});

test('emitDeathAnim při dělení mezi víc Vulture Samů pošle vybavení zvlášť', () => {
    const { io, emits } = mkIo();
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    const gear = [{ id: 6000, effect: 'ZH_PODKOVA' }];
    const gs = { players: [{ character: 'Bart Cassidy', health: 0 }, { character: 'Vulture Sam', health: 3 }],
        pendingVultureSplit: { deadIdx: 0 },
        _deathAnimData: { 0: { blue: [], weapon: null, hand: [{ id: 3 }], gear } } };
    ctx.emitDeathAnim({ id: 'g1', players: [] }, gs, 0);
    const types = emits.filter(e => e.ev === 'card_animation' && e.scope === 'to:g1_spectators')
        .map(e => e.payload.type);
    assert.deepEqual(types, ['vulture_split_death', 'sheriff_penalty_discard']);
    const pen = emits.find(e => e.ev === 'card_animation' && e.payload.type === 'sheriff_penalty_discard');
    assert.deepEqual(pen.payload.gear, gear);
    assert.deepEqual(pen.payload.hand, [], 'karty z ruky si rozeberou Samové');
});

test('odchod ducha / stínu: vybavení jde do animace odchodu (beforeBroadcast)', () => {
    const { io, emits } = mkIo();
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    const gear = [{ id: 6000, effect: 'ZH_PODKOVA' }];
    const room = { id: 'g1', players: [], gameState: { players: [{}, {}],
        _ghostLeaveAnim: { playerIdx: 1, toIdx: 0, blue: [{ id: 5 }], weapon: null, hand: [], gear } } };
    ctx.beforeBroadcast(room);
    const anims = emits.filter(e => e.ev === 'card_animation' && e.scope === 'to:g1_spectators')
        .map(e => e.payload);
    // Vybavení pod balíček (Sam ho nedostává), modrá karta k Samovi.
    assert.equal(anims[0].type, 'sheriff_penalty_discard');
    assert.deepEqual(anims[0].gear, gear);
    assert.ok(anims.some(a => a.type === 'ragtime_steal' && a.attackerIdx === 0));
});

// Hlášení 2026-10-25T05-51-37-094Z_game2: koupená karta vyletí z balíčku vybavení a se
// přetočením dosedne na místo před hráčem. Kam, se pozná z výsledku pravidel.
test('emitGearAcquire: černé vybavení letí před majitele, hnědé pod balíček, Wanted čeká na cíl', () => {
    const { io, emits } = mkIo();
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    const { gearAcquireMs } = require('../core/goldRushAnim.js');
    const black = { id: 6000, effect: 'ZH_PODKOVA' };
    const brown = { id: 6001, effect: 'ZH_PANAK' };
    const wanted = { id: 6002, effect: 'ZH_WANTED' };
    const gs = { players: [{ gear: [{ id: 5999 }, black] }, { gear: [] }] };
    const room = { id: 'g1', players: [] };
    const anims = () => emits.filter(e => e.ev === 'card_animation' && e.scope === 'to:g1_spectators')
        .map(e => e.payload);

    const t0 = Date.now();
    ctx.emitGearAcquire(room, gs, 0, black);
    assert.deepEqual(anims()[0], { type: 'gear_acquire', playerIdx: 0, to: 'gear',
        card: { id: 6000, effect: 'ZH_PODKOVA' }, toIdx: 0, slot: 1 });
    assert.ok(room._revealBlockUntil >= t0 + gearAcquireMs('gear'), 'boti počkají na dolet');

    ctx.emitGearAcquire(room, gs, 0, brown);
    assert.equal(anims()[1].to, 'under');
    assert.equal(anims()[1].toIdx, 0);

    // Wanted s vybraným cílem (leží před hráčem 1) letí k němu.
    gs.pendingGearTarget = { playerIdx: 0, card: wanted };
    ctx.emitGearAcquire(room, gs, 0, wanted);
    assert.equal(anims().length, 2, 'Wanted čekající na cíl ještě nikam neletí');
    gs.pendingGearTarget = null;
    gs.players[1].gear.push(wanted);
    ctx.emitGearAcquire(room, gs, 0, wanted);
    assert.equal(anims()[2].toIdx, 1);
    assert.equal(anims()[2].to, 'gear');
});

// Hlášení 2026-11-01T08-28-46-659Z_game1 (bug Z): hnědá karta, u které se ještě vybírá
// (cíl / způsob), leží u hráče, dokud nevybere – pod balíček až se zahráním.
test('emitGearAcquire/emitGearRelease: hnědá čekající na volbu leží u hráče do zahrání', () => {
    const { io, emits } = mkIo();
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    const { gearAcquireMs, gearReleaseMs } = require('../core/goldRushAnim.js');
    const panak = { id: 6001, effect: 'ZH_PANAK' };
    const gs = { phase: 'GEAR_TARGET', players: [{ gear: [] }, { gear: [] }],
                 pendingGearTarget: { playerIdx: 0, targets: [0, 1], held: panak } };
    const room = { id: 'g1', players: [] };
    const anims = () => emits.filter(e => e.ev === 'card_animation' && e.scope === 'to:g1_spectators')
        .map(e => e.payload);

    const t0 = Date.now();
    ctx.emitGearAcquire(room, gs, 0, panak);
    assert.equal(anims()[0].to, 'hold');
    assert.ok(room._revealBlockUntil >= t0 + gearAcquireMs('hold'));
    assert.ok(gearAcquireMs('hold') < gearAcquireMs('under'), 'bez výdrže a zasunutí');

    // Josh: GEAR_MODE → cílený režim drží touž kartu dál, nic neletí.
    const before = { ...panak };
    ctx.emitGearRelease(room, gs, before, 0);
    assert.equal(anims().length, 1, 'pořád čeká na cíl');

    // Cíl vybrán – karta se zasune pod balíček.
    gs.phase = 'PLAY'; gs.pendingGearTarget = null;
    ctx.emitGearRelease(room, gs, before, 0);
    assert.deepEqual(anims()[1], { type: 'gear_release', playerIdx: 0, card: { id: 6001, effect: 'ZH_PANAK' } });
    assert.ok(room._revealBlockUntil >= Date.now() + gearReleaseMs() - 5);

    // Bez držené karty se nic neposílá.
    ctx.emitGearRelease(room, gs, null, 0);
    assert.equal(anims().length, 2);
});

// Celý stůl: nabídka leží na stole, takže nákup nese slot a kartu, která ho doplní.
test('emitGearAcquire: nákup z obchodu nese slot a doplněnou kartu, Wanted čeká jako aim', () => {
    const { io, emits } = mkIo();
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    const { gearAcquireMs, GEAR_ANIM } = require('../core/goldRushAnim.js');
    const wanted = { id: 6002, effect: 'ZH_WANTED' };
    const gs = { phase: 'GEAR_TARGET', players: [{ gear: [] }, { gear: [] }],
                 gearRow: [null, { id: 6010, effect: 'ZH_RUM', cost: 3 }, null],
                 pendingGearTarget: { playerIdx: 0, card: wanted } };
    const room = { id: 'g1', players: [] };
    const t0 = Date.now();
    ctx.emitGearAcquire(room, gs, 0, wanted, 1);
    const last = () => emits.filter(e => e.ev === 'card_animation' && e.scope === 'to:g1_spectators').at(-1).payload;
    assert.deepEqual(last(), { type: 'gear_acquire', playerIdx: 0, to: 'aim', card: wanted, toIdx: 0, slot: null,
        rowIdx: 1, refill: { id: 6010, effect: 'ZH_RUM' } });
    assert.ok(room._revealBlockUntil >= t0 + gearAcquireMs('aim'));
    // Balíček došel → slot zůstane prázdný.
    ctx.emitGearAcquire(room, { players: gs.players, gearRow: [null, null, null] }, 0, { id: 6001, effect: 'ZH_RUM' }, 0);
    assert.equal(last().refill, null);
    assert.equal(last().to, 'under');
    assert.ok(GEAR_ANIM.refillDelayMs + GEAR_ANIM.refillMs <= GEAR_ANIM.buyMs, 'doplnění se vejde do nákupu');
});

test('handleAutoEndTurn zavolá nextTurn jen když je pending a není vítěz', () => {
    const { io } = mkIo();
    const ctx = { io, broadcastRoomDelayed() {} };
    installAnimService(ctx);
    let turns = 0;
    const gs = { _autoEndTurnPending: true, winner: null, players: [], nextTurn() { turns++; } };
    ctx.handleAutoEndTurn({ id: 'g1', players: [] }, gs);
    assert.equal(turns, 1);
    assert.equal(gs._autoEndTurnPending, false);
    // podruhé už nic (pending zhasl)
    ctx.handleAutoEndTurn({ id: 'g1', players: [] }, gs);
    assert.equal(turns, 1);
});

test('handleReshuffleAndBroadcast bez reshuffle jen odloženě broadcastuje', () => {
    const { io } = mkIo();
    let delayed = 0;
    const ctx = { io, broadcastRoomDelayed() { delayed++; } };
    installAnimService(ctx);
    const gs = { deck: { _reshuffleOccurred: false, discardPile: [] } };
    ctx.handleReshuffleAndBroadcast({ id: 'g1', players: [] }, gs, 0);
    assert.equal(delayed, 1);
});

// ── lifecycle ─────────────────────────────────────────────────────────────────
function mkLifecycleCtx() {
    const calls = { broadcastRoom: 0, broadcastLobbyList: 0, intro: 0 };
    const ctx = {
        cardData, GameState,
        broadcastRoom() { calls.broadcastRoom++; },
        broadcastLobbyList() { calls.broadcastLobbyList++; },
        emitIntro() { calls.intro++; },
        runIntroSequence() { calls.intro++; },
        // No-op herní log (v produkci ho instaluje server/gamelog.js; tady jen ať nepadne).
        glog: { openGame() {}, closeGame() {}, action() {}, rule() {}, snapshot() {},
                system() {}, error() {}, clientLog() {}, actorLabel: () => '' },
    };
    installLifecycle(ctx);
    return { ctx, calls };
}

test('startGame v singleChar módu rozdá postavy a přeskočí intro', () => {
    const { ctx } = mkLifecycleCtx();
    const room = {
        maxPlayers: 3,
        options: { singleChar: true },
        gameState: new GameState(),
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }],
    };
    ctx.startGame(room);
    assert.equal(room.gameState.players.length, 3);
    assert.ok(room.gameState.players.every(p => p.character));
    assert.equal(room.phase, 'playing'); // všichni vybráni → hra běží, ne char_select
    assert.equal(room.gameNo, 1, 'první hra místnosti – v seznamu her není navazující');
});

// Bug 33: High Noon – Město duchů. Duch je „ve hře" jen po dobu svého tahu, pořád je
// to ale vyřazený hráč. Skončí-li hra zrovna v jeho tahu (a on si přitom stihl naléčit
// životy), přeživší to z něj nedělá – postavu do navazující hry si nenechává.
test('startNextGame: duch (Město duchů) není přeživší, postavu si nenechá', () => {
    const { ctx } = mkLifecycleCtx();
    const room = {
        id: 'g1', maxPlayers: 4,
        options: { botGame: true },   // intro se přeskakuje (jen broadcast a konec)
        players: [{ name: 'A', wasOriginalSurvivor: true }, { name: 'B', wasOriginalSurvivor: true },
                  { name: 'C', wasOriginalSurvivor: true }, { name: 'D', wasOriginalSurvivor: true }],
        gameState: { players: [
            { name: 'A', character: 'Bart Cassidy', health: 2, _ghost: true },   // duch, naléčený
            { name: 'B', character: 'Willy the Kid', health: 3 },
            { name: 'C', character: 'Suzy Lafayette', health: 0 },
            { name: 'D', character: 'Slab the Killer', health: 0, _ghost: true },  // duch bez léčení
        ] },
    };
    ctx.startNextGame(room);
    const np = room.gameState.players;
    assert.equal(np[0]._survivorChar, undefined, 'duch s naléčenými životy přeživší není');
    assert.equal(np[1]._survivorChar, 'Willy the Kid', 'živý hráč postavu drží');
    assert.equal(np[2]._survivorChar, undefined);
    assert.equal(np[3]._survivorChar, undefined);
    assert.equal(np.filter(p => p._awaitingKeepChoice).length, 1, 'na volbu čeká jen skutečně živý');
    assert.equal(room.gameNo, 1, 'počítadlo her místnosti (tady bez startGame) přibude');
});

// ── Rozšíření High Noon: odkrytí karty události ──────────────────────────────
test('beforeBroadcast pošle high_noon_reveal a podrží boty na dobu cinematiky', () => {
    const { io, addSocket, emits } = mkIo();
    addSocket('s0');
    const ctx = { io, broadcastRoomDelayed() {} };
    require('../server/anim.js')(ctx);
    const room = {
        id: 'g1',
        players: [{ socketId: 's0', playerIdx: 0 }],
        gameState: {
            currentPlayerIndex: 2,
            _pendingHighNoonReveal: { id: 300, key: 'KAZATEL', name: 'Kazatel', art: 'kazatel', remaining: 12 },
        },
    };
    ctx.beforeBroadcast(room);
    const anim = emits.find(e => e.ev === 'card_animation');
    assert.equal(anim.payload.type, 'high_noon_reveal');
    assert.equal(anim.payload.key, 'KAZATEL');
    assert.equal(anim.payload.art, 'kazatel');
    assert.equal(anim.payload.remaining, 12, 'kolik karet zbývá v balíčku (klient jím kreslí hromádku hned)');
    // Šerif je na tahu už během odkrývání – stav s ním dorazí až po celé cinematice.
    assert.equal(anim.payload.playerIdx, 2);
    assert.equal(room.gameState._pendingHighNoonReveal, null, 'podklad se spotřebuje (neemituje se dvakrát)');
    assert.ok(room._hnBlockUntil > Date.now(), 'boti čekají na dojezd cinematiky');

    // Druhé volání už nic neposílá.
    const before = emits.length;
    ctx.beforeBroadcast(room);
    assert.equal(emits.length, before);
});

// ── Čekání na assety rozšíření před startem hry ──────────────────────────────
// Minimální ctx pro lifecycle: stačí broadcasty a log (setup hry se tu nespouští).
function mkCtx(io) {
    return {
        io, cardData: [], dodgeCityCardData: [], highNoonCardData: [],
        GameState: function () {},
        broadcastRoom() {}, broadcastLobbyList() {}, emitIntro() {}, runIntroSequence() {},
        glog: { openGame() {}, system() {}, error() {}, rule() {} },
    };
}

test('whenAssetsReady pustí start hned, když žádné rozšíření není zapnuté', () => {
    const { io } = mkIo();
    const ctx = mkCtx(io);
    require('../server/lifecycle.js')(ctx);
    const room = { id: 'g1', name: 'T', players: [{ socketId: 's0' }], leaderSocketId: 's0', options: {} };
    let started = 0;
    ctx.whenAssetsReady(room, () => started++);
    assert.equal(started, 1);
    assert.equal(!!room.assetsWaiting, false);
});

test('se zapnutým rozšířením se čeká, dokud se neozvou všichni lidští hráči', () => {
    const { io } = mkIo();
    const ctx = mkCtx(io);
    require('../server/lifecycle.js')(ctx);
    const room = {
        id: 'g1', name: 'T', leaderSocketId: 's0',
        players: [{ socketId: 's0' }, { socketId: 's1' }, { socketId: 'bot1', isBot: true }],
        options: { expansions: { high_noon: true } },
    };
    let started = 0;
    ctx.whenAssetsReady(room, () => started++);
    assert.equal(started, 0, 'čeká se');
    assert.equal(room.assetsWaiting, true);

    ctx.noteAssetsReady(room, 's0', 'high_noon');
    assert.equal(started, 0, 'jeden hráč nestačí');
    ctx.noteAssetsReady(room, 's1', 'high_noon');
    assert.equal(started, 1, 'bot se nečeká – hra startuje');
    assert.equal(room.assetsWaiting, false);
    clearTimeout(room._assetWaitTimer);
});
