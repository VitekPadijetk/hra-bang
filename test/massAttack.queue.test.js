// Hromadný útok (Kulomet, Indiáni, Houfnice, Šíp) a fronta odložených akcí: poslední cíl
// útok ukončí a frontu pustí SÁM `_advanceMassAttack`. Volající ji nesmí pustit podruhé –
// druhé spuštění přepsalo fázi, kterou to první založilo, a hráč o schopnost přišel
// (Limonádový Jim o nabídku, když si po záchraně Pivem líznul Bart Cassidy).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { mkGame, give, CardType } = require('./_helpers.js');

before(() => { console.log = () => {}; });

const JIM = 'Limonádový Jim', BART = 'Bart Cassidy';

function attack(type, specs) {
    const g = mkGame(specs);
    g.options = { expansions: { udoli_stinu: true } };
    g.turnId = 1;
    for (let i = 0; i < 12; i++) give(g, 0, CardType.BANG);
    g.deck.cards = g.players[0].hand.splice(0, 12);
    const jim = specs.findIndex(s => s.character === JIM);
    give(g, jim, CardType.JAIL);
    g.playCard(give(g, 0, type));
    return g;
}

for (const type of [CardType.INDIANS, CardType.GATLING]) {
    test(`${type}: poslední cíl se zachrání Pivem → Jim dostane nabídku a Bart si pak lízne`, () => {
        const g = attack(type, [{ role: 'Sheriff' }, { character: JIM, health: 3 }, { character: BART, health: 1 }]);
        assert.equal(g.pendingResponse.targetIdx, 1);
        g.handleResponse(1, null);                       // Jim zásah bere
        assert.equal(g.players[1].health, 2);
        assert.equal(g.pendingResponse.targetIdx, 2);
        assert.equal(g.beerLastLifeSave(2, give(g, 2, CardType.BEER)), true);

        assert.equal(g.phase, 'LEMONADE_OFFER', 'nabídku nesmí nic přepsat');
        assert.equal(g.pendingLemonade.playerIdx, 1);
        assert.ok(!g.pendingBartDraw, 'Bart čeká, až Jim rozhodne');

        assert.ok(g.lemonadeChoice(1, g.players[1].hand[0].id));
        assert.equal(g.players[1].health, 3);
        assert.equal(g.phase, 'BART_DRAW');
        g.bartCassidyDraw(2);
        assert.equal(g.players[2].hand.length, 1);
        assert.equal(g.phase, 'PLAY');
        assert.equal(g.pendingLemonade, null);
        assert.equal(g.specialActionQueue.length, 0);
    });
}

test('Indiáni: záchrana uprostřed útoku – fronta doběhne a odpovídá další cíl', () => {
    const g = attack(CardType.INDIANS,
        [{ role: 'Sheriff' }, { character: BART, health: 1 }, { character: JIM, health: 3 }]);
    assert.equal(g.beerLastLifeSave(1, give(g, 1, CardType.BEER)), true);
    assert.equal(g.phase, 'LEMONADE_OFFER');
    g.lemonadeChoice(2, null);
    assert.equal(g.phase, 'BART_DRAW');
    g.bartCassidyDraw(1);
    assert.equal(g.phase, 'RESPOND');
    assert.equal(g.pendingResponse.targetIdx, 2);
});

test('strukturálně: po _advanceMassAttack se fronta nepouští bezpodmínečně', () => {
    const dir = path.join(__dirname, '..', 'logic');
    let calls = 0;
    for (const f of fs.readdirSync(dir)) {
        const src = fs.readFileSync(path.join(dir, f), 'utf8');
        calls += (src.match(/this\._advanceMassAttack\(/g) || []).length;
        assert.doesNotMatch(src, /^\s*this\._(advanceMassAttack|adArrowNext)\([^\n]*\);\s*\n\s*this\._processSpecialQueue\(\)/m,
            `logic/${f}: frontu smí pustit jen \`if (this._advanceMassAttack(…))\``);
    }
    assert.ok(calls >= 8, 'test opravdu něco prohledal');
});
