// Nálezy z auditu pravidel (prosinec 2026) – Velká vlaková loupež a její souhra
// s ostatními rozšířeními. Zbytek nálezů: test/audit.rules.test.js.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mkGame, mkCard, give, board, topDeck, CardType, Suits } = require('./_helpers.js');
const T = require('../core/trainRobbery.js');
const { gtrBagOk, repeatAimOk } = require('../core/playability.js');
const { decideBotAction } = require('../core/botPolicy.js');
const { Card } = require('../logic.js');

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.vlakova_loupez.json'), 'utf8'));
const DODGE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cards.dodge_city.json'), 'utf8'));

before(() => { console.log = () => {}; });

// Hra s vlakem: `chars` podle sedadel, `mine[i]` = vagony před hráčem i.
function gtrGame(chars = [null, null, null, null], mine = {}) {
    const g = mkGame(chars.map((c, i) => ({ role: i === 0 ? 'Sheriff' : 'Outlaw', character: c })));
    const n = chars.length;
    g.options = { expansions: { vlakova_loupez: true, dodge_city: true } };
    g.turnId = 1;
    g.gtrStationCount = n;
    g.gtrStations = DATA.stations.slice(0, n).map(s => ({ key: s.key, name: s.name, cost: s.cost }));
    g.gtrStationPile = [];
    const mk = e => g._gtrMakeRailcar(DATA.railcars.find(c => c.props.effect === e));
    const inTrain = ['GTR_OBSERVATION', 'GTR_LUMBER', 'GTR_DINING'];
    const held = Object.values(mine).flat();
    g.gtrTrain = { pos: 1, cars: inTrain.map(mk), loco: 'IRONHORSE' };
    g.deck.railcars = DATA.railcars.filter(c => ![...inTrain, ...held].includes(c.props.effect)).map(c => g._gtrMakeRailcar(c));
    g._gtrAttachDeck();
    Object.entries(mine).forEach(([i, l]) => l.forEach(e => g.players[i].board.push(mk(e))));
    g.deck.cards = Array.from({ length: 24 }, (_, i) => mkCard(CardType.MISSED, { suit: Suits.CLUBS, value: String(2 + (i % 8)) }));
    return g;
}
function card(rows, effect, name) {
    const d = rows.find(c => (effect ? c.props?.effect === effect : c.name === name));
    const c = new Card(d.id, d.name, CardType[d.type] || d.type, Suits[d.suit], d.value, d.props || {});
    c.effect = d.props?.effect;
    return c;
}
const hold = (g, i, c) => { g.players[i].hand.push(c); return c; };
const gtr = (g, i, e) => hold(g, i, card(DATA.cards, e));
const at = (g, i, c) => g.players[i].hand.indexOf(c);
const carOf = (g, i, e) => g.players[i].board.find(c => c.effect === e);
const bagOver = (g, top) => { g.deck.discard(top); return gtr(g, 0, 'GTR_MONEY_BAG'); };

// ── Stanice podle českých artů ─────────────────────────────────────────────────
test('ceny stanic: Yooma 2 libovolné karty, Virginian City 2–9 (česky podle artů)', () => {
    const y = DATA.stations.find(s => s.key === 'yooma'), v = DATA.stations.find(s => s.key === 'virginian_city');
    assert.deepEqual([y.cost, v.cost], ['TWO_ANY', 'LOW']);
    assert.match(y.text, /2 libovolné/);
    assert.match(v.text, /2–9/);
});

// ── Pytel peněz: umí i Vodojem, Výhybku, Plnou parou vpřed a Revolver s nožem ──
test('Pytel peněz × Vodojem: vezme vybraný vagon; bez volby vagonu se nic nestane', () => {
    const g = gtrGame();
    const bag = bagOver(g, card(DATA.cards, 'GTR_WATER_TOWER'));
    assert.equal(gtrBagOk(g, g.players[0], 0), true);
    g.playCard(at(g, 0, bag));
    assert.ok(g.players[0].hand.includes(bag), 'bez gtrCar server kartu odmítne (a nespadne)');
    const car = g.gtrTrain.cars[2];
    g.playCard(at(g, 0, bag), { gtrCar: 2 });
    assert.ok(g.players[0].board.includes(car));
    assert.ok(g.deck.discardPile.includes(bag));
});

test('Pytel peněz × Výhybka: výměna karet ve hře', () => {
    const g = gtrGame();
    const jail = board(g, 0, CardType.JAIL, { name: 'Vězení' });
    const barrel = board(g, 2, CardType.BARREL, { name: 'Barel' });
    const bag = bagOver(g, card(DATA.cards, 'GTR_SWITCH'));
    assert.ok(g.gtrPlaySwitch(0, at(g, 0, bag), jail.id, 2, barrel.id));
    assert.ok(g.players[0].board.includes(barrel) && g.players[2].board.includes(jail));
    assert.ok(g.deck.discardPile.includes(bag));
});

test('Pytel peněz × Plnou parou vpřed: vlak dojede na konečnou', () => {
    const g = gtrGame();
    const bag = bagOver(g, card(DATA.cards, 'GTR_FULL_STEAM'));
    g.playCard(at(g, 0, bag), { fullSteam: 'cancel' });
    assert.ok(g.deck.discardPile.includes(bag));
    assert.ok(g.pendingGtrEotl || g.gtrTrain.pos !== 1, 'konečná běží nebo proběhla');
});

test('Pytel peněz × Revolver s nožem: J–A vrátí do ruky Pytel, ne Revolver', () => {
    const g = gtrGame();
    const bag = bagOver(g, card(DATA.cards, 'GTR_KNIFE_REVOLVER'));
    g.playSpecialCard(0, 1, at(g, 0, bag));
    assert.equal(g.phase, 'RESPOND');
    assert.equal(g.players[0].bangsPlayedThisTurn, 1, 'do limitu se počítá');
    topDeck(g, Suits.CLUBS, 'K');
    g.handleResponse(1, null);
    if (g.phase === 'CHECK_DRAW') { g.triggerCheckDraw(0); g.resolveCheck(); }
    assert.ok(g.players[0].hand.includes(bag), 'Pytel je zpátky v ruce');
});

test('bot kopíruje Vodojem s vybraným vagonem (dřív poslal kartu bez volby a server spadl)', () => {
    const g = gtrGame();
    const bag = bagOver(g, card(DATA.cards, 'GTR_WATER_TOWER'));
    const a = decideBotAction(g, 0);
    if (a && a.event === 'play_card') {
        const p = typeof a.payload === 'object' ? a.payload : { index: a.payload };
        if (g.players[0].hand[p.index] === bag) assert.ok(Number.isInteger(p.gtrCar), 'payload nese vagon');
    }
});

// ── Štíty chrání i před kopií / opakováním ─────────────────────────────────────
test('Soukromý a Vězeňský vagon chrání i před zkopírovanou kartou BANG! / Duelem', () => {
    const g = gtrGame([null, null, null, null], { 1: ['GTR_PRIVATE'], 3: ['GTR_PRISONER'] });
    g.players[1].hand = [];
    assert.equal(repeatAimOk(g, 0, { effect: 'BANG', aim: 'shoot' }, 1), false);
    assert.equal(repeatAimOk(g, 0, { effect: 'BANG', aim: 'shoot' }, 3), true);
    assert.equal(repeatAimOk(g, 0, { effect: 'DUEL', aim: 'duel' }, 3), false);
    assert.equal(repeatAimOk(g, 0, { effect: 'DUEL', aim: 'duel' }, 2), true);
});

// ── Služební / Spací vůz: platí se i modrou kartou z ruky ──────────────────────
test('Služební vůz: uhnout jde i modrou kartou z ruky', () => {
    const g = gtrGame([null, null, null, null], { 1: ['GTR_CABOOSE'] });
    const barrel = g.players[1].hand[give(g, 1, CardType.BARREL, { name: 'Barel' })];
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    assert.equal(g.phase, 'RESPOND');
    const o = T.gtrReactOptions(g, 1);
    assert.deepEqual(o.map(x => x.payId), [barrel.id]);
    g.handleResponse(1, null, barrel.id, null, o[0].via);
    assert.equal(g.players[1].health, 4);
    assert.equal(g.players[1].hand.length, 0);
    assert.ok(g.deck.discardPile.includes(barrel));
    assert.equal(g.phase, 'PLAY');
});

test('Spací vůz: BANG! navíc zaplacený modrou kartou z ruky', () => {
    const g = gtrGame([null, null, null, null], { 0: ['GTR_SLEEPER'] });
    const pay = g.players[0].hand[give(g, 0, CardType.BARREL, { name: 'Barel' })];
    g.activateGreenCard(0, carOf(g, 0, 'GTR_SLEEPER').id, { targetIdx: 1, gtrPay: pay.id });
    assert.equal(g.phase, 'RESPOND');
    assert.ok(g.deck.discardPile.includes(pay));
});

// ── K zemi! bere kartu i jiným výstřelům ───────────────────────────────────────
function duckTakes(g, target, shot) {
    const evade = gtr(g, target, 'GTR_EVADED');
    assert.equal(g.phase, 'RESPOND');
    g.handleResponse(target, at(g, target, evade));
    return g.players[target].hand.includes(shot) || g.players[target].board.includes(shot);
}
test('K zemi! × Springfield: obránce si vezme Springfield (ne kartu odhozenou s ním)', () => {
    const g = gtrGame();
    const sp = hold(g, 0, card(DODGE, null, 'Springfield'));
    const other = hold(g, 0, mkCard(CardType.BEER));
    g.startDiscardExtra(at(g, 0, sp), { targetIdx: 1 });
    g.discardAnotherCard(0, at(g, 0, other));
    assert.equal(duckTakes(g, 1, sp), true);
});

test('K zemi! × zelená karta s efektem BANG!', () => {
    const g = gtrGame();
    const d = DODGE.find(c => c.props?.green && c.props?.bangEffect && /Pepperbox|Derringer|Dýka|Bizon/i.test(c.name)) ||
              DODGE.find(c => c.green && c.bangEffect) || DODGE.find(c => c.props?.bangEffect && c.props?.green);
    assert.ok(d, 'v datech je zelená karta s výstřelem');
    const gr = card(DODGE, null, d.name);
    gr.green = true; gr._playedTurn = 0;
    g.players[0].board.push(gr);
    g.activateGreenCard(0, gr.id, { targetIdx: 1 });
    assert.equal(duckTakes(g, 1, gr), true);
});

test('K zemi! × Zavazadlový vůz: vagon se vyloží před obránce, do ruky nejde', () => {
    const g = gtrGame([null, null, null, null], { 0: ['GTR_BAGGAGE'] });
    const car = carOf(g, 0, 'GTR_BAGGAGE');
    g.activateGreenCard(0, car.id, { targetIdx: 1, gtr: 'bang' });
    const evade = gtr(g, 1, 'GTR_EVADED');
    g.handleResponse(1, at(g, 1, evade));
    assert.ok(g.players[1].board.includes(car));
    assert.ok(!g.players[1].hand.includes(car));
    assert.ok(!g.deck.railcars.includes(car));
});

test('K zemi! × Pytel peněz kopírující BANG!: obránce si bere Pytel', () => {
    const g = gtrGame();
    const bag = bagOver(g, mkCard(CardType.BANG, { name: 'Bang!' }));
    g.playSpecialCard(0, 1, at(g, 0, bag));
    assert.equal(duckTakes(g, 1, bag), true);
});

// ── Evan Babbit × Apache Kid ───────────────────────────────────────────────────
test('Evan Babbit odkloní kárový BANG! na Apache Kida: na toho nepůsobí', () => {
    const g = gtrGame([null, 'Evan Babbit', 'Apache Kid', null]);
    g.playBang(0, 1, give(g, 0, CardType.BANG, { name: 'Bang!', suit: Suits.DIAMONDS }));
    const pay = g.players[1].hand[give(g, 1, CardType.BEER, { suit: Suits.DIAMONDS })];
    assert.equal(g.gtrEvan(1, pay.id, 2), true);
    assert.equal(g.phase, 'PLAY');
    assert.equal(g.players[2].health, 4);
    assert.equal(g.players[1].health, 4);
});

// ── Sgt. Blaze: Houfnice i kopie Salonu ────────────────────────────────────────
test('Sgt. Blaze vyjme hráče i z Houfnice a ze zkopírovaného Salonu', () => {
    const g = gtrGame(['Sgt. Blaze', null, null, null]);
    const h = card(DODGE, null, 'Houfnice');
    h.green = true; h._playedTurn = 0;
    g.players[0].board.push(h);
    g.gtrBlazePick(2);
    g.activateGreenCard(0, h.id, null);
    const hit = [];
    for (let s = 0; s < 6 && g.phase === 'RESPOND'; s++) { hit.push(g.pendingResponse.targetIdx); g.handleResponse(g.pendingResponse.targetIdx, null); }
    assert.deepEqual(hit, [1, 3]);

    const k = gtrGame(['Sgt. Blaze', null, null, null]);
    k.players.forEach(p => { p.health = 2; });
    const bag = bagOver(k, mkCard(CardType.SALOON, { name: 'Salón' }));
    k.gtrBlazePick(1);
    k.playCard(at(k, 0, bag));
    assert.deepEqual(k.players.map(p => p.health), [3, 2, 3, 3]);
});

// ── Expresní vůz × Suzy Lafayette ──────────────────────────────────────────────
test('Expresní vůz: Suzy Lafayette odhodí ruku, lízne si a teprve pak jde tah navíc', () => {
    const g = gtrGame(['Suzy Lafayette', null, null, null], { 0: ['GTR_EXPRESS'] });
    give(g, 0, CardType.BANG);
    g.activateGreenCard(0, carOf(g, 0, 'GTR_EXPRESS').id, null);
    assert.equal(g.phase, 'SUZY_DRAW');
    g.suzyLafayetteDraw(0);
    assert.equal(g.players[0].hand.length, 1);
    assert.equal(g.currentPlayerIndex, 0);
    assert.equal(g._extraTurn, true);
    assert.equal(g.phase, 'DRAW');
});

// ── Odškodnění: každé „vezme / donutí odhodit" ─────────────────────────────────
const withRefund = (g, i) => { const c = card(DATA.cards, 'GTR_REFUND'); g.players[i].board.push(c); return c; };

test('Odškodnění: Cirkusácký vagon donutí k odhozu → majitel si lízne', () => {
    const g = gtrGame([null, null, null, null], { 0: ['GTR_CIRCUS'] });
    withRefund(g, 1);
    board(g, 1, CardType.BARREL, { name: 'Barel' });
    g.activateGreenCard(0, carOf(g, 0, 'GTR_CIRCUS').id, null);
    assert.equal(g.pendingSelection.targetIdx, 1);
    g.resolveCardSelection(1, 'board', 1);
    assert.equal(g.phase, 'UHYB_DRAW');
    g.uhybDraw(1);
    assert.equal(g.players[1].hand.length, 1);
    assert.equal(g.phase, 'PLAY');
});

test('Odškodnění: El Gringo vezme kartu → okradený střelec si lízne', () => {
    const g = gtrGame([null, 'El Gringo', null, null]);
    withRefund(g, 0);
    const b = give(g, 0, CardType.BANG);
    give(g, 0, CardType.BEER); give(g, 0, CardType.BEER);
    g.playBang(0, 1, b);
    g.handleResponse(1, null);
    assert.equal(g.phase, 'EL_GRINGO_STEAL');
    g.elGringoSteal(1);
    assert.equal(g.phase, 'UHYB_DRAW');
    g.uhybDraw(0);
    assert.equal(g.players[0].hand.length, 2, '2 − ukradená + líznutá');
    assert.equal(g.phase, 'PLAY');
});

test('Odškodnění: Flint Westwood bere dvě karty → dvě líznutí', () => {
    const g = gtrGame(['Flint Westwood', null, null, null]);
    withRefund(g, 1);
    const my = g.players[0].hand[give(g, 0, CardType.BANG)];
    for (let i = 0; i < 3; i++) give(g, 1, CardType.BEER);
    g.useFlintWestwood(0, 1, my.id);
    let n = 0;
    // Dvě stejná odložená líznutí se slévají do jedné fáze lízání o dvou kartách.
    while ((g.phase === 'UHYB_DRAW' || g.phase === 'DRAW') && n++ < 5) {
        if (g.phase === 'DRAW') { assert.equal(g.drawPhaseState.playerIdx, 1); g.drawCard('deck'); } else g.uhybDraw(1);
    }
    assert.equal(g.players[1].hand.length, 3 - 2 + 1 + 2);
    assert.equal(g.phase, 'PLAY');
});

test('Odškodnění: Youl Grinner bere kartu → dávající si lízne', () => {
    const g = gtrGame(['Youl Grinner', null, null, null]);
    withRefund(g, 1);
    give(g, 1, CardType.BEER); give(g, 1, CardType.BEER);
    g.startDrawPhase();
    assert.equal(g.phase, 'GRINNER_GIVE');
    g.grinnerGive(1, g.players[1].hand[0].id);
    let n = 0;
    while (g.phase === 'UHYB_DRAW' && n++ < 3) g.uhybDraw(1);
    assert.equal(g.players[1].hand.length, 2, '2 − daná + líznutá');
    assert.equal(g.phase, 'DRAW', 'a hra jde dál do fáze lízání');
});

test('Odškodnění: karta odhozená kvůli Brokovnici → majitel si lízne', () => {
    const g = gtrGame();
    withRefund(g, 1);
    give(g, 1, CardType.BEER);
    g.phase = 'SHOTGUN_DISCARD';
    g.pendingShotgun = { playerIdx: 1, attackerIdx: 0 };
    assert.ok(g.vosPick(1, [g.players[1].hand[0].id]));
    if (g.phase === 'UHYB_DRAW') g.uhybDraw(1);
    assert.equal(g.players[1].hand.length, 1);
    assert.equal(g.phase, 'PLAY');
});

// ── Benny Brawler na konečné ───────────────────────────────────────────────────
test('Benny Brawler: na konečné má šanci vzít vagon, i když už v tahu bral – a klidně víckrát', () => {
    const g = gtrGame(['Benny Brawler', null, null, null]);
    g.gtrStations = ['BANG', 'BANG', 'BANG', 'BANG'].map(c => {
        const s = DATA.stations.find(x => x.cost === c); return { key: s.key, name: s.name, cost: s.cost };
    });
    g.gtrTrain.pos = 2;
    const pay = Array.from({ length: 5 }, () => g.players[0].hand[give(g, 0, CardType.BANG, { suit: Suits.CLUBS })].id);
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [pay[0]] }), true);
    g._gtrAdvance(g.gtrStationCount - g.gtrTrain.pos, { cause: 'full_steam', times: 0, ret: 'PLAY' });
    assert.equal(g.phase, 'GTR_EOTL_TAKE');
    const n0 = g.players[0].board.filter(c => c.railcar).length;
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [pay[1]] }), true);
    assert.equal(g.phase, 'GTR_EOTL_TAKE', 'smí vzít další');
    assert.equal(g.takeRailcar(0, { carIdx: 0, pay: [pay[2]] }), true);
    assert.equal(g.players[0].board.filter(c => c.railcar).length, n0 + 2);
});

// ── Tah navíc z Expresního vozu je poslední ────────────────────────────────────
// „Po dodatečném tahu […] nemůžete získat žádný další tah navíc."
test('v tahu navíc z Expresního vozu už žádný další nejde získat (Vendeta, Don Bell, Zlatá horečka)', () => {
    const mk = (char) => {
        const g = gtrGame([null, null, null, null], { 0: ['GTR_EXPRESS'] });
        g._goldRush = true;
        g.activateGreenCard(0, carOf(g, 0, 'GTR_EXPRESS').id, null);
        assert.equal(g._gtrExpressDone, true);
        g.players[0].character = char;   // Don Bell by jinak snímal už na konci prvního tahu
        g.phase = 'PLAY';
        return g;
    };
    const v = mk(null);
    v.activeFistful = { key: 'VENDETA' };
    v.nextTurn();
    assert.equal(v.currentPlayerIndex, 1, 'Vendeta se nesnímá');

    const b = mk('Don Bell');
    b.nextTurn();
    assert.equal(b.currentPlayerIndex, 1, 'Don Bell taky ne');

    const z = mk(null);
    z.players[0].health = 2;
    z.players[0]._gearExtraTurn = true;
    z.nextTurn();
    assert.equal(z.currentPlayerIndex, 1, 'karta Zlatá horečka tah navíc nedá');
    assert.equal(z.players[0].health, z.players[0].maxHealth, 'ale doléčí');
    assert.equal(z.players[0]._gearExtraTurn, false);
});
