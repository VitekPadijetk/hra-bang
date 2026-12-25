// Nálezy z auditu pravidel (prosinec 2026) – Ozbrojení a nebezpeční, Údolí stínů a pár
// schopností postav, které se s nimi potkávají.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { mkGame, mkCard, give, board, topDeck, CardType, Suits } = require('./_helpers.js');
const { Card } = require('../logic.js');
const { distinctCardKinds } = require('../logic/entities.js');

before(() => { console.log = () => {}; });
const rd = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
const ad = rd('cards.ozbrojeni.json'), vos = distinctCardKinds(rd('cards.udoli_stinu.json'));
let _id = 96000;
function hold(g, i, rows, name, o = {}) {
    const r = rows.find(c => c.name === name);
    const c = new Card(_id++, r.name, CardType[r.type] || r.type, o.suit || Suits[r.suit] || r.suit, o.value || r.value, r.props || { effect: r.effect, range: r.range });
    c.effect = (r.props && r.props.effect) || r.effect || null;
    c.exp = r.exp;
    g.players[i].hand.push(c);
    return c;
}
function mk(specs, opts) {
    const g = mkGame(specs, opts);
    g.options = { expansions: { ozbrojeni: true, udoli_stinu: true } };
    g.turnId = 7;
    for (let i = 0; i < 16; i++) g.deck.cards.unshift(mkCard(CardType.MISSED, { suit: Suits.SPADES, value: '4' }));
    return g;
}
const at = (g, i, c) => g.players[i].hand.indexOf(c);

test('Skrč se! s vylepšením proti Slabovi: druhé Vedle! nepřišlo, karta se přesto vrátí do ruky', () => {
    const g = mk([{ character: 'Slab the Killer' }, {}, {}]);
    const duck = hold(g, 1, ad, 'Skrč se!');
    g._adAdd(g.players[1], 2);
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    g.handleResponse(1, at(g, 1, duck), null, { up: 1, pay: [{ seat: 1, cardId: null }, { seat: 1, cardId: null }] });
    assert.equal(g.phase, 'RESPOND', 'Slab chce ještě jedno');
    g.handleResponse(1, null);
    assert.equal(g.players[1].health, 3);
    assert.ok(g.players[1].hand.some(c => c.id === duck.id), 'vylepšení je zaplacené, karta se vrací');
});

test('Julie Cutter × Dvojitá rána: jedno sejmutí, a až po obou zásazích', () => {
    const g = mk([{}, { character: 'Julie Cutter' }, {}]);
    g._startAimHits(1, 0, 2);
    assert.equal(g.phase, 'DYNAMITE_DAMAGE');
    g.takeDynamiteHit(1);
    assert.notEqual(g.phase, 'CHECK_DRAW', 'po první ráně se ještě nesnímá');
    g.takeDynamiteHit(1);
    assert.equal(g.players[1].health, 2);
    assert.equal(g.phase, 'CHECK_DRAW');
    assert.equal(g.pendingCheckDraw.reason, 'AD_JULIE');
    assert.equal(g.specialActionQueue.filter(a => a.type === 'AD_JULIE_CHECK').length, 0, 'podruhé už ne');
});

test('Greg Digger: vyřazený duch se cizí smrtí neléčí', () => {
    const g = mk([{ role: 'Sheriff' }, { role: 'Outlaw', health: 1 }, { role: 'Outlaw', character: 'Greg Digger', health: 0 }, { role: 'Renegade' }]);
    g.handleDamage(1, 0);
    assert.equal(g.players[2].health, 0);
});

test('Molly Stark: Pivo na posledním životě mimo svůj tah je zahraná karta → líznutí', () => {
    const g = mk([{ role: 'Sheriff' }, { character: 'Molly Stark', health: 1 }, {}]);
    const beer = give(g, 1, CardType.BEER);
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    g.beerLastLifeSave(1, beer);
    assert.equal(g.players[1].health, 1);
    assert.equal(g.phase, 'DRAW');
    assert.equal(g.drawPhaseState.playerIdx, 1);
    g.drawCard('deck');
    assert.equal(g.players[1].hand.length, 1);
    assert.equal(g.phase, 'PLAY');
});

test('Ms. Abigail smí ignorovat i Opětovnou palbu J–A', () => {
    const g = mk([{}, { character: 'Ms. Abigail' }, {}]);
    g.currentPlayerIndex = 1;
    const bf = hold(g, 0, vos, 'Opětovná palba', { value: 'K' });
    g.playBang(1, 0, give(g, 1, CardType.BANG));
    g.handleResponse(0, at(g, 0, bf));
    assert.equal(g.phase, 'RESPOND');
    assert.equal(g.pendingResponse.targetIdx, 1);
    assert.equal(!!(g.pendingResponse.vos && g.pendingResponse.vos.adAbby), true);
});

test('výstřel schopností (Mexicali Kid) není karta: Útěk ho nezruší', () => {
    const g = mk([{ character: 'Mexicali Kid' }, {}, {}]);
    g._adAdd(g.players[0], 4);
    assert.ok(g.adMexicali(0, 1, [{ seat: 0, cardId: null }, { seat: 0, cardId: null }]) !== false);
    assert.equal(g.phase, 'RESPOND');
    const esc = hold(g, 1, vos, 'Útěk');
    const { escapeRespondOk } = require('../core/valley.js');
    assert.ok(!escapeRespondOk(g, 1, esc));
});
