// Zlatá horečka – hromádky valounů (core/layout.js) a jejich lety mezi společnou zásobou
// a hráči: pravidla je zapíšou do `_zhAnim`, flushNuggetAnim (server/anim.js) je pošle
// těsně před stavem a podrží boty (core/goldRushAnim.js).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { nuggetHeap, NUGGET_ASPECT, myNuggetSlot, nuggetSupplySlot, adSupplySlot,
        LAYOUT_PROFILES } = require('../core/layout.js');
const { NUGGET_ANIM, nuggetsMs } = require('../core/goldRushAnim.js');
const { mkGame } = require('./_helpers');

before(() => { console.log = () => {}; });

const mkGold = () => { const g = mkGame([{}, {}]); g._goldRush = true; return g; };

test('zisk i platba valounů se zapíšou jako lety po jednom valounu', () => {
    const g = mkGold();
    g._gainNugget(1, 3);
    assert.equal(g._payNuggets(1, 2), true);
    assert.deepEqual(g._zhAnim.flights.map(f => f.seat + f.dir), ['1gain', '1gain', '1gain', '1pay', '1pay']);
    g._zhAnim = null;
    assert.equal(g._payNuggets(1, 5), false);
    assert.equal(g._zhAnim, null, 'odmítnutá platba nic neposílá');
    const off = mkGame([{}, {}]);
    off._gainNugget(0, 1);
    assert.ok(!off._zhAnim, 'bez rozšíření nic neletí');
});

test('flushNuggetAnim pošle dávku jednou a podrží boty na dobu letu', () => {
    const emits = [];
    const s0 = { emit(ev, p) { emits.push({ ev, p }); } };
    const io = { sockets: { sockets: new Map([['s0', s0]]) }, to() { return { emit() {} }; } };
    const ctx = { io, broadcastRoomDelayed() {} };
    require('../server/anim.js')(ctx);
    const g = mkGold();
    g._gainNugget(0, 2);
    const room = { id: 'g1', players: [{ socketId: 's0', playerIdx: 0 }], gameState: g };
    const t0 = Date.now();
    ctx.beforeBroadcast(room);
    ctx.beforeBroadcast(room);
    const sent = emits.filter(e => e.p.type === 'nuggets');
    assert.equal(sent.length, 1);
    assert.ok(room._vosBlockUntil >= t0 + nuggetsMs(sent[0].p));
});

test('dávka valounů nezdržuje ani u velkého jmění', () => {
    const ms = n => nuggetsMs({ flights: Array(n).fill({ seat: 0, dir: 'pay' }) });
    assert.equal(ms(0), 0);
    assert.ok(ms(1) < ms(3));
    assert.ok(ms(40) <= NUGGET_ANIM.spreadMaxMs + NUGGET_ANIM.flyMs + NUGGET_ANIM.bufMs);
});

test('hromádka má přesně tolik valounů, kolik jich je, a drží výšku i šířku', () => {
    ['desktop', 'mobile'].forEach(name => {
        const s = myNuggetSlot(LAYOUT_PROFILES[name]);
        for (let n = 0; n <= 40; n++) {
            const heap = nuggetHeap(n, s);
            assert.equal(heap.length, n);
            heap.forEach(p => {
                assert.ok(Math.abs(p.x) + s.size / 2 <= s.gap / 2 + 3, `${name}, ${n}: vyčuhuje na karty`);
                assert.ok(-p.y + s.size * NUGGET_ASPECT / 2 <= s.maxH + 0.01, `${name}, ${n}: moc vysoká`);
            });
            assert.equal(new Set(heap.map(p => p.x + '|' + p.y)).size, n, 'žádné dva na sobě');
        }
    });
});

test('zásoba valounů se vejde mezi balíčky pod žetony nabití', () => {
    ['desktop', 'mobile'].forEach(name => {
        const L = LAYOUT_PROFILES[name];
        const half = 500 * L.scaleDeck / 2, gapX = L.deckOffX - 325 * L.scaleDeck / 2;
        const ad = adSupplySlot(L, true).rect;
        [true, false].forEach(withAd => {
            const s = nuggetSupplySlot(L, withAd), r = s.rect;
            assert.ok(r.x0 >= L.centerX - gapX && r.x1 <= L.centerX + gapX, `${name}: leze na balíčky`);
            nuggetHeap(s.n, s).forEach(p => {
                assert.ok(s.x + p.x - s.size / 2 >= r.x0 && s.x + p.x + s.size / 2 <= r.x1, `${name}: šířka`);
                assert.ok(s.y + p.y - s.size * NUGGET_ASPECT / 2 >= r.y0 - 0.01, `${name}: výška`);
            });
            assert.ok(r.y1 <= L.myBaseY - 500 * L.scaleMe / 2, `${name}: leze na můj stůl`);
            if (withAd) assert.ok(r.y0 >= ad.y1, `${name}: leze na žetony`);
        });
        assert.ok(ad.y0 >= L.pileY - half - 10, `${name}: žetony vyčuhují nad balíčky`);
    });
});
