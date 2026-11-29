// Kronika – fáze K2: pravidla hlásí výstřely, obranu, zranění a léčení tak, aby se
// z událostí `logEvent` dala sestavit kronika (core/chronicle.js) s výsledkem u
// každého výstřelu. Plán docs/kronika-plan.md §3.3.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { mkGame, give, board, topDeck, CardType, Suits } = require('./_helpers.js');
const { toPublicEntry, appendEntry } = require('../core/chronicle.js');

before(() => { console.log = () => {}; });

// Hra se sběrem událostí; `chron()` vrátí kroniku (pid = sedadlo).
function mk(specs, opts) {
    const g = mkGame(specs, opts);
    const events = [];
    g._onEvent = (e) => events.push(e);
    g.chron = () => {
        const list = [];
        for (const e of events) {
            const en = toPublicEntry(e, { pidOf: (seat) => seat });
            if (en) appendEntry(list, en);
        }
        return list;
    };
    g.events = events;
    return g;
}
const shots = (g) => g.chron().filter(e => e.kind === 'shot');

test('logEvent doplní sedadla podle jména (wi/ti/bi)', () => {
    const g = mk([{ name: 'Anna' }, { name: 'Bob' }]);
    g.logEvent('special', { who: 'Bob', target: 'Anna', by: 'Bob', card: 'Vězení' });
    const e = g.events[0];
    assert.equal(e.wi, 1);
    assert.equal(e.ti, 0);
    assert.equal(e.bi, 1);
    g.logEvent('special', { who: 'Nikdo' });
    assert.equal('wi' in g.events[1], false);
});

test('BANG! → Vedle!: výstřel s výsledkem vedle, obrana se stejným shotId', () => {
    const g = mk([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    const bang = give(g, 0, CardType.BANG);
    give(g, 1, CardType.MISSED, { name: 'Vedle!' });
    g.playBang(0, 1, bang);
    g.handleResponse(1, 0);
    const s = shots(g);
    assert.equal(s.length, 1);
    assert.equal(s[0].actor, 0);
    assert.equal(s[0].target, 1);
    assert.equal(s[0].outcome, 'vedle');
    const d = g.chron().find(e => e.kind === 'defend');
    assert.equal(d.shotId, s[0].shotId);
    assert.equal(d.card, 'Vedle!');
});

test('BANG! → pas: zásah se životy', () => {
    const g = mk([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    g.handleResponse(1, null);
    const [s] = shots(g);
    assert.equal(s.outcome, 'zasah');
    assert.equal(s.hp, '4→3');
    const dmg = g.chron().find(e => e.kind === 'damage');
    assert.equal(dmg.actor, 0);
    assert.equal(dmg.target, 1);
});

test('Barel ♥: výsledek barel', () => {
    const g = mk([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    board(g, 1, CardType.BARREL, { name: 'Barel' });
    topDeck(g, Suits.HEARTS);
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    g.triggerBarrelDraw();
    g.resolveCheck();
    assert.equal(shots(g)[0].outcome, 'barel');
});

test('Slab: první Vedle! nestačí, pas = zásah', () => {
    const g = mk([{ role: 'Sheriff', character: 'Slab the Killer' }, { role: 'Outlaw' }]);
    give(g, 1, CardType.MISSED, { name: 'Vedle!' });
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    g.handleResponse(1, 0);
    g.handleResponse(1, null);
    assert.equal(shots(g)[0].outcome, 'zasah');
});

test('Úhyb má vlastní výsledek', () => {
    const g = mk([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    give(g, 1, CardType.UHYB, { name: 'Úhyb', props: {} });
    g.players[1].hand[0].draw = 1;
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    g.handleResponse(1, 0);
    assert.equal(shots(g)[0].outcome, 'uhyb');
});

test('Kulomet: každý cíl je samostatný výstřel s vlastním výsledkem', () => {
    const g = mk([{ role: 'Sheriff' }, { role: 'Outlaw' }, { role: 'Renegade' }]);
    give(g, 1, CardType.MISSED, { name: 'Vedle!' });
    g.playSpecialCard(0, null, give(g, 0, CardType.GATLING, { name: 'Kulomet' }));
    g.handleResponse(1, 0);       // Vedle!
    g.handleResponse(2, null);    // zásah
    const s = shots(g);
    assert.deepEqual(s.map(e => [e.target, e.card, e.outcome]),
        [[1, 'Kulomet', 'vedle'], [2, 'Kulomet', 'zasah']]);
    // samotné zahrání Kulometu je karta, ne výstřel bez cíle
    assert.ok(g.chron().some(e => e.kind === 'play' && e.card === 'Kulomet'));
});

test('Indiáni!: obrana kartou BANG! = ubránil', () => {
    const g = mk([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    give(g, 1, CardType.BANG, { name: 'BANG!' });
    g.playSpecialCard(0, null, give(g, 0, CardType.INDIANS, { name: 'Indiáni!' }));
    g.handleResponse(1, 0);
    assert.equal(shots(g)[0].outcome, 'ubranil');
});

test('Duel: výměna BANG! nerozhoduje, zásah vyzyvatele = zásah', () => {
    const g = mk([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    const duel = give(g, 0, CardType.DUEL, { name: 'Duel' });
    const tb = give(g, 1, CardType.BANG, { name: 'BANG!' });
    g.playSpecialCard(0, 1, duel);
    g.handleResponse(1, tb);
    g.handleResponse(0, null);
    const s = shots(g);
    assert.equal(s.length, 1);                 // special „Duel" se nezdvojí
    assert.equal(s[0].card, 'Duel');
    assert.equal(s[0].outcome, 'zasah');
    const dmg = g.chron().find(e => e.kind === 'damage');
    assert.equal(dmg.target, 0);
    assert.equal(dmg.shotId, s[0].shotId);
});

test('starý výstřel se nepřilepí k pozdějšímu zranění téhož cíle (dynamit…)', () => {
    const g = mk([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    give(g, 1, CardType.MISSED, { name: 'Vedle!' });
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    g.handleResponse(1, 0);
    g.handleDamage(1, null);
    const dmg = g.chron().find(e => e.kind === 'damage');
    assert.equal(dmg.shotId, undefined);
    assert.equal(shots(g)[0].outcome, 'vedle');
});

test('léčení: Pivo zapíše heal se životy', () => {
    const g = mk([{ role: 'Sheriff', health: 2 }, { role: 'Outlaw' }, { role: 'Renegade' }]);
    g.playCard(give(g, 0, CardType.BEER, { name: 'Pivo' }));
    const h = g.chron().find(e => e.kind === 'heal');
    assert.ok(h, 'heal v kronice');
    assert.equal(h.target, 0);
    assert.equal(h.hp, '2→3');
});

test('záchrana posledního života Pivem: výstřel je zásah, heal se záchranou', () => {
    const g = mk([{ role: 'Sheriff' }, { role: 'Outlaw', health: 1 }, { role: 'Renegade' }]);
    const beer = give(g, 1, CardType.BEER, { name: 'Pivo' });
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    assert.equal(g.beerLastLifeSave(1, beer), true);
    assert.equal(shots(g)[0].outcome, 'zasah');
    const h = g.chron().find(e => e.kind === 'heal');
    assert.equal(h.card, 'Pivo');
    assert.match(h.note, /posledního/);
});

test('smrt: zabiják a oběť jako sedadla, role odkrytá', () => {
    const g = mk([{ role: 'Sheriff' }, { role: 'Outlaw', health: 1 }, { role: 'Renegade' }]);
    g.playBang(0, 1, give(g, 0, CardType.BANG));
    g.handleResponse(1, null);
    const d = g.chron().find(e => e.kind === 'death');
    assert.equal(d.actor, 0);
    assert.equal(d.target, 1);
    assert.equal(d.role, 'Outlaw');
});
