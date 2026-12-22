// Velká vlaková loupež – fáze V4: Vagon duchů = Duch z Údolí stínů (plán §2.11).
// „Tuto kartu lze zahrát na kohokoli kromě Šerifa. Pokud máš být vyřazen, zůstáváš místo
// toho ve hře, ale nemůžeš získat ani ztratit žádné životy." + CZ pravidla (podklad §11):
// i na vyřazeného (vrací se do hry), ztráta vagonu s nulou = vypadá hned (bez odměny),
// šerif, který ho získá, ho musí vyložit před jiného hráče.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mkGame, mkCard, give, topDeck, CardType, Suits } = require('./_helpers.js');
const T = require('../core/trainRobbery.js');
const { isVosGhost, staysInPlay, isInPlay, hasDuchCard } = require('../core/distance.js');
const { decideBotAction } = require('../core/botPolicy.js');
const { pendingActor } = require('../core/pending.js');

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.vlakova_loupez.json'), 'utf8'));
const OPTS = { expansions: { vlakova_loupez: true } };

before(() => { console.log = () => {}; });

// Hra s vlakem (vzor test/gtr.cars.test.js): 0 = šerif na tahu ve fázi PLAY.
function gtrGame(specs) {
    const g = mkGame(specs);
    g.options = OPTS;
    g.turnId = 1;
    const n = specs.length;
    g.gtrStationCount = n;
    g.gtrStations = DATA.stations.slice(0, n).map(s => ({ key: s.key, name: s.name, cost: s.cost }));
    g.gtrStationPile = [];
    const inTrain = ['GTR_OBSERVATION', 'GTR_PRISONER', 'GTR_PRIVATE'];
    const mk = (e) => g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === e));
    g.gtrTrain = { pos: 1, cars: inTrain.map(mk), loco: 'IRONHORSE' };
    g.deck.railcars = DATA.railcars.filter(c => !inTrain.includes(c.props.effect) && c.props.effect !== 'GTR_GHOST_CAR')
        .map(c => g._gtrMakeRailcar(c));
    g._gtrAttachDeck();
    g.deck.cards = Array.from({ length: 20 }, (_, i) => mkCard(CardType.BEER, { suit: Suits.HEARTS, value: String(2 + (i % 8)) }));
    g._ghostCar = g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === 'GTR_GHOST_CAR'));
    return g;
}
const FOUR = [{ role: 'Sheriff' }, { role: 'Outlaw' }, { role: 'Outlaw' }, { role: 'Renegade' }];

test('Vagon duchů: živý držitel je normální hráč, Duchem je až na nule', () => {
    const g = gtrGame(FOUR);
    g.players[1].board.push(g._ghostCar);
    assert.equal(hasDuchCard(g.players[1]), true);
    assert.equal(isVosGhost(g.players[1]), false, 'živý držitel není Duch');
    g.players[1].health = 0;
    assert.equal(isVosGhost(g.players[1]), true);
    assert.equal(staysInPlay(g.players[1]), true);
});

test('Vagon duchů: místo vyřazení zůstává ve hře s nulou – bez odhalení role, odměny a ztráty karet', () => {
    const g = gtrGame(FOUR);
    const p = g.players[1];
    p.board.push(g._ghostCar);
    p.health = 1;
    give(g, 1, CardType.BEER);
    g.handleDamage(1, 0);
    assert.equal(p.health, 0);
    assert.equal(isVosGhost(p), true);
    assert.ok(!p._roleRevealed, 'role zůstává tajná – nebyl vyřazen');
    assert.equal(p.hand.length, 1, 'ruka zůstala');
    assert.ok(p.board.includes(g._ghostCar), 'vagon zůstal');
    assert.ok(!g.specialActionQueue.some(a => a.type === 'KILL_REWARD'), 'žádná odměna za banditu');
    assert.ok(!g.winner);
    // Další zásah ho míjí (nemůže ztratit život).
    g.handleDamage(1, 0);
    assert.equal(p.health, 0);
    assert.equal(isInPlay(p), true);
});

test('Vagon duchů: Bart Cassidy si za zásah, po kterém zůstal Duchem, lízne', () => {
    const g = gtrGame([{ role: 'Sheriff' }, { role: 'Outlaw', character: 'Bart Cassidy' }, { role: 'Outlaw' }]);
    g.players[1].board.push(g._ghostCar);
    g.players[1].health = 1;
    g.handleDamage(1, 0);
    assert.ok(g.specialActionQueue.some(a => a.type === 'BART_DRAW' && a.playerIdx === 1));
});

test('Vagon duchů: ztráta vagonu s nulou životů = odchod ze hry bez odměny', () => {
    const g = gtrGame(FOUR);
    const p = g.players[1];
    p.board.push(g._ghostCar);
    p.health = 1;
    g.handleDamage(1, 0);
    assert.equal(isVosGhost(p), true);
    // Kdokoli ho sebere (tady napřímo – cest je deset, úklid je jeden).
    p.board.splice(p.board.indexOf(g._ghostCar), 1);
    g.deck.discard(g._ghostCar);
    assert.equal(g._vosGhostSettle(), false);
    assert.equal(isInPlay(p), false);
    assert.equal(p.board.length + p.hand.length, 0, 'karty do odhozu');
    assert.ok(g.deck.railcars.includes(g._ghostCar) || g.gtrTrain.cars.includes(g._ghostCar), 'vagon pod balíčkem vagonů');
    assert.ok(!g.specialActionQueue.some(a => a.type === 'KILL_REWARD'));
});

test('Vagon duchů: pod Lasem nebo v tahu Belle Star nemá efekt – hráč je vyřazen', () => {
    const g = gtrGame(FOUR);
    g._boardDead = () => true;   // Fistful – Laso
    g.players[1].board.push(g._ghostCar);
    g.players[1].health = 1;
    g.handleDamage(1, 0);
    assert.equal(isInPlay(g.players[1]), false);
    assert.equal(g.players[1]._roleRevealed, true);

    const h = gtrGame([{ role: 'Sheriff', character: 'Belle Star' }, { role: 'Outlaw' }, { role: 'Outlaw' }]);
    h.players[1].board.push(h._ghostCar);
    h.players[1].health = 1;
    h.handleDamage(1, 0);
    assert.equal(isInPlay(h.players[1]), false, 'v tahu Belle Star cizí karty nemají efekt');
});

test('Vagon duchů: dynamit na posledním životě – zůstane Duchem a start tahu pokračuje', () => {
    const g = gtrGame([{ role: 'Sheriff' }, { role: 'Outlaw' }, { role: 'Outlaw' }]);
    g.currentPlayerIndex = 1;
    g.players[1].board.push(g._ghostCar);
    g.players[1].health = 1;
    g.phase = 'DYNAMITE_DAMAGE';
    g.pendingDynamiteDamage = { playerIdx: 1, hitsLeft: 3, resume: 'CHECKS' };
    topDeck(g, Suits.HEARTS, '9');
    g.takeDynamiteHit(1);
    assert.equal(isVosGhost(g.players[1]), true);
    assert.equal(g.currentPlayerIndex, 1, 'tah se neposunul – hráč je pořád ve hře');
    assert.equal(g.pendingDynamiteDamage, null, 'zbylé zásahy propadly');
    assert.notEqual(g.phase, 'DYNAMITE_DAMAGE');
});

test('Vagon duchů: jde i na vyřazeného (vrací ho do hry s nulou), nikdy na šerifa', () => {
    const g = gtrGame(FOUR);
    g.players[2].health = 0;   // vyřazený
    g.players[2]._roleRevealed = true;
    const ghost = g._ghostCar;
    const targets = T.gtrPlaceTargets(g, 1, ghost);
    assert.ok(targets.includes(2), 'vyřazený smí');
    assert.ok(targets.includes(1), 'i sobě');
    assert.ok(!targets.includes(0), 'šerif ne');
    // Plošinový vůz na vyřazeného nejde.
    const lumber = g.deck.railcars.find(c => c.effect === 'GTR_LUMBER');
    assert.ok(!T.gtrPlaceTargets(g, 1, lumber).includes(2));
    g._gtrPlaceCar(2, ghost);
    assert.equal(isVosGhost(g.players[2]), true);
    assert.equal(staysInPlay(g.players[2]), true);
    assert.equal(g.players[2]._vosWasGhost, true, 'úklid po případném odchodu');
    assert.equal(g._vosGhostSettle(), false);
    assert.equal(isInPlay(g.players[2]), true, 'Duch s vagonem zůstává');
});

test('Vagon duchů u šerifa (Panika / Vulture Sam): fáze GTR_GHOST_GIVE, šerif ho vyloží jinému', () => {
    const g = gtrGame(FOUR);
    g.players[3].health = 0;   // vyřazený – i jemu ho smí dát
    const r = g._gtrTake(g.players[0], g._ghostCar);
    assert.equal(r, 'give');
    assert.ok(!g.players[0].board.includes(g._ghostCar), 'šerif ho na stole nemá ani na chvíli');
    g._processSpecialQueue();
    assert.equal(g.phase, 'GTR_GHOST_GIVE');
    assert.equal(pendingActor(g).idx, 0);
    assert.equal(T.gtrGhostGiveOk(g, 0, 0), false, 'sobě ne');
    assert.equal(T.gtrGhostGiveOk(g, 0, 3), true, 'vyřazenému ano');
    const a = decideBotAction(g, 0);
    assert.equal(a.event, 'gtr_ghost_give');
    assert.ok(T.gtrGhostGiveOk(g, 0, a.payload.toIdx));
    assert.equal(g.gtrGhostGive(0, 2), true);
    assert.ok(g.players[2].board.includes(g._ghostCar));
    assert.equal(g.pendingGtrGhost, null);
    assert.equal(g.phase, 'PLAY');
});

test('Vagon duchů u šerifa: jediný možný příjemce → bez otázky', () => {
    const g = gtrGame([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    g._gtrTake(g.players[0], g._ghostCar);
    g._processSpecialQueue();
    assert.ok(g.players[1].board.includes(g._ghostCar));
    assert.equal(g.phase, 'PLAY');
});

test('Vagon duchů: šerif Panikou ukradne Vagon duchů → předá ho dál (celá cesta resolveCardSelection)', () => {
    const g = gtrGame(FOUR);
    g.players[1].board.push(g._ghostCar);
    g.pendingSelection = { attackerIdx: 0, targetIdx: 1, sourceCardType: CardType.PANIC };
    g.phase = 'SELECTING_TARGET_CARD';
    g.resolveCardSelection(0, 'board', 0);
    assert.equal(g.phase, 'GTR_GHOST_GIVE');
    assert.ok(!g.players[0].board.includes(g._ghostCar));
    g.gtrGhostGive(0, 3);
    assert.ok(g.players[3].board.includes(g._ghostCar));
});

test('Vagon duchů: duch Města duchů, který si ho vyložil, na konci tahu ve hře zůstane', () => {
    const g = gtrGame(FOUR);
    g.currentPlayerIndex = 1;
    const p = g.players[1];
    p.health = 0; p._ghost = true;
    g._gtrPlaceCar(1, g._ghostCar);
    assert.equal(g._teardownGhost(), false);
    assert.equal(p._ghost, false);
    assert.equal(isVosGhost(p), true);
    assert.ok(p.board.includes(g._ghostCar));
});

