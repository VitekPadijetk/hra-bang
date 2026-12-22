// Velká vlaková loupež – fáze V2 (konečná): krokovač konečné (šance vzít vagon, efekt
// lokomotivy, restart, návrat), Ironhorse, Leland, odložená výhra (R5) a karty, které
// hýbou vlakem (Příští stanice, Plnou parou vpřed, Vodojem).
// Plán: docs/vlakova-loupez-plan.md §2.9, §4 (Lokomotiva, Hrací karty), §7.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mkGame, give, board, topDeck, CardType, Suits } = require('./_helpers.js');
const T = require('../core/trainRobbery.js');
const { pendingActor } = require('../core/pending.js');
const { cardPlayability } = require('../core/playability.js');
const { decideBotAction } = require('../core/botPolicy.js');
const { evaluateWinner } = require('../core/winCondition.js');
const { toPublicEntry } = require('../core/chronicle.js');

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.vlakova_loupez.json'), 'utf8'));
const OPTS = { expansions: { vlakova_loupez: true } };

before(() => { console.log = () => {}; });

const STATION = (cost) => {
    const s = DATA.stations.find(x => x.cost === cost);
    return { key: s.key, name: s.name, cost: s.cost };
};
const CAR = (g, effect) => g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === effect));
// Hrací karta rozšíření z dat (typ přes CardType, jako _deckDataFor).
const PLAY = (name, id) => {
    const c = DATA.cards.find(x => x.name === name);
    return { id: id ?? c.id, type: CardType[c.type], name: c.name, suit: Suits[c.suit], value: c.value };
};
function giveGtr(g, idx, name) {
    const d = PLAY(name);
    const i = give(g, idx, d.type, { name: d.name, suit: d.suit, value: d.value, id: d.id });
    return i;
}

// Ručně postavená hra: `n` hráčů (0 = šerif, na tahu, fáze PLAY), řada stanic podle cen,
// vlak na pozici `pos` s vagony `cars` a zbytek vagonů v balíčku vagonů.
function gtrGame(n, { costs, pos = 2, loco = 'IRONHORSE', cars = ['GTR_OBSERVATION', 'GTR_PRISONER', 'GTR_PRIVATE'],
                      specs } = {}) {
    const g = mkGame(specs || Array.from({ length: n }, (_, i) => ({ role: i === 0 ? 'Sheriff' : 'Outlaw' })));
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
    return g;
}

// Šerifův posun na začátku tahu (krokovač startu tahu) → konečná.
function sheriffToEotl(g) {
    g.gtrTrain.pos = g.gtrStationCount - 1;
    g.currentPlayerIndex = 0;
    g.phase = 'PLAY';
    g._beginTurnStep = 0;
    if (!g._beginTurn()) g.handleStartOfTurnChecks();
}

// ── Šance vzít vagon ──────────────────────────────────────────────────────────
test('konečná: hráč na tahu dostane šanci vzít vagon, pak Ironhorse a restart', () => {
    const g = gtrGame(3, { costs: ['BANG', 'SPADES', 'BEER'] });
    const beer = g.players[0].hand[give(g, 0, CardType.BEER, { suit: Suits.HEARTS })];
    sheriffToEotl(g);
    assert.equal(g.phase, 'GTR_EOTL_TAKE', 'na konečné se čeká na hráče na tahu');
    assert.equal(g.gtrTrain.pos, 3, 'lokomotiva stojí za poslední stanicí');
    assert.deepEqual(pendingActor(g), { idx: 0, kind: 'GTR_EOTL_TAKE' });
    // Na konečné stojí všechny tři vagony pod stanicemi; Pivo platí vagon 0 (stanice 2).
    assert.deepEqual(T.gtrTakeOptions(g, 0).map(o => [o.carIdx, o.advance]), [[0, false]]);
    assert.equal(T.gtrFreeAdvanceOk(g, 0), false, 'posun zdarma na konečné nejde');
    // Frontu (Suzy…) šance nepouští – rozhoduje se.
    const car = g.gtrTrain.cars[0];
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [beer.id] }), true);
    assert.ok(g.players[0].board.includes(car));
    // Ironhorse: od hráče na tahu po směru, i on sám.
    assert.equal(g.phase, 'RESPOND');
    assert.equal(g.pendingResponse.targetIdx, 0);
    assert.equal(g.pendingResponse.originatorIdx, null, 'útočník žádný není');
    assert.equal(g.pendingResponse.sourceCardName, 'Ironhorse');
    g.handleResponse(0, null);
    assert.equal(g.pendingResponse.targetIdx, 1);
    g.handleResponse(1, null);
    g.handleResponse(2, null);
    assert.deepEqual(g.players.map(p => p.health), [3, 3, 3]);
    // Restart a návrat do startu tahu (kontroly → fáze lízání).
    assert.equal(g.pendingGtrEotl, null);
    assert.equal(g.gtrTrain.pos, 0);
    assert.equal(g.gtrTrain.loco, 'LELAND');
    assert.equal(g.phase, 'DRAW', 'start tahu dojel až do lízání');
    // Braní na konečné se počítá do limitu tahu.
    assert.equal(T.gtrTakeLimitOk(g, 0), false);
});

test('konečná: šance se nenabídne, když není čím platit; vzdát se jde vždycky', () => {
    const g = gtrGame(3, { costs: ['BANG', 'SPADES', 'BEER'], loco: 'LELAND' });
    for (let k = 0; k < 6; k++) topDeck(g, Suits.CLUBS);
    sheriffToEotl(g);
    assert.notEqual(g.phase, 'GTR_EOTL_TAKE', 'bez platby se na hráče nečeká');
    assert.equal(g.phase, 'STORE', 'rovnou Leland');

    const h = gtrGame(3, { costs: ['BANG', 'SPADES', 'BEER'] });
    give(h, 0, CardType.BANG, { suit: Suits.HEARTS });
    sheriffToEotl(h);
    assert.equal(h.phase, 'GTR_EOTL_TAKE');
    assert.equal(h.gtrEotlPass(1), false, 'vzdát se smí jen ten, na koho se čeká');
    assert.equal(h.gtrEotlPass(0), true);
    assert.equal(h.phase, 'RESPOND', 'Ironhorse');
    assert.equal(h.players[0].hand.length, 1, 'nic nezaplatil');
    // Nouzová akce (zaseknutá hra botů) je vždycky „nebrat".
    const { phaseDescriptor } = require('../core/phases.js');
    assert.deepEqual(phaseDescriptor('GTR_EOTL_TAKE').safeAction(h, 0), { event: 'gtr_eotl_pass', payload: {} });
});

test('konečná: šance na konečné se nenabídne, když už v tahu vagon vzal (posun zdarma)', () => {
    const g = gtrGame(3, { pos: 2, costs: ['BANG', 'SPADES', 'BEER'] });
    const beer = g.players[0].hand[give(g, 0, CardType.BEER, { suit: Suits.HEARTS })];
    give(g, 0, CardType.BANG, { suit: Suits.HEARTS });
    assert.equal(g.takeRailcar(0, { carIdx: 0, advance: true, pay: [beer.id] }), true);
    assert.equal(g.phase, 'RESPOND', 'bez šance rovnou Ironhorse');
    for (let i = 0; i < 3; i++) g.handleResponse(i, null);
    assert.equal(g.phase, 'PLAY', 'braní ve fázi 2 se vrací do fáze 2');
    assert.equal(g.gtrTrain.pos, 0);
});

// ── Ironhorse ─────────────────────────────────────────────────────────────────
test('Ironhorse: Vedle! i Barel fungují, Duch se přeskočí, žádná odměna za banditu', () => {
    const g = gtrGame(4, { specs: [{ role: 'Sheriff' }, { role: 'Outlaw', health: 1 }, { role: 'Outlaw', health: 0 },
                                     { role: 'Renegade' }] });
    board(g, 2, CardType.DUCH);   // Duch (Údolí stínů): ve hře s nulou životů
    g.options = { expansions: { vlakova_loupez: true, udoli_stinu: true } };
    give(g, 3, CardType.MISSED);
    g.phase = 'PLAY';
    g.gtrTrain.pos = 3;
    assert.equal(g._gtrAdvance(1, { cause: 'test', ret: 'PLAY' }), true);
    assert.equal(g.pendingResponse.targetIdx, 0);
    g.handleResponse(0, null);
    assert.equal(g.pendingResponse.targetIdx, 1);
    const handBefore = g.players[0].hand.length;
    g.handleResponse(1, null);                 // bandita padá – nikdo ho nezabil
    assert.equal(g.players[1].health, 0);
    assert.equal(g.players[0].hand.length, handBefore, 'šerif nedostal odměnu za banditu');
    assert.equal(g.pendingResponse.targetIdx, 3, 'Duch (hráč 2) se přeskočil');
    g.handleResponse(3, 0);                    // Vedle!
    assert.equal(g.players[3].health, 4);
    assert.equal(g.phase, 'PLAY');
    assert.equal(g.pendingGtrEotl, null);
    assert.equal(g.winner, null);
});

test('Ironhorse: výhra se vyhodnotí až po posledním cíli (R5)', () => {
    // Šerif padne první – hned by vyhráli bandité. Pak ale padne i bandita a zbyde
    // jen odpadlík: po celém efektu vyhrává odpadlík.
    const g = gtrGame(3, { specs: [{ role: 'Sheriff', health: 1 }, { role: 'Outlaw', health: 1 },
                                     { role: 'Renegade', health: 2 }] });
    g.gtrTrain.pos = 2;
    g._gtrAdvance(1, { cause: 'test', ret: 'PLAY' });
    g.handleResponse(0, null);
    assert.equal(g.winner, null, 'smrt šerifa hru ještě neukončila');
    assert.equal(g.pendingResponse.targetIdx, 1);
    g.handleResponse(1, null);
    g.handleResponse(2, null);
    assert.equal(g.winner, 'Odpadlík vyhrál!');
});

test('Ironhorse: všichni zabiti naráz → vyhrávají bandité', () => {
    const g = gtrGame(3, { specs: [{ role: 'Sheriff', health: 1 }, { role: 'Renegade', health: 1 },
                                     { role: 'Outlaw', health: 1 }] });
    g.gtrTrain.pos = 2;
    g._gtrAdvance(1, { cause: 'test', ret: 'PLAY' });
    for (let i = 0; i < 3; i++) g.handleResponse(i, null);
    assert.equal(g.winner, 'Bandité vyhráli!');
    assert.equal(evaluateWinner(g.players), 'Bandité vyhráli!');
    assert.equal(evaluateWinner(g.players, { lastManStanding: true }), 'Bandité vyhráli!');
});

test('Ironhorse: hráč na tahu padne → konečná doběhne celá a tah se posune až potom', () => {
    const g = gtrGame(3, { specs: [{ role: 'Sheriff' }, { role: 'Outlaw', health: 1 }, { role: 'Renegade' }],
                           costs: ['BANG', 'SPADES', 'BEER'] });
    g.currentPlayerIndex = 1;
    g.phase = 'PLAY';
    g.gtrTrain.pos = 2;
    g._gtrAdvance(1, { cause: 'test', ret: 'PLAY' });
    assert.equal(g.pendingResponse.targetIdx, 1, 'začíná se hráčem na tahu');
    g.handleResponse(1, null);                 // hráč na tahu padá
    assert.equal(g.currentPlayerIndex, 1, 'tah se zatím neposunul');
    assert.equal(g.pendingResponse.targetIdx, 2, 'Ironhorse pokračuje dalším cílem');
    g.handleResponse(2, null);
    g.handleResponse(0, null);
    assert.equal(g.gtrTrain.pos, 0, 'restart proběhl');
    assert.equal(g.currentPlayerIndex, 2, 'teprve teď je na tahu další hráč');
});

// Zátěž to našla (srážka pokračování GTR_EOTL × NEXT_TURN): Teren Kill (Divoký západ)
// na tahu padne na Ironhorse, sejmutí je pik → vyřazení až z fronty. Posun tahu si tam
// naplánoval sám (NEXT_TURN s vyšší prioritou) a rozjetá konečná se nedokončila.
test('Ironhorse: Teren Kill na tahu sejme pik → konečná doběhne celá, tah se posune až potom', () => {
    const g = gtrGame(3, { specs: [{ role: 'Sheriff' },
        { role: 'Outlaw', character: 'Teren Kill', maxHealth: 3, health: 1 }, { role: 'Renegade' }],
        costs: ['BANG', 'SPADES', 'BEER'] });
    for (let k = 0; k < 6; k++) topDeck(g, Suits.CLUBS, '4');
    topDeck(g, Suits.SPADES, '9');                       // sejmutí Terena: pik
    g.currentPlayerIndex = 1;
    g.phase = 'PLAY';
    g.gtrTrain.pos = 2;
    g._gtrAdvance(1, { cause: 'test', ret: 'PLAY' });
    assert.equal(g.pendingResponse.targetIdx, 1);
    g.handleResponse(1, null);                           // Teren by byl vyřazen → sejmutí
    g.triggerCheckDraw();
    g.resolveCheck();
    assert.equal(g.players[1].health, 0, 'pik → vyřazen');
    assert.ok(!g._afterQueueClash, 'žádná srážka pokračování');
    assert.equal(g.currentPlayerIndex, 1, 'tah se zatím neposunul');
    assert.equal(g.pendingResponse && g.pendingResponse.targetIdx, 2, 'Ironhorse pokračuje dalším cílem');
    g.handleResponse(2, null);
    g.handleResponse(0, null);
    assert.equal(g.gtrTrain.pos, 0, 'restart proběhl');
    assert.equal(g.pendingGtrEotl, null);
    assert.equal(g.currentPlayerIndex, 2, 'teprve teď je na tahu další hráč');
});

test('Ironhorse: Bart Cassidy si za zásah lízne dřív, než jde další cíl (fronta)', () => {
    const g = gtrGame(3, { specs: [{ role: 'Sheriff' }, { role: 'Outlaw', character: 'Bart Cassidy' }, { role: 'Renegade' }] });
    for (let k = 0; k < 5; k++) topDeck(g, Suits.CLUBS);
    g.gtrTrain.pos = 2;
    g._gtrAdvance(1, { cause: 'test', ret: 'PLAY' });
    g.handleResponse(0, null);
    g.handleResponse(1, null);
    assert.equal(g.phase, 'BART_DRAW', 'Bart si líže');
    assert.equal(g._afterQueuePending(), true);
    g.bartCassidyDraw(1);
    assert.equal(g.players[1].hand.length, 1);
    assert.equal(g.phase, 'RESPOND');
    assert.equal(g.pendingResponse.targetIdx, 2, 'a pak další cíl Ironhorse');
});

// ── Leland ────────────────────────────────────────────────────────────────────
test('Leland: Hokynářství od hráče na tahu, pak restart a návrat do startu tahu', () => {
    const g = gtrGame(3, { loco: 'LELAND' });
    for (let k = 0; k < 6; k++) topDeck(g, Suits.CLUBS);
    sheriffToEotl(g);
    assert.equal(g.phase, 'STORE');
    assert.equal(g.storePickerIndex, 0);
    g.pickFromStore(0); g.pickFromStore(1); g.pickFromStore(2);
    assert.deepEqual(g.players.map(p => p.hand.length), [1, 1, 1]);
    assert.equal(g.gtrTrain.loco, 'IRONHORSE', 'lokomotiva se otočila');
    assert.equal(g.gtrTrain.pos, 0);
    assert.equal(g.phase, 'DRAW', 'start tahu pokračoval');
});

test('Plnou parou vpřed ×2 s Lelandem: dvakrát Hokynářství, pak zpátky do fáze 2', () => {
    const g = gtrGame(3, { loco: 'LELAND', pos: 0 });
    for (let k = 0; k < 8; k++) topDeck(g, Suits.CLUBS);
    const i = giveGtr(g, 0, 'Plnou parou vpřed');
    assert.equal(cardPlayability(g, g.players[0], 0, g.players[0].hand[i]), true);
    g.playCard(i, { fullSteam: 'double' });
    assert.ok(g.deck.discardPile.some(c => c.name === 'Plnou parou vpřed'), 'karta je v odhozu');
    assert.equal(g.gtrTrain.pos, 3, 'vlak dojel rovnou na konečnou');
    assert.equal(g.phase, 'STORE');
    for (let k = 0; k < 3; k++) g.pickFromStore(k);
    assert.equal(g.phase, 'STORE', 'druhé Hokynářství');
    for (let k = 0; k < 3; k++) g.pickFromStore(k);
    assert.deepEqual(g.players.map(p => p.hand.length), [2, 2, 2]);
    assert.equal(g.phase, 'PLAY');
    assert.equal(g.gtrTrain.pos, 0);
    assert.equal(g.gtrTrain.loco, 'IRONHORSE');
});

test('Plnou parou vpřed „vůbec": konečná bez efektu, jen restart', () => {
    const g = gtrGame(3, { pos: 1 });
    const i = giveGtr(g, 0, 'Plnou parou vpřed');
    g.playCard(i, { fullSteam: 'cancel' });
    assert.equal(g.phase, 'PLAY');
    assert.deepEqual(g.players.map(p => p.health), [4, 4, 4], 'Ironhorse neproběhl');
    assert.equal(g.gtrTrain.pos, 0);
    assert.equal(g.gtrTrain.loco, 'LELAND');
    assert.equal(g._gtrRounds, 1);
    assert.equal(g.players[0].hand.length, 0);
    // Kronika: rozhodnutí je veřejné.
    const evts = [];
    g._onEvent = (e) => evts.push(e);
    const j = giveGtr(g, 0, 'Plnou parou vpřed');
    g.playCard(j, { fullSteam: 'cancel' });
    const fs2 = evts.find(e => e.ev === 'gtr' && e.act === 'full_steam');
    assert.match(toPublicEntry(fs2, {}).note, /neproběhne/);
});

// ── Příští stanice ────────────────────────────────────────────────────────────
test('Příští stanice: nejdřív líznutí, pak posun o stanici', () => {
    const g = gtrGame(4, { pos: 1 });
    topDeck(g, Suits.HEARTS);
    const i = giveGtr(g, 0, 'Příští stanice');
    g.playCard(i);
    assert.equal(g.phase, 'DRAW');
    assert.equal(g.gtrTrain.pos, 1, 'vlak čeká na líznutí');
    g.drawCard('deck');
    assert.equal(g.players[0].hand.length, 1);
    assert.equal(g.gtrTrain.pos, 2);
    assert.equal(g.phase, 'PLAY');
});

test('Příští stanice na konečnou: šance vzít vagon, Ironhorse a zpátky do fáze 2', () => {
    const g = gtrGame(3, { pos: 2, costs: ['BANG', 'SPADES', 'BEER'] });
    topDeck(g, Suits.HEARTS);   // líznutá karta: BANG! – zaplatí vagon u Boom Town
    const i = giveGtr(g, 0, 'Příští stanice');
    g.playCard(i);
    g.drawCard('deck');
    assert.equal(g.phase, 'GTR_EOTL_TAKE');
    const bang = g.players[0].hand[0];
    assert.equal(g.takeRailcar(0, { carIdx: 2, pay: [bang.id] }), true);
    for (let k = 0; k < 3; k++) g.handleResponse(k, null);
    assert.equal(g.phase, 'PLAY');
    assert.equal(g.gtrTrain.pos, 0);
});

// ── Vodojem ───────────────────────────────────────────────────────────────────
test('Vodojem: libovolný vagon (i čekající) zdarma, bez posunu a mimo limit', () => {
    const g = gtrGame(4, { pos: 1 });
    const waiting = g.gtrTrain.cars[2];
    assert.equal(T.gtrCarStation(g, 2), -2, 'třetí vagon ještě čeká vlevo od trati');
    const i = giveGtr(g, 0, 'Vodojem');
    assert.equal(cardPlayability(g, g.players[0], 0, g.players[0].hand[i]), true);
    // Neplatný vagon kartu odmítne – zůstane v ruce.
    g.playCard(i, { gtrCar: 7 });
    assert.equal(g.players[0].hand.length, 1);
    g.playCard(i, { gtrCar: 2 });
    assert.ok(g.players[0].board.includes(waiting));
    assert.equal(g.players[0].hand.length, 0);
    assert.ok(g.deck.discardPile.some(c => c.name === 'Vodojem'));
    assert.equal(g.gtrTrain.pos, 1, 'vlak se nehnul');
    assert.equal(g.gtrTrain.cars.length, 3, 'vlak se doplnil');
    assert.equal(T.gtrTakeLimitOk(g, 0), true, 'do limitu 1 vagonu za tah se nepočítá');
});

test('Vodojem: Plošinový vůz „na kohokoli" (placeOn); bez vlaku nehratelný', () => {
    const g = gtrGame(3, { cars: ['GTR_LUMBER', 'GTR_PRISONER', 'GTR_PRIVATE'] });
    const i = giveGtr(g, 0, 'Vodojem');
    const car = g.gtrTrain.cars[0];
    g.playCard(i, { gtrCar: 0, placeOn: 2 });
    assert.ok(g.players[2].board.includes(car));
    const h = mkGame([{ role: 'Sheriff' }, {}]);
    const j = giveGtr(h, 0, 'Vodojem');
    assert.equal(cardPlayability(h, h.players[0], 0, h.players[0].hand[j]), false);
});

// ── Bot ───────────────────────────────────────────────────────────────────────
test('bot: na konečné vagon vezme, když se vyplatí, jinak se šance vzdá', () => {
    const g = gtrGame(3, { costs: ['BANG', 'SPADES', 'BEER'], specs: [{ role: 'Sheriff', health: 2 }, {}, {}] });
    give(g, 0, CardType.BEER, { suit: Suits.HEARTS });
    sheriffToEotl(g);
    assert.equal(g.phase, 'GTR_EOTL_TAKE');
    const a = decideBotAction(g, 0, null);
    assert.ok(['gtr_take', 'gtr_eotl_pass'].includes(a.event));
    // Bez vagonu, který stojí za to, se šance vzdá.
    g.gtrTrain.cars = [];
    const b = decideBotAction(g, 0, null);
    assert.equal(b.event, 'gtr_eotl_pass');
});

test('bot: Vodojem zahraje s vagonem (payload projde serverovou kontrolou)', () => {
    const g = gtrGame(3);
    const i = giveGtr(g, 0, 'Vodojem');
    const a = decideBotAction(g, 0, null);
    assert.equal(a.event, 'play_card');
    assert.equal(a.payload.index, i);
    assert.ok(T.gtrWaterOk(g, 0, a.payload.gtrCar));
    g.playCard(a.payload.index, a.payload);
    assert.equal(g.players[0].board.length, 1);
});

// V7d: posun zdarma z předposlední stanice dotlačí vlak na konečnou. S Ironhorse, který
// se nevyplatí (u stolu sedí spojenci), by bot střelil i sám na sebe; s Ironhorse proti
// přesile nepřátel to naopak udělá rád.
test('bot: posun zdarma na konečnou s Ironhorse jen tehdy, když se Ironhorse vyplatí', () => {
    const mk = () => {
        const g = gtrGame(4, { costs: ['SPADES', 'CLUBS', 'DIAMONDS', 'BEER'], pos: 3,
                               cars: ['GTR_OBSERVATION', 'GTR_PRISONER', 'GTR_PRIVATE'] });
        give(g, 0, CardType.BEER, { suit: Suits.HEARTS });
        return g;
    };
    const g = mk();
    const opts = T.gtrTakeOptions(g, 0);
    assert.ok(opts.length && opts.every(o => o.advance), 'předpoklad: vzít jde jen s posunem zdarma');
    const allies = g.players.map((p, i) => i ? { Deputy: 1, Outlaw: 0, Renegade: 0, Sheriff: 0 } : { Sheriff: 1 });
    for (let k = 0; k < 5; k++) {
        const a = decideBotAction(g, 0, allies);
        assert.ok(!(a && a.event === 'gtr_take'), `na spojence konečnou nepouští: ${JSON.stringify(a)}`);
    }
    // Všichni ostatní jsou prokázaní nepřátelé → Ironhorse se vyplatí.
    const h = mk();
    const beliefs = h.players.map((p, i) => i ? { Outlaw: 1, Renegade: 0, Deputy: 0, Sheriff: 0 } : { Sheriff: 1 });
    const a = decideBotAction(h, 0, beliefs);
    assert.equal(a && a.event, 'gtr_take', `s přesilou nepřátel vagon vezme: ${JSON.stringify(a)}`);
    assert.equal(a.payload.advance, true);
});
