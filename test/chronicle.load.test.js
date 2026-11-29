// Kronika – fáze K2: zátěž botů. V každé hře jen botů (3–8 hráčů, se vším i bez) musí
// mít KAŽDÝ výstřel v kronice výsledek (vedle / barel / zásah / únik…). Výstřel bez
// výsledku znamená cestu v pravidlech, která obranu nebo konec výstřelu nehlásí.
// Plán docs/kronika-plan.md §3.3. Ve vlastním souboru, ať běží souběžně s ostatní zátěží.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { GameState } = require('../logic.js');
const { buildCtx, pumpToWinner, cardData } = require('./_botHarness.js');
const { toPublicEntry, appendEntry, CHRONICLE_TYPES } = require('../core/chronicle.js');

const rd = (f) => JSON.parse(fs.readFileSync(__dirname + '/../' + f, 'utf8'));
const DATA = {
    dodgeCityCardData: rd('cards.dodge_city.json'),
    highNoonCardData: rd('cards.high_noon.json'),
    fistfulCardData: rd('cards.fistful.json'),
    wwsCardData: rd('cards.divoky_zapad.json'),
    gearCardData: rd('cards.zlata_horecka.json'),
    vosCardData: rd('cards.udoli_stinu.json'),
    adCardData: rd('cards.ozbrojeni.json'),
};
const ALL = { dodge_city: true, high_noon: true, fistful: true, divoky_zapad: true,
              zlata_horecka: true, udoli_stinu: true, ozbrojeni: true };

before(() => { console.log = () => {}; console.warn = () => {}; });

function playGame(ctx, n, exps, id) {
    const gs = new GameState();
    gs.cardData = cardData;
    Object.assign(gs, DATA);
    const opts = { expansions: exps };
    const room = { id, players: [], gameState: gs, maxPlayers: n, options: opts };
    ctx.rooms.set(room.id, room);
    const events = [];
    gs._onEvent = (e) => events.push(e);
    gs.setupGame(n, Array.from({ length: n }, (_, i) => 'B' + i), opts);
    gs.players.forEach(p => ctx.createBot(room, p.name));
    pumpToWinner(ctx, room);
    return { gs, events };
}

// Kronika z událostí (pid = sedadlo – v téhle zátěži Lady Růže nevadí, jde o výsledek).
function build(events) {
    const list = [];
    const shotEv = new Map();
    for (const e of events) {
        if (!Object.prototype.hasOwnProperty.call(CHRONICLE_TYPES, e.ev)) continue;
        const en = toPublicEntry(e, { pidOf: (seat) => seat });
        if (!en) continue;
        if (en.kind === 'shot') shotEv.set(en.shotId, e);
        appendEntry(list, en);
    }
    return { list, shotEv };
}

test('zátěž botů: každý výstřel v kronice má výsledek', () => {
    const ctx = buildCtx();
    const COMBOS = [];
    const REP = Number(process.env.CHRON_REP || 1);
    for (let r = 0; r < REP; r++)
        for (let n = 3; n <= 8; n++) COMBOS.push({ n, exps: {} }, { n, exps: ALL });
    COMBOS.push({ n: 5, exps: { udoli_stinu: true } }, { n: 6, exps: { ozbrojeni: true } },
                { n: 4, exps: { fistful: true, high_noon: true } }, { n: 7, exps: { dodge_city: true } });
    const missing = [];
    let total = 0, games = 0;
    COMBOS.forEach(({ n, exps }, ci) => {
        const { gs, events } = playGame(ctx, n, exps, `chr${ci}`);
        games++;
        const { list, shotEv } = build(events);
        for (const s of list) {
            if (s.kind !== 'shot') continue;
            total++;
            if (s.outcome) continue;
            // Hra skončila uprostřed výstřelu (poslední výstřel vítěze) – výsledek
            // nemá kdo dohrát, to je v pořádku.
            if (gs.winner && s === list.filter(x => x.kind === 'shot').at(-1)) continue;
            const ev = shotEv.get(s.shotId);
            const at = events.indexOf(ev);
            missing.push(`${Object.keys(exps).join('+') || 'základ'} ${n}p: ${s.card} ` +
                JSON.stringify(events.slice(at, at + 6).map(x => [x.ev, x.card || x.outcome || x.msg || '', x.who || ''])));
        }
    });
    assert.ok(total > 100, `zátěž vystřelila dost (${total} výstřelů v ${games} hrách)`);
    assert.deepEqual(missing.slice(0, 8), [], `výstřely bez výsledku: ${missing.length}/${total}`);
});
