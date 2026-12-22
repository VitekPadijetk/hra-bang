// Velká vlaková loupež – fáze V5 (hrací karty): Dragoon, Pokladna, Kaktus, K zemi!,
// Revolver s nožem (a další druhy, jak přibývají).
// Plán: docs/vlakova-loupez-plan.md §4 (Hrací karty), §7.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mkGame, mkCard, give, board, CardType, Suits } = require('./_helpers.js');
const T = require('../core/trainRobbery.js');
const { cardPlayability, playsAsMissed, bangLimitFree } = require('../core/playability.js');
const { decideBotAction } = require('../core/botPolicy.js');
const { pendingActor } = require('../core/pending.js');

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.vlakova_loupez.json'), 'utf8'));
const OPTS = { expansions: { vlakova_loupez: true } };

before(() => { console.log = () => {}; });

// Ručně postavená hra s vlakem: `n` hráčů, 0 = šerif na tahu ve fázi PLAY.
function gtrGame(n = 4, specs) {
    const g = mkGame(specs || Array.from({ length: n }, (_, i) => ({ role: i === 0 ? 'Sheriff' : 'Outlaw' })));
    g.options = OPTS;
    g.turnId = 1;
    g.gtrStationCount = n;
    g.gtrStations = DATA.stations.slice(0, n).map(s => ({ key: s.key, name: s.name, cost: s.cost }));
    g.gtrStationPile = DATA.stations.slice(n).map(s => ({ key: s.key, name: s.name, cost: s.cost }));
    const inTrain = ['GTR_OBSERVATION', 'GTR_PRISONER', 'GTR_DINING'];
    const mk = (e) => g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === e));
    g.gtrTrain = { pos: 1, cars: inTrain.map(mk), loco: 'IRONHORSE' };
    g.deck.railcars = DATA.railcars.filter(c => !inTrain.includes(c.props.effect)).map(c => g._gtrMakeRailcar(c));
    g._gtrAttachDeck();
    g.deck.cards = Array.from({ length: 20 }, (_, i) => mkCard(CardType.BEER, { suit: Suits.CLUBS, value: String(2 + (i % 8)) }));
    return g;
}
// Hrací karta rozšíření z dat (typ přes CardType, `effect` z props).
function gtrCard(g, effect, idx = 0, where = 'hand') {
    const d = DATA.cards.find(c => c.props.effect === effect);
    const c = new (require('../logic.js').Card)(d.id, d.name, CardType[d.type] || d.type, Suits[d.suit], d.value, d.props || {});
    c.effect = d.props.effect;
    if (where === 'hand') g.players[idx].hand.push(c);
    else if (where === 'weapon') g.players[idx].weapon = c;
    else g.players[idx].board.push(c);
    return c;
}
const top = (g, suit, value = '5') => g.deck.cards.push(mkCard(CardType.BANG, { suit, value }));
const handIdx = (g, i, c) => g.players[i].hand.indexOf(c);

test('hotové druhy V5 jdou do balíčku (GTR_CARDS_READY)', () => {
    const names = T.gtrReadyCards(DATA).map(c => c.name);
    ['Dragoon', 'Pokladna', 'Kaktus', 'K zemi!', 'Revolver s nožem'].forEach(n => assert.ok(names.includes(n), n));
});

// ── Dragoon ───────────────────────────────────────────────────────────────────
test('Dragoon: dostřel 2 a 1 karta BANG! navíc za tah (Laso ho vypíná)', () => {
    const g = gtrGame(5);
    gtrCard(g, 'GTR_DRAGOON', 0, 'weapon');
    const me = g.players[0];
    assert.equal(T.gtrDragoonExtra(g, me), 1);
    give(g, 0, CardType.BANG); give(g, 0, CardType.BANG); give(g, 0, CardType.BANG);
    g.playBang(0, 2, 0);   // P2 je ve vzdálenosti 2 – dostřel Dragoonu
    assert.equal(g.phase, 'RESPOND');
    g.handleResponse(2, null);
    assert.equal(me.bangsPlayedThisTurn, 1);
    assert.equal(bangLimitFree(g, me), true, 'druhý BANG! smí');
    g.playBang(0, 1, 0);
    g.handleResponse(1, null);
    assert.equal(me.bangsPlayedThisTurn, 2);
    assert.equal(bangLimitFree(g, me), false, 'třetí už ne');
    const before = me.hand.length;
    g.playBang(0, 1, 0);
    assert.equal(me.hand.length, before, 'třetí BANG! server odmítne');
    // Laso (Fistful): karty ve hře nemají efekt.
    g.activeFistful = { key: 'LASO' };
    assert.equal(T.gtrDragoonExtra(g, me), 0);
});

// ── Pokladna ──────────────────────────────────────────────────────────────────
test('Pokladna: vykládá se před sebe a na konci tahu si majitel lízne 1 kartu', () => {
    const g = gtrGame(4);
    const box = gtrCard(g, 'GTR_STRONGBOX');
    assert.equal(cardPlayability(g, g.players[0], 0, box), true);
    g.playCard(handIdx(g, 0, box));
    assert.ok(g.players[0].board.includes(box));
    assert.equal(cardPlayability(g, g.players[0], 0, gtrCard(g, 'GTR_STRONGBOX')), false, 'druhá Pokladna ne');
    g.players[0].hand = [];
    g.tryEndTurn();
    assert.equal(g.phase, 'UHYB_DRAW');
    assert.equal(g.pendingUhybDraw.playerIdx, 0);
    assert.equal(g.pendingUhybDraw.label, 'Pokladna');
    assert.equal(pendingActor(g).idx, 0);
    g.uhybDraw(0);
    assert.equal(g.players[0].hand.length, 1, 'líznutá karta');
    assert.equal(g.currentPlayerIndex, 1, 'tah se posunul');
});

test('Pokladna: lízne si i ten, komu tah vzalo Vězení', () => {
    const g = gtrGame(4);
    g.currentPlayerIndex = 1;
    gtrCard(g, 'GTR_STRONGBOX', 1, 'board');
    const jail = board(g, 1, CardType.JAIL);
    g.phase = 'PLAY';
    g.handleStartOfTurnChecks();
    assert.equal(g.phase, 'CHECK_DRAW');
    top(g, Suits.SPADES);   // ne srdce → zůstává ve Vězení
    g.triggerCheckDraw();
    g.resolveCheck();
    assert.ok(!g.players[1].board.includes(jail));
    assert.equal(g.phase, 'UHYB_DRAW');
    assert.equal(g.pendingUhybDraw.playerIdx, 1);
    g.uhybDraw(1);
    assert.equal(g.currentPlayerIndex, 2);
});

// ── Kaktus ────────────────────────────────────────────────────────────────────
test('Kaktus: uhne jako Vedle! a sejme – ♥/♦ = +1 život (na plných životech se nesnímá)', () => {
    const g = gtrGame(4, [{ role: 'Sheriff' }, { role: 'Outlaw', health: 2 }, {}, {}]);
    const cactus = gtrCard(g, 'GTR_CACTUS', 1);
    assert.equal(playsAsMissed(g, g.players[1], cactus), true);
    assert.equal(cardPlayability(g, g.players[0], 0, gtrCard(g, 'GTR_CACTUS', 0)), false, 've svém tahu ne');
    give(g, 0, CardType.BANG);
    g.playBang(0, 1, g.players[0].hand.length - 1);
    g.handleResponse(1, handIdx(g, 1, cactus));
    assert.equal(g.players[1].health, 2, 'uhnul');
    assert.equal(g.phase, 'CHECK_DRAW');
    assert.equal(g.pendingCheckDraw.reason, 'GTR_CACTUS');
    assert.equal(pendingActor(g).idx, 1);
    top(g, Suits.DIAMONDS);
    g.triggerCheckDraw();
    g.resolveCheck();
    assert.equal(g.players[1].health, 3, '♦ → +1 život');
    assert.equal(g.phase, 'PLAY');
    assert.equal(g.currentPlayerIndex, 0);

    // Plné životy: sejmutí nemá smysl, hra rovnou pokračuje.
    const g2 = gtrGame(4);
    const c2 = gtrCard(g2, 'GTR_CACTUS', 1);
    give(g2, 0, CardType.BANG);
    g2.playBang(0, 1, g2.players[0].hand.length - 1);
    g2.handleResponse(1, handIdx(g2, 1, c2));
    assert.equal(g2.phase, 'PLAY');
});

test('Kaktus není karta Vedle!: stanici Vedle! nezaplatí a Calamity Janet ho jako BANG! nehraje', () => {
    const g = gtrGame(4, [{ role: 'Sheriff', character: 'Calamity Janet' }, {}, {}, {}]);
    const cactus = gtrCard(g, 'GTR_CACTUS');
    assert.equal(T.gtrCardPays(g, 0, 'MISSED', cactus), false);
    assert.equal(T.gtrCardPays(g, 0, 'BANG', cactus), false);
});

// ── K zemi! ───────────────────────────────────────────────────────────────────
test('K zemi!: uhne a vezme si kartu BANG!, proti které uhnul', () => {
    const g = gtrGame(4);
    const ev = gtrCard(g, 'GTR_EVADED', 1);
    const bi = give(g, 0, CardType.BANG);
    const bang = g.players[0].hand[bi];
    g.playBang(0, 1, bi);
    g.handleResponse(1, handIdx(g, 1, ev));
    assert.equal(g.players[1].health, 4);
    assert.ok(g.players[1].hand.includes(bang), 'BANG! v ruce obránce');
    assert.ok(!g.deck.discardPile.includes(bang));
    assert.ok(g.deck.discardPile.includes(ev), 'K zemi! v odhozu');
    assert.equal(g.phase, 'PLAY');
});

test('K zemi! proti Kulometu: Kulomet si vezme první, kdo K zemi! zahraje', () => {
    const g = gtrGame(4);
    const ev1 = gtrCard(g, 'GTR_EVADED', 1);
    const ev2 = gtrCard(g, 'GTR_EVADED', 2);
    const gi = give(g, 0, CardType.GATLING);
    const gat = g.players[0].hand[gi];
    g.playCard(gi);
    assert.equal(g.pendingResponse.targetIdx, 1);
    g.handleResponse(1, handIdx(g, 1, ev1));
    assert.ok(g.players[1].hand.includes(gat));
    assert.equal(g.pendingResponse.targetIdx, 2);
    g.handleResponse(2, handIdx(g, 2, ev2));
    assert.ok(!g.players[2].hand.includes(gat), 'druhý už nic');
});

test('K zemi! proti Ironhorse kartu nebere (žádná nebyla zahraná)', () => {
    const g = gtrGame(4);
    const ev = gtrCard(g, 'GTR_EVADED', 1);
    const before = g.deck.discardPile.length;
    g._beginBangResolution(null, 1, false, 'Ironhorse');
    g.handleResponse(1, handIdx(g, 1, ev));
    assert.equal(g.players[1].hand.length, 0);
    assert.equal(g.deck.discardPile.length, before + 1);
});

// ── Revolver s nožem ──────────────────────────────────────────────────────────
test('Revolver s nožem: do limitu BANG! se počítá, J–A ho po výstřelu vrátí do ruky', () => {
    const g = gtrGame(4);
    const knife = gtrCard(g, 'GTR_KNIFE_REVOLVER');
    assert.equal(cardPlayability(g, g.players[0], 0, knife), true);
    g.playBang(0, 1, handIdx(g, 0, knife));
    assert.equal(g.players[0].bangsPlayedThisTurn, 1);
    assert.equal(g.phase, 'RESPOND');
    g.handleResponse(1, null);           // schytá zásah
    assert.equal(g.players[1].health, 3);
    assert.equal(g.phase, 'CHECK_DRAW');
    assert.equal(g.pendingCheckDraw.reason, 'GTR_KNIFE');
    assert.equal(g.pendingCheckDraw.playerIdx, 0, 'snímá majitel');
    top(g, Suits.CLUBS, 'Q');
    g.triggerCheckDraw();
    g.resolveCheck();
    assert.ok(g.players[0].hand.includes(knife), 'Q → zpátky do ruky');
    assert.equal(g.phase, 'PLAY');
    // Limit je vyčerpaný – podruhé ho zahrát nejde (a BANG! taky ne).
    assert.equal(cardPlayability(g, g.players[0], 0, knife), false);
});

test('Revolver s nožem: nízká karta = zůstává v odhozu; s K zemi! si ho vezme obránce', () => {
    const g = gtrGame(4);
    const knife = gtrCard(g, 'GTR_KNIFE_REVOLVER');
    const ev = gtrCard(g, 'GTR_EVADED', 1);
    g.playBang(0, 1, handIdx(g, 0, knife));
    g.handleResponse(1, handIdx(g, 1, ev));
    assert.ok(!g.players[1].hand.includes(knife), 'K zemi! čeká, až Revolver sejme');
    assert.equal(g.pendingCheckDraw.reason, 'GTR_KNIFE');
    top(g, Suits.HEARTS, '4');
    g.triggerCheckDraw();
    g.resolveCheck();
    assert.ok(g.players[1].hand.includes(knife), 'nevrátil se → bere ho obránce');
    assert.equal(g.phase, 'PLAY');

    const g2 = gtrGame(4);
    const k2 = gtrCard(g2, 'GTR_KNIFE_REVOLVER');
    const ev2 = gtrCard(g2, 'GTR_EVADED', 1);
    g2.playBang(0, 1, handIdx(g2, 0, k2));
    g2.handleResponse(1, handIdx(g2, 1, ev2));
    top(g2, Suits.HEARTS, 'A');
    g2.triggerCheckDraw();
    g2.resolveCheck();
    assert.ok(g2.players[0].hand.includes(k2), 'A → majiteli');
    assert.ok(!g2.players[1].hand.includes(k2));
});

test('Revolver s nožem není karta BANG!: Soukromý vagon nechrání, Slab chce jen jedno Vedle!', () => {
    const g = gtrGame(4, [{ role: 'Sheriff', character: 'Slab the Killer' }, {}, {}, {}]);
    const priv = g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === 'GTR_PRIVATE'));
    g.players[1].board.push(priv);
    g.players[1].hand = [];
    const knife = gtrCard(g, 'GTR_KNIFE_REVOLVER');
    assert.equal(T.gtrKnifeTargetOk(g, 0, 1), true);
    g.playBang(0, 1, handIdx(g, 0, knife));
    assert.equal(g.phase, 'RESPOND');
    assert.equal(g.missesRequired, 1, 'Slab nechce 2× Vedle!');
    // Na sebe nejde.
    const g2 = gtrGame(4);
    gtrCard(g2, 'GTR_KNIFE_REVOLVER');
    assert.equal(T.gtrKnifeTargetOk(g2, 0, 0), false);
});

test('bot zahraje Revolver s nožem i Pokladnu', () => {
    const g = gtrGame(4);
    g.players[0].hand = [];
    gtrCard(g, 'GTR_KNIFE_REVOLVER');
    const a = decideBotAction(g, 0);
    assert.equal(a && a.event, 'play_bang');
    const g2 = gtrGame(4);
    g2.players[0].hand = [];
    gtrCard(g2, 'GTR_STRONGBOX');
    const b = decideBotAction(g2, 0);
    assert.equal(b && b.event, 'play_card');
});
