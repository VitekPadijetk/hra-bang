// Registr fází (core/phases.js): každá fáze, do které logika hru přepne, má descriptor.
// Bez něj by pendingActor vrátil null – guard by akce propouštěl bez kontroly, bot by
// čekal a hra jen botů by se zasekla. Test to hlídá nad zdrojem, takže na novou fázi
// bez registrace upozorní hned, ne až ji zátěž náhodou trefí.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { registerPhase, phaseDescriptor, registeredPhases, registeredPhaseKinds } = require('../core/phases.js');
require('../core/pending.js');   // v Node registrují i zrcadla rozšíření, která pending.js require-uje

// Fáze, na které se nikdy nečeká, a proto descriptor nemají.
const NOT_WAITING = new Map([
    ['MENU', 'hra ještě neběží (konstruktor GameState)'],
]);

function srcFiles() {
    const root = path.join(__dirname, '..');
    const out = [path.join(root, 'logic.js')];
    for (const dir of ['logic', 'server']) {
        for (const f of fs.readdirSync(path.join(root, dir))) if (f.endsWith('.js')) out.push(path.join(root, dir, f));
    }
    return out;
}

test('každá fáze, kterou logika přiřazuje, je v registru', () => {
    const assigned = new Set();
    for (const f of srcFiles()) {
        const src = fs.readFileSync(f, 'utf8');
        for (const m of src.matchAll(/\.phase\s*=\s*['"]([A-Z_]+)['"]/g)) assigned.add(m[1]);
    }
    assert.ok(assigned.size > 40, `přiřazených fází je rozumný počet (${assigned.size})`);
    const missing = [...assigned].filter(p => !phaseDescriptor(p) && !NOT_WAITING.has(p));
    assert.deepEqual(missing, [], 'fáze bez descriptoru – zaregistruj ji (registerPhase)');
    // A obráceně: výjimka nesmí krýt fázi, která descriptor má.
    for (const p of NOT_WAITING.keys()) assert.equal(phaseDescriptor(p), null, `${p} je v NOT_WAITING i v registru`);
});

test('každý descriptor má actor a štítek', () => {
    for (const name of registeredPhases()) {
        const d = phaseDescriptor(name);
        assert.equal(typeof d.actor, 'function', `${name}: actor`);
        assert.ok(typeof d.text === 'string' && d.text, `${name}: text`);
    }
    assert.ok(registeredPhaseKinds().includes('KEEP_CHOICE'), 'kinds navíc (KEEP_CHOICE) se počítají');
});

// Fáze fronty se po skončení nevracejí samy do sebe (logic/characters.js, interruptedPhase).
// Seznam je vyjmenovaný natvrdo: přidat fázi do fronty je vědomé rozhodnutí, ne vedlejší efekt.
test('fáze fronty (queueOwned) jsou právě tyhle', () => {
    const owned = registeredPhases().filter(p => phaseDescriptor(p).queueOwned).sort();
    assert.deepEqual(owned, ['AD_AL_OFFER', 'AD_PLACE', 'BART_DRAW', 'BOOTS_DRAW', 'EL_GRINGO_STEAL',
                             'GTR_GHOST_GIVE', 'GTR_SHADE', 'LEMONADE_OFFER', 'SHOTGUN_DISCARD', 'SUZY_DRAW', 'UHYB_DRAW', 'YTO_DRAW']);
});

test('stejnou fázi nejde zaregistrovat dvakrát', () => {
    assert.throws(() => registerPhase('PLAY', { actor: () => null, text: 'x' }), /dvakrát/);
});
