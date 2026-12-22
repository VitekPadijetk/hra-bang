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
    if (typeof isBlueCard === 'undefined') globalThis.isBlueCard = require('./cardRules.js').isBlueCard;
    if (typeof boardDeadFor === 'undefined') globalThis.boardDeadFor = require('./highNoon.js').boardDeadFor;
    if (typeof effSuit === 'undefined') globalThis.effSuit = require('./highNoon.js').effSuit;
}

// Zapnuté rozšíření? (Klíč drží menu i server: options.expansions.vlakova_loupez.)
function gtrOn(state) {
    return !!(state && state.options && state.options.expansions &&
              state.options.expansions.vlakova_loupez);
}

// Vlak = lokomotiva + nejvýš 3 vagony (§2.4).
const GTR_TRAIN_CARS = 3;

// Které DRUHY hracích karet (jméno karty) už mají hotový efekt, a tedy smí do balíčku
// (vzor AD_CARDS_READY). Fáze V2 přidala karty, které hýbou vlakem; zbytek přijde ve V5.
const GTR_CARDS_READY = ['Příští stanice', 'Plnou parou vpřed', 'Vodojem'];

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

// ── Vagony ve hře: platí? (§2.10) ────────────────────────────────────────────
// Vagon leží před hráčem jako modrá karta, takže ho vypíná totéž co modré karty:
// Laso (Fistful – karty ve hře nemají efekt nikomu) a Belle Star (Dodge City – v jejím
// tahu nemají efekt karty ostatních hráčů).
function gtrBoardLive(state, idx) {
    if (!state || boardDeadFor(state)) return false;
    const cur = state.currentPlayerIndex;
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

// Kolik karet cena chce (Tombrock žádnou, Virginian City dvě různé).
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

// Limit 1 vagon za tah. (Benny Brawler bez limitu přijde s postavami ve V6.)
function gtrTakeLimitOk(state, idx) {
    const p = state && state.players && state.players[idx];
    return !!p && gtrTakesThisTurn(state, p) < 1;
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

// Před koho jde vagon vyložit. Plošinový vůz a Vagon duchů „lze zahrát na kohokoli"
// (Vagon duchů kromě šerifa), ostatní jen před sebe.
function gtrPlaceTargets(state, idx, car) {
    if (!car || !car.placeAny) return [idx];
    const out = [];
    (state.players || []).forEach((p, i) => {
        if (!staysInPlay(p)) return;
        if (car.notSheriff && p.role === 'Sheriff') return;
        out.push(i);
    });
    return out;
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
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        gtrOn, GTR_TRAIN_CARS, GTR_CARDS_READY, gtrReadyCards, gtrDebugCards,
        GTR_MARK_READY, GTR_ART_DIR, GTR_COST_LABEL,
        gtrCarStation, gtrPairedCar, gtrStationCount, gtrAtEnd, gtrLocoSideFor, gtrOtherSide,
        gtrBoardLive, gtrCarOf, gtrCarOn, gtrPrivateShield, gtrPrisonerShield,
        gtrCardPays, gtrPaySources, gtrLifePayOk, gtrPayCount, gtrPayOk, gtrPayCandidates, gtrCanPay,
        gtrTakesThisTurn, gtrTakeLimitOk, gtrTurnOk, gtrFreeAdvanceOk, gtrTakeStation, gtrTakeOk,
        gtrTakeOptions, gtrPlaceTargets, gtrEotlTakePhase, gtrEotlChanceOk, gtrWaterOk, gtrFullSteamTimes,
    };
}
