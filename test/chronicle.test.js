// Kronika – čistá logika (core/chronicle.js), fáze K1 plánu docs/kronika-plan.md.
const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const {
    CHRONICLE_TYPES, CHRONICLE_CHIPS, CHRONICLE_KINDS,
    toPublicEntry, attachOutcome, filterChronicle, shotMatrix, cardsSeen, formatEntry,
    splitCardName,
} = require('../core/chronicle.js');

// Hráči Anna(0) Bob(1) Cyril(2); pid = sedadlo + 10, ať je vidět, že se nepoužívá sedadlo.
const NAMES = ['Anna', 'Bob', 'Cyril'];
const ctx = {
    pidOf: (seat, name) => {
        if (seat != null) return seat + 10;
        const i = NAMES.indexOf(name);
        return i < 0 ? null : i + 10;
    },
};
const names = { 10: 'Anna', 11: 'Bob', 12: 'Cyril' };
const E = (ev, data) => toPublicEntry(Object.assign({ ev, turn: 3 }, data), ctx);

describe('mapování událostí', () => {
    test('BANG! → výstřel s pid, ne sedadlem ani jménem', () => {
        const e = E('bang', { who: 'Anna', target: 'Bob', card: 'BANG!' });
        assert.strictEqual(e.kind, 'shot');
        assert.strictEqual(e.actor, 10);
        assert.strictEqual(e.target, 11);
        assert.strictEqual(e.card, 'BANG!');
        assert.strictEqual(e.turn, 3);
    });

    test('sedadla wi/ti mají přednost před jménem', () => {
        const e = E('bang', { who: 'Anna', wi: 2, target: 'Bob', ti: 0, card: 'BANG!' });
        assert.strictEqual(e.actor, 12);
        assert.strictEqual(e.target, 10);
    });

    test('Odražená střela → X: čisté jméno karty, zbytek do poznámky', () => {
        const e = E('bang', { who: 'Anna', target: 'Bob', card: 'Odražená střela → Barel' });
        assert.strictEqual(e.card, 'Odražená střela');
        assert.match(e.note, /Barel/);
    });

    test('Kulomet / Duel / Indiáni! jsou výstřel, schopnost je ability', () => {
        assert.strictEqual(E('special', { who: 'Anna', card: 'Kulomet' }).kind, 'shot');
        assert.strictEqual(E('special', { who: 'Anna', card: 'Duel', target: 'Bob' }).kind, 'shot');
        assert.strictEqual(E('special', { who: 'Anna', card: 'Indiáni!' }).kind, 'shot');
        const s = E('special', { who: 'Anna', card: 'Sid Ketchum (záchrana 2 kartami)' });
        assert.strictEqual(s.kind, 'ability');
        assert.strictEqual(s.card, 'Sid Ketchum');
        assert.strictEqual(E('special', { who: 'Anna', card: 'Vězení', target: 'Bob' }).kind, 'play');
    });

    test('nabídka okna úniku se nezapisuje (vypadala by jako útok cíle)', () => {
        assert.strictEqual(E('special', { who: 'Bob', card: 'Duel', msg: 'může efekt ignorovat (Ms. Abigail)' }), null);
        assert.strictEqual(E('special', { who: 'Bob', card: 'BANG!', msg: 'může se vyhnout (Útěk / Mick Defender)' }), null);
    });

    test('damage: actor = útočník, target = zraněný', () => {
        const e = E('damage', { who: 'Bob', hp: '4→3', by: 'Anna' });
        assert.deepStrictEqual([e.kind, e.actor, e.target, e.hp], ['damage', 10, 11, '4→3']);
    });

    test('dynamit je zranění bez útočníka', () => {
        const e = E('dynamite', { who: 'Cyril', hp: 1, hitsLeft: 2 });
        assert.deepStrictEqual([e.kind, e.actor, e.target, e.card], ['damage', null, 12, 'Dynamit']);
    });

    test('sejmutí: česky název a výsledek', () => {
        const e = E('check', { who: 'Bob', kind: 'JAIL', card: '7♥', result: 'srdce → hraje' });
        assert.strictEqual(e.card, 'Vězení');
        assert.match(e.note, /7♥.*srdce/);
    });

    test('nevyřízené a provozní typy → null', () => {
        for (const t of ['gamestart', 'system', 'error', 'win', 'lifelost', 'ad_loads', 'snapshot'])
            assert.strictEqual(E(t, { who: 'Anna' }), null, t);
        assert.strictEqual(E('neznamy_typ', { who: 'Anna' }), null);
    });
});

describe('redakce', () => {
    const SECRET = 'TajnáKarta';
    const leaks = (e) => e != null && JSON.stringify(e).includes(SECRET);

    test('tah nenese roli', () => {
        const e = E('turn', { who: 'Anna', role: 'Renegade', hp: 4, max: 4, hand: 5 });
        assert.strictEqual(e.kind, 'turn');
        assert.ok(!JSON.stringify(e).includes('Renegade'));
    });

    test('role jen u smrti', () => {
        const e = E('death', { who: 'Bob', role: 'Outlaw', killer: 'Anna', reward: '3 karty' });
        assert.strictEqual(e.role, 'Outlaw');
        assert.strictEqual(e.actor, 10);
        assert.strictEqual(e.target, 11);
        for (const [ev, d] of [['bang', { who: 'Anna', target: 'Bob', role: 'Sheriff' }],
                               ['special', { who: 'Anna', card: 'Duel', role: 'Sheriff' }],
                               ['event', { card: 'Doktor', role: 'Sheriff' }]]) {
            assert.ok(!JSON.stringify(E(ev, d)).includes('Sheriff'), ev);
        }
    });

    test('líznutí z balíčku: jen počet', () => {
        for (const source of ['deck', 'deck (Claus)', 'Kit Carlson', 'deck (Black Jack)', 'Peyote']) {
            const e = E('draw', { who: 'Anna', source, cards: [SECRET, SECRET] });
            assert.ok(!leaks(e), source);
            assert.strictEqual(e.kind, 'draw');
        }
        assert.strictEqual(E('draw', { who: 'Anna', source: 'deck', cards: [SECRET, 'X'] }).n, 2);
    });

    test('krádež z ruky (Jesse Jones, Panika z ruky) bez jména karty', () => {
        const jj = E('draw', { who: 'Anna', source: 'opponent_hand', cards: [SECRET] });
        assert.strictEqual(jj.kind, 'steal');
        assert.ok(!leaks(jj));
        const pan = E('special', { who: 'Anna', card: 'krade kartu', target: 'Bob', area: 'hand', taken: SECRET });
        assert.strictEqual(pan.kind, 'steal');
        assert.strictEqual(pan.card, 'Panika!');
        assert.ok(!leaks(pan));
    });

    test('krádež ze stolu i se jménem karty', () => {
        const e = E('special', { who: 'Anna', card: 'zahazuje kartu', target: 'Bob', area: 'board', taken: 'Mustang' });
        assert.strictEqual(e.card, 'Cat Balou');
        assert.strictEqual(e.taken, 'Mustang');
        const pat = E('draw', { who: 'Anna', source: 'board', cards: ['Barel'] });
        assert.strictEqual(pat.taken, 'Barel');
    });

    test('schopnost bere z cizí ruky (Flint, Youl Grinner) → jméno se zahodí', () => {
        for (const card of ['Flint Westwood', 'Youl Grinner'])
            assert.ok(!leaks(E('special', { who: 'Anna', card, target: 'Bob', taken: SECRET })), card);
    });

    test('veřejný odhoz se jménem zůstane', () => {
        const e = E('special', { who: 'Anna', card: 'Bass Greeves', taken: 'Vedle!', msg: 'odhazuje' });
        assert.strictEqual(e.taken, 'Vedle!');
    });

    test('líznutí z odhozu je veřejné', () => {
        const e = E('draw', { who: 'Anna', source: 'discard', cards: ['Pivo'] });
        assert.strictEqual(e.taken, 'Pivo');
    });
});

describe('výsledek výstřelu', () => {
    test('Vedle! se stejným shotId doplní outcome', () => {
        const list = [E('bang', { who: 'Anna', target: 'Bob', card: 'BANG!', shotId: 1 })];
        const d = E('respond', { who: 'Bob', target: 'Anna', card: 'Vedle!', shotId: 1 });
        assert.strictEqual(d.kind, 'defend');
        const patched = attachOutcome(list, d);
        assert.strictEqual(patched, list[0]);
        assert.strictEqual(list[0].outcome, 'vedle');
    });

    test('zásah přebije obranu a nese životy', () => {
        const list = [E('bang', { who: 'Anna', target: 'Bob', card: 'BANG!', shotId: 7 })];
        attachOutcome(list, E('damage', { who: 'Bob', by: 'Anna', hp: '3→2', shotId: 7 }));
        assert.strictEqual(list[0].outcome, 'zasah');
        assert.strictEqual(list[0].hp, '3→2');
        assert.strictEqual(attachOutcome(list, E('respond', { who: 'Bob', card: 'Barel', shotId: 7 })), null);
        assert.strictEqual(list[0].outcome, 'zasah');
    });

    test('bez shotId / cizí shotId se nic nemění', () => {
        const list = [E('bang', { who: 'Anna', target: 'Bob', card: 'BANG!', shotId: 1 })];
        assert.strictEqual(attachOutcome(list, E('damage', { who: 'Bob', hp: '3→2' })), null);
        assert.strictEqual(attachOutcome(list, E('damage', { who: 'Bob', hp: '3→2', shotId: 2 })), null);
        assert.strictEqual(list[0].outcome, undefined);
    });
});

describe('filtry a matice', () => {
    const list = [
        E('turn', { who: 'Anna' }),
        Object.assign(E('bang', { who: 'Anna', target: 'Bob', card: 'BANG!' }), { outcome: 'zasah' }),
        Object.assign(E('bang', { who: 'Anna', target: 'Cyril', card: 'BANG!' }), { outcome: 'vedle' }),
        E('special', { who: 'Anna', card: 'Duel', target: 'Bob' }),
        E('play', { who: 'Anna', card: 'Hostinec' }),
        E('turn', { who: 'Bob' }),
        Object.assign(E('bang', { who: 'Bob', target: 'Anna', card: 'BANG!' }), { outcome: 'zasah' }),
        E('damage', { who: 'Anna', by: 'Bob', hp: '4→3' }),
    ];

    test('kdo střílel na Boba', () => {
        const r = filterChronicle(list, { target: 11, kinds: ['shot'] });
        assert.deepStrictEqual(r.map(e => e.card), ['BANG!', 'Duel']);
        assert.ok(r.every(e => e.actor === 10));
    });

    test('na koho střílela Anna', () => {
        const r = filterChronicle(list, { actor: 10, kinds: ['shot'] });
        assert.deepStrictEqual(r.map(e => e.target), [11, 12, 11]);
    });

    test('konkrétní karta', () => {
        assert.strictEqual(filterChronicle(list, { card: 'Hostinec' }).length, 1);
    });

    test('involves = actor nebo target', () => {
        const r = filterChronicle(list, { involves: 12 });
        assert.strictEqual(r.length, 1);
    });

    test('oddělovače tahů jen bez filtru hráče; druhy je nezužují', () => {
        assert.strictEqual(filterChronicle(list, { kinds: ['damage'] }).filter(e => e.kind === 'turn').length, 2);
        assert.strictEqual(filterChronicle(list, { actor: 10 }).filter(e => e.kind === 'turn').length, 0);
        assert.strictEqual(filterChronicle(list, {}).length, list.length);
    });

    test('matice kdo → koho', () => {
        const m = shotMatrix(list);
        assert.deepStrictEqual(m[10][11], { shots: 2, hits: 1 });
        assert.deepStrictEqual(m[10][12], { shots: 1, hits: 0 });
        assert.deepStrictEqual(m[11][10], { shots: 1, hits: 1 });
        assert.strictEqual(m[12], undefined);
    });

    test('cardsSeen: seřazené, bez duplicit', () => {
        assert.deepStrictEqual(cardsSeen(list), ['BANG!', 'Duel', 'Hostinec']);
    });

    test('čipy pokrývají všechny druhy kromě oddělovače právě jednou', () => {
        const all = CHRONICLE_CHIPS.flatMap(c => c.kinds).sort();
        assert.deepStrictEqual(all, CHRONICLE_KINDS.filter(k => k !== 'turn').sort());
    });
});

describe('formatEntry', () => {
    test('výstřel s výsledkem', () => {
        const e = Object.assign(E('bang', { who: 'Anna', target: 'Bob', card: 'BANG!' }), { outcome: 'zasah', hp: '4→3' });
        const f = formatEntry(e, names);
        assert.strictEqual(f.text, 'Anna → Bob · BANG!');
        assert.strictEqual(f.outcomeText, '💥 zásah 4→3');
        assert.strictEqual(f.tone, 'bad');
        assert.strictEqual(formatEntry(Object.assign({}, e, { outcome: 'vedle' }), names).tone, 'good');
    });

    test('smrt s českou rolí, líznutí se skloňováním', () => {
        assert.match(formatEntry(E('death', { who: 'Cyril', role: 'Renegade', killer: 'Anna' }), names).text,
                     /^Cyril vyřazen \(Odpadlík\) – Anna/);
        assert.match(formatEntry(E('draw', { who: 'Bob', source: 'deck', cards: ['a', 'b'] }), names).text,
                     /Bob si lízl 2 karty/);
        assert.match(formatEntry(E('draw', { who: 'Bob', source: 'deck', cards: ['a'] }), names).text,
                     /1 kartu/);
    });

    test('neznámý pid se neztratí', () => {
        assert.match(formatEntry({ kind: 'play', actor: 99, card: 'Pivo' }, names).text, /#99/);
    });
});

test('splitCardName', () => {
    assert.deepStrictEqual(splitCardName('Uncle Will – hokynářství'), { card: 'Uncle Will', rest: 'hokynářství' });
    assert.deepStrictEqual(splitCardName('Indiáni!'), { card: 'Indiáni!', rest: null });
    assert.deepStrictEqual(splitCardName('Lady Růže z Texasu'), { card: 'Lady Růže z Texasu', rest: null });
});

// Strukturální pojistka (plán 2.5): každý typ, který pravidla posílají přes logEvent
// (nebo Deck._log), musí mít v CHRONICLE_TYPES rozhodnutí – mapování, nebo null.
test('každý typ logEvent je v CHRONICLE_TYPES', () => {
    const root = path.join(__dirname, '..');
    const files = ['logic.js', ...fs.readdirSync(path.join(root, 'logic')).map(f => 'logic/' + f),
                   ...fs.readdirSync(path.join(root, 'server')).map(f => 'server/' + f)]
        .filter(f => f.endsWith('.js'));
    const types = new Set();
    for (const f of files) {
        const src = fs.readFileSync(path.join(root, f), 'utf8');
        for (const m of src.matchAll(/(?:logEvent|_log)\(\s*['"]([a-zA-Z_]+)['"]/g)) types.add(m[1]);
    }
    assert.ok(types.size > 10, 'sken nenašel volání logEvent');
    const missing = [...types].filter(t => !Object.prototype.hasOwnProperty.call(CHRONICLE_TYPES, t));
    assert.deepStrictEqual(missing, [], 'chybí rozhodnutí v CHRONICLE_TYPES: ' + missing.join(', '));
});
