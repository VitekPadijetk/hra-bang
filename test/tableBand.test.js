// Režim „celý stůl" (Velká vlaková loupež, plán §2.13 A): vlak leží celými kartami
// uprostřed stolu. Horní skupina soupeřů se posune o `D` nahoru (positions.js
// getOpponentAnchors, L.tableShift) a jeviště o `D` naroste (computeStage extraTop).
// Hlídá se, že pás po posunu nic nepřekrývá a že se všechno vejde na jeviště – pro 3–8
// hráčů a tři tvary displeje (16:9, širší, vyšší).
const { test, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const {
    getBoardCardPos, getHandSlotPos, getSeatPortraitPos, getOpponentAnchors,
} = require('../positions.js');
const {
    computeStage, resolveLayout, LAYOUT_PROFILES, oppScale, eventPileSlots, gearSlot, adSupplySlot,
    tableBand, pickTableMode, tableBandSupported, withTableBand, stageCX, stageCY,
} = require('../core/layout.js');

before(() => { console.log = () => {}; global.state = null; global.myIndex = null; });
afterEach(() => { global.state = null; global.myIndex = null; delete global.App; });

const DSK = LAYOUT_PROFILES.desktop;
const overlaps = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const box = (x, y, w, h) => ({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 });
function cardRect(pos, side, scale) {
    const w = 325 * scale, h = 500 * scale;
    const rot = side === 'left' || side === 'right';
    return box(pos.x, pos.y, rot ? h : w, rot ? w : h);
}
function portraitRect(pos) {
    const rot = Math.abs(pos.angle) === 90;
    const w = 325 * pos.scale, h = 500 * pos.scale;
    return box(pos.x, pos.y, rot ? h : w, rot ? w : h);
}
// Soupeři s plným stolem a rukou + můj stůl a ruka (jako test/positions.test.js).
function tableRects(L, total) {
    const players = Array.from({ length: total }, () => ({
        health: 4, maxHealth: 4, weapon: { id: 1 },
        hand: Array.from({ length: 7 }, (_, i) => ({ id: 100 + i })),
        board: Array.from({ length: 5 }, (_, i) => ({ id: 2 + i })),
    }));
    global.state = { players }; global.myIndex = 0;
    const anchors = getOpponentAnchors(total);
    const sc = oppScale(L, total - 1);
    const out = [];
    for (let opp = 1; opp < total; opp++) {
        const side = anchors[opp - 1].side;
        for (let b = 0; b < 6; b++) out.push([`soupeř ${opp} stůl ${b}`, cardRect(getBoardCardPos(opp, b), side, sc)]);
        for (let h = 0; h < 7; h++) out.push([`soupeř ${opp} ruka ${h}`, cardRect(getHandSlotPos(opp, h, 7), side, sc)]);
        out.push([`soupeř ${opp} portrét`, portraitRect(getSeatPortraitPos(players[opp], opp, 0))]);
    }
    for (let b = 0; b < 6; b++) out.push([`můj stůl ${b}`, cardRect(getBoardCardPos(0, b), 'bottom', L.scaleMe)]);
    for (let h = 0; h < 7; h++) {
        const p = getHandSlotPos(0, h, 7);
        out.push([`moje ruka ${h}`, cardRect({ x: p.x, y: p.y - 20 }, 'bottom', L.scaleHand)]);
    }
    return out;
}
function slotRect(L, s) {
    const w = 325 * L.scaleDeck, h = 500 * L.scaleDeck, stack = 14 * 0.125;
    return { x0: Math.min(s.deckX, s.activeX) - w / 2, x1: Math.max(s.deckX, s.activeX) + w / 2,
             y0: s.y - h / 2 - stack, y1: s.y + h / 2 };
}
function pilesRect(L) {
    const w = 325 * L.scaleDeck, h = 500 * L.scaleDeck, stack = 199 * 0.125;   // balíček se všemi rozšířeními
    return { x0: L.centerX - L.deckOffX - w / 2, x1: L.centerX + L.deckOffX + w / 2,
             y0: L.pileY - h / 2 - stack, y1: L.pileY + h / 2 };
}
function gearRect(L) {
    const s = gearSlot(L), w = 325 * L.scaleDeck, h = 500 * L.scaleDeck, stack = (24 - 1) * 0.25 / 2;
    return { x0: s.x - w / 2, x1: s.x + w / 2, y0: s.y - h / 2 - stack, y1: s.y + h / 2 + stack };
}
// Karty pásu: balíček vagonů, řada stanic, řada vlaku (vč. konečné).
function bandRects(B) {
    const out = [['balíček vagonů', box(B.deckX, B.deckY, B.cardW, B.cardH)],
                 ['balíček stanic', box(B.stX, B.stY, B.cardW, B.cardH)]];
    for (let c = 0; c < B.cols; c++) {
        out.push([`stanice ${c}`, box(B.col(c), B.stY, B.cardW, B.cardH)]);
        out.push([`vlak ${c}`, box(B.col(c), B.trY, B.cardW, B.cardH)]);
    }
    return out;
}
// Postaví jeviště a rozložení tak, jak to dělá applyStage (game.js).
function withBand(vw, vh, total, fn, P = DSK) {
    const B0 = tableBand(P, total, total, null);
    const stage = computeStage(vw, vh, B0.D);
    const L = withTableBand(resolveLayout(P, stage), total, total, stage);
    assert.equal(L.gtrBand.D, B0.D, 'D nezávisí na jevišti');
    global.App = { stage, layout: L };
    try { fn(stage, L, L.gtrBand); } finally { delete global.App; }
}
const SHAPES = [['16:9', 1920, 1080], ['širší', 1600, 800], ['vyšší', 1200, 900]];

test('celý stůl: bez pásu je jeviště beze změny (extraTop 0)', () => {
    [[1920, 1080], [1600, 800], [1200, 900], [844, 390]].forEach(([w, h]) => {
        const a = computeStage(w, h), b = computeStage(w, h, 0);
        assert.deepEqual({ ...a, extraTop: 0 }, b);
        assert.equal(a.top, a.dy ? -a.dy : 0);
    });
});

test('celý stůl: jeviště naroste nahoru o D a návrhová plocha je celá vidět', () => {
    SHAPES.forEach(([name, vw, vh]) => {
        const st = computeStage(vw, vh, 200);
        assert.ok(st.top <= -200, `${name}: horní okraj nad −D`);
        assert.ok(st.bottom >= 1080, `${name}: spodek zůstal vidět`);
        assert.ok(st.left <= 0 && st.right >= 1920, `${name}: šířka zůstala vidět`);
        assert.equal(-st.top, st.dy, `${name}: posun kamery = horní okraj`);
        assert.ok(Math.abs(st.w / st.h - vw / vh) < 0.01, `${name}: poměr stran sedí`);
    });
    // 16:10 má volné místo už dnes – pás ho spotřebuje jako první.
    const tall = computeStage(1920, 1200, 100);
    assert.equal(tall.h, 1200);
});

test('celý stůl: výchozí režim je na PC celý stůl, na mobilu kompaktní', () => {
    assert.equal(pickTableMode(null, DSK), 'full');
    assert.equal(pickTableMode(null, LAYOUT_PROFILES.mobile), 'compact');
    assert.equal(pickTableMode('compact', DSK), 'compact');
    assert.equal(pickTableMode('full', LAYOUT_PROFILES.mobile), 'full');
    // Na mobilu jde celý stůl zapnout ručně (R23) – posune se celá kompaktní řada.
    assert.equal(tableBandSupported(LAYOUT_PROFILES.mobile), true);
    assert.ok(tableBand(LAYOUT_PROFILES.mobile, 6, 6, null), 'na mobilu pás je');
    assert.equal(tableBand(DSK, 6, 0, null), null, 'bez stanic pás není');
});

function checkBandClear(P, shapes) {
    shapes.forEach(([name, vw, vh]) => {
        for (let total = 3; total <= 8; total++) withBand(vw, vh, total, (st, L, B) => {
            const tag = `${name}, ${total} hráčů`;
            const band = bandRects(B);
            const table = tableRects(L, total);
            band.forEach(([what, r]) => {
                assert.ok(r.x0 >= st.left && r.x1 <= st.right && r.y0 >= st.top && r.y1 <= st.bottom,
                    `${tag}: ${what} mimo jeviště`);
                table.forEach(([w2, q]) => assert.ok(!overlaps(r, q), `${tag}: ${what} leží přes ${w2}`));
                assert.ok(!overlaps(r, pilesRect(L)), `${tag}: ${what} leze na balíčky`);
                assert.ok(!overlaps(r, gearRect(L)), `${tag}: ${what} leze na balíček vybavení`);
                assert.ok(!overlaps(r, adSupplySlot(L).rect), `${tag}: ${what} leze na zásobu žetonů`);
                for (let mask = 0; mask < 8; mask++) {
                    const slots = eventPileSlots(L, !!(mask & 1), !!(mask & 2), !!(mask & 4));
                    ['hn', 'ff', 'wws'].filter(k => slots[k]).forEach(k => {
                        assert.ok(!overlaps(r, slotRect(L, slots[k])), `${tag}: ${what} × události ${k} (${mask})`);
                    });
                }
            });
            // Posunutí soupeři se vejdou na jeviště. Vějíř rubů horního soupeře vyčuhuje
            // přes horní okraj i bez pásu (na 16:9 o ~65 px, záměr – je to jen hřbet ruky),
            // takže se hlídá, že nevyčuhuje VÍC než dnes.
            table.forEach(([what, q]) => {
                assert.ok(q.y0 >= st.top - 70, `${tag}: ${what} vyčuhuje nad jeviště`);
            });
            // Řada vlaku překrývá spodek stanic, ne jejich horní polovinu (cenu).
            assert.ok(B.trY - B.cardH / 2 > B.stY, `${tag}: vagon zakrývá cenu stanice`);
            assert.ok(B.endX + B.colW <= st.right, `${tag}: konečná mimo jeviště`);
            global.state = null; global.myIndex = null;
        }, P);
    });
}
test('celý stůl: pás minul soupeře, moje karty, balíčky, události, obchod i žetony (3–8 hráčů)', () => {
    checkBandClear(DSK, SHAPES);
});

test('celý stůl: balíčky událostí vedle sebe se nepřekrývají s balíčky ani soupeři', () => {
    SHAPES.forEach(([name, vw, vh]) => {
        for (let total = 3; total <= 8; total++) withBand(vw, vh, total, (st, L) => {
            const table = tableRects(L, total);
            for (let mask = 0; mask < 8; mask++) {
                const slots = eventPileSlots(L, !!(mask & 1), !!(mask & 2), !!(mask & 4));
                const rs = ['hn', 'ff', 'wws'].filter(k => slots[k]).map(k => [k, slotRect(L, slots[k])]);
                rs.forEach(([k, r]) => {
                    table.forEach(([w2, q]) => assert.ok(!overlaps(r, q), `${name}, ${total}: události ${k} (${mask}) × ${w2}`));
                    rs.forEach(([k2, r2]) => { if (k2 !== k) assert.ok(!overlaps(r, r2), `${name}: ${k} × ${k2}`); });
                });
            }
            global.state = null; global.myIndex = null;
        });
    });
});

test('celý stůl: oddálení scény zůstává rozumné (16:9 nejvýš o 20 %)', () => {
    for (let total = 3; total <= 8; total++) {
        const B = tableBand(DSK, total, total, null);
        const k = 1080 / (1080 + B.D);
        assert.ok(k >= 0.8, `${total} hráčů: scéna se oddálí na ${k.toFixed(2)}`);
        assert.ok(B.scale >= 0.25, `${total} hráčů: karty v pásu jsou moc malé (${B.scale})`);
    }
    const st = computeStage(1920, 1080, 200);
    global.App = { stage: st };
    assert.equal(stageCX(), (st.left + st.right) / 2);
    assert.equal(stageCY(), (st.top + st.bottom) / 2);
});

// ── Mobil (kompaktní řada soupeřů, plán §2.13 A „Mobil") ─────────────────────
const MOB = LAYOUT_PROFILES.mobile;
const MOB_SHAPES = [['telefon', 844, 390], ['16:9', 1920, 1080], ['4:3', 1024, 768]];

test('celý stůl na mobilu: pás minul kompaktní řadu, moje karty, balíčky, události, obchod i žetony', () => {
    checkBandClear(MOB, MOB_SHAPES);
});

// Na širokém telefonu jeviště s pásem i zešíří (drží poměr stran), takže sloupce řady
// smí karty jen ZVĚTŠIT – výšku řady hlídá výškové měřítko, které se nemění.
test('celý stůl na mobilu: kompaktní řada se posune nahoru a nezmenší se', () => {
    const { compactMetrics } = require('../core/layout.js');
    MOB_SHAPES.forEach(([name, vw, vh]) => {
        for (let total = 3; total <= 8; total++) {
            const st0 = computeStage(vw, vh);
            const m0 = compactMetrics(total - 1, resolveLayout(MOB, st0), st0);
            withBand(vw, vh, total, (st, L, B) => {
                const m = compactMetrics(total - 1, L, st);
                // Na 4:3 smí ubrat nejvýš 2 % (rezerva nad plným balíčkem, GTR_BAND.pileStack).
                assert.ok(m.scale >= m0.scale * 0.98, `${name}, ${total}: řada se zmenšila (${m0.scale} → ${m.scale})`);
                assert.equal(m.top, st.top + MOB.oppTop, `${name}: řada začíná u horního okraje`);
                assert.ok(B.rect.y0 >= m.top, `${name}: pás nad řadou`);
                assert.equal(L.eventStack, MOB.eventStack, 'mobil si nechává své balíčky událostí');
                assert.equal(L.ffPileX, MOB.ffPileX);
            }, MOB);
        }
    });
});

test('celý stůl na mobilu: oddálení na ~0,81 a karty pásu v plné velikosti 0,3', () => {
    for (let total = 3; total <= 8; total++) {
        const B = tableBand(MOB, total, total, null);
        assert.ok(1080 / (1080 + B.D) >= 0.8, `${total}: scéna se oddálí víc než na 0,8`);
        assert.equal(B.scale, 0.3);
        assert.equal(B.rect.x0, 24, 'přes celou šířku i při 4 hráčích');
    }
});

// ── Obchod Zlaté horečky v pásu (rub + 3 nabídky, sám nebo vedle vlaku) ─────────
function shopRects(B) {
    const S = B.shop;
    return [['rub vybavení', box(S.deck.x, S.deck.y, S.cardW, S.cardH)],
            ...S.row.map((p, i) => [`nabídka ${i}`, box(p.x, p.y, S.cardW, S.cardH)])];
}
[['PC', DSK, SHAPES], ['mobil', MOB, MOB_SHAPES]].forEach(([prof, P, shapes]) => {
    test(`celý stůl (${prof}): obchod nic nepřekrývá, sám ani vedle vlaku (3–8 hráčů)`, () => {
        shapes.forEach(([name, vw, vh]) => {
            for (let total = 3; total <= 8; total++) [0, total].forEach(n => {
                const tag = `${name}, ${total} hráčů, ${n} stanic`;
                const B0 = tableBand(P, total, n, null, true);
                const st = computeStage(vw, vh, B0.D);
                const L = withTableBand(resolveLayout(P, st), total, n, st, true);
                global.App = { stage: st, layout: L };
                const B = n ? L.gtrBand : { shop: L.shopBand };
                assert.equal(!!L.gtrBand, n > 0, 'gtrBand jen s vlakem');
                assert.equal(L.tableShift, B0.D);
                assert.ok(1080 / (1080 + B0.D) >= 0.8, `${tag}: moc velké oddálení`);
                assert.ok(L.shopBand.scale >= 0.25, `${tag}: karty jsou moc malé (${L.shopBand.scale})`);
                const g = gearSlot(L);
                assert.deepEqual([g.x, g.y, g.scale], [L.shopBand.deck.x, L.shopBand.deck.y, L.shopBand.scale]);
                const shop = shopRects(B), table = tableRects(L, total);
                const others = [...table, ['balíčky', pilesRect(L)], ['žetony', adSupplySlot(L).rect], ...(n ? bandRects(B) : [])];
                for (let mask = 1; mask < 8; mask++) {
                    const slots = eventPileSlots(L, !!(mask & 1), !!(mask & 2), !!(mask & 4));
                    ['hn', 'ff', 'wws'].filter(k => slots[k]).forEach(k => others.push([`události ${k} (${mask})`, slotRect(L, slots[k])]));
                }
                shop.forEach(([what, r], i) => {
                    assert.ok(r.x0 >= st.left && r.x1 <= st.right && r.y0 >= st.top, `${tag}: ${what} mimo jeviště`);
                    others.forEach(([w2, q]) => assert.ok(!overlaps(r, q), `${tag}: ${what} × ${w2}`));
                    shop.forEach(([w2, q], j) => { if (i !== j) assert.ok(!overlaps(r, q), `${tag}: ${what} × ${w2}`); });
                });
                // Vlak vedle obchodu pořád mine soupeře i balíčky.
                if (n) bandRects(B).forEach(([what, r]) => others.slice(0, table.length + 1)
                    .forEach(([w2, q]) => assert.ok(!overlaps(r, q), `${tag}: ${what} × ${w2}`)));
                global.state = null; global.myIndex = null; delete global.App;
            });
        });
    });
});

test('celý stůl: bez vlaku i obchodu pás není a obchod nemění pás samotného vlaku', () => {
    assert.equal(tableBand(DSK, 5, 0, null, false), null);
    assert.equal(withTableBand(DSK, 5, 0, null, false), DSK);
    assert.equal(tableBand(DSK, 5, 5, null).shop, null);
});
