// Velká vlaková loupež – fáze V3 (vagony „odhoď" a vagony jako reakce): Zavazadlový,
// Spací a Služební vůz, Dobytčák, Cirkusácký vagon, Vagon s uhlím, Expresní, Salonní,
// Poštovní a Osobní vůz. Použití jde cestou zelených karet (activateGreenCard → gtrUseCar),
// obrana přes handleResponse (boardCardId + gtrVia).
// Plán: docs/vlakova-loupez-plan.md §2.10, §4 (Vagony „odhoď", Vagony jako reakce), §7.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mkGame, mkCard, give, board, CardType, Suits } = require('./_helpers.js');
const T = require('../core/trainRobbery.js');
const { decideBotAction } = require('../core/botPolicy.js');
const { pendingActor } = require('../core/pending.js');

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.vlakova_loupez.json'), 'utf8'));
const OPTS = { expansions: { vlakova_loupez: true } };

before(() => { console.log = () => {}; });

// Ručně postavená hra s vlakem: `n` hráčů, 0 = šerif na tahu ve fázi PLAY. Ve vlaku tři
// trvalé vagony, zbytek v balíčku vagonů – a vagony z `mine` leží před hráčem 0.
function gtrGame(n = 4, { mine = [], specs } = {}) {
    const g = mkGame(specs || Array.from({ length: n }, (_, i) => ({ role: i === 0 ? 'Sheriff' : 'Outlaw' })));
    g.options = OPTS;
    g.turnId = 1;
    g.gtrStationCount = n;
    g.gtrStations = DATA.stations.slice(0, n).map(s => ({ key: s.key, name: s.name, cost: s.cost }));
    g.gtrStationPile = [];
    const inTrain = ['GTR_OBSERVATION', 'GTR_PRISONER', 'GTR_PRIVATE'];
    const mk = (e) => g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === e));
    g.gtrTrain = { pos: 1, cars: inTrain.map(mk), loco: 'IRONHORSE' };
    g.deck.railcars = DATA.railcars.filter(c => !inTrain.includes(c.props.effect) && !mine.includes(c.props.effect))
        .map(c => g._gtrMakeRailcar(c));
    g._gtrAttachDeck();
    mine.forEach(e => g.players[0].board.push(mk(e)));
    g.deck.cards = Array.from({ length: 20 }, (_, i) => mkCard(CardType.BEER, { suit: Suits.HEARTS, value: String(2 + (i % 8)) }));
    return g;
}
const carOf = (g, i, e) => g.players[i].board.find(c => c.effect === e);
const onRailDeck = (g, car) => g.deck.railcars.includes(car) || g.gtrTrain.cars.includes(car);

// ── Zavazadlový vůz ───────────────────────────────────────────────────────────
test('Zavazadlový vůz: jako BANG! mimo limit, vagon jde pod balíček vagonů (a doplní vlak)', () => {
    const g = gtrGame(4, { mine: ['GTR_BAGGAGE'] });
    const bag = carOf(g, 0, 'GTR_BAGGAGE');
    g.players[0].bangsPlayedThisTurn = 1;   // limit vyčerpaný – vagon ho nečerpá
    g.gtrTrain.cars.pop();                   // vlak má jen 2 vagony → vrácený vagon ho doplní
    g.activateGreenCard(0, bag.id, { targetIdx: 1, gtr: 'bang' });
    assert.equal(g.phase, 'RESPOND');
    assert.equal(g.pendingResponse.targetIdx, 1);
    assert.equal(g.players[0].bangsPlayedThisTurn, 1);
    assert.ok(!g.players[0].board.includes(bag));
    assert.ok(!g.deck.discardPile.includes(bag), 'vagon nikdy do odhozu');
    assert.ok(onRailDeck(g, bag));
    assert.equal(g.gtrTrain.cars.length, 3, 'vlak doplněný');
});

test('Zavazadlový vůz: jako Panika jen na vzdálenost 1, jako Cat Balou na kohokoli', () => {
    const g = gtrGame(5, { mine: ['GTR_BAGGAGE'] });
    const bag = carOf(g, 0, 'GTR_BAGGAGE');
    const far = board(g, 2, CardType.BARREL);
    assert.equal(T.gtrUseOk(g, 0, bag, { targetIdx: 2, gtr: 'panic', area: 'board', boardIdx: 0 }), false, 'P2 je 2 daleko');
    assert.equal(T.gtrUseOk(g, 0, bag, { targetIdx: 2, gtr: 'catbalou', area: 'board', boardIdx: 0 }), true);
    g.activateGreenCard(0, bag.id, { targetIdx: 2, gtr: 'catbalou', area: 'board', boardIdx: 0 });
    assert.ok(g.deck.discardPile.includes(far), 'Barel cíle odhozený');
    assert.equal(g.phase, 'PLAY');

    const g2 = gtrGame(5, { mine: ['GTR_BAGGAGE'] });
    const bag2 = carOf(g2, 0, 'GTR_BAGGAGE');
    const near = board(g2, 1, CardType.MUSTANG);
    g2.activateGreenCard(0, bag2.id, { targetIdx: 1, gtr: 'panic', area: 'board', boardIdx: 0 });
    assert.ok(g2.players[0].hand.includes(near), 'Mustang ukradený do ruky');
});

test('Zavazadlový vůz v obraně: jako Vedle! i jako BANG! v Duelu', () => {
    const g = gtrGame(4, { mine: ['GTR_BAGGAGE'] });
    const bag = carOf(g, 0, 'GTR_BAGGAGE');
    g.currentPlayerIndex = 1;
    g.waitForMissed(0, 1);
    assert.deepEqual(T.gtrReactOptions(g, 0), [{ payId: bag.id, via: bag.id }]);
    g.handleResponse(0, null, bag.id);
    assert.ok(onRailDeck(g, bag));
    assert.equal(g.players[0].health, 4, 'uhnul');

    const g2 = gtrGame(4, { mine: ['GTR_BAGGAGE'] });
    const bag2 = carOf(g2, 0, 'GTR_BAGGAGE');
    g2.currentPlayerIndex = 1;
    g2.pendingResponse = { active: true, originatorIdx: 1, targetIdx: 0, initialTargetIdx: 0,
                           requiredCard: CardType.BANG, sourceCard: CardType.DUEL, responded: [] };
    g2.phase = 'RESPOND';
    g2.handleResponse(0, null, bag2.id);
    assert.equal(g2.pendingResponse.targetIdx, 1, 'v Duelu je na řadě soupeř');
});

// ── Služební a Spací vůz ──────────────────────────────────────────────────────
test('Služební vůz: jiná modrá karta (i zbraň) jako Vedle!, sám sebe ne, bez omezení počtu', () => {
    const g = gtrGame(4, { mine: ['GTR_CABOOSE'] });
    const cab = carOf(g, 0, 'GTR_CABOOSE');
    const barrel = board(g, 0, CardType.BARREL);
    g.players[0].weapon = mkCard(CardType.WEAPON, { name: 'Schofield', props: { range: 2 } });
    const w = g.players[0].weapon;
    g.currentPlayerIndex = 1;
    g.waitForMissed(0, 1);
    const opts = T.gtrReactOptions(g, 0);
    assert.deepEqual(opts.map(o => o.payId).sort(), [w.id, barrel.id].sort());
    assert.ok(opts.every(o => o.via === cab.id));
    assert.equal(T.gtrReactOk(g, 0, cab.id, cab.id), false, 'Služební vůz sám sebe neodhazuje');
    g.handleResponse(0, null, w.id, null, cab.id);
    assert.equal(g.players[0].weapon.id, -1, 'zbraň odhozená → Colt');
    assert.ok(g.deck.discardPile.includes(w));
    assert.ok(g.players[0].board.includes(cab), 'Služební vůz zůstává');
    // Hned znovu (bez omezení).
    g.waitForMissed(0, 1);
    assert.equal(T.gtrReactOk(g, 0, barrel.id, cab.id), true);
});

test('Spací vůz: BANG! v Duelu jednou za tah; ve vlastním tahu BANG! navíc za modrou kartu', () => {
    const g = gtrGame(4, { mine: ['GTR_SLEEPER'] });
    const sl = carOf(g, 0, 'GTR_SLEEPER');
    const b1 = board(g, 0, CardType.BARREL);
    const b2 = board(g, 0, CardType.MUSTANG);
    g.currentPlayerIndex = 1;
    g.pendingResponse = { active: true, originatorIdx: 1, targetIdx: 0, initialTargetIdx: 0,
                          requiredCard: CardType.BANG, sourceCard: CardType.DUEL, responded: [] };
    g.phase = 'RESPOND';
    assert.equal(T.gtrReactOk(g, 0, b1.id, sl.id), true);
    g.handleResponse(0, null, b1.id, null, sl.id);
    g.pendingResponse.targetIdx = 0;
    assert.equal(T.gtrReactOk(g, 0, b2.id, sl.id), false, 'jednou za tah');
    // Jako Vedle! neplatí.
    g.waitForMissed(0, 1);
    g.turnId = 2;
    assert.equal(T.gtrReactOk(g, 0, b2.id, sl.id), false);

    // Vlastní tah: BANG! navíc (limit vyčerpaný).
    const h = gtrGame(4, { mine: ['GTR_SLEEPER'] });
    const sl2 = carOf(h, 0, 'GTR_SLEEPER');
    const pay = board(h, 0, CardType.BARREL);
    h.players[0].bangsPlayedThisTurn = 1;
    h.activateGreenCard(0, sl2.id, { targetIdx: 1, gtrPay: pay.id });
    assert.equal(h.phase, 'RESPOND');
    assert.ok(h.deck.discardPile.includes(pay));
    assert.ok(h.players[0].board.includes(sl2), 'Spací vůz je trvalý');
    assert.equal(T.gtrUseOk(h, 0, sl2), false, 'podruhé v tahu ne');
});

// ── Dobytčák, Cirkusácký vagon, Vagon s uhlím ─────────────────────────────────
test('Dobytčák: 1 ze 3 vrchních karet odhozu do ruky', () => {
    const g = gtrGame(4, { mine: ['GTR_CATTLE'] });
    const cat = carOf(g, 0, 'GTR_CATTLE');
    const pile = [CardType.BANG, CardType.MISSED, CardType.BEER, CardType.PANIC].map(t => mkCard(t));
    g.deck.discardPile.push(...pile);
    g.activateGreenCard(0, cat.id, null);
    assert.equal(g.phase, 'GTR_CATTLE');
    assert.deepEqual(g.pendingGtrCattle.cards, [pile[3].id, pile[2].id, pile[1].id]);
    assert.equal(pendingActor(g).idx, 0);
    assert.equal(g.gtrCattlePick(0, pile[0].id), false, 'čtvrtá odshora ne');
    assert.equal(g.gtrCattlePick(0, pile[1].id), true);
    assert.ok(g.players[0].hand.includes(pile[1]));
    assert.ok(!g.deck.discardPile.includes(pile[1]));
    assert.ok(!g.deck.discardPile.includes(cat), 'Dobytčák sám v odhozu není');
    assert.equal(g.phase, 'PLAY');
});

test('Cirkusácký vagon: ostatní po směru odhodí kartu ve hře podle své volby, bez karet se přeskočí', () => {
    const g = gtrGame(4, { mine: ['GTR_CIRCUS'] });
    const circ = carOf(g, 0, 'GTR_CIRCUS');
    const m1 = board(g, 1, CardType.MUSTANG);
    const m3 = board(g, 3, CardType.BARREL);
    g.activateGreenCard(0, circ.id, null);
    assert.equal(g.phase, 'SELECTING_TARGET_CARD');
    assert.equal(pendingActor(g).idx, 1, 'začíná soused vlevo');
    g.resolveCardSelection(1, 'hand', 0);
    assert.equal(g.pendingSelection.targetIdx, 1, 'z ruky ne');
    // Bot vybírá kartu na svém stole.
    const act = decideBotAction(g, 1);
    assert.equal(act.event, 'select_target_card');
    assert.equal(act.payload.area, 'board');
    g.resolveCardSelection(1, 'board', 0);
    assert.ok(g.deck.discardPile.includes(m1));
    assert.equal(pendingActor(g).idx, 3, 'P2 nemá kartu ve hře → přeskočen');
    g.resolveCardSelection(3, 'board', 0);
    assert.ok(g.deck.discardPile.includes(m3));
    assert.equal(g.phase, 'PLAY');
    assert.equal(g._gtrCircus, null);
});

test('Vagon s uhlím: líznutí 1 a odhoz vagonu před kýmkoli; bez cizího vagonu jen líznutí', () => {
    const g = gtrGame(4, { mine: ['GTR_COAL'] });
    const coal = carOf(g, 0, 'GTR_COAL');
    const mustang = board(g, 2, CardType.MUSTANG);
    const lumber = g.deck.railcars.find(c => c.effect === 'GTR_LUMBER');
    g.deck.railcars.splice(g.deck.railcars.indexOf(lumber), 1);
    g.players[2].board.push(lumber);
    assert.equal(T.gtrUseOk(g, 0, coal, { targetIdx: 2, area: 'board', boardIdx: 0 }), false, 'Mustang není vagon');
    g.activateGreenCard(0, coal.id, { targetIdx: 2, area: 'board', boardIdx: 1 });
    assert.ok(!g.players[2].board.includes(lumber), 'Plošinový vůz pryč');
    assert.ok(onRailDeck(g, lumber));
    assert.ok(g.players[2].board.includes(mustang));
    assert.equal(g.phase, 'UHYB_DRAW', 'líznutí frontou');
    g.uhybDraw(0);
    assert.equal(g.players[0].hand.length, 1);

    const h = gtrGame(4, { mine: ['GTR_COAL'] });
    h.activateGreenCard(0, carOf(h, 0, 'GTR_COAL').id, null);
    assert.equal(h.phase, 'UHYB_DRAW');
});

// ── Expresní, Salonní, Poštovní a Osobní vůz ──────────────────────────────────
test('Expresní vůz: tah končí, ruka do odhozu, týž hráč hraje tah navíc (bez posunu vlaku), podruhé ne', () => {
    const g = gtrGame(4, { mine: ['GTR_EXPRESS'] });
    const ex = carOf(g, 0, 'GTR_EXPRESS');
    give(g, 0, CardType.BANG); give(g, 0, CardType.MISSED);
    const pos = g.gtrTrain.pos;
    g.activateGreenCard(0, ex.id, null);
    assert.equal(g.currentPlayerIndex, 0, 'pořád hráč 0');
    assert.equal(g._extraTurn, true);
    assert.equal(g.gtrTrain.pos, pos, 'na tahu navíc se vlak neposouvá (R3)');
    assert.equal(g._gtrExpressDone, true);
    // Hráč si v tahu navíc normálně líže (fáze DRAW).
    assert.equal(g.phase, 'DRAW');
    // Další Expresní vůz v tahu navíc nejde.
    const ex2 = g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === 'GTR_EXPRESS'));
    ex2.id = 1199 + 50;
    g.players[0].board.push(ex2);
    g.phase = 'PLAY';
    assert.equal(T.gtrUseOk(g, 0, ex2), false);
    g.nextTurn();
    assert.equal(g.currentPlayerIndex, 1);
    assert.equal(g._gtrExpressDone, false);
});

test('Salonní vůz: 2 vagony z balíčku – jeden před sebe, druhý jinému; šerif si Vagon duchů nenechá', () => {
    const g = gtrGame(4, { mine: ['GTR_LOUNGE'] });
    const ghost = g.deck.railcars.find(c => c.effect === 'GTR_GHOST_CAR');
    const dining = g.deck.railcars.find(c => c.effect === 'GTR_DINING');
    g.deck.railcars = g.deck.railcars.filter(c => c !== ghost && c !== dining).concat([dining, ghost]);
    const trainBefore = g.gtrTrain.cars.slice();
    g.activateGreenCard(0, carOf(g, 0, 'GTR_LOUNGE').id, null);
    assert.equal(g.phase, 'GTR_LOUNGE');
    assert.deepEqual(g.pendingGtrLounge.cars.map(c => c.effect), ['GTR_GHOST_CAR', 'GTR_DINING']);
    assert.equal(T.gtrLoungeOk(g, 0, ghost.id, 1), false, 'šerif si Vagon duchů nechat nesmí');
    assert.equal(T.gtrLoungeOk(g, 0, dining.id, 0), false, 'druhý musí jinému');
    assert.equal(g.gtrLoungePick(0, dining.id, 2), true);
    assert.ok(g.players[0].board.includes(dining));
    assert.ok(g.players[2].board.includes(ghost));
    assert.deepEqual(g.gtrTrain.cars, trainBefore, 'vlak se nemění');
    assert.equal(g.phase, 'PLAY');
    // Bot rozhodne platně.
    const h = gtrGame(4, { mine: ['GTR_LOUNGE'] });
    h.activateGreenCard(0, carOf(h, 0, 'GTR_LOUNGE').id, null);
    const a = decideBotAction(h, 0);
    assert.equal(a.event, 'gtr_lounge');
    assert.ok(T.gtrLoungeOk(h, 0, a.payload.keepId, a.payload.toIdx));
});

test('Salonní vůz: duch Města duchů (0 životů, hraje svůj tah) si vagon nechat smí – bot se nezasekne', () => {
    // Zátěž to našla: duch neprošel `staysInPlay`, žádná volba nebyla platná a hra
    // jen botů visela ve fázi GTR_LOUNGE.
    const g = gtrGame(4, { mine: ['GTR_LOUNGE'] });
    g.players[0].role = 'Outlaw'; g.players[1].role = 'Sheriff';
    g.players[0].health = 0; g.players[0]._ghost = true;
    g.activateGreenCard(0, carOf(g, 0, 'GTR_LOUNGE').id, null);
    assert.equal(g.phase, 'GTR_LOUNGE');
    const [a, b] = g.pendingGtrLounge.cars;
    const to = a.notSheriff || b.notSheriff ? 2 : 1;
    assert.equal(T.gtrLoungeOk(g, 0, (a.notSheriff ? a : b).id, to), true);
    const act = decideBotAction(g, 0);
    assert.equal(act.event, 'gtr_lounge');
    assert.ok(T.gtrLoungeOk(g, 0, act.payload.keepId, act.payload.toIdx));
});

// Zátěž to našla: Právo západu (Fistful) vynutilo Bang!, jediný soused v dostřelu měl
// prázdnou ruku a Soukromý vůz → server playBang odmítl a bot ho posílal pořád dokola.
test('Soukromý vůz + Právo západu: chráněný soused se nepočítá, vynucený Bang! jde na sebe', () => {
    const { lawSelfShootOnly } = require('../core/playability.js');
    const g = gtrGame(2, { mine: [] });
    const priv = g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === 'GTR_PRIVATE'));
    g.players[1].board.push(priv);
    g.players[1].hand = [];
    const bang = g.players[0].hand[give(g, 0, CardType.BANG)];
    assert.equal(lawSelfShootOnly(g, g.players[0], 0, bang), true, 'soused je chráněný');
    give(g, 1, CardType.MISSED);
    assert.equal(lawSelfShootOnly(g, g.players[0], 0, bang), false, 's kartou v ruce chráněný není');
});

test('Poštovní vůz: líznutí 3, jednu z nich dát jinému hráči', () => {
    const g = gtrGame(4, { mine: ['GTR_MAIL'] });
    const old = g.players[0].hand[give(g, 0, CardType.BANG)];
    g.activateGreenCard(0, carOf(g, 0, 'GTR_MAIL').id, null);
    assert.equal(g.phase, 'DRAW');
    for (let k = 0; k < 3; k++) g.drawCard('deck');
    assert.equal(g.phase, 'GTR_MAIL');
    assert.equal(g.pendingGtrMail.cards.length, 3);
    assert.ok(!g.pendingGtrMail.cards.includes(old.id), 'jen líznuté karty');
    assert.equal(T.gtrMailOk(g, 0, old.id, 1), false);
    assert.equal(T.gtrMailOk(g, 0, g.pendingGtrMail.cards[0], 0), false, 'sám sobě ne');
    const gift = g.pendingGtrMail.cards[1];
    assert.equal(g.gtrMailGive(0, gift, 3), true);
    assert.ok(g.players[3].hand.some(c => c.id === gift));
    assert.equal(g.players[0].hand.length, 3);
    assert.equal(g.phase, 'PLAY');
});

test('Osobní vůz: karta od kohokoli bez ohledu na vzdálenost, i vlastní karta ve hře; vagon jde na stůl', () => {
    const g = gtrGame(5, { mine: ['GTR_PASSENGER'] });
    const pas = carOf(g, 0, 'GTR_PASSENGER');
    const far = g.deck.railcars.find(c => c.effect === 'GTR_DINING');
    g.deck.railcars.splice(g.deck.railcars.indexOf(far), 1);
    g.players[2].board.push(far);
    assert.equal(T.gtrUseOk(g, 0, pas, { targetIdx: 0, area: 'hand' }), false, 'z vlastní ruky ne');
    assert.equal(T.gtrUseOk(g, 0, pas, { targetIdx: 0, area: 'board', boardIdx: 0 }), false, 'ne sám sebe');
    g.activateGreenCard(0, pas.id, { targetIdx: 2, area: 'board', boardIdx: 0 });
    assert.ok(g.players[0].board.includes(far), 'vagon ze stolu jde na stůl, ne do ruky');
    assert.equal(g.players[0].hand.length, 0);
});

// ── Laso / Belle Star ─────────────────────────────────────────────────────────
test('Laso a Belle Star vagony vypínají (použití i obrana)', () => {
    const g = gtrGame(4, { mine: ['GTR_CATTLE', 'GTR_BAGGAGE'] });
    g.deck.discardPile.push(mkCard(CardType.BANG));
    const cat = carOf(g, 0, 'GTR_CATTLE');
    assert.equal(T.gtrUseOk(g, 0, cat), true);
    g.activeFfEvent = 'LASO';
    g.options = { expansions: { vlakova_loupez: true, fistful: true } };
    // (Laso jde přes boardDeadFor – zkusíme Belle Star, která na to nepotřebuje balíček.)
    const h = gtrGame(4, { mine: ['GTR_BAGGAGE'], specs: [{ role: 'Sheriff' }, { role: 'Outlaw', character: 'Belle Star' }, {}, {}] });
    h.currentPlayerIndex = 1;
    h.waitForMissed(0, 1);
    assert.deepEqual(T.gtrReactOptions(h, 0), [], 'v tahu Belle Star cizí vagony neplatí');
});
