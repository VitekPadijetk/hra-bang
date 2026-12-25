// Nálezy z auditu pravidel (prosinec 2026): co se lišilo od pravidel a oficiálních FAQ.
// Základní hra, Dodge City, High Noon, Fistful, Divoký západ, Zlatá horečka, Údolí stínů
// a Ozbrojení. Nálezy z Velké vlakové loupeže jsou v test/audit.gtr.test.js.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { mkGame, mkCard, give, board, topDeck, CardType, Suits } = require('./_helpers.js');
const { computeDistance, computeCanHit } = require('../core/distance.js');
const { decideBotAction } = require('../core/botPolicy.js');

before(() => { console.log = () => {}; });

const rd = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
const hnData = rd('cards.high_noon.json'), ffData = rd('cards.fistful.json');
const wws = key => rd('cards.divoky_zapad.json').find(c => c.key === key);
const fill = (g, n = 12) => { for (let i = 0; i < n; i++) g.deck.cards.unshift(mkCard(CardType.MISSED, { suit: Suits.SPADES, value: '3' })); return g; };
const mustang = (g, i) => board(g, i, CardType.EQUIPMENT, { name: 'Mustang', effect: 'mustang' });
const O = (character, o = {}) => ({ role: 'Outlaw', character, ...o });

// ── Poslední život zachráněný Pivem je pořád zásah ─────────────────────────────
test('Bart Cassidy zachráněný Pivem na posledním životě si za zásah lízne', () => {
    const g = fill(mkGame([{ role: 'Sheriff' }, O('Bart Cassidy', { health: 1 }), O()]));
    const beer = give(g, 1, CardType.BEER);
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    g.beerLastLifeSave(1, beer);
    assert.equal(g.players[1].health, 1);
    assert.equal(g.phase, 'BART_DRAW');
    g.bartCassidyDraw(1);
    assert.equal(g.players[1].hand.length, 1);
    assert.equal(g.phase, 'PLAY');
});

test('El Gringo zachráněný Pivem na posledním životě krade útočníkovi kartu', () => {
    const g = fill(mkGame([{ role: 'Sheriff' }, O('El Gringo', { health: 1 }), O()]));
    const beer = give(g, 1, CardType.BEER);
    const b = give(g, 0, CardType.BANG);
    give(g, 0, CardType.MISSED);
    g.playBang(0, 1, b);
    g.beerLastLifeSave(1, beer);
    assert.equal(g.phase, 'EL_GRINGO_STEAL');
    g.elGringoSteal(1);
    assert.equal(g.players[1].hand.length, 1);
    assert.equal(g.players[0].hand.length, 0);
});

// ── Sid Ketchum ve dvou ────────────────────────────────────────────────────────
test('Sid Ketchum se na posledním životě zachrání i ve dvou hráčích (Pivo ne)', () => {
    const g = fill(mkGame([{ role: 'Sheriff' }, { role: 'Renegade', character: 'Sid Ketchum', health: 1 }]));
    give(g, 1, CardType.BEER); give(g, 1, CardType.BEER);
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    assert.equal(g.phase, 'RESPOND');
    const a = decideBotAction(g, 1);
    assert.ok(/sid/i.test(a.event), `bot použije Sida, ne Pivo: ${a.event}`);
    g.sidLastLifeSave(1, 0, 1);
    assert.equal(g.players[1].health, 1);
    assert.equal(g.players[1].hand.length, 0);
    assert.equal(g.phase, 'PLAY');
});

// ── Suzy Lafayette a Duel ──────────────────────────────────────────────────────
test('Suzy Lafayette: Duel zahraný jako poslední karta → lízne si až po souboji', () => {
    const g = fill(mkGame([{ role: 'Sheriff', character: 'Suzy Lafayette' }, O(), O()]));
    g.playSpecialCard(0, 1, give(g, 0, CardType.DUEL));
    assert.equal(g.phase, 'RESPOND', 'nejdřív duel');
    assert.equal(g.players[0].hand.length, 0);
    g.handleResponse(1, null);
    assert.equal(g.phase, 'SUZY_DRAW');
});

// ── Pokuta šerifa ──────────────────────────────────────────────────────────────
test('šerif za zabití pomocníka přijde i o vybavení Zlaté horečky', () => {
    const g = fill(mkGame([{ role: 'Sheriff' }, { role: 'Deputy', health: 1 }, O(), O()]));
    g.gearCardData = rd('cards.zlata_horecka.json');
    g._setupGearDeck({ expansions: { zlata_horecka: true } });
    g.players[0].gear = [g._gearDraw()];
    g.players[0].nuggets = 3;
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    g.handleResponse(1, null);
    assert.equal(g.players[1].health, 0);
    assert.equal((g.players[0].gear || []).length, 0);
    assert.ok(g.players[0].nuggets >= 3, 'valouny zůstávají');
});

test('šerif Vulture Sam + Vera Custer: pomocníkovy karty se rozdělí a šerif pak odhodí VŠE', () => {
    const g = fill(mkGame([{ role: 'Sheriff', character: 'Vulture Sam' }, { role: 'Deputy', health: 1 },
                           O('Vera Custer'), O()]));
    g.players[2]._copiedCharacter = 'Vulture Sam';
    for (let i = 0; i < 3; i++) give(g, 1, CardType.BEER);
    g.players[1].hand.forEach(c => { c.type = CardType.MISSED; });
    const keep = give(g, 0, CardType.BANG); give(g, 0, CardType.BEER);
    g.handleDamage(1, 0);
    g._processSpecialQueue();
    let n = 0;
    while (g.phase === 'SELECTING_TARGET_CARD' && n++ < 10) g.resolveCardSelection(g.pendingSelection.attackerIdx, 'hand', 0);
    assert.equal(g.pendingVultureSplit, null);
    assert.equal(g.players[0].hand.length, 0, 'šerif přišel i o karty získané jako Sam');
    assert.ok(g.players[2].hand.length >= 1, 'Vera si svůj díl nechala');
    assert.ok(keep >= 0);
});

// ── Slab the Killer × Jourdonnais s Barelem ────────────────────────────────────
test('Slab × Jourdonnais s Barelem: po prvním srdci snímá podruhé, dvě srdce = úplný úhyb', () => {
    const g = mkGame([{ role: 'Sheriff', character: 'Slab the Killer' }, O('Jourdonnais'), O()]);
    fill(g);
    board(g, 1, CardType.BARREL, { name: 'Barel' });
    topDeck(g, Suits.HEARTS); topDeck(g, Suits.HEARTS);
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    g.triggerBarrelDraw(1); g.resolveCheck();
    assert.equal(g.phase, 'BARREL_DRAW', 'druhé sejmutí');
    g.triggerBarrelDraw(1); g.resolveCheck();
    assert.equal(g.phase, 'PLAY');
    assert.equal(g.players[1].health, 4);
});

// ── Doroty: hraje PORUČENÝ ─────────────────────────────────────────────────────
test('Doroty: schopnost Belle Star se řídí tím, kdo kartu opravdu hraje', () => {
    const mk = (a, b) => {
        const g = mkGame([{ role: 'Sheriff', character: a }, O(b), O(), O()]);
        g.activeWws = wws('ZURIVA_DOROTY');
        mustang(g, 2);
        give(g, 1, CardType.BANG);
        g.dorothyCommand(0, 'Bang!', 1);
        return (g.pendingDorothy.targets || []).includes(2);
    };
    assert.equal(mk(null, 'Belle Star'), true, 'poručená Belle Mustang cíle nevidí');
    assert.equal(mk('Belle Star', null), false, 'poroučející Belle poručenému nepomůže');
});

test('Doroty: odměnu za banditu i pokutu šerifa má ten, kdo kartu zahrál', () => {
    const g = fill(mkGame([{ role: 'Sheriff' }, O(), { role: 'Outlaw', health: 1 }, { role: 'Renegade' }]));
    g.activeWws = wws('ZURIVA_DOROTY');
    give(g, 0, CardType.BEER);
    give(g, 1, CardType.BANG);
    g.dorothyCommand(0, 'Bang!', 1);
    g.dorothyChooseTarget(0, 2);
    g.handleResponse(2, null);
    assert.equal(g.players[2].health, 0);
    assert.equal(g.drawPhaseState ? g.drawPhaseState.playerIdx : 1, 1, 'líže střelec, ne poroučející');
    assert.equal(g.players[0].hand.length, 1);
});

test('Lee Van Kliff: poručením cizí hnědé karty (Doroty) neztratí možnost zopakovat svou', () => {
    const g = fill(mkGame([{ role: 'Sheriff', character: 'Lee Van Kliff' }, O(), O(), O()]));
    g.activeWws = wws('ZURIVA_DOROTY');
    g.turnId = 3;
    const store = give(g, 0, CardType.BANG);
    g.playBang(0, 1, store);
    g.handleResponse(1, null);
    assert.equal(g._lastBrown.playerIdx, 0);
    give(g, 1, CardType.BANG);
    g.dorothyCommand(0, 'Bang!', 1);
    g.dorothyChooseTarget(0, 2);
    g.handleResponse(2, null);
    assert.equal(g._lastBrown.playerIdx, 0, 'paměť zůstala u jeho karty');
});

test('Greygory Deck: vylosuje si Suzy a nemá karty → lízne si ještě před fází 1', () => {
    const g = fill(mkGame([{ role: 'Sheriff', character: 'Greygory Deck' }, O('Bart Cassidy'), O('Rose Doolan')]));
    g.wwsCardData = rd('cards.divoky_zapad.json');
    g.players[0]._greygoryChars = ['Kit Carlson', 'Lucky Duke'];
    assert.equal(g._beginTurn(), true, 'nabídka výměny');
    assert.equal(g.phase, 'GREYGORY_OFFER');
    g._greygoryDraw = (i) => { g.players[i]._greygoryChars = ['Suzy Lafayette', 'Rose Doolan']; };
    assert.equal(g.resolveGreygory(0, true), true);
    assert.equal(g.phase, 'SUZY_DRAW');
    g.suzyLafayetteDraw(0);
    assert.equal(g.players[0].hand.length, 1);
    assert.equal(g.phase, 'DRAW', 'a pak normální fáze lízání');
});

// ── Belle Star (Dodge City) ────────────────────────────────────────────────────
test('Belle Star na tahu: cizí Mustang neplatí ani pro vzdálenost mezi ostatními', () => {
    const g = mkGame([{ role: 'Sheriff', character: 'Belle Star' }, O(), O(), O(), O()]);
    mustang(g, 2);
    assert.equal(computeDistance(g, 0, 2), 2);
    assert.equal(computeDistance(g, 1, 2), 1, 'Roztříštěná kulka od P1 na P2');
    g.currentPlayerIndex = 1;
    assert.equal(computeDistance(g, 1, 2), 2, 'mimo její tah Mustang platí');
});

// ── Ozbrojení: Zvonice platí na kartu, ne na schopnost ─────────────────────────
test('Zvonice zkracuje vzdálenost kartám, ne schopnostem (opts.noBell)', () => {
    const g = mkGame([{ role: 'Sheriff', character: 'Doc Holyday' }, O(), O(), O(), O()]);
    g.options = { expansions: { ozbrojeni: true } };
    const row = rd('cards.ozbrojeni.json').find(c => c.name === 'Zvonice');
    const bell = mkCard(CardType[row.type] || row.type, { name: row.name, effect: row.props.effect, props: row.props });
    bell.dangerous = true; bell.exp = row.exp;
    g.players[0].board.push(bell);
    g.turnId = 5;
    g._adAdd(bell, 3, { fresh: true });
    assert.equal(g.adUse(0, bell.id), true);
    assert.equal(computeDistance(g, 0, 2), 1);
    assert.equal(computeDistance(g, 0, 2, { noBell: true }), 2);
    assert.equal(computeCanHit(g, 0, 2), true);
    assert.equal(computeCanHit(g, 0, 2, undefined, { noBell: true }), false);
});

// ── High Noon + Fistful: jeden, nebo dva balíčky ───────────────────────────────
function eventsGame(opts) {
    const g = mkGame([{ role: 'Sheriff' }, O(), O(), O()]);
    g.highNoonCardData = hnData;
    g.fistfulCardData = ffData;
    const o = { expansions: { high_noon: true, fistful: true }, ...opts };
    g._setupEventDeck(o);
    g._setupFistfulDeck(o);
    return g;
}
test('události: výchozí jsou dva balíčky, vypnutá volba dá jeden o 12 kartách a závěrečné', () => {
    [{}, { twoEventDecks: true }].forEach(o => {
        const g = eventsGame(o);
        assert.ok(g.eventDeck.length > 5 && g.ffDeck.length > 5);
        assert.equal(g.ffDeck[0].key, 'FISTFUL_OF_CARDS');
    });
    const seen = new Set();
    for (let k = 0; k < 40; k++) {
        const g = eventsGame({ twoEventDecks: false });
        assert.equal(g.ffDeck.length, 0);
        assert.equal(g.eventDeck.length, 13);
        assert.ok(['PRAVE_POLEDNE', 'FISTFUL_OF_CARDS'].includes(g.eventDeck[0].key));
        seen.add(g.eventDeck[0].key);
        assert.ok(!g.eventDeck.slice(1).some(c => ['PRAVE_POLEDNE', 'FISTFUL_OF_CARDS'].includes(c.key)));
        assert.equal(new Set(g.eventDeck.map(c => c.key)).size, 13, 'žádná dvakrát');
        g.eventDeck.forEach(c => assert.equal(!!c.ff, ffData.some(x => x.key === c.key), c.key));
    }
    assert.equal(seen.size, 2, 'závěrečná karta se losuje');
});

test('události: volba nic nemění, když se hraje jen jedno z rozšíření', () => {
    const g = mkGame([{ role: 'Sheriff' }, O(), O(), O()]);
    g.highNoonCardData = hnData; g.fistfulCardData = ffData;
    const o = { expansions: { fistful: true }, twoEventDecks: false };
    g._setupEventDeck(o); g._setupFistfulDeck(o);
    assert.equal(g.eventDeck.length, 0);
    assert.ok(g.ffDeck.length > 5);
});

test('události: karta Fistfulu ze společného balíčku platí a Ruská ruleta se spustí', () => {
    const g = eventsGame({ twoEventDecks: false });
    fill(g);
    g.players.forEach((p, i) => give(g, i, CardType.MISSED, { name: 'Vedle!' }));
    g._sheriffTurns = 1;
    const ff = k => ({ ...ffData.find(c => c.key === k), ff: true });
    g.eventDeck = [g.eventDeck[0], ff('RUSKA_RULETA')];
    g._beginTurn();
    assert.equal(g.activeEvent.key, 'RUSKA_RULETA');
    assert.equal(g.hasEvent('RUSKA_RULETA'), true);
    assert.equal(g._pendingHighNoonReveal.ff, true, 'klient pozná, čí obrázek kreslit');
    assert.ok(g.pendingRoulette, 'ruleta běží');
    assert.equal(g.activeFistful, null);
});
