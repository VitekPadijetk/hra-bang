// Velká vlaková loupež – fáze V6 (postavy): Benny Brawler, Jimmy Texas, Manuelita, Sancho,
// Zippy Roy (V6a) a další, jak přibývají.
// Plán: docs/vlakova-loupez-plan.md §5, §7.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mkGame, mkCard, give, CardType, Suits } = require('./_helpers.js');
const T = require('../core/trainRobbery.js');
const { pendingActor } = require('../core/pending.js');
const { decideBotAction } = require('../core/botPolicy.js');

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.vlakova_loupez.json'), 'utf8'));
const OPTS = { expansions: { vlakova_loupez: true } };

before(() => { console.log = () => {}; });

const STATION = (cost) => {
    const s = DATA.stations.find(x => x.cost === cost);
    return { key: s.key, name: s.name, cost: s.cost };
};
const CAR = (g, effect) => g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === effect));

// Ručně postavená hra: `n` hráčů (0 = šerif, na tahu, fáze PLAY), řada stanic podle cen,
// vlak na pozici `pos`. `chars` = postavy po sedadlech.
function gtrGame(n, { chars = [], costs, pos = 2, loco = 'IRONHORSE',
                      cars = ['GTR_OBSERVATION', 'GTR_PRISONER', 'GTR_PRIVATE'] } = {}) {
    const g = mkGame(Array.from({ length: n }, (_, i) => ({ role: i === 0 ? 'Sheriff' : 'Outlaw', character: chars[i] || null })));
    g.options = OPTS;
    g.turnId = 1;
    g.gtrStationCount = n;
    g.gtrStations = (costs || ['BANG', 'SPADES', 'BEER', 'BLUE', 'MISSED', 'HIGH', 'LOW', 'CLUBS'].slice(0, n)).map(STATION);
    g.gtrStationPile = DATA.stations.filter(s => !g.gtrStations.some(x => x.key === s.key))
        .map(s => ({ key: s.key, name: s.name, cost: s.cost }));
    const train = cars.map(e => CAR(g, e));
    g.deck.railcars = DATA.railcars.filter(c => !cars.includes(c.props.effect)).map(c => g._gtrMakeRailcar(c));
    g.gtrTrain = { pos, cars: train, loco };
    g._gtrAttachDeck();
    g.deck.cards = Array.from({ length: 20 }, (_, i) => mkCard(CardType.BEER, { suit: Suits.CLUBS, value: String(2 + (i % 8)) }));
    return g;
}
const bang = (g, i) => g.players[i].hand[give(g, i, CardType.BANG, { suit: Suits.CLUBS })];

// ── Ostrá hra ────────────────────────────────────────────────────────────────
test('GTR_READY: po V6 jdou do výběru všech osm postav', () => {
    const { GTR_READY, TRAIN_CHARACTERS } = require('../logic/entities.js');
    assert.deepEqual([...GTR_READY].sort(), [...TRAIN_CHARACTERS].sort());
});

// ── Benny Brawler ────────────────────────────────────────────────────────────
test('Benny Brawler: bere libovolně mnoho vagonů, každý platí, posun zdarma jen 1×', () => {
    const g = gtrGame(4, { chars: ['Benny Brawler'], costs: ['BANG', 'BANG', 'BANG', 'BANG'], pos: 2 });
    const b1 = bang(g, 0), b2 = bang(g, 0), b3 = bang(g, 0);
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [b1.id], advance: true }), true);
    assert.equal(T.gtrTakeLimitOk(g, 0), true, 'limit Bennyho nehlídá');
    assert.equal(T.gtrFreeAdvanceOk(g, 0), false, 'posun zdarma už použil');
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [b2.id], advance: true }), false, 'druhý posun zdarma ne');
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [b2.id] }), true);
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [b3.id] }), true);
    assert.equal(g.players[0].board.filter(c => c.railcar).length, 3);
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [] }), false, 'bez platby ne');
    // Kdo Bennyho nemá, má limit 1.
    const h = gtrGame(4, { costs: ['BANG', 'BANG', 'BANG', 'BANG'], pos: 3 });
    const c1 = bang(h, 0), c2 = bang(h, 0);
    assert.equal(h.takeRailcar(0, { carIdx: 0, pay: [c1.id] }), true);
    assert.equal(h.takeRailcar(0, { carIdx: 0, pay: [c2.id] }), false);
});

// Soak V7b: bot Benny platil vagonem za vagon stejné ceny (platbu oceňoval jinak než
// braní) a bez limitu je točil dokola celý tah, až zasáhl stall guard.
test('bot Benny Brawler: vagon za stejně cenný vagon nemění (žádná nekonečná výměna)', () => {
    const g = gtrGame(4, { chars: ['Benny Brawler'], costs: ['BLUE', 'BLUE', 'BLUE', 'BLUE'], pos: 3,
                           cars: ['GTR_SLEEPER', 'GTR_CABOOSE', 'GTR_BAGGAGE'] });
    ['GTR_PASSENGER'].forEach(e => {
        const car = g.deck.railcars.find(c => c.effect === e);
        g.deck.railcars.splice(g.deck.railcars.indexOf(car), 1);
        g.players[0].board.push(car);
    });
    for (let k = 0; k < 6; k++) {
        const a = decideBotAction(g, 0);
        if (!a || a.event !== 'gtr_take') return;
        const payCars = a.payload.pay.map(id => g.players[0].board.find(c => c.id === id)).filter(c => c && c.railcar);
        assert.equal(payCars.length, 0, `bot platí vagonem za stejně cenný vagon: ${JSON.stringify(a)}`);
        assert.ok(g.takeRailcar(0, a.payload));
    }
});

// ── Jimmy Texas ──────────────────────────────────────────────────────────────
test('Jimmy Texas: na konci tahu si lízne 1 kartu (s Pokladnou 2)', () => {
    const g = gtrGame(4, { chars: ['Jimmy Texas'] });
    g.players[0].hand = [];
    g.tryEndTurn();
    assert.equal(g.phase, 'UHYB_DRAW');
    assert.equal(g.pendingUhybDraw.label, 'Jimmy Texas');
    g.uhybDraw(0);
    assert.equal(g.players[0].hand.length, 1);
    assert.equal(g.currentPlayerIndex, 1, 'tah se posunul');
    // S Pokladnou se sčítá.
    const h = gtrGame(4, { chars: ['Jimmy Texas'] });
    const box = DATA.cards.find(c => c.name === 'Pokladna');
    h.players[0].board.push({ id: 9001, name: box.name, type: CardType[box.type], suit: Suits[box.suit],
                              value: box.value, effect: 'GTR_STRONGBOX' });
    assert.deepEqual(T.gtrEndDrawSources(h, 0), ['Pokladna', 'Jimmy Texas']);
    assert.equal(T.gtrEndDrawCount(h, 0), 2);
});

test('Jimmy Texas: lízne si i ve Vězení', () => {
    const g = gtrGame(4, { chars: [null, 'Jimmy Texas'] });
    g.currentPlayerIndex = 1;
    g.players[1].board.push({ id: 9100, name: 'Vězení', type: CardType.JAIL, suit: Suits.HEARTS, value: '4' });
    g.phase = 'PLAY';
    g.handleStartOfTurnChecks();
    assert.equal(g.phase, 'CHECK_DRAW');
    g.deck.cards.push({ id: 9101, name: 'Bang!', type: CardType.BANG, suit: Suits.SPADES, value: '5' });
    g.triggerCheckDraw();
    g.resolveCheck();
    assert.equal(g.phase, 'UHYB_DRAW');
    assert.equal(g.pendingUhybDraw.playerIdx, 1);
    assert.equal(g.pendingUhybDraw.label, 'Jimmy Texas');
    g.uhybDraw(1);
    assert.equal(g.currentPlayerIndex, 2);
});

// ── Manuelita ────────────────────────────────────────────────────────────────
test('Manuelita: na konečné si (i mimo svůj tah) lízne 2 karty ještě před efektem', () => {
    const g = gtrGame(3, { chars: [null, null, 'Manuelita'], costs: ['BANG', 'SPADES', 'BEER'] });
    g.gtrTrain.pos = 2;
    g.currentPlayerIndex = 0;
    g.phase = 'PLAY';
    g._beginTurnStep = 0;
    if (!g._beginTurn()) g.handleStartOfTurnChecks();
    assert.equal(g.gtrTrain.pos, 3, 'na konečné');
    // Dvě líznutí se slévají do jedné fáze lízání na 2 karty (štítek Manuelita).
    assert.equal(g.phase, 'DRAW');
    assert.equal(g.drawPhaseState.playerIdx, 2);
    assert.equal(g.drawPhaseState.cardsNeeded, 2);
    assert.deepEqual(g.drawPhaseState.queuedDraw, ['Manuelita']);
    assert.deepEqual(pendingActor(g).idx, 2);
    const h0 = g.players[2].hand.length;
    g.drawCard('deck');
    g.drawCard('deck');
    assert.equal(g.players[2].hand.length, h0 + 2);
    // Teprve teď Ironhorse (hráč na tahu nemá čím platit → šance se nenabízí).
    assert.equal(g.phase, 'RESPOND', 'Ironhorse střílí');
    assert.ok(g.pendingGtrEotl, 'konečná pořád běží');
});

// ── Sancho ───────────────────────────────────────────────────────────────────
test('Sancho: 1× za tah libovolný vagon zdarma (i čekající), posun smí, do limitu se počítá', () => {
    const g = gtrGame(4, { chars: ['Sancho'], pos: 1 });
    // Na pozici 1 je pod stanicí jen vagon 0; Sancho smí i čekající vagon 2.
    assert.equal(T.gtrTakeOk(g, 0, 2, false), false);
    assert.equal(T.gtrSanchoOk(g, 0, 2, false), true);
    assert.deepEqual(T.gtrSanchoOptions(g, 0).length, 6, '3 vagony × (bez posunu / s posunem)');
    const car = g.gtrTrain.cars[2];
    assert.equal(g.takeRailcar(0, { carIdx: 2, mode: 'sancho', advance: true }), true);
    assert.ok(g.players[0].board.includes(car));
    assert.equal(g.gtrTrain.pos, 2, 'posun zdarma proběhl');
    assert.equal(T.gtrSanchoOk(g, 0, null, false), false, 'jen 1× za tah');
    assert.equal(T.gtrTakeLimitOk(g, 0), false, 'do limitu se počítá');
    // Kdo Sancha nemá, režim nedostane.
    const h = gtrGame(4, { pos: 1 });
    assert.equal(h.takeRailcar(0, { carIdx: 0, mode: 'sancho' }), false);
});

test('Sancho: na konečné má šanci vzít vagon i bez karet k zaplacení', () => {
    const g = gtrGame(3, { chars: ['Sancho'], costs: ['BANG', 'SPADES', 'BEER'] });
    g.gtrTrain.pos = 2;
    g.players[0].hand = [];
    g._beginTurnStep = 0;
    if (!g._beginTurn()) g.handleStartOfTurnChecks();
    assert.equal(g.phase, 'GTR_EOTL_TAKE');
    const a = decideBotAction(g, 0);
    assert.equal(a.event, 'gtr_take');
    assert.equal(a.payload.mode, 'sancho');
    assert.equal(g.takeRailcar(0, a.payload), true);
});

// ── Zippy Roy ────────────────────────────────────────────────────────────────
test('Zippy Roy: 1× za tah posune vlak (bez vagonu), na konečnou i se šancí vzít vagon', () => {
    const g = gtrGame(3, { chars: ['Zippy Roy'], costs: ['BANG', 'SPADES', 'BEER'], pos: 1 });
    assert.equal(T.gtrZippyOk(g, 0), true);
    const board0 = g.players[0].board.length;
    assert.equal(g.gtrZippy(0), true);
    assert.equal(g.gtrTrain.pos, 2);
    assert.equal(g.players[0].board.length, board0, 'vagon tím nezíská');
    assert.equal(g.phase, 'PLAY');
    assert.equal(T.gtrZippyOk(g, 0), false, 'jen 1× za tah');
    assert.equal(g.gtrZippy(0), false);
    // Jiný tah: dojede na konečnou → šance vzít vagon (má Pivo na stanici 3).
    g.turnId = 2;
    give(g, 0, CardType.BEER, { suit: Suits.HEARTS });
    g.gtrZippy(0);
    assert.equal(g.gtrTrain.pos, 3);
    assert.equal(g.phase, 'GTR_EOTL_TAKE');
    g.gtrEotlPass(0);
    assert.equal(g.phase, 'RESPOND', 'Ironhorse');
    // Kdo Zippyho nemá, nesmí.
    const h = gtrGame(3, { costs: ['BANG', 'SPADES', 'BEER'], pos: 1 });
    assert.equal(T.gtrZippyOk(h, 0), false);
});

// ── Shade O'Connor ───────────────────────────────────────────────────────────
test("Shade O'Connor: posun mimo jeho tah → smí odhodit 1 kartu a líznout si 1", () => {
    const g = gtrGame(4, { chars: [null, "Shade O'Connor"], pos: 1 });
    const c = bang(g, 1);
    // Šerifův posun na začátku tahu.
    g._beginTurnStep = 0;
    if (!g._beginTurn()) g.handleStartOfTurnChecks();
    assert.equal(g.gtrTrain.pos, 2);
    assert.equal(g.phase, 'GTR_SHADE');
    assert.deepEqual(pendingActor(g), { idx: 1, kind: 'GTR_SHADE' });
    assert.equal(decideBotAction(g, 1).event, 'gtr_shade');
    assert.equal(g.gtrShade(1, c.id), true);
    assert.ok(g.deck.discardPile.includes(c), 'odhozená karta');
    assert.equal(g.phase, 'UHYB_DRAW');
    assert.equal(g.pendingUhybDraw.label, "Shade O'Connor");
    g.uhybDraw(1);
    assert.equal(g.players[1].hand.length, 1, 'líznutá karta');
    // Start tahu pokračuje (šerif líže fázi 1).
    assert.equal(g.phase, 'DRAW');
    assert.equal(g.drawPhaseState.playerIdx, 0);
});

test("Shade O'Connor: ve svém tahu ani s prázdnou rukou se nečeká; nechat být jde", () => {
    // Prázdná ruka → žádná pauza.
    const g = gtrGame(4, { chars: [null, "Shade O'Connor"], pos: 1 });
    g._gtrAdvance(1, { cause: 'test', ret: 'PLAY' });
    assert.ok(!g.specialActionQueue.some(a => a.type === 'GTR_SHADE'));
    // Ve vlastním tahu (Zippy Roy by byl Shade sám) → žádná reakce.
    const h = gtrGame(4, { chars: ["Shade O'Connor"], pos: 1 });
    bang(h, 0);
    h._gtrAdvance(1, { cause: 'test', ret: 'PLAY' });
    assert.ok(!h.specialActionQueue.some(a => a.type === 'GTR_SHADE'));
    // Nechat být: karta zůstane, hra pokračuje.
    const k = gtrGame(4, { chars: ['Zippy Roy', "Shade O'Connor"], pos: 1 });
    bang(k, 1);
    k.gtrZippy(0);
    assert.equal(k.phase, 'GTR_SHADE');
    k.gtrShade(1, null);
    assert.equal(k.players[1].hand.length, 1);
    assert.equal(k.phase, 'PLAY');
});

test("Shade O'Connor: na konečné vymění kartu až po Manuelitě, před šancí vzít vagon", () => {
    const g = gtrGame(3, { chars: [null, 'Manuelita', "Shade O'Connor"], costs: ['BANG', 'SPADES', 'BEER'] });
    const c = bang(g, 2);
    give(g, 0, CardType.BEER, { suit: Suits.HEARTS });
    g.gtrTrain.pos = 2;
    g._beginTurnStep = 0;
    if (!g._beginTurn()) g.handleStartOfTurnChecks();
    assert.equal(g.phase, 'DRAW');
    assert.equal(g.drawPhaseState.playerIdx, 1, 'Manuelita první');
    g.drawCard('deck'); g.drawCard('deck');
    assert.equal(g.phase, 'GTR_SHADE');
    g.gtrShade(2, c.id);
    g.uhybDraw(2);
    assert.equal(g.phase, 'GTR_EOTL_TAKE', 'teprve teď šance vzít vagon');
});

// ── Evan Babbit ──────────────────────────────────────────────────────────────
function evanShot(chars = [null, 'Evan Babbit'], suit = Suits.CLUBS) {
    const g = gtrGame(4, { chars });
    const b = g.players[0].hand[give(g, 0, CardType.BANG, { suit })];
    g.playBang(0, 1, g.players[0].hand.indexOf(b));
    return { g, b };
}
test('Evan Babbit: kartu BANG! odkloní kartou stejné barvy na hráče ve vzdálenosti 1 (ne na střelce)', () => {
    const { g } = evanShot();
    assert.equal(g.phase, 'RESPOND');
    const club = g.players[1].hand[give(g, 1, CardType.BEER, { suit: Suits.CLUBS })];
    const heart = g.players[1].hand[give(g, 1, CardType.BEER, { suit: Suits.HEARTS })];
    assert.deepEqual(T.gtrEvanCards(g, 1).map(c => c.id), [club.id], 'jen ♣');
    assert.deepEqual(T.gtrEvanTargets(g, 1), [2], 'P0 je střelec, P3 je daleko');
    assert.equal(T.gtrEvanOk(g, 1, heart.id, 2), false);
    assert.equal(T.gtrEvanOk(g, 1, club.id, 0), false, 'na střelce ne');
    // Bot (bandita) odkloní na šerifa – role šerifa je veřejná.
    g.players[0].role = 'Outlaw'; g.players[2].role = 'Sheriff';
    const a = decideBotAction(g, 1);
    assert.deepEqual(a, { event: 'gtr_evan', payload: { cardId: club.id, toIdx: 2 } });
    assert.equal(g.gtrEvan(1, club.id, 2), true);
    assert.ok(g.deck.discardPile.includes(club));
    assert.equal(g.phase, 'RESPOND');
    assert.equal(g.pendingResponse.targetIdx, 2);
    assert.equal(g.pendingResponse.originatorIdx, 0, 'střelcem zůstává původní hráč');
    g.handleResponse(2, null);
    assert.equal(g.players[2].health, g.players[2].maxHealth - 1);
    assert.equal(g.players[1].health, g.players[1].maxHealth);
    assert.equal(g.players[0].bangsPlayedThisTurn, 1, 'limit jen jednou');
});

test('Evan Babbit: bang-efekt ani Ironhorse neodkloní; bez schopnosti nic', () => {
    // Bez schopnosti.
    const { g } = evanShot([null, null]);
    give(g, 1, CardType.BEER, { suit: Suits.CLUBS });
    assert.equal(T.gtrEvanOk(g, 1, null), false);
    // Ironhorse (výstřel bez karty BANG!).
    const h = gtrGame(4, { chars: [null, 'Evan Babbit'] });
    give(h, 1, CardType.BEER, { suit: Suits.CLUBS });
    h._beginBangResolution(null, 1, false, 'Ironhorse');
    assert.equal(h.phase, 'RESPOND');
    assert.equal(T.gtrEvanOk(h, 1, null), false);
    // Po zahraném Vedle! (Slab) už odklonit nejde.
    const k = evanShot(['Slab the Killer', 'Evan Babbit']).g;
    give(k, 1, CardType.BEER, { suit: Suits.CLUBS });
    assert.equal(T.gtrEvanOk(k, 1, null), true);
    k.missesPlayed = 1;
    assert.equal(T.gtrEvanOk(k, 1, null), false);
});

// ── Sgt. Blaze ───────────────────────────────────────────────────────────────
test('Sgt. Blaze: každý vstup hromadného efektu se ptá _blazeTake (strukturální)', () => {
    const { GameState } = require('../logic.js');
    const P = GameState.prototype;
    ['_advanceMassAttack', '_adArrowStart', '_startBrawl', 'openStore', '_startVosRound',
     '_gtrWantedStart', '_gtrCircusStart', '_gtrLocoEffect', 'playCard'].forEach(fn => {
        assert.equal(typeof P[fn], 'function', fn);
        assert.ok(P[fn].toString().includes('_blazeTake'), `${fn} se neptá _blazeTake`);
    });
});

test('Sgt. Blaze: Kulomet mine vyjmutého hráče; bez volby (a bez schopnosti) nikoho', () => {
    const g = gtrGame(4, { chars: ['Sgt. Blaze'] });
    const k = g.players[0].hand[give(g, 0, CardType.GATLING, { suit: Suits.HEARTS })];
    g.gtrBlazePick(2);
    g.playCard(g.players[0].hand.indexOf(k));
    const hit = [];
    for (let s = 0; s < 6 && g.phase === 'RESPOND'; s++) { hit.push(g.pendingResponse.targetIdx); g.handleResponse(g.pendingResponse.targetIdx, null); }
    assert.deepEqual(hit, [1, 3]);
    assert.equal(g.players[2].health, g.players[2].maxHealth);
    assert.equal(g._gtrBlazeIdx, null, 'volba se spotřebovala');
    // Bez schopnosti se volba neuloží.
    const h = gtrGame(4);
    h.gtrBlazePick(2);
    assert.equal(h._gtrBlazeIdx, null);
});

test('Sgt. Blaze: Salon vyjmutého neléčí, Hokynářství o kartu míň a vyjmutý nevybírá', () => {
    const g = gtrGame(4, { chars: ['Sgt. Blaze'] });
    g.players.forEach(p => { p.health = p.maxHealth - 1; });
    const s = g.players[0].hand[give(g, 0, CardType.SALOON, { suit: Suits.HEARTS })];
    g.gtrBlazePick(3);
    g.playCard(g.players[0].hand.indexOf(s));
    assert.deepEqual(g.players.map(p => p.maxHealth - p.health), [0, 0, 0, 1]);
    const st = g.players[0].hand[give(g, 0, CardType.STORE, { suit: Suits.HEARTS })];
    g.gtrBlazePick(1);
    g.playCard(g.players[0].hand.indexOf(st));
    assert.equal(g.phase, 'STORE');
    assert.equal(g.storeCards.length, 3);
    const picks = [];
    while (g.phase === 'STORE') { picks.push(g.storePickerIndex); g.pickFromStore(g.storeCards.findIndex(c => c)); }
    assert.deepEqual(picks, [0, 2, 3]);
});

test('Sgt. Blaze: na konečné ve svém tahu vybírá, koho Ironhorse mine (bot sebe)', () => {
    const g = gtrGame(3, { chars: ['Sgt. Blaze'], costs: ['BANG', 'SPADES', 'BEER'] });
    g.gtrTrain.pos = 2;
    g._beginTurnStep = 0;
    if (!g._beginTurn()) g.handleStartOfTurnChecks();
    assert.equal(g.phase, 'GTR_BLAZE');
    assert.deepEqual(pendingActor(g), { idx: 0, kind: 'GTR_BLAZE' });
    const a = decideBotAction(g, 0);
    assert.deepEqual(a, { event: 'gtr_blaze', payload: { exempt: 0 } });
    assert.equal(g.gtrBlaze(0, 0), true);
    const hit = [];
    for (let s = 0; s < 6 && g.phase === 'RESPOND'; s++) { hit.push(g.pendingResponse.targetIdx); g.handleResponse(g.pendingResponse.targetIdx, null); }
    assert.deepEqual(hit, [1, 2], 'Blaze sám vyjmutý');
    assert.equal(g.players[0].health, g.players[0].maxHealth);
});

// ── Ledger chování (dedukce rolí boty, V7d) ──────────────────────────────────
// Handler hry nad ručně postavenou hrou: ledger se zapisuje v socket handlerech
// (Výhybka, Evan) a ze sinku pravidel (Sgt. Blaze – server/ledger.js ledgerFromRuleEvent).
function withHandlers(g) {
    const room = { id: 'L', options: {}, gameState: g, behaviorLedger: { pairs: {} },
                   players: g.players.map((p, i) => ({ socketId: 's' + i, playerIdx: i })) };
    const ctx = { io: { sockets: { sockets: new Map() }, to() { return { emit() {} }; } }, rooms: new Map([[room.id, room]]) };
    ctx.broadcastRoom = () => {}; ctx.broadcastRoomDelayed = () => {};
    require('../server/ledger.js')(ctx);
    require('../server/anim.js')(ctx);
    ctx.glog = { rule() {}, error() {} };
    const handlers = {};
    require('../server/handlers.game.js')({ on(ev, fn) { handlers[ev] = fn; } }, ctx, (fn) => fn(room, room.players[0], g));
    g._onEvent = (evt) => ctx.ledgerFromRuleEvent(room, evt);
    const cell = (a, t) => (room.behaviorLedger.pairs[a] || {})[t] || { hostile: 0, support: 0 };
    return { handlers, cell };
}

test('ledger: Evan odkloní výstřel na X = nepřátelské vůči X', () => {
    const { g } = evanShot();
    const { handlers, cell } = withHandlers(g);
    const club = g.players[1].hand[give(g, 1, CardType.BEER, { suit: Suits.CLUBS })];
    handlers.gtr_evan({ cardId: club.id, toIdx: 2 });
    assert.equal(g.pendingResponse.targetIdx, 2, 'odkloněno');
    assert.equal(cell(1, 2).hostile, 1);
});

test('ledger: Výhybka – dát Vězení / vzít Barel nepřátelské, vzít cizí Dynamit za Barel přátelské', () => {
    const DATA_SW = DATA.cards.find(c => c.props.effect === 'GTR_SWITCH');
    const sw = (g) => {
        const c = mkCard(CardType.GTR_SWITCH, { id: 9900 + g.players[0].hand.length, name: DATA_SW.name, suit: Suits.HEARTS, value: '6',
                                               effect: 'GTR_SWITCH' });
        g.players[0].hand.push(c);
        return g.players[0].hand.length - 1;
    };
    const g = gtrGame(4, { chars: [] });
    g.players[1].role = 'Renegade';   // Vězení se šerifovi dát nesmí – tady jde na odpadlíka
    const { handlers, cell } = withHandlers(g);
    const jail = mkCard(CardType.JAIL, { name: 'Vězení' }); g.players[0].board.push(jail);
    const barrel = mkCard(CardType.BARREL, { name: 'Barel' }); g.players[1].board.push(barrel);
    handlers.gtr_switch({ cardIdx: sw(g), mineId: jail.id, targetIdx: 1, theirsId: barrel.id });
    assert.ok(g.players[1].board.includes(jail), 'výměna proběhla');
    assert.equal(cell(0, 1).hostile, 1);

    const h = gtrGame(4, { chars: [] });
    const H = withHandlers(h);
    const mine = mkCard(CardType.BARREL, { name: 'Barel' }); h.players[0].board.push(mine);
    const dyn = mkCard(CardType.DYNAMITE, { name: 'Dynamit' }); h.players[2].board.push(dyn);
    H.handlers.gtr_switch({ cardIdx: sw(h), mineId: mine.id, targetIdx: 2, theirsId: dyn.id });
    assert.ok(h.players[0].board.includes(dyn));
    assert.equal(H.cell(0, 2).support, 1);
    assert.equal(H.cell(0, 2).hostile, 0);
});

test('ledger: Sgt. Blaze – vyjmout z Kulometu přátelské, ze Salonu nepřátelské', () => {
    const g = gtrGame(4, { chars: ['Sgt. Blaze'] });
    const { cell } = withHandlers(g);
    g.gtrBlazePick(2);
    g.playCard(g.players[0].hand.indexOf(g.players[0].hand[give(g, 0, CardType.GATLING, { suit: Suits.HEARTS })]));
    assert.equal(cell(0, 2).support, 1);

    const h = gtrGame(4, { chars: ['Sgt. Blaze'] });
    const H = withHandlers(h);
    h.players[3].health = 2;
    h.gtrBlazePick(3);
    h.playCard(h.players[0].hand.indexOf(h.players[0].hand[give(h, 0, CardType.SALOON, { suit: Suits.HEARTS })]));
    assert.equal(h.players[3].health, 2, 'vyjmutý se neléčil');
    assert.equal(H.cell(0, 3).hostile, 1);
});

// ── Animace vagonu a modrých karet (hlášení z prosince) ─────────────────────
// Handler nad ručně postavenou hrou, který si zapisuje poslané animace.
function withAnims(g) {
    const anims = [];
    const sockets = new Map(g.players.map((p, i) => ['s' + i, { id: 's' + i,
        emit(ev, a) { if (ev === 'card_animation' && i === 0) anims.push(a); } }]));
    const room = { id: 'A', options: {}, gameState: g, behaviorLedger: { pairs: {} },
                   players: g.players.map((p, i) => ({ socketId: 's' + i, playerIdx: i })) };
    const ctx = { io: { sockets: { sockets }, to() { return { emit(ev, a) { if (ev === 'card_animation') anims.push(a); } }; } },
                  rooms: new Map([[room.id, room]]) };
    ctx.broadcastRoom = () => {}; ctx.broadcastRoomDelayed = () => {};
    require('../server/ledger.js')(ctx);
    require('../server/anim.js')(ctx);
    ctx.glog = { rule() {}, error() {} };
    const handlers = {};
    require('../server/handlers.game.js')({ on(ev, fn) { handlers[ev] = fn; } }, ctx, (fn) => fn(room, room.players[0], g));
    return { handlers, anims };
}

test('server: Krytý vůz krade vagon – letí na stůl zloděje (panic_sequence s toBoard)', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const g = gtrGame(3, { chars: [] });
    const wagon = mkCard(CardType.COVERED_WAGON, { id: 9950, name: 'Krytý vůz', props: { green: true, activate: 'steal_any' } });
    g.players[0].board.push(wagon);
    const car = CAR(g, 'GTR_CABOOSE'); g.players[1].board.push(car);
    const { handlers, anims } = withAnims(g);
    handlers.activate_green_card({ cardId: wagon.id, target: { targetIdx: 1, area: 'board', boardIdx: 0 } });
    assert.ok(g.players[0].board.some(c => c.id === car.id), 'vagon leží před zlodějem');
    const a = anims.find(x => x.type === 'panic_sequence');
    assert.ok(a, 'let vagonu: ' + anims.map(x => x.type));
    assert.equal(a.toBoard, true);
    assert.equal(a.stolenCardId, car.id);
});

test('server: Odškodnění, Mapa i Pokladna letí z ruky na stůl, ne do odhozu', () => {
    for (const type of ['Odškodnění', 'Mapa', 'Pokladna']) {
        const g = gtrGame(3, { chars: [] });
        const c = mkCard(type, { id: 9960, name: type }); g.players[0].hand.push(c);
        const { handlers, anims } = withAnims(g);
        handlers.play_card({ index: g.players[0].hand.length - 1 });
        assert.ok(anims.some(x => x.type === 'hand_to_board' && x.cardId === c.id), type + ': ' + anims.map(x => x.type));
        assert.ok(!anims.some(x => x.type === 'hand_to_discard'), type);
    }
});
