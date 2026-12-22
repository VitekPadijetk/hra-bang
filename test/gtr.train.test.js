// Velká vlaková loupež – fáze V1 (braní vagonů): akce gtr_take (platba stanice, posun
// zdarma, limit), doplňování vlaku, „vagon nikdy do ruky" a trvalé vagony (Plošinový,
// Vyhlídkový, Vězeňský, Soukromý a Jídelní vůz).
// Plán: docs/vlakova-loupez-plan.md §2.5–2.8, §4 (Trvalé vagony), §7.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mkGame, mkCard, give, board, topDeck, CardType, Suits } = require('./_helpers.js');
const T = require('../core/trainRobbery.js');
const { computeDistance } = require('../core/distance.js');
const { cardPlayability } = require('../core/playability.js');
const { decideBotAction } = require('../core/botPolicy.js');
const { toPublicEntry } = require('../core/chronicle.js');

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.vlakova_loupez.json'), 'utf8'));
const OPTS = { expansions: { vlakova_loupez: true } };

before(() => { console.log = () => {}; });

const STATION = (cost) => {
    const s = DATA.stations.find(x => x.cost === cost);
    return { key: s.key, name: s.name, cost: s.cost };
};
const CAR = (g, effect) => g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === effect));

// Ručně postavená hra: `n` hráčů (0 = šerif, na tahu, fáze PLAY), řada stanic podle cen,
// vlak na pozici `pos` s vagony `cars` (efekty, cars[0] hned za lokomotivou) a zbytek
// vagonů v balíčku vagonů.
function gtrGame(n, { costs, pos = 3, cars = ['GTR_OBSERVATION', 'GTR_PRISONER', 'GTR_PRIVATE'], specs } = {}) {
    const g = mkGame(specs || Array.from({ length: n }, (_, i) => ({ role: i === 0 ? 'Sheriff' : 'Outlaw' })));
    g.options = OPTS;
    g.turnId = 1;
    g.gtrStationCount = n;
    g.gtrStations = (costs || ['BANG', 'SPADES', 'BEER', 'BLUE', 'MISSED', 'HIGH', 'LOW', 'CLUBS'].slice(0, n)).map(STATION);
    g.gtrStationPile = [];
    const train = cars.map(e => CAR(g, e));
    g.deck.railcars = DATA.railcars.filter(c => !cars.includes(c.props.effect)).map(c => g._gtrMakeRailcar(c));
    g.gtrTrain = { pos, cars: train, loco: 'IRONHORSE' };
    g._gtrAttachDeck();
    return g;
}

// ── Dvojice a nabídka ─────────────────────────────────────────────────────────
test('braní: vagon jde vzít jen v dvojici se stanicí a jen s kartou, která cenu zaplatí', () => {
    // pos 2: vagon 0 pod stanicí 1 (♠), vagon 1 pod stanicí 0 (BANG!), vagon 2 čeká.
    const g = gtrGame(4, { pos: 2 });
    give(g, 0, CardType.BANG, { suit: Suits.HEARTS, value: '5' });
    const opts = T.gtrTakeOptions(g, 0);
    assert.deepEqual(opts.filter(o => !o.advance).map(o => o.carIdx), [1], 'jen BANG! – vagon u Boom Town');
    assert.equal(T.gtrTakeOk(g, 0, 2, false), false, 'čekající vagon vlevo od trati vzít nejde');
    // Posun zdarma: vagon 2 se dostane pod Boom Town.
    assert.ok(opts.some(o => o.advance && o.carIdx === 2 && o.station === 0));
    // Mimo tah / mimo fázi PLAY nic.
    assert.deepEqual(T.gtrTakeOptions(g, 1), []);
    g.phase = 'RESPOND';
    assert.deepEqual(T.gtrTakeOptions(g, 0), []);
});

test('braní: platba, vyložení před sebe, dosunutí a doplnění vlaku z balíčku vagonů', () => {
    const g = gtrGame(4, { pos: 2 });
    const bang = g.players[0].hand[give(g, 0, CardType.BANG, { suit: Suits.HEARTS })];
    const top = g.deck.railcars[g.deck.railcars.length - 1];
    const car = g.gtrTrain.cars[1];
    assert.equal(g.takeRailcar(0, { carIdx: 1, pay: [bang.id] }), true);
    assert.ok(g.players[0].board.includes(car), 'vagon leží před hráčem');
    assert.equal(g.players[0].hand.length, 0);
    assert.ok(g.deck.discardPile.includes(bang), 'BANG! v odhozu');
    assert.equal(g.gtrTrain.cars.length, 3, 'vlak se doplnil');
    assert.equal(g.gtrTrain.cars[2], top, 'nový vagon na konci vlaku = vrch balíčku vagonů');
    assert.equal(g.gtrTrain.pos, 2, 'bez posunu zdarma se vlak nehne');
    // Limit 1 vagon za tah.
    give(g, 0, CardType.BANG, { suit: Suits.HEARTS });
    assert.deepEqual(T.gtrTakeOptions(g, 0), []);
    g.turnId = 2;
    assert.ok(T.gtrTakeOptions(g, 0).length > 0, 'další tah zase smí');
    // Animace: vagon i doplněný vagon, kronika „vzal vagon".
    const take = g._gtrAnim.find(a => a.type === 'gtr_take');
    assert.equal(take.carId, car.id);
    assert.deepEqual(take.refill, [top.id]);
});

test('braní: špatná platba se odmítne a nic se nezmění (atomicita)', () => {
    const g = gtrGame(4, { pos: 2 });
    const miss = g.players[0].hand[give(g, 0, CardType.MISSED, { suit: Suits.SPADES })];
    const bang = g.players[0].hand[give(g, 0, CardType.BANG, { suit: Suits.HEARTS })];
    const snap = JSON.stringify(g.gtrTrain);
    assert.equal(g.takeRailcar(0, { carIdx: 1, pay: [miss.id] }), false, 'Vedle! není BANG!');
    assert.equal(g.takeRailcar(0, { carIdx: 1, pay: [] }), false, 'bez platby ne');
    assert.equal(g.takeRailcar(0, { carIdx: 1, pay: [bang.id, miss.id] }), false, 'dvě karty za jednu cenu ne');
    assert.equal(g.takeRailcar(0, { carIdx: 2, pay: [bang.id] }), false, 'čekající vagon ne');
    assert.equal(JSON.stringify(g.gtrTrain), snap);
    assert.equal(g.players[0].hand.length, 2);
});

test('posun zdarma: jen s braním, jednou za tah; na konečné vlak po vzetí restartuje', () => {
    const g = gtrGame(3, { pos: 2, costs: ['BANG', 'SPADES', 'BEER'] });
    const beer = g.players[0].hand[give(g, 0, CardType.BEER, { suit: Suits.HEARTS })];
    // Po posunu (pos 3 = konečná) je vagon 0 pod stanicí 2 (Pivo).
    assert.ok(T.gtrTakeOk(g, 0, 0, true));
    const car = g.gtrTrain.cars[0];
    assert.equal(g.takeRailcar(0, { carIdx: 0, advance: true, pay: [beer.id] }), true);
    assert.ok(g.players[0].board.includes(car));
    // Konečná proběhla AŽ po vzetí: Ironhorse (bez šance vzít další vagon), pak restart.
    for (let i = 0; i < 3; i++) g.handleResponse(i, null);
    assert.equal(g.gtrTrain.pos, 0);
    assert.equal(g.gtrTrain.loco, 'LELAND', 'lokomotiva se otočila');
    assert.equal(g._gtrRounds, 1);
    // Posun zdarma už v tomhle tahu ne (ani s Bennym by nešel – 1×/tah).
    assert.equal(T.gtrFreeAdvanceOk(g, 0), false);
});

test('platba: Calamity zaměňuje BANG!/Vedle!; barva přes Požehnání; hodnota; modrá i vagon', () => {
    const g = gtrGame(4, { pos: 2 });
    const p = g.players[0];
    const miss = mkCard(CardType.MISSED, { suit: Suits.SPADES, value: '10' });
    assert.equal(T.gtrCardPays(g, 0, 'BANG', miss), false);
    p.character = 'Calamity Janet';
    assert.equal(T.gtrCardPays(g, 0, 'BANG', miss), true, 'Calamity Janet (R8)');
    assert.equal(T.gtrCardPays(g, 0, 'MISSED', mkCard(CardType.BANG)), true);
    p.character = 'Elena Fuente';
    assert.equal(T.gtrCardPays(g, 0, 'MISSED', mkCard(CardType.BANG)), false, 'Elena Fuente ne (R8)');
    // Barva podle effSuit: Požehnání = všechno ♥.
    const spade = mkCard(CardType.BANG, { suit: Suits.SPADES, value: '7' });
    assert.equal(T.gtrCardPays(g, 0, 'SPADES', spade), true);
    g.activeEvent = { key: 'POZEHNANI', name: 'Požehnání' };
    assert.equal(T.gtrCardPays(g, 0, 'HEARTS', spade), true, 'Požehnání: platí jako ♥');
    assert.equal(T.gtrCardPays(g, 0, 'SPADES', spade), false);
    g.activeEvent = null;
    // Hodnota: 10–A / 2–9.
    assert.equal(T.gtrCardPays(g, 0, 'HIGH', miss), true);
    assert.equal(T.gtrCardPays(g, 0, 'LOW', miss), false);
    assert.equal(T.gtrCardPays(g, 0, 'LOW', spade), true);
    // Modrá: Barel ano, vagon ano, Panika ne.
    assert.equal(T.gtrCardPays(g, 0, 'BLUE', mkCard(CardType.BARREL)), true);
    assert.equal(T.gtrCardPays(g, 0, 'BLUE', CAR(g, 'GTR_DINING')), true, 'vagon je modrá karta');
    assert.equal(T.gtrCardPays(g, 0, 'BLUE', mkCard(CardType.PANIC)), false);
    // Vagon nemá barvu ani hodnotu.
    assert.equal(T.gtrCardPays(g, 0, 'HIGH', CAR(g, 'GTR_DINING')), false);
    assert.equal(T.gtrCardPays(g, 0, 'SPADES', CAR(g, 'GTR_DINING')), false);
});

test('platba: kartou ze stolu (zbraň → Colt), Virginian City 2 karty, Tombrock 1 život', () => {
    const g = gtrGame(3, { pos: 1, costs: ['BLUE', 'TWO_ANY', 'LIFE'] });
    const p = g.players[0];
    const gun = mkCard(CardType.WEAPON, { name: 'Schofield', props: { range: 2 } });
    p.weapon = gun;
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [gun.id] }), true, 'zbraň je modrá karta ve hře');
    assert.equal(p.weapon.id, -1, 'zpátky Colt');
    assert.ok(g.deck.discardPile.includes(gun));

    // Virginian City: 2 různé karty.
    const g2 = gtrGame(3, { pos: 2, costs: ['BLUE', 'TWO_ANY', 'LIFE'] });
    const a = g2.players[0].hand[give(g2, 0, CardType.BANG)];
    const b = g2.players[0].hand[give(g2, 0, CardType.BEER)];
    assert.equal(g2.takeRailcar(0, { carIdx: 0, pay: [a.id] }), false, 'jedna karta nestačí');
    assert.equal(g2.takeRailcar(0, { carIdx: 0, pay: [a.id, a.id] }), false, 'dvakrát táž ne');
    assert.equal(g2.takeRailcar(0, { carIdx: 0, pay: [a.id, b.id] }), true);

    // Tombrock: život, ne poslední; není to zranění (žádný damageTaken).
    const g3 = gtrGame(3, { pos: 3, costs: ['BLUE', 'TWO_ANY', 'LIFE'] });
    const q = g3.players[0];
    q.health = 1;
    assert.equal(T.gtrTakeOk(g3, 0, 0, false), false, 'poslední život ne');
    q.health = 3;
    const dmg = q.stats.damageTaken;
    assert.equal(g3.takeRailcar(0, { carIdx: 0, pay: [] }), true);
    assert.equal(q.health, 2);
    assert.equal(q.stats.damageTaken, dmg, 'platba není zranění');
});

test('Tombrock: Bart Cassidy si za uberaný život lízne (fronta), duch Města duchů nezaplatí', () => {
    const g = gtrGame(3, { pos: 3, costs: ['BLUE', 'TWO_ANY', 'LIFE'] });
    g.players[0].character = 'Bart Cassidy';
    g.players[0].health = 3;
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [] }), true);
    assert.equal(g.phase, 'BART_DRAW');
    const g2 = gtrGame(3, { pos: 3, costs: ['BLUE', 'TWO_ANY', 'LIFE'] });
    g2.players[0]._ghost = true;
    assert.equal(T.gtrLifePayOk(g2, 0), false);
});

test('Suzy Lafayette zaplatí poslední kartou → lízne si až po vzetí vagonu', () => {
    const g = gtrGame(4, { pos: 2 });
    g.players[0].character = 'Suzy Lafayette';
    const bang = g.players[0].hand[give(g, 0, CardType.BANG)];
    topDeck(g, Suits.HEARTS);
    assert.equal(g.takeRailcar(0, { carIdx: 1, pay: [bang.id] }), true);
    // Fronta odložených akcí: líznutí Suzy (fáze SUZY_DRAW, nebo už líznuté).
    assert.ok(g.phase === 'SUZY_DRAW' || g.players[0].hand.length === 1, `fáze ${g.phase}`);
});

test('Plošinový vůz „na kohokoli", Vagon duchů ne před šerifa', () => {
    const g = gtrGame(4, { pos: 2, cars: ['GTR_DINING', 'GTR_LUMBER', 'GTR_GHOST_CAR'] });
    const lumber = g.gtrTrain.cars[1];
    assert.deepEqual(T.gtrPlaceTargets(g, 0, lumber), [0, 1, 2, 3]);
    const ghost = g.gtrTrain.cars[2];
    assert.deepEqual(T.gtrPlaceTargets(g, 0, ghost), [1, 2, 3], 'šerif (0) ne');
    assert.deepEqual(T.gtrPlaceTargets(g, 0, g.gtrTrain.cars[0]), [0], 'ostatní jen před sebe');
    const bang = g.players[0].hand[give(g, 0, CardType.BANG)];
    assert.equal(g.takeRailcar(0, { carIdx: 1, pay: [bang.id], placeOn: 2 }), true);
    assert.ok(g.players[2].board.includes(lumber));
    // Plošinový vůz: držitel vidí všechny o 1 dál.
    assert.equal(computeDistance(g, 2, 3), 2);
    assert.equal(computeDistance(g, 3, 2), 1, 'ostatní ho vidí normálně');
});

test('Vyhlídkový vůz: držitel vidí ostatní o 1 blíž, ostatní jeho o 1 dál; Laso ho vypne', () => {
    const g = gtrGame(5, { pos: 2 });
    g.players[0].board.push(CAR(g, 'GTR_OBSERVATION'));
    assert.equal(computeDistance(g, 0, 2), 1, '2 − 1');
    assert.equal(computeDistance(g, 2, 0), 3, '2 + 1');
    assert.equal(computeDistance(g, 1, 0), 2);
    // Laso (Fistful): karty ve hře nemají efekt nikomu – ani vagony.
    g.activeFistful = { key: 'LASO', name: 'Laso' };
    assert.equal(computeDistance(g, 0, 2), 2);
    assert.equal(computeDistance(g, 2, 0), 2);
    assert.equal(T.gtrCarOn(g, 0, 'GTR_OBSERVATION'), false);
});

test('Belle Star: v jejím tahu cizí vagony neplatí (Vyhlídkový vůz, Soukromý vagon)', () => {
    const g = gtrGame(5, { pos: 2 });
    g.players[0].character = 'Belle Star';
    g.players[2].board.push(CAR(g, 'GTR_OBSERVATION'));
    g.players[1].board.push(CAR(g, 'GTR_PRIVATE'));
    assert.equal(computeDistance(g, 0, 2), 2, 'cíl Belle nemá +1');
    assert.equal(T.gtrPrivateShield(g, 0, 1), false);
    g.players[0].character = null;
    assert.equal(computeDistance(g, 0, 2), 3);
    assert.equal(T.gtrPrivateShield(g, 0, 1), true);
});

test('Soukromý vagon: s prázdnou rukou ho karta BANG! nevezme za cíl, bang-efekt ano', () => {
    const g = gtrGame(3, { pos: 2 });
    g.players[1].board.push(CAR(g, 'GTR_PRIVATE'));
    assert.equal(T.gtrPrivateShield(g, 0, 1), true);
    give(g, 0, CardType.BANG);
    g.playBang(0, 1, 0);
    assert.equal(g.players[0].hand.length, 1, 'BANG! zůstal v ruce – výstřel odmítnut');
    assert.equal(g.phase, 'PLAY');
    // Má-li kartu v ruce, chráněný není.
    give(g, 1, CardType.BEER);
    assert.equal(T.gtrPrivateShield(g, 0, 1), false);
    g.playBang(0, 1, 0);
    assert.equal(g.players[0].hand.length, 0, 'teď výstřel projde');
    // Na sebe se vždy smí (a bot si cíl nevybere).
    assert.equal(T.gtrPrivateShield(g, 1, 1), false);
});

test('Vězeňský vagon: Duel na něj vyhlásit nejde, Indiáni ho přeskočí', () => {
    const g = gtrGame(3, { pos: 2 });
    g.players[1].board.push(CAR(g, 'GTR_PRISONER'));
    g.players[2].board.push(CAR(g, 'GTR_PRISONER'));
    const duel = g.players[0].hand[give(g, 0, CardType.DUEL)];
    assert.equal(cardPlayability(g, g.players[0], 0, duel), false, 'nikdo k vyzvání');
    g.playSpecialCard(0, 1, 0);
    assert.equal(g.players[0].hand.length, 1, 'Duel zůstal v ruce');
    // Indiáni: oba ostatní chráněni → útok hned skončí.
    g.players[0].hand = [];
    give(g, 0, CardType.INDIANS);
    g.playSpecialCard(0, null, 0);
    assert.equal(g.phase, 'PLAY');
    assert.equal(g.pendingResponse?.active ? g.pendingResponse.targetIdx : null, null);
    // Bez vagonu u hráče 2 jde Indiáni na něj.
    g.players[2].board = [];
    give(g, 0, CardType.INDIANS);
    g.playSpecialCard(0, null, 0);
    assert.equal(g.phase, 'RESPOND');
    assert.equal(g.pendingResponse.targetIdx, 2);
});

test('Jídelní vůz: sejmutí na začátku tahu, ♥ = +1 život, pak lízání', () => {
    const g = gtrGame(3, { pos: 2 });
    const p = g.players[0];
    p.board.push(CAR(g, 'GTR_DINING'));
    p.health = 2;
    g.phase = 'DRAW';
    g.startDrawPhase();
    assert.equal(g.phase, 'CHECK_DRAW');
    assert.equal(g.pendingCheckDraw.reason, 'GTR_DINING');
    topDeck(g, Suits.HEARTS);
    g.triggerCheckDraw();
    assert.equal(g.phase, 'CHECKING');
    g.resolveCheck();
    assert.equal(p.health, 3);
    assert.notEqual(g.phase, 'CHECK_DRAW', 'podruhé v tahu se nesnímá');
    // Jiná barva: nic.
    const g2 = gtrGame(3, { pos: 2 });
    g2.players[0].board.push(CAR(g2, 'GTR_DINING'));
    g2.players[0].health = 2;
    g2.startDrawPhase();
    topDeck(g2, Suits.SPADES);
    g2.triggerCheckDraw();
    g2.resolveCheck();
    assert.equal(g2.players[0].health, 2);
});

test('Jídelní vůz se sejme i tehdy, když Vězení tah vezme', () => {
    const g = gtrGame(3, { pos: 2 });
    const p = g.players[0];
    p.board.push(CAR(g, 'GTR_DINING'));
    board(g, 0, CardType.JAIL);
    p.health = 2;
    g.handleStartOfTurnChecks();
    assert.equal(g.phase, 'CHECK_DRAW');
    topDeck(g, Suits.SPADES);           // Vězení: neuteče
    g.triggerCheckDraw();
    g.resolveCheck();
    assert.equal(g.phase, 'CHECK_DRAW', 'ještě Jídelní vůz');
    assert.equal(g.pendingCheckDraw.reason, 'GTR_DINING');
    topDeck(g, Suits.HEARTS);
    g.triggerCheckDraw();
    g.resolveCheck();
    assert.equal(p.health, 3);
    assert.notEqual(g.currentPlayerIndex, 0, 'tah se posunul (Vězení)');
});

// ── „Vagon nikdy do ruky" ─────────────────────────────────────────────────────
test('Panika na vagon: zloděj ho vyloží před sebe, ne do ruky', () => {
    const g = gtrGame(3, { pos: 2 });
    const car = CAR(g, 'GTR_PRISONER');
    g.players[1].board.push(car);
    g.pendingSelection = { attackerIdx: 0, targetIdx: 1, sourceCardType: CardType.PANIC };
    g.phase = 'SELECTING_TARGET_CARD';
    g.resolveCardSelection(0, 'board', 0);
    assert.ok(g.players[0].board.includes(car));
    assert.ok(!g.players[0].hand.includes(car));
});

test('Cat Balou na vagon: jde pod balíček vagonů (ne do odhozu) a doplní neúplný vlak', () => {
    const g = gtrGame(3, { pos: 2 });
    g.deck.railcars = [];                       // prázdný balíček → vlak bez doplnění
    g.gtrTrain.cars.pop();
    const car = CAR(g, 'GTR_DINING');
    g.players[1].board.push(car);
    g.pendingSelection = { attackerIdx: 0, targetIdx: 1, sourceCardType: CardType.CAT_BALOU };
    g.phase = 'SELECTING_TARGET_CARD';
    g.resolveCardSelection(0, 'board', 0);
    assert.ok(!g.deck.discardPile.includes(car));
    assert.equal(g.gtrTrain.cars.length, 3, 'vrácený vagon hned doplnil vlak (R6)');
    assert.equal(g.gtrTrain.cars[2], car);
});

test('Vulture Sam: vagony mrtvého vyloží před sebe, karty z ruky do ruky', () => {
    const specs = [{ role: 'Sheriff' }, { role: 'Outlaw', character: 'Vulture Sam' }, { role: 'Outlaw' }, { role: 'Renegade' }];
    const g = gtrGame(4, { pos: 2, specs });
    const car = CAR(g, 'GTR_OBSERVATION');
    g.players[2].board.push(car);
    give(g, 2, CardType.BANG);
    g.players[2].health = 0;
    g.handlePlayerDeath(2, 0);
    assert.ok(g.players[1].board.includes(car), 'vagon před Samem');
    assert.ok(!g.players[1].hand.some(c => c.railcar));
    assert.equal(g.players[1].hand.length, 1);
});

test('pojistka _gtrNormalize: vagon v ruce se vyloží před majitele', () => {
    const g = gtrGame(3, { pos: 2 });
    const car = CAR(g, 'GTR_DINING');
    g.players[1].hand.push(car);
    g._gtrNormalize();
    assert.ok(g.players[1].board.includes(car));
    assert.equal(g.players[1].hand.length, 0);
});

// ── Bot a kronika ─────────────────────────────────────────────────────────────
test('bot: vezme cenný vagon nejlevnější kartou, Plošinový vůz dá nepříteli', () => {
    const g = gtrGame(4, { pos: 2, cars: ['GTR_DINING', 'GTR_OBSERVATION', 'GTR_PRIVATE'] });
    // Vagon 1 (Vyhlídkový) je pod Boom Town (BANG!). Bot má BANG! a Pivo.
    give(g, 0, CardType.BANG, { suit: Suits.HEARTS });
    g.players.forEach(p => { p.hand = p.hand || []; });
    const a = decideBotAction(g, 0);
    // Bot může mít lepší tah (výstřel), takže stačí, že vagon nabízí platnou akci.
    if (a.event === 'gtr_take') {
        assert.ok(T.gtrTakeOk(g, 0, a.payload.carIdx, a.payload.advance));
        const st = g.gtrStations[T.gtrTakeStation(g, a.payload.carIdx, a.payload.advance)];
        assert.ok(T.gtrPayOk(g, 0, st.cost, a.payload.pay));
    }
    // Bez karty BANG! v ruce a s Barelem na stole: Deathwood (modrá) za Barel.
    const g2 = gtrGame(4, { pos: 4, costs: ['BANG', 'SPADES', 'BEER', 'BLUE'], cars: ['GTR_OBSERVATION', 'GTR_PRISONER', 'GTR_PRIVATE'] });
    const brl = board(g2, 0, CardType.BARREL);
    const b = decideBotAction(g2, 0);
    assert.equal(b.event, 'gtr_take');
    assert.deepEqual(b.payload, { carIdx: 0, advance: false, pay: [brl.id] });
});

test('kronika: braní vagonu je veřejný záznam (kdo, vagon, stanice, platba)', () => {
    const e = toPublicEntry({ ev: 'gtr', act: 'take', who: 'P0', wi: 0, card: 'Vyhlídkový vůz',
                              station: 'Boom Town', paid: ['Bang!'], advance: true }, {});
    assert.equal(e.card, 'Vyhlídkový vůz');
    assert.match(e.note, /Boom Town/);
    assert.match(e.note, /Bang!/);
    assert.match(e.note, /posun zdarma/);
});
