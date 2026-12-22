// core/chronicle.js — ČISTÁ izomorfní logika Kroniky (veřejný herní log ve hře).
// Plán: docs/kronika-plan.md (fáze K1). Bez fs/DOM/Phaseru – testuje se v Node.
//
//   toPublicEntry(evt, ctx)        -> veřejný záznam, nebo null (WHITELIST podle typu)
//   attachOutcome(entries, entry)  -> doplní výsledek do výstřelu se stejným shotId
//   appendEntry(entries, entry)    -> zapíše záznam (+ výsledek do výstřelu) – sběrač serveru
//   filterChronicle(entries, f)    -> filtr kdo / na koho / karta / druhy / „kolem hráče"
//   shotMatrix(entries, opts)      -> { [actor]: { [target]: { shots, hits } } }
//   cardsSeen(entries)             -> seřazený seznam karet, které v kronice padly
//   formatEntry(entry, names)      -> { icon, text, outcomeText, tone } pro UI
//
// Vstupem jsou události `gs.logEvent(type, data)` – stejné, jaké jdou do serverového
// logu, a ten SMÍ obsahovat tajné věci (role, líznuté karty, karty z ruky). Proto
// `CHRONICLE_TYPES` mapuje KAŽDÝ typ výslovně: buď funkcí, která vybere jen veřejná
// pole, nebo `null` = jen do serverového logu. Neznámý typ = null (nic neuteče omylem).
//
// Identita hráče (rozhodnutí K4): záznam nese `pid` (sedadlo při startu hry), nikdy
// aktuální sedadlo ani jméno. Převod dělá `ctx.pidOf(seat, name)` – volající (server)
// zná mapu sedadlo → pid. Událost může nést sedadla polí `wi` (k `who`), `ti`
// (k `target`) a `bi` (k `by` / `killer`). Od fáze K2 je doplňuje sám `gs.logEvent`
// (podle jména, když je volající nepředal); jméno tady je jen záloha.
//
// Výstřely (K2): `bang` nese `shotId`; obrana `respond`, zranění `damage` a výslovný
// konec `shot_end` (zrušeno / únik / zachráněn) nesou tentýž `shotId` – přiřazuje ho
// `gs._chronShotTag` (logic.js). `shot_end` je druh `outcome`: jen doplní výsledek do
// výstřelu, sám se do kroniky nezapisuje (appendEntry).

if (typeof roleNameCz === 'undefined' && typeof require === 'function') {
    globalThis.roleNameCz = require('./roles.js').roleNameCz;
}

// Druhy záznamů. `turn` je jen oddělovač tahu.
const CHRONICLE_KINDS = ['turn', 'shot', 'play', 'steal', 'defend', 'damage', 'heal',
    'death', 'check', 'event', 'econ', 'ability', 'draw'];

// Filtrové čipy v UI sdružují druhy (plán 2.2).
const CHRONICLE_CHIPS = [
    { key: 'strelba', label: 'Střelba', kinds: ['shot', 'defend'] },
    { key: 'karty',   label: 'Karty',   kinds: ['play', 'steal'] },
    { key: 'zraneni', label: 'Zranění', kinds: ['damage', 'heal'] },
    { key: 'smrti',   label: 'Smrti',   kinds: ['death'] },
    { key: 'ostatni', label: 'Ostatní', kinds: ['check', 'event', 'econ', 'ability', 'draw'] },
];

// Výsledky výstřelu (plán 2.3). `ubranil` = obrana jinou kartou než Vedle! (BANG! proti
// Indiánům), `zachranen` = ztrátě života zabránil jiný hráč (Obětavý skok).
const SHOT_OUTCOMES = ['vedle', 'barel', 'uhyb', 'ubranil', 'zasah', 'zruseno', 'unik', 'zachranen'];

// ── Klasifikace karet ze `special` ──────────────────────────────────────────
// Výstřely hlásí VŽDY událost `bang` (i každý cíl Kulometu/Indiánů a Duel – K2), takže
// `special` těchto karet je jen „zahrál kartu" (Kulomet, Indiáni) nebo by výstřel
// zdvojil (Duel – ten se zahodí, výstřel s cílem nese `bang`).
const SHOT_DUP_CARDS = new Set(['Duel']);

// Schopnosti postav, které chodí jako `special` (filtr „Ostatní", ne „Karty").
const ABILITY_NAMES = new Set(['Gary Looter', 'Rez', 'Bass Greeves', 'Frankie Canton',
    'Al Preacher', 'Ms. Abigail', 'Uncle Will', 'Johnny Kisch', 'Claus the Saint',
    'Sid Ketchum', 'Pretty Luzena', 'Jacky Murieta', 'Josh McCloud', 'Raddie Snake',
    'Dutch Will', 'Madam Yto', 'Limonádový Jim', 'Henry Block', 'John Pain',
    'Youl Grinner', 'Flint Westwood', 'Teren Kill', 'Lee Van Kliff', 'Stepní běžec',
    'Julie Cutter', 'Evelyn Shebang']);

// U kterých `special` je pole `taken` VEŘEJNÁ karta (odhoz, sejmutí, karta ze stolu).
// Všude jinde se jméno zahodí – typicky karta braná z cizí ruky (Flint Westwood,
// Youl Grinner) nebo karty vybrané lícem dolů (Tornádo/Poker).
const PUBLIC_TAKEN = new Set(['Gary Looter', 'Bass Greeves', 'Thunderer', 'Uncle Will',
    'Johnny Kisch', 'Limonádový Jim', 'Brokovnice', 'Divoká banda', 'John Pain',
    'Frankie Canton']);

// Sejmutí: `check.reason` → česky.
const CHECK_LABEL = {
    DYNAMITE: 'Dynamit', JAIL: 'Vězení', VENDETTA: 'Vendeta', TEREN_KILL: 'Teren Kill',
    RATTLESNAKE: 'Chřestýš', AD_BOMB: 'Bomba', COLORADO: 'Colorado Bill',
    AD_JULIE: 'Julie Cutter', DON_BELL: 'Don Bell', BARREL: 'Barel',
    JOURDONNAIS: 'Jourdonnais', GTR_DINING: 'Jídelní vůz',
    GTR_CACTUS: 'Kaktus', GTR_KNIFE: 'Revolver s nožem', GTR_WANTED: 'Nejhledanější',
};

// Zlatá horečka – `gear.act` bez vlastní karty.
const GEAR_ACT_LABEL = {
    shuffle: 'Vybavení', panak: 'Panák', zlata_horecka: 'Zlatá horečka',
    wanted_place: 'Wanted', wanted: 'Wanted', rum: 'Rum', beer_nugget: 'Pivo za valoun',
    pan: 'Pánev', rucksack: 'Batoh', rucksack_save: 'Batoh', death_drop: 'Vybavení',
};

// „Uncle Will – hokynářství" / „Sid Ketchum (záchrana 2 kartami)" / „Odražená střela → X"
// → { card: 'Uncle Will', rest: 'hokynářství' }. Kronika chce čisté jméno do filtru.
function splitCardName(s) {
    if (s == null) return { card: null, rest: null };
    const str = String(s);
    const m = str.match(/^(.*?)(?:\s+[–→-]\s+|\s+\()(.*?)\)?$/);
    if (!m) return { card: str, rest: null };
    return { card: m[1], rest: m[2] || null };
}

function joinNote(...parts) {
    const p = parts.filter(x => x != null && x !== '');
    return p.length ? p.join(' · ') : null;
}

function _pid(ctx, seat, name) {
    if (!ctx || typeof ctx.pidOf !== 'function') return null;
    if (seat == null && (name == null || name === '')) return null;
    const r = ctx.pidOf(seat == null ? null : seat, name == null ? null : name);
    return (r == null) ? null : r;
}

// ── Mapování typů událostí ──────────────────────────────────────────────────
// Každá funkce dostane (evt, ctx) a vrátí ČÁSTEČNÝ záznam (bez seq/turn/round/owner),
// nebo null (tahle konkrétní událost se do kroniky nedává).
const CHRONICLE_TYPES = {
    // Jen serverový log: obsahují role, provozní data nebo jsou duplicitní.
    gamestart: null,   // role všech hráčů
    action: null, reject: null, snapshot: null, system: null, error: null, client: null,
    win: null,         // konec ukáže obrazovka konce hry; smrti jsou v `death`
    lifelost: null,    // trychtýř Zlaté horečky – duplikát `damage`/`dynamite`
    ad_loads: null,    // jednotlivé pohyby žetonů – shrnuje `ad_place`/`ad_use`
    deck_empty: null,

    turn: (e, c) => ({ kind: 'turn', actor: _pid(c, e.wi, e.who) }),   // NE role!

    bang: (e, c) => {
        const { card, rest } = splitCardName(e.cardName || e.card || 'BANG!');
        return {
            kind: 'shot', actor: _pid(c, e.wi, e.who), target: _pid(c, e.ti, e.target),
            card, shotId: e.shotId, via: e.via || null,
            note: joinNote(rest, e.aim ? `zaměřeno: ${e.aim}` : null,
                           e.second ? `i na ${e.second}` : null),
        };
    },

    special: (e, c) => {
        // Nabídka okna úniku (logic/valley.js: „může se vyhnout / může efekt ignorovat")
        // nese `who` = CÍL a `card` = útočnou kartu – v kronice by vypadala jako jeho útok.
        // Co hráč udělá, zapíše až jeho volba.
        if (/^může /.test(e.msg || '')) return null;
        const actor = _pid(c, e.wi, e.who);
        // Youl Grinner hlásí víc cílů najednou – jménem se nedá převést, nechá se v poznámce.
        const multi = typeof e.target === 'string' && e.target.includes(', ') && e.ti == null;
        const target = multi ? null : _pid(c, e.ti, e.target);
        // Panika / Cat Balou (logic/play.js): `card` je „krade kartu"/„zahazuje kartu", `area` říká odkud.
        if (e.area != null) {
            const card = e.cardName || (/^krade/.test(e.card || '') ? 'Panika!' : 'Cat Balou');
            const fromHand = e.area === 'hand';
            return {
                kind: 'steal', actor, target, card,
                taken: fromHand ? null : (e.taken || null),
                note: fromHand ? 'kartu z ruky' : null,
            };
        }
        const { card, rest } = splitCardName(e.cardName || e.card);
        if (SHOT_DUP_CARDS.has(card) && target != null && !e.msg) return null;
        const takenOk = PUBLIC_TAKEN.has(card) || PUBLIC_TAKEN.has(e.card);
        let kind = 'play';
        if (ABILITY_NAMES.has(card)) kind = 'ability';
        else if (e.taken && target != null && !takenOk) kind = 'steal';
        return {
            kind, actor, target, card, shotId: e.shotId,
            taken: takenOk ? (e.taken || null) : null,
            note: joinNote(rest, multi ? e.target : null, e.msg || null,
                           (!takenOk && e.taken) ? 'kartu z ruky' : null),
        };
    },

    play: (e, c) => ({
        kind: 'play', actor: _pid(c, e.wi, e.who), target: _pid(c, e.ti, e.target),
        card: e.cardName || e.card || null, note: e.up ? 's vylepšením' : null,
    }),

    // Obrana. `outcome` posílá volající; bez něj se odvodí z karty. Výměna BANG! v Duelu
    // (`duel`) výsledek nemá – rozhodne až zranění. `partial` = první ze dvou Vedle!.
    respond: (e, c) => {
        const card = e.cardName || e.card || null;
        let outcome = e.outcome || null;
        if (e.duel) outcome = null;
        else if (!outcome) {
            if (!card && !e.defended) return null;      // „neubránil se" řeší `damage`
            outcome = card === 'Barel' ? 'barel' : 'vedle';
        }
        return {
            kind: 'defend', actor: _pid(c, e.wi, e.who), target: _pid(c, e.ti, e.target),
            card, shotId: e.shotId, outcome,
            note: e.duel ? 'v duelu' : (e.partial ? 'první Vedle! ze dvou' : null),
        };
    },

    // Konec výstřelu bez obrany kartou i bez zranění: Apache Kid (zrušeno), Útěk / Mick /
    // Ms. Abigail (únik), Obětavý skok (zachráněn), záchrana posledního života a zničená
    // karta Odražené střely (zásah). Do kroniky se nezapisuje – jen doplní výsledek.
    shot_end: (e, c) => {
        if (e.shotId == null || !e.outcome) return null;
        return { kind: 'outcome', target: _pid(c, e.wi, e.who), shotId: e.shotId,
                 outcome: e.outcome, note: e.note || null };
    },

    damage: (e, c) => ({
        kind: 'damage', actor: _pid(c, e.bi, e.by), target: _pid(c, e.wi, e.who),
        card: e.cardName || e.src || null, hp: e.hp != null ? String(e.hp) : null,
        shotId: e.shotId,
    }),

    dynamite: (e, c) => ({
        kind: 'damage', actor: null, target: _pid(c, e.wi, e.who), card: 'Dynamit',
        hp: e.hp != null ? `→${e.hp}` : null,
    }),

    // Léčení – jediný trychtýř `gs._heal` (+ Greg Digger a záchrana posledního života).
    // Kartu většinou nese předchozí záznam (play / special / gear).
    heal: (e, c) => ({
        kind: 'heal', actor: _pid(c, e.bi, e.by), target: _pid(c, e.wi, e.who),
        card: e.cardName || e.card || null, hp: e.hp != null ? String(e.hp) : null,
        note: e.msg || null,
    }),

    // Role jen tady – v okamžiku smrti je veřejná.
    death: (e, c) => ({
        kind: 'death', actor: _pid(c, e.bi, e.killer), target: _pid(c, e.wi, e.who),
        role: e.role || null, note: e.reward || null,
    }),

    check: (e, c) => ({
        kind: 'check', actor: _pid(c, e.wi, e.who),
        card: CHECK_LABEL[e.kind] || 'Sejmutí',
        note: joinNote(e.card ? String(e.card) : null, e.result || null),
    }),

    event: (e, c) => {
        const extra = [];
        if (Array.isArray(e.order)) extra.push('pořadí: ' + e.order.join(', '));
        if (Array.isArray(e.heal) && e.heal.length) extra.push('léčí: ' + e.heal.join(', '));
        if (e.from || e.to) extra.push(`${e.from || '?'} → ${e.to || '?'}`);
        if (e.suit) extra.push(String(e.suit));
        if (e.left != null) extra.push(`zbývá ${e.left}`);
        return {
            kind: 'event', actor: _pid(c, e.wi, e.who), target: _pid(c, e.ti, e.target),
            card: e.card || null, note: joinNote(e.msg || null, ...extra),
        };
    },

    // Líznutí: jména jen u veřejného zdroje (stůl, odhoz). Z balíčku jen počet.
    draw: (e, c) => {
        const cards = Array.isArray(e.cards) ? e.cards : (e.cards ? [e.cards] : []);
        const actor = _pid(c, e.wi, e.who);
        const target = _pid(c, e.ti, e.target);
        const src = String(e.source || 'deck');
        if (src === 'opponent_hand')
            return { kind: 'steal', actor, target, card: null, note: 'kartu z ruky' };
        if (src === 'board')
            return { kind: 'steal', actor, target, card: null, taken: cards.join(', ') || null };
        if (src === 'discard')
            return { kind: 'draw', actor, n: cards.length, taken: cards.join(', ') || null,
                     note: 'z odhozu' };
        return { kind: 'draw', actor, n: cards.length || 1,
                 note: /Peyote/.test(src) ? 'Peyote' : null };
    },

    reshuffle: () => ({ kind: 'event', card: null, note: 'balíček promíchán' }),

    // Léčení z vybavení hlásí `gs._heal` vlastní událostí `heal` – tady je vždy `econ`.
    gear: (e, c) => {
        let note = e.msg || null;
        switch (e.act) {
            case 'buy':   note = joinNote(`koupil za ${e.cost}`, e.mode || null); break;
            case 'force': note = joinNote('vnutil', e.cost != null ? `za ${e.cost}` : null); break;
            case 'mode':  note = e.mode ? `režim: ${e.mode}` : 'bez režimu'; break;
            case 'rum':   note = joinNote(e.cards || null, e.suits != null ? `${e.suits} barvy` : null); break;
            case 'wanted': note = joinNote(`odměna: ${e.cards} karty, ${e.nuggets} valouny`, e.lost || null); break;
            case 'shuffle': note = 'balíček vybavení promíchán'; break;
            case 'dup_drop': note = 'duplikát zahozen'; break;
            case 'death_drop': note = `odhozeno vybavení (${e.n})`; break;
            case 'rucksack_save': note = 'záchrana posledního života'; break;
        }
        if (typeof e.heal === 'number' && e.heal > 0) note = joinNote(note, `+${e.heal} život`);
        return {
            kind: 'econ', actor: _pid(c, e.wi, e.who),
            target: _pid(c, e.ti, e.target),
            card: e.card || GEAR_ACT_LABEL[e.act] || null, note,
        };
    },

    nuggets: (e, c) => ({
        kind: 'econ', actor: _pid(c, e.wi, e.who), card: 'Valouny',
        note: e.gain != null ? `+${e.gain} (má ${e.total})` : `−${e.pay} (má ${e.total})`,
    }),

    ad_place: (e, c) => ({
        kind: 'econ', actor: _pid(c, e.wi, e.who), card: 'Žetony',
        note: joinNote(`+${e.n}`, e.reason || null),
    }),
    ad_use: (e, c) => ({
        kind: 'econ', actor: _pid(c, e.wi, e.who), card: e.card || null, note: e.msg || null,
    }),
    ad_deplete: (e, c) => ({
        kind: 'econ', actor: _pid(c, e.wi, e.who), card: e.card || null, note: 'bez žetonů',
    }),

    // Velká vlaková loupež (logic/trainRobbery.js): vlak je celý veřejný – trať, poloha
    // lokomotivy i vagony leží lícem nahoru. Pořadí balíčků (vagony, stanice) se do
    // události nikdy nepíše.
    gtr: (e, c) => {
        const loco = e.loco === 'IRONHORSE' ? 'Ironhorse' : e.loco === 'LELAND' ? 'Leland' : null;
        // Braní vagonu (V1): kdo, který vagon, za kterou stanici a čím zaplatil. Platba je
        // veřejná (karta jde lícem do odhozu, Tombrock bere život).
        if (e.act === 'take') {
            return {
                kind: 'play', actor: _pid(c, e.wi, e.who),
                target: e.ti != null ? _pid(c, e.ti, e.to) : null,
                card: e.card || 'Vagon',
                note: joinNote(e.station ? `stanice ${e.station}` : null,
                               (e.paid && e.paid.length) ? `zaplatil: ${e.paid.join(', ')}` : null,
                               e.advance ? 'posun zdarma' : null,
                               e.water ? 'Vodojem – zdarma' : null,
                               e.eotl ? 'na konečné' : null),
            };
        }
        // Vagony „odhoď" a reakce (V3). Karta z ruky Poštovního vozu je tajná – zapíše
        // se jen, komu šla. Kartu z Dobytčáku všichni viděli v odhozu.
        if (e.act === 'use' || e.act === 'react' || e.act === 'cattle' || e.act === 'express' ||
            e.act === 'lounge' || e.act === 'mail') {
            const MODE = { bang: 'jako BANG!', panic: 'jako Panika!', catbalou: 'jako Cat Balou' };
            const note = e.act === 'use' ? (MODE[e.mode] || null)
                : e.act === 'react' ? joinNote('obrana', e.via ? `přes ${e.via}` : null)
                : e.act === 'cattle' ? `vzal z odhozu: ${e.card}`
                : e.act === 'express' ? joinNote('odhodil celou ruku', 'hraje ještě jednou')
                : e.act === 'lounge' ? joinNote(e.keep ? `nechal si: ${e.keep}` : null,
                                                e.gave && e.gave.length ? `dal: ${e.gave.join(', ')}` : null)
                : 'dal 1 z líznutých karet';
            const card = e.act === 'cattle' ? 'Dobytčák' : e.act === 'express' ? 'Expresní vůz'
                : e.act === 'lounge' ? 'Salonní vůz' : e.act === 'mail' ? 'Poštovní vůz' : (e.card || 'Vagon');
            return { kind: 'play', actor: _pid(c, e.wi, e.who),
                     target: e.ti != null ? _pid(c, e.ti, e.to || e.target) : null, card, note };
        }
        // Výhybka (V5): kdo s kým vyměnil kterou kartu (obě leží lícem nahoru).
        if (e.act === 'switch') {
            return { kind: 'play', actor: _pid(c, e.wi, e.who), target: e.ti != null ? _pid(c, e.ti, e.to) : null,
                     card: 'Výhybka', note: `dal ${e.card}, vzal ${e.got}` };
        }
        // Mapa (V5): co majitel odhodil z vrchu balíčku (odhozená karta je veřejná,
        // ponechaná ne – zůstává navrchu lícem dolů).
        if (e.act === 'map') {
            return { kind: 'play', actor: _pid(c, e.wi, e.who), target: null, card: 'Mapa',
                     note: e.card ? `odhodil z vrchu balíčku: ${e.card}` : 'nechal balíček, jak byl' };
        }
        // Vlaková loupež (V5): cíl za kartu ve hře rozhodl – odhodil, nebo BANG!.
        if (e.act === 'robbery') {
            return { kind: 'play', actor: _pid(c, e.wi, e.who), target: null, card: 'Vlaková loupež',
                     note: e.bang ? `nechal si ${e.card} – schytá BANG!` : `odhodil ${e.card}` };
        }
        // Vagon duchů (V4): šerif ho mít nesmí, vyložil ho před jiného hráče.
        if (e.act === 'ghost_give') {
            return { kind: 'play', actor: _pid(c, e.wi, e.who), target: e.ti != null ? _pid(c, e.ti, e.to) : null,
                     card: e.card || 'Vagon duchů', note: 'šerif ho mít nesmí – vyložil ho jinému' };
        }
        // Plnou parou vpřed (V2): kdo a jak rozhodl o efektu lokomotivy.
        if (e.act === 'full_steam') {
            return { kind: 'play', actor: _pid(c, e.wi, e.who), target: null, card: 'Plnou parou vpřed',
                     note: e.times === 0 ? 'efekt lokomotivy neproběhne' : 'efekt lokomotivy dvakrát' };
        }
        let note = null;
        if (e.act === 'setup') note = joinNote(`lokomotiva ${loco}`, e.cut ? `sejmuto: ${e.cut}` : null);
        else if (e.act === 'advance') note = joinNote(`stanice ${e.from} → ${e.to}`, e.cause === 'free' ? 'posun zdarma' : null);
        else if (e.act === 'eotl') note = joinNote(`konečná (${loco})`,
            e.times === 0 ? 'bez efektu' : e.times === 2 ? 'efekt dvakrát' : null);
        else if (e.act === 'loco') note = loco === 'Ironhorse' ? 'Ironhorse: BANG! na každého' : 'Leland: Hokynářství';
        else if (e.act === 'eotl_pass') note = `${e.who || 'hráč'} si vagon nevzal`;
        else if (e.act === 'restart') note = `nová trať, lokomotiva ${loco}`;
        else return null;
        return { kind: 'event', actor: null, target: null, card: 'Vlak', note };
    },
};

// Událost → veřejný záznam (bez `seq`; ten přidělí sběrač). `ctx.round`/`ctx.owner`
// doplní kolo a hráče na tahu, když je volající zná.
function toPublicEntry(evt, ctx) {
    if (!evt || typeof evt !== 'object') return null;
    const type = evt.ev;
    if (!Object.prototype.hasOwnProperty.call(CHRONICLE_TYPES, type)) return null;
    const map = CHRONICLE_TYPES[type];
    if (typeof map !== 'function') return null;
    let part;
    try { part = map(evt, ctx || {}); } catch (_) { return null; }
    if (!part) return null;
    const out = {
        turn: evt.turn != null ? evt.turn : null,
        round: ctx && ctx.round != null ? ctx.round : null,
        owner: ctx && ctx.owner != null ? ctx.owner : null,
        kind: part.kind,
        actor: part.actor != null ? part.actor : null,
        target: part.target != null ? part.target : null,
        card: part.card != null ? part.card : null,
    };
    // Volitelná pole jen když mají hodnotu – záznam jde po síti.
    for (const k of ['via', 'outcome', 'shotId', 'note', 'taken', 'hp', 'n', 'role']) {
        if (part[k] != null && part[k] !== '') out[k] = part[k];
    }
    return out;
}

// Obrana / zranění / konec výstřelu se stejným `shotId` doplní výsledek do záznamu
// výstřelu. Vrací upravený výstřel (server ho pošle jako patch, když už odešel), jinak null.
function attachOutcome(entries, entry) {
    if (!entry || entry.shotId == null || !Array.isArray(entries)) return null;
    if (entry.kind !== 'defend' && entry.kind !== 'damage' && entry.kind !== 'outcome') return null;
    if (entry.kind === 'defend' && !entry.outcome) return null;   // výměna v Duelu
    for (let i = entries.length - 1; i >= 0; i--) {
        const s = entries[i];
        if (s.kind !== 'shot' || s.shotId !== entry.shotId) continue;
        if (entry.kind === 'damage') {
            s.outcome = 'zasah';
            if (entry.hp) s.hp = entry.hp;
        } else {
            if (s.outcome === 'zasah') return null;   // zásah má přednost
            s.outcome = entry.outcome || 'vedle';
            if (entry.kind === 'outcome' && entry.note) s.note = joinNote(s.note, entry.note);
        }
        return s;
    }
    return null;
}

// Zápis záznamu sběračem: doplní výsledek do výstřelu a záznam připíše – kromě druhu
// `outcome` (konec výstřelu), který nese jen výsledek. Vrací { pushed, patched }:
// `patched` = výstřel, jehož výsledek se změnil (server ho pošle jako patch).
function appendEntry(entries, entry) {
    if (!entry || !Array.isArray(entries)) return { pushed: null, patched: null };
    const patched = attachOutcome(entries, entry);
    if (entry.kind === 'outcome') return { pushed: null, patched };
    entries.push(entry);
    return { pushed: entry, patched };
}

// Filtr. `kinds` = povolené druhy (pole); `involves` = hráč je actor NEBO target.
// Oddělovače tahů (`turn`) zůstávají jen bez filtru hráče/karty – druhy je nezužují.
function filterChronicle(entries, f) {
    const list = Array.isArray(entries) ? entries : [];
    const flt = f || {};
    const has = (v) => v !== undefined && v !== null && v !== '';
    const byPlayer = has(flt.actor) || has(flt.target) || has(flt.involves) || has(flt.card);
    const kinds = Array.isArray(flt.kinds) ? new Set(flt.kinds) : null;
    return list.filter(e => {
        if (e.kind === 'turn') return !byPlayer;
        if (kinds && !kinds.has(e.kind)) return false;
        if (has(flt.actor) && e.actor !== flt.actor) return false;
        if (has(flt.target) && e.target !== flt.target) return false;
        if (has(flt.involves) && e.actor !== flt.involves && e.target !== flt.involves) return false;
        if (has(flt.card) && e.card !== flt.card) return false;
        return true;
    });
}

// Matice kdo → koho. Výchozí jen výstřely; `opts.kinds` rozšíří (např. + steal).
function shotMatrix(entries, opts) {
    const kinds = new Set((opts && opts.kinds) || ['shot']);
    const m = {};
    for (const e of (entries || [])) {
        if (!kinds.has(e.kind) || e.actor == null || e.target == null) continue;
        const row = m[e.actor] || (m[e.actor] = {});
        const cell = row[e.target] || (row[e.target] = { shots: 0, hits: 0 });
        cell.shots++;
        if (e.outcome === 'zasah') cell.hits++;
    }
    return m;
}

function cardsSeen(entries) {
    const set = new Set();
    for (const e of (entries || [])) if (e.kind !== 'turn' && e.card) set.add(e.card);
    return [...set].sort((a, b) => a.localeCompare(b, 'cs'));
}

const KIND_ICON = {
    turn: '──', shot: '🔫', play: '🃏', steal: '✋', defend: '🛡', damage: '💔',
    heal: '❤', death: '☠', check: '🔍', event: '🌵', econ: '💰', ability: '✨', draw: '🂠',
};

const OUTCOME_TEXT = {
    vedle: '✗ Vedle!', barel: '✗ Barel', uhyb: '✗ Úhyb', ubranil: '✗ ubránil', zasah: '💥 zásah',
    zruseno: '⊘ zrušeno', unik: '↷ únik', zachranen: '✚ zachráněn',
};

function _cardsWord(n) {
    if (n === 1) return 'kartu';
    if (n >= 2 && n <= 4) return 'karty';
    return 'karet';
}

// `names`: pid → jméno (pole nebo objekt).
function formatEntry(entry, names) {
    const e = entry || {};
    const nm = (pid) => {
        if (pid == null) return null;
        const v = names ? names[pid] : null;
        return v != null ? String(v) : `#${pid}`;
    };
    const A = nm(e.actor), T = nm(e.target);
    const card = e.card || null;
    const tail = (s) => [s, e.taken ? `: ${e.taken}` : '', e.note ? ` (${e.note})` : ''].join('');
    let text;
    switch (e.kind) {
        case 'turn':   text = `tah: ${A || '?'}`; break;
        case 'damage': text = tail(`${T || '?'} −1 život${e.hp ? ` (${e.hp})` : ''}`
                                   + (A ? ` od ${A}` : '') + (card ? ` · ${card}` : '')); break;
        case 'heal':   text = tail(`${T || A || '?'} +život${e.hp ? ` (${e.hp})` : ''}`
                                   + (card ? ` · ${card}` : '')); break;
        case 'death':  text = tail(`${T || '?'} vyřazen`
                                   + (e.role ? ` (${roleNameCz(e.role)})` : '')
                                   + (A && A !== T ? ` – ${A}` : '')); break;
        case 'draw':   text = tail(`${A || '?'} si lízl ${e.n || 1} ${_cardsWord(e.n || 1)}`); break;
        default: {
            const who = A ? (T ? `${A} → ${T}` : A) : (T ? `→ ${T}` : '');
            text = tail([who, card].filter(Boolean).join(' · '));
        }
    }
    let outcomeText = null, tone = 'neutral';
    if (e.outcome) {
        outcomeText = OUTCOME_TEXT[e.outcome] || e.outcome;
        if (e.outcome === 'zasah' && e.hp) outcomeText += ` ${e.hp}`;
        tone = e.outcome === 'zasah' ? 'bad' : 'good';
    } else if (e.kind === 'damage' || e.kind === 'death') tone = 'bad';
    else if (e.kind === 'heal' || e.kind === 'defend') tone = 'good';
    return { icon: KIND_ICON[e.kind] || '•', text, outcomeText, tone };
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        CHRONICLE_KINDS, CHRONICLE_CHIPS, SHOT_OUTCOMES, CHRONICLE_TYPES,
        toPublicEntry, attachOutcome, appendEntry, filterChronicle, shotMatrix, cardsSeen, formatEntry,
        splitCardName,
    };
}
