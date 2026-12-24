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
//   gtr_restart – po konečné (hlášení 121, časy gtrRestartTimes): ① stanice se shrnou na
//                 jednu hromádku a ta zajede pod balíček stanic, ② totéž vagony pod
//                 balíček vagonů, ③ lokomotiva se zvětší doprostřed, otočí se na druhou
//                 stranu a dosedne na začátek trati, ④ z balíčku se po jedné rozdají
//                 stanice (jako v Hokynářství), ⑤ pak vagony. Dojde-li balíček uprostřed,
//                 zamíchá se a dorozdá se zbytek (`stShuffle` / `carShuffle` = kolikátá
//                 karta je první po zamíchání). Kompaktní stůl kroky se stanicemi nemá.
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
    underFlyMs:   260,   // jeden vagon k balíčku vagonů…
    underSlideMs: 180,   // …a zasunutí pod něj
    gatherMs:     600,   // ①② karty se shrnou na jednu hromádku
    gatherHoldMs: 200,
    pileFlyMs:    480,   //    hromádka doletí k balíčku
    pileSlideMs:  320,   //    a zasune se pod něj
    locoZoomMs:   600,   // ③ lokomotiva doprostřed
    locoShowMs:   600,   //    stará strana
    locoFlipMs:   450,   //    otočení
    locoHoldMs:  1400,   //    nová strana
    locoBackMs:   650,   //    na začátek trati
    restartGapMs: 280,   // ④⑤ odstup rozdávaných karet
    restartDealMs: 520,  //    jedna karta (rub → líc)
    shuffleMs:    900,   // míchání, když balíček dojde
    phaseGapMs:   150,   // mezera mezi kroky
    bufMs:         60,
};

// Délka jízdy vlaku o `cols` sloupců.
function gtrAdvanceMs(a) {
    if (!a) return 0;
    const cols = Math.max(0, (a.to || 0) - (a.from || 0));
    if (!cols) return 0;
    return Math.max(GTR_ANIM.advanceMinMs, cols * GTR_ANIM.advanceColMs) + GTR_ANIM.bufMs;
}

// Rozdávání `n` karet od času `at`: kdy která vyletí, kdy se míchá (před kartou číslo
// `shuffle`, null = nemíchá se) a kdy je hotovo.
function _gtrDealPlan(at, n, shuffle) {
    const A = GTR_ANIM;
    const starts = [];
    let t = at, shuffleAt = null, end = at;
    for (let k = 0; k < n; k++) {
        if (shuffle === k) {              // počká se, až dosedne poslední karta před mícháním
            shuffleAt = end;
            t = end + A.shuffleMs;
        }
        starts.push(t);
        end = t + A.restartDealMs;
        t += A.restartGapMs;
    }
    return { starts, shuffleAt, end };
}

// Rozvrh restartu tratě po konečné (`a.n` = počet stanic, `a.cars` = nové vagony).
// `band` = false: kompaktní stůl – stanice tam nejsou karty, takže jejich kroky odpadnou.
// Server počítá vždy celý stůl (nejdelší průběh), aby boti nikomu nehráli přes animaci.
function gtrRestartTimes(a, band = true) {
    const A = GTR_ANIM;
    const n = band ? ((a && a.n) || 0) : 0;
    const cars = ((a && a.cars) || []).length;
    const pile = A.gatherMs + A.gatherHoldMs + A.pileFlyMs + A.pileSlideMs + A.phaseGapMs;
    const stGather = 0;
    const carGather = band ? pile : 0;
    const loco = carGather + pile;
    const locoEnd = loco + A.locoZoomMs + A.locoShowMs + A.locoFlipMs + A.locoHoldMs + A.locoBackMs;
    const st = _gtrDealPlan(locoEnd + (n ? A.phaseGapMs : 0), n, a ? a.stShuffle : null);
    const car = _gtrDealPlan(st.end + A.phaseGapMs, cars, a ? a.carShuffle : null);
    return { stGather, carGather, loco, locoEnd, st, car, total: car.end + A.bufMs };
}
function gtrRestartMs(a, band = true) { return gtrRestartTimes(a, band).total; }

// Jeden vagon, který odchází ze stolu pod balíček vagonů.
function gtrUnderMs() { return GTR_ANIM.underFlyMs + GTR_ANIM.underSlideMs; }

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
    const sh = a && a.refillShuffle != null ? A.shuffleMs : 0;   // balíček vagonů došel
    const deal = n ? sh + A.takeDealAt + (n - 1) * A.dealGapMs + A.dealMs + A.dealFadeMs : 0;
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
    module.exports = { GTR_ANIM, gtrAdvanceMs, gtrRestartMs, gtrRestartTimes, gtrUnderMs, gtrTakeMs, gtrLayoutTimes, gtrAnimMs };
}
