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

if (typeof require === 'function') {
    const __d = require('./distance.js');
    if (typeof isInPlay === 'undefined') globalThis.isInPlay = __d.isInPlay;
    if (typeof staysInPlay === 'undefined') globalThis.staysInPlay = __d.staysInPlay;
    if (typeof isVosGhost === 'undefined') globalThis.isVosGhost = __d.isVosGhost;
    if (typeof hasAbility === 'undefined') globalThis.hasAbility = __d.hasAbility;
    if (typeof actingIdx === 'undefined') globalThis.actingIdx = __d.actingIdx;
    if (typeof isBlueCard === 'undefined') globalThis.isBlueCard = require('./cardRules.js').isBlueCard;
    if (typeof boardDeadFor === 'undefined') globalThis.boardDeadFor = require('./highNoon.js').boardDeadFor;
    if (typeof effSuit === 'undefined') globalThis.effSuit = require('./highNoon.js').effSuit;
}
// Vzdálenost a dostřel: v Node lokální odkaz, ne globál – na `typeof computeDistance`
// se ptají shimy jiných modulů (botPolicy, playability) a podle toho zakládají celé sady
// helperů. Kdyby je tenhle soubor definoval dřív, ty sady by chyběly.
const __gtrDist = typeof require === 'function' ? require('./distance.js') : null;
function _gtrCanHit(state, a, t) { return (__gtrDist ? __gtrDist.computeCanHit : computeCanHit)(state, a, t); }
function _gtrDistance(state, a, t) { return (__gtrDist ? __gtrDist.computeDistance : computeDistance)(state, a, t); }
// Big Fifty (core/armed.js adMuted) a nezrušitelný výstřel (core/valley.js vosUnavoidable)
// – stejné dotazy nad stavem, opsané kvůli stejnému problému se shimy.
function _gtrMuted(p) { return !!(p && p._adMuted); }
function _gtrUnavoidable(state) { const pr = state && state.pendingResponse; return !!(pr && pr.vos && pr.vos.unavoidable); }

// Zapnuté rozšíření? (Klíč drží menu i server: options.expansions.vlakova_loupez.)
function gtrOn(state) {
    return !!(state && state.options && state.options.expansions &&
              state.options.expansions.vlakova_loupez);
}

// Vlak = lokomotiva + nejvýš 3 vagony (§2.4).
const GTR_TRAIN_CARS = 3;

// Které DRUHY hracích karet (jméno karty) už mají hotový efekt, a tedy smí do balíčku
// (vzor AD_CARDS_READY). Od fáze V5 jsou hotové všechny – seznam zůstává jako pojistka,
// že nová karta bez efektu do balíčku nepůjde (test „celé rozšíření ve hře").
const GTR_CARDS_READY = ['Příští stanice', 'Plnou parou vpřed', 'Vodojem',
    'Dragoon', 'Pokladna', 'Kaktus', 'K zemi!', 'Revolver s nožem',
    'Nejhledanější', 'Vlaková loupež', 'Mapa', 'Odškodnění', 'Výhybka', 'Pytel peněz'];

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
    backs: 'assets/other_cards/velka_vlakova_loupez',
};
// Ruby balíčku vagonů a balíčku stanic (soubory v GTR_ART_DIR.backs).
const GTR_BACK_ART = { carBack: 'carriage_back', stBack: 'station_back' };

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

// ── Vagony ve hře: platí? (§2.10) ────────────────────────────────────────────
// Vagon leží před hráčem jako modrá karta, takže ho vypíná totéž co modré karty:
// Laso (Fistful – karty ve hře nemají efekt nikomu) a Belle Star (Dodge City – v jejím
// tahu nemají efekt karty ostatních hráčů).
function gtrBoardLive(state, idx) {
    if (!state || boardDeadFor(state)) return false;
    const cur = actingIdx(state);
    if (typeof cur === 'number' && cur !== idx && hasAbility(state.players[cur], 'Belle Star')) return false;
    return true;
}

// Vagon s efektem `effect` před hráčem (bez ohledu na to, jestli zrovna platí).
function gtrCarOf(p, effect) {
    return ((p && p.board) || []).find(c => c && c.railcar && c.effect === effect) || null;
}

// Leží před hráčem vagon s efektem `effect` a platí?
function gtrCarOn(state, idx, effect) {
    const p = state && state.players && state.players[idx];
    return !!gtrCarOf(p, effect) && gtrBoardLive(state, idx);
}

// Soukromý vagon: „Pokud nemáš v ruce žádné karty, nemůžeš být cílem karet BANG!"
// Chrání jen před KARTOU BANG! (pravidla: ne Kulomet, Revolver s nožem, Vlaková loupež,
// Ironhorse ani odklonění Evanem) – volající se proto ptá jen u karty BANG!
// (`isBangCardPlay` / `!card.bangEffect`). Na sebe střílet smí vždycky.
function gtrPrivateShield(state, attackerIdx, targetIdx) {
    if (attackerIdx === targetIdx) return false;
    const t = state && state.players && state.players[targetIdx];
    return !!t && (t.hand || []).length === 0 && gtrCarOn(state, targetIdx, 'GTR_PRIVATE');
}

// Vězeňský vagon: „Nemají na tebe vliv karty Duel a Indiáni! zahrané jinými hráči."
// Duel na držitele nejde vyhlásit, Indiáni ho přeskočí (jako Apache Kida). Šíp
// (Ozbrojení) jede cestou Indiánů, ale je to jiná karta – ten ho nemíjí.
function gtrPrisonerShield(state, targetIdx, attackerIdx) {
    if (attackerIdx === targetIdx) return false;
    return gtrCarOn(state, targetIdx, 'GTR_PRISONER');
}

// ── Platba stanice (§2.8) ─────────────────────────────────────────────────────
// Jediný zdroj pravdy pro server (takeRailcar), klienta (okno „Vlak") i bota.
const GTR_HIGH_VALUES = ['10', 'J', 'Q', 'K', 'A'];
const GTR_SUIT_OF = { SPADES: '♠️', CLUBS: '♣️', DIAMONDS: '♦️', HEARTS: '♥️' };

// Zaplatí karta cenu `cost`? „Přesně ta karta": typ karty (BANG!, Vedle!, Pivo, Panika!,
// Cat Balou) – Calamity Janet smí zaměnit BANG! ↔ Vedle! (R8); Kaktus, K zemi!, Úhyb,
// zelené Vedle! ani Elena Fuente ne (mají jiný typ). Barva jde přes effSuit (Požehnání /
// Prokletí), hodnota zůstává vytištěná. Modrá = isBlueCard (i vagon, ne oranžová).
function gtrCardPays(state, idx, cost, card) {
    if (!card || card._placeholder) return false;
    const p = state && state.players && state.players[idx];
    const calamity = !!p && hasAbility(p, 'Calamity Janet');
    switch (cost) {
        case 'BANG': return card.type === 'Bang!' || (calamity && card.type === 'Vedle!');
        case 'MISSED': return card.type === 'Vedle!' || (calamity && card.type === 'Bang!');
        case 'BEER': return card.type === 'Pivo';
        case 'PANIC_CATBALOU': return card.type === 'Panika!' || card.type === 'Cat Balou';
        case 'SPADES': case 'CLUBS': case 'DIAMONDS': case 'HEARTS':
            return !!card.suit && effSuit(state, card) === GTR_SUIT_OF[cost];
        case 'HIGH': return card.value != null && GTR_HIGH_VALUES.includes(String(card.value));
        case 'LOW': {
            const n = parseInt(card.value, 10);
            return String(n) === String(card.value) && n >= 2 && n <= 9;
        }
        case 'BLUE': return isBlueCard(card);
        case 'TWO_ANY': return true;
        default: return false;
    }
}

// Čím může hráč platit: karty z ruky a karty ve hře (zbraň, modré, zelené, oranžové,
// vagony). Výchozí Colt (id -1) není karta; vybavení Zlaté horečky (`gear`) není karta
// ve hře. Skryté karty (klient vidí cizí ruku jako rub) nepočítá.
function gtrPaySources(state, idx) {
    const p = state && state.players && state.players[idx];
    if (!p) return [];
    const out = [];
    (p.hand || []).forEach(c => { if (c && !c._placeholder) out.push(c); });
    if (p.weapon && p.weapon.id !== -1 && p.weapon.id != null) out.push(p.weapon);
    (p.board || []).forEach(c => { if (c) out.push(c); });
    return out;
}

// Tombrock: „Uber si 1 život (nemůžeš takto ztratit svůj poslední)." Kdo život ztratit
// nemůže (duch Města duchů, stín, Duch), nezaplatí (podklad §2.17).
function gtrLifePayOk(state, idx) {
    const p = state && state.players && state.players[idx];
    return !!p && isInPlay(p) && p.health >= 2 && !p._ghost && !p._shadow && !isVosGhost(p);
}

// Kolik karet cena chce (Tombrock žádnou, Yooma dvě různé).
function gtrPayCount(cost) {
    return cost === 'LIFE' ? 0 : cost === 'TWO_ANY' ? 2 : 1;
}

// Je `payIds` (ID karet) platná platba ceny `cost`?
function gtrPayOk(state, idx, cost, payIds) {
    const ids = Array.isArray(payIds) ? payIds : [];
    if (cost === 'LIFE') return ids.length === 0 && gtrLifePayOk(state, idx);
    const need = gtrPayCount(cost);
    if (ids.length !== need || new Set(ids).size !== need) return false;
    const src = gtrPaySources(state, idx);
    return ids.every(id => {
        const c = src.find(x => x.id === id);
        return !!c && gtrCardPays(state, idx, cost, c);
    });
}

// Karty, kterými jde cenu zaplatit (pro okno a bota).
function gtrPayCandidates(state, idx, cost) {
    if (cost === 'LIFE') return [];
    return gtrPaySources(state, idx).filter(c => gtrCardPays(state, idx, cost, c));
}

// Dá se cena vůbec zaplatit?
function gtrCanPay(state, idx, cost) {
    if (cost === 'LIFE') return gtrLifePayOk(state, idx);
    return gtrPayCandidates(state, idx, cost).length >= gtrPayCount(cost);
}

// ── Braní vagonu (§2.8) ───────────────────────────────────────────────────────
// Kolik vagonů hráč v tomhle tahu vzal (`p._gtrTakes = { turn, n }`).
function gtrTakesThisTurn(state, p) {
    const t = p && p._gtrTakes;
    return (t && state && t.turn === state.turnId) ? (t.n || 0) : 0;
}

// Limit 1 vagon za tah. Benny Brawler: „Během svého tahu si můžeš vzít libovolný počet
// vagonů" – každý zaplatí, posun zdarma ale jen jednou (gtrFreeAdvanceOk).
function gtrTakeLimitOk(state, idx) {
    const p = state && state.players && state.players[idx];
    if (!p) return false;
    if (hasAbility(p, 'Benny Brawler')) return true;
    return gtrTakesThisTurn(state, p) < 1;
}

// Hráč na tahu ve fázi 2 – nebo na konečné, kde dostane šanci vzít vagon (fáze
// GTR_EOTL_TAKE, i když jeho tah teprve začal).
function gtrTurnOk(state, idx) {
    if (!gtrOn(state) || !state.gtrTrain || state.winner) return false;
    if (state.currentPlayerIndex !== idx) return false;
    if (state.phase !== 'PLAY' && !gtrEotlTakePhase(state, idx)) return false;
    const p = state.players && state.players[idx];
    return !!p && isInPlay(p);
}

// Čeká konečná na hráče `idx`, jestli si vezme vagon? (§2.9, krok „šance vzít vagon")
function gtrEotlTakePhase(state, idx) {
    const e = state && state.pendingGtrEotl;
    return !!e && state.phase === 'GTR_EOTL_TAKE' && e.playerIdx === idx;
}

// Má hráč na konečné šanci vzít vagon? Limit mu to musí dovolit a aspoň jeden vagon
// v dvojici se stanicí musí jít zaplatit (jinak se na něj nečeká). Lokomotiva stojí
// za poslední stanicí, takže posun zdarma tu nejde (gtrFreeAdvanceOk) a všechny tři
// vagony stojí pod stanicemi.
function gtrEotlChanceOk(state, idx) {
    const p = state && state.players && state.players[idx];
    if (!p || !isInPlay(p) || !state.gtrTrain || !gtrTakeLimitOk(state, idx)) return false;
    if (gtrSanchoOk(state, idx, null, false, true)) return true;
    return (state.gtrTrain.cars || []).some((c, i) => {
        const s = gtrTakeStation(state, i, false);
        const st = (state.gtrStations || [])[s];
        return s >= 0 && !!st && gtrCanPay(state, idx, st.cost);
    });
}

// Posun zdarma: „Jednou za tah můžeš posunout vlak o 1 stanici – pak MUSÍŠ vzít vagon"
// (proto jde jen spolu s braním, akce gtr_take je atomická).
function gtrFreeAdvanceOk(state, idx) {
    const p = state && state.players && state.players[idx];
    return !!p && !!state.gtrTrain && p._gtrFreeAdvTurn !== state.turnId && !gtrAtEnd(state);
}

// Pod kterou stanicí bude vagon `carIdx`, když se vlak (ne)posune zdarma.
function gtrTakeStation(state, carIdx, advance) {
    const t = state && state.gtrTrain;
    if (!t) return -1;
    return t.pos + (advance ? 1 : 0) - 1 - carIdx;
}

// Smí hráč teď vzít vagon `carIdx` (s posunem zdarma / bez)? Platbu jen „dá se zaplatit".
function gtrTakeOk(state, idx, carIdx, advance) {
    if (!gtrTurnOk(state, idx) || !gtrTakeLimitOk(state, idx)) return false;
    const t = state.gtrTrain;
    if (!Number.isInteger(carIdx) || carIdx < 0 || carIdx >= (t.cars || []).length) return false;
    if (advance && !gtrFreeAdvanceOk(state, idx)) return false;
    const s = gtrTakeStation(state, carIdx, advance);
    if (s < 0 || s >= gtrStationCount(state)) return false;
    const st = (state.gtrStations || [])[s];
    return !!st && gtrCanPay(state, idx, st.cost);
}

// Všechny vagony, které jde teď vzít: [{ carIdx, advance, station }].
function gtrTakeOptions(state, idx) {
    const out = [];
    if (!gtrTurnOk(state, idx) || !gtrTakeLimitOk(state, idx)) return out;
    [false, true].forEach(advance => {
        (state.gtrTrain.cars || []).forEach((c, carIdx) => {
            if (gtrTakeOk(state, idx, carIdx, advance)) {
                out.push({ carIdx, advance, station: gtrTakeStation(state, carIdx, advance) });
            }
        });
    });
    return out;
}

// Sancho: „Jednou za svůj tah si můžeš vzít 1 vagon dle své volby z vlaku zdarma."
// Libovolný vagon vlaku (i ještě čekající na trať, jako Vodojem), bez platby. Před ním
// smí posunout vlak zdarma; do limitu 1 vagon za tah se počítá (podklad §10). Na
// konečné (šance vzít vagon) taky – je to pořád jeho tah. `eotlAny` = jen „šlo by to"
// pro gtrEotlChanceOk (fáze GTR_EOTL_TAKE ještě nenastala).
function gtrSanchoOk(state, idx, carIdx, advance, eotlAny) {
    const p = state && state.players && state.players[idx];
    if (!p || !hasAbility(p, 'Sancho') || !state.gtrTrain) return false;
    if (p._gtrSanchoTurn === state.turnId) return false;
    if (!eotlAny && !gtrTurnOk(state, idx)) return false;
    if (!gtrTakeLimitOk(state, idx)) return false;
    if (advance && (gtrEotlTakePhase(state, idx) || !gtrFreeAdvanceOk(state, idx))) return false;
    const cars = state.gtrTrain.cars || [];
    if (carIdx == null) return cars.length > 0;
    return Number.isInteger(carIdx) && carIdx >= 0 && carIdx < cars.length;
}

// Všechny vagony, které jde teď vzít Sanchovou schopností: [{ carIdx, advance }].
function gtrSanchoOptions(state, idx) {
    const out = [];
    [false, true].forEach(advance => {
        ((state.gtrTrain && state.gtrTrain.cars) || []).forEach((c, carIdx) => {
            if (gtrSanchoOk(state, idx, carIdx, advance)) out.push({ carIdx, advance });
        });
    });
    return out;
}

// Shade O'Connor: čeká fáze GTR_SHADE na hráče `idx`? A smí odhodit kartu `cardId`
// (null = nechat být)?
function gtrShadePhase(state, idx) {
    const s = state && state.pendingGtrShade;
    return !!s && state.phase === 'GTR_SHADE' && s.playerIdx === idx;
}
function gtrShadeOk(state, idx, cardId) {
    if (!gtrShadePhase(state, idx)) return false;
    if (cardId == null) return true;
    const p = state.players[idx];
    return (p.hand || []).some(c => c && c.id === cardId);
}

// Evan Babbit: „Pokud jsi cílem karty BANG!, můžeš odhodit z ruky kartu stejné barvy
// a odklonit ji na jiného hráče ve vzdálenosti 1" – ne na toho, kdo BANG! zahrál
// (podklad §10). Karta BANG! = `vos.gtrBang` (playBang, jen KARTA BANG! – R13), barva
// obou karet přes effSuit. Odklání se v obraně (RESPOND), dokud nepadlo žádné Vedle!
// (a po Barelu, který nevyšel). Big Fifty mu schopnost vypíná.
function gtrEvanBang(state) {
    const pr = state && state.pendingResponse;
    return (pr && pr.vos && pr.vos.gtrBang) || null;
}
function gtrEvanCards(state, idx) {
    const b = gtrEvanBang(state);
    const p = state && state.players && state.players[idx];
    if (!b || !p) return [];
    const suit = effSuit(state, b);
    return (p.hand || []).filter(c => c && effSuit(state, c) === suit);
}
function gtrEvanTargets(state, idx) {
    const pr = state && state.pendingResponse;
    if (!pr) return [];
    return (state.players || []).map((q, j) => j).filter(j => {
        const q = state.players[j];
        if (j === idx || j === pr.originatorIdx || !isInPlay(q) || isVosGhost(q)) return false;
        return _gtrDistance(state, idx, j) <= 1;
    });
}
// `cardId == null` = jde vůbec odklonit (tlačítko, bot)?
function gtrEvanOk(state, idx, cardId, toIdx) {
    if (!gtrOn(state) || !state || state.phase !== 'RESPOND' || state.winner) return false;
    const pr = state.pendingResponse;
    if (!pr || pr.targetIdx !== idx || !gtrEvanBang(state)) return false;
    const p = state.players[idx];
    if (!p || !hasAbility(p, 'Evan Babbit') || _gtrMuted(p)) return false;
    if ((state.missesPlayed || 0) > 0 || (pr.partialMisses || []).length) return false;
    if ((pr.responded || []).includes(idx)) return false;
    const cards = gtrEvanCards(state, idx);
    const tg = gtrEvanTargets(state, idx);
    if (cardId == null) return cards.length > 0 && tg.length > 0;
    return cards.some(c => c.id === cardId) && tg.includes(toIdx);
}

// Sgt. Blaze: smí hráč `by` (na tahu) vyjmout z hromadného efektu hráče `idx`? Kohokoli
// ve hře, i sebe.
function gtrBlazePickOk(state, by, idx) {
    if (!gtrOn(state) || !Number.isInteger(idx)) return false;
    const p = state.players && state.players[by];
    const q = state.players && state.players[idx];
    return !!p && !!q && by === state.currentPlayerIndex && hasAbility(p, 'Sgt. Blaze') && isInPlay(q);
}
// Cílí karta na víc hráčů, takže z ní Sgt. Blaze smí někoho vyjmout? 'bad' = nepříjemný
// efekt, 'good' = příjemný, null = ne. Pytel peněz se řídí kopírovanou kartou. Šíp ne: víc
// cílů si hráč vybírá sám, takže není koho vyjímat. Ptá se klient i bot.
const GTR_BLAZE_KINDS = {
    'Kulomet': 'bad', 'Indiáni!': 'bad', 'Divoká banda': 'bad', 'Tornádo': 'bad', 'Poker': 'bad',
    'Nejhledanější': 'bad', 'Salon': 'good', 'Hokynářství': 'good',
};
function gtrBlazeKind(state, card) {
    if (!card) return null;
    if (card.effect === 'GTR_MONEY_BAG') {
        const spec = gtrBagSpec(state);
        return (spec && !spec.aim && GTR_BLAZE_KINDS[spec.type]) || null;
    }
    if (GTR_BLAZE_KINDS[card.type]) return GTR_BLAZE_KINDS[card.type];
    return card.discardExtra === 'brawl' || card.effect === 'GTR_CIRCUS' || card.range === 'mass' ? 'bad' : null;
}
// Čeká konečná na volbu Sgt. Blaze (fáze GTR_BLAZE)?
function gtrBlazePhase(state, idx) {
    const e = state && state.pendingGtrEotl;
    return !!e && state.phase === 'GTR_BLAZE' && e.playerIdx === idx;
}

// Zippy Roy: „Jednou za svůj tah můžeš posunout vlak o 1 stanici" – jen posun, vagon tím
// nezíská. Ve fázi 2 (jako karty, které hýbou vlakem), ne když lokomotiva stojí na
// konečné (to se nestává mimo krokovač konečné, ale pojistka nic nestojí).
function gtrZippyOk(state, idx) {
    const p = state && state.players && state.players[idx];
    if (!p || !hasAbility(p, 'Zippy Roy') || !gtrOn(state) || !state.gtrTrain || state.winner) return false;
    if (state.phase !== 'PLAY' || state.currentPlayerIndex !== idx || !isInPlay(p)) return false;
    return p._gtrZippyTurn !== state.turnId && !gtrAtEnd(state);
}

// Vodojem: „Získáváš 1 libovolný vagon z vlaku zdarma." Libovolný = i čekající vlevo
// od trati, bez platby, bez posunu a do limitu 1 vagonu za tah se nepočítá (§2.8).
// Karta se hraje ve fázi PLAY hráče na tahu (playCard).
function gtrWaterOk(state, idx, carIdx) {
    if (!gtrOn(state) || !state.gtrTrain || state.winner) return false;
    if (state.phase !== 'PLAY' || state.currentPlayerIndex !== idx) return false;
    const p = state.players && state.players[idx];
    if (!p || !isInPlay(p)) return false;
    const cars = state.gtrTrain.cars || [];
    if (carIdx == null) return cars.length > 0;
    return Number.isInteger(carIdx) && carIdx >= 0 && carIdx < cars.length;
}

// Plnou parou vpřed: kolikrát proběhne efekt lokomotivy (volba se posílá se zahráním,
// R16): 'cancel' = vůbec, jinak dvakrát.
function gtrFullSteamTimes(choice) {
    return choice === 'cancel' ? 0 : 2;
}

// Smí vagon `car` ležet před hráčem `i`, když ho tam dává hráč `idx`? Hráč, který dává,
// je ve hře i jako duch Města duchů (0 životů, hraje svůj tah), ostatní jen natrvalo
// (živí a Duchové). Vagon duchů jde i na VYŘAZENÉHO – vrací ho do hry s nulou životů
// (podklad §11: „dokonce i kdyby již byl vyřazen ze hry") –, ale nikdy na šerifa.
function gtrCarSeatOk(state, idx, i, car) {
    const p = state && state.players && state.players[i];
    if (!p) return false;
    if (car && car.notSheriff && p.role === 'Sheriff') return false;
    if (i === idx ? isInPlay(p) : staysInPlay(p)) return true;
    return !!car && car.effect === 'GTR_GHOST_CAR';
}

// Před koho jde vagon vyložit. Plošinový vůz a Vagon duchů „lze zahrát na kohokoli"
// (Vagon duchů kromě šerifa, i na vyřazeného), ostatní jen před sebe.
function gtrPlaceTargets(state, idx, car) {
    if (!car || !car.placeAny) return [idx];
    const out = [];
    (state.players || []).forEach((p, i) => { if (gtrCarSeatOk(state, idx, i, car)) out.push(i); });
    return out;
}

// Šerif, který Vagon duchů získal (Vulture Sam, Panika, Osobní vůz, Pat Brennan), ho
// musí vyložit před jiného hráče (podklad §11). Fáze GTR_GHOST_GIVE, vagon čeká
// v `pendingGtrGhost = { playerIdx, card }` (veřejný – leží lícem nahoru).
function gtrGhostGivePhase(state, idx) {
    const g = state && state.pendingGtrGhost;
    return !!g && state.phase === 'GTR_GHOST_GIVE' && g.playerIdx === idx;
}
function gtrGhostGiveOk(state, idx, toIdx) {
    if (!gtrGhostGivePhase(state, idx)) return false;
    return Number.isInteger(toIdx) && toIdx !== idx &&
        gtrCarSeatOk(state, idx, toIdx, state.pendingGtrGhost.card);
}

// ── Použití vagonů (§2.10, fáze V3) ──────────────────────────────────────────
// Vagony „odhoď" se používají ve vlastním tahu ve fázi PLAY, i v tahu, kdy je hráč
// získal (R11). Cesta je STEJNÁ jako u zelených karet Dodge City: klik na kartu na
// stole → `activate_green_card` → activateGreenCard předá vagon `gtrUseCar`. Míření,
// výběr karty soupeře i animace (panic_sequence / catbalou_sequence) jsou tytéž.
// `target` = { targetIdx, area, boardIdx, gtr, gtrPay }: `gtr` = režim Zavazadlového
// vozu ('bang' | 'panic' | 'catbalou'), `gtrPay` = karta, kterou Spací vůz odhazuje.
const GTR_BAGGAGE_MODES = ['bang', 'panic', 'catbalou'];

// Hráč na tahu ve fázi 2 (vagon ze stolu). Fistful – Právo západu řeší server.
function gtrPlayTurnOk(state, idx) {
    if (!gtrOn(state) || !state.gtrTrain || state.winner) return false;
    if (state.phase !== 'PLAY' || state.currentPlayerIndex !== idx) return false;
    const p = state.players && state.players[idx];
    return !!p && isInPlay(p);
}

// Má hráč nějakou kartu (ruka, zbraň, stůl)? `exceptId` = karta, která se právě
// odhazuje a cílem být nemůže.
function gtrHasAnyCard(p, exceptId = null) {
    if (!p) return false;
    return (p.hand || []).length > 0 || (p.weapon && p.weapon.id !== -1 && p.weapon.id != null) ||
        (p.board || []).some(c => c && c.id !== exceptId);
}

// Modré karty ve hře (zbraň + stůl, i vagony) a v ruce – kromě `exceptId`. Ptá se
// Služební vůz („jednu svou modrou kartu nebo kartu svého vagonu, kromě této") a Spací
// vůz. Zbraň je modrá karta (Volcanic, Schofield…), oranžová Nebezpečná ne.
function gtrBlueSources(state, idx, exceptId) {
    const p = state && state.players && state.players[idx];
    if (!p) return [];
    const out = [];
    if (p.weapon && p.weapon.id !== -1 && p.weapon.id != null && isBlueCard(p.weapon)) out.push(p.weapon);
    (p.board || []).forEach(c => { if (c && c.id !== exceptId && isBlueCard(c)) out.push(c); });
    // Karta neříká odkud: „odhoď jinou modrou kartu nebo vagon" – platí i modrá z ruky.
    (p.hand || []).forEach(c => { if (c && !c._placeholder && isBlueCard(c)) out.push(c); });
    return out;
}

// Karta, na kterou se cílí (`area` / `boardIdx`), u hráče `t`.
function gtrPickedCard(t, area, boardIdx) {
    if (!t) return null;
    if (area === 'hand') return (t.hand || []).length ? { hidden: true } : null;
    if (area === 'weapon') return (t.weapon && t.weapon.id !== -1 && t.weapon.id != null) ? t.weapon : null;
    if (area === 'board') return (t.board || [])[boardIdx] || null;
    return null;
}

// Výběr karty u cíle pro „vezmi / odhoď kartu": cíl ve hře, karta existuje, u sebe
// jen karty ve hře (ne z ruky) a nikdy právě odhazovaný vagon.
function gtrPickOk(state, idx, target, car) {
    if (!target || !Number.isInteger(target.targetIdx)) return false;
    const t = state.players[target.targetIdx];
    if (!t || !isInPlay(t)) return false;
    if (target.targetIdx === idx && target.area === 'hand') return false;
    const c = gtrPickedCard(t, target.area, target.boardIdx);
    return !!c && c !== car && c.id !== car.id;
}

// Je ve hře vagon, který může Vagon s uhlím odhodit (kromě něj samotného)?
function gtrCoalTargets(state, exceptId) {
    const out = [];
    (state.players || []).forEach((p, i) => {
        if (!isInPlay(p)) return;
        (p.board || []).forEach((c, b) => {
            if (c && c.railcar && c.id !== exceptId) out.push({ targetIdx: i, area: 'board', boardIdx: b });
        });
    });
    return out;
}

// Smí hráč TEĎ použít vagon `car` ze svého stolu (s cílem `target`)? Bez `target`
// odpovídá „jde ho vůbec nějak použít" (klient podle toho kartu rozsvítí).
function gtrUseOk(state, idx, car, target = null) {
    if (!car || !car.railcar || !gtrPlayTurnOk(state, idx)) return false;
    const p = state.players[idx];
    if (!(p.board || []).some(c => c && c.id === car.id)) return false;
    if (!gtrBoardLive(state, idx)) return false;
    const has = target && Number.isInteger(target.targetIdx);
    switch (car.effect) {
        case 'GTR_BAGGAGE': {
            if (!has) return true;
            const mode = target.gtr || 'bang';
            if (!GTR_BAGGAGE_MODES.includes(mode)) return false;
            const ti = target.targetIdx;
            const t = state.players[ti];
            if (!t || !isInPlay(t)) return false;
            // „Toto se považuje za použití karty BANG!" – dostřel zbraně, na sebe smí
            // (jako zelený Pepperbox). Limit karet BANG! nečerpá.
            if (mode === 'bang') return ti === idx ? !isVosGhost(t) : _gtrCanHit(state, idx, ti);
            if (!gtrPickOk(state, idx, target, car)) return false;
            // Panika se vzdáleností 1 („považuje se za použití karty Panika!").
            if (mode === 'panic' && ti !== idx) return _gtrDistance(state, idx, ti) <= 1;
            return true;
        }
        case 'GTR_SLEEPER': {
            // Ve vlastním tahu: jednou za tah jiná modrá karta / vagon jako BANG! navíc.
            if (p._gtrSleeperTurn === state.turnId) return false;
            const src = gtrBlueSources(state, idx, car.id);
            if (!src.length) return false;
            if (!has) return true;
            if (!src.some(c => c.id === target.gtrPay)) return false;
            const ti = target.targetIdx;
            const t = state.players[ti];
            if (!t || !isInPlay(t)) return false;
            return ti === idx ? !isVosGhost(t) : _gtrCanHit(state, idx, ti);
        }
        case 'GTR_PASSENGER':
            // „Vezmi si 1 kartu od libovolného hráče" – bez vzdálenosti, i od sebe (rozhodl
            // uživatel, český art), u sebe jen kartu ve hře.
            if (!has) return (state.players || []).some((q, i) => isInPlay(q) &&
                (i === idx ? ((q.weapon && q.weapon.id !== -1) || (q.board || []).some(c => c.id !== car.id)) : gtrHasAnyCard(q)));
            return gtrPickOk(state, idx, target, car);
        case 'GTR_COAL': {
            // Líznutí jde vždycky; vagon odhodit jen, když nějaký ve hře leží.
            const tg = gtrCoalTargets(state, car.id);
            if (!has) return true;
            if (!tg.length) return false;
            return tg.some(x => x.targetIdx === target.targetIdx && x.boardIdx === target.boardIdx) &&
                target.area === 'board';
        }
        case 'GTR_CATTLE': {
            const pile = (state.deck && state.deck.discardPile) || [];
            return pile.length > 0;
        }
        case 'GTR_EXPRESS':
            // „Po dodatečném tahu nemůžete získat žádný další tah navíc."
            return !state._gtrExpressDone;
        case 'GTR_LOUNGE':
            return ((state.deck && state.deck.railcars) || []).length > 0;
        case 'GTR_CIRCUS':
        case 'GTR_MAIL':
            return true;
        default:
            return false;
    }
}

// Jak se klikne na vagon ve vlastním tahu (klient): 'SHOOT' (Zavazadlový jako BANG!,
// Spací vůz po výběru karty), 'STEAL' (Osobní), 'COAL' (Vagon s uhlím s cílem),
// 'SELF' (potvrzení klikem na odhoz), nebo null.
function gtrUseKind(state, idx, car) {
    if (!gtrUseOk(state, idx, car)) return null;
    switch (car.effect) {
        case 'GTR_BAGGAGE': return 'BAGGAGE';
        case 'GTR_SLEEPER': return 'SLEEPER';
        case 'GTR_PASSENGER': return 'STEAL';
        case 'GTR_COAL': return gtrCoalTargets(state, car.id).length ? 'COAL' : 'SELF';
        default: return 'SELF';
    }
}

// Jakou „zelenou" aktivaci použití vagonu napodobuje – podle toho server vybere animaci
// (activate_green_card: 'steal_any' = panic_sequence, 'discard_any' = catbalou_sequence).
function gtrGreenActivate(car, target) {
    if (!car || !target || !Number.isInteger(target.targetIdx)) return null;
    if (car.effect === 'GTR_PASSENGER') return 'steal_any';
    if (car.effect === 'GTR_COAL') return 'discard_any';
    if (car.effect === 'GTR_BAGGAGE') {
        const m = target.gtr || 'bang';
        return m === 'panic' ? 'steal_any' : m === 'catbalou' ? 'discard_any' : null;
    }
    return null;
}

// Kolik karet si hráč použitím vagonu lízne (Fistful – Právo západu: karta navíc v ruce).
function gtrUseDraws(car) {
    if (!car) return 0;
    return car.effect === 'GTR_MAIL' ? 3 : (car.effect === 'GTR_COAL' || car.effect === 'GTR_PASSENGER' ||
        car.effect === 'GTR_CATTLE') ? 1 : 0;
}

// ── Vagony jako reakce (§2.10) ───────────────────────────────────────────────
// Obrana (fáze RESPOND) vagonem: [{ payId, via }] – `payId` = odhozená karta, `via` =
// vagon, jehož efekt se použil. Zavazadlový vůz odhazuje sám sebe (jako Vedle! i jako
// BANG! v Duelu / proti Indiánům – české pravidlo), Služební vůz jinou modrou kartu
// jako Vedle! (bez omezení počtu), Spací vůz jinou modrou kartu jako BANG! (jednou za
// tah). Laso, Belle Star a Big Fifty vagony vypínají; nezrušitelný výstřel (Colorado
// Bill) nejde zrušit ničím.
// Obrana jako Vedle! bez ohledu na fázi – ptá se i Ruská ruleta (rouletteHasCard
// v core/playability.js, kde se odhazuje karta s účinkem Vedle!).
function gtrMissOptions(state, idx) {
    const p = state && state.players && state.players[idx];
    if (!gtrOn(state) || !state.gtrTrain || !p || !gtrBoardLive(state, idx) || _gtrMuted(p)) return [];
    const out = [];
    const bag = gtrCarOf(p, 'GTR_BAGGAGE');
    if (bag) out.push({ payId: bag.id, via: bag.id });
    const cab = gtrCarOf(p, 'GTR_CABOOSE');
    if (cab) gtrBlueSources(state, idx, cab.id).forEach(c => {
        if (!out.some(o => o.payId === c.id)) out.push({ payId: c.id, via: cab.id });
    });
    return out;
}
function gtrReactOptions(state, idx) {
    const out = [];
    if (!gtrOn(state) || !state.gtrTrain) return out;
    if (state.phase === 'ROULETTE_DISCARD') {
        return state.pendingRoulette && state.pendingRoulette.playerIdx === idx ? gtrMissOptions(state, idx) : out;
    }
    const pr = state.pendingResponse;
    if (state.phase !== 'RESPOND' || !pr || !pr.active || pr.targetIdx !== idx) return out;
    const p = state.players && state.players[idx];
    if (!p || !gtrBoardLive(state, idx) || _gtrMuted(p) || _gtrUnavoidable(state)) return out;
    const req = pr.requiredCard;
    const isMiss = req === 'Vedle!', isBang = req === 'Bang!';
    if (!isMiss && !isBang) return out;
    if (isMiss) return gtrMissOptions(state, idx);
    const bag = gtrCarOf(p, 'GTR_BAGGAGE');
    if (bag) out.push({ payId: bag.id, via: bag.id });
    {
        const sl = gtrCarOf(p, 'GTR_SLEEPER');
        if (sl && p._gtrSleeperTurn !== state.turnId) {
            gtrBlueSources(state, idx, sl.id).forEach(c => out.push({ payId: c.id, via: sl.id }));
        }
    }
    return out;
}

// Je obrana kartou `payId` (efektem vagonu `via`, u Zavazadlového chybí) platná?
function gtrReactOk(state, idx, payId, via) {
    const v = via == null ? payId : via;
    return gtrReactOptions(state, idx).some(o => o.payId === payId && o.via === v);
}

// ── Hrací karty (V5) ─────────────────────────────────────────────────────────
// Dragoon (zbraň, dostřel 2): „Ve svém tahu můžeš zahrát 1 kartu BANG! navíc." O kolik
// zvedá limit karet BANG! (0/1) – vzor Bandalíru (adBandolierExtra), jen bez platby.
// Zbraň je karta ve hře, takže ji Laso vypíná; Belle Star jen cizí karty v SVÉM tahu,
// Dragoon ale platí jen v tahu majitele.
function gtrDragoonExtra(state, p) {
    if (!gtrOn(state) || !p || !p.weapon || p.weapon.effect !== 'GTR_DRAGOON') return 0;
    return boardDeadFor(state) ? 0 : 1;
}

// Čím si hráč `idx` na konci svého tahu líže (štítek na kartu): Pokladna („Na konci svého
// tahu si dober 1 kartu") a Jimmy Texas (totéž jako schopnost) – obojí se sčítá.
// Pokladnu vypíná Laso / Belle Star, Jimmyho jen to, co vypíná schopnosti (hasAbility).
function gtrEndDrawSources(state, idx) {
    const p = state && state.players && state.players[idx];
    if (!gtrOn(state) || !p) return [];
    const out = [];
    const box = (p.board || []).some(c => c && c.effect === 'GTR_STRONGBOX');
    if (box && gtrBoardLive(state, idx)) out.push('Pokladna');
    if (hasAbility(p, 'Jimmy Texas')) out.push('Jimmy Texas');
    return out;
}

// Kolik karet si hráč `idx` lízne na konci svého tahu.
function gtrEndDrawCount(state, idx) {
    return gtrEndDrawSources(state, idx).length;
}

// Revolver s nožem: „Sejmi: Pokud otočíš J, Q, K nebo A, vezmi si Revolver s nožem zpět
// do ruky." Hodnota je vytištěná (Požehnání / Prokletí mění jen barvu).
function gtrKnifeBack(card) {
    return !!card && ['J', 'Q', 'K', 'A'].includes(String(card.value));
}

// Kaktus: „Vedle! Sejmi: ♥♦ = +1 život." Barva přes effSuit.
function gtrCactusHeals(state, card) {
    const s = card ? effSuit(state, card) : null;
    return s === '♥️' || s === '♦️';
}

// Revolver s nožem se míří jako BANG! (dostřel zbraně), do limitu karet BANG! se
// počítá, ale kartou BANG! není (R13 – Soukromý vagon, Slab, Kazatel). Na sebe ne
// (karta „cíl v dostřelu"), na Ducha ne (život ztratit nemůže).
function gtrKnifeTargetOk(state, idx, ti) {
    const t = state && state.players && state.players[ti];
    if (!t || ti === idx || !isInPlay(t) || isVosGhost(t)) return false;
    return _gtrCanHit(state, idx, ti);
}

// Vlaková loupež: „Počítá se do limitu 1 karty BANG! za tah. Hráč, který je cílem této
// karty, se musí za každou svou kartu ve hře rozhodnout: buď ji odhodí, nebo se stane
// cílem efektu BANG!" Cíl kdokoli jiný ve hře (bez vzdálenosti). Kartou BANG! není (R13).
function gtrRobberyTargetOk(state, idx, ti) {
    const t = state && state.players && state.players[ti];
    return !!t && ti !== idx && isInPlay(t);
}

// Karty ve hře, o kterých se při Vlakové loupeži rozhoduje (zbraň, stůl i vagony;
// vybavení Zlaté horečky kartou ve hře není). `skip` = ID karet, o kterých už rozhodl.
function gtrRobberyCards(p, skip = []) {
    if (!p) return [];
    const out = [];
    if (p.weapon && p.weapon.id !== -1 && p.weapon.id != null) out.push(p.weapon);
    (p.board || []).forEach(c => { if (c) out.push(c); });
    return out.filter(c => !skip.includes(c.id));
}

// ── Zuřivá Doroty, Lee Van Kliff a Pytel peněz (R13, vzor AD_KINDS) ──────────
// Co smí Doroty poručit, co Lee Van Kliff zopakovat a co Pytel peněz zkopírovat.
// Plnou parou vpřed a Vodojem ne: efekt závisí na stavu vlaku, který poručený neovládá
// (R13). Výhybka zatím ne (volba dvou karet nemá v poručení ani v opakování kanál –
// odchylka od R13, plán §4 V5). Reakce se ve svém tahu nehrají vůbec.
// `bag` = co smí zkopírovat Pytel peněz, když to LVK zopakovat nesmí: karta říká prostě
// „zkopíruj efekt hnědé karty", takže platí i na ty, které se u Van Kliffa vyřadily.
const GTR_KINDS = {
    'Dragoon':           { dorothy: true,  lvk: false, why: 'zbraň – poručený ji vyloží' },
    'Pokladna':          { dorothy: true,  lvk: false, why: 'modrá – poručený ji vyloží' },
    'Mapa':              { dorothy: true,  lvk: false, why: 'modrá – poručený ji vyloží' },
    'Odškodnění':        { dorothy: true,  lvk: false, why: 'modrá – poručený ji vyloží' },
    'Vlaková loupež':    { dorothy: true,  lvk: true,  why: 'cíl kdokoli jiný ve hře (gtrRobberyTargetOk)' },
    'Nejhledanější':     { dorothy: true,  lvk: true,  why: 'bez cíle – sejme každý' },
    'Příští stanice':    { dorothy: true,  lvk: true,  why: 'lízni 1 a posuň vlak' },
    'Revolver s nožem':  { dorothy: true,  lvk: false, bag: true, why: 'míří se jako BANG!; LVK opakuje jen karty BANG!, tohle není' },
    'Výhybka':           { dorothy: false, lvk: false, bag: true, why: 'volba dvou karet ve hře – v poručení ani opakování zatím není kanál' },
    'Plnou parou vpřed': { dorothy: false, lvk: false, bag: true, why: 'efekt závisí na stavu vlaku (R13)' },
    'Vodojem':           { dorothy: false, lvk: false, bag: true, why: 'efekt závisí na stavu vlaku (R13)' },
    'Pytel peněz':       { dorothy: false, lvk: false, why: 'kopie kopie – vrchní kartu odhozu poroučející nevybírá' },
    'Kaktus':            { dorothy: false, lvk: false, why: 'hraje se jen jako reakce' },
    'K zemi!':           { dorothy: false, lvk: false, why: 'hraje se jen jako reakce' },
};
function _gtrKind(card) {
    if (!card || card.exp !== 'vlakova_loupez' || card.railcar) return null;
    return GTR_KINDS[card.name] || { dorothy: false, lvk: false };   // neznámý druh: radši ne
}
function gtrDorothyOk(card) { const k = _gtrKind(card); return k ? k.dorothy : true; }
function gtrRepeatOk(card) { const k = _gtrKind(card); return k ? k.lvk : true; }
function gtrBagKindOk(card) { const k = _gtrKind(card); return k ? !!(k.lvk || k.bag) : true; }

// Pytel peněz: „Pokud má vrchní karta na odhazovací hromádce hnědý okraj, zkopíruj její
// efekt." Deskriptor efektu je týž, jaký by si zapamatoval Lee Van Kliff
// (`_brownRepeatSpec` v logic/wildWest.js – shodu hlídá test), takže efekt jede cestou
// `_repeatBrownEffect`. Karta BANG! (a karta s bang-efektem) se kopíruje jako výstřel,
// „odhoď další kartu" (Dodge City) jako její efekt bez ceny. Pytel navrchu (sám sebe)
// ani karty, které tabulky nepouští (VOS_KINDS / AD_KINDS / GTR_KINDS), ne.
function _gtrCT() { return typeof CardType !== 'undefined' ? CardType : require('../logic/entities.js').CardType; }
function _gtrOtherRepeatOk(card) {
    const vos = typeof vosRepeatOk === 'function' ? vosRepeatOk : require('./valley.js').vosRepeatOk;
    const ad = typeof adRepeatOk === 'function' ? adRepeatOk : require('./armed.js').adRepeatOk;
    return vos(card) && ad(card);
}
const GTR_SPEC_AIM = { AD_ARROW: 'arrow', AD_SQUAW: 'squaw', DUEL: 'duel', PANIC: 'panic', CAT_BALOU: 'catbalou' };
const GTR_SPEC_KEYS = ['AD_CARAVAN', 'AD_RELOAD', 'AD_NIP', 'AD_RUST', 'AD_ARROW', 'AD_SQUAW', 'BEER', 'LAST_CALL',
    'BANDIDOS', 'TORNADO', 'POKER', 'SALOON', 'STORE', 'STAGECOACH', 'WELLS_FARGO', 'INDIANS', 'GATLING',
    'DUEL', 'PANIC', 'CAT_BALOU'];
const GTR_SPEC_OWN = { GTR_TRAIN_ROBBERY: { effect: 'GTR_ROBBERY', aim: 'robbery' },
                       GTR_MOST_WANTED: { effect: 'GTR_WANTED', aim: null },
                       GTR_NEXT_STOP: { effect: 'GTR_NEXT_STOP', aim: null },
                       GTR_KNIFE_REVOLVER: { effect: 'GTR_KNIFE', aim: 'knife' },
                       GTR_FULL_STEAM: { effect: 'GTR_FULL_STEAM', aim: null },
                       GTR_WATER_TOWER: { effect: 'GTR_WATER', aim: null },
                       GTR_SWITCH: { effect: 'GTR_SWITCH', aim: null } };
const GTR_DE_SPEC = { bang_any: { effect: 'bang_any', aim: 'shoot', range: 'any' }, heal_any: { effect: 'heal_any', aim: 'heal' },
                      heal_self_2: { effect: 'heal_self_2', aim: null }, steal_any: { effect: 'steal_any', aim: 'steal' },
                      brawl: { effect: 'brawl', aim: null } };
// Deskriptor efektu hnědé karty `card` (bez paměťových polí), nebo null.
function gtrCardSpec(card) {
    if (!card || card._placeholder) return null;
    const cbr = typeof isBrownCard === 'function' ? isBrownCard : require('./cardRules.js').isBrownCard;
    if (!cbr(card)) return null;
    if (card.discardExtra) return GTR_DE_SPEC[card.discardExtra] ? { ...GTR_DE_SPEC[card.discardExtra] } : null;
    if (card.bangEffect) return { effect: 'BANG_EFFECT', aim: 'shoot', range: card.range != null ? card.range : null };
    const CT = _gtrCT();
    if (card.type === CT.BANG) return { effect: 'BANG', aim: 'shoot', range: null };
    if (!_gtrOtherRepeatOk(card) || !gtrBagKindOk(card)) return null;
    for (const k of Object.keys(GTR_SPEC_OWN)) if (card.type === CT[k]) return { ...GTR_SPEC_OWN[k] };
    for (const k of GTR_SPEC_KEYS) if (card.type === CT[k]) return { effect: k, aim: GTR_SPEC_AIM[k] || null };
    return null;
}
function gtrBagSpec(state) {
    const pile = (state && state.deck && state.deck.discardPile) || [];
    const top = pile[pile.length - 1];
    if (!top || top.effect === 'GTR_MONEY_BAG') return null;
    const spec = gtrCardSpec(top);
    return spec ? { ...spec, name: top.name, type: top.type } : null;
}
// Kopie, která se počítá do limitu karet BANG! (kopie karty BANG! / bang-efektu /
// Vlakové loupeže). Springfield (bang_any) ne – není to zahraná karta BANG!.
function gtrBagCountsBang(spec) {
    return !!spec && (spec.effect === 'BANG' || spec.effect === 'BANG_EFFECT' || spec.effect === 'GTR_ROBBERY' ||
        spec.effect === 'GTR_KNIFE');
}

// Výhybka: „Vyměň 1 svou kartu ve hře za jinou kartu ve hře." Cizí karta před kýmkoli
// jiným ve hře (bez vzdálenosti, ne ve vlaku). Zbraň jde do slotu zbraně a vlastní starou
// zbraň příjemce odhodí; dvě karty stejného jména (2 Barely) mít nesmí; šerif nezíská
// Vězení ani vagon „ne šerifovi" (Vagon duchů). Výsledek posuzuje `_gtrSwapSide`.
function gtrSwitchCards(p) {
    return gtrRobberyCards(p);
}
function _gtrIsWeapon(c) { return !!c && c.type === 'Zbraň'; }
// Smí hráč `p` (sedadlo `i`) odevzdat kartu `out` a dostat kartu `inc`?
function _gtrSwapSide(state, i, out, inc) {
    const p = state.players[i];
    if (p.role === 'Sheriff' && (inc.type === 'Vězení' || (inc.railcar && inc.notSheriff))) return false;
    if (_gtrIsWeapon(inc)) return true;   // jde do slotu zbraně (stará se odhodí)
    return !(p.board || []).some(c => c && c.id !== out.id && c.name === inc.name);
}
function gtrSwitchOk(state, idx, mineId, ti, theirsId) {
    if (!gtrOn(state)) return false;
    const me = state.players && state.players[idx];
    const t = state.players && state.players[ti];
    if (!me || !t || ti === idx || !isInPlay(me) || !isInPlay(t)) return false;
    const mine = gtrSwitchCards(me).find(c => c.id === mineId);
    const theirs = gtrSwitchCards(t).find(c => c.id === theirsId);
    if (!mine || !theirs) return false;
    return _gtrSwapSide(state, idx, mine, theirs) && _gtrSwapSide(state, ti, theirs, mine);
}
// Je vůbec nějaká platná výměna? (hratelnost karty; seznam dvojic pro bota)
function gtrSwitchPairs(state, idx) {
    const out = [];
    const me = state && state.players && state.players[idx];
    if (!me) return out;
    gtrSwitchCards(me).forEach(m => (state.players || []).forEach((t, ti) => {
        if (ti === idx) return;
        gtrSwitchCards(t).forEach(c => { if (gtrSwitchOk(state, idx, m.id, ti, c.id)) out.push({ mineId: m.id, ti, theirsId: c.id }); });
    }));
    return out;
}

// Mapa: „Než si ve svém tahu dobereš karty, podívej se na vrchní 2 karty z balíčku;
// jednu z nich můžeš odhodit." Fáze GTR_MAP (`pendingGtrMap = { playerIdx, cards }`,
// karty zná jen majitel – redakce), akce gtr_map { discardId } (null = nic neodhodí).
function gtrMapOn(state, idx) {
    const p = state && state.players && state.players[idx];
    return gtrOn(state) && !!p && (p.board || []).some(c => c && c.effect === 'GTR_MAP') && gtrBoardLive(state, idx);
}
function gtrMapPhase(state, idx) {
    const m = state && state.pendingGtrMap;
    return !!m && state.phase === 'GTR_MAP' && m.playerIdx === idx;
}
function gtrMapOk(state, idx, discardId) {
    if (!gtrMapPhase(state, idx)) return false;
    return discardId == null || (state.pendingGtrMap.cards || []).some(c => c && c.id === discardId);
}

// Odškodnění: „Kdykoli tě nějaký jiný hráč donutí odhodit nebo ti vezme jinou kartu než
// tuto, dober si 1 kartu." Platí jako každá karta ve hře (Laso, Belle Star ji vypínají).
function gtrRefundOn(state, idx) {
    const p = state && state.players && state.players[idx];
    return gtrOn(state) && !!p && isInPlay(p) &&
        (p.board || []).some(c => c && c.effect === 'GTR_REFUND') && gtrBoardLive(state, idx);
}

// Fáze GTR_ROBBERY: cíl Vlakové loupeže rozhoduje o kartě (`pendingGtrRobbery =
// { playerIdx, byIdx, cardId, done }`) – akce gtr_robbery { cardId, bang }.
function gtrRobberyPhase(state, idx) {
    const r = state && state.pendingGtrRobbery;
    return !!r && state.phase === 'GTR_ROBBERY' && r.playerIdx === idx;
}
function gtrRobberyOk(state, idx, cardId) {
    if (!gtrRobberyPhase(state, idx)) return false;
    const r = state.pendingGtrRobbery;
    return gtrRobberyCards(state.players[idx], r.done || []).some(c => c.id === cardId);
}

// ── Fáze vagonů (Dobytčák, Poštovní a Salonní vůz) ────────────────────────────
// Dobytčák: „Podívej se na vrchní 3 karty z hromádky odhozených karet a jednu z nich si
// vezmi do ruky." Karty leží v odhozu (veřejné), `pendingGtrCattle.cards` jsou jejich ID.
function gtrCattlePhase(state, idx) {
    const c = state && state.pendingGtrCattle;
    return !!c && state.phase === 'GTR_CATTLE' && c.playerIdx === idx;
}

// Poštovní vůz: „Dober si 3 karty a 1 z nich dej hráči podle své volby." Komu: jinému
// hráči ve hře (dát kartu sám sobě nic nedělá).
function gtrMailPhase(state, idx) {
    const m = state && state.pendingGtrMail;
    return !!m && state.phase === 'GTR_MAIL' && m.playerIdx === idx;
}
function gtrMailOk(state, idx, cardId, toIdx) {
    if (!gtrMailPhase(state, idx)) return false;
    const m = state.pendingGtrMail;
    if (!(m.cards || []).includes(cardId)) return false;
    const p = state.players[idx];
    if (!(p.hand || []).some(c => c && c.id === cardId)) return false;
    return toIdx !== idx && Number.isInteger(toIdx) && isInPlay(state.players[toIdx]);
}

// Salonní vůz: „Dober si 2 karty vagonů. Jednu z nich vylož před sebe a druhou před
// jiného hráče." Šerif si Vagon duchů nechat nesmí a před šerifa nejde (podklad §11).
// `keepId` = vagon pro sebe, `toIdx` = komu druhý. Když se líznul jen jeden vagon,
// patří hráči (u šerifa s Vagonem duchů jinému – `toIdx`).
function gtrLoungePhase(state, idx) {
    const l = state && state.pendingGtrLounge;
    return !!l && state.phase === 'GTR_LOUNGE' && l.playerIdx === idx;
}
function gtrLoungeOk(state, idx, keepId, toIdx) {
    if (!gtrLoungePhase(state, idx)) return false;
    const cars = state.pendingGtrLounge.cars || [];
    const me = state.players[idx];
    // Sám sobě: stačí `isInPlay` – duch Města duchů (0 životů) hraje svůj tah a Salonní
    // vůz použít smí; bez toho by neměl žádnou platnou volbu a hra by se zasekla.
    const okFor = (car, i) => i != null && gtrCarSeatOk(state, idx, i, car);
    const otherOk = (car) => Number.isInteger(toIdx) && toIdx !== idx && okFor(car, toIdx);
    if (cars.length === 1) {
        const car = cars[0];
        if (car.notSheriff && me.role === 'Sheriff') return otherOk(car);
        return keepId === car.id;
    }
    const keep = cars.find(c => c.id === keepId);
    const other = cars.find(c => c.id !== keepId);
    if (!keep || !other) return false;
    return okFor(keep, idx) && otherOk(other);
}

// ── Fáze Velké vlakové loupeže – registr fází (core/phases.js) ──
if ((typeof registerPhase === 'undefined' || typeof phaseActorBy === 'undefined') && typeof require === 'function') {
    const __ph = require('./phases.js');
    globalThis.registerPhase = __ph.registerPhase;
    globalThis.phaseActorBy = __ph.phaseActorBy;
}
(function () {
    // Konečná (§2.9, krok „šance vzít vagon"): hráč na tahu si smí vzít vagon v dvojici
    // se stanicí (zaplatí cenu), nebo se šance vzdát. Vzdát se jde vždycky.
    registerPhase('GTR_EOTL_TAKE', {
        actor: phaseActorBy('pendingGtrEotl'),
        text: 'konečná – bere si vagon?',
        safeAction: () => ({ event: 'gtr_eotl_pass', payload: {} }),
    });
    // Dobytčák: vybírá si 1 ze 3 vrchních karet odhozu (nouzově tu první).
    registerPhase('GTR_CATTLE', {
        actor: phaseActorBy('pendingGtrCattle'),
        text: 'Dobytčák – bere si kartu z odhozu',
        safeAction: (s) => ({ event: 'gtr_cattle', payload: { cardId: s.pendingGtrCattle.cards[0] } }),
    });
    // Poštovní vůz: komu dá kterou z líznutých karet (nouzově první kartu dalšímu ve hře).
    registerPhase('GTR_MAIL', {
        actor: phaseActorBy('pendingGtrMail'),
        text: 'Poštovní vůz – dává kartu',
        safeAction: (s) => {
            const m = s.pendingGtrMail;
            const n = s.players.length;
            let to = null;
            for (let k = 1; k < n; k++) { const i = (m.playerIdx + k) % n; if (isInPlay(s.players[i])) { to = i; break; } }
            return { event: 'gtr_mail', payload: { cardId: m.cards[0], toIdx: to } };
        },
    });
    // Šerif a Vagon duchů: komu ho vyloží (nouzově prvnímu, komu smí). Vzniká jen
    // z fronty odložených akcí (_gtrTake → GTR_GHOST_GIVE).
    registerPhase('GTR_GHOST_GIVE', {
        actor: phaseActorBy('pendingGtrGhost'),
        text: 'Vagon duchů – komu ho vyloží?',
        queueOwned: true,
        safeAction: (s) => {
            const g = s.pendingGtrGhost;
            const n = s.players.length;
            for (let k = 1; k < n; k++) {
                const to = (g.playerIdx + k) % n;
                if (gtrGhostGiveOk(s, g.playerIdx, to)) return { event: 'gtr_ghost_give', payload: { toIdx: to } };
            }
            return { event: 'gtr_ghost_give', payload: { toIdx: null } };
        },
    });
    // Shade O'Connor: vlak se posunul mimo jeho tah – odhodí 1 kartu a lízne 1, nebo
    // nechá být (nouzově). Vzniká jen z fronty odložených akcí (GTR_SHADE).
    registerPhase('GTR_SHADE', {
        actor: phaseActorBy('pendingGtrShade'),
        text: "Shade O'Connor – vymění kartu?",
        queueOwned: true,
        safeAction: () => ({ event: 'gtr_shade', payload: { cardId: null } }),
    });
    // Sgt. Blaze na konečné ve svém tahu: koho efekt lokomotivy mine (nouzově nikoho).
    registerPhase('GTR_BLAZE', {
        actor: phaseActorBy('pendingGtrEotl'),
        text: 'Sgt. Blaze – koho vyjme z efektu lokomotivy?',
        safeAction: () => ({ event: 'gtr_blaze', payload: { exempt: null } }),
    });
    // Mapa: majitel kouká na vrchní karty balíčku (nouzově nic neodhodí).
    registerPhase('GTR_MAP', {
        actor: phaseActorBy('pendingGtrMap'),
        text: 'Mapa – dívá se na vrchní karty balíčku',
        safeAction: () => ({ event: 'gtr_map', payload: { discardId: null } }),
    });
    // Vlaková loupež: cíl rozhoduje kartu po kartě (nouzově první kartu odhodí).
    registerPhase('GTR_ROBBERY', {
        actor: phaseActorBy('pendingGtrRobbery'),
        text: 'Vlaková loupež – odhodí kartu, nebo BANG!?',
        safeAction: (s) => {
            const r = s.pendingGtrRobbery;
            const c = gtrRobberyCards(s.players[r.playerIdx], r.done || [])[0];
            return { event: 'gtr_robbery', payload: { cardId: c ? c.id : null, bang: false } };
        },
    });
    // Salonní vůz: který ze dvou vagonů si nechá a komu dá druhý.
    registerPhase('GTR_LOUNGE', {
        actor: phaseActorBy('pendingGtrLounge'),
        text: 'Salonní vůz – rozdává vagony',
        safeAction: (s) => {
            const l = s.pendingGtrLounge;
            const n = s.players.length;
            for (const keep of l.cars.concat([null])) {
                for (let k = 1; k < n; k++) {
                    const to = (l.playerIdx + k) % n;
                    if (gtrLoungeOk(s, l.playerIdx, keep ? keep.id : null, to)) {
                        return { event: 'gtr_lounge', payload: { keepId: keep ? keep.id : null, toIdx: to } };
                    }
                }
                if (keep && gtrLoungeOk(s, l.playerIdx, keep.id, null)) return { event: 'gtr_lounge', payload: { keepId: keep.id, toIdx: null } };
            }
            return { event: 'gtr_lounge', payload: { keepId: l.cars[0].id, toIdx: null } };
        },
    });
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        gtrOn, GTR_TRAIN_CARS, GTR_CARDS_READY, gtrReadyCards, gtrDebugCards,
        GTR_MARK_READY, GTR_ART_DIR, GTR_BACK_ART, GTR_COST_LABEL,
        gtrCarStation, gtrPairedCar, gtrStationCount, gtrAtEnd, gtrLocoSideFor, gtrOtherSide,
        gtrBoardLive, gtrCarOf, gtrCarOn, gtrPrivateShield, gtrPrisonerShield,
        gtrCardPays, gtrPaySources, gtrLifePayOk, gtrPayCount, gtrPayOk, gtrPayCandidates, gtrCanPay,
        gtrTakesThisTurn, gtrTakeLimitOk, gtrTurnOk, gtrFreeAdvanceOk, gtrTakeStation, gtrTakeOk,
        gtrTakeOptions, gtrCarSeatOk, gtrPlaceTargets, gtrGhostGivePhase, gtrGhostGiveOk, gtrEotlTakePhase, gtrEotlChanceOk, gtrWaterOk, gtrFullSteamTimes,
        GTR_BAGGAGE_MODES, gtrPlayTurnOk, gtrHasAnyCard, gtrBlueSources, gtrPickedCard, gtrPickOk,
        gtrCoalTargets, gtrUseOk, gtrUseKind, gtrUseDraws, gtrGreenActivate, gtrMissOptions, gtrReactOptions, gtrReactOk,
        gtrCattlePhase, gtrMailPhase, gtrMailOk, gtrLoungePhase, gtrLoungeOk,
        gtrDragoonExtra, gtrEndDrawSources, gtrEndDrawCount,
        gtrSanchoOk, gtrSanchoOptions, gtrZippyOk, gtrShadePhase, gtrShadeOk,
        gtrEvanBang, gtrEvanCards, gtrEvanTargets, gtrEvanOk, gtrBlazePickOk, gtrBlazeKind, gtrBlazePhase, gtrKnifeBack, gtrCactusHeals, gtrKnifeTargetOk,
        gtrRobberyTargetOk, gtrRobberyCards, gtrRobberyPhase, gtrRobberyOk,
        gtrMapOn, gtrMapPhase, gtrMapOk, gtrRefundOn,
        gtrSwitchCards, gtrSwitchOk, gtrSwitchPairs,
        GTR_KINDS, gtrDorothyOk, gtrRepeatOk, gtrBagKindOk, gtrCardSpec, gtrBagSpec, gtrBagCountsBang,
    };
}
