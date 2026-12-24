// Velká vlaková loupež – fáze V0 (kostra): data, příprava vlaku, balíček vagonů v `Deck`,
// posun na začátku šerifova tahu, konečná jen s restartem, redakce.
// Plán: docs/vlakova-loupez-plan.md §2.1–2.12, §8.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { GameState, Card, CardType, Suits } = require('../logic.js');
const { mkGame, mkCard } = require('./_helpers.js');
const { TRAIN_CHARACTERS, GTR_READY } = require('../logic/entities.js');
const { baseHealthForCharacter } = require('../core/roles.js');
const T = require('../core/trainRobbery.js');

const ROOT = path.join(__dirname, '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const DATA = rd('cards.vlakova_loupez.json');
const cardData = rd('cards.json');
const OPTS = { expansions: { vlakova_loupez: true } };

before(() => { console.log = () => {}; });

// Hra postavená přes setupGame (příprava vlaku je jeho součást); `n` hráčů.
function setupGame(n, opts = OPTS) {
    const g = new GameState();
    g.cardData = cardData;
    g.gtrData = DATA;
    g.setupGame(n, Array.from({ length: n }, (_, i) => 'P' + i), opts);
    return g;
}

// Ručně postavená hra s vlakem na dané pozici (deterministické).
function trainGame(n, { pos = 0, stations, loco = 'IRONHORSE' } = {}) {
    const g = mkGame(Array.from({ length: n }, (_, i) => ({ role: i === 0 ? 'Sheriff' : 'Outlaw' })));
    g.options = OPTS;
    g.gtrStationCount = n;
    const all = DATA.stations.map(s => ({ key: s.key, name: s.name, cost: s.cost }));
    g.gtrStations = stations || all.slice(0, n);
    g.gtrStationPile = all.filter(s => !g.gtrStations.includes(s) && !g.gtrStations.some(x => x.key === s.key));
    g.deck.railcars = DATA.railcars.map(c => g._gtrMakeRailcar(c));
    g.gtrTrain = { pos, cars: [], loco };
    g._gtrRefill();
    return g;
}

// ── Data ─────────────────────────────────────────────────────────────────────
test('data: 16 hracích karet, 16 vagonů, 13 stanic a lokomotiva s oběma stranami', () => {
    assert.equal(DATA.cards.length, 16);
    assert.equal(DATA.railcars.length, 16);
    assert.equal(DATA.stations.length, 13);
    assert.deepEqual(Object.keys(DATA.locomotive.sides).sort(), ['IRONHORSE', 'LELAND']);
    // id: hrací karty 1000–1015, vagony 1100–1115 (§2.1), nikde se neopakují.
    DATA.cards.forEach((c, i) => assert.equal(c.id, 1000 + i));
    DATA.railcars.forEach((c, i) => assert.equal(c.id, 1100 + i));
    const ids = DATA.cards.concat(DATA.railcars).map(c => c.id).concat(DATA.locomotive.id);
    assert.equal(new Set(ids).size, ids.length);
    // Každý vagon má unikátní `effect` s prefixem GTR_ a druh použití.
    const eff = DATA.railcars.map(c => c.props.effect);
    assert.equal(new Set(eff).size, 16);
    DATA.railcars.forEach(c => {
        assert.ok(c.props.railcar && /^GTR_/.test(c.props.effect), c.name);
        assert.ok(['permanent', 'discard', 'react'].includes(c.props.use), c.name);
        assert.equal(CardType[c.type], 'Vagon');
    });
    // Hrací karty: typ existuje v CardType, efekt s prefixem GTR_.
    DATA.cards.forEach(c => {
        assert.ok(CardType[c.type], `${c.name}: neznámý typ ${c.type}`);
        assert.ok(/^GTR_/.test(c.props.effect), c.name);
    });
    // Dragoon je zbraň s dostřelem 2.
    const dragoon = DATA.cards.find(c => c.props.effect === 'GTR_DRAGOON');
    assert.equal(dragoon.type, 'WEAPON');
    assert.equal(dragoon.props.range, 2);
});

test('data: stanice se identifikují JMÉNEM, cenu nese `cost` (Yooma 2–9, Virginian City 2 karty)', () => {
    const keys = DATA.stations.map(s => s.key);
    assert.equal(new Set(keys).size, 13);
    // Klíč je jméno stanice zapsané jako soubor artu (bez diakritiky, podtržítka).
    DATA.stations.forEach(s => {
        assert.equal(s.key, s.name.toLowerCase().replace(/\./g, '').replace(/ /g, '_'), s.name);
        assert.ok(T.GTR_COST_LABEL[s.cost], `${s.name}: neznámá cena ${s.cost}`);
    });
    // Každá cena právě jednou.
    assert.equal(new Set(DATA.stations.map(s => s.cost)).size, 13);
    // Dynamite Box opravil prohozené ceny z pravidel 2021 (podklad §7).
    assert.equal(DATA.stations.find(s => s.key === 'yooma').cost, 'LOW');
    assert.equal(DATA.stations.find(s => s.key === 'virginian_city').cost, 'TWO_ANY');
    assert.equal(DATA.stations.find(s => s.key === 'tombrock').cost, 'LIFE');
});

test('data: art – dodané soubory existují, chybějící jsou `art: null` (štítek)', () => {
    const exists = (dir, a) => fs.existsSync(path.join(ROOT, dir, a + '.webp'));
    DATA.cards.forEach(c => assert.ok(c.art && exists(T.GTR_ART_DIR.cards, c.art), `${c.name}: chybí art`));
    DATA.railcars.forEach(c => { if (c.art) assert.ok(exists(T.GTR_ART_DIR.railcars, c.art), c.name); });
    DATA.stations.forEach(s => { if (s.art) assert.ok(exists(T.GTR_ART_DIR.stations, s.art), s.name); });
    Object.values(DATA.locomotive.sides).forEach(s => {
        if (s.art) assert.ok(exists(T.GTR_ART_DIR.locomotive, s.art), s.name);
    });
    assert.ok(fs.existsSync(path.join(ROOT, 'assets/card_marks/velka_vlakova_loupez.webp')));
    Object.values(T.GTR_BACK_ART).forEach(a => assert.ok(exists(T.GTR_ART_DIR.backs, a), `rub ${a}`));
});

test('postavy: id 63–70, portréty existují, Sancho 3 životy, Sgt. Blaze a Zippy Roy 5', () => {
    const chars = rd('characters.json').filter(c => c.id >= 63 && c.id <= 70);
    assert.deepEqual(chars.map(c => c.name), TRAIN_CHARACTERS);
    chars.forEach(c => assert.ok(fs.existsSync(path.join(ROOT, 'assets/characters',
        String(c.id).padStart(3, '0') + '.webp')), c.name));
    assert.equal(baseHealthForCharacter('Sancho'), 3);
    assert.equal(baseHealthForCharacter('Sgt. Blaze'), 5);
    assert.equal(baseHealthForCharacter('Zippy Roy'), 5);
    ['Benny Brawler', 'Evan Babbit', 'Jimmy Texas', 'Manuelita', "Shade O'Connor"]
        .forEach(n => assert.equal(baseHealthForCharacter(n), 4, n));
});

test('postavy jdou do výběru jen se zapnutým rozšířením; do ostré hry až s hotovou schopností', () => {
    const g = new GameState();
    const off = g._characterPool({ expansions: {} });
    assert.ok(!off.some(c => TRAIN_CHARACTERS.includes(c)));
    const live = g._characterPool(OPTS);
    assert.deepEqual(live.filter(c => TRAIN_CHARACTERS.includes(c)), GTR_READY);
    const dbg = g._characterPool({ ...OPTS, debugPool: true });
    TRAIN_CHARACTERS.forEach(c => assert.ok(dbg.includes(c), c));
});

test('hrací karty jdou do balíčku jen hotové (GTR_CARDS_READY), vagony nikdy', () => {
    const g = new GameState();
    g.cardData = cardData;
    g.gtrData = DATA;
    const data = g._deckDataFor(OPTS);
    assert.equal(data.length, cardData.length + T.gtrReadyCards(DATA).length);
    assert.ok(!data.some(c => c.props && c.props.railcar));
});

// ── Card / Deck ──────────────────────────────────────────────────────────────
test('Card přenáší vlastnosti vagonu (railcar, use, placeAny, notSheriff)', () => {
    const ghost = DATA.railcars.find(c => c.props.effect === 'GTR_GHOST_CAR');
    const c = new Card(ghost.id, ghost.name, CardType[ghost.type], null, null, ghost.props);
    assert.equal(c.railcar, true);
    assert.equal(c.use, 'permanent');
    assert.equal(c.placeAny, true);
    assert.equal(c.notSheriff, true);
    const plain = mkCard(CardType.BANG);
    assert.equal(plain.railcar, undefined);
});

test('Deck.discard přesměruje vagon POD balíček vagonů, ostatní karty do odhozu', () => {
    const g = trainGame(4);
    const before = g.deck.railcars.length;
    const car = g.gtrTrain.cars[0];
    const bang = mkCard(CardType.BANG);
    g.deck.discard(car, bang);
    assert.deepEqual(g.deck.discardPile, [bang]);
    assert.equal(g.deck.railcars.length, before + 1);
    assert.equal(g.deck.railcars[0], car, 'vagon leží úplně dospod (vrch je konec pole)');
    assert.equal(car._gtrFaceUp, true, 'odložený vagon leží lícem nahoru (rozhodl uživatel)');
    assert.notEqual(g.deck.drawRailcar(), car);
});

test('balíček vagonů: lícové vagony až po lícem dolů, pak se celý otočí a zamíchá', () => {
    const g = trainGame(4);
    g.deck.railcars = g.deck.railcars.slice(-2);          // 2 lícem dolů
    const down = g.deck.railcars.slice();
    const up = [g.gtrTrain.cars[1], g.gtrTrain.cars[2]];
    g.gtrTrain.cars.length = 1;
    up.forEach(c => g.deck.railcarToBottom(c));
    g._gtrRefill();                                       // (trainGame hák _onRailcar nepřipojuje)
    // Doplnění vlaku (R6) bere z vrchu: lícem dolů ležící vagony.
    assert.ok(down.every(c => g.gtrTrain.cars.includes(c)), 'nejdřív se berou karty lícem dolů');
    assert.equal(g.gtrTrain.cars.length, 3);
    assert.deepEqual(g.deck.railcars.slice().sort((a, b) => a.id - b.id), up.slice().sort((a, b) => a.id - b.id));
    assert.ok(g.deck.railcars.every(c => c._gtrFaceUp));
    // Navrch se dostal lícový vagon → balíček se otočí (příznak zmizí) a zamíchá.
    const drawn = g.deck.drawRailcar();
    assert.ok(up.includes(drawn));
    assert.equal(drawn._gtrFaceUp, undefined);
    assert.ok(g.deck.railcars.every(c => !c._gtrFaceUp), 'po otočení leží všechny lícem dolů');
});

// ── Příprava ─────────────────────────────────────────────────────────────────
test('příprava: řada má tolik stanic, kolik je hráčů, vlak = lokomotiva pod 1. stanicí + 3 vagony', () => {
    for (let n = 3; n <= 8; n++) {
        const g = setupGame(n);
        assert.equal(g.gtrStationCount, n);
        assert.equal(g.gtrStations.length, n);
        assert.equal(g.gtrStationPile.length, 13 - n);
        assert.equal(g.gtrTrain.pos, 0);
        assert.equal(g.gtrTrain.cars.length, 3);
        assert.equal(g.deck.railcars.length, 13);
        // Žádný vagon zatím nestojí pod stanicí (čekají vlevo od trati).
        g.gtrTrain.cars.forEach((_, i) => assert.ok(T.gtrCarStation(g, i) < 0));
        // Stanice nesou jen klíč, jméno a cenu.
        g.gtrStations.forEach(s => assert.deepEqual(Object.keys(s).sort(), ['cost', 'key', 'name']));
        // Hrací karty: sejmutí strany lokomotivy leží v odhozu.
        assert.equal(g.deck.discardPile.length, 1);
    }
});

test('příprava: strana lokomotivy sejmutím – ♣/♠ Ironhorse, ♥/♦ Leland', () => {
    assert.equal(T.gtrLocoSideFor(Suits.CLUBS), 'IRONHORSE');
    assert.equal(T.gtrLocoSideFor(Suits.SPADES), 'IRONHORSE');
    assert.equal(T.gtrLocoSideFor(Suits.HEARTS), 'LELAND');
    assert.equal(T.gtrLocoSideFor(Suits.DIAMONDS), 'LELAND');
    // Skutečná příprava: strana odpovídá barvě sejmuté karty v odhozu.
    for (let k = 0; k < 20; k++) {
        const g = setupGame(4);
        const cut = g.deck.discardPile[0];
        assert.equal(g.gtrTrain.loco, T.gtrLocoSideFor(cut.suit));
    }
});

test('příprava: bez rozšíření žádný vlak, žádné sejmutí', () => {
    const g = setupGame(4, { expansions: {} });
    assert.equal(g.gtrTrain, null);
    assert.equal(g.gtrStations.length, 0);
    assert.equal(g.deck.railcars.length, 0);
    assert.equal(g.deck.discardPile.length, 0);
    assert.equal(T.gtrOn(g), false);
});

// ── Dvojice stanice–vagon ────────────────────────────────────────────────────
test('dvojice se počítá z polohy lokomotivy: vagon i stojí pod stanicí pos − 1 − i', () => {
    const g = trainGame(5, { pos: 2 });
    assert.equal(T.gtrCarStation(g, 0), 1);
    assert.equal(T.gtrCarStation(g, 1), 0);
    assert.equal(T.gtrCarStation(g, 2), -1, 'třetí vagon ještě čeká');
    assert.equal(T.gtrPairedCar(g, 1), 0);
    assert.equal(T.gtrPairedCar(g, 0), 1);
    assert.equal(T.gtrPairedCar(g, 2), -1, 'pod lokomotivou žádný vagon');
    assert.equal(T.gtrPairedCar(g, 4), -1);
    assert.equal(T.gtrAtEnd(g), false);
    g.gtrTrain.pos = 5;
    assert.equal(T.gtrAtEnd(g), true);
});

// ── Posun na začátku šerifova tahu ───────────────────────────────────────────
test('posun: na začátku šerifova tahu (už prvního) jede vlak o stanici, u ostatních ne', () => {
    const g = trainGame(4);
    g.currentPlayerIndex = 0;
    g._beginTurn();
    assert.equal(g.gtrTrain.pos, 1, 'první tah šerifa');
    g.currentPlayerIndex = 1;
    g._beginTurn();
    assert.equal(g.gtrTrain.pos, 1, 'tah jiného hráče vlak neposouvá');
    g.currentPlayerIndex = 0;
    g._beginTurn();
    assert.equal(g.gtrTrain.pos, 2);
});

test('posun: přes nextTurn jede vlak jednou za kolo', () => {
    const g = trainGame(4);
    g.currentPlayerIndex = 3;
    g.phase = 'PLAY';
    g.nextTurn();
    assert.equal(g.currentPlayerIndex, 0);
    assert.equal(g.gtrTrain.pos, 1);
});

test('posun: na tahu navíc (Vendeta, Zlatá horečka, Expresní vůz) se vlak neposouvá (R3)', () => {
    const g = trainGame(4, { pos: 1 });
    g.currentPlayerIndex = 0;
    g._extraTurn = true;
    g._beginTurn();
    assert.equal(g.gtrTrain.pos, 1);
});

test('posun: šerif vyřazený ve hře pro 3 → vlak posouvá první živý za ním', () => {
    const g = trainGame(3);
    g.players[0].role = 'Deputy';
    g.players[1].role = 'Outlaw';
    g.players[2].role = 'Renegade';
    g.mode3p = true;
    g.players[0].health = 0;
    g.currentPlayerIndex = 1;
    assert.equal(g._eventFlipperIdx(), 1);
    g._beginTurn();
    assert.equal(g.gtrTrain.pos, 1);
});

test('posun: krok krokovače je hned za platností schopností a před událostmi (R2)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'logic/highNoon.js'), 'utf8');
    const steps = src.slice(src.indexOf('const steps = ['), src.indexOf('];', src.indexOf('const steps = [')));
    const order = steps.match(/this\.(_\w+)/g).map(s => s.slice(5));
    const i = order.indexOf('_gtrSheriffAdvance');
    assert.equal(order[i - 1], '_applyAbilitiesOnEnter');
    assert.equal(order[i + 1], '_applyEventOnEnter');
});

test('posun: bez rozšíření krok nic nedělá', () => {
    const g = mkGame([{ role: 'Sheriff' }, { role: 'Outlaw' }]);
    g.currentPlayerIndex = 0;
    assert.equal(g._gtrSheriffAdvance(), false);
    assert.equal(g.gtrTrain, null);
});

// ── Konečná (V0: jen restart) ────────────────────────────────────────────────
test('konečná: přejetí poslední stanice zamíchá trať, otočí lokomotivu a postaví nový vlak', () => {
    const g = trainGame(4, { pos: 3, loco: 'IRONHORSE' });
    const allRailcars = g.deck.railcars.length + g.gtrTrain.cars.length;
    g.currentPlayerIndex = 0;
    g._beginTurn();
    // Ironhorse (V2): každý od šerifa po směru schytá BANG!, teprve pak restart.
    for (let i = 0; i < 4; i++) {
        assert.equal(g.pendingResponse.targetIdx, i);
        g.handleResponse(i, null);
    }
    assert.equal(g._gtrRounds, 1);
    assert.equal(g.gtrTrain.pos, 0, 'lokomotiva zase pod první stanicí');
    assert.equal(g.gtrTrain.loco, 'LELAND', 'otočená na druhou stranu');
    assert.equal(g.gtrTrain.cars.length, 3);
    assert.equal(g.deck.railcars.length + g.gtrTrain.cars.length, allRailcars, 'žádný vagon se neztratil');
    // Nová řada má zase N stanic (R4) a všech 13 stanic je pořád ve hře.
    assert.equal(g.gtrStations.length, 4);
    const keys = g.gtrStations.concat(g.gtrStationPile).map(s => s.key).sort();
    assert.deepEqual(keys, DATA.stations.map(s => s.key).sort());
    // Další konečná otočí lokomotivu zpátky.
    g.gtrTrain.pos = 3;
    g._gtrAdvance(1, { cause: 'test', times: 0 });   // bez efektu Lelandu (Hokynářství)
    // Nová řada je náhodná: vyjde-li Tombrock (platba životem), dostane hráč na tahu
    // šanci vzít vagon – vzdá se jí.
    if (g.phase === 'GTR_EOTL_TAKE') g.gtrEotlPass(0);
    assert.equal(g.gtrTrain.loco, 'IRONHORSE');
});

test('restart: staré stanice i vagony jdou pod balíček, rozdává se z vrchu a míchá se, až když dojde', () => {
    const g = trainGame(4);
    const next = g.gtrStationPile.slice(0, 4).map(s => s.key);
    const top = g.deck.railcars.slice(-3).reverse().map(c => c.id);
    const old = g.gtrStations.map(s => s.key);
    const all = () => g.gtrStations.concat(g.gtrStationPile).map(s => s.key).sort();
    const every = all(), cars = g.deck.railcars.length + g.gtrTrain.cars.length;
    g._gtrAnim = null;
    g._gtrRestart();
    assert.deepEqual(g.gtrStations.map(s => s.key), next, 'nová řada je vrch balíčku');
    assert.deepEqual(g.gtrStationPile.slice(-4).map(s => s.key), old, 'projeté leží vespod');
    assert.deepEqual(g.gtrTrain.cars.map(c => c.id), top);
    let a = g._gtrAnim.pop();
    assert.equal(a.stShuffle, null);
    assert.equal(a.carShuffle, null);
    // 13 stanic po čtyřech: 5 zbývalo → 1 zbývá; další konečná rozdá 1, zamíchá a dorozdá 3.
    g._gtrRestart();
    g._gtrRestart();
    a = g._gtrAnim.pop();
    assert.equal(a.stShuffle, 1, 'míchá se před druhou stanicí');
    assert.equal(g.gtrStations.length, 4);
    assert.ok(g.gtrStations.every(s => !s._gtrFaceUp));
    for (let i = 0; i < 8; i++) {
        g._gtrRestart();
        assert.deepEqual(all(), every, 'žádná stanice se neztratila');
        assert.equal(g.deck.railcars.length + g.gtrTrain.cars.length, cars, 'žádný vagon se neztratil');
        assert.equal(new Set(g.gtrTrain.cars.map(c => c.id)).size, 3);
    }
    assert.equal(g._gtrNoRefill, undefined);
});

test('restart: rozvrh animace jde po krocích a míchání počká na dosednutí karet před ním', () => {
    const { gtrRestartTimes, GTR_ANIM: A } = require('../core/trainAnim.js');
    const T = gtrRestartTimes({ n: 6, cars: [1, 2, 3], stShuffle: 2, carShuffle: 0 });
    assert.ok(T.carGather > T.stGather && T.loco > T.carGather && T.st.starts[0] >= T.locoEnd);
    assert.equal(T.st.shuffleAt, T.st.starts[1] + A.restartDealMs);
    assert.equal(T.st.starts[2], T.st.shuffleAt + A.shuffleMs);
    assert.ok(T.car.starts[0] >= T.st.end + A.shuffleMs, 'vagony se zamíchají před první kartou');
    assert.ok(T.total > T.car.end);
    assert.ok(gtrRestartTimes({ n: 6, cars: [1, 2, 3] }, false).total < T.total, 'kompaktní stůl je kratší');
});

test('konečná: posun o víc stanic se zarazí na konečné (pos nikdy nepřeleze N)', () => {
    const g = trainGame(5, { pos: 2 });
    const seen = [];
    g._gtrStartEotl = function () { seen.push(this.gtrTrain.pos); return false; };
    g._gtrAdvance(10, { cause: 'test' });
    assert.deepEqual(seen, [5]);
});

test('doplnění: málo vagonů → vlak jede s tím, co je, a doplňuje se průběžně (R6)', () => {
    const g = trainGame(4);
    g.deck.railcars = [];
    g.gtrTrain.cars = g.gtrTrain.cars.slice(0, 1);
    g._gtrRefill();
    assert.equal(g.gtrTrain.cars.length, 1, 'balíček je prázdný');
    g.deck.railcarToBottom(g._gtrMakeRailcar(DATA.railcars[0]));
    g._gtrRefill();
    assert.equal(g.gtrTrain.cars.length, 2);
    // Restart s prázdným balíčkem: vlak se postaví z vagonů, které jely.
    g.gtrTrain.pos = 3;
    g._gtrAdvance(1, {});
    assert.equal(g.gtrTrain.cars.length, 2);
});

// ── Redakce ──────────────────────────────────────────────────────────────────
test('redakce: balíček vagonů a balíček stanic jen jako počet, trať a vlak veřejné', () => {
    const installRoomService = require('../server/rooms.js');
    const io = { sockets: { sockets: new Map() }, emit() {}, to() { return { emit() {} }; } };
    const ctx = { io, cardData: [], GameState };
    installRoomService(ctx);
    const room = ctx.makeRoom('Stůl', 4, 's1', 'A', {});
    const live = trainGame(4, { pos: 1 });
    Object.assign(room.gameState, live);
    room.gameState.deck = live.deck;
    room.gameState.players = live.players;
    const st = ctx.roomPayload(room, 0).gameState;
    assert.equal(st.deck.railcars.length, 13);
    st.deck.railcars.forEach(c => assert.equal(c.name, undefined, 'vagon v balíčku je zakrytý'));
    assert.equal(st.gtrStationPile.length, 9);
    st.gtrStationPile.forEach(s => assert.equal(s.key, undefined, 'stanice v balíčku je zakrytá'));
    assert.deepEqual(st.gtrStations.map(s => s.key), live.gtrStations.map(s => s.key));
    assert.deepEqual(st.gtrTrain.cars.map(c => c.name), live.gtrTrain.cars.map(c => c.name));
    // Stav na serveru zůstal nedotčený.
    assert.equal(live.deck.railcars[0].name !== undefined, true);
});

// ── Celé rozšíření ve hře (V8) ───────────────────────────────────────────────
test('V8: do balíčku jdou všechny druhy, do výběru všech 8 postav, menu nic neslibuje navíc', () => {
    const { MENU_EXPANSIONS, MENU_EXPANSIONS_SOON } = require('../core/menuModel.js');
    const kinds = [...new Set(DATA.cards.map(c => c.name))];
    assert.deepEqual(kinds.filter(n => !T.GTR_CARDS_READY.includes(n)), [], 'každý druh je hotový');
    assert.equal(T.gtrReadyCards(DATA).length, DATA.cards.length);
    assert.deepEqual([...GTR_READY].sort(), [...TRAIN_CHARACTERS].sort());
    const row = MENU_EXPANSIONS.find(e => e.key === 'vlakova_loupez');
    assert.ok(row, 'rozšíření jde zapnout');
    assert.match(row.hint, new RegExp(`${DATA.cards.length} karet, ${DATA.railcars.length} vagonů a ${TRAIN_CHARACTERS.length} postav`));
    assert.doesNotMatch(row.hint, /rozpracovan/i);
    assert.equal(MENU_EXPANSIONS_SOON.some(e => e.key === 'vlakova_loupez'), false);
});
