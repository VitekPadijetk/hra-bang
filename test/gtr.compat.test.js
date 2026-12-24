// Velká vlaková loupež – fáze V7 (spolupráce s ostatními rozšířeními): tabulka §2.17
// plánu jako testy. Řádky, které už pokrývají testy jednotlivých fází (Belle Star, Laso,
// Požehnání, Vendeta, Deathwood, Doroty / Lee Van Kliff přes GTR_KINDS, Tombrock a duch
// Města duchů, posun před událostmi), tu nejsou znovu – jen to, co dosud chybělo.
// Plán: docs/vlakova-loupez-plan.md §2.17, §7.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mkGame, mkCard, give, board, CardType, Suits } = require('./_helpers.js');
const T = require('../core/trainRobbery.js');
const { computeDistance } = require('../core/distance.js');
const { decideBotAction } = require('../core/botPolicy.js');
const { Card } = require('../logic.js');

const rd = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
const DATA = rd('cards.vlakova_loupez.json');
const hnData = rd('cards.high_noon.json');
const ffData = rd('cards.fistful.json');

before(() => { console.log = () => {}; });

// Ručně postavená hra s vlakem: 0 = šerif na tahu ve fázi PLAY. Vlak stojí na pozici 2
// (vagon 0 pod stanicí 1, vagon 1 pod stanicí 0), zbytek vagonů v balíčku vagonů.
// `exp` = další zapnutá rozšíření.
function gtrGame(specs, { exp = {}, cars = ['GTR_OBSERVATION', 'GTR_PRISONER', 'GTR_PRIVATE'],
                         costs = ['BANG', 'SPADES', 'BEER', 'BLUE', 'MISSED', 'HIGH', 'LOW', 'CLUBS'] } = {}) {
    if (typeof specs === 'number') specs = Array.from({ length: specs }, (_, i) => ({ role: i === 0 ? 'Sheriff' : 'Outlaw' }));
    const g = mkGame(specs);
    const n = specs.length;
    g.options = { expansions: { vlakova_loupez: true, ...exp } };
    g.turnId = 1;
    g.gtrStationCount = n;
    g.gtrStations = costs.slice(0, n).map(cost => {
        const s = DATA.stations.find(x => x.cost === cost);
        return { key: s.key, name: s.name, cost: s.cost };
    });
    g.gtrStationPile = DATA.stations.filter(s => !g.gtrStations.some(x => x.key === s.key))
        .map(s => ({ key: s.key, name: s.name, cost: s.cost }));
    g.gtrTrain = { pos: 2, cars: cars.map(e => CAR(g, e)), loco: 'IRONHORSE' };
    g.deck.railcars = DATA.railcars.filter(c => !cars.includes(c.props.effect)).map(c => g._gtrMakeRailcar(c));
    g._gtrAttachDeck();
    g.deck.cards = Array.from({ length: 20 }, (_, i) => mkCard(CardType.BEER, { suit: Suits.CLUBS, value: String(2 + (i % 8)) }));
    return g;
}
const CAR = (g, effect) => g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === effect));
// Vagon z balíčku vagonů před hráče `idx` (jako by si ho vzal).
function carTo(g, idx, effect) {
    const car = g.deck.railcars.find(c => c.effect === effect) || CAR(g, effect);
    const k = g.deck.railcars.indexOf(car);
    if (k !== -1) g.deck.railcars.splice(k, 1);
    g.players[idx].board.push(car);
    return car;
}
// Hrací karta rozšíření z dat.
function gtrCard(g, effect, idx = 0, where = 'hand') {
    const d = DATA.cards.find(c => c.props.effect === effect);
    const c = new Card(d.id, d.name, CardType[d.type] || d.type, Suits[d.suit], d.value, d.props || {});
    c.effect = d.props.effect;
    if (where === 'hand') g.players[idx].hand.push(c);
    else g.players[idx].board.push(c);
    return c;
}
const onRailDeck = (g, car) => g.deck.railcars.includes(car) || g.gtrTrain.cars.includes(car);
const nowhereElse = (g, car) => {
    assert.ok(!g.deck.discardPile.includes(car), 'vagon nikdy do odhozu');
    g.players.forEach(p => assert.ok(!p.hand.includes(car), 'vagon nikdy do ruky'));
};
// Vlak na konečnou (posun z poslední stanice) – Ironhorse se rozběhne od hráče na tahu.
const toEotl = (g) => { g.gtrTrain.pos = g.gtrStationCount - 1; return g._gtrAdvance(1, { cause: 'test', ret: 'PLAY' }); };

// ── Dodge City ───────────────────────────────────────────────────────────────

test('Dodge City – Pat Brennan: vagon ze stolu soupeře si vyloží před sebe, ne do ruky', () => {
    const g = gtrGame([{ role: 'Sheriff', character: 'Pat Brennan' }, { role: 'Outlaw' }, { role: 'Outlaw' }]);
    const car = carTo(g, 1, 'GTR_DINING');
    g.phase = 'DRAW';
    g.startDrawPhase();
    assert.ok(g.drawPhaseState.options.includes('board'));
    g.drawCard('board', 1, 'board', 0);
    assert.ok(g.players[0].board.includes(car), 'vagon před Patem');
    assert.ok(!g.players[1].board.includes(car));
    nowhereElse(g, car);
});

test('Dodge City – Apache Kid: Ironhorse nemá barvu, takže ho zasáhne', () => {
    const g = gtrGame([{ role: 'Sheriff' }, { role: 'Outlaw', character: 'Apache Kid' }, { role: 'Outlaw' }]);
    assert.equal(toEotl(g), true);
    assert.equal(g.pendingResponse.targetIdx, 0);
    g.handleResponse(0, null);
    assert.equal(g.pendingResponse.targetIdx, 1, 'Apache Kid je cílem Ironhorse');
    g.handleResponse(1, null);
    assert.equal(g.players[1].health, 3);
});

test('Dodge City – Chuck Wengam s Vagonem duchů a nulou životů schopnost nepoužije', () => {
    const g = gtrGame([{ role: 'Outlaw', character: 'Chuck Wengam', health: 0 }, { role: 'Sheriff' }, { role: 'Outlaw' }]);
    carTo(g, 0, 'GTR_GHOST_CAR');
    const hand = g.players[0].hand.length;
    assert.equal(g.useChuckWengam(0), false);
    assert.equal(g.players[0].health, 0);
    assert.equal(g.players[0].hand.length, hand);
});

test('Dodge City – Vera Custer kopíruje novou postavu (Sancho) a schopnost platí', () => {
    const g = gtrGame([{ role: 'Sheriff', character: 'Vera Custer' }, { role: 'Outlaw', character: 'Sancho' },
                       { role: 'Outlaw', character: 'Zippy Roy' }]);
    g.phase = 'DRAW';
    g.startDrawPhase();
    assert.equal(g.phase, 'VERA_COPY');
    assert.ok(g.pendingVeraCopy.choices.includes('Sancho'));
    assert.ok(g.pendingVeraCopy.choices.includes('Zippy Roy'));
    g.veraCopyCharacter(0, 'Sancho');
    g.phase = 'PLAY';
    assert.equal(T.gtrSanchoOk(g, 0, 2, false), true, 'kopie Sancha bere libovolný vagon zdarma');
    assert.equal(g.takeRailcar(0, { carIdx: 2, mode: 'sancho' }), true);
});

// ── High Noon ────────────────────────────────────────────────────────────────

test('High Noon – Kocovina: schopnosti nových postav neplatí (Zippy, Sancho, Benny)', () => {
    const g = gtrGame([{ role: 'Sheriff', character: 'Benny Brawler' }, { role: 'Outlaw', character: 'Sancho' },
                       { role: 'Outlaw', character: 'Zippy Roy' }]);
    g.players.forEach(p => { p._noAbility = true; });   // Kocovina (_applyEventOnEnter)
    g.players[0]._gtrTakes = { turn: g.turnId, n: 1 };
    assert.equal(T.gtrTakeLimitOk(g, 0), false, 'Benny pod Kocovinou bere jen 1 vagon');
    g.currentPlayerIndex = 1;
    assert.equal(T.gtrSanchoOk(g, 1, 0, false), false, 'Sancho pod Kocovinou nebere zdarma');
    g.currentPlayerIndex = 2;
    assert.equal(T.gtrZippyOk(g, 2), false, 'Zippy pod Kocovinou vlak neposune');
    g.players.forEach(p => { p._noAbility = false; });
    assert.equal(T.gtrZippyOk(g, 2), true);
});

test('High Noon – Daltonové: vagon ani oranžová karta se odhodit nesmí, jen modrá', () => {
    const g = gtrGame(3, { exp: { high_noon: true } });
    g.highNoonCardData = hnData;
    g._setupEventDeck(g.options);
    g.gtrTrain.pos = 1;   // šerifův posun nedojede na konečnou
    const car = carTo(g, 0, 'GTR_DINING');
    const orange = board(g, 0, 'Bedna'); orange.dangerous = true;
    const blue = board(g, 0, CardType.BARREL);
    carTo(g, 1, 'GTR_PRIVATE');   // hráč 1 má jen vagon → přeskočí se
    g.eventDeck = [hnData.find(c => c.key === 'DALTONOVE')];
    g._sheriffTurns = 1;
    g.currentPlayerIndex = 0;
    assert.equal(g._beginTurn(), true, 'start tahu se pozastaví na Daltonech');
    assert.equal(g.phase, 'SELECTING_TARGET_CARD');
    assert.equal(g.pendingSelection.attackerIdx, 0);
    const at = (c) => g.players[0].board.indexOf(c);
    g.resolveCardSelection(0, 'board', at(car));
    g.resolveCardSelection(0, 'board', at(orange));
    assert.equal(g.pendingSelection.attackerIdx, 0, 'neplatný klik výběr neposune');
    assert.deepEqual(decideBotAction(g, 0).payload.cardIdx, at(blue), 'bot vybere modrou');
    g.resolveCardSelection(0, 'board', at(blue));
    assert.deepEqual(g.players[0].board, [car, orange]);
    assert.notEqual(g.phase, 'SELECTING_TARGET_CARD', 'hráč jen s vagonem se přeskočí');
});

// ── A Fistful of Cards ───────────────────────────────────────────────────────

test('Fistful – Soudce: vagon vzít smí (není to vyložení karty z ruky, R10)', () => {
    const g = gtrGame(4, { exp: { fistful: true } });
    g.activeFistful = ffData.find(c => c.key === 'SOUDCE');
    const bang = g.players[0].hand[give(g, 0, CardType.BANG, { suit: Suits.HEARTS })];
    const car = g.gtrTrain.cars[1];
    assert.equal(g.takeRailcar(0, { carIdx: 1, pay: [bang.id] }), true);
    assert.ok(g.players[0].board.includes(car));
});

test('Fistful – Odražená střela: smí zničit vagon, ten jde pod balíček vagonů', () => {
    const g = gtrGame(3, { exp: { fistful: true } });
    g.activeFistful = ffData.find(c => c.key === 'ODRAZENA_STRELA');
    const car = carTo(g, 1, 'GTR_DINING');
    const bi = give(g, 0, CardType.BANG, { suit: Suits.HEARTS });
    g.playRicochet(0, 1, 'board', car.id, bi);
    assert.equal(g.phase, 'RESPOND');
    g.handleResponse(1, null);
    assert.ok(!g.players[1].board.includes(car));
    assert.ok(onRailDeck(g, car));
    nowhereElse(g, car);
});

test('Fistful – Opuštěný důl: Mapa kouká na dobírací balíček, ne na odhoz (R19)', () => {
    const g = gtrGame(3, { exp: { fistful: true } });
    g.activeFistful = ffData.find(c => c.key === 'OPUSTENY_DUL');
    gtrCard(g, 'GTR_MAP', 0, 'board');
    const a = mkCard(CardType.BANG, { suit: Suits.SPADES, value: '9' });
    const b = mkCard(CardType.MISSED, { suit: Suits.HEARTS, value: '5' });
    g.deck.cards.push(b, a);
    [1, 2, 3].forEach(() => g.deck.discard(mkCard(CardType.BEER, { suit: Suits.HEARTS })));
    g.phase = 'DRAW';
    g.startDrawPhase();
    assert.equal(g.phase, 'GTR_MAP');
    assert.deepEqual(g.pendingGtrMap.cards.map(c => c.id), [a.id, b.id], 'vrchní dvě karty dobíracího balíčku');
});

test('Fistful – Léčka: vagony se počítají od jedničky dál, stejně jako Mustang a Hledí', () => {
    // Léčka v celé hře zahodí jen základ ze sedadel; modifikátory (Mustang, Hledí, Paul
    // Regret…) se přičítají k jedničce (docs/pravidla/fistful-udalosti.md). Vagony jsou
    // modré karty jako Mustang, takže se chovají stejně.
    const g = gtrGame(6, { exp: { fistful: true } });
    carTo(g, 3, 'GTR_LUMBER');
    carTo(g, 0, 'GTR_OBSERVATION');
    g.activeFistful = ffData.find(c => c.key === 'LECKA');
    assert.equal(computeDistance(g, 0, 3), 1, '1 − Vyhlídkový vůz, ale nejméně 1');
    assert.equal(computeDistance(g, 3, 0), 3, '1 + Vyhlídkový vůz cíle + Plošinový vůz útočníka');
    assert.equal(computeDistance(g, 1, 2), 1, 'bez vagonů je to 1');
    const m = gtrGame(6, { exp: { fistful: true } });
    board(m, 0, CardType.MUSTANG, { effect: 'mustang' });
    m.activeFistful = ffData.find(c => c.key === 'LECKA');
    assert.equal(computeDistance(m, 3, 0), 2, 'stejně jako Mustang');
});

test('Fistful – Odstřelovač: dvě karty BANG! na hráče se Soukromým vozem a prázdnou rukou nejdou', () => {
    const { sniperOffer, sniperTargetOk } = require('../core/playability.js');
    const g = gtrGame(3, { exp: { fistful: true } });
    g.activeFistful = ffData.find(c => c.key === 'ODSTRELOVAC');
    carTo(g, 1, 'GTR_PRIVATE');
    give(g, 0, CardType.BANG, { suit: Suits.HEARTS });
    give(g, 0, CardType.BANG, { suit: Suits.CLUBS });
    assert.equal(sniperTargetOk(g, 0, 1), false, 'chráněný Soukromým vozem');
    assert.equal(sniperTargetOk(g, 0, 2), true);
    g.startSniper(0, 1);
    assert.equal(g.phase, 'PLAY', 'server cíl odmítne');
    // Jediný jiný cíl chráněný → Odstřelovač se nenabízí vůbec.
    g.players[2].board.push(CAR(g, 'GTR_PRIVATE'));
    assert.equal(sniperOffer(g, g.players[0], 0, g.players[0].hand[0]), false);
    // S kartou v ruce už vagon nechrání.
    give(g, 1, CardType.BEER);
    assert.equal(sniperTargetOk(g, 0, 1), true);
    g.startSniper(0, 1);
    assert.equal(g.phase, 'DISCARD_ANOTHER');
});

// ── Divoký západ ─────────────────────────────────────────────────────────────

test('Divoký západ – Hřbitov / Helena Zontero: přerozdání rolí nechá vagony ležet', () => {
    const g = gtrGame([{ role: 'Sheriff' }, { role: 'Outlaw' }, { role: 'Renegade' }, { role: 'Deputy' }]);
    const a = carTo(g, 1, 'GTR_DINING');
    const b = carTo(g, 2, 'GTR_GHOST_CAR');
    const before = JSON.stringify(g.gtrTrain) + g.deck.railcars.length;
    assert.equal(g._reshuffleRoles([1, 2, 3], { card: 'Helena Zontero' }), true);
    assert.ok(g.players[1].board.includes(a) && g.players[2].board.includes(b));
    assert.equal(JSON.stringify(g.gtrTrain) + g.deck.railcars.length, before, 'vlak ani balíček vagonů se nehnuly');
});

// ── Zlatá horečka ────────────────────────────────────────────────────────────

test('Zlatá horečka: vybavení není karta ve hře – platba, Vlaková loupež, Výhybka ani Cirkusácký vagon ho nevidí', () => {
    const g = gtrGame(4, { exp: { zlata_horecka: true } });
    const gear = mkCard(CardType.BARREL, { name: 'Podkova', effect: 'ZH_PODKOVA' });
    g.players[1].gear = [gear];
    g.players[0].gear = [mkCard(CardType.BARREL, { name: 'Ostruhy', effect: 'ZH_OSTRUHY' })];
    assert.ok(!T.gtrPaySources(g, 1).includes(gear), 'vybavením se neplatí');
    assert.deepEqual(T.gtrRobberyCards(g.players[1]), [], 'Vlaková loupež: cíl nemá co odhodit');
    assert.deepEqual(T.gtrSwitchPairs(g, 0), [], 'Výhybka: vybavení nejde vyměnit');
    // Cirkusácký vagon: kdo má jen vybavení, se přeskočí.
    const circus = carTo(g, 0, 'GTR_CIRCUS');
    const barrel = board(g, 2, CardType.BARREL);
    g.activateGreenCard(0, circus.id, null);
    assert.equal(g.phase, 'SELECTING_TARGET_CARD');
    assert.equal(g.pendingSelection.attackerIdx, 2, 'hráč 1 (jen vybavení) se přeskočil');
    assert.ok(g.players[2].board.includes(barrel));
});

test('Zlatá horečka: za zásah Ironhorse nikdo valoun nedostane', () => {
    const g = gtrGame(3, { exp: { zlata_horecka: true } });
    g.players.forEach(p => { p.gear = []; p.nuggets = 0; });
    assert.equal(toEotl(g), true);
    g.handleResponse(0, null);
    g.handleResponse(1, null);
    g.handleResponse(2, null);
    assert.deepEqual(g.players.map(p => p.health), [3, 3, 3]);
    assert.deepEqual(g.players.map(p => p.nuggets), [0, 0, 0], 'Ironhorse nikdo nezpůsobil');
});

test('Zlatá horečka – Stínoví pistolníci: stín Tombrock nezaplatí', () => {
    const g = gtrGame([{ role: 'Outlaw', health: 0 }, { role: 'Sheriff' }, { role: 'Outlaw' }],
                      { costs: ['LIFE', 'BANG', 'BEER'], exp: { zlata_horecka: true } });
    g.players[0]._shadow = true;
    assert.equal(T.gtrLifePayOk(g, 0), false);
    g.gtrTrain.pos = 1;   // vagon 0 pod Tombrockem
    assert.equal(T.gtrTakeOk(g, 0, 0, false), false);
});

// ── Údolí stínů ──────────────────────────────────────────────────────────────

test('Údolí stínů – Henry Block střílí na toho, kdo mu Osobním vozem bere kartu (karta až potom)', () => {
    const g = gtrGame([{ role: 'Sheriff' }, { role: 'Outlaw', character: 'Henry Block' }, { role: 'Outlaw' }],
                      { exp: { udoli_stinu: true } });
    const pas = carTo(g, 0, 'GTR_PASSENGER');
    const barrel = board(g, 1, CardType.BARREL);
    g.activateGreenCard(0, pas.id, { targetIdx: 1, area: 'board', boardIdx: 0 });
    assert.equal(g.phase, 'RESPOND', 'Henry střílí');
    assert.equal(g.pendingResponse.targetIdx, 0);
    assert.ok(g.players[1].board.includes(barrel), 'karta se vezme až po výstřelu');
    g.handleResponse(0, null);
    assert.equal(g.players[0].health, 3);
    assert.ok(g.players[0].hand.includes(barrel) || g.players[0].board.includes(barrel), 'pak si ji vzal');
});

test('Údolí stínů – Henry Block střílí i na toho, kdo mu Vagonem s uhlím odhodí vagon', () => {
    const g = gtrGame([{ role: 'Sheriff' }, { role: 'Outlaw', character: 'Henry Block' }, { role: 'Outlaw' }],
                      { exp: { udoli_stinu: true } });
    const coal = carTo(g, 0, 'GTR_COAL');
    const dining = carTo(g, 1, 'GTR_DINING');
    g.activateGreenCard(0, coal.id, { targetIdx: 1, area: 'board', boardIdx: 0 });
    assert.equal(g.phase, 'RESPOND');
    assert.equal(g.pendingResponse.targetIdx, 0);
    assert.ok(g.players[1].board.includes(dining));
    g.handleResponse(0, null);
    assert.ok(!g.players[1].board.includes(dining));
    assert.ok(onRailDeck(g, dining));
});

const vosCard = (name) => {
    const d = rd('cards.udoli_stinu.json').find(c => c.name === name);
    const c = new Card(90000 + Math.floor(Math.random() * 9000), d.name, CardType[d.type] || d.type, Suits[d.suit] || d.suit, d.value,
                       { effect: d.effect, range: d.range, bangEffect: d.bangEffect });
    c.effect = d.effect;
    c.exp = 'udoli_stinu';
    return c;
};

test('Údolí stínů – Obětavý skok platí na Ironhorse, ne na Tombrock (R9)', () => {
    const g = gtrGame(3, { exp: { udoli_stinu: true } });
    g.players[2].hand.push(vosCard('Obětavý skok'));
    assert.equal(toEotl(g), true);
    g.handleResponse(0, null);
    assert.equal(g.phase, 'SAVE_OFFER', 'zachránce smí Ironhorse zastavit');
    assert.equal(g.pendingSave.victimIdx, 0);

    const h = gtrGame(3, { exp: { udoli_stinu: true }, costs: ['LIFE', 'BANG', 'BEER'] });
    h.players[2].hand.push(vosCard('Obětavý skok'));
    h.gtrTrain.pos = 1;
    assert.equal(h.takeRailcar(0, { carIdx: 0, pay: [] }), true, 'Tombrock');
    assert.equal(h.players[0].health, 3, 'platba životem se nezachraňuje');
    assert.notEqual(h.phase, 'SAVE_OFFER');
});

test('Údolí stínů – Obětavý skok platí i na Nejhledanějšího', () => {
    const g = gtrGame(3, { exp: { udoli_stinu: true } });
    g.players[2].hand.push(vosCard('Obětavý skok'));
    const w = gtrCard(g, 'GTR_MOST_WANTED');
    g.playCard(g.players[0].hand.indexOf(w));
    assert.equal(g.phase, 'CHECK_DRAW');
    assert.equal(g.pendingCheckDraw.playerIdx, 0);
    g.deck.cards.push(mkCard(CardType.BANG, { suit: Suits.SPADES }));
    g.triggerCheckDraw();
    g.resolveCheck();
    assert.equal(g.phase, 'DYNAMITE_DAMAGE');
    g.takeDynamiteHit(0);
    assert.equal(g.phase, 'SAVE_OFFER');
    assert.equal(g.pendingSave.victimIdx, 0);
});

test('Údolí stínů – Útěk: Vlaková loupež a Výhybka otevřou okno úniku, Revolver s nožem jde Útěkem v obraně', () => {
    const g = gtrGame(3, { exp: { udoli_stinu: true } });
    g.players[1].hand.push(vosCard('Útěk'));
    board(g, 1, CardType.BARREL);
    const rob = gtrCard(g, 'GTR_TRAIN_ROBBERY');
    g.playSpecialCard(0, 1, g.players[0].hand.indexOf(rob));
    assert.equal(g.phase, 'EVADE_OFFER');
    assert.equal(g.pendingEvade.resume.kind, 'GTR_ROBBERY');

    const s = gtrGame(3, { exp: { udoli_stinu: true } });
    s.players[1].hand.push(vosCard('Útěk'));
    const sw = gtrCard(s, 'GTR_SWITCH');
    const mine = board(s, 0, CardType.MUSTANG);
    const theirs = board(s, 1, CardType.BARREL);
    assert.equal(s.gtrPlaySwitch(0, s.players[0].hand.indexOf(sw), mine.id, 1, theirs.id), true);
    assert.equal(s.phase, 'EVADE_OFFER');
    assert.equal(s.pendingEvade.resume.kind, 'GTR_SWITCH');

    const k = gtrGame(3, { exp: { udoli_stinu: true } });
    const utek = vosCard('Útěk');
    k.players[1].hand.push(utek);
    const knife = gtrCard(k, 'GTR_KNIFE_REVOLVER');
    k.playBang(0, 1, k.players[0].hand.indexOf(knife));
    assert.equal(k.phase, 'RESPOND');
    assert.equal(require('../core/valley.js').escapeRespondOk(k, 1, utek), true);
});

test('Údolí stínů – Osobní vůz a Vagon s uhlím okno úniku neotevřou (R10), Zavazadlový vůz jako Cat Balou ano', () => {
    const g = gtrGame(3, { exp: { udoli_stinu: true } });
    g.players[1].hand.push(vosCard('Útěk'));
    const pas = carTo(g, 0, 'GTR_PASSENGER');
    const barrel = board(g, 1, CardType.BARREL);
    g.activateGreenCard(0, pas.id, { targetIdx: 1, area: 'board', boardIdx: 0 });
    assert.notEqual(g.phase, 'EVADE_OFFER');
    assert.ok(g.players[0].hand.includes(barrel) || g.players[0].board.includes(barrel));

    const c = gtrGame(3, { exp: { udoli_stinu: true } });
    c.players[1].hand.push(vosCard('Útěk'));
    const coal = carTo(c, 0, 'GTR_COAL');
    const dining = carTo(c, 1, 'GTR_DINING');
    c.activateGreenCard(0, coal.id, { targetIdx: 1, area: 'board', boardIdx: 0 });
    assert.notEqual(c.phase, 'EVADE_OFFER');
    assert.ok(!c.players[1].board.includes(dining));

    // Zavazadlový vůz se „použije jako" Panika / Cat Balou – té se cíl vyhnout smí (V3).
    const z = gtrGame(3, { exp: { udoli_stinu: true } });
    z.players[1].hand.push(vosCard('Útěk'));
    const bag = carTo(z, 0, 'GTR_BAGGAGE');
    board(z, 1, CardType.BARREL);
    z.activateGreenCard(0, bag.id, { targetIdx: 1, gtr: 'catbalou', area: 'board', boardIdx: 0 });
    assert.equal(z.phase, 'EVADE_OFFER');
});

// ── Ozbrojení a nebezpeční ───────────────────────────────────────────────────

const adData = rd('cards.ozbrojeni.json');
function adCard(g, idx, name, loads = 3) {
    const row = adData.find(c => c.name === name);
    const c = new Card(95000 + Math.floor(Math.random() * 4000), row.name, CardType[row.type], Suits[row.suit], row.value, row.props || {});
    c.effect = row.props?.effect || null;
    c.exp = row.exp;
    if (c.type === CardType.WEAPON) g.players[idx].weapon = c; else g.players[idx].board.push(c);
    g._adAdd(c, loads, { fresh: true });
    return c;
}

test('Ozbrojení: Nebezpečnou kartou se platí jako kartou ve hře, žetony se vrátí do zásoby', () => {
    const g = gtrGame(4, { exp: { ozbrojeni: true }, costs: ['CLUBS', 'BANG', 'BEER', 'BLUE'] });
    const A = require('../core/armed.js');
    const bell = adCard(g, 0, 'Zvonice', 3);
    const supply = A.adSupply(g);
    g.gtrTrain.pos = 1;   // vagon 0 pod St. Francis (♣)
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [bell.id] }), true);
    assert.ok(g.deck.discardPile.includes(bell));
    assert.equal(A.adSupply(g), supply + 3, 'žetony zpátky v zásobě');
});

test('Ozbrojení – Ms. Abigail ignoruje Vlakovou loupež J, Výhybku a Revolver s nožem s hodnotou J–A', () => {
    const ABBY = { role: 'Outlaw', character: 'Ms. Abigail' };
    const g = gtrGame([{ role: 'Sheriff' }, ABBY, { role: 'Outlaw' }], { exp: { ozbrojeni: true } });
    board(g, 1, CardType.BARREL);
    const rob = gtrCard(g, 'GTR_TRAIN_ROBBERY');
    rob.value = 'J';
    g.playSpecialCard(0, 1, g.players[0].hand.indexOf(rob));
    assert.equal(g.phase, 'EVADE_OFFER');
    assert.equal(g.pendingEvade.abigail, true);
    g.adAbigail(1);
    assert.equal(g.phase, 'PLAY');
    assert.equal(g.players[1].board.length, 1, 'nic neodhodila');

    const s = gtrGame([{ role: 'Sheriff' }, ABBY, { role: 'Outlaw' }], { exp: { ozbrojeni: true } });
    const sw = gtrCard(s, 'GTR_SWITCH');
    sw.value = 'Q';
    const mine = board(s, 0, CardType.MUSTANG);
    const theirs = board(s, 1, CardType.BARREL);
    s.gtrPlaySwitch(0, s.players[0].hand.indexOf(sw), mine.id, 1, theirs.id);
    assert.equal(s.phase, 'EVADE_OFFER');
    assert.equal(s.pendingEvade.abigail, true);

    const k = gtrGame([{ role: 'Sheriff' }, ABBY, { role: 'Outlaw' }], { exp: { ozbrojeni: true } });
    const knife = gtrCard(k, 'GTR_KNIFE_REVOLVER');
    knife.value = 'K';
    k.playBang(0, 1, k.players[0].hand.indexOf(knife));
    assert.equal(k.phase, 'RESPOND');
    assert.equal(require('../core/armed.js').adAbigailRespondOk(k, 1), true);
});

// Soak V7b to našel (~1 hra z 200 s Ozbrojením): bot se rozhodoval se zapnutým
// Bandalírem (limit BANG! +1) a zvolil Revolver s nožem. Ten jde přes play_bang, ale
// kartou BANG! není, takže ho Bandalír nad limit nepustí → server odmítl, bot dokola.
test('Ozbrojení – Bandalír: s vyčerpaným limitem bot neposílá Revolver s nožem', () => {
    const { decideBotAction } = require('../core/botPolicy.js');
    const g = gtrGame(4, { exp: { ozbrojeni: true } });
    g.turnId = 7;
    adCard(g, 0, 'Bandalír', 3);
    g.players[0].bangsPlayedThisTurn = 1;   // limit vyčerpaný
    gtrCard(g, 'GTR_KNIFE_REVOLVER');
    for (let k = 0; k < 10; k++) {
        const a = decideBotAction(g, 0);
        assert.ok(!(a && a.event === 'play_bang'), `bot nesmí Revolver nad limit: ${JSON.stringify(a)}`);
    }
    // …ani pod Zúčtováním (Divoký západ), kde se „jako BANG!" počítá skoro cokoli.
    const z = gtrGame(4, { exp: { ozbrojeni: true, divoky_zapad: true } });
    z.turnId = 7;
    z.activeWws = rd('cards.divoky_zapad.json').find(c => c.key === 'ZUCTOVANI');
    assert.ok(z.hasEvent('ZUCTOVANI'), 'předpoklad: Zúčtování platí');
    adCard(z, 0, 'Bandalír', 3);
    z.players[0].bangsPlayedThisTurn = 1;
    const zk = gtrCard(z, 'GTR_KNIFE_REVOLVER');
    assert.ok(!require('../core/playability.js').adBandCards(z, 0).includes(zk), 'Bandalír Revolver nepustí');
    for (let k = 0; k < 10; k++) {
        const a = decideBotAction(z, 0);
        assert.ok(!(a && a.event === 'play_bang' && z.players[0].hand[a.payload.cardIdx] === zk), JSON.stringify(a));
    }
    // S kartou BANG! v ruce Bandalír zapne a vystřelí jí.
    give(g, 0, CardType.BANG, { suit: Suits.HEARTS });
    const shots = Array.from({ length: 10 }, () => decideBotAction(g, 0)).filter(a => a && a.event === 'play_bang');
    shots.forEach(a => {
        assert.equal(a.payload.band, true);
        assert.equal(g.players[0].hand[a.payload.cardIdx].type, CardType.BANG);
    });
});

test('Ozbrojení – Stepní běžec smí zopakovat sejmutí Jídelního vozu', () => {
    const g = gtrGame(3, { exp: { ozbrojeni: true } });
    g.turnId = 7;
    adCard(g, 1, 'Stepní běžec', 2);
    carTo(g, 0, 'GTR_DINING');
    g.players[0].health = 2;
    g.phase = 'DRAW';
    g.startDrawPhase();
    assert.equal(g.pendingCheckDraw.reason, 'GTR_DINING');
    g.deck.cards.push(mkCard(CardType.BANG, { suit: Suits.HEARTS }));
    g.triggerCheckDraw();
    g.resolveCheck();
    assert.equal(g.phase, 'AD_REDRAW_OFFER', 'soupeř se Stepním běžcem smí srdce zopakovat');
    assert.equal(g.pendingAdRedraw.ownerIdx, 1);
});

// ── Hra pro 3 ────────────────────────────────────────────────────────────────

test('Hra pro 3: bez šerifa smí Vagon duchů kdokoli', () => {
    const g = gtrGame([{ role: 'Deputy' }, { role: 'Outlaw' }, { role: 'Renegade' }]);
    g.mode3p = true;
    const ghost = CAR(g, 'GTR_GHOST_CAR');
    g.players.forEach((p, i) => assert.ok(T.gtrPlaceTargets(g, i, ghost).includes(i), `hráč ${i}`));
});

test('Fistful – Ruská ruleta: Zavazadlový a Služební vůz účinkují jako Vedle!, Spací ne', () => {
    const { rouletteHasCard } = require('../core/playability.js');
    const mk = () => {
        const g = gtrGame(3, { exp: { fistful: true } });
        g.pendingRoulette = { playerIdx: 0, order: [0, 1, 2], pos: 0, freePass: 0 };
        g.phase = 'ROULETTE_DISCARD';
        g._continueRoulette = () => {};   // kolečko samo má vlastní testy
        return g;
    };
    let g = mk();
    carTo(g, 0, 'GTR_SLEEPER');
    board(g, 0, CardType.BARREL, { name: 'Barel' });
    assert.equal(rouletteHasCard(g, g.players[0]), false, 'Spací vůz je jen za BANG!');

    g = mk();
    const bag = carTo(g, 0, 'GTR_BAGGAGE');
    assert.equal(rouletteHasCard(g, g.players[0]), true);
    assert.deepEqual(decideBotAction(g, 0), { event: 'roulette_discard', payload: { cardId: bag.id, fromBoard: true } });
    assert.equal(g.rouletteDiscard(1, { cardId: bag.id, fromBoard: true }), null, 'není na řadě');
    const r = g.rouletteDiscard(0, { cardId: bag.id, fromBoard: true });
    assert.equal(r.card, bag);
    assert.ok(g.deck.railcars.includes(bag), 'vagon jde pod balíček vagonů');
    assert.ok(!g.deck.discardPile.includes(bag));

    g = mk();
    const cab = carTo(g, 0, 'GTR_CABOOSE');
    assert.equal(rouletteHasCard(g, g.players[0]), false, 'sám sebe odhodit neumí');
    const gun = mkCard(CardType.WEAPON, { name: 'Volcanic', props: { range: 1 } });
    g.players[0].weapon = gun;
    assert.equal(g.rouletteDiscard(0, { cardId: gun.id, fromBoard: true }), null, 'bez vagonu zbraň odhodit nejde');
    assert.equal(g.rouletteDiscard(0, { cardId: gun.id, fromBoard: true, gtrVia: cab.id }).boardIdx, 0);
    assert.equal(g.players[0].weapon.id, -1);
    assert.ok(g.players[0].board.includes(cab), 'Služební vůz zůstává');
});
