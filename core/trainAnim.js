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
//                 cedule stanic stojí. Dojel-li vlak na konečnou, ve V1 ji hned vystřídá
//                 restart (nová trať) – posun se pak nepřehrává (animace konečné a
//                 restartu přijdou ve V2).
//   gtr_take    – ① ořez vagonu se zvedne a přejde v celou kartu, ② karta přeletí do
//                 pásu vyložených karet hráče, ③ vagony za ním se dosunou o sloupec
//                 a z balíčku vagonů vyjede nový (refill).
//   hand_to_discard / board_to_discard – platba stanice (existující animace; vagon
//                 z pásu karet letí na balíček vagonů, net/handlers.js).
const GTR_ANIM = {
    advanceColMs: 220,   // jeden sloupec jízdy
    advanceMinMs: 450,   // kratší jízda vypadá jako cuknutí
    takeLiftMs:   260,   // ořez → celá karta (zvednutí nad pás)
    takeFlyMs:    480,   // celá karta → pás vyložených karet hráče
    takeSlideMs:  300,   // vagony za ním se dosunou, nový vyjede z balíčku
    payMs:        380,   // platba: karta do odhozu (= hand_to_discard / board_to_discard)
    bufMs:         60,
};

// Délka jízdy vlaku o `cols` sloupců.
function gtrAdvanceMs(a) {
    if (!a) return 0;
    const cols = Math.max(0, (a.to || 0) - (a.from || 0));
    if (!cols || (a.n && a.to >= a.n)) return 0;
    return Math.max(GTR_ANIM.advanceMinMs, cols * GTR_ANIM.advanceColMs) + GTR_ANIM.bufMs;
}

// Délka braní vagonu (zvednutí, let, dosunutí).
function gtrTakeMs() {
    return GTR_ANIM.takeLiftMs + GTR_ANIM.takeFlyMs + GTR_ANIM.takeSlideMs + GTR_ANIM.bufMs;
}

// Jak dlouho drží boty animace zapsaná pravidly (`_gtrAnim`, server/anim.js).
function gtrAnimMs(a) {
    if (!a) return 0;
    if (a.type === 'gtr_advance') return gtrAdvanceMs(a);
    if (a.type === 'gtr_take') return gtrTakeMs();
    if (a.type === 'hand_to_discard' || a.type === 'board_to_discard') return GTR_ANIM.payMs;
    return 400;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GTR_ANIM, gtrAdvanceMs, gtrTakeMs, gtrAnimMs };
}
