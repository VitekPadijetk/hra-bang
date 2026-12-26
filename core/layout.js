// Velikost herního „jeviště" (design px) podle SKUTEČNÉHO poměru stran displeje.
//
// Hra je nakreslená na pevné plátno 1920×1080 a Phaser ji jen proporcionálně zmenší
// (Scale.FIT). Jenže skoro nic nemá poměr přesně 16:9 – telefon na šířku bývá 19,5:9
// až 21:9 a okno prohlížeče na PC je kvůli liště taky širší než vyšší. Zbytek plochy
// zůstával jako mrtvé pruhy po stranách (na iPhonu 14 skoro 18 % šířky).
//
// Řešení: základní rozměr 1920×1080 zůstává SOUŘADNICOVOU SOUSTAVOU, ale plátno se
// natáhne do skutečného poměru – roste jen ten směr, kde je místo navíc. Kamera se
// posune o půlku přírůstku (game.js applyStage), takže souřadnice 0…1920 / 0…1080
// leží přesně uprostřed a nic se nehne. Přírůstek vyleze jako záporné souřadnice
// vlevo/nahoře a souřadnice nad 1920/1080 vpravo/dole – tam se roztáhne pozadí a
// (ve fázi C) i mobilní rozložení desky.
//
// Měřítko obsahu se tím NEMĚNÍ: při poměru širším než 16:9 je FIT stejně omezený
// výškou, takže min(vw/w, vh/h) vyjde identicky jako dnes. Přibude jen viditelná plocha.
const STAGE_BASE_W = 1920, STAGE_BASE_H = 1080;
// Strop, aby na ultraširokém monitoru (nebo v podivně tvarovaném okně) jeviště
// nenarostlo do absurdna – za ním se zase letterboxuje jako dřív.
const STAGE_MAX_W = 2560, STAGE_MAX_H = 1440;

// vw/vh = skutečná plocha pro plátno v CSS px (window.innerWidth/Height).
// Vrací { w, h, dx, dy, left, right, top, bottom, extraTop } – vše v design px.
// dx/dy = posun kamery (scroll = −dx, −dy), left/right/top/bottom = okraje
// jeviště ve staré souřadnicové soustavě (0…1920 / 0…1080 je pořád uprostřed).
//
// `extraTop` (režim „celý stůl", Velká vlaková loupež – plán §2.13 A): nad stůl je
// potřeba přidat pás vysoký `extraTop` (horní soupeři se o něj posunou nahoru,
// tableBand). Návrhová plocha je pak 1920 × (1080 + extraTop) od y = −extraTop do 1080
// a jeviště ji celou zobrazí – všechno se tím zmenší jedním poměrem. Volné místo, které
// má vyšší displej už dnes (16:10, 4:3), se spotřebuje jako první: návrhová výška je
// max(1080 + extraTop, výška z poměru stran). Bez `extraTop` je výsledek beze změny.
function computeStage(vw, vh, extraTop = 0) {
    let w = Number(vw), h = Number(vh);
    if (!(w > 0) || !(h > 0)) { w = STAGE_BASE_W; h = STAGE_BASE_H; }
    const D = Math.max(0, Math.round(Number(extraTop) || 0));
    const BH = STAGE_BASE_H + D;
    const k = BH / STAGE_BASE_H;          // strop roste se stolem, ať se pás neletterboxuje
    const aspect = w / h;
    const base = STAGE_BASE_W / BH;
    let W = STAGE_BASE_W, H = BH;
    // Zaokrouhluje se DOLŮ: jeviště tak nikdy nepřeroste skutečný poměr stran a měřítko
    // obsahu zůstane přesně takové, jaké je dnes (min(vw/w, vh/h) = vh/1080).
    if (aspect > base)      W = Math.min(Math.round(STAGE_MAX_W * k), Math.floor(BH * aspect));
    else if (aspect < base) H = Math.min(Math.round(STAGE_MAX_H * k), Math.floor(STAGE_BASE_W / aspect));
    // Sudé rozměry: půlka přírůstku jde do posunu kamery a půlpixelový posun
    // rozmazává text i marky karet.
    W -= W % 2; H -= H % 2;
    const dx = (W - STAGE_BASE_W) / 2;
    const ey = (H - BH) / 2;               // volné místo nad i pod návrhovou plochou
    const dy = D + ey;                     // = −top (posun kamery)
    return {
        w: W, h: H, dx, dy, extraTop: D,
        // dx ? -dx : 0 – bez toho by z -0 vylezlo „-0" v logu i v porovnáních.
        left: dx ? -dx : 0, right: STAGE_BASE_W + dx,
        top: dy ? -dy : 0, bottom: STAGE_BASE_H + ey,
    };
}

// Jeviště přesně 16:9 – fallback, dokud klient nespočítá to skutečné (App.stage).
const STAGE_BASE = computeStage(STAGE_BASE_W, STAGE_BASE_H);

function currentStage() {
    return (typeof App !== 'undefined' && App && App.stage) || STAGE_BASE;
}
function stageW()      { return currentStage().w; }
function stageH()      { return currentStage().h; }
function stageLeft()   { return currentStage().left; }
function stageRight()  { return currentStage().right; }
function stageTop()    { return currentStage().top; }
function stageBottom() { return currentStage().bottom; }
// Střed jeviště – s pásem „celého stolu" (extraTop) už to není (960, 540). Celoplošné
// závoje a pozadí se kreslí sem, ne na pevný střed.
function stageCX()     { const s = currentStage(); return (s.left + s.right) / 2; }
function stageCY()     { const s = currentStage(); return (s.top + s.bottom) / 2; }

// Velikost obrázku pozadí, aby jeviště VYPLNIL a přitom si držel poměr stran
// (jako CSS background-size: cover) – přetéká ven, nikdy nenechá prázdný pruh.
function stageCoverSize(stage) {
    const s = stage || currentStage();
    const k = Math.max(s.w / STAGE_BASE_W, s.h / STAGE_BASE_H);
    return { w: STAGE_BASE_W * k, h: STAGE_BASE_H * k };
}

// ── Profil rozložení ─────────────────────────────────────────────────────────
// Všechna „magická čísla" rozložení desky na jednom místě. Dosud byla rozsypaná
// jako literály po view/board.js, positions.js a game.js, přičemž se musela shodovat
// (positions.js zrcadlí board.js kvůli zacílení animací). Profil je udělá společnými.
//
// Desktopové hodnoty jsou PŘESNĚ ty dnešní – PC se tím pádem nemění (pojistkou je
// test/layout.test.js). Mobilní profil je zatím jejich kopie: liší se teprve
// kompaktním rozložením (soupeři v jedné řadě nahoře), které přijde v další fázi.
// Rozměr artu karty v design px (nezmenšený); měřítka profilu se počítají z něj.
const CARD_ART_W = 325, CARD_ART_H = 500;

const LAYOUT_DESKTOP = {
    name: 'desktop',
    // 'ring' = dnešní okruh soupeřů kolem stolu (left/top/right)
    oppMode: 'ring',
    centerX: 960,

    // měřítka karet
    scaleMe: 0.36, scaleOpp: 0.27, scaleDeck: 0.3,

    // moje zóna (drawMyArea + getHandSlotPos/getBoardCardPos)
    // handStartX/handEndX/boardMaxPerRow/btnEndX jsou hodnoty pro jeviště 16:9; na širším
    // je přepočítá resolveLayout podle *Margin (odsazení od okraje jeviště).
    livesX: 1050, myBaseY: 970, roleOffX: -200,
    // Kam nejvýš smí sahat MŮJ blok životů (karty + portrét). Nad ním leží odhazovací
    // balíček (spodek 615), takže se blok postav nad 7 životů zmenší – viz livesFitScale.
    livesTopY: 625,
    myNameOffY: 145, myStatusOffY: 178, myHintOffY: 185,
    handStartX: 1210, handStartMargin: null,
    handEndX: 1860, handEndMargin: 60, handMaxSpacing: 117,
    // 'left' = ruka roste zleva od handStartX (dnešní stav; pás je úzký, takže se
    // stejně skoro vždy vyplní). Mobilní pás je přes celou šířku → 'center'.
    handAlign: 'left',
    // Ruka má na mobilu vlastní řadu pod stolem a větší karty; na desktopu leží
    // v jedné řadě se stolem (handY = myBaseY, scaleHand = scaleMe) jako dosud.
    handY: 970, scaleHand: 0.36,
    boardGap: 10, boardMaxPerRow: 6,
    // Pás vyložených karet (boardBand): kolik ŘAD smí pás mít. Řady rostou vždy směrem
    // k balíčkům uprostřed stolu (u soupeře dolů/dovnitř, u mě vzhůru), takže je to
    // jediná pojistka, aby na ně karty nikdy nedosáhly. Karty nad kapacitu pásu se
    // nepřelijí do další řady – zmenší se rozestup uvnitř řady.
    oppBoardRows: 2, oppBoardPerRow: 3, myBoardRows: 2,
    myHandAnchorX: 1450,
    btnEndX: 820, btnEndY: 800, btnAbilX: 1320, btnAbilY: 800, btnMargin: null, btnH: 62,

    // divák: spodní hráč se kreslí vystředěně a v měřítku soupeře
    specScale: 0.27, specLivesY: 900, specHandY: 1065,

    // soupeři – kotvy (null = základní tabulka OPPONENT_ANCHORS v positions.js),
    // odsazení krajních kotev od okraje jeviště (stretchAnchors),
    // odsazení ruky od portrétu a rozteč vějíře rubů
    anchors: null, oppEdgeMargin: 180,
    // Měřítko karet soupeře podle POČTU soupeřů (jinak platí scaleOpp). Při 7 soupeřích
    // (8 hráčů) stojí nahoře tři skupiny s roztečí 430 px, takže se karty musí o kousek
    // zmenšit, aby na sebe nedosáhly. Ptát se přes oppScale(), ne na scaleOpp napřímo.
    oppScaleByCount: { 7: 0.25 },
    oppGap: 10, oppHandOff: 1.1, oppFanFrac: 0.35, oppFanMax: 36, oppFanSpan: 3.5,

    // balíčky uprostřed stolu + řada hokynářství
    deckOffX: 90, pileY: 540, hnPileX: 1170, hnActiveX: 1280,
    storeRowOffY: 188, storeSpacing: 120, storeLift: 120,
    // Kam s DRUHÝM balíčkem událostí (Fistful of Cards), když se hrají obě rozšíření:
    // 'vertical' = nad High Noon (ten se o půl rozteče posune dolů), 'horizontal' =
    // zrcadlově vlevo od dobíracího balíčku. Viz eventPileSlots níže.
    eventStack: 'vertical', eventRowGap: 170,
    ffPileX: 750, ffActiveX: 640,
    // TŘETÍ balíček událostí (Divoký západ) leží NALEVO od balíčků. Když je levý pár
    // (ffPileX/ffActiveX) volný – a na desktopu je vždycky, protože se High Noon
    // s Fistfulem srovnávají nad sebe vpravo – sedne si Divoký západ rovnou na něj.
    // Tenhle pár je až záložní „ještě o krok doleva" pro mobil, kde levý drží Fistful.
    wwsPileX: 530, wwsActiveX: 420,
    // Zlatá horečka: balíček vybavení leží NAPRAVO od balíčků událostí (High Noon má
    // aktivní kartu na 1280, pravý soupeř začíná na 1551 – mezi tím je volno). Obchod
    // sám se na desku nekreslí: 3 karty lícem vzhůru + rub by se do žádného volného
    // pásma nevešly, takže se otevírá klikem na tenhle rub jako překryvné okno
    // (view/screens.js `renderGearShopOverlay`). Platí pro kompaktní stůl; na celém
    // stole leží rub i nabídka v pásu (`shopBand`, tableBand níž).
    gearPileX: 1385,
    // Údolí stínů – Poker: řada vyložených karet uprostřed stolu (pokerRow). Leží přes
    // balíčky, ale mimo soupeře: shora ji omezuje druhá řada stolu horního soupeře (363),
    // zespodu tlačítka (769) a při 8 hráčích do stran stoly bočních soupeřů – sedm karet
    // se proto řadí po 165 px (vyhoví y 504–620, střed 560). Hlídá test/positions.test.js.
    pokerRowY: 560, pokerScale: 0.46, pokerStepX: 165,
    // Velká vlaková loupež (kompaktní stůl, docs/vlakova-loupez-plan.md §2.13 B): pás
    // vlaku leží mezi spodkem 2. řady stolu horních soupeřů (363) a vrchem plného
    // balíčku (455); vpravo končí před srovnanými balíčky událostí (x 1121).
    gtrArea: { kind: 'strip', x0: 400, x1: 1110, y0: 368, y1: 452 },
};
const LAYOUT_MOBILE = {
    ...LAYOUT_DESKTOP, name: 'mobile',
    // 'compact' = soupeři v jedné řadě nahoře (viz compactMetrics níže). Spodek sloupce
    // vychází na oppTop + oppBandH, a pod ním leží balíčky: prázdný odhoz má vrch na
    // 465, plný balíček (80 karet se odsazuje o 0,125 px) až na 455. Sloupec proto končí
    // na 440 – 15 px pod ním je vidět mezera i tehdy, když je balíček nejvyšší.
    oppMode: 'compact', oppTop: 12, oppBandH: 428,

    // Moje zóna je rozdělená na DVĚ řady: stůl (myBaseY) a pod ním ruka (handY) přes
    // celou šířku. Stůl si nechává desktopové měřítko – zvětšuje se hlavně ruka, do
    // které se klika. Karta životů je vpravo (x 1500), aby portrét při 5 životech
    // (sahá 195 px vzhůru) minul jak balíčky uprostřed, tak pásmo soupeřů nahoře.
    livesX: 1500, myBaseY: 750, roleOffX: -160,
    // Nad mojí zónou končí kompaktní řada soupeřů (440), takže blok životů má strop níž.
    livesTopY: 455,
    myNameOffY: -135, myStatusOffY: -102, myHintOffY: -170,
    // Odsazení = půlka karty (325×0.46/2 = 74,75) s rezervou, ať krajní karta v ruce
    // nevyčuhuje z jeviště – handStartX/handEndX jsou STŘEDY krajních slotů.
    handStartX: 85, handStartMargin: 85,
    handEndX: 1835, handEndMargin: 85,
    handY: 962, scaleHand: 0.46, handMaxSpacing: 149.5,
    // Pás ruky jde přes celou šířku jeviště, takže pár karet by se krčilo v levém
    // rohu – ruka se v něm proto vystředí (a s ní i myHandAnchorX).
    handAlign: 'center',
    // Moje zóna je na mobilu vejš (myBaseY 750) a druhá řada karet by spadla přímo na
    // balíčky (y 470–650 vs. 465–615), takže má pás JEDNU řadu. Prakticky se to nepozná:
    // do řady se vejde 10 karet a víc jich nikdo na stole nemá.
    boardMaxPerRow: 10, myBoardRows: 1, myHandAnchorX: 960,
    // Akční tlačítka ve dvou řadách u pravého okraje, vedle karty životů.
    btnEndX: 1740, btnEndY: 690, btnAbilX: 1740, btnAbilY: 786, btnMargin: 180, btnH: 76,
    // Řada hokynářství o kus výš, ať nesahá na můj stůl (ten je na mobilu vejš).
    storeRowOffY: 150,
    // Dva balíčky událostí nad sebou se na mobil nevejdou: mezi spodkem kompaktní řady
    // soupeřů (440) a vrchem mojí zóny (660) je pásmo 220 px a dvě řady karet potřebují
    // 320. Fistful proto leží zrcadlově vlevo od dobíracího balíčku.
    eventStack: 'horizontal',
    // Poker: řada vyložených karet se musí vejít do téhož pásma 440–660 (i se jmenovkou
    // pod kartou a s označenou kartou zvednutou o pokerRow().lift) – desktopová velikost
    // by ležela přes vyložené karty kompaktních soupeřů. Vyhoví jen y 544–548.
    pokerRowY: 546, pokerScale: 0.32, pokerStepX: 175,
    // Velká vlaková loupež: na mobilu je volná kapsa vlevo od balíčků úzká (330 px),
    // pás by měl sloupce po 25 px – místo něj „jízdní řád" (plán §2.13 B, vrstva 2).
    gtrArea: { kind: 'widget', x0: 40, x1: 360, y0: 450, y1: 640 },
};

const LAYOUT_PROFILES = { desktop: LAYOUT_DESKTOP, mobile: LAYOUT_MOBILE };

function getLayout(name) {
    return LAYOUT_PROFILES[name] || LAYOUT_DESKTOP;
}

// ── Dopočet profilu na konkrétní jeviště ─────────────────────────────────────
// Profil nese rozložení pro jeviště 16:9. Na širším displeji (telefon na šířku, okno
// prohlížeče mimo fullscreen) je navíc plocha po stranách – co se má „lepit" na okraj,
// se proto musí odvodit ze SKUTEČNÉ šířky, ne z pevných 1920.

// Kolik vyložených karet se vejde do jedné řady mého stolu. Rostou doleva od karty role,
// takže je omezuje levý okraj jeviště; na 16:9 z toho vyjde dnešních 6.
function boardRowLimit(L, stage) {
    const st = stage || currentStage();
    const cardW = CARD_ART_W * L.scaleMe;
    const step = cardW + L.boardGap;
    const roleX = L.livesX + L.roleOffX;
    return Math.max(1, Math.floor((roleX - cardW / 2 - st.left) / step));
}

// Rozložení MOJÍ ruky ve vodorovném pásu handStartX…handEndX (to jsou STŘEDY krajních
// slotů). Jediný zdroj pravdy pro renderer (drawMyArea), zacílení animací (positions.js)
// i intro – ty se dřív musely shodovat ručně. Vrací začátek a rozteč, ne pole pozic,
// protože board.js si jede vlastní forEach přes ruku.
function myHandRow(L, count) {
    const P = L || LAYOUT_DESKTOP;
    const k = Math.max(1, count);
    const width = P.handEndX - P.handStartX;
    const spacing = Math.min(P.handMaxSpacing, width / k);
    if (P.handAlign !== 'center') return { startX: P.handStartX, spacing, width };
    // Rozpětí je vždy < width (spacing ≤ width/k), takže vystředěná ruka z pásu nevyleze
    // ani při plném počtu karet – jen se v něm symetricky posadí.
    return { startX: P.handStartX + (width - (k - 1) * spacing) / 2, spacing, width };
}
function myHandSlotX(L, slotIndex, count) {
    const r = myHandRow(L, count);
    return r.startX + slotIndex * r.spacing;
}

// ── Pás vyložených karet ─────────────────────────────────────────────────────
// Vyložené karty (výzbroj + modré + zelené, u vyřazeného i karta role) se sázely po
// `perRow` do řady a řady rostly BEZ STROPU. U horního soupeře rostou dolů, u mě vzhůru –
// tedy vždy směrem k balíčkům uprostřed stolu. Horní soupeř tak od 7. karty ležel na
// balíčku (řada 2 sahá na y 507, vrch plného balíčku je 455) a v Dodge City je 7–10 karet
// na stole běžné.
//
// Pás má proto pevný počet slotů (`rows × perRow`) a jeho PŮDORYS SE NIKDY NEMĚNÍ. Karty
// nad kapacitu se nepřelijí do další řady – zmenší se rozestup uvnitř řady (stejný princip
// jako compactBoardStep na mobilu). Dvě řady tak zůstanou vidět vždy.
//
// Jediný zdroj pravdy pro renderer (view/board.js) i zacílení animací (positions.js).
// cardExtent = rozměr karty PODÉL řady (u soupeře vlevo/vpravo je řada svislá, takže je to
// šířka artu; u horního soupeře a u mě vodorovná, taky šířka artu – jen jinak otočená).
function boardBand(count, rows, perRow, cardExtent, gap) {
    const r = Math.max(1, Math.floor(rows) || 1);
    const p = Math.max(1, Math.floor(perRow) || 1);
    const k = Math.max(1, Math.floor(count) || 1);
    const full = cardExtent + gap;
    if (k <= r * p) return { rows: r, perRow: p, step: full };
    // Do řady se vejde ceil(k/r) karet; rozpětí řady zůstává jako u `p` karet, takže
    // step = (p−1)·full / (inRow−1) < full (inRow > p, jinak bychom tu nebyli).
    const inRow = Math.ceil(k / r);
    return { rows: r, perRow: inRow, step: (p - 1) * full / (inRow - 1) };
}

// Slot karty v pásu. `row` roste směrem od hráče (k balíčkům), `col` podél řady.
function boardSlot(idx, band) {
    const p = Math.max(1, band.perRow);
    return { row: Math.min(band.rows - 1, Math.floor(idx / p)), col: idx % p };
}

// ── Divoký západ – Greygory Deck: dvojice líznutých postav ───────────────────
// Nejsou to karty ve hře (nedají se ukrást, odhodit ani zničit) – je to počítadlo
// schopností, které si hráč právě půjčil. V pásu vyloženého vybavení proto nemají co
// dělat: leží VEDLE PORTRÉTU směrem ke středu stolu a posouvají se s ním, jak jede
// po nábojích. U mě je „směr ke středu" slot tlačítka schopnosti – dvojice si ho vezme
// zleva a tlačítko uhne doprava, až za ni (greyAbilShift).
//
// Kompaktní profil (mobil) tuhle geometrii nemá kam dát: sloupec soupeře je široký
// přesně jednu kartu a moje zóna je nalepená na balíčky, takže tam dvojice zůstává
// v pásu jako dosud (greyDetached vrací false).
const GREY_SCALE = 0.75;      // podíl z měřítka karet daného místa (karty jsou o kus menší)
const GREY_GAP = 8;           // mezera mezi kartami dvojice i mezi dvojicí a portrétem
const GREY_BTN_HALF = 180;    // půlka nejširšího tlačítka slotu schopnosti (360 px)

// Má se dvojice kreslit vedle portrétu (true), nebo zůstat v pásu vyložených karet?
function greyDetached(L) {
    return (L || LAYOUT_DESKTOP).oppMode !== 'compact';
}

// Měřítko dvojice na místě, kde se karty kreslí v `baseScale`.
function greyScale(baseScale) {
    return baseScale * GREY_SCALE;
}

// Rozteč karet dvojice (podél řady).
function greyStep(baseScale) {
    return CARD_ART_W * greyScale(baseScale) + GREY_GAP;
}

// O kolik uhne slot tlačítka schopnosti v mojí zóně, aby dvojice měla kam.
function greyAbilShift(L, count) {
    const P = L || LAYOUT_DESKTOP;
    if (!count || !greyDetached(P)) return 0;
    return count * greyStep(P.scaleMe);
}

// Slot k-té karty dvojice v MOJÍ zóně: zleva do slotu tlačítka schopnosti, které o tutéž
// šířku uhnulo doprava. `count` = kolik karet dvojice má (1–2).
function greyMySlot(L, k, count) {
    const P = L || LAYOUT_DESKTOP;
    const s = greyScale(P.scaleMe);
    const left = P.btnAbilX - GREY_BTN_HALF;
    return { x: left + CARD_ART_W * s / 2 + k * greyStep(P.scaleMe), y: P.btnAbilY,
             scale: s, angle: 0 };
}

// Slot k-té karty dvojice u SOUPEŘE: vedle portrétu směrem ke středu stolu, vystředěný
// na jeho osu a otočený stejně jako jeho ostatní karty. `charX/charY` je pozice PORTRÉTU
// (ten jede po nábojích), takže se dvojice posouvá s ním.
function greyOppSlot(side, charX, charY, baseScale, k, count) {
    const s = greyScale(baseScale);
    const n = Math.max(1, count);
    const off = CARD_ART_H * (baseScale + s) / 2 + GREY_GAP;
    const along = (k - (n - 1) / 2) * greyStep(baseScale);
    if (side === 'left')  return { x: charX + off, y: charY + along, scale: s, angle: 90 };
    if (side === 'right') return { x: charX - off, y: charY - along, scale: s, angle: -90 };
    return { x: charX - along, y: charY + off, scale: s, angle: 180 };
}

// ── Dráha životů ─────────────────────────────────────────────────────────────
// Karta životů (`lives.webp`) má 5 nábojů a portrét po ní jede o `step` na jeden život.
// Divoký západ přinesl postavy nad 5 životů (Big Spencer 9, jako šerif 10; Gary Looter
// 5, jako šerif 6) – tam se v OSE POHYBU portrétu vyloží druhá karta a dvojice se chová
// jako jedna souvislá dráha o 10 slotech. Karty se překrývají o 0,07 výšky karty
// (5 nábojů = 0,93 výšky), takže rozestup nábojů zůstane přes obě karty stejný.
//
// `maxCards: 1` je pro kompaktní sloupec soupeře (mobil): ten je široký přesně jednu
// kartu, druhá by ho zdvojnásobila a řada 7 sloupců by se nevešla – přebytek se tam
// ukáže číslem (`counter`).
//
// Pro maxHealth ≤ 5 vrací pixelově dnešní stav (jedna karta, `step` beze změny).
const LIVES_PER_CARD = 5;
function livesTrack(maxHealth, scale, maxCards) {
    const step = CARD_ART_H * scale * 0.93 / LIVES_PER_CARD;
    const need = Math.max(1, Math.ceil((Number(maxHealth) || 0) / LIVES_PER_CARD));
    const cards = Math.min(Math.max(1, maxCards || 2), need);
    return {
        cards, step,
        slots: cards * LIVES_PER_CARD,
        // Posun i-té karty od té nulté v ose pohybu portrétu.
        cardOff: LIVES_PER_CARD * step,
        // Dráha na životy nestačí (kompaktní sloupec) → hodnota se dopíše číslem.
        counter: need > cards,
    };
}

// Kolikátý slot dráhy portrét obsadí. Nad kapacitu dráhy se zastaví na jejím konci
// (číslo pak drží pravdu za něj) – jinak by v kompaktním sloupci vyjel k sousedovi.
function livesSlot(track, health) {
    return Math.max(0, Math.min(track.slots, Number(health) || 0));
}

// ── Můj blok životů se musí vejít nad sebe (Divoký západ – Big Spencer) ──────
// Blok „karty životů + portrét" roste s každým životem o jeden náboj a u postav nad
// 7 životů (Big Spencer 9, jako šerif 10) by dosáhl až na odhazovací balíček nad ním.
// Celý blok se proto zmenší – zarovnaný DOLŮ, tedy spodní hrana nulté karty zůstává na
// svém místě – a jak Spencer o životy přichází, zase se plynule vrací do plné velikosti
// (bug 42). Do 7 životů vrací 1, takže je to pro každou jinou postavu no-op.
// Týká se to schválně jen MOJÍ zóny: u soupeřů blok roste do volného prostoru.
function livesFitScale(L, health) {
    const top = (L || LAYOUT_DESKTOP).livesTopY;
    if (!top) return 1;
    const scale = L.scaleMe;
    const step = CARD_ART_H * scale * 0.93 / LIVES_PER_CARD;
    const blockH = CARD_ART_H * scale + Math.max(0, Number(health) || 0) * step;
    const avail = L.myBaseY + CARD_ART_H * scale / 2 - top;
    return Math.max(0.2, Math.min(1, avail / blockH));
}

// Geometrie MOJÍ dráhy životů po případném zmenšení: měřítko, střed nulté karty
// (zarovnáno dolů, takže spodní hrana zůstává na myBaseY + půl karty) a dráha
// přepočítaná na to měřítko. `fitOverride` slouží k dopočtu PŘEDCHOZÍ geometrie,
// ze které blok doklouzá do nové (view/board.js).
function myLivesGeom(L, health, maxHealth, fitOverride) {
    const fit = fitOverride != null ? fitOverride : livesFitScale(L, health);
    const scale = L.scaleMe * fit;
    return {
        fit, scale,
        baseY: L.myBaseY + CARD_ART_H * (L.scaleMe - scale) / 2,
        track: livesTrack(maxHealth, scale),
    };
}

// Kolik karet dráhy je vidět TEĎ. Druhá se vykládá, až je na ní kam jet – tedy od
// 6 životů výš; při přesných 5 leží portrét přesně na jejím místě, takže ji stejně
// zakrývá, a pod 5 by jen zabírala místo (bug 56). Kapacita dráhy (`track.cards`,
// počítaná z maxHealth) zůstává stropem: Big Spencer zraněný na 3 životy má jednu
// kartu, ale portrét pořád jede po stejném vzorci.
function livesCardsShown(track, health) {
    const h = Math.max(0, Number(health) || 0);
    return Math.max(1, Math.min(track.cards, Math.ceil(h / LIVES_PER_CARD)));
}

// Krajní soupeři se „přilepí" na okraj jeviště: kotvy se vodorovně roztáhnou tak, aby
// levá/pravá zůstaly stejně daleko od OKRAJE (oppEdgeMargin) jako dnes od kraje plátna
// a prostřední se mezi ně rovnoměrně rozestoupily. Střed (960) zůstává středem.
// Na 16:9 vrací původní pole beze změny (žádná alokace, žádný posun).
function stretchAnchors(row, L, stage) {
    const st = stage || currentStage();
    if (!row || !row.length || st.w === STAGE_BASE_W) return row || [];
    const m = (L || LAYOUT_DESKTOP).oppEdgeMargin;
    const inner = STAGE_BASE_W - 2 * m;
    if (!(inner > 0)) return row;
    const k = (st.w - 2 * m) / inner;
    return row.map(a => ({ ...a, x: Math.round(st.left + m + (a.x - m) * k) }));
}

// ── Kompaktní řada soupeřů (mobilní profil) ──────────────────────────────────
// Soupeři nesedí kolem stolu, ale stojí v jedné řadě nahoře – jeden sloupec na
// soupeře. Uvolní to oba boky i spodek pro moji zónu a hlavně dá vyloženým kartám
// soupeřů vlastní řadu (dnes jsou namačkané u okraje plátna).
//
//   ┌──────── colW ─────────┐
//   │ [životy+portrét ▶]    │  řada A: karta životů OTOČENÁ (jako soupeř vlevo),
//   │ 🂠🂠🂠                  │  řada H: vějíř rubů ruky (menší, ale pořád karty)
//   │        Franta         │  jméno + ⏳ stav (řádky rezervované vždy)
//   │ [c1][c2][c3]          │  vyložené karty – jedna řada, od 4. s překryvem
//   └───────────────────────┘
//
// Měřítko se odvozuje ze ŠÍŘKY sloupce (aby řada vyložených karet sloupec přesně
// vyplnila) a stropí se VÝŠKOU pásma. Řada karet je vždy jedna: druhá by přetekla
// na balíčky, a překryv od 4. karty je čitelnější než o čtvrtinu menší karty.
const COMPACT = {
    pad: 40,          // odsazení celé řady od okraje jeviště
    colPad: 8,        // vnitřní okraj sloupce
    gap: 8,           // mezera mezi vyloženými kartami
    rowGap: 8,        // mezera mezi řadami uvnitř sloupce
    nameH: 30, statusH: 26,
    // minScale je PODLAHA (Math.max), takže při 7 soupeřích (8 hráčů) na jevišti 1920 px
    // vyšroubovala měřítko nahoru na 0,24, jenže do sloupce 262,9 px se řada tří karet
    // v téhle velikosti nevejde (potřebuje 266) a přetékala k sousedovi. Na 0,22 se
    // podlaha uplatní až hluboko za reálnými počty; pro 1–6 soupeřů je to no-op (tam
    // vychází šířkové měřítko 0,28 a víc).
    maxColW: 560, minScale: 0.22, maxScale: 0.38,
    perRow: 3,        // kolik vyložených karet se vejde vedle sebe bez překryvu
    fanScale: 0.46,   // měřítko rubu v ruce vůči kartě soupeře
    fanFrac: 0.35, fanMax: 26,   // rozteč vějíře (jako oppFanFrac/oppFanMax u okruhu)
};

// Rozměry kompaktní řady pro daný počet soupeřů. Čistý výpočet – volá ho renderer
// (view/board.js) i zacílení animací (positions.js), takže se nemůžou rozejít.
function compactMetrics(oppCount, L, stage) {
    const st = stage || currentStage();
    const P = L || LAYOUT_DESKTOP;
    const C = COMPACT;
    const n = Math.max(1, Math.floor(oppCount) || 1);
    const colW = Math.min(C.maxColW, (st.w - 2 * C.pad) / n);
    const sW = (colW - 2 * C.colPad - (C.perRow - 1) * C.gap) / (C.perRow * CARD_ART_W);
    // Na jevišti vyšším než 16:9 (úzké okno) je nahoře plocha navíc – st.top je záporné.
    // Režim „celý stůl" (`tableShift`): jeviště naroste nahoru o D a řada se o D posune
    // s ním – končí o D výš a pod ní leží pás vlaku. Velikost řady se tím nemění.
    const bandH = (P.oppBandH || 435) - (P.tableShift || 0) - st.top;
    const sH = (bandH - (3 * C.rowGap + C.nameH + C.statusH)) /
               (CARD_ART_W + CARD_ART_H * C.fanScale + CARD_ART_H);
    const scale = Math.max(C.minScale, Math.min(C.maxScale, sW, sH));
    return {
        n, colW, scale,
        // Sloupce se vejdou-li s rezervou (málo soupeřů), řada se vystředí.
        startX: st.left + (st.w - n * colW) / 2,
        top: st.top + (P.oppTop || 16),
        cardW: CARD_ART_W * scale,
        cardH: CARD_ART_H * scale,
        fanScale: C.fanScale * scale,
    };
}

// Kotva soupeře = STŘED jeho karty životů (stejný význam jako u okruhu), aby se
// zbytek kódu (portrét po nábojích, hvězda, animace) choval jako u strany 'left'.
function compactAnchors(oppCount, L, stage) {
    const m = compactMetrics(oppCount, L, stage);
    const out = [];
    for (let i = 0; i < m.n; i++) {
        out.push({
            x: m.startX + i * m.colW + COMPACT.colPad + m.cardH / 2,
            y: m.top + m.cardW / 2,
            side: 'compact',
        });
    }
    return out;
}

// Levý okraj sloupce, ve kterém kotva leží (z ní se odvozuje všechno ostatní).
function compactColLeft(anchor, m) { return anchor.x - COMPACT.colPad - m.cardH / 2; }
function compactColCenter(anchor, m) { return compactColLeft(anchor, m) + m.colW / 2; }

// Rozestup vyložených karet: do `perRow` se vejdou vedle sebe, od další se zmenšuje,
// aby řada nevylezla ze sloupce (nesmí zasáhnout souseda ani balíčky pod sebou).
function compactBoardStep(count, m) {
    const k = Math.max(1, count);
    if (k < 2) return 0;
    const avail = m.colW - 2 * COMPACT.colPad - m.cardW;
    return Math.min(m.cardW + COMPACT.gap, avail / (k - 1));
}
function compactBoardPos(anchor, idx, count, m) {
    const C = COMPACT;
    return {
        x: compactColLeft(anchor, m) + C.colPad + m.cardW / 2 + idx * compactBoardStep(count, m),
        y: anchor.y + m.cardW / 2 + 3 * C.rowGap + CARD_ART_H * m.fanScale
           + C.nameH + C.statusH + m.cardH / 2,
    };
}

// Vějíř rubů ruky – pořád skutečné karty, jen menší (žádné číslo místo nich).
function compactHandPos(anchor, slot, count, m) {
    const C = COMPACT;
    const k = Math.max(1, count);
    const cw = CARD_ART_W * m.fanScale;
    const avail = m.colW - 2 * C.colPad - cw;
    const step = k > 1 ? Math.min(cw * C.fanFrac, C.fanMax, avail / (k - 1)) : 0;
    return {
        x: compactColLeft(anchor, m) + C.colPad + cw / 2 + slot * step,
        y: anchor.y + m.cardW / 2 + C.rowGap + CARD_ART_H * m.fanScale / 2,
    };
}

// Horní okraj jmenovky (text má origin 0.5, 0); ⏳ stav sedí o nameH níž.
function compactNameY(anchor, m) {
    return anchor.y + m.cardW / 2 + 2 * COMPACT.rowGap + CARD_ART_H * m.fanScale;
}

// Měřítko, ve kterém leží karty soupeře. U okruhu pevné z profilu, u kompaktní řady
// dopočítané ze šířky sloupce – ptát se přes tohle, ne na L.scaleOpp napřímo.
function oppScale(L, oppCount, stage) {
    const P = L || LAYOUT_DESKTOP;
    if (P.oppMode !== 'compact') {
        const byCount = P.oppScaleByCount && P.oppScaleByCount[oppCount];
        return byCount || P.scaleOpp;
    }
    return compactMetrics(oppCount, P, stage).scale;
}

// Měřítko karty v RUCE hráče. U okruhu je shodné s vyloženými kartami (proto se dosud
// nerozlišovalo), u kompaktní řady je vějíř rubů menší – jinak by se sloupec nevešel.
// Letící karta musí na hand slot dosednout v TOMHLE měřítku, ne v oppScale.
function handCardScale(L, oppCount, isSelf, stage) {
    const P = L || LAYOUT_DESKTOP;
    if (isSelf) return P.scaleHand || P.scaleMe;
    if (P.oppMode !== 'compact') return oppScale(P, oppCount, stage);
    return compactMetrics(oppCount, P, stage).fanScale;
}

// Profil dopočítaný na dané jeviště. Na 16:9 vrací TÝŽ objekt (identita), takže PC ve
// fullscreenu je pixelově dnešní stav. Volá se z applyStage (game.js), výsledek jde do
// App.layout → currentLayout(), ze kterého kreslí view/board.js i positions.js.
function resolveLayout(profile, stage) {
    const L = profile || LAYOUT_DESKTOP;
    const st = stage || currentStage();
    if (st.w === STAGE_BASE_W) return L;
    const out = {
        ...L,
        handEndX: st.right - L.handEndMargin,
        boardMaxPerRow: boardRowLimit(L, st),
    };
    // Co se na mobilu lepí na okraj: začátek ruky (jde přes celou šířku) a sloupec
    // akčních tlačítek. Na desktopu jsou *Margin null → zůstávají pevné hodnoty.
    if (L.handStartMargin != null) out.handStartX = st.left + L.handStartMargin;
    if (L.btnMargin != null) { out.btnEndX = st.right - L.btnMargin; out.btnAbilX = st.right - L.btnMargin; }
    return out;
}
// ── Balíčky událostí (High Noon, A Fistful of Cards, Divoký západ) ───────────
// Kde na stole leží rub balíčku a hromádka odkrytých karet. Pozice ZÁVISÍ na tom, která
// rozšíření se zrovna hrají, takže to nejsou konstanty: hraje-li se jen jedno, sedí na
// klasickém místě vpravo od odhozu (dnešní stav High Noonu). Hrají-li se obě, srovnají
// se na desktopu nad sebe (Fistful nahoře, High Noon o půl rozteče níž), na mobilu se
// místo toho Fistful zrcadlí doleva od dobíracího balíčku – svislé pásmo mezi kompaktní
// řadou soupeřů a mojí zónou má jen 220 px a dvě řady karet potřebují 320.
//
// Divoký západ je třetí sloupec a leží VLEVO: bere levý pár (ffPileX/ffActiveX), a jen
// když ho drží Fistful (mobil se zapnutým High Noonem), posune se o krok dál doleva na
// wwsPileX/wwsActiveX. Na desktopu levý pár volný vždycky je, takže Divoký západ nemění
// pixel na dnešním rozložení High Noonu ani Fistfulu.
//
// Vrací i `stacked`, podle kterého se při hokynářství sloupce zvednou o řadu víc
// (jinak by na spodku platné karty ležela řada rozdaných karet). Řídí se dál jen podle
// High Noonu a Fistfulu – levé sloupce nad sebou nikdy nejsou.
function eventPileSlots(L, hnOn, ffOn, wwsOn) {
    const classic = { deckX: L.hnPileX, activeX: L.hnActiveX, y: L.pileY };
    const left = { deckX: L.ffPileX, activeX: L.ffActiveX, y: L.pileY };
    const farLeft = { deckX: L.wwsPileX, activeX: L.wwsActiveX, y: L.pileY };
    // Fistful drží levý pár jen tehdy, když se s High Noonem nesrovnává nad sebe.
    const ffOnLeft = !!(hnOn && ffOn) && L.eventStack === 'horizontal';
    const wws = wwsOn ? (ffOnLeft ? farLeft : left) : null;
    if (!hnOn || !ffOn) {
        return { hn: hnOn ? classic : null, ff: ffOn ? classic : null, wws, stacked: false };
    }
    if (L.eventStack === 'horizontal') {
        return { hn: classic, ff: left, wws, stacked: false };
    }
    const half = L.eventRowGap / 2;
    return {
        hn: { ...classic, y: L.pileY + half },
        ff: { ...classic, y: L.pileY - half },
        wws,
        stacked: true,
    };
}

// Zlatá horečka: kde na stole leží rub balíčku vybavení. Na rozdíl od balíčků událostí
// nemá „aktivní" kartu – nabídka obchodu se otevírá překryvným oknem. Zvedá se přesně
// jako balíčky (řada rozdaných karet hokynářství sahá při 8 hráčích až na x 1429).
// V režimu „celý stůl" leží rub i nabídka v pásu uprostřed stolu (`shopBand`, tableBand).
function gearSlot(L) {
    const P = L || LAYOUT_DESKTOP;
    const B = P.shopBand;
    if (B) return { x: B.deck.x, y: B.deck.y, scale: B.scale };
    return { x: P.gearPileX, y: P.pileY, scale: P.scaleDeck };
}

// Ozbrojení a nebezpeční: zásoba žetonů nabití – pyramida až 6 kostiček (3-2-1) a pod ní
// počet. Leží v mezeře MEZI dobíracím balíčkem a odhozem (x 919–1001 na obou profilech),
// takže nezabírá místo, o které se přetahují balíčky událostí, obchod Zlaté horečky ani
// řada Pokeru. `cube` = šířka kostičky, `pyramidBottom` / `labelY` = posun spodní řady
// a popisku od středu, `rect` = obálka pro invarianty (test/positions.test.js).
// `gold` = hraje se i Zlatá horečka: pod pyramidou leží hromádka valounů (nuggetSupplySlot),
// takže se zásoba žetonů o kus zvedne.
const AD_SUPPLY_CUBE = 20, AD_SUPPLY_GOLD_LIFT = 34;
function adSupplySlot(L, gold = false) {
    const P = L || LAYOUT_DESKTOP;
    const x = P.centerX, y = P.pileY - (gold ? AD_SUPPLY_GOLD_LIFT : 0);
    return { x, y, cube: AD_SUPPLY_CUBE, pyramidBottom: 5, labelY: 38,
             rect: { x0: x - 30, x1: x + 30, y0: y - 34, y1: y + 52 } };
}

// ── Zlatá horečka: hromádky valounů ──────────────────────────────────────────
// Valoun na šířku `size` je vysoký size × NUGGET_ASPECT (poměr stran textury `nugget`).
const NUGGET_ASPECT = 90 / 72;

// Hromádka `n` valounů: kreslí se jich PŘESNĚ tolik, kolik jich je (strop nemá). Vrací
// posuny středů od středu spodní hrany hromádky ({ x, y, rot } – y záporné = nahoru),
// v pořadí kreslení. Řady se střídají po `cols` a `cols − 1`; co by přerostlo `maxH`, se
// svisle zhustí. Pozice k-tého valounu na `n` nezávisí, dokud se hromádka nezhustí,
// takže při příletu dalšího valounu ostatní neposkočí. Natočení je pevné podle pořadí.
function nuggetHeap(n, { size, cols, maxH }) {
    const c = Math.max(1, cols | 0), h = size * NUGGET_ASPECT;
    const out = [];
    for (let row = 0; out.length < (n | 0); row++) {
        const cnt = (row % 2 && c > 1) ? c - 1 : c;
        // Řada se plní od středu ke krajům: jediný valoun lichého základu leží uprostřed.
        const xs = Array.from({ length: cnt }, (_, i) => i - (cnt - 1) / 2)
            .sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
        for (const x of xs) {
            if (out.length >= n) break;
            out.push({ row, x: x * size * 0.84, rot: ((out.length * 47) % 31) - 15 });
        }
    }
    const rows = out.length ? out[out.length - 1].row : 0;
    const step = rows ? Math.min(size * 0.55, Math.max(0, maxH - h) / rows) : 0;
    return out.map(p => ({ x: p.x, y: -h / 2 - p.row * step, rot: p.rot }));
}

// Moje valouny leží v mezeře mezi kartou role a kartou životů. Na mobilu je mezera úzká
// (43 px proti 83), takže hromádka má jen dva sloupce. `y` = spodní hrana hromádky.
function myNuggetSlot(L) {
    const P = L || LAYOUT_DESKTOP;
    const gap = Math.abs(P.roleOffX) - CARD_ART_W * P.scaleMe;
    const wide = gap >= 70;
    return { x: P.livesX + P.roleOffX / 2, y: P.myBaseY + 48, size: wide ? 30 : 23, cols: wide ? 3 : 2,
             maxH: 130, labelY: P.myBaseY + 68, gap };
}

// Společná zásoba valounů: mezi dobíracím balíčkem a odhozem, pod žetony nabití
// (`withAd`), jinak uprostřed mezery. Zásoba nemá limit (R4), takže je hromádka jen
// ozdoba s pevným počtem – a cíl/zdroj letů valounů.
const NUGGET_SUPPLY = { n: 9, size: 21, cols: 4, maxH: 54 };
function nuggetSupplySlot(L, withAd = false) {
    const P = L || LAYOUT_DESKTOP;
    const x = P.centerX, y = P.pileY + (withAd ? 78 : 27);   // spodní hrana hromádky
    return { x, y, ...NUGGET_SUPPLY,
             rect: { x0: x - 41, x1: x + 41, y0: y - NUGGET_SUPPLY.maxH, y1: y } };
}

// Údolí stínů – Poker: řada vyložených karet, ze které si hráč bere (fáze POKER_TAKE),
// i místo, kam ji přiveze cinematika poker_reveal a odkud ji odveze poker_take. `y` je
// střed karty, `labelY` střed jmenovky „kdo kartu vyložil" pod ní a `lift` o kolik se
// označená karta zvedne. Vodorovně dává střed i-té z `n` karet pokerSlotX.
const POKER_LABEL_GAP = 18, POKER_LIFT = 24;
function pokerRow(L) {
    const P = L || LAYOUT_DESKTOP;
    return { y: P.pokerRowY, scale: P.pokerScale, stepX: P.pokerStepX,
             labelY: P.pokerRowY + CARD_ART_H * P.pokerScale / 2 + POKER_LABEL_GAP,
             lift: POKER_LIFT };
}
// Řada je vystředěná na střed stolu (jako Rum).
function pokerSlotX(L, i, n) {
    const P = L || LAYOUT_DESKTOP;
    return 960 + (i - (Math.max(1, n) - 1) / 2) * P.pokerStepX;
}

// Velká vlaková loupež: geometrie pásu vlaku (plán §2.13 B). Pás má vlevo malý rub
// balíčku vagonů, za ním sloupce: 3 čekající vagony, `n` stanic a konečná. Sloupec
// `col(c)` dává střed x; stanice `s` je sloupec 3 + s, lokomotiva na pozici `pos` taky
// 3 + pos (pos === n = konečná) a vagon i pod stanicí pos − 1 − i (čekající vagony padnou
// do sloupců 0–2). Nahoře cedule stanic (signY = střed, signH výška), pod ní ořez spodního
// pruhu karet vlaku (carY = HORNÍ hrana ořezu, carH jeho výška). `crop` = obdélník ořezu
// jako zlomek výšky karty (vlak na kolejích ve spodním pruhu artu, ladí se na jednom místě).
const GTR_TRAIN_CROP = { y: 0.575, h: 0.255 };
const GTR_DECK_W = 48, GTR_COL_MAX = 92, GTR_SIGN_H = 28, GTR_SIGN_GAP = 6;
function trainStrip(L, n) {
    const P = L || LAYOUT_DESKTOP;
    const A = P.gtrArea || LAYOUT_DESKTOP.gtrArea;
    const cols = 3 + Math.max(1, n) + 1;
    const colW = Math.min(GTR_COL_MAX, (A.x1 - A.x0 - GTR_DECK_W) / cols);
    const left = A.x0 + GTR_DECK_W;
    const carH = colW * (CARD_ART_H / CARD_ART_W) * GTR_TRAIN_CROP.h;   // karta v šířce sloupce
    return {
        kind: A.kind, rect: { x0: A.x0, x1: A.x1, y0: A.y0, y1: A.y1 },
        cols, colW, left,
        col: (c) => left + colW * (c + 0.5),
        deckX: A.x0 + GTR_DECK_W / 2, deckY: (A.y0 + A.y1) / 2,
        signY: A.y0 + GTR_SIGN_H / 2, signH: GTR_SIGN_H,
        carY: A.y0 + GTR_SIGN_H + GTR_SIGN_GAP, carH,
        endX: left + colW * (cols - 1),          // levá hrana sloupce konečné (zarážka)
        crop: GTR_TRAIN_CROP,
    };
}

// ── „Celý stůl": vlak a obchod Zlaté horečky v pásu (plán vlaku §2.13 A) ─────────────────────────
// Vlak leží uprostřed stolu jako ve fyzické hře: řada CELÝCH karet stanic a pod ní řada
// karet vlaku (lokomotiva + vagony), vagon překrývá spodní třetinu stanice (cena nahoře
// zůstane vidět). Místo pro pás vznikne tak, že se soupeři s kotvou nad TABLE_SHIFT_Y
// (horní řada, u 5+ hráčů i horní boční) posunou o `D` nahoru – i se vším, co k nim patří
// (positions.js getOpponentAnchors) – a jeviště o `D` naroste (computeStage extraTop).
// Celá scéna se tím rovnoměrně oddálí, žádné souřadnice se nemění.
//
// Hranice jsou změřené na plném stole (soupeři s 7 kartami v ruce, 6 na stole,
// desktop 16:9): kde končí horní skupina a kde začíná zbytek (spodní boční soupeři,
// balíčky). Invariant hlídá test/positions.test.js („celý stůl: …").
//   4 hráči: boční soupeři sedí v půli výšky (y 326–900) → pás jen mezi nimi.
const TABLE_SHIFT_Y = 400;
const TABLE_TOP_END   = { 3: 363, 4: 363, 5: 363, 6: 407, 7: 407, 8: 396 };
const TABLE_LOW_START = { 3: 455, 4: 455, 5: 420, 6: 445, 7: 445, 8: 455 };
const TABLE_NARROW    = { 4: [400, 1520] };
// `pileStack`: plný dobírací balíček se všemi rozšířeními (~200 karet po 0,25 px, hromádka
// roste od středu nahoru) vyčnívá nad svůj střed o tolik – pás se musí vejít nad něj.
// `shopGap`: mezera mezi vlakem a obchodem Zlaté horečky.
const GTR_BAND = { scaleMax: 0.3, pad: 8, overlap: 2 / 3, margin: 8, edge: 24, pileStack: 26, shopGap: 24 };

// Je v tomhle profilu režim „celý stůl" k dispozici? V okruhu (PC) i v kompaktní řadě
// (mobil, jen na přání – výchozí je tam jízdní řád, R23). Na mobilu se posune CELÁ řada
// soupeřů (compactMetrics odečte `tableShift` od její výšky) a pás vznikne mezi ní
// a balíčky přes celou šířku jeviště, i při 4 hráčích.
function tableBandSupported(L) { return !!L && (L.oppMode === 'ring' || L.oppMode === 'compact'); }

// Pás pro `total` hráčů a `n` stanic (0 = bez vlaku) na jevišti `st`; `shop` = leží v něm
// i obchod Zlaté horečky (rub + 3 nabídky) napravo od vlaku. null = není co kreslit.
// Vrací i `D` – o kolik se horní skupina posune a jeviště naroste.
// Obchod je řada 4 karet; jen ve 4 hráčích vedle vlaku (úzký pás mezi bočními soupeři)
// se skládá 2×2, jinak by se karty celého pásu zmenšily skoro o třetinu.
function tableBand(L, total, n, st, shop = false) {
    if (!(n > 0)) n = 0;
    if (!tableBandSupported(L) || !(n || shop) || !(total >= 2)) return null;
    const S = st || STAGE_BASE;
    const compact = L.oppMode === 'compact';
    // Kompaktní řada končí na oppTop + oppBandH (440) bez ohledu na počet hráčů.
    const topEnd = compact ? (L.oppTop || 16) + (L.oppBandH || 435) : (TABLE_TOP_END[total] ?? 407);
    const pileTop = L.pileY - CARD_ART_H * L.scaleDeck / 2 - GTR_BAND.pileStack;
    const low = compact ? pileTop : Math.min(TABLE_LOW_START[total] ?? 445, pileTop);
    const narrow = compact ? null : TABLE_NARROW[total];
    const x0 = narrow ? narrow[0] : S.left + GTR_BAND.edge;
    const x1 = narrow ? narrow[1] : S.right - GTR_BAND.edge;
    // Sloupce: balíček stanic, balíček vagonů, 3 čekající, n stanic, konečná (karty tam
    // nejsou, jen tam dojede lokomotiva). Balíčky leží vedle sebe, každý ve výšce své
    // řady, aby se nepřekrývaly (hlášení 118). Šířka ze ZÁKLADNÍ šířky
    // jeviště, ať `D` (a tím jeviště) nezávisí na jevišti samém.
    const bx0 = narrow ? narrow[0] : GTR_BAND.edge, bx1 = narrow ? narrow[1] : STAGE_BASE_W - GTR_BAND.edge;
    const cols = n ? n + 6 : 0;
    const shopCols = !shop ? 0 : (n && narrow ? 2 : 4), shopRows = shopCols === 2 ? 2 : 1;
    const gap = n && shop ? GTR_BAND.shopGap : 0;
    const colW = Math.min(CARD_ART_W * GTR_BAND.scaleMax + GTR_BAND.pad, (bx1 - bx0 - gap) / (cols + shopCols));
    const scale = (colW - GTR_BAND.pad) / CARD_ART_W;
    const cardW = CARD_ART_W * scale, cardH = CARD_ART_H * scale;
    const trainOff = Math.round(cardH * GTR_BAND.overlap);
    const trainH = n ? cardH + trainOff : 0;
    const shopH = shop ? shopRows * cardH + (shopRows - 1) * GTR_BAND.pad : 0;
    const h = Math.max(trainH, shopH) + 2 * GTR_BAND.margin;
    let D = Math.max(0, Math.ceil(h - (low - topEnd)));
    D += D % 2;
    const y0 = topEnd - D, y1 = low;
    const midY = (y0 + y1) / 2;
    const stY = midY - trainH / 2 + cardH / 2;
    const center = narrow ? (x0 + x1) / 2 : (L.centerX || 960);
    const bandLeft = center - (cols * colW + gap + shopCols * colW) / 2;
    const stX = bandLeft + colW / 2;
    const deckX = stX + colW;
    const left = deckX + colW / 2;          // levá hrana 1. čekajícího sloupce
    // Obchod: 0 = rub balíčku vybavení, 1–3 = nabídka (po řádcích).
    const shopX = bandLeft + cols * colW + gap;
    const cell = (k) => ({
        x: shopX + colW * (k % shopCols + 0.5),
        y: midY - shopH / 2 + cardH / 2 + Math.floor(k / shopCols) * (cardH + GTR_BAND.pad),
    });
    const shopBand = !shop ? null : {
        scale, cardW, cardH, deck: cell(0), row: [cell(1), cell(2), cell(3)],
        rect: { x0: shopX, x1: shopX + shopCols * colW, y0: midY - shopH / 2, y1: midY + shopH / 2 },
    };
    return {
        kind: 'band', D, shop: shopBand, rect: { x0, x1, y0, y1 },
        cols: n + 4, colW, left, scale, cardW, cardH,
        // Sloupce jako u trainStrip: 0–2 čekající, 3…3+n−1 stanice, 3+n konečná.
        col: (c) => left + colW * (c + 0.5),
        deckX, deckY: stY + trainOff,
        stX, stY, trY: stY + trainOff,
        endX: left + colW * (n + 3),
    };
}

// Rozložení s pásem: horní skupina o `D` výš (positions.js getOpponentAnchors), balíčky
// událostí vedle sebe (srovnané nad sebou by pás přetnuly) a geometrie pásu `gtrBand`.
// Levé sloupce událostí se oproti mobilnímu vzoru přisunou o 10 px k sobě a od kraje:
// na 4:3 se čtyřmi hráči by jinak Divoký západ ležel na stole levého soupeře.
// `D` se počítá ze základní šířky, takže ho applyStage (game.js) zná dřív než jeviště.
// `gtrBand` je jen s vlakem, `shopBand` jen s obchodem Zlaté horečky.
function withTableBand(L, total, n, stage, shop = false) {
    const B0 = tableBand(L, total, n, null, shop);
    if (!B0) return L;
    // Mobil má balíčky událostí vedle sebe už ve svém profilu – zůstávají, jak jsou.
    const out = L.oppMode === 'compact' ? { ...L, tableShift: B0.D }
        : { ...L, tableShift: B0.D, eventStack: 'horizontal',
            ffPileX: 760, ffActiveX: 650, wwsPileX: 550, wwsActiveX: 450 };
    const B = tableBand(out, total, n, stage, shop);
    if (n > 0) out.gtrBand = B;
    if (B.shop) out.shopBand = B.shop;
    return out;
}

// Režim stolu: 'full' (celý stůl) | 'compact'. Uložená volba vyhrává; jinak je na PC
// výchozí celý stůl a na mobilu kompaktní (rozhodl uživatel, R23).
function pickTableMode(stored, L) {
    if (stored === 'full' || stored === 'compact') return stored;
    return L && L.oppMode === 'ring' ? 'full' : 'compact';
}

// Druhé tlačítko k vybrané kartě (Údolí stínů – „DVOJITÁ RÁNA: zrušit", Zlatá horečka
// – „ZA VALOUN") patří o řádek NAD
// slot tlačítka schopností (`abilX` = jeho x, i s posunem za dvojici Greygoryho). Na
// mobilu je ale nad ním „Ukončit tah" (obě tlačítka jsou ve sloupci u pravého okraje),
// takže jde ještě o řádek výš. Šířka je pevná (ABIL_EXTRA_W) – kreslí ho view/board.js.
const ABIL_EXTRA_W = 340, END_BTN_W = 260;
function abilExtraSlot(L, abilX) {
    const P = L || LAYOUT_DESKTOP;
    const x = abilX == null ? P.btnAbilX : abilX;
    const step = P.btnH + 12;
    let y = P.btnAbilY - step;
    const sameCol = Math.abs(P.btnEndX - x) < (END_BTN_W + ABIL_EXTRA_W) / 2;
    if (sameCol && Math.abs(P.btnEndY - y) < P.btnH + 12) y = P.btnEndY - step;
    return { x, y, w: ABIL_EXTRA_W, h: P.btnH };
}

// O kolik se sloupce událostí zvednou při cinematice hokynářství. Řada rozdaných karet
// leží `storeRowOffY` pod balíčky, takže při svislém srovnání nad sebe by na spodní
// sloupec dosáhla – zvedají se proto o kus víc než balíčky.
//
// Přirozená hodnota je „o půl rozteče víc" – spodní sloupec pak skončí přesně tam, kde
// je zvednutý balíček dnes. Jenže tím vyjede horní sloupec na karty vyložené před horním
// soupeřem, takže se z posunu kus ubere (EVENT_STORE_SLACK). Obě omezení se totiž o 5 px
// kříží a nejde jim vyhovět naráz; takhle zůstane na každé straně necelý 3px překryv,
// tedy pod hranicí viditelnosti. Platí to jen po dobu cinematiky hokynářství – v klidu
// mají sloupce místa dost (hlídá test/positions.test.js).
const EVENT_STORE_SLACK = 40;
//
// Přídavek se musí přičítat POSTUPNĚ, ne skokem: animatePileLift (game.js) tweenuje
// storeLift z 0 na L.storeLift, a kdyby přídavek naskočil celý hned s prvním tickem,
// sloupce událostí by na začátku i na konci cinematiky poskočily o 45 px (bug 13).
// Poměr k plnému zvednutí nechává obě krajní polohy přesně tam, kde byly.
function eventPileLift(L, storeLift, stacked) {
    if (!storeLift) return 0;
    if (!stacked) return storeLift;
    const full = L.storeLift || 0;
    const t = full > 0 ? Math.min(1, Math.max(0, storeLift / full)) : 1;
    return storeLift + t * (L.eventRowGap / 2 - EVENT_STORE_SLACK);
}

// Profil, který právě platí. Mimo prohlížeč (testy, server) vždy desktopový.
function currentLayout() {
    return (typeof App !== 'undefined' && App && App.layout) || LAYOUT_DESKTOP;
}

// Který profil zapnout. Čistá funkce, ať jde otestovat bez prohlížeče.
//   query  – ?ui=mobile / ?ui=desktop (testování mobilního režimu na PC)
//   stored – localStorage.bangUiMode: 'big' | 'normal' (ruční přepínač hráče)
//   width  – šířka plátna v CSS px, coarse – dotykové ovládání
function pickLayoutProfile(opts) {
    const o = opts || {};
    if (o.query === 'mobile' || o.query === 'desktop') return o.query;
    if (o.stored === 'big') return 'mobile';
    if (o.stored === 'normal') return 'desktop';
    const w = Number(o.width);
    if (!(w > 0)) return 'desktop';
    if (w < 820) return 'mobile';
    if (o.coarse && w < 1100) return 'mobile';
    return 'desktop';
}

// Má se hráče na začátku zeptat, jestli chce PC, nebo mobilní rozložení? Ptáme se jen
// tam, kde je odpověď nejistá (dotykový displej nebo úzké okno) a jen dokud si hráč
// nevybral – volba se pamatuje v localStorage.bangUiMode (viz pickLayoutProfile).
// Testovací ?ui= v adrese má přednost před vším, takže se v něm neptáme vůbec.
function shouldAskLayout(opts) {
    const o = opts || {};
    if (o.query === 'mobile' || o.query === 'desktop') return false;
    if (o.stored === 'big' || o.stored === 'normal') return false;
    const w = Number(o.width);
    if (o.coarse) return true;
    return w > 0 && w < 820;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        STAGE_BASE_W, STAGE_BASE_H, STAGE_MAX_W, STAGE_MAX_H,
        CARD_ART_W, CARD_ART_H,
        computeStage, stageCoverSize,
        LAYOUT_PROFILES, getLayout, currentLayout, pickLayoutProfile, shouldAskLayout,
        resolveLayout, stretchAnchors, boardRowLimit, myHandRow, myHandSlotX,
        boardBand, boardSlot,
        gearSlot, adSupplySlot, nuggetHeap, NUGGET_ASPECT, myNuggetSlot, nuggetSupplySlot, pokerRow, pokerSlotX, abilExtraSlot, ABIL_EXTRA_W,
        GTR_TRAIN_CROP, trainStrip,
        TABLE_SHIFT_Y, TABLE_TOP_END, TABLE_LOW_START, tableBand, tableBandSupported, pickTableMode, withTableBand,
        stageCX, stageCY,
        GREY_SCALE, GREY_GAP, greyDetached, greyScale, greyStep, greyAbilShift,
        greyMySlot, greyOppSlot,
        LIVES_PER_CARD, livesTrack, livesSlot, livesCardsShown, livesFitScale, myLivesGeom,
        COMPACT, compactMetrics, compactAnchors, compactColLeft, compactColCenter,
        compactBoardStep, compactBoardPos, compactHandPos, compactNameY,
        oppScale, handCardScale,
        eventPileSlots, eventPileLift,
    };
}
