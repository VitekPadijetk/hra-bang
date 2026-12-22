// Pokračování po frontě (logic/characters.js, tabulka AFTER_QUEUE): kam se hra vrátí,
// až se dobere fronta odložených akcí. Drží ho jeden slot `_afterQueue`.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mkGame } = require('./_helpers.js');

before(() => { console.log = () => {}; console.error = () => {}; });

// Dřívějších šest příznaků se nesmí nikde vrátit – slot se mění jen přes metody.
const OLD = ['_nextTurnAfterQueue', '_resumeBeginTurnAfterQueue', '_startChecksAfterQueue',
             '_advanceRouletteAfterQueue', '_gagResumeAfterQueue', '_advanceGrinnerAfterQueue'];

function jsFiles(dir) {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...jsFiles(p));
        else if (e.name.endsWith('.js') && p !== __filename) out.push(p);
    }
    return out;
}

test('staré příznaky pokračování se v kódu nevyskytují', () => {
    const root = path.join(__dirname, '..');
    const hits = [];
    for (const f of [path.join(root, 'logic.js'), ...['logic', 'core', 'server', 'view', 'net', 'test'].flatMap(d => jsFiles(path.join(root, d)))]) {
        const src = fs.readFileSync(f, 'utf8');
        for (const n of OLD) if (src.includes(n)) hits.push(`${path.relative(root, f)}: ${n}`);
    }
    assert.deepEqual(hits, []);
});

test('na _afterQueue se zapisuje jen v logic/characters.js (a v konstruktoru)', () => {
    const root = path.join(__dirname, '..');
    const hits = [];
    for (const f of [...['logic', 'core', 'server'].flatMap(d => jsFiles(path.join(root, d)))]) {
        if (f.endsWith(path.join('logic', 'characters.js'))) continue;
        const src = fs.readFileSync(f, 'utf8');
        if (/_afterQueue\s*=[^=]/.test(src)) hits.push(path.relative(root, f));
    }
    assert.deepEqual(hits, []);
});

test('srážka: vyhraje důležitější a zapíše se', () => {
    const g = mkGame([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    g._continueAfterQueue('CHECKS');
    g._continueAfterQueue('CHECKS');           // totéž podruhé není srážka
    assert.equal(g._afterQueueClash, undefined);
    g._continueAfterQueue('NEXT_TURN');        // důležitější přepíše
    assert.equal(g._afterQueue, 'NEXT_TURN');
    g._continueAfterQueue('GAG');              // méně důležité nepřepíše
    assert.equal(g._afterQueue, 'NEXT_TURN');
    assert.equal(g._afterQueueClash, 2);
});

test('zrušení platí jen pro vyjmenované druhy', () => {
    const g = mkGame([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    g._continueAfterQueue('NEXT_TURN');
    g._cancelAfterQueue('BEGIN_TURN', 'CHECKS');
    assert.equal(g._afterQueue, 'NEXT_TURN');
    g._cancelAfterQueue('NEXT_TURN');
    assert.equal(g._afterQueue, null);
    assert.equal(g._afterQueuePending(), false);
});

test('neznámý druh se nenastaví', () => {
    const g = mkGame([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    g._continueAfterQueue('NECO');
    assert.equal(g._afterQueuePending(), false);
});
