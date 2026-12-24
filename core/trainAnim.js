// core/trainAnim.js — časování animací rozšíření Velká vlaková loupež. BEZ Phaseru/DOM,
// izomorfní.
//
// Jediný zdroj pravdy (vzor core/vosAnim.js, core/armedAnim.js) pro klienta
// (view/train.js – playGtrAdvance / playGtrTake), frontu animací (`_animDurationMs`
// v net/handlers.js) i serverové držení botů (flushGtrAnim v server/anim.js). Bez toho
// bot zahraje další akci uprostřed jízdy vlaku a stav ji předběhne.
//
// Plán: docs/vlakova-loupez-plan.md §2.15. Úroveň jako dosud: karty se posouvají,
// otáčejí a překlápějí.
//
//   gtr_advance – celý vlak (lokomotiva + vagony) sjede o `to − from` sloupců doprava;
//                 cedule stanic stojí. Jízda na konečnou dojede až za zarážku (sloupec
//                 konečné) – tam vlak stojí, dokud konečná nedoběhne.
//   gtr_restart – po konečné: ① starý vlak odjede za zarážku a zmizí, ② cedule stanic se
//                 ve vlně zleva překlopí na novou trať (jen pás celých karet), ③ otočená
//                 lokomotiva vjede zleva na 1. stanici, ④ 3 vagony vyjedou z balíčku
//                 vagonů na čekající místa.
//   gtr_take    – ① ořez vagonu se zvedne a přejde v celou kartu, ② karta přeletí do
//                 pásu vyložených karet hráče, ③ vagony za ním se dosunou o sloupec
//                 a z balíčku vagonů se rozdá nový (refill) – letí rubem a otočí se.
//   gtr_layout  – (intro) z balíčku stanic se rozdá trať, přijede lokomotiva a z balíčku
//                 vagonů se za ni rozdají vagony.
//   hand_to_discard / board_to_discard – platba stanice (existující animace; vagon
//                 z pásu karet letí na balíček vagonů, net/handlers.js).
const GTR_ANIM = {
    advanceColMs: 220,   // jeden sloupec jízdy
    advanceMinMs: 450,   // kratší jízda vypadá jako cuknutí
    takeLiftMs:   260,   // ořez → celá karta (zvednutí nad pás)
    takeFlyMs:    480,   // celá karta → pás vyložených karet hráče
    takeSlideMs:  300,   // vagony za ním se dosunou
    takeDealAt:   150,   // nový se začne rozdávat, až mají vagony kus dosunutí za sebou
    dealMs:       420,   // karta z balíčku (rub → líc) na své místo
    dealGapMs:    130,   // odstup dvou rozdávaných karet
    dealFadeMs:   150,   // dosednutý čekající vagon ztlumí na svou klidovou průhlednost
    layLocoMs:    600,   // intro: příjezd lokomotivy zleva
    payMs:        380,   // platba: karta do odhozu (= hand_to_discard / board_to_discard)
    restartOutMs: 350,   // ① starý vlak odjede a zmizí
    restartWaveMs: 70,   // ② odstup překlopení sousedních stanic
    restartFlipMs: 300,  //    jedno překlopení (zúžení + rozšíření)
    restartLocoMs: 450,  // ③ lokomotiva vjede na 1. stanici (začne po ①)
    restartCarsAt: 500,  // ④ vagony vyjíždějí z balíčku vagonů…
    restartCarStaggerMs: 90,
    restartCarMs: 400,
    bufMs:         60,
};

// Délka jízdy vlaku o `cols` sloupců.
function gtrAdvanceMs(a) {
    if (!a) return 0;
    const cols = Math.max(0, (a.to || 0) - (a.from || 0));
    if (!cols) return 0;
    return Math.max(GTR_ANIM.advanceMinMs, cols * GTR_ANIM.advanceColMs) + GTR_ANIM.bufMs;
}

// Délka restartu tratě po konečné (`a.n` = počet stanic, `a.cars` = nové vagony).
function gtrRestartMs(a) {
    const A = GTR_ANIM;
    const n = (a && a.n) || 0;
    const cars = Math.max(1, ((a && a.cars) || []).length);
    return Math.max(A.restartOutMs + A.restartLocoMs,
                    Math.max(0, n - 1) * A.restartWaveMs + A.restartFlipMs,
                    A.restartCarsAt + (cars - 1) * A.restartCarStaggerMs + A.restartCarMs + A.dealFadeMs) + A.bufMs;
}

// Intro – rozdání trati a vlaku: kdy vyjede lokomotiva, kdy první vagon a kdy je hotovo.
function gtrLayoutTimes(n, cars) {
    const A = GTR_ANIM;
    const locoAt = Math.max(0, (n || 0) - 1) * A.dealGapMs + A.dealMs;
    const carsAt = locoAt + A.layLocoMs;
    return { locoAt, carsAt,
             total: carsAt + Math.max(0, (cars || 0) - 1) * A.dealGapMs + A.dealMs + A.bufMs };
}

// Délka braní vagonu (zvednutí, let, dosunutí a rozdání nových z balíčku – `a.refill`).
function gtrTakeMs(a) {
    const A = GTR_ANIM;
    const n = ((a && a.refill) || []).length;
    const deal = n ? A.takeDealAt + (n - 1) * A.dealGapMs + A.dealMs + A.dealFadeMs : 0;
    return A.takeLiftMs + A.takeFlyMs + Math.max(A.takeSlideMs, deal) + A.bufMs;
}

// Jak dlouho drží boty animace zapsaná pravidly (`_gtrAnim`, server/anim.js).
function gtrAnimMs(a) {
    if (!a) return 0;
    if (a.type === 'gtr_advance') return gtrAdvanceMs(a);
    if (a.type === 'gtr_take') return gtrTakeMs(a);
    if (a.type === 'gtr_restart') return gtrRestartMs(a);
    if (a.type === 'hand_to_discard' || a.type === 'board_to_discard') return GTR_ANIM.payMs;
    // V3: karta z odhozu do ruky (Dobytčák), vagon z balíčku na stůl (Salonní vůz),
    // karta z ruky do ruky (Poštovní vůz).
    if (a.type === 'discard_to_hand' || a.type === 'gtr_mail') return 400 + GTR_ANIM.bufMs;
    if (a.type === 'gtr_deal') return GTR_ANIM.takeFlyMs + GTR_ANIM.bufMs;
    return 400;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GTR_ANIM, gtrAdvanceMs, gtrRestartMs, gtrTakeMs, gtrLayoutTimes, gtrAnimMs };
}
