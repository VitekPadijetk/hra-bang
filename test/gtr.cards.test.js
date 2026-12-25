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
    ['Dragoon', 'Pokladna', 'Kaktus', 'K zemi!', 'Revolver s nožem', 'Nejhledanější', 'Vlaková loupež'].forEach(n => assert.ok(names.includes(n), n));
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

// ── Nejhledanější ─────────────────────────────────────────────────────────────
test('Nejhledanější: každý ve hře po řadě sejme, ♠ = −1 život bez útočníka', () => {
    const g = gtrGame(4);
    const w = gtrCard(g, 'GTR_MOST_WANTED');
    g.players.forEach(p => { p.health = 3; });
    g.playCard(handIdx(g, 0, w));
    assert.ok(!g.players[0].hand.includes(w));
    assert.equal(g.phase, 'CHECK_DRAW');
    assert.equal(g.pendingCheckDraw.reason, 'GTR_WANTED');
    assert.equal(g.pendingCheckDraw.playerIdx, 0, 'začíná hráč na tahu');
    const seq = [Suits.HEARTS, Suits.SPADES, Suits.CLUBS, Suits.SPADES];
    for (let k = 0; k < 4; k++) {
        assert.equal(g.pendingCheckDraw.playerIdx, k);
        top(g, seq[k]);
        g.triggerCheckDraw();
        g.resolveCheck();
        if (seq[k] === Suits.SPADES) {
            assert.equal(g.phase, 'DYNAMITE_DAMAGE');
            assert.equal(pendingActor(g).idx, k);
            g.takeDynamiteHit(k);
        }
    }
    assert.deepEqual(g.players.map(p => p.health), [3, 2, 3, 2]);
    assert.equal(g.phase, 'PLAY');
    assert.equal(g._gtrWanted, null);
    assert.equal(g._gtrDeferWin, false);
});

test('Nejhledanější: výhra se vyhodnotí až po posledním sejmutí', () => {
    const g = gtrGame(3, [{ role: 'Sheriff' }, { role: 'Outlaw' }, { role: 'Renegade' }]);
    const w = gtrCard(g, 'GTR_MOST_WANTED');
    g.players[1].health = 1;
    g.players[2].health = 1;
    g.playCard(handIdx(g, 0, w));
    top(g, Suits.HEARTS); g.triggerCheckDraw(); g.resolveCheck();
    top(g, Suits.SPADES); g.triggerCheckDraw(); g.resolveCheck();
    g.takeDynamiteHit(1);
    assert.ok(!g.winner, 'ještě se snímá');
    assert.equal(g.pendingCheckDraw.playerIdx, 2);
    top(g, Suits.SPADES); g.triggerCheckDraw(); g.resolveCheck();
    g.takeDynamiteHit(2);
    assert.ok(g.winner, 'po posledním vyhrál šerif');
});

// ── Vlaková loupež ────────────────────────────────────────────────────────────
test('Vlaková loupež: cíl kartu po kartě odhodí, nebo schytá BANG! (vagon jde pod balíček vagonů)', () => {
    const g = gtrGame(5);
    const rob = gtrCard(g, 'GTR_TRAIN_ROBBERY');
    const t = g.players[2];   // vzdálenost 2 – dostřel nehraje roli
    t.health = 4;
    t.hand = [];
    const car = g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === 'GTR_PRIVATE'));
    t.board.push(car);
    board(g, 2, CardType.BARREL);
    assert.equal(cardPlayability(g, g.players[0], 0, rob), true);
    const railBefore = g.deck.railcars.length;
    g.playSpecialCard(0, 2, handIdx(g, 0, rob));
    assert.equal(g.players[0].bangsPlayedThisTurn, 1, 'počítá se do limitu');
    assert.equal(g.phase, 'GTR_ROBBERY');
    assert.equal(pendingActor(g).idx, 2);
    assert.equal(T.gtrRobberyCards(t).length, 2);
    g.gtrRobberyChoose(2, car.id, false);
    assert.ok(!t.board.includes(car));
    assert.equal(g.deck.railcars.length, railBefore + 1, 'vagon pod balíček vagonů');
    assert.equal(g.phase, 'GTR_ROBBERY');
    const barrel = t.board[0];
    g.gtrRobberyChoose(2, barrel.id, true);
    assert.ok(t.board.includes(barrel), 'kartu si nechal');
    // Barel se smí použít – sejme se.
    assert.equal(g.phase, 'BARREL_DRAW');
    top(g, Suits.SPADES);
    g.triggerBarrelDraw();
    g.resolveCheck();
    assert.equal(g.phase, 'RESPOND');
    g.handleResponse(2, null);
    assert.equal(t.health, 3);
    assert.equal(g.phase, 'PLAY', 'o všech kartách rozhodl → loupež končí');
    assert.equal(g._gtrRobbery, null);
    assert.equal(bangLimitFree(g, g.players[0]), false);
});

test('Vlaková loupež: cíl bez karet ve hře – jen se odhodí; bot ji zahraje a rozhodne se', () => {
    const g = gtrGame(4);
    const rob = gtrCard(g, 'GTR_TRAIN_ROBBERY');
    g.players[1].board = [];
    g.playSpecialCard(0, 1, handIdx(g, 0, rob));
    assert.equal(g.phase, 'PLAY');
    assert.ok(!g.players[0].hand.includes(rob));

    const g2 = gtrGame(4);
    g2.players[0].hand = [];
    gtrCard(g2, 'GTR_TRAIN_ROBBERY');
    board(g2, 1, CardType.BARREL);
    board(g2, 2, CardType.BARREL);
    board(g2, 3, CardType.BARREL);
    const a = decideBotAction(g2, 0);
    assert.equal(a && a.event, 'play_special');
    g2.playSpecialCard(0, a.payload.targetIdx, a.payload.cardIdx);
    assert.equal(g2.phase, 'GTR_ROBBERY');
    const ti = a.payload.targetIdx;
    const b = decideBotAction(g2, ti);
    assert.equal(b.event, 'gtr_robbery');
    assert.ok(T.gtrRobberyOk(g2, ti, b.payload.cardId));
});

// ── Mapa ──────────────────────────────────────────────────────────────────────
test('Mapa: před líznutím ukáže vrchní 2 karty, jednu smí odhodit, druhá zůstane navrchu', () => {
    const g = gtrGame(4);
    gtrCard(g, 'GTR_MAP', 0, 'board');
    const a = mkCard(CardType.BANG, { suit: Suits.SPADES, value: '9' });
    const b = mkCard(CardType.BEER, { suit: Suits.HEARTS, value: '5' });
    g.deck.cards.push(b, a);   // a navrchu
    g.phase = 'DRAW';
    g.startDrawPhase();
    assert.equal(g.phase, 'GTR_MAP');
    assert.deepEqual(g.pendingGtrMap.cards.map(c => c.id), [a.id, b.id]);
    assert.equal(pendingActor(g).idx, 0);
    const hand = g.players[0].hand.length;
    g.gtrMapChoose(0, a.id);
    assert.equal(g.deck.discardTop().id, a.id);
    assert.equal(g.phase, 'DRAW');
    g.drawCard('deck');
    assert.ok(g.players[0].hand.some(c => c.id === b.id), 'ponechaná karta se líže první');
    assert.ok(g.players[0].hand.length > hand);
    // Podruhé za tah se nekouká.
    g.startDrawPhase();
    assert.notEqual(g.phase, 'GTR_MAP');
});

test('Mapa: nechat obě karty = pořadí balíčku se nezmění; karty soupeř nevidí', () => {
    const g = gtrGame(4);
    gtrCard(g, 'GTR_MAP', 0, 'board');
    const a = mkCard(CardType.BANG, { suit: Suits.SPADES, value: '9' });
    const b = mkCard(CardType.BEER, { suit: Suits.HEARTS, value: '5' });
    g.deck.cards.push(b, a);
    g.phase = 'DRAW';
    g.startDrawPhase();
    const installRoomService = require('../server/rooms.js');
    const io = { sockets: { sockets: new Map() }, emit() {}, to() { return { emit() {} }; } };
    const ctx = { io, cardData: [], GameState: require('../logic.js').GameState };
    installRoomService(ctx);
    const room = ctx.makeRoom('Stůl', 4, 's1', 'A', {});
    room.gameState = g;
    assert.deepEqual(ctx.roomPayload(room, 1).gameState.pendingGtrMap.cards, [null, null]);
    assert.equal(ctx.roomPayload(room, 0).gameState.pendingGtrMap.cards[0].id, a.id);
    g.gtrMapChoose(0, null);
    assert.equal(g.deck.cards[g.deck.cards.length - 1].id, a.id);
    assert.equal(g.deck.cards[g.deck.cards.length - 2].id, b.id);
    // Bot rozhodne platně.
    const g2 = gtrGame(4);
    gtrCard(g2, 'GTR_MAP', 0, 'board');
    g2.phase = 'DRAW';
    g2.startDrawPhase();
    const act = decideBotAction(g2, 0);
    assert.equal(act.event, 'gtr_map');
    assert.ok(T.gtrMapOk(g2, 0, act.payload.discardId));
});

// ── Odškodnění ────────────────────────────────────────────────────────────────
test('Odškodnění: Cat Balou na jinou kartu = majitel si po efektu lízne 1 kartu', () => {
    const g = gtrGame(4);
    gtrCard(g, 'GTR_REFUND', 1, 'board');
    board(g, 1, CardType.BARREL);
    g.players[1].hand = [];
    give(g, 0, CardType.CAT_BALOU);
    g.playSpecialCard(0, 1, g.players[0].hand.length - 1);
    assert.equal(g.phase, 'SELECTING_TARGET_CARD');
    const bi = g.players[1].board.findIndex(c => c.type === CardType.BARREL);
    g.resolveCardSelection(0, 'board', bi);
    assert.equal(g.phase, 'UHYB_DRAW');
    assert.equal(pendingActor(g).idx, 1);
    g.uhybDraw(1);
    assert.equal(g.players[1].hand.length, 1, 'lízl si 1 kartu');
    assert.equal(g.phase, 'PLAY');
});

test('Odškodnění: za sebe samo nelíže; ani za vlastní odhoz', () => {
    const g = gtrGame(4);
    const refund = gtrCard(g, 'GTR_REFUND', 1, 'board');
    g.players[1].hand = [];
    give(g, 0, CardType.CAT_BALOU);
    g.playSpecialCard(0, 1, g.players[0].hand.length - 1);
    g.resolveCardSelection(0, 'board', g.players[1].board.indexOf(refund));
    assert.equal(g.players[1].hand.length, 0);
    assert.equal(g._gtrRefund(1, 1, { effect: 'X' }), false, 'vlastní odhoz ne');
});

// ── Výhybka ───────────────────────────────────────────────────────────────────
test('Výhybka: vymění mou kartu ve hře za cizí (bez vzdálenosti), zbraň do slotu zbraně', () => {
    const g = gtrGame(5);
    const sw = gtrCard(g, 'GTR_SWITCH');
    const jail = board(g, 0, CardType.JAIL);
    const barrel = board(g, 2, CardType.BARREL);
    const dragoon = gtrCard(g, 'GTR_DRAGOON', 3, 'weapon');
    assert.equal(cardPlayability(g, g.players[0], 0, sw), true);
    assert.ok(g.gtrPlaySwitch(0, handIdx(g, 0, sw), jail.id, 2, barrel.id));
    assert.ok(g.players[0].board.includes(barrel));
    assert.ok(g.players[2].board.includes(jail));
    assert.equal(g.phase, 'PLAY');
    // Druhá výměna: můj Barel za Dragoon – Dragoon jde do slotu zbraně.
    const sw2 = gtrCard(g, 'GTR_SWITCH');
    assert.ok(g.gtrPlaySwitch(0, handIdx(g, 0, sw2), barrel.id, 3, dragoon.id));
    assert.equal(g.players[0].weapon.id, dragoon.id);
    assert.equal(g.players[3].weapon.id, -1);
    assert.ok(g.players[3].board.includes(barrel));
});

test('Výhybka: dvě karty stejného jména ani Vězení šerifovi nejdou', () => {
    const g = gtrGame(4, [{ role: 'Outlaw' }, { role: 'Sheriff' }, { role: 'Outlaw' }, { role: 'Renegade' }]);
    gtrCard(g, 'GTR_SWITCH');
    const jail = board(g, 0, CardType.JAIL);
    const myBarrel = board(g, 0, CardType.BARREL);
    const sBarrel = board(g, 1, CardType.BARREL);
    const sMustang = board(g, 2, CardType.EQUIPMENT, { name: 'Mustang' });
    assert.equal(T.gtrSwitchOk(g, 0, jail.id, 1, sBarrel.id), false, 'Vězení šerifovi ne');
    assert.equal(T.gtrSwitchOk(g, 0, jail.id, 2, sMustang.id), true);
    const g2 = gtrGame(4);
    const b1 = board(g2, 0, CardType.BARREL);
    const m1 = board(g2, 0, CardType.EQUIPMENT, { name: 'Mustang' });
    const b2 = board(g2, 1, CardType.BARREL);
    assert.equal(T.gtrSwitchOk(g2, 0, m1.id, 1, b2.id), false, 'druhý Barel ne');
    assert.equal(T.gtrSwitchOk(g2, 0, b1.id, 1, b2.id), true, 'Barel za Barel jde');
    assert.equal(T.gtrSwitchOk(g2, 0, b1.id, 0, b1.id), false, 'sám se sebou ne');
});

test('Výhybka: bot vymění svůj Dynamit za nepřítelův Barel', () => {
    const g = gtrGame(4, [{ role: 'Outlaw' }, { role: 'Sheriff' }, { role: 'Outlaw' }, { role: 'Renegade' }]);
    g.players[0].hand = [];
    gtrCard(g, 'GTR_SWITCH');
    board(g, 0, CardType.DYNAMITE);
    board(g, 1, CardType.BARREL);
    const a = decideBotAction(g, 0);
    assert.equal(a && a.event, 'gtr_switch');
    assert.equal(a.payload.targetIdx, 1);
    assert.ok(g.gtrPlaySwitch(0, a.payload.cardIdx, a.payload.mineId, a.payload.targetIdx, a.payload.theirsId));
});

// ── Pytel peněz, GTR_KINDS (Doroty / Lee Van Kliff) ─────────────────────────────
const { Deck } = require('../logic.js');
function allKinds() {
    const files = ['cards.json', 'cards.dodge_city.json', 'cards.udoli_stinu.json', 'cards.ozbrojeni.json'];
    const data = files.flatMap(f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')))
        .concat(DATA.cards);
    const d = new Deck();
    d.shuffleArray = () => {};
    d.initializeStandardDeck(data);
    const seen = new Map();
    d.cards.forEach(c => { if (!seen.has(c.name)) seen.set(c.name, c); });
    return [...seen.values()];
}

test('Pytel peněz: deskriptor kopie = paměť Lee Van Kliffa pro každý druh hnědé karty', () => {
    const g = gtrGame(4);
    let n = 0;
    allKinds().forEach(c => {
        const opts = c.discardExtra ? { deEffect: c.discardExtra }
            : (c.type === CardType.BANG || c.bangEffect) ? { asBang: true } : {};
        const brown = require('../core/cardRules.js').isBrownCard(c);
        const lvk = brown ? g._brownRepeatSpec(c, opts) : null;
        const bag = T.gtrCardSpec(c);
        const pick = (s) => s ? { effect: s.effect, aim: s.aim || null, range: s.range != null ? s.range : null } : null;
        // Výhybku, Plnou parou, Vodojem a Revolver s nožem umí jen Pytel (GTR_KINDS.bag).
        if (T.GTR_KINDS[c.name]?.bag) { assert.ok(bag && !lvk, c.name); n++; return; }
        assert.deepEqual(pick(bag), pick(lvk), c.name);
        if (bag) n++;
    });
    assert.ok(n > 20, `kopírovatelných druhů: ${n}`);
});

test('Pytel peněz: zkopíruje Pivo navrchu odhozu; sám sebe ani modrou kartu ne', () => {
    const g = gtrGame(4);
    const bag = gtrCard(g, 'GTR_MONEY_BAG');
    g.players[0].health = 2;
    g.deck.discard(mkCard(CardType.BEER, { name: 'Pivo' }));
    assert.equal(cardPlayability(g, g.players[0], 0, bag), true);
    g.playCard(handIdx(g, 0, bag));
    assert.equal(g.players[0].health, 3);
    assert.equal(g.deck.discardTop().id, bag.id);
    const bag2 = gtrCard(g, 'GTR_MONEY_BAG');
    assert.equal(cardPlayability(g, g.players[0], 0, bag2), false, 'navrchu je Pytel');
    g.deck.discard(mkCard(CardType.BARREL, { name: 'Barel' }));
    assert.equal(cardPlayability(g, g.players[0], 0, bag2), false, 'modrá karta ne');
});

test('Pytel peněz: kopie karty BANG! střílí a počítá se do limitu', () => {
    const g = gtrGame(4);
    const bag = gtrCard(g, 'GTR_MONEY_BAG');
    g.deck.discard(mkCard(CardType.BANG, { name: 'Bang!' }));
    assert.equal(T.gtrBagSpec(g).effect, 'BANG');
    g.playSpecialCard(0, 1, handIdx(g, 0, bag));
    assert.equal(g.phase, 'RESPOND');
    assert.equal(g.players[0].bangsPlayedThisTurn, 1);
    g.handleResponse(1, null);
    assert.equal(g.players[1].health, g.players[1].maxHealth - 1);
    // S vyčerpaným limitem kopie BANG! nejde.
    const bag2 = gtrCard(g, 'GTR_MONEY_BAG');
    g.deck.discard(mkCard(CardType.BANG, { name: 'Bang!' }));
    assert.equal(cardPlayability(g, g.players[0], 0, bag2), false);
});

test('Pytel peněz: bot zkopíruje Dostavník; Lee Van Kliff zopakuje Vlakovou loupež', () => {
    const g = gtrGame(4);
    g.players[0].hand = [];
    gtrCard(g, 'GTR_MONEY_BAG');
    g.deck.discard(mkCard(CardType.STAGECOACH, { name: 'Dostavník' }));
    const a = decideBotAction(g, 0);
    assert.equal(a && a.event, 'play_card');

    const h = gtrGame(4, [{ role: 'Sheriff', character: 'Lee Van Kliff' }, {}, {}, {}]);
    const rob = gtrCard(h, 'GTR_TRAIN_ROBBERY');
    board(h, 2, CardType.BARREL);
    board(h, 3, CardType.BARREL);
    h.playSpecialCard(0, 2, handIdx(h, 0, rob));
    h.gtrRobberyChoose(2, h.players[2].board[0].id, false);
    assert.equal(h.phase, 'PLAY');
    assert.equal(h._lastBrown.effect, 'GTR_ROBBERY');
    const pay = h.players[0].hand[give(h, 0, CardType.BANG)];
    assert.ok(h.useLeeVanKliff(0, pay.id, 3));
    assert.equal(h.phase, 'GTR_ROBBERY');
    assert.equal(h.pendingGtrRobbery.playerIdx, 3);
});

test('GTR_KINDS: Doroty nesmí poručit Výhybku, Plnou parou ani Vodojem; Vlakovou loupež ano', () => {
    const { dorothyCommandable } = require('../core/playability.js');
    const kinds = allKinds();
    const k = (name) => kinds.find(c => c.name === name);
    ['Výhybka', 'Plnou parou vpřed', 'Vodojem', 'Pytel peněz'].forEach(n => assert.equal(dorothyCommandable(k(n)), false, n));
    ['Vlaková loupež', 'Příští stanice', 'Nejhledanější', 'Revolver s nožem'].forEach(n => assert.equal(dorothyCommandable(k(n)), true, n));
    // Každý druh hrací karty rozšíření má v tabulce řádek.
    DATA.cards.forEach(c => assert.ok(T.GTR_KINDS[c.name], c.name));
});

// Soak to našel (seed 2501, 8 hráčů se vším): Právo západu vynutilo Revolver s nožem,
// nikdo jiný nebyl v dostřelu → pravidlo nutí střelit sám na sebe (lawSelfShootOnly),
// jenže cesta Revolveru (gtrKnifeTargetOk) cíl = útočník odmítala. Bot posílal odmítaný
// play_bang, end_turn zamykalo Právo západu → hra jen botů se zasekla.
const ffCard = (key) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.fistful.json'), 'utf8')).find(c => c.key === key);
test('Revolver s nožem pod Zúčtováním: bez cíle v dostřelu není hratelný, Právo západu tah nezamkne', () => {
    const { lawForcedCard, altBangOk } = require('../core/playability.js');
    const wws = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.divoky_zapad.json'), 'utf8'));
    const g = gtrGame(4);
    g.activeFistful = ffCard('PRAVO_ZAPADU');
    g.activeWws = wws.find(c => c.key === 'ZUCTOVANI');
    [1, 2, 3].forEach(i => board(g, i, CardType.EQUIPMENT, { effect: 'mustang' }));
    const knife = gtrCard(g, 'GTR_KNIFE_REVOLVER');
    g.players[0]._lawCardId = knife.id;
    assert.equal(altBangOk(g, g.players[0], 0, knife), false, 'Revolver se „jako BANG!" nehraje – míří se sám');
    assert.equal(cardPlayability(g, g.players[0], 0, knife), false, 'nikdo v dostřelu');
    assert.equal(lawForcedCard(g, g.players[0], 0), null, 'nic se nevynucuje');
    assert.equal(decideBotAction(g, 0).event, 'end_turn');
    g.tryEndTurn();
    assert.notEqual(g.currentPlayerIndex, 0, 'tah přešel dál');
    // S cílem v dostřelu je vynucený a bot ho pošle na něj.
    const h = gtrGame(4);
    h.activeFistful = ffCard('PRAVO_ZAPADU');
    h.activeWws = wws.find(c => c.key === 'ZUCTOVANI');
    const k2 = gtrCard(h, 'GTR_KNIFE_REVOLVER');
    h.players[0]._lawCardId = k2.id;
    assert.ok(lawForcedCard(h, h.players[0], 0));
    const act = decideBotAction(h, 0);
    assert.equal(act.event, 'play_bang');
    assert.notEqual(act.payload.targetIdx, 0);
    h.playBang(0, act.payload.targetIdx, act.payload.cardIdx);
    assert.equal(h.phase, 'RESPOND', 'server výstřel přijal');
});

test('Revolver s nožem + Právo západu: Soukromý vůz ho nezastaví, takže na sebe střílet nemusí', () => {
    const { lawSelfShootOnly } = require('../core/playability.js');
    const g = gtrGame(2, [{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    g.activeFistful = ffCard('PRAVO_ZAPADU');
    g.players[1].board.push(g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === 'GTR_PRIVATE')));
    g.players[1].hand = [];
    const knife = gtrCard(g, 'GTR_KNIFE_REVOLVER');
    assert.equal(lawSelfShootOnly(g, g.players[0], 0, knife), false, 'Revolver kartou BANG! není (R13)');
    g.players[0]._lawCardId = knife.id;
    const act = decideBotAction(g, 0);
    assert.equal(act.payload.targetIdx, 1);
    g.playBang(0, 1, handIdx(g, 0, knife));
    assert.equal(g.phase, 'RESPOND');
});
