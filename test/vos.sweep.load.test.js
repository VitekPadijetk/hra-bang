// Zátěž rozšíření Údolí stínů, fáze F9: „balíček samých X" pro každý druh karty. Sady F1–F8
// jsou v test/vos.load.test.js; vlastní soubor, aby běžely souběžně.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { GameState } = require('../logic.js');
const { buildCtx, pumpToWinner, cardData } = require('./_botHarness.js');
const dodgeCityCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.dodge_city.json', 'utf8'));
const highNoonCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.high_noon.json', 'utf8'));
const fistfulCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.fistful.json', 'utf8'));
const wwsCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.divoky_zapad.json', 'utf8'));
const gearCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.zlata_horecka.json', 'utf8'));
const vosCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.udoli_stinu.json', 'utf8'));

before(() => { console.log = () => {}; console.warn = () => {}; });

// Údolí stínů (fáze F9): „balíček samých X" pro KAŽDÝ druh karty rozšíření. Sady F1–F8
// namnožily vždy jen karty své fáze; tahle projede všech 15 druhů po jednom (k plným
// datům rozšíření přidá ~12 kopií jednoho druhu), s normálním výběrem postav – takže se
// potká i s postavami ostatních fází – a v polovině her se všemi rozšířeními. Hlídá
// obecné invarianty, které platí pro všechny mechanismy naráz: žádné okno ani rozdělaná
// akce nezůstane viset mimo svou fázi, vyřazený nezůstane na tahu, žádná karta se
// nezdvojí a Duch nezíská život.
test('Údolí stínů (F9): balíček samých X pro každý druh karty – hra jen botů doběhne 3–8 hráčů', () => {
    const { isInPlay } = require('../core/distance.js');
    const names = [...new Set(vosCardData.map(c => c.name))];
    assert.equal(names.length, 15, 'Údolí stínů má 15 druhů karet');
    const ctx = buildCtx();
    let stalls = 0;
    const origSystem = ctx.glog.system;
    ctx.glog.system = (...a) => { if (String(a[0]).includes('stall')) stalls++; };
    const bad = { dangling: [], deadOnTurn: 0, healed: 0, dup: 0 };
    const seen = {};
    let nid = 79000;
    const dupCheck = (gs) => {
        const ids = new Set();
        const add = (c) => {
            if (!c || c.id == null || c.id === -1) return;
            if (ids.has(c.id)) bad.dup++;
            ids.add(c.id);
        };
        gs.players.forEach(p => { p.hand.forEach(add); p.board.forEach(add); add(p.weapon); });
        gs.deck._drawPile.forEach(add);
        gs.deck._discardPile.forEach(add);
    };
    try {
        names.forEach((name, ni) => {
            const kind = vosCardData.filter(c => c.name === name);
            const copies = Math.ceil(12 / kind.length);
            const rich = [...vosCardData];
            for (let k = 0; k < copies; k++) kind.forEach(c => rich.push({ ...c, id: nid++ }));
            seen[name] = 0;
            for (let n = 3; n <= 8; n++) {
                const all = (n + ni) % 2 === 0;
                const gs = new GameState();
                gs.cardData = cardData;
                gs.dodgeCityCardData = dodgeCityCardData;
                gs.highNoonCardData = highNoonCardData;
                gs.fistfulCardData = fistfulCardData;
                gs.wwsCardData = wwsCardData;
                gs.gearCardData = gearCardData;
                gs.vosCardData = rich;
                const opts = { expansions: { udoli_stinu: true, dodge_city: all, high_noon: all,
                                             fistful: all, divoky_zapad: all, zlata_horecka: all } };
                const tag = `${name} (${n}p${all ? ', vše' : ''})`;
                const room = { id: `vosx${ni}_${n}`, players: [], gameState: gs, maxPlayers: n, options: opts };
                ctx.rooms.set(room.id, room);
                gs._onEvent = (e) => { if (e && e.card === name) seen[name]++; };
                gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
                gs.players.forEach(p => ctx.createBot(room, p.name));
                const guard = pumpToWinner(ctx, room, () => {
                    const ph = gs.phase;
                    const hang = (gs.pendingEvade && ph !== 'EVADE_OFFER' && 'okno úniku') ||
                        (gs.pendingSave && ph !== 'SAVE_OFFER' && 'okno záchrany') ||
                        (gs.pendingSaveReward && ph !== 'SAVE_REWARD' && 'odměna záchrany') ||
                        (gs.pendingLemonade && ph !== 'LEMONADE_OFFER' && 'nabídka Limonádového Jima') ||
                        (gs.pendingVosRound && ph === 'PLAY' && 'kolečko voleb') ||
                        (gs._vosSuspended && ph === 'PLAY' && 'pozastavená akce Henryho');
                    if (hang) bad.dangling.push(`${tag}: ${hang} ve fázi ${ph}`);
                    const cur = gs.players[gs.currentPlayerIndex];
                    if (ph === 'PLAY' && !gs.winner && !isInPlay(cur) && gs._dorothyOwnerIdx == null) bad.deadOnTurn++;
                    if (gs.players.some(p => p._vosWasGhost && p.health > 0)) bad.healed++;
                    dupCheck(gs);
                });
                assert.ok(gs.winner, `${tag} doběhla (guard=${guard}, phase=${gs.phase})`);
                assert.ok(guard < 8000, `${tag} nebyla patologicky dlouhá (guard=${guard})`);
            }
        });
    } finally { ctx.glog.system = origSystem; }
    assert.equal(stalls, 0, 'policy nikdy nepotřebovala nouzovou akci');
    assert.deepEqual(bad.dangling.slice(0, 5), [], 'nic nezůstalo viset mimo svou fázi');
    assert.equal(bad.deadOnTurn, 0, 'vyřazený hráč nikdy nezůstal na tahu ve fázi PLAY');
    assert.equal(bad.healed, 0, 'Duch nikdy nezískal život');
    assert.equal(bad.dup, 0, 'žádná karta se nezdvojila');
    if (process.env.VOS_SWEEP_REPORT) process.stderr.write(JSON.stringify(seen) + '\n');
    for (const name of names) assert.ok(seen[name] > 0, `karta ${name} se ani jednou neozvala`);
});
