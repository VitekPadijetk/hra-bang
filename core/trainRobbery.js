// core/trainRobbery.js — zrcadlo rozšíření Velká vlaková loupež (The Great Train Robbery)
// nad prostým stavem. BEZ Phaseru/DOM. Izomorfní: v prohlížeči globály, v Node přes
// require. Ptá se jím server (logic/trainRobbery.js), klient (view/train.js) i bot –
// kdyby se rozešli, server akci mlčky odmítne a hra botů se zasekne.
//
// Plán: docs/vlakova-loupez-plan.md. Dotazy na braní, platbu a použití vagonů přibývají
// s fázemi V1–V7; fáze V0 drží jen stav vlaku (trať, dvojice stanice–vagon, konečná).
//
// POZOR na jména (§2.3): prefix `gtr`/`GTR_`. Nepoužívat `train*` pro pole stavu, `ghost*`
// (duch Města duchů), `station*` bez prefixu ani `store*` (Hokynářství).
//
// STANICE SE IDENTIFIKUJÍ JMÉNEM (rozhodl uživatel): `station.key` je jméno stanice
// (`boom_town`, `yooma`…) a stejně se jmenuje i soubor artu
// (assets/velka_vlakova_loupez_cards/stations/<key>.webp). Cenu nese `station.cost`
// (`BANG`, `SPADES`, `LOW`, `TWO_ANY`…) a pravidla se ptají na ni, nikdy na klíč.

// Zapnuté rozšíření? (Klíč drží menu i server: options.expansions.vlakova_loupez.)
function gtrOn(state) {
    return !!(state && state.options && state.options.expansions &&
              state.options.expansions.vlakova_loupez);
}

// Vlak = lokomotiva + nejvýš 3 vagony (§2.4).
const GTR_TRAIN_CARS = 3;

// Které DRUHY hracích karet (jméno karty) už mají hotový efekt, a tedy smí do balíčku
// (vzor AD_CARDS_READY). Roste od fáze V2 (Příští stanice, Plnou parou, Vodojem) a V5;
// do té doby jde do balíčku jen vlak, žádná hrací karta rozšíření.
const GTR_CARDS_READY = [];

// Data hracích karet zúžená na hotové druhy – tohle jde do balíčku (`_deckDataFor`,
// logic/setup.js). `data` je celý soubor cards.vlakova_loupez.json, nebo jen `cards`.
function gtrReadyCards(data) {
    const cards = Array.isArray(data) ? data : ((data && data.cards) || []);
    return cards.filter(c => c && GTR_CARDS_READY.includes(c.name));
}

// Katalog karet debug hry: hotové druhy (efekt bez kódu by v ruce jen překážel).
function gtrDebugCards(data) {
    return gtrReadyCards(data);
}

// Je dodaná značka rozšíření (malá lokomotiva, assets/card_marks/velka_vlakova_loupez.webp)?
const GTR_MARK_READY = true;

// Kde leží art rozšíření (složky dodal uživatel).
const GTR_ART_DIR = {
    cards: 'assets/card_art/velka_vlakova_loupez',
    railcars: 'assets/velka_vlakova_loupez_cards/carriages',
    locomotive: 'assets/velka_vlakova_loupez_cards/trains',
    stations: 'assets/velka_vlakova_loupez_cards/stations',
};

// Krátký nápis ceny na ceduli stanice (pás na stole, §2.13 B). Ořez artu stanice by
// byl na šířku sloupce nečitelný, takže se cena píše textem.
const GTR_COST_LABEL = {
    BANG: 'BANG!', PANIC_CATBALOU: 'Panika / Cat', SPADES: '♠', BEER: 'Pivo',
    BLUE: 'Modrá', MISSED: 'Vedle!', HIGH: '10–A', CLUBS: '♣', DIAMONDS: '♦',
    HEARTS: '♥', LIFE: '−1 ♥', LOW: '2–9', TWO_ANY: '2 karty',
};

// ── Trať a dvojice (§2.4) ────────────────────────────────────────────────────
// Dvojice stanice–vagon se NEPAMATUJE, počítá se z polohy lokomotivy: lokomotiva stojí
// pod stanicí `pos` (pos === N = za poslední stanicí, konečná), vagon `i` (0 = hned za
// lokomotivou) pod stanicí `pos − 1 − i`. Záporné číslo = vagon ještě čeká vlevo od
// trati a vzít nejde. Díky tomu dvojice nemůže nikdy nesedět.
function gtrCarStation(state, i) {
    const t = state && state.gtrTrain;
    if (!t) return -1;
    return t.pos - 1 - i;
}

// Inverze: vagon v dvojici se stanicí `s` (index do `t.cars`), nebo -1.
function gtrPairedCar(state, s) {
    const t = state && state.gtrTrain;
    if (!t || s < 0 || s >= gtrStationCount(state)) return -1;
    const i = t.pos - 1 - s;
    return (i >= 0 && i < (t.cars || []).length) ? i : -1;
}

// Počet stanic v řadě (R4: počet hráčů při startu, nemění se ani po konečné).
function gtrStationCount(state) {
    return (state && state.gtrStationCount) || 0;
}

// Stojí lokomotiva za poslední stanicí (konečná)?
function gtrAtEnd(state) {
    const t = state && state.gtrTrain;
    return !!t && t.pos >= gtrStationCount(state);
}

// Strana lokomotivy na startu (české pravidlo, R1): sejmutí ♣ nebo ♠ → Ironhorse,
// jinak Leland. `suit` je barva sejmuté karty (už přes _effSuit).
function gtrLocoSideFor(suit) {
    const s = String(suit || '');
    return (s.startsWith('♣') || s.startsWith('♠')) ? 'IRONHORSE' : 'LELAND';
}

// Druhá strana lokomotivy (konečná ji otočí).
function gtrOtherSide(side) {
    return side === 'IRONHORSE' ? 'LELAND' : 'IRONHORSE';
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        gtrOn, GTR_TRAIN_CARS, GTR_CARDS_READY, gtrReadyCards, gtrDebugCards,
        GTR_MARK_READY, GTR_ART_DIR, GTR_COST_LABEL,
        gtrCarStation, gtrPairedCar, gtrStationCount, gtrAtEnd, gtrLocoSideFor, gtrOtherSide,
    };
}
