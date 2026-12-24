// view/train.js — Velká vlaková loupež: textury vlaku a jeho kreslení na stole.
// Plán: docs/vlakova-loupez-plan.md §2.13 B (kompaktní stůl) a §11 (assety).
//
// Fáze V0: vlak na stole. Na desktopu pás z ořezů spodního pruhu karet (vlak na kolejích
// tvoří souvislý vlak) s cedulemi stanic nad ním, na mobilu „jízdní řád" (úzká kapsa
// vlevo od balíčků). Celé karty ukáže zoom po podržení kurzoru. Geometrie je
// v core/layout.js (trainStrip), invarianty v test/positions.test.js.
//
// Fáze V1: klik na pás / jízdní řád otevře okno „Vlak" (renderGtrTrainOverlay): celé
// karty stanic a vlaku, výběr vagonu, platba, posun zdarma a komu vagon vyložit. Co je
// legální, říká VÝHRADNĚ core/trainRobbery.js (gtrTakeOk, gtrPayOk, gtrPlaceTargets) –
// týmiž dotazy se ptá server i bot. Animace jízdy a braní (playGtrAdvance, playGtrTake)
// a odchodu vagonu na balíček vagonů (gtrRailDeckPos) přehrává net/handlers.js.
//
// Textury (buildGtrTextures, volá loader rozšíření v game.js):
//   • vagon      → `card_<id>` (jako každá karta, takže až bude vagon ležet před hráčem,
//                  nakreslí ho stůl beze změny),
//   • lokomotiva → `gtr_loco_IRONHORSE` / `gtr_loco_LELAND`,
//   • stanice    → `gtr_st_<key>` (key = jméno stanice, např. `boom_town`).
// Dokud art chybí (`art: null` v cards.vlakova_loupez.json), peče se čitelný ŠTÍTEK –
// u vagonu a lokomotivy s kreslenou siluetou ve spodním pruhu, aby pás fungoval i bez artu.

// Klíč artu v cache (načítá loader rozšíření v game.js).
function gtrArtKey(kind, art) { return art ? `gtr_${kind}_art_${art}` : null; }
function gtrLocoTex(side) { return 'gtr_loco_' + side; }
function gtrStationTex(key) { return 'gtr_st_' + key; }
// Ruby balíčku vagonů a balíčku stanic (assety `carriage_back` / `station_back`).
const GTR_CAR_BACK = 'gtr_car_back', GTR_ST_BACK = 'gtr_st_back';

// Data rozšíření z Phaser cache (cards.vlakova_loupez.json).
function gtrClientData() {
    return (gameScene && gameScene.cache.json.get('cards_vlakova_loupez_data')) || null;
}

// Loader: art karet vlaku, stanic a lokomotivy. Hrací karty jdou cestou ostatních
// rozšíření (art_<slug> + marky), tady jen to, co do hlavního balíčku nepatří.
function gtrQueueArt(scene, data) {
    if (!data) return;
    (data.railcars || []).forEach(c => {
        const k = gtrArtKey('car', c.art);
        if (k && !scene.textures.exists(k)) loadAsset(scene, 'image', k, `${GTR_ART_DIR.railcars}/${c.art}.webp`);
    });
    (data.stations || []).forEach(s => {
        const k = gtrArtKey('st', s.art);
        if (k && !scene.textures.exists(k)) loadAsset(scene, 'image', k, `${GTR_ART_DIR.stations}/${s.art}.webp`);
    });
    Object.values((data.locomotive && data.locomotive.sides) || {}).forEach(side => {
        const k = gtrArtKey('loco', side.art);
        if (k && !scene.textures.exists(k)) loadAsset(scene, 'image', k, `${GTR_ART_DIR.locomotive}/${side.art}.webp`);
    });
    Object.entries(GTR_BACK_ART).forEach(([kind, art]) => {
        const k = gtrArtKey(kind, art);
        if (!scene.textures.exists(k)) loadAsset(scene, 'image', k, `${GTR_ART_DIR.backs}/${art}.webp`);
    });
}

// Upeče (nebo přemaluje do téže RenderTextury) jednu kartu vlaku: art přes celou kartu,
// jinak štítek. `opts.train` = kreslit siluetu vozu/lokomotivy do spodního pruhu.
function _gtrBake(scene, key, artKeyName, label, opts = {}) {
    const W = CARD_TEX_W, H = CARD_TEX_H;
    scene._gtrRTs = scene._gtrRTs || {};
    let rt = scene._gtrRTs[key];
    if (rt) rt.clear();
    else {
        if (scene.textures.exists(key)) scene.textures.remove(key);
        rt = scene.make.renderTexture({ width: W, height: H }, false);
        scene._gtrRTs[key] = rt;          // RT drží texturu → nedestruovat
        rt.saveTexture(key);
    }
    if (artKeyName && scene.textures.exists(artKeyName)) {
        const art = scene.make.image({ key: artKeyName, add: false }).setOrigin(0, 0);
        art.setDisplaySize(W, H);
        rt.draw(art, 0, 0); art.destroy();
        return;
    }
    // Štítek: papír v barvách karet vlaku (oranžová obloha, hnědý rám), jméno, text.
    const g = scene.make.graphics({ add: false });
    g.fillStyle(0xf0e2c4, 1).fillRoundedRect(0, 0, W, H, 18);
    g.fillStyle(opts.station ? 0x8fb4c9 : 0xe08a4a, 1).fillRect(10, H * 0.5, W - 20, H * 0.36);
    g.lineStyle(12, 0x7a4a24, 1).strokeRoundedRect(6, 6, W - 12, H - 12, 14);
    if (opts.train) {
        // Silueta ve spodním pruhu (GTR_TRAIN_CROP): skříň, střecha, kola a kolej.
        const y0 = H * GTR_TRAIN_CROP.y, h = H * GTR_TRAIN_CROP.h;
        g.fillStyle(0x2a1a10, 1);
        if (opts.loco) {
            g.fillRect(W * 0.12, y0 + h * 0.30, W * 0.62, h * 0.42);           // kotel
            g.fillRect(W * 0.12, y0 + h * 0.08, W * 0.22, h * 0.64);           // budka
            g.fillRect(W * 0.60, y0 + h * 0.06, W * 0.08, h * 0.26);           // komín
            g.fillTriangle(W * 0.74, y0 + h * 0.72, W * 0.92, y0 + h * 0.72, W * 0.74, y0 + h * 0.40);
        } else {
            g.fillRect(W * 0.06, y0 + h * 0.16, W * 0.88, h * 0.56);           // skříň
            g.fillRect(W * 0.03, y0 + h * 0.10, W * 0.94, h * 0.08);           // střecha
            g.fillStyle(0xf3d27a, 1);
            for (let k = 0; k < 4; k++) g.fillRect(W * (0.14 + k * 0.2), y0 + h * 0.28, W * 0.1, h * 0.18);
            g.fillStyle(0x2a1a10, 1);
        }
        [0.22, 0.38, 0.62, 0.78].forEach(fx => g.fillCircle(W * fx, y0 + h * 0.80, h * 0.12));
        g.fillStyle(0x4a3a2a, 1).fillRect(0, y0 + h * 0.92, W, h * 0.06);  // kolej přes celou šířku
    }
    rt.draw(g, 0, 0); g.destroy();
    const name = scene.make.text({ x: 0, y: 0, add: false, text: label.name || '', style: {
        fontFamily: 'Arial', fontSize: '34px', color: '#3a1f0e', fontStyle: 'bold',
        align: 'center', wordWrap: { width: W * 0.84 } } }).setOrigin(0.5, 0.5);
    rt.draw(name, W / 2, opts.station ? H * 0.12 : H * 0.90); name.destroy();
    if (label.text) {
        const text = scene.make.text({ x: 0, y: 0, add: false, text: label.text, style: {
            fontFamily: 'Arial', fontSize: '21px', color: '#33261a',
            align: 'center', wordWrap: { width: W * 0.8 } } }).setOrigin(0.5, 0.5);
        rt.draw(text, W / 2, H * (opts.station ? 0.32 : 0.28)); text.destroy();
    }
}

// Textury všech karet vlaku. Volá se dvakrát jako u vybavení Zlaté horečky: hned (štítky)
// a po dotažení artu (přemalování do STEJNÝCH RenderTextur – sprity vzniklé dřív ukážou
// art samy od sebe).
function buildGtrTextures(scene) {
    const data = scene.cache.json.get('cards_vlakova_loupez_data');
    if (!data) return;
    (data.railcars || []).forEach(c =>
        _gtrBake(scene, 'card_' + c.id, gtrArtKey('car', c.art), c, { train: true }));
    Object.entries((data.locomotive && data.locomotive.sides) || {}).forEach(([side, s]) =>
        _gtrBake(scene, gtrLocoTex(side), gtrArtKey('loco', s.art), s, { train: true, loco: true }));
    (data.stations || []).forEach(s =>
        _gtrBake(scene, gtrStationTex(s.key), gtrArtKey('st', s.art), s, { station: true }));
    _gtrBake(scene, GTR_CAR_BACK, gtrArtKey('carBack', GTR_BACK_ART.carBack), { name: 'Vagony' }, { train: true });
    _gtrBake(scene, GTR_ST_BACK, gtrArtKey('stBack', GTR_BACK_ART.stBack), { name: 'Stanice' }, { station: true });
}

// ── Kreslení na stole ─────────────────────────────────────────────────────────
// Volá renderGameBoard (view/board.js). Během Hokynářství se balíčky zvednou a cinematika
// by pás přikryla, takže se tou dobou nekreslí (plán §2.13 B).
function drawGtrTrain(L) {
    if (!state || !state.gtrTrain || !gtrOn(state)) { if (App.gtrRide) _gtrRideRelease(); return; }
    const n = state.gtrStationCount || (state.gtrStations || []).length;
    _gtrRideSettle();
    if (App.storePileLiftY) return;
    // Režim „celý stůl" (plán §2.13 A): celé karty uprostřed stolu (core/layout.js tableBand).
    if (L.gtrBand) { _drawGtrBand(L.gtrBand, n); return; }
    const t = trainStrip(L, n);
    if (t.kind === 'widget') { _drawGtrWidget(t, n); return; }
    _drawGtrStrip(t, n);
}

// Geometrie vlaku, kterou teď kreslí stůl: pás celých karet (band), pás ořezů (strip),
// nebo null (jízdní řád na mobilu / není vlak). Ptají se na ni animace.
function _gtrGeoNow() {
    if (!state || !state.gtrTrain) return null;
    const L = currentLayout();
    if (L.gtrBand) return L.gtrBand;
    const n = state.gtrStationCount || (state.gtrStations || []).length;
    const t = trainStrip(L, n);
    return t.kind === 'strip' ? t : null;
}

// Karta vlaku ve sloupci na ose x: v pásu celá karta (střed v řadě vlaku), v pásu ořezů
// spodní pruh. `keep` = dočasný sprite jízdy (renderUI ho nesmaže).
// Průhlednost vagonu ve sloupci `col`: na celém stole jsou karty vždy plné (hlášení 120),
// v pásu ořezů jsou čekající vagony přitlumené.
function _gtrCarAlpha(t, col) { return t.kind === 'band' || col >= 3 ? 1 : 0.55; }

function _gtrCarImg(t, tex, x, alpha, keep = false) {
    if (t.kind === 'band') {
        const img = gameScene.add.image(x, t.trY, tex).setScale(t.scale).setDepth(keep ? 6 : 3).setAlpha(alpha);
        if (!keep) gameScene.cardsSprites.add(img);
        return img;
    }
    return _gtrCropImage(tex, x, t.carY, t.colW, alpha, keep);
}

// ── Celý stůl: řada stanic a pod ní vlak, celé karty (plán §2.13 A) ──────────
// Vagon překrývá spodní třetinu stanice, cena stanice nahoře zůstane vidět. Ve svém tahu
// svítí vagony, které jde vzít (zelený obrys); klik na vagon ho vybere a platí se kartami
// přímo na stole (gtrTableRole). Klik do pásu ukáže tlačítko posunu zdarma – vlak se pak na
// stole posune o sloupec (náhled) a obrysy se přepočítají.
// Sancho (V6): dokud má schopnost, bere libovolný vagon zdarma – místo platby se
// nabídne „ZDARMA" a akce jde s `mode: 'sancho'`. Vodojem má přednost (je to karta).
function _gtrSanchoMode(sel) {
    return !(sel && sel.mode === 'water') && myIndex != null && gtrSanchoOk(state, myIndex, null, false);
}
// Jde vagon `i` teď vzít tím, co je vybrané (Vodojem / Sancho / běžné braní)? Tytéž
// dotazy jako server (gtrWaterOk / gtrSanchoOk / gtrTakeOk).
function _gtrCarTakeOk(sel, i, adv) {
    if (sel && sel.mode === 'water') return gtrWaterOk(state, myIndex, i);
    if (_gtrSanchoMode(sel)) return gtrSanchoOk(state, myIndex, i, adv);
    return gtrTakeOk(state, myIndex, i, adv);
}

// ── Intro: rozdání trati a vlaku (beat gtr_layout, časy gtrLayoutTimes) ───────
// Stanice letí po jedné z balíčku stanic a otočí se, lokomotiva přijede zleva a za ni
// se z balíčku vagonů rozdají vagony. Co už dosedlo, drží `_introState.gtrLay` a kreslí
// renderIntroScene (_drawIntroGtrLay) – přežije překreslení i změnu velikosti okna.
// Kompaktní stůl vlak v intru nemá: karty se cestou zmenší do pásu / jízdního řádu.
function playIntroGtrLayout(data) {
    const s = _introState;
    if (!s || !gameScene) return;
    const stations = data.stations || [], cars = data.cars || [];
    const T = gtrLayoutTimes(stations.length, cars.length), A = GTR_ANIM;
    const lay = s.gtrLay = { stations: [], loco: null, cars: [] };
    // Cíl karty ve sloupci `col` (band: celá karta; jinak zmenšená do pásu / widgetu).
    const target = (col, station) => {
        const B = currentLayout().gtrBand;
        if (B) return { x: B.col(col), y: station ? B.stY : B.trY, scale: B.scale };
        const t = trainStrip(currentLayout(), stations.length), r = t.rect;
        if (t.kind === 'strip') return { x: t.col(col), y: station ? t.signY : t.carY + t.carH / 2, scale: 0.06 };
        return { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, scale: 0.06 };
    };
    const at = (ms, fn) => gameScene.time.delayedCall(ms, () => { if (_introState === s) fn(); });
    const deal = (station, col, back, tex, land) => {
        const from = station ? introGtrDeckPos().st : introGtrDeckPos().cars;
        const to = target(col, station);
        if (station) s.gtrStCount--; else s.gtrCarCount--;
        animateCardFlip(from.x, from.y, to.x, to.y, back, tex, {
            startScale: from.scale, endScale: to.scale, duration: A.dealMs,
            onComplete: () => { if (_introState === s) { land(); renderUI(); } } });
        renderUI();
    };
    stations.forEach((key, k) => at(k * A.dealGapMs, () =>
        deal(true, 3 + k, GTR_ST_BACK, gtrStationTex(key), () => { lay.stations[k] = key; })));
    at(T.locoAt, () => {
        const to = target(3, false), tex = gtrLocoTex(data.loco);
        animateCard(stageLeft() - 80, to.y, to.x, to.y, tex, A.layLocoMs,
            () => { if (_introState === s) { lay.loco = data.loco; renderUI(); } },
            { startAngle: 0, endAngle: 0, exactAngle: true, startScale: to.scale, endScale: to.scale });
    });
    cars.forEach((id, i) => at(T.carsAt + i * A.dealGapMs, () =>
        deal(false, 2 - i, GTR_CAR_BACK, getCardTex(id), () => { lay.cars[i] = id; })));
    renderUI();
}

// Rozdaná část trati a vlaku v intru (vlak stojí na startu).
function _drawIntroGtrLay(s) {
    const B = currentLayout().gtrBand;
    if (!s.gtrLay || !B) return;
    const add = (o) => _iAdd(o);
    s.gtrLay.stations.forEach((key, k) =>
        add(gameScene.add.image(B.col(3 + k), B.stY, gtrStationTex(key)).setScale(B.scale).setDepth(2)));
    if (s.gtrLay.loco) _gtrCarImg(B, gtrLocoTex(s.gtrLay.loco), B.col(3), 1);
    s.gtrLay.cars.forEach((id, i) => _gtrCarImg(B, getCardTex(id), B.col(2 - i), 1));
}

function _drawGtrBand(B, n) {
    const tr = state.gtrTrain;
    const r = B.rect;
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };
    const sel = App.gtrTrain;
    // Vodojem (vybraná karta): libovolný vagon zdarma, i čekající, bez posunu a limitu.
    const water = !!(sel && sel.mode === 'water');
    const canTake = myIndex != null && (water ? gtrWaterOk(state, myIndex, null)
        : gtrTurnOk(state, myIndex) && gtrTakeLimitOk(state, myIndex));
    const live = canTake && !App.blockInput;
    const adv = !water && !!(sel && sel.advance);
    const shownPos = tr.pos + (adv ? 1 : 0);

    // Plocha pásu (jen tak široká, jak je vlak). Klik do pásu ve svém tahu začne braní.
    // Bez podkladu i rámečku – na stole stačí samotné karty (hlášení 119); vagony, které
    // jde vzít, svítí zeleně samy.
    const bx0 = B.stX - B.colW / 2 - 6, bx1 = B.endX + B.colW + 6;
    const bg = add(gameScene.add.rectangle((bx0 + bx1) / 2, (r.y0 + r.y1) / 2, bx1 - bx0, r.y1 - r.y0 - 4, 0x1a0f08, 0)
        .setDepth(1));
    if (live && (gtrTakeOptions(state, myIndex).length + (gtrFreeAdvanceOk(state, myIndex) ? 1 : 0) > 0
                 || _gtrSanchoMode(sel))) {
        bg.setInteractive({ useHandCursor: true });
        bg.on('pointerdown', openGtrTrain);
    }

    // Balíček vagonů v řadě vlaku a vlevo od něj balíček stanic v řadě stanic (ruby jako
    // karty, bez počtu; nepřekrývají se). Prázdný balíček zůstane jako bledé místo.
    const deckN = (state.deck && state.deck.railcars ? state.deck.railcars.length : 0);
    add(gameScene.add.image(B.deckX, B.deckY, GTR_CAR_BACK).setScale(B.scale).setDepth(2).setAlpha(deckN ? 1 : 0.35));
    const stN = (state.gtrStationPile || []).length;
    add(gameScene.add.image(B.stX, B.stY, GTR_ST_BACK).setScale(B.scale).setDepth(2).setAlpha(stN ? 1 : 0.35));

    // Stanice: celé karty (po konečné je drží sprity restartu, playGtrRestart).
    if (!(App.gtrRide && App.gtrRide.hideSt)) (state.gtrStations || []).forEach((st, s) => {
        const x = B.col(3 + s);
        const tex = gtrStationTex(st.key);
        const img = add(gameScene.add.image(x, B.stY, tex).setScale(B.scale).setDepth(2));
        img.setInteractive();
        img._zoomKey = 'gtrst:' + st.key;
        img.on('pointerover', () => startCardZoom(tex, 'gtrst:' + st.key));
        img.on('pointerout', scheduleZoomFade);
        if (live) img.on('pointerdown', openGtrTrain);
    });

    // Lokomotiva a vagony (během jízdy / braní je drží dočasné sprity App.gtrRide).
    if (App.gtrRide) return;
    const locoTex = gtrLocoTex(tr.loco);
    const locoCol = 3 + shownPos;
    const loco = _gtrCarImg(B, locoTex, B.col(locoCol), 1);
    loco.setInteractive();
    loco.on('pointerover', () => startCardZoom(locoTex, 'gtrloco'));
    loco.on('pointerout', scheduleZoomFade);
    if (live) loco.on('pointerdown', openGtrTrain);
    (tr.cars || []).forEach((car, i) => {
        const col = locoCol - 1 - i;
        if (col < 0) return;
        const x = B.col(col);
        const tex = getCardTex(car.id);
        const img = _gtrCarImg(B, tex, x, 1);
        img.setDepth(3 + i * 0.01);
        img._zoomKey = 'gtrcar:' + car.id;
        const ok = live && _gtrCarTakeOk(sel, i, adv);
        if (sel && sel.carIdx === i) {
            add(gameScene.add.rectangle(x, B.trY, B.cardW + 6, B.cardH + 6).setStrokeStyle(5, 0xffd24d, 1).setDepth(4));
        } else if (ok) {
            add(gameScene.add.rectangle(x, B.trY, B.cardW + 4, B.cardH + 4).setStrokeStyle(3, 0x66dd66, 1).setDepth(4));
        }
        img.setInteractive({ useHandCursor: ok });
        img.on('pointerover', () => startCardZoom(tex, 'gtrcar:' + car.id));
        img.on('pointerout', scheduleZoomFade);
        if (!ok) return;
        img.on('pointerdown', () => gtrPickCar(i, adv));
    });
}

// Otisk vlaku: poloha, vagony a kolikátá trať. Jízda (App.gtrRide) se pustí, až se změní.
function _gtrSig(st) {
    const t = st && st.gtrTrain;
    if (!t) return '';
    return `${t.pos}:${(t.cars || []).map(c => c.id).join(',')}:${st._gtrRounds || 0}`;
}

// Doběhla jízda a dorazil nový stav vlaku? Pak pryč s dočasnými sprity – pás kreslí stav.
// Pojistka: po 3 s od konce animace se pustí tak jako tak (odpojení, odmítnutá akce).
function _gtrRideSettle() {
    const r = App.gtrRide;
    if (!r || r.busy) return;
    if (_gtrSig(state) === r.sig0 && Date.now() < r.until) return;
    _gtrRideRelease();
}

// `r` = KTEROU jízdu uvolnit (výchozí běžící). Časovač jízdy předává svou: kdyby uvolnil
// jen App.gtrRide, sprity jízdy, která už běžící není, by zůstaly na stole navždy.
function _gtrRideRelease(r = App.gtrRide) {
    if (!r) return;
    if (App.gtrRide === r) App.gtrRide = null;
    if (r.timer) r.timer.remove(false);
    (r.sprites || []).forEach(s => { if (s && s.active) s.destroy(); });
}

// Klik na pás / jízdní řád: okno „Vlak". V režimu „celý stůl" je vlak vidět celý, takže
// se jen ve svém tahu začne braní (tlačítko posunu zdarma, zvýrazněné vagony).
function openGtrTrain() {
    if (!state || !state.gtrTrain || App.blockInput) return;
    const band = !!currentLayout().gtrBand;
    if (band && !(myIndex != null && gtrTurnOk(state, myIndex) && gtrTakeLimitOk(state, myIndex))) return;
    // Celý stůl: druhý klik do pásu braní zase zruší (Vodojem se ruší klikem na kartu v ruce,
    // konečná tlačítkem „Nebrat vagon").
    if (band && App.gtrTrain) {
        if (App.gtrTrain.mode === 'water' || gtrEotlTakePhase(state, myIndex)) return;
        App.gtrTrain = null;
    } else {
        App.gtrTrain = { carIdx: null, advance: false, pay: [] };
        selectedState = { cardIndex: null, action: null };
    }
    renderUI();
}

// Smí hráč u tohohle klienta teď vzít vagon? (zvýraznění pásu)
function gtrCanTakeNow() {
    return myIndex != null && !App.blockInput &&
        (gtrTakeOptions(state, myIndex).length > 0 || gtrSanchoOk(state, myIndex, null, false));
}

// Neviditelná plocha pro zoom: ořez karty má bounds celé karty, takže by se zoomy
// sousedních sloupců překrývaly – zoom proto nese obdélník přesně přes sloupec.
function _gtrZoomZone(x, y, w, h, tex, key) {
    const z = gameScene.add.rectangle(x, y, w, h, 0x000000, 0.001).setDepth(4);
    z.setInteractive({ useHandCursor: false });
    z._zoomKey = key;
    z.on('pointerover', () => startCardZoom(tex, key));
    z.on('pointerout', scheduleZoomFade);
    z.on('pointerdown', openGtrTrain);   // zóna leží nad pásem – i ona otevírá okno „Vlak"
    z.input.cursor = 'pointer';
    gameScene.cardsSprites.add(z);
}

// Ořez spodního pruhu karty (vlak na kolejích) do sloupce `x` (střed), horní hrana `y`.
// `keep` = dočasný sprite jízdy (nepatří desce, renderUI ho nesmaže).
function _gtrCropImage(tex, x, y, colW, alpha, keep = false) {
    const s = colW / CARD_TEX_W;
    const cy = CARD_TEX_H * GTR_TRAIN_CROP.y, ch = CARD_TEX_H * GTR_TRAIN_CROP.h;
    const img = gameScene.add.image(x, y - cy * s, tex).setOrigin(0.5, 0).setScale(s).setDepth(keep ? 6 : 3).setAlpha(alpha);
    img.setCrop(0, cy, CARD_TEX_W, ch);
    if (!keep) gameScene.cardsSprites.add(img);
    return img;
}

function _drawGtrStrip(t, n) {
    const r = t.rect;
    const tr = state.gtrTrain;
    const bg = gameScene.add.rectangle((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, r.x1 - r.x0, r.y1 - r.y0, 0x1a0f08, 0.35)
        .setDepth(1);
    gameScene.cardsSprites.add(bg);
    // Klik kamkoli na pás otevře okno „Vlak"; když teď jde vagon vzít, pás svítí.
    bg.setInteractive({ useHandCursor: true });
    bg.on('pointerdown', openGtrTrain);
    if (gtrCanTakeNow()) bg.setStrokeStyle(3, 0xffd24d, 1);

    // Kolej pod celým pásem.
    const railY = t.carY + t.carH - 2;
    const rail = gameScene.add.rectangle((t.left + r.x1) / 2, railY, r.x1 - t.left, 3, 0x6b5440, 1).setDepth(2);
    gameScene.cardsSprites.add(rail);

    // Balíček vagonů (rub) vlevo + počet.
    const deckN = (state.deck && state.deck.railcars ? state.deck.railcars.length : 0);
    const dw = 30, dh = 46;
    const back = gameScene.add.image(t.deckX, t.deckY, GTR_CAR_BACK).setScale(dh / CARD_TEX_H).setDepth(2);
    gameScene.cardsSprites.add(back);
    const cnt = gameScene.add.text(t.deckX, t.deckY, String(deckN),
        { fontFamily: THEME.fontUI, fontSize: '16px', color: '#ffe9b0', fontStyle: 'bold',
          backgroundColor: 'rgba(0,0,0,0.6)', padding: { x: 3, y: 0 } }).setOrigin(0.5).setDepth(3);
    gameScene.cardsSprites.add(cnt);

    // Cedule stanic.
    (state.gtrStations || []).forEach((st, s) => {
        const x = t.col(3 + s);
        const passed = s < tr.pos;
        const sign = gameScene.add.rectangle(x, t.signY, t.colW - 4, t.signH, passed ? 0x5a4030 : 0x8a5a2b, 1)
            .setStrokeStyle(1.5, 0x2a160a).setDepth(2);
        gameScene.cardsSprites.add(sign);
        const label = GTR_COST_LABEL[st.cost] || st.name;
        const red = st.cost === 'HEARTS' || st.cost === 'DIAMONDS' || st.cost === 'LIFE';
        const txt = gameScene.add.text(x, t.signY, label, {
            fontFamily: THEME.fontUI, fontSize: t.colW < 64 ? '12px' : '14px',
            color: red ? '#ffb0a0' : '#fff2d0', fontStyle: 'bold', align: 'center',
            wordWrap: { width: t.colW - 6 } }).setOrigin(0.5).setDepth(3);
        gameScene.cardsSprites.add(txt);
        _gtrZoomZone(x, t.signY, t.colW - 4, t.signH, gtrStationTex(st.key), 'gtrst:' + st.key);
    });

    // Konečná: zarážka a nápis.
    const endX = t.endX;
    const stop = gameScene.add.rectangle(endX + 2, (r.y0 + r.y1) / 2, 4, r.y1 - r.y0 - 8, 0xd8b070, 1).setDepth(3);
    gameScene.cardsSprites.add(stop);
    const endTxt = gameScene.add.text(endX + t.colW / 2 + 2, t.signY, 'KONEČNÁ', {
        fontFamily: THEME.fontUI, fontSize: '11px', color: '#ffd9a0', fontStyle: 'bold' }).setOrigin(0.5).setDepth(3);
    gameScene.cardsSprites.add(endTxt);

    // Lokomotiva a vagony (ořezy). Čekající vagony (vlevo od 1. stanice) jsou přitlumené.
    // Během jízdy / braní je kreslí dočasné sprity (App.gtrRide), ne stav.
    if (App.gtrRide) return;
    const locoTex = gtrLocoTex(tr.loco);
    const locoCol = 3 + tr.pos;
    _gtrCropImage(locoTex, t.col(locoCol), t.carY, t.colW, 1);
    _gtrZoomZone(t.col(locoCol), t.carY + t.carH / 2, t.colW, t.carH, locoTex, 'gtrloco');
    (tr.cars || []).forEach((car, i) => {
        const col = locoCol - 1 - i;
        if (col < 0) return;
        const waiting = col < 3;
        const tex = getCardTex(car.id);
        _gtrCropImage(tex, t.col(col), t.carY, t.colW, waiting ? 0.55 : 1);
        _gtrZoomZone(t.col(col), t.carY + t.carH / 2, t.colW, t.carH, tex, 'gtrcar:' + car.id);
    });
}

// Mobil: jízdní řád – lokomotiva, tečky stanic (plná = projetá) a vagony za lokomotivou.
function _drawGtrWidget(t, n) {
    const r = t.rect;
    const tr = state.gtrTrain;
    const bg = gameScene.add.rectangle((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, r.x1 - r.x0, r.y1 - r.y0, 0x1a0f08, 0.55)
        .setStrokeStyle(gtrCanTakeNow() ? 4 : 2, gtrCanTakeNow() ? 0xffd24d : 0x8a5a2b).setDepth(1);
    gameScene.cardsSprites.add(bg);
    bg.setInteractive({ useHandCursor: true });
    bg.on('pointerdown', openGtrTrain);
    const locoName = tr.loco === 'IRONHORSE' ? 'Ironhorse' : 'Leland';
    const head = gameScene.add.text(r.x0 + 14, r.y0 + 12, `🚂 ${locoName}`, {
        fontFamily: THEME.fontUI, fontSize: '26px', color: '#ffe9b0', fontStyle: 'bold' }).setOrigin(0, 0).setDepth(3);
    gameScene.cardsSprites.add(head);
    const pos = gameScene.add.text(r.x1 - 14, r.y0 + 16, `stanice ${tr.pos} / ${n}`, {
        fontFamily: THEME.fontUI, fontSize: '20px', color: '#ffd9a0' }).setOrigin(1, 0).setDepth(3);
    gameScene.cardsSprites.add(pos);
    // Tečky stanic.
    const dotY = r.y0 + 66, step = Math.min(36, (r.x1 - r.x0 - 40) / Math.max(1, n));
    for (let s = 0; s < n; s++) {
        const d = gameScene.add.circle(r.x0 + 26 + s * step, dotY, 9, s < tr.pos ? 0xf0c070 : 0x000000, 1)
            .setStrokeStyle(2, 0xf0c070).setDepth(3);
        gameScene.cardsSprites.add(d);
    }
    // Ořezy: lokomotiva vpravo, vagony za ní doleva (tak jako jedou).
    const colW = Math.min(96, (r.x1 - r.x0 - 20) / 4);
    const carY = r.y0 + 96;
    const locoX = r.x0 + 10 + colW * 3.5;
    _gtrCropImage(gtrLocoTex(tr.loco), locoX, carY, colW, 1);
    (tr.cars || []).forEach((car, i) => {
        _gtrCropImage(getCardTex(car.id), locoX - colW * (i + 1), carY, colW, gtrCarStation(state, i) < 0 ? 0.55 : 1);
    });
    const deckN = (state.deck && state.deck.railcars ? state.deck.railcars.length : 0);
    const foot = gameScene.add.text(r.x0 + 14, r.y1 - 12, `balíček vagonů: ${deckN}`, {
        fontFamily: THEME.fontUI, fontSize: '18px', color: '#e8d2a8' }).setOrigin(0, 1).setDepth(3);
    gameScene.cardsSprites.add(foot);
}

// ── Okno „Vlak" (fáze V1, plán §2.13 B a §2.14) ───────────────────────────────
// Celé karty: nahoře řada stanic, pod ní vlak ve sloupcích (3 čekající vagony vlevo, za
// poslední stanicí konečná). Ve svém tahu: klik na vagon v dvojici se stanicí ho vybere,
// dole se zvolí platba (karty z ruky i ze stolu, které cenu stanice splní), u Plošinového
// vozu / Vagonu duchů komu ho vyložit, a „VZÍT VAGON" pošle jednu atomickou akci gtr_take.
// Posun zdarma je přepínač: vlak se v okně posune o sloupec a dvojice se přepočítají.
// Okno má vlastní hloubku (jako obchod Zlaté horečky – deska kreslí až do 205).
const TRAIN_DEPTH = 1000;

function _gtrStationData(key) {
    const d = gtrClientData();
    return ((d && d.stations) || []).find(s => s.key === key) || null;
}

function renderGtrTrainOverlay() {
    if (!state || !state.gtrTrain || !gtrOn(state)) { App.gtrTrain = null; return; }
    const sel = App.gtrTrain;
    // Celý stůl: vlak je vidět, okno netřeba. Vybraný vagon se platí na stole i v kompaktním režimu.
    if (currentLayout().gtrBand || sel.carIdx != null) return;
    const tr = state.gtrTrain;
    const n = state.gtrStationCount || (state.gtrStations || []).length;
    const me = myIndex != null ? state.players[myIndex] : null;
    const water = sel.mode === 'water';
    const eotl = myIndex != null && gtrEotlTakePhase(state, myIndex);
    const myTurn = me && gtrTurnOk(state, myIndex);
    const canTake = water ? (me && gtrWaterOk(state, myIndex, null)) : (myTurn && gtrTakeLimitOk(state, myIndex));
    const advOk = !water && canTake && gtrFreeAdvanceOk(state, myIndex);
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };

    add(gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.84)
        .setInteractive().setDepth(TRAIN_DEPTH));
    const locoName = tr.loco === 'IRONHORSE' ? 'Ironhorse' : 'Leland';
    const title = themeTitle(gameScene, 960, stageTop() + 62,
        `🚂 Vlak – lokomotiva ${locoName} · stanice ${Math.min(tr.pos, n)} / ${n}`, { fontSize: '34px' });
    title.bg.setDepth(TRAIN_DEPTH + 2);
    title.txt.setDepth(TRAIN_DEPTH + 3);
    const sancho = _gtrSanchoMode(sel);
    const hintText = water ? 'Vodojem: vyber libovolný vagon z vlaku (i čekající) – je zdarma a do limitu se nepočítá.'
        : sancho ? (eotl ? `Konečná! Než ${locoName} vyhodnotí svůj efekt, můžeš si vzít libovolný vagon zdarma (Sancho).`
                         : 'Sancho: vezmi si libovolný vagon z vlaku zdarma (1× za tah, do limitu se počítá). Posun zdarma smíš předtím.')
        : eotl ? `Konečná! Než ${locoName} vyhodnotí svůj efekt, můžeš si vzít vagon (zaplať cenu stanice).`
        : !me ? 'Na konečné lokomotiva vyhodnotí svůj efekt a vlak jede znovu.'
        : !myTurn ? 'Vagony bere hráč na tahu (ve fázi 2). Na konečné lokomotiva vyhodnotí svůj efekt.'
        : !canTake ? 'V tomhle tahu už jsi vagon vzal (1 za tah).'
        : 'Vyber vagon pod stanicí, zaplať její cenu a vezmi si ho. Posun zdarma: 1× za tah, pak musíš vagon vzít.';
    add(gameScene.add.text(960, stageTop() + 108, hintText,
        { fontFamily: THEME.fontUI, fontSize: '20px', color: THEME.color.textMuted })
        .setOrigin(0.5).setDepth(TRAIN_DEPTH + 3));

    // Geometrie: 3 čekající + n stanic + konečná.
    const cols = 3 + n + 1;
    const colW = Math.min(150, 1760 / cols);
    const sc = (colW - 12) / CARD_TEX_W;
    const cardH = CARD_TEX_H * sc;
    const left = 960 - cols * colW / 2;
    const colX = (c) => left + colW * (c + 0.5);
    const stY = stageTop() + 150 + cardH / 2;
    const trY = stY + cardH + 46;

    // Stanice. Projeté (vlevo od lokomotivy) jsou světlé – právě ty mají vagon v dvojici.
    const shownPos = tr.pos + (sel.advance ? 1 : 0);
    (state.gtrStations || []).forEach((st, s) => {
        const x = colX(3 + s);
        add(gameScene.add.image(x, stY, gtrStationTex(st.key)).setScale(sc).setDepth(TRAIN_DEPTH + 1)
            .setAlpha(s < shownPos ? 1 : 0.6));
        add(gameScene.add.text(x, stY + cardH / 2 + 4, GTR_COST_LABEL[st.cost] || st.name, {
            fontFamily: THEME.fontUI, fontSize: '17px', color: '#ffe9b0', fontStyle: 'bold',
            backgroundColor: 'rgba(0,0,0,0.6)', padding: { x: 6, y: 2 } }).setOrigin(0.5, 0).setDepth(TRAIN_DEPTH + 3));
    });
    // Konečná.
    add(gameScene.add.text(colX(3 + n), stY, 'KONEČNÁ', {
        fontFamily: THEME.fontUI, fontSize: '20px', color: '#ffd9a0', fontStyle: 'bold' })
        .setOrigin(0.5).setDepth(TRAIN_DEPTH + 3));
    add(gameScene.add.rectangle(colX(3 + n) - colW / 2, (stY + trY) / 2, 4, cardH * 2 + 60, 0xd8b070, 1)
        .setDepth(TRAIN_DEPTH + 1));

    // Vlak (s náhledem posunu zdarma).
    const locoCol = 3 + shownPos;
    add(gameScene.add.image(colX(locoCol), trY, gtrLocoTex(tr.loco)).setScale(sc).setDepth(TRAIN_DEPTH + 1));
    (tr.cars || []).forEach((car, i) => {
        const col = locoCol - 1 - i;
        if (col < 0) return;
        const x = colX(col);
        const ok = canTake && !App.blockInput && _gtrCarTakeOk(sel, i, sel.advance);
        const img = add(gameScene.add.image(x, trY, getCardTex(car.id)).setScale(sc).setDepth(TRAIN_DEPTH + 1)
            .setAlpha(col < 3 ? 0.6 : 1));
        if (ok) {
            add(gameScene.add.rectangle(x, trY, colW - 4, cardH + 8).setStrokeStyle(3, 0x66dd66, 1)
                .setDepth(TRAIN_DEPTH + 2));
        }
        if (!ok) return;
        img.setInteractive({ useHandCursor: true });
        img.on('pointerdown', () => gtrPickCar(i, sel.advance));
    });

    _gtrWindowFoot(sel, { panelY: trY + cardH / 2 + 30, btnY: stageBottom() - 46, depth: TRAIN_DEPTH, canTake, advOk, add });
}

// Spodek okna „Vlak" (kompaktní režim): nápověda, posun zdarma a zavřít. Okno jen VYBÍRÁ
// vagon – platí se na stole (gtrTableRole), takže se po výběru schová.
function _gtrWindowFoot(sel, o) {
    const { canTake, advOk, add } = o;
    const D0 = o.depth;
    const water = sel.mode === 'water';
    const eotl = myIndex != null && gtrEotlTakePhase(state, myIndex);
    if (water || canTake) {
        add(gameScene.add.text(960, o.panelY + 40, water ? 'Vodojem: klikni na libovolný vagon ve vlaku.'
            : (_gtrSanchoMode(sel) || gtrTakeOptions(state, myIndex).length)
                ? 'Zeleně orámované vagony jde teď vzít – klikni na vagon.'
                : 'Teď nemáš čím zaplatit žádný vagon v dvojici se stanicí.', {
            fontFamily: THEME.fontUI, fontSize: '20px', color: THEME.color.textMuted }).setOrigin(0.5).setDepth(D0 + 3));
    }
    const by = o.btnY;
    if (advOk) {
        const { bg } = themeButton(gameScene, 720, by, 330, 52,
            sel.advance ? '➡ Posun zdarma: ANO' : '➡ Posun zdarma: ne', {
            ...themeToggleStyle(sel.advance), fontSize: '19px', onClick: gtrToggleAdvance });
        bg.setDepth(D0 + 6);
    }
    // Na konečné je zavření zároveň „nebrat" (šance se vzdá a lokomotiva vyhodnotí efekt).
    const { bg: close } = themeButton(gameScene, advOk ? 1160 : 960, by, eotl ? 240 : 200, 52,
        eotl ? '✕ Nebrat vagon' : '✕ Zavřít', {
        fill: THEME.color.panelNum, fillHover: THEME.color.panelHiNum, stroke: THEME.color.borderNum,
        fontSize: '20px',
        onClick: () => {
            if (eotl) { gtrEotlPass(); return; }
            if (water) selectedState = { cardIndex: null, action: null };
            App.gtrTrain = null;
            renderUI();
        },
    });
    close.setDepth(D0 + 6);
}

// ── Braní vagonu a volby karet PŘÍMO NA STOLE (bez oken) ─────────────────────
// Klik na vagon ho vybere; pak svítí karty (v ruce i ve hře), kterými jde zaplatit –
// kliknutím na poslední potřebnou se vagon vezme. Cenu „1 život" potvrdí klik na životy,
// Vodojem a Sancho berou hned. Stejnou řečí se vybírají karty u Výhybky (moje karta ve
// hře, pak cizí) a u Vlakové loupeže (moje karta ve hře, pak dvě tlačítka).

// Srovná rozdělané braní s novým stavem. Volá game.js před vykreslením desky.
function gtrTrainSync() {
    const sel = App.gtrTrain;
    if (!sel) return;
    if (!state || !state.gtrTrain || !gtrOn(state)) { App.gtrTrain = null; return; }
    const water = sel.mode === 'water';
    const canTake = myIndex != null && (water ? gtrWaterOk(state, myIndex, null)
        : gtrTurnOk(state, myIndex) && gtrTakeLimitOk(state, myIndex));
    // Na celém stole je vlak vidět pořád – „otevřený" smí být, jen když jde vagon brát a
    // hráč mezitím nezačal dělat něco jiného.
    if (currentLayout().gtrBand && !gtrEotlTakePhase(state, myIndex) && (!canTake || (!water && (selectedState.cardIndex != null || selectedState.action)))) {
        App.gtrTrain = null;
        return;
    }
    if (sel.advance && (water || !canTake || !gtrFreeAdvanceOk(state, myIndex))) { sel.advance = false; sel.carIdx = null; }
    if (sel.carIdx != null && !(canTake && _gtrCarTakeOk(sel, sel.carIdx, sel.advance))) sel.carIdx = null;
    if (sel.carIdx == null) sel.pay = [];
}
// Cena rozdělaného braní (kód stanice), nebo null, když se nic neplatí.
function gtrPayingCost() {
    const sel = App.gtrTrain;
    if (!sel || sel.carIdx == null || App.blockInput || !state || !state.gtrTrain || myIndex == null) return null;
    if (sel.mode === 'water' || _gtrSanchoMode(sel)) return null;
    const st = (state.gtrStations || [])[gtrTakeStation(state, sel.carIdx, sel.advance)];
    return st ? st.cost : null;
}
function gtrToggleAdvance() {
    if (App.blockInput || !App.gtrTrain || !gtrFreeAdvanceOk(state, myIndex)) return;
    App.gtrTrain = { carIdx: null, advance: !App.gtrTrain.advance, pay: [] };
    renderUI();
}
function gtrEotlPass() {
    if (App.blockInput) return;
    socket.emit('gtr_eotl_pass', {});
    App.gtrTrain = null;
    App.blockInput = true;
    renderUI();
}
// Klik na vagon ve vlaku (stůl i okno). Druhý klik na týž vagon výběr zruší.
function gtrPickCar(i, adv) {
    if (App.blockInput) return;
    const old = App.gtrTrain;
    const water = !!(old && old.mode === 'water');
    if (!_gtrCarTakeOk(old, i, adv)) return;
    const same = !!old && old.carIdx === i;
    App.gtrTrain = { ...(water ? { mode: 'water', cardIdx: old.cardIdx } : {}), carIdx: same ? null : i, advance: adv, pay: [] };
    if (!water) selectedState = { cardIndex: null, action: null };
    if (!same && (water || _gtrSanchoMode(App.gtrTrain))) gtrTakeCommit();
    renderUI();
}
// Zaplaceno: vagon se vezme. Plošinový vůz / Vagon duchů „na kohokoli" se ještě zeptá,
// komu – klikem na postavu (selectedState.gtrPlace, view/board.js).
function gtrTakeCommit() {
    const sel = App.gtrTrain;
    const car = sel && sel.carIdx != null ? (state.gtrTrain.cars || [])[sel.carIdx] : null;
    if (!car || App.blockInput) return;
    const water = sel.mode === 'water';
    const take = { water, sancho: _gtrSanchoMode(sel), cardIdx: sel.cardIdx, carIdx: sel.carIdx, carId: car.id,
                   advance: !!sel.advance, pay: sel.pay.slice() };
    const list = car.placeAny ? gtrPlaceTargets(state, myIndex, car) : [];
    App.gtrTrain = null;
    if (list.length > 1) { selectedState = { cardIndex: null, action: null, gtrPlace: take }; return; }
    gtrEmitTake(take, car.placeAny ? list[0] : null);
}

// Rozhoduju právě o kartách na stole (platba, Výhybka, Vlaková loupež)? Ostatní kliky na
// moje karty (použití zelené, vagonu…) tehdy neplatí.
function gtrTablePicking() {
    return gtrPayingCost() != null || _gtrSwitching() || _gtrRobbed();
}
function _gtrSwitching() {
    return !App.blockInput && !!state && myIndex != null && selectedState.action === 'GTR_SWITCH' &&
        state.phase === 'PLAY' && state.currentPlayerIndex === myIndex;
}
function _gtrRobbed() {
    return !App.blockInput && !!state && myIndex != null && gtrRobberyPhase(state, myIndex);
}
// Co udělá klik na kartu `card` hráče `seat` (`where` = 'hand' | 'board', zbraň je 'board').
// Vrací { tint, onClick }, nebo null, když teď klikací není.
const GTR_PICK_TINT = 0x88ff88, GTR_PICKED_TINT = 0xffd27a;
function gtrTableRole(seat, card, where) {
    if (!card || card.id == null || card._isColt || card._pseudo || card._placeholder) return null;
    const cost = gtrPayingCost();
    if (cost != null) {
        if (seat !== myIndex || !gtrPayCandidates(state, myIndex, cost).some(c => c.id === card.id)) return null;
        const sel = App.gtrTrain;
        const on = sel.pay.includes(card.id);
        return { tint: on ? GTR_PICKED_TINT : GTR_PICK_TINT, picked: on, onClick: () => {
            const pay = on ? sel.pay.filter(id => id !== card.id) : sel.pay.concat([card.id]);
            App.gtrTrain = { ...sel, pay };
            if (gtrPayOk(state, myIndex, cost, pay)) gtrTakeCommit();
            renderUI();
        } };
    }
    if (where !== 'board') return null;
    if (_gtrSwitching()) {
        const mineId = App.gtrSwitch ? App.gtrSwitch.mineId : null;
        const pairs = gtrSwitchPairs(state, myIndex);
        if (seat === myIndex) {
            if (!pairs.some(p => p.mineId === card.id)) return null;
            const on = mineId === card.id;
            return { tint: on ? GTR_PICKED_TINT : GTR_PICK_TINT, picked: on, onClick: () => {
                App.gtrSwitch = on ? null : { mineId: card.id };
                renderUI();
            } };
        }
        if (mineId == null || !pairs.some(p => p.mineId === mineId && p.ti === seat && p.theirsId === card.id)) return null;
        return { tint: GTR_PICK_TINT, onClick: () => {
            socket.emit('gtr_switch', { cardIdx: selectedState.cardIndex, mineId, targetIdx: seat, theirsId: card.id });
            optimisticRemoveCard(selectedState.cardIndex);
            selectedState = { cardIndex: null, action: null };
            App.gtrSwitch = null;
            App.blockInput = true;
            renderUI();
        } };
    }
    if (_gtrRobbed() && seat === myIndex) {
        const cards = gtrRobberyCards(state.players[myIndex], state.pendingGtrRobbery.done || []);
        if (!cards.some(c => c.id === card.id)) return null;
        const on = gtrRobPickId() === card.id;
        return { tint: on ? GTR_PICKED_TINT : GTR_PICK_TINT, picked: on, onClick: () => {
            App.gtrRobPick = card.id;
            renderUI();
        } };
    }
    return null;
}
// Karta, o které se u Vlakové loupeže rozhoduje (jediná zbylá je vybraná sama).
function gtrRobPickId() {
    const cards = gtrRobberyCards(state.players[myIndex], state.pendingGtrRobbery.done || []);
    if (cards.length === 1) return cards[0].id;
    return cards.some(c => c.id === App.gtrRobPick) ? App.gtrRobPick : null;
}
function gtrRobberySend(bang) {
    const id = gtrRobPickId();
    if (App.blockInput || id == null) return;
    socket.emit('gtr_robbery', { cardId: id, bang });
    App.gtrRobPick = null;
    App.blockInput = true;
    renderUI();
}

// ── Volba HRÁČE klikem na postavu (view/board.js: adAimRole / adAimClick) ──────
// Komu vyložit vzatý vagon, komu předá šerif Vagon duchů a koho vyjme Sgt. Blaze – na
// konečné (fáze GTR_BLAZE) i u vybrané karty, která cílí na víc hráčů.
function gtrBlazeCard() {
    if (!state || myIndex == null || App.blockInput || state.phase !== 'PLAY' ||
        !gtrBlazePickOk(state, myIndex, myIndex)) return null;
    const me = state.players[myIndex];
    const c = selectedState.greenCardId != null ? (me.board || []).find(x => x && x.id === selectedState.greenCardId)
        : selectedState.cardIndex != null ? (me.hand || [])[selectedState.cardIndex] : null;
    return c && gtrBlazeKind(state, c) ? c : null;
}
function gtrAimRole(idx) {
    if (!state || myIndex == null || App.blockInput) return false;
    if (selectedState.gtrPlace) return gtrPlaceAimOk(idx);
    if (gtrGhostGivePhase(state, myIndex)) return gtrGhostGiveOk(state, myIndex, idx);
    if (gtrBlazePhase(state, myIndex) || gtrBlazeCard()) return gtrBlazePickOk(state, myIndex, idx);
    return false;
}
function gtrAimClick(idx) {
    if (!gtrAimRole(idx)) return;
    if (selectedState.gtrPlace) gtrEmitTake(selectedState.gtrPlace, idx);   // zamkne vstup sám
    else if (gtrGhostGivePhase(state, myIndex)) { socket.emit('gtr_ghost_give', { toIdx: idx }); App.blockInput = true; }
    else if (gtrBlazePhase(state, myIndex)) { socket.emit('gtr_blaze', { exempt: idx }); App.blockInput = true; }
    else App.gtrBlazeExempt = App.gtrBlazeExempt === idx ? null : idx;   // vybraná karta: přepínač
    renderUI();
}

// Nápověda nahoře (banner v drawPhaseOverlays): co se teď na stole vybírá.
function gtrTableHint() {
    if (!state || myIndex == null || App.blockInput) return null;
    if (selectedState.gtrPlace) return '🚃 Klikni na hráče, před kterého vagon vyložíš (i na sebe)';
    const sel = App.gtrTrain;
    const cost = gtrPayingCost();
    if (cost != null) {
        const car = state.gtrTrain.cars[sel.carIdx];
        if (cost === 'LIFE') return `🚃 ${car.name} stojí 1 život – potvrď klikem na své životy`;
        const need = gtrPayCount(cost);
        return `🚃 ${car.name} – zaplať (${GTR_COST_LABEL[cost] || cost})${need > 1 ? `: vyber ${need} karty · ${sel.pay.length}/${need}` : ': klikni na zvýrazněnou kartu'}`;
    }
    if (gtrEotlTakePhase(state, myIndex)) return '🚂 Konečná! Než lokomotiva vyhodnotí efekt, můžeš si vzít vagon – klikni na něj';
    if (sel && sel.mode === 'water') return '💧 Vodojem – klikni na libovolný vagon ve vlaku';
    if (sel) {
        const any = state.gtrTrain.cars.some((c, i) => _gtrCarTakeOk(sel, i, sel.advance));
        return any ? '🚂 Klikni na zeleně orámovaný vagon, který si chceš vzít'
            : !sel.advance && gtrFreeAdvanceOk(state, myIndex) ? '🚂 Teď vzít žádný vagon nejde – nejdřív posuň vlak zdarma (tlačítko)'
            : '🚂 Žádný vagon teď nemáš čím zaplatit';
    }
    if (gtrGhostGivePhase(state, myIndex)) return '👻 Vagon duchů šerif mít nesmí – klikni na hráče, kterému ho dáš (i na vyřazeného)';
    if (gtrBlazePhase(state, myIndex)) return `🎖 Sgt. Blaze – klikni na hráče, kterého ${state.gtrTrain.loco === 'IRONHORSE' ? 'Ironhorse (BANG!)' : 'Leland (Hokynářství)'} mine`;
    if (_gtrSwitching()) return App.gtrSwitch ? '🔀 Výhybka – teď klikni na cizí kartu ve hře, kterou za ni chceš'
        : '🔀 Výhybka – klikni na svou kartu ve hře, kterou vyměníš';
    if (_gtrRobbed()) {
        const r = state.pendingGtrRobbery;
        const by = state.players[r.byIdx]?.name || '?';
        const n = gtrRobberyCards(state.players[myIndex], r.done || []).length;
        return gtrRobPickId() == null
            ? `🚂 Vlaková loupež (${by}) – klikni na svou kartu ve hře (zbývá ${n})`
            : `🚂 Vlaková loupež (${by}) – vybranou kartu odhoď, nebo si ji nech za BANG! (zbývá ${n})`;
    }
    if (gtrBlazeCard()) {
        const ex = App.gtrBlazeExempt;
        return ex == null ? '🎖 Sgt. Blaze – klikni na hráče, kterého z efektu vyjmeš (nemusíš), a kartu zahraj'
            : `🎖 Sgt. Blaze – ${ex === myIndex ? 'vyjmeš sebe' : 'vyjmutý: ' + (state.players[ex]?.name || '?')}; zahraj kartu`;
    }
    return null;
}


// Odešle vzetí vagonu (`take` = výběr z gtrTakeCommit). Vodojem se hraje
// jako karta: vagon a příjemce jdou se zahráním. `placeOn` = null → server vyloží před sebe.
function gtrEmitTake(take, placeOn) {
    const po = placeOn != null ? { placeOn } : {};
    if (take.water) {
        socket.emit('play_card', { index: take.cardIdx, gtrCar: take.carIdx, ...po });
        optimisticRemoveCard(take.cardIdx);
    } else {
        socket.emit('gtr_take', { carIdx: take.carIdx, advance: !!take.advance, pay: take.sancho ? [] : take.pay.slice(),
                                  ...(take.sancho ? { mode: 'sancho' } : {}), ...po });
    }
    selectedState = { cardIndex: null, action: null };
    App.gtrTrain = null;
    App.blockInput = true;
}

// Čeká vzatý vagon na příjemce (selectedState.gtrPlace) a smí ho dostat hráč `idx`?
// Vagon musí pořád stát na svém místě ve vlaku a braní platit – jinak výběr propadne.
function gtrPlaceAimOk(idx) {
    const g = selectedState && selectedState.gtrPlace;
    if (!g || App.blockInput || !state || myIndex == null || !state.gtrTrain) return false;
    const car = (state.gtrTrain.cars || [])[g.carIdx];
    if (!car || car.id !== g.carId) return false;
    if (g.water ? !gtrWaterOk(state, myIndex, g.carIdx) : !gtrTurnOk(state, myIndex)) return false;
    return gtrPlaceTargets(state, myIndex, car).includes(idx);
}


// ── Animace (core/trainAnim.js – časování sdílí fronta i server) ───────────────
// Geometrie pásu pro aktuální stav (null = jízdní řád na mobilu nebo není vlak).
// Kam letí vagon, který opouští hru (balíček vagonů): rub na pásu, na mobilu jízdní řád.
function gtrRailDeckPos() {
    const B = currentLayout().gtrBand;
    if (B) return { x: B.deckX, y: B.deckY, scale: B.scale };
    const n = (state && (state.gtrStationCount || (state.gtrStations || []).length)) || 1;
    const t = trainStrip(currentLayout(), n);
    if (t.kind === 'strip') return { x: t.deckX, y: t.deckY, scale: 46 / CARD_TEX_H };
    const r = t.rect;
    return { x: r.x0 + 60, y: r.y1 - 40, scale: 0.12 };
}

// Intro: kde leží a míchají se balíček stanic a balíček vagonů. Celý stůl: rovnou na
// herních místech v pásu (na konci intra se nic nehýbe, převezme je deska). Kompaktní
// stůl: na PC uprostřed nad řadou intro balíčků (vpravo v řadě už sedí soupeř), na mobilu
// v řadě napravo od vybavení Zlaté horečky (nad ní jsou soupeři); na konci vagony sjedou
// na balíček vagonů pásu / jízdního řádu a stanice zmizí (`band: false`).
function introGtrDeckPos() {
    const B = currentLayout().gtrBand;
    if (B) return { band: true, cars: { x: B.deckX, y: B.deckY, scale: B.scale },
                    st: { x: B.stX, y: B.stY, scale: B.scale } };
    if (currentLayout().oppMode === 'ring')
        return { band: false, cars: { x: 1040, y: 370, scale: 0.30 }, st: { x: 880, y: 370, scale: 0.30 } };
    const x = INTRO_GEAR_DECK.x + 160;
    return { band: false, cars: { x, y: 540, scale: 0.30 }, st: { x: x + 160, y: 540, scale: 0.30 } };
}

// Je karta vagon? (Klient zná vagony z dat rozšíření.)
function gtrIsRailcarId(id) {
    const d = gtrClientData();
    return !!d && (d.railcars || []).some(c => c.id === id);
}

// Dočasné sprity celého vlaku na poloze `pos` (z aktuálního stavu) – jízda je pak posouvá.
// Rovnou započte jednu běžící animaci (`busy`; odečte ji _gtrRideDone). Musí to být PŘED
// renderUI níž: s `busy = 0` by ji _gtrRideSettle hned uvolnil a sprity, které animace
// přidá potom (doplněné vagony, nový vlak po restartu), by zůstaly viset na stole.
function _gtrRideStart(t, pos) {
    if (App.gtrRide) { App.gtrRide.busy++; return App.gtrRide; }
    const tr = state.gtrTrain;
    const ride = { sig0: _gtrSig(state), busy: 1, until: 0, pos, sprites: [], cars: new Map(), timer: null };
    ride.loco = _gtrCarImg(t, gtrLocoTex(tr.loco), t.col(3 + pos), 1, true);
    ride.sprites.push(ride.loco);
    (tr.cars || []).forEach((car, i) => {
        const col = 3 + pos - 1 - i;
        if (col < 0) return;
        const img = _gtrCarImg(t, getCardTex(car.id), t.col(col), _gtrCarAlpha(t, col), true);
        ride.sprites.push(img);
        ride.cars.set(car.id, img);
    });
    App.gtrRide = ride;
    renderUI();   // pás teď vlak nekreslí (drží ho dočasné sprity)
    return ride;
}

function _gtrRideDone(ride, ms) {
    ride.busy = Math.max(0, ride.busy - 1);
    ride.until = Date.now() + 3000;
    if (ride.timer) ride.timer.remove(false);
    ride.timer = gameScene.time.delayedCall(3200 + (ms || 0), () => { _gtrRideRelease(ride); renderUI(); });
    renderUI();
}

// Nový vagon z balíčku vagonů na konec vlaku: letí rubem, cestou se otočí a dosedne do
// sloupce `col` (pak ho drží jízda jako ostatní). Čekající se ztlumí až po dosednutí.
function _gtrDealCar(t, ride, id, col, delay, ms) {
    gameScene.time.delayedCall(delay, () => {
        if (App.gtrRide !== ride) return;
        const from = gtrRailDeckPos(), band = t.kind === 'band', tex = getCardTex(id);
        animateCardFlip(from.x, from.y, t.col(col), band ? t.trY : t.carY + t.carH / 2, GTR_CAR_BACK, tex, {
            startScale: from.scale, endScale: band ? t.scale : t.colW / CARD_TEX_W * 0.6, duration: ms,
            onComplete: () => {
                if (App.gtrRide !== ride) return;
                const s = _gtrCarImg(t, tex, t.col(col), 1, true);
                ride.sprites.push(s);
                ride.cars.set(id, s);
                const a = _gtrCarAlpha(t, col);
                if (a < 1) gameScene.tweens.add({ targets: s, alpha: a, duration: GTR_ANIM.dealFadeMs });
            },
        });
    });
}

// Vlak sjede o `to − from` sloupců doprava; cedule stanic stojí.
function playGtrAdvance(data) {
    const t = _gtrGeoNow();
    const ms = gtrAdvanceMs(data);
    if (!t || !ms) return;
    const fresh = !App.gtrRide;
    const ride = _gtrRideStart(t, fresh ? data.from : App.gtrRide.pos);
    // První posun hry se hraje až po intru, kdy ho stav klienta dávno má – na nový otisk
    // vlaku by se čekalo marně, takže jízda po dojezdu končí hned (_gtrRideSettle).
    if (fresh && state.gtrTrain.pos === data.to) ride.sig0 = null;
    const dx = (data.to - ride.pos) * t.colW;
    ride.pos = data.to;
    const live = ride.sprites.filter(s => s && s.active);
    live.forEach(s => {
        gameScene.tweens.add({ targets: s, x: s.x + dx, duration: ms - GTR_ANIM.bufMs, ease: 'Sine.easeInOut' });
        // Čekající vagon, který vjel na trať, se rozsvítí.
        const col = Math.round((s.x + dx - t.left) / t.colW - 0.5);
        if (col >= 3 && s.alpha < 1) gameScene.tweens.add({ targets: s, alpha: 1, duration: ms - GTR_ANIM.bufMs });
    });
    gameScene.time.delayedCall(ms, () => _gtrRideDone(ride));
}

// Míchání balíčku vagonů / stanic na jeho místě: vrchní karty se párkrát rozjedou do
// stran a vrátí se (balíček na stole pod nimi leží dál).
function _gtrShufflePile(pos, back, ms) {
    if (!gameScene || !pos) return;
    const dx = 500 * pos.scale * 0.32, n = 3, one = ms / n / 2;
    [-1, 1].forEach(dir => {
        const s = gameScene.add.image(pos.x, pos.y, back).setScale(pos.scale).setDepth(803 + (dir > 0 ? 1 : 0));
        gameScene.tweens.add({ targets: s, x: pos.x + dir * dx, angle: dir * 5, duration: one, yoyo: true,
                               repeat: n - 1, ease: 'Sine.easeInOut',
                               onComplete: () => { if (s.active) s.destroy(); } });
    });
}

// Karty `sprites` (stanice / vagony) se shrnou na místo `x` a jako jedna hromádka zajedou
// pod svůj balíček – stejným pohybem jako vybavení Zlaté horečky (_flyUnderPile).
function _gtrGatherUnder(sprites, x, y, pile, at) {
    const A = GTR_ANIM;
    const live = sprites.filter(s => s && s.active);
    if (!live.length) return;
    gameScene.time.delayedCall(at, () => live.forEach((s, i) => {
        if (!s.active) return;
        s.setDepth(20 + i);
        gameScene.tweens.add({ targets: s, x, y, duration: A.gatherMs, ease: 'Sine.easeInOut' });
    }));
    gameScene.time.delayedCall(at + A.gatherMs + A.gatherHoldMs, () => {
        const top = live[live.length - 1];
        if (!top.active) return;
        const tex = top.texture.key, sc = top.scaleX;
        live.forEach(s => { if (s.active) s.destroy(); });
        _flyUnderPile(tex, { x, y }, pile, { ang: 0, sc, flyMs: A.pileFlyMs, slideMs: A.pileSlideMs });
    });
}

// ③ Lokomotiva se zvětší doprostřed (jako sejmutá karta), otočí se na druhou stranu, chvíli
// ji všichni vidí a dosedne na začátek trati. `from`/`to` = { x, y, scale }.
function _gtrLocoTurn(from, to, oldTex, newTex, at, onDone) {
    const A = GTR_ANIM;
    gameScene.time.delayedCall(at, () => {
        const spr = gameScene.add.image(from.x, from.y, oldTex).setScale(from.scale).setDepth(900);
        gameScene.tweens.add({ targets: spr, x: REVEAL_CX, y: REVEAL_CY, scaleX: REVEAL_BIG, scaleY: REVEAL_BIG,
                               duration: A.locoZoomMs, ease: 'Cubic.easeOut' });
        const flipAt = A.locoZoomMs + A.locoShowMs;
        gameScene.tweens.add({ targets: spr, scaleX: 0, delay: flipAt, duration: A.locoFlipMs / 2, ease: 'Sine.easeIn',
            onComplete: () => {
                if (!spr.active) return;
                spr.setTexture(newTex);
                gameScene.tweens.add({ targets: spr, scaleX: REVEAL_BIG, duration: A.locoFlipMs / 2, ease: 'Sine.easeOut' });
            } });
        gameScene.tweens.add({ targets: spr, x: to.x, y: to.y, scaleX: to.scale, scaleY: to.scale,
            delay: flipAt + A.locoFlipMs + A.locoHoldMs, duration: A.locoBackMs, ease: 'Cubic.easeInOut',
            onComplete: () => { if (onDone) onDone(); if (spr.active) spr.destroy(); } });
    });
}

// Restart tratě po konečné – kroky ①–⑤ jsou popsané v core/trainAnim.js (gtr_restart), časy
// dává gtrRestartTimes. Celou dobu drží vlak i stanice dočasné sprity (App.gtrRide), deska
// je nekreslí; převezme je až s novým stavem, takže nic neproblikne.
function playGtrRestart(data) {
    const t = _gtrGeoNow();
    const A = GTR_ANIM;
    const newLoco = gtrLocoTex(data.loco);
    if (!t) {   // jízdní řád na mobilu: jen lokomotiva doprostřed a zpátky
        if (!state || !state.gtrTrain) return;
        const r = trainStrip(currentLayout(), state.gtrStationCount || 1).rect;
        const at = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, scale: 0.12 };
        _gtrLocoTurn(at, at, gtrLocoTex(state.gtrTrain.loco), newLoco, gtrRestartTimes(data, false).loco);
        return;
    }
    const band = t.kind === 'band';
    const T = gtrRestartTimes(data, band);
    const oldLoco = gtrLocoTex(state.gtrTrain.loco);
    const ride = _gtrRideStart(t, App.gtrRide ? App.gtrRide.pos : state.gtrTrain.pos);
    const live = () => App.gtrRide === ride;
    const cars = [...ride.cars.values()];
    ride.cars.clear();
    const carPile = { ...gtrRailDeckPos(), back: GTR_CAR_BACK };
    if (band) {
        const stPile = { x: t.stX, y: t.stY, scale: t.scale, back: GTR_ST_BACK };
        // Stanice přebírá jízda: deska je od teď nekreslí (hideSt).
        const old = (state.gtrStations || []).map((st, k) =>
            gameScene.add.image(t.col(3 + k), t.stY, gtrStationTex(st.key)).setScale(t.scale).setDepth(5));
        ride.sprites.push(...old);
        ride.hideSt = true;
        renderUI();
        // ① stanice, ② vagony na hromádku a pod balíček.
        _gtrGatherUnder(old, t.col(3), t.stY, stPile, T.stGather);
        _gtrGatherUnder(cars, cars.length ? cars[cars.length - 1].x : 0, t.trY, carPile, T.carGather);
        // ④ nová trať po jedné z balíčku stanic.
        (data.stations || []).forEach((key, k) => gameScene.time.delayedCall(T.st.starts[k], () => {
            if (!live()) return;
            const tex = gtrStationTex(key), x = t.col(3 + k);
            animateCardFlip(stPile.x, stPile.y, x, t.stY, GTR_ST_BACK, tex, {
                startScale: t.scale, endScale: t.scale, duration: A.restartDealMs,
                onComplete: () => {
                    if (live()) ride.sprites.push(gameScene.add.image(x, t.stY, tex).setScale(t.scale).setDepth(5));
                } });
        }));
        if (T.st.shuffleAt != null) gameScene.time.delayedCall(T.st.shuffleAt, () => { if (live()) _gtrShufflePile(stPile, GTR_ST_BACK, A.shuffleMs); });
    } else {
        // Pás ořezů: starý vlak odjede a zmizí.
        cars.filter(s => s.active).forEach(s => gameScene.tweens.add({ targets: s, x: s.x + t.colW * 0.6, alpha: 0,
            delay: T.carGather, duration: A.gatherMs, ease: 'Sine.easeIn' }));
    }
    // ③ Lokomotiva.
    const locoX = ride.loco && ride.loco.active ? ride.loco.x : t.endX + t.colW / 2;
    const locoY = band ? t.trY : t.carY + t.carH / 2, locoSc = band ? t.scale : t.colW / CARD_TEX_W;
    gameScene.time.delayedCall(T.loco, () => { if (ride.loco && ride.loco.active) ride.loco.destroy(); });
    _gtrLocoTurn({ x: locoX, y: locoY, scale: locoSc }, { x: t.col(3), y: locoY, scale: locoSc }, oldLoco, newLoco, T.loco, () => {
        if (!live()) return;
        ride.loco = _gtrCarImg(t, newLoco, t.col(3), 1, true);
        ride.sprites.push(ride.loco);
    });
    // ⑤ Vagony z balíčku vagonů (cars[0] hned za lokomotivou).
    (data.cars || []).forEach((id, i) => {
        if (2 - i >= 0) _gtrDealCar(t, ride, id, 2 - i, T.car.starts[i], A.restartDealMs);
    });
    if (T.car.shuffleAt != null) gameScene.time.delayedCall(T.car.shuffleAt, () => { if (live()) _gtrShufflePile(carPile, GTR_CAR_BACK, A.shuffleMs); });
    ride.pos = 0;
    gameScene.time.delayedCall(T.total, () => _gtrRideDone(ride));
}

// Vagon odchází ze stolu POD balíček vagonů (platba, použití, Cat Balou, vyřazení…).
// Na mobilním jízdním řádu balíček nakreslený není, karta se tam jen vsune.
function gtrFlyUnder(id, from, o, onDone) {
    const A = GTR_ANIM;
    const drawn = !!_gtrGeoNow();
    _flyUnderPile(getCardTex(id), from, { ...gtrRailDeckPos(), back: drawn ? GTR_CAR_BACK : null },
        { ...o, flyMs: A.underFlyMs, slideMs: A.underSlideMs }, onDone);
}

// Braní vagonu: ① ořez se zvedne a přejde v celou kartu, ② let do pásu vyložených karet
// hráče, ③ vagony za ním se dosunou a nový vyjede z balíčku vagonů. Na mobilu letí
// karta rovnou z jízdního řádu.
function playGtrTake(data, h) {
    const A = GTR_ANIM;
    const to = h.getBoardPos(data.toIdx, data.boardIdx ?? 1);
    const endAngle = h.sideAngle(data.toIdx), endScale = h.sideScale(data.toIdx);
    const t = _gtrGeoNow();
    const tex = getCardTex(data.carId);
    let fromX, fromY, startScale;
    if (t) {
        const ride = _gtrRideStart(t, App.gtrRide ? App.gtrRide.pos : state.gtrTrain.pos);
        const col = 3 + ride.pos - 1 - data.carIdx;
        fromX = t.col(col);
        fromY = t.kind === 'band' ? t.trY : t.carY + t.carH / 2;
        startScale = t.kind === 'band' ? t.scale : t.colW / CARD_TEX_W;
        const crop = ride.cars.get(data.carId);
        if (crop && crop.active) crop.destroy();
        ride.cars.delete(data.carId);
        // ③ Vagony za ním (vzdálenější od lokomotivy) se dosunou o sloupec, nový vyjede.
        const ids = (state.gtrTrain.cars || []).map(c => c.id);
        ids.slice(data.carIdx + 1).forEach(id => {
            const s = ride.cars.get(id);
            if (!s || !s.active) return;
            // Čekající vagon, který se dosunul pod stanici, se rozsvítí (jako při jízdě).
            const onTrack = Math.round((s.x + t.colW - t.left) / t.colW - 0.5) >= 3;
            gameScene.tweens.add({ targets: s, x: s.x + t.colW, ...(onTrack ? { alpha: 1 } : {}),
                                   delay: A.takeLiftMs + A.takeFlyMs,
                                   duration: A.takeSlideMs, ease: 'Sine.easeInOut' });
        });
        // Doplněný vagon se řadí na konec vlaku: po odebrání má vlak ids.length − 1 vagonů.
        // Došel-li balíček vagonů, nejdřív se zamíchá (`refillShuffle`).
        const dealAt = A.takeLiftMs + A.takeFlyMs;
        const shMs = data.refillShuffle != null ? A.shuffleMs : 0;
        if (shMs) gameScene.time.delayedCall(dealAt, () => _gtrShufflePile(gtrRailDeckPos(), GTR_CAR_BACK, shMs));
        (data.refill || []).forEach((id, k) => {
            const col2 = 3 + ride.pos - 1 - (ids.length - 1 + k);
            if (col2 < 0) return;
            _gtrDealCar(t, ride, id, col2, dealAt + shMs + A.takeDealAt + k * A.dealGapMs, A.dealMs);
        });
        gameScene.time.delayedCall(gtrTakeMs(data), () => _gtrRideDone(ride));
    } else {
        const n = state.gtrStationCount || 1;
        const r = trainStrip(currentLayout(), n).rect;
        fromX = (r.x0 + r.x1) / 2;
        fromY = (r.y0 + r.y1) / 2;
        startScale = 0.2;
    }
    // ① Zvednutí: celá karta vyroste z ořezu nad pás, ② let na stůl hráče (líc nahoru →
    // exactAngle, startScale/endScale podle zdroje a cíle).
    // V pásu celých karet už karta celá je – jen se o kousek zvedne a zvětší.
    const band = !!t && t.kind === 'band';
    const s0 = band ? startScale : startScale * 0.6, s1 = band ? startScale * 1.12 : startScale * 1.15;
    const spr = gameScene.add.image(fromX, fromY, tex).setScale(s0).setDepth(820).setAlpha(0.97);
    gameScene.tweens.add({
        targets: spr, y: fromY - 40, scaleX: s1, scaleY: s1,
        duration: A.takeLiftMs, ease: 'Sine.easeOut',
        onComplete: () => {
            if (spr.active) spr.destroy();
            animateCard(fromX, fromY - 40, to.x, to.y, tex, A.takeFlyMs, null, {
                startAngle: 0, endAngle, exactAngle: true, startScale: s1, endScale,
                holdUntil: () => h.onBoardOf(data.toIdx, data.carId) });
        },
    });
}

// Salonní vůz (V3): vagon z balíčku vagonů (rub) přeletí na stůl hráče a cestou se
// překlopí lícem. Startuje ve velikosti rubu balíčku vagonů, dosedá ve velikosti stolu.
// Vagon duchů od šerifa (V4, `fromIdx`): letí lícem nahoru z jeho stolu (z místa, kam
// by si ho vyložil) na stůl obdarovaného.
function playGtrDeal(data, h) {
    const to = h.getBoardPos(data.toIdx, data.boardIdx ?? 1);
    App.stealHideIds.add(data.carId);
    renderUI();
    if (data.fromIdx != null) {
        const n = (state && state.players[data.fromIdx] && state.players[data.fromIdx].board.length) || 0;
        const src = h.getBoardPos(data.fromIdx, n + 1);
        animateCard(src.x, src.y, to.x, to.y, getCardTex(data.carId), GTR_ANIM.takeFlyMs,
            () => { App.stealHideIds.delete(data.carId); renderUI(); }, {
            startAngle: h.sideAngle(data.fromIdx), endAngle: h.sideAngle(data.toIdx), exactAngle: true,
            startScale: h.sideScale(data.fromIdx), endScale: h.sideScale(data.toIdx) });
        return;
    }
    const from = gtrRailDeckPos();
    animateCardFlip(from.x, from.y, to.x, to.y, GTR_CAR_BACK, getCardTex(data.carId), {
        flip: true, startAngle: 0, endAngle: h.sideAngle(data.toIdx),
        startScale: from.scale, endScale: h.sideScale(data.toIdx), duration: GTR_ANIM.takeFlyMs,
        onComplete: () => { App.stealHideIds.delete(data.carId); renderUI(); },
    });
}

// ── Vagony „odhoď" s volbou (V3): Dobytčák, Poštovní vůz, Salonní vůz ──────────
// Jedno okno pro tři fáze. Dobytčák: klik na jednu ze 3 karet z odhozu = vezmi si ji.
// Poštovní vůz: vyber 1 ze 3 právě líznutých karet + komu ji dáš. Salonní vůz: vyber
// vagon, který si necháš, a komu jde druhý. Volba se drží v `App.gtrPick` (vynuluje
// se, jakmile fáze skončí). Ostatní hráči vidí jen titulek (hra čeká na hráče).
function renderGtrPickOverlay() {
    if (!state || myIndex == null) { App.gtrPick = null; return; }
    const cattle = gtrCattlePhase(state, myIndex), mail = gtrMailPhase(state, myIndex),
          lounge = gtrLoungePhase(state, myIndex);
    if (!cattle && !mail && !lounge) { App.gtrPick = null; return; }
    const kind = cattle ? 'cattle' : mail ? 'mail' : 'lounge';
    if (!App.gtrPick || App.gtrPick.kind !== kind) App.gtrPick = { kind, cardId: null, toIdx: null };
    const sel = App.gtrPick;
    const D0 = TRAIN_DEPTH;
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };
    add(gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.8)
        .setInteractive().setDepth(D0));
    const titleTxt = cattle ? '🐄 Dobytčák – vezmi si 1 ze 3 karet z odhozu'
        : mail ? '✉️ Poštovní vůz – 1 z líznutých karet dej jinému hráči'
        : '🛋️ Salonní vůz – jeden vagon si nech, druhý dej jinému hráči';
    const title = themeTitle(gameScene, 960, stageTop() + 90, titleTxt, { fontSize: '32px' });
    title.bg.setDepth(D0 + 2);
    title.txt.setDepth(D0 + 3);

    const ids = cattle ? (state.pendingGtrCattle.cards || [])
        : mail ? (state.pendingGtrMail.cards || []).filter(id => id != null)
        : (state.pendingGtrLounge.cars || []).map(c => c.id);
    const cars = lounge ? (state.pendingGtrLounge.cars || []) : null;
    const sc = 0.42, cw = CARD_TEX_W * sc, gap = 40;
    const cy = stageTop() + 150 + CARD_TEX_H * sc / 2;
    const x0 = 960 - (ids.length - 1) * (cw + gap) / 2;
    ids.forEach((id, k) => {
        const on = sel.cardId === id;
        // Salonní vůz: vagon, který si šerif nechat nesmí (Vagon duchů), nejde vybrat.
        const keepOk = !lounge || ids.length === 1 ||
            gtrLoungeOk(state, myIndex, id, gtrPickOtherTarget(cars.find(c => c.id !== id)));
        const img = add(gameScene.add.image(x0 + k * (cw + gap), cy, getCardTex(id)).setScale(sc).setDepth(D0 + 4));
        if (on) img.setTint(0xffff66);
        if (!keepOk) { img.setAlpha(0.45); return; }
        img.setInteractive({ useHandCursor: true });
        img.on('pointerover', () => img.setScale(sc * 1.05));
        img.on('pointerout', () => img.setScale(sc));
        img.on('pointerdown', () => {
            if (App.blockInput) return;
            if (cattle) {
                socket.emit('gtr_cattle', { cardId: id });
                App.blockInput = true;
                App.gtrPick = null;
            } else {
                App.gtrPick = { ...sel, cardId: id };
            }
            renderUI();
        });
    });
    if (cattle) return;

    // Komu: Poštovní vůz = vybraná karta, Salonní vůz = ten DRUHÝ vagon.
    const by = cy + CARD_TEX_H * sc / 2 + 50;
    const loneKeep = lounge && ids.length === 1 && gtrLoungeOk(state, myIndex, ids[0], null);
    const targets = loneKeep ? [] : state.players.map((p, i) => i).filter(i => i !== myIndex && (
        mail ? isInPlay(state.players[i])
        : ids.length === 1 ? gtrLoungeOk(state, myIndex, null, i)
        : sel.cardId != null ? gtrLoungeOk(state, myIndex, sel.cardId, i)
        : staysInPlay(state.players[i])));
    if (sel.toIdx != null && !targets.includes(sel.toIdx)) sel.toIdx = null;
    add(gameScene.add.text(960, by, loneKeep ? 'Líznul se jen jeden vagon – patří tobě.'
        : lounge && ids.length === 1 ? 'Líznul se jen jeden vagon a šerif si ho nechat nesmí – komu ho dáš?'
        : mail ? 'Komu kartu dáš?'
        : 'Komu dáš druhý vagon?',
        { fontFamily: THEME.fontUI, fontSize: '22px', color: THEME.color.textMuted }).setOrigin(0.5).setDepth(D0 + 3));
    const bw = 190, bgap = 12, bx0 = 960 - (targets.length - 1) * (bw + bgap) / 2;
    targets.forEach((ti, k) => {
        const { bg } = themeButton(gameScene, bx0 + k * (bw + bgap), by + 50, bw, 44,
            (state.players[ti].name || `#${ti}`) + (staysInPlay(state.players[ti]) ? '' : ' ✝'), {
            ...themeToggleStyle(sel.toIdx === ti), fontSize: '18px',
            onClick: () => { if (!App.blockInput) { App.gtrPick = { ...sel, toIdx: ti }; renderUI(); } },
        });
        bg.setDepth(D0 + 4);
    });
    const keepId = lounge && ids.length === 1 ? (loneKeep ? ids[0] : null) : sel.cardId;
    const ready = mail ? gtrMailOk(state, myIndex, sel.cardId, sel.toIdx)
        : gtrLoungeOk(state, myIndex, keepId, loneKeep ? null : sel.toIdx);
    const okLabel = mail ? '✉️ DÁT KARTU' : '🛋️ VYLOŽIT VAGONY';
    const { bg: ok } = themeButton(gameScene, 960, by + 120, 300, 52, okLabel, {
        ...themeToggleStyle(ready), fontSize: '21px',
        onClick: () => {
            if (!ready || App.blockInput) return;
            if (mail) socket.emit('gtr_mail', { cardId: sel.cardId, toIdx: sel.toIdx });
            else socket.emit('gtr_lounge', { keepId, toIdx: loneKeep ? null : sel.toIdx });
            App.blockInput = true;
            App.gtrPick = null;
            renderUI();
        },
    });
    ok.setDepth(D0 + 6);
    if (!ready) ok.setAlpha(0.5);
}
// Mapa: vrchní 2 karty balíčku vidí jen majitel (fáze GTR_MAP) – jednu smí odhodit.
function renderGtrMapOverlay() {
    if (!state || myIndex == null || !gtrMapPhase(state, myIndex)) { App.gtrMapPick = null; return; }
    const cards = (state.pendingGtrMap.cards || []).filter(Boolean);
    if (App.gtrMapPick != null && !cards.some(c => c.id === App.gtrMapPick)) App.gtrMapPick = null;
    const D0 = TRAIN_DEPTH;
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };
    add(gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.8)
        .setInteractive().setDepth(D0));
    const title = themeTitle(gameScene, 960, stageTop() + 90,
        '🗺️ Mapa – vrchní karty balíčku; jednu smíš odhodit', { fontSize: '32px' });
    title.bg.setDepth(D0 + 2);
    title.txt.setDepth(D0 + 3);
    const sc = 0.42, cw = CARD_TEX_W * sc, gap = 40;
    const cy = stageTop() + 150 + CARD_TEX_H * sc / 2;
    const x0 = 960 - (cards.length - 1) * (cw + gap) / 2;
    cards.forEach((c, k) => {
        const img = add(gameScene.add.image(x0 + k * (cw + gap), cy, getCardTex(c.id)).setScale(sc).setDepth(D0 + 4));
        if (App.gtrMapPick === c.id) img.setTint(0xff8866);
        img.setInteractive({ useHandCursor: true });
        img.on('pointerover', () => img.setScale(sc * 1.05));
        img.on('pointerout', () => img.setScale(sc));
        img.on('pointerdown', () => {
            if (App.blockInput) return;
            App.gtrMapPick = App.gtrMapPick === c.id ? null : c.id;
            renderUI();
        });
    });
    const by = cy + CARD_TEX_H * sc / 2 + 50;
    add(gameScene.add.text(960, by, k0Text(cards.length),
        { fontFamily: THEME.fontUI, fontSize: '22px', color: THEME.color.textMuted }).setOrigin(0.5).setDepth(D0 + 3));
    const send = (id) => {
        if (App.blockInput) return;
        socket.emit('gtr_map', { discardId: id });
        App.blockInput = true;
        App.gtrMapPick = null;
        renderUI();
    };
    const picked = App.gtrMapPick != null;
    const { bg: b1 } = themeButton(gameScene, 960 - 170, by + 70, 300, 52, '🗑️ ODHODIT VYBRANOU',
        { ...themeToggleStyle(picked), fontSize: '21px', onClick: () => { if (picked) send(App.gtrMapPick); } });
    b1.setDepth(D0 + 6);
    if (!picked) b1.setAlpha(0.5);
    const { bg: b2 } = themeButton(gameScene, 960 + 170, by + 70, 300, 52, '✋ NECHAT VŠE',
        { ...themeToggleStyle(true), fontSize: '21px', onClick: () => send(null) });
    b2.setDepth(D0 + 6);
    function k0Text(n) {
        return n > 1 ? 'První zleva leží navrchu. Klikni na kartu, kterou chceš odhodit.'
            : 'V balíčku byla jen jedna karta.';
    }
}
// Shade O'Connor: vlak se posunul mimo jeho tah – vybere kartu z ruky (odhodí ji a lízne
// si), nebo nechá být. Okno drží fáze GTR_SHADE (jen pro Shada); ruka je jeho vlastní,
// takže se kreslí lícem. Vybraná karta žije v `App.gtrShadePick`.
function renderGtrShadeOverlay() {
    if (!state || myIndex == null || !gtrShadePhase(state, myIndex)) { App.gtrShadePick = null; return; }
    const hand = (state.players[myIndex].hand || []).filter(Boolean);
    if (App.gtrShadePick != null && !hand.some(c => c.id === App.gtrShadePick)) App.gtrShadePick = null;
    const D0 = TRAIN_DEPTH;
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };
    add(gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.8)
        .setInteractive().setDepth(D0));
    const title = themeTitle(gameScene, 960, stageTop() + 90,
        "🚂 Shade O'Connor – vlak se posunul: odhoď 1 kartu a lízni si 1?", { fontSize: '32px' });
    title.bg.setDepth(D0 + 2);
    title.txt.setDepth(D0 + 3);
    const sc = 0.34, cw = CARD_TEX_W * sc;
    const step = Math.min(cw + 24, 1600 / Math.max(1, hand.length));
    const cy = stageTop() + 160 + CARD_TEX_H * sc / 2;
    const x0 = 960 - (hand.length - 1) * step / 2;
    hand.forEach((c, k) => {
        const picked = App.gtrShadePick === c.id;
        const img = add(gameScene.add.image(x0 + k * step, cy - (picked ? 18 : 0), getCardTex(c.id)).setScale(sc).setDepth(D0 + 4));
        if (picked) img.setTint(0xff8866);
        img.setInteractive({ useHandCursor: true });
        img.on('pointerover', () => startCardZoom(getCardTex(c.id), 'gtrshade:' + c.id));
        img.on('pointerout', scheduleZoomFade);
        img.on('pointerdown', () => {
            if (App.blockInput) return;
            App.gtrShadePick = picked ? null : c.id;
            renderUI();
        });
    });
    const by = cy + CARD_TEX_H * sc / 2 + 60;
    const send = (id) => {
        if (App.blockInput) return;
        socket.emit('gtr_shade', { cardId: id });
        App.blockInput = true;
        App.gtrShadePick = null;
        renderUI();
    };
    const picked = App.gtrShadePick != null;
    const { bg: b1 } = themeButton(gameScene, 960 - 170, by, 300, 52, '🔁 ODHODIT A LÍZNOUT',
        { ...themeToggleStyle(picked), fontSize: '21px', onClick: () => { if (picked) send(App.gtrShadePick); } });
    b1.setDepth(D0 + 6);
    if (!picked) b1.setAlpha(0.5);
    const { bg: b2 } = themeButton(gameScene, 960 + 170, by, 300, 52, '✋ NECHAT BÝT',
        { ...themeToggleStyle(true), fontSize: '21px', onClick: () => send(null) });
    b2.setDepth(D0 + 6);
}
// Sgt. Blaze: volba „koho vyjmout" z hromadného efektu se posílá se zahráním (`exempt`).
// Vybírá se klikem na postavu (gtrAimClick), drží ji `App.gtrBlazeExempt` a tenhle
// obal ji přibalí k akcím, které hromadný efekt spouští – takže se nemusí sahat na každé
// místo, odkud se karta hraje. Server volbu ověří (gtrBlazePickOk) a hromadný efekt si ji
// vezme (_blazeTake); po odeslání propadá.
const GTR_BLAZE_EVENTS = ['play_card', 'play_special', 'activate_green_card', 'discard_extra_choose'];
(function () {
    const raw = socket.emit.bind(socket);
    socket.emit = function (ev, data, ...rest) {
        if (GTR_BLAZE_EVENTS.includes(ev) && App.gtrBlazeExempt != null) {
            if (data && typeof data === 'object') data = { ...data, exempt: App.gtrBlazeExempt };
            else if (ev === 'play_card' && Number.isInteger(data)) data = { index: data, exempt: App.gtrBlazeExempt };
            App.gtrBlazeExempt = null;
        }
        return raw(ev, data, ...rest);
    };
})();


// Evan Babbit: odklon karty BANG! – vybere kartu stejné barvy z ruky a nového cíle ve
// vzdálenosti 1 (gtrEvanCards / gtrEvanTargets – tytéž dotazy jako server). Okno drží
// `App.gtrEvan = { cardId, toIdx }`; zavře se samo, když odklon přestane jít.
function renderGtrEvanOverlay() {
    if (!state || myIndex == null || !gtrEvanOk(state, myIndex, null) || App.blockInput) { App.gtrEvan = null; return; }
    const sel = App.gtrEvan;
    const cards = gtrEvanCards(state, myIndex);
    const tg = gtrEvanTargets(state, myIndex);
    if (sel.cardId != null && !cards.some(c => c.id === sel.cardId)) sel.cardId = null;
    if (sel.toIdx != null && !tg.includes(sel.toIdx)) sel.toIdx = null;
    if (sel.toIdx == null && tg.length === 1) sel.toIdx = tg[0];
    const D0 = TRAIN_DEPTH;
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };
    add(gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.8)
        .setInteractive().setDepth(D0));
    const b = gtrEvanBang(state);
    const title = themeTitle(gameScene, 960, stageTop() + 90,
        `↪ Evan Babbit – odklonit ${b ? b.name : 'BANG!'} (${b ? effSuit(state, b) : ''}): odhoď kartu stejné barvy`, { fontSize: '30px' });
    title.bg.setDepth(D0 + 2);
    title.txt.setDepth(D0 + 3);
    const sc = 0.34, cw = CARD_TEX_W * sc;
    const step = Math.min(cw + 24, 1600 / Math.max(1, cards.length));
    const cy = stageTop() + 160 + CARD_TEX_H * sc / 2;
    const x0 = 960 - (cards.length - 1) * step / 2;
    cards.forEach((c, k) => {
        const picked = sel.cardId === c.id;
        const img = add(gameScene.add.image(x0 + k * step, cy - (picked ? 18 : 0), getCardTex(c.id)).setScale(sc).setDepth(D0 + 4));
        if (picked) img.setTint(0xffe28a);
        img.setInteractive({ useHandCursor: true });
        img.on('pointerover', () => startCardZoom(getCardTex(c.id), 'gtrevan:' + c.id));
        img.on('pointerout', scheduleZoomFade);
        img.on('pointerdown', () => { App.gtrEvan = { ...sel, cardId: picked ? null : c.id }; renderUI(); });
    });
    // Nový cíl (vzdálenost 1, ne střelec).
    const ty = cy + CARD_TEX_H * sc / 2 + 50;
    add(gameScene.add.text(960, ty, 'Na koho výstřel odkloníš:', {
        fontFamily: THEME.fontUI, fontSize: '20px', color: THEME.color.textMuted }).setOrigin(0.5).setDepth(D0 + 3));
    const bw = 200, gap = 12, bx0 = 960 - (tg.length - 1) * (bw + gap) / 2;
    tg.forEach((ti, k) => {
        const on = sel.toIdx === ti;
        const { bg } = themeButton(gameScene, bx0 + k * (bw + gap), ty + 48, bw, 42, state.players[ti].name || `#${ti}`, {
            ...themeToggleStyle(on), fontSize: '18px',
            onClick: () => { App.gtrEvan = { ...sel, toIdx: ti }; renderUI(); },
        });
        bg.setDepth(D0 + 4);
    });
    const ready = sel.cardId != null && sel.toIdx != null;
    const by = ty + 130;
    const { bg: b1 } = themeButton(gameScene, 960 - 170, by, 300, 52, '↪ ODKLONIT', {
        ...themeToggleStyle(ready), fontSize: '21px',
        onClick: () => {
            if (!ready || App.blockInput) return;
            socket.emit('gtr_evan', { cardId: sel.cardId, toIdx: sel.toIdx });
            App.blockInput = true;
            App.gtrEvan = null;
            renderUI();
        },
    });
    b1.setDepth(D0 + 6);
    if (!ready) b1.setAlpha(0.5);
    const { bg: b2 } = themeButton(gameScene, 960 + 170, by, 300, 52, '✕ Zpět k obraně', {
        fill: THEME.color.panelNum, fillHover: THEME.color.panelHiNum, stroke: THEME.color.borderNum,
        fontSize: '20px', onClick: () => { App.gtrEvan = null; renderUI(); } });
    b2.setDepth(D0 + 6);
}
// Pomocník pro šedivění: smí si hráč nechat vagon, když ten druhý půjde PRVNÍMU hráči,
// kterému smí? (Šerif a Vagon duchů – víc zakázaných kombinací nejsou.)
function gtrPickOtherTarget(otherCar) {
    if (!otherCar) return null;
    for (let i = 0; i < state.players.length; i++) {
        if (i === myIndex) continue;
        if (gtrCarSeatOk(state, myIndex, i, otherCar)) return i;
    }
    return null;
}
