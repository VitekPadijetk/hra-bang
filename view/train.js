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
// svítí vagony, které jde vzít (zelený obrys); klik na vagon ho vybere a pod pásem se
// ukáže platební lišta (renderGtrPayBar). Přepínač posunu zdarma je v liště – vlak se pak
// na stole posune o sloupec (náhled) a obrysy se přepočítají.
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

// Kolej pod řadou vlaku a konečná (zarážka s nápisem) – kreslí deska i intro.
function _drawGtrTrack(B, add) {
    const r = B.rect;
    add(gameScene.add.rectangle((B.left + B.endX) / 2, B.trY + B.cardH / 2 + 3, B.endX - B.left, 3, 0x6b5440, 1).setDepth(2));
    add(gameScene.add.rectangle(B.endX + 2, (r.y0 + r.y1) / 2, 4, r.y1 - r.y0 - 16, 0xd8b070, 1).setDepth(3));
    add(gameScene.add.text(B.endX + B.colW / 2 + 4, B.stY, 'KONEČNÁ', {
        fontFamily: THEME.fontUI, fontSize: '16px', color: '#ffd9a0', fontStyle: 'bold' }).setOrigin(0.5).setDepth(3));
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

// Rozdaná část trati a vlaku v intru (vlak stojí na startu, průhlednost jako na desce).
function _drawIntroGtrLay(s) {
    const B = currentLayout().gtrBand;
    if (!s.gtrLay || !B) return;
    const add = (o) => _iAdd(o);
    _drawGtrTrack(B, add);
    s.gtrLay.stations.forEach((key, k) =>
        add(gameScene.add.image(B.col(3 + k), B.stY, gtrStationTex(key)).setScale(B.scale).setDepth(2).setAlpha(0.7)));
    if (s.gtrLay.loco) _gtrCarImg(B, gtrLocoTex(s.gtrLay.loco), B.col(3), 1);
    s.gtrLay.cars.forEach((id, i) => _gtrCarImg(B, getCardTex(id), B.col(2 - i), 0.55));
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

    // Plocha pásu (jen tak široká, jak je vlak). Klik do pásu ve svém tahu otevře lištu.
    // Bez podkladu – na stole stačí samotné karty (hlášení); orámuje se, jen když jde
    // vagon vzít.
    const bx0 = B.deckX - B.colW / 2 - 6, bx1 = B.endX + B.colW + 6;
    const bg = add(gameScene.add.rectangle((bx0 + bx1) / 2, (r.y0 + r.y1) / 2, bx1 - bx0, r.y1 - r.y0 - 4, 0x1a0f08, 0)
        .setDepth(1));
    if (live && (gtrTakeOptions(state, myIndex).length + (gtrFreeAdvanceOk(state, myIndex) ? 1 : 0) > 0
                 || _gtrSanchoMode(sel))) {
        bg.setStrokeStyle(3, 0xffd24d, 0.9);
        bg.setInteractive({ useHandCursor: true });
        bg.on('pointerdown', openGtrTrain);
    }

    _drawGtrTrack(B, add);

    // Balíček vagonů v řadě vlaku a nad ním balíček stanic v řadě stanic (ruby jako
    // karty, bez počtu). Prázdný balíček zůstane jako bledé místo.
    const deckN = (state.deck && state.deck.railcars ? state.deck.railcars.length : 0);
    add(gameScene.add.image(B.deckX, B.deckY, GTR_CAR_BACK).setScale(B.scale).setDepth(2).setAlpha(deckN ? 1 : 0.35));
    const stN = (state.gtrStationPile || []).length;
    // Vagony leží přes spodní třetinu stanic – balíček stanic proto pod balíčkem vagonů.
    add(gameScene.add.image(B.deckX, B.stY, GTR_ST_BACK).setScale(B.scale).setDepth(1.5).setAlpha(stN ? 1 : 0.35));

    // Stanice: celé karty, projeté (mají vagon v dvojici) plně, ostatní přitlumené.
    (state.gtrStations || []).forEach((st, s) => {
        const x = B.col(3 + s);
        const tex = gtrStationTex(st.key);
        const img = add(gameScene.add.image(x, B.stY, tex).setScale(B.scale).setDepth(2)
            .setAlpha(s < shownPos ? 1 : 0.7));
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
    (tr.cars || []).forEach((car, i) => {
        const col = locoCol - 1 - i;
        if (col < 0) return;
        const x = B.col(col);
        const tex = getCardTex(car.id);
        const img = _gtrCarImg(B, tex, x, col < 3 ? 0.55 : 1);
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
        img.on('pointerdown', () => {
            if (App.blockInput) return;
            const targets = gtrPlaceTargets(state, myIndex, car);
            App.gtrTrain = { ...(water ? { mode: 'water', cardIdx: sel.cardIdx } : {}), carIdx: i, advance: adv, pay: [],
                             placeOn: targets.includes(myIndex) ? myIndex : (targets[0] ?? null) };
            renderUI();
        });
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
// se jen ve svém tahu otevře platební lišta (s přepínačem posunu zdarma).
function openGtrTrain() {
    if (!state || !state.gtrTrain || App.blockInput) return;
    if (currentLayout().gtrBand && !(myIndex != null && gtrTurnOk(state, myIndex))) return;
    App.gtrTrain = { carIdx: null, advance: false, pay: [], placeOn: null };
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
    if (currentLayout().gtrBand) { renderGtrPayBar(); return; }   // celý stůl: jen lišta
    const sel = App.gtrTrain;
    const tr = state.gtrTrain;
    const n = state.gtrStationCount || (state.gtrStations || []).length;
    const me = myIndex != null ? state.players[myIndex] : null;
    const water = sel.mode === 'water';
    const eotl = myIndex != null && gtrEotlTakePhase(state, myIndex);
    const myTurn = me && gtrTurnOk(state, myIndex);
    const canTake = water ? (me && gtrWaterOk(state, myIndex, null)) : (myTurn && gtrTakeLimitOk(state, myIndex));
    const advOk = !water && canTake && gtrFreeAdvanceOk(state, myIndex);
    if (sel.advance && !advOk) sel.advance = false;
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
        if (sel.carIdx === i) {
            add(gameScene.add.rectangle(x, trY, colW - 4, cardH + 8).setStrokeStyle(5, 0xffd24d, 1)
                .setDepth(TRAIN_DEPTH + 2));
        } else if (ok) {
            add(gameScene.add.rectangle(x, trY, colW - 4, cardH + 8).setStrokeStyle(3, 0x66dd66, 1)
                .setDepth(TRAIN_DEPTH + 2));
        }
        if (!ok) return;
        img.setInteractive({ useHandCursor: true });
        img.on('pointerdown', () => {
            const targets = gtrPlaceTargets(state, myIndex, car);
            App.gtrTrain = { ...(water ? { mode: 'water', cardIdx: sel.cardIdx } : {}), carIdx: i, advance: sel.advance, pay: [],
                             placeOn: targets.includes(myIndex) ? myIndex : (targets[0] ?? null) };
            renderUI();
        });
    });

    _gtrPayPanel(sel, { panelY: trY + cardH / 2 + 30, btnY: stageBottom() - 46, depth: TRAIN_DEPTH,
                        me, myTurn, canTake, advOk, add });
}

// Spodek okna „Vlak" a zároveň platební lišta režimu „celý stůl" (jedna komponenta, plán
// §2.13): čím zaplatit (karty z ruky i ve hře, podle gtrPayCandidates), komu vagon
// vyložit (Plošinový vůz, Vagon duchů), přepínač posunu zdarma, „VZÍT VAGON" a zavřít.
// `o.panelY` = horní hrana obsahu, `o.btnY` = řada tlačítek.
function _gtrPayPanel(sel, o) {
    const { me, myTurn, canTake, advOk, add } = o;
    const D0 = o.depth;
    const tr = state.gtrTrain;
    const panelY = o.panelY;
    const water = sel.mode === 'water';
    const eotl = myIndex != null && gtrEotlTakePhase(state, myIndex);
    const car = sel.carIdx != null ? (tr.cars || [])[sel.carIdx] : null;
    const sancho = _gtrSanchoMode(sel);
    const valid = car && canTake && _gtrCarTakeOk(sel, sel.carIdx, sel.advance);
    if (car && !valid) { sel.carIdx = null; sel.pay = []; }
    // Plošinový vůz / Vagon duchů „na kohokoli“: komu, se vybere AŽ po „VZÍT VAGON“
    // klasicky klikem na postavu (selectedState.gtrPlace, view/board.js). Jediný možný
    // příjemce = bez otázky.
    const placeList = car && car.placeAny ? gtrPlaceTargets(state, myIndex, car) : [];
    const pickLater = placeList.length > 1;
    const placeOk = !car || !car.placeAny || placeList.length > 0;
    let ready = false;
    if (car && valid && (water || sancho)) {
        add(gameScene.add.text(960, panelY, water ? `${car.name} – Vodojem: zdarma, bez posunu vlaku`
                                                  : `${car.name} – Sancho: zdarma`, {
            fontFamily: THEME.fontUI, fontSize: '22px', color: '#ffe9b0', fontStyle: 'bold' })
            .setOrigin(0.5, 0).setDepth(D0 + 3));
        _gtrPlaceHint(pickLater, panelY, D0, add);
        ready = placeOk && !App.blockInput;
    } else if (car && valid) {
        const stIdx = gtrTakeStation(state, sel.carIdx, sel.advance);
        const st = state.gtrStations[stIdx];
        const sd = _gtrStationData(st.key);
        add(gameScene.add.text(960, panelY, `${car.name} – stanice ${st.name}: ${sd ? sd.text : (GTR_COST_LABEL[st.cost] || '')}`, {
            fontFamily: THEME.fontUI, fontSize: '22px', color: '#ffe9b0', fontStyle: 'bold' })
            .setOrigin(0.5, 0).setDepth(D0 + 3));
        const need = gtrPayCount(st.cost);
        if (st.cost === 'LIFE') {
            add(gameScene.add.text(960, panelY + 70, '❤ Zaplatíš 1 životem (ne posledním).', {
                fontFamily: THEME.fontUI, fontSize: '22px', color: '#ffb0a0' }).setOrigin(0.5).setDepth(D0 + 3));
        } else {
            const cands = gtrPayCandidates(state, myIndex, st.cost);
            const PSC = 0.26, step = Math.min(110, 1500 / Math.max(1, cands.length));
            const x0 = 960 - (cands.length - 1) * step / 2;
            cands.forEach((c, k) => {
                const picked = sel.pay.includes(c.id);
                const inHand = (me.hand || []).includes(c);
                const x = x0 + k * step, y = panelY + 112 - (picked ? 18 : 0);
                const img = add(gameScene.add.image(x, y, getCardTex(c.id)).setScale(PSC).setDepth(D0 + 2));
                if (picked) img.setTint(0xffe28a);
                if (!inHand) add(gameScene.add.text(x, y + CARD_TEX_H * PSC / 2 + 2, 've hře', {
                    fontFamily: THEME.fontUI, fontSize: '14px', color: '#cfc' }).setOrigin(0.5, 0).setDepth(D0 + 3));
                img.setInteractive({ useHandCursor: !App.blockInput });
                img.on('pointerover', () => startCardZoom(getCardTex(c.id), 'gtrpay:' + c.id));
                img.on('pointerout', scheduleZoomFade);
                img.on('pointerdown', () => {
                    if (App.blockInput) return;
                    const pay = sel.pay.filter(id => id !== c.id);
                    if (!picked) { pay.push(c.id); while (pay.length > need) pay.shift(); }
                    App.gtrTrain = { ...sel, pay };
                    renderUI();
                });
            });
            add(gameScene.add.text(960, panelY + 36, need === 2 ? 'Vyber 2 karty k odhození:' : 'Vyber kartu k odhození:', {
                fontFamily: THEME.fontUI, fontSize: '18px', color: THEME.color.textMuted }).setOrigin(0.5, 0).setDepth(D0 + 3));
        }
        _gtrPlaceHint(pickLater, panelY, D0, add);
        ready = gtrPayOk(state, myIndex, st.cost, sel.pay) && placeOk && !App.blockInput;
    } else if (water) {
        add(gameScene.add.text(960, panelY + 40, 'Vodojem: klikni na libovolný vagon ve vlaku.', {
            fontFamily: THEME.fontUI, fontSize: '20px', color: THEME.color.textMuted }).setOrigin(0.5).setDepth(D0 + 3));
    } else if (canTake) {
        add(gameScene.add.text(960, panelY + 40, (sancho || gtrTakeOptions(state, myIndex).length)
            ? 'Zeleně orámované vagony jde teď vzít – klikni na vagon.' : 'Teď nemáš čím zaplatit žádný vagon v dvojici se stanicí.', {
            fontFamily: THEME.fontUI, fontSize: '20px', color: THEME.color.textMuted }).setOrigin(0.5).setDepth(D0 + 3));
    }

    // ── Tlačítka ─────────────────────────────────────────────────────────────
    const by = o.btnY;
    if (advOk) {
        const { bg } = themeButton(gameScene, 600, by, 330, 52,
            sel.advance ? '➡ Posun zdarma: ANO' : '➡ Posun zdarma: ne', {
            ...themeToggleStyle(sel.advance), fontSize: '19px',
            onClick: () => {
                if (App.blockInput) return;
                App.gtrTrain = { carIdx: null, advance: !sel.advance, pay: [], placeOn: null };
                renderUI();
            },
        });
        bg.setDepth(D0 + 6);
    }
    if (myTurn || water) {
        const { bg } = themeButton(gameScene, 1320, by, 330, 52, water || sancho ? '💧 VZÍT ZDARMA' : '🚂 VZÍT VAGON', {
            ...themeToggleStyle(ready), fontSize: '21px',
            onClick: () => {
                if (!ready || App.blockInput) return;
                const take = { water, sancho, cardIdx: sel.cardIdx, carIdx: sel.carIdx, carId: car.id,
                               advance: !!sel.advance, pay: sel.pay.slice() };
                App.gtrTrain = null;     // okno / lišta by let vagonu na stůl zakryly
                if (pickLater) {
                    // Nic se zatím neposílá: komu vagon vyložit, se vybere klikem na postavu.
                    selectedState = { cardIndex: null, action: null, gtrPlace: take };
                    renderUI();
                    return;
                }
                gtrEmitTake(take, car.placeAny ? placeList[0] : null);
                renderUI();
            },
        });
        bg.setDepth(D0 + 6);
        if (!ready) bg.setAlpha(0.5);
    }
    // Na konečné je zavření zároveň „nebrat" (šance se vzdá a lokomotiva vyhodnotí efekt).
    const closeLabel = eotl ? '✕ Nebrat vagon' : (o.closeLabel || '✕ Zavřít');
    const { bg: close } = themeButton(gameScene, 960, by, eotl ? 240 : 200, 52, closeLabel, {
        fill: THEME.color.panelNum, fillHover: THEME.color.panelHiNum, stroke: THEME.color.borderNum,
        fontSize: '20px',
        onClick: () => {
            if (eotl) {
                if (App.blockInput) return;
                socket.emit('gtr_eotl_pass', {});
                App.blockInput = true;
            }
            if (water) selectedState = { cardIndex: null, action: null };
            App.gtrTrain = null;
            renderUI();
        },
    });
    close.setDepth(D0 + 6);
}

// Plošinový vůz / Vagon duchů „na kohokoli“: jen řádek, že se příjemce vybere potom.
function _gtrPlaceHint(pickLater, panelY, D0, add) {
    if (!pickLater) return;
    add(gameScene.add.text(960, panelY + 212, 'Po „VZÍT VAGON“ klikni na hráče, před kterého ho vyložíš (i na sebe).', {
        fontFamily: THEME.fontUI, fontSize: '18px', color: '#cfe8ff' }).setOrigin(0.5).setDepth(D0 + 4));
}

// Odešle vzetí vagonu (`take` = výběr z okna / lišty, viz _gtrPayPanel). Vodojem se hraje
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

// Režim „celý stůl": platební lišta pod pásem (okno „Vlak" se neotevírá – vlak je vidět
// celý na stole). Jen ve svém tahu; mimo něj se App.gtrTrain v tomhle režimu nenastaví.
function renderGtrPayBar() {
    const B = currentLayout().gtrBand;
    if (!B || !state || !state.gtrTrain || myIndex == null) { App.gtrTrain = null; return; }
    const me = state.players[myIndex];
    const sel = App.gtrTrain;
    const water = sel.mode === 'water';
    const myTurn = gtrTurnOk(state, myIndex);
    const canTake = water ? gtrWaterOk(state, myIndex, null) : (myTurn && gtrTakeLimitOk(state, myIndex));
    if (!canTake) { App.gtrTrain = null; return; }
    const advOk = !water && gtrFreeAdvanceOk(state, myIndex);
    if (sel.advance && !advOk) sel.advance = false;
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };
    const y0 = B.rect.y1 + 6, h = 330;
    // Podklad lišty; klik mimo obsah nic nedělá (ať se omylem nekliklo na balíček pod ní).
    add(gameScene.add.rectangle(960, y0 + h / 2, 1400, h, 0x120a05, 0.93)
        .setStrokeStyle(3, 0xffd24d, 0.9).setInteractive().setDepth(TRAIN_DEPTH));
    _gtrPayPanel(sel, { panelY: y0 + 10, btnY: y0 + h - 36, depth: TRAIN_DEPTH, closeLabel: '✕ Zrušit',
                        me, myTurn, canTake, advOk, add });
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
                    st: { x: B.deckX, y: B.stY, scale: B.scale } };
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
        const img = _gtrCarImg(t, getCardTex(car.id), t.col(col), col < 3 ? 0.55 : 1, true);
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
                if (col < 3) gameScene.tweens.add({ targets: s, alpha: 0.55, duration: GTR_ANIM.dealFadeMs });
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

// Restart tratě po konečné (časování GTR_ANIM.restart*): ① starý vlak odjede za zarážku
// a zmizí, ② cedule stanic se ve vlně překlopí na novou trať (jen pás celých karet –
// v pásu ořezů jsou cedule nápisy a přepíše je nový stav), ③ otočená lokomotiva vjede
// zleva na 1. stanici, ④ nové vagony vyjedou z balíčku vagonů na čekající místa.
function playGtrRestart(data) {
    const t = _gtrGeoNow();
    if (!t) return;
    const A = GTR_ANIM;
    const ms = gtrRestartMs(data);
    const ride = _gtrRideStart(t, App.gtrRide ? App.gtrRide.pos : state.gtrTrain.pos);
    // ① Starý vlak.
    ride.sprites.filter(s => s && s.active).forEach(s => {
        gameScene.tweens.add({ targets: s, x: s.x + t.colW * 0.6, alpha: 0,
                               duration: A.restartOutMs, ease: 'Sine.easeIn' });
    });
    ride.cars.clear();
    // ② Cedule stanic: stará se zúží, nová se rozšíří (pod nimi tmavý podklad, ať starou
    // kartu ze stavu není vidět).
    if (t.kind === 'band') {
        const old = state.gtrStations || [];
        (data.stations || []).forEach((key, k) => {
            const x = t.col(3 + k);
            const delay = k * A.restartWaveMs, half = A.restartFlipMs / 2;
            const q = half / 2;
            const back = gameScene.add.rectangle(x, t.stY, t.cardW + 2, t.cardH + 2, 0x1a0f08, 1).setDepth(5).setAlpha(0);
            const from = gameScene.add.image(x, t.stY, gtrStationTex((old[k] || {}).key || key)).setScale(t.scale).setDepth(6).setAlpha(0);
            const rub = gameScene.add.image(x, t.stY, GTR_ST_BACK).setScale(0, t.scale).setDepth(6);
            const to = gameScene.add.image(x, t.stY, gtrStationTex(key)).setScale(0, t.scale).setDepth(6);
            ride.sprites.push(back, from, rub, to);
            // Stará stanice → rub (karta se vrací do balíčku stanic) → nová stanice.
            gameScene.tweens.add({ targets: [back, from], alpha: 1, delay, duration: 1 });
            gameScene.tweens.add({ targets: from, scaleX: 0, delay, duration: q, ease: 'Sine.easeIn' });
            gameScene.tweens.add({ targets: rub, scaleX: t.scale, delay: delay + q, duration: q, ease: 'Sine.easeOut' });
            gameScene.tweens.add({ targets: rub, scaleX: 0, delay: delay + half, duration: q, ease: 'Sine.easeIn' });
            gameScene.tweens.add({ targets: to, scaleX: t.scale, delay: delay + half + q, duration: q, ease: 'Sine.easeOut' });
        });
    }
    // ③ Lokomotiva (už otočená) vjede zleva na první stanici.
    const loco = _gtrCarImg(t, gtrLocoTex(data.loco), t.col(0) - t.colW, 0, true);
    ride.sprites.push(loco);
    gameScene.tweens.add({ targets: loco, x: t.col(3), alpha: 1, delay: A.restartOutMs,
                           duration: A.restartLocoMs, ease: 'Sine.easeOut' });
    // ④ Vagony z balíčku vagonů na čekající místa (cars[0] hned za lokomotivou).
    (data.cars || []).forEach((id, i) => {
        const col = 2 - i;
        if (col < 0) return;
        _gtrDealCar(t, ride, id, col, A.restartCarsAt + i * A.restartCarStaggerMs, A.restartCarMs);
    });
    ride.pos = 0;
    gameScene.time.delayedCall(ms, () => _gtrRideDone(ride));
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
        (data.refill || []).forEach((id, k) => {
            const col2 = 3 + ride.pos - 1 - (ids.length - 1 + k);
            if (col2 < 0) return;
            _gtrDealCar(t, ride, id, col2, A.takeLiftMs + A.takeFlyMs + A.takeDealAt + k * A.dealGapMs, A.dealMs);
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
          lounge = gtrLoungePhase(state, myIndex), ghost = gtrGhostGivePhase(state, myIndex);
    if (!cattle && !mail && !lounge && !ghost) { App.gtrPick = null; return; }
    const kind = cattle ? 'cattle' : mail ? 'mail' : lounge ? 'lounge' : 'ghost';
    if (!App.gtrPick || App.gtrPick.kind !== kind) App.gtrPick = { kind, cardId: null, toIdx: null };
    const sel = App.gtrPick;
    const D0 = TRAIN_DEPTH;
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };
    add(gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.8)
        .setInteractive().setDepth(D0));
    const titleTxt = cattle ? '🐄 Dobytčák – vezmi si 1 ze 3 karet z odhozu'
        : mail ? '✉️ Poštovní vůz – 1 z líznutých karet dej jinému hráči'
        : ghost ? '👻 Vagon duchů – šerif ho mít nesmí, vylož ho jinému hráči'
        : '🛋️ Salonní vůz – jeden vagon si nech, druhý dej jinému hráči';
    const title = themeTitle(gameScene, 960, stageTop() + 90, titleTxt, { fontSize: '32px' });
    title.bg.setDepth(D0 + 2);
    title.txt.setDepth(D0 + 3);

    const ids = cattle ? (state.pendingGtrCattle.cards || [])
        : mail ? (state.pendingGtrMail.cards || []).filter(id => id != null)
        : ghost ? [state.pendingGtrGhost.card.id]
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
        if (ghost) return;   // jediný vagon, vybírá se jen komu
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
        ghost ? gtrGhostGiveOk(state, myIndex, i)
        : mail ? isInPlay(state.players[i])
        : ids.length === 1 ? gtrLoungeOk(state, myIndex, null, i)
        : sel.cardId != null ? gtrLoungeOk(state, myIndex, sel.cardId, i)
        : staysInPlay(state.players[i])));
    if (sel.toIdx != null && !targets.includes(sel.toIdx)) sel.toIdx = null;
    add(gameScene.add.text(960, by, loneKeep ? 'Líznul se jen jeden vagon – patří tobě.'
        : lounge && ids.length === 1 ? 'Líznul se jen jeden vagon a šerif si ho nechat nesmí – komu ho dáš?'
        : mail ? 'Komu kartu dáš?' : ghost ? 'Komu ho vyložíš? (I vyřazenému – vrátí se do hry s nulou životů.)'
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
        : ghost ? gtrGhostGiveOk(state, myIndex, sel.toIdx)
        : gtrLoungeOk(state, myIndex, keepId, loneKeep ? null : sel.toIdx);
    const okLabel = mail ? '✉️ DÁT KARTU' : ghost ? '👻 VYLOŽIT VAGON' : '🛋️ VYLOŽIT VAGONY';
    const { bg: ok } = themeButton(gameScene, 960, by + 120, 300, 52, okLabel, {
        ...themeToggleStyle(ready), fontSize: '21px',
        onClick: () => {
            if (!ready || App.blockInput) return;
            if (mail) socket.emit('gtr_mail', { cardId: sel.cardId, toIdx: sel.toIdx });
            else if (ghost) socket.emit('gtr_ghost_give', { toIdx: sel.toIdx });
            else socket.emit('gtr_lounge', { keepId, toIdx: loneKeep ? null : sel.toIdx });
            App.blockInput = true;
            App.gtrPick = null;
            renderUI();
        },
    });
    ok.setDepth(D0 + 6);
    if (!ready) ok.setAlpha(0.5);
}
// Výhybka: okno se otevře výběrem karty v ruce (akce GTR_SWITCH). Tři kroky: moje karta
// ve hře → hráč → jeho karta; tlačítko VYMĚNIT pošle gtr_switch, ZRUŠIT zruší výběr karty.
// Rozpracovaná volba žije v `App.gtrSwitch = { mineId, ti, theirsId }`.
function renderGtrSwitchOverlay() {
    if (!state || myIndex == null) return;
    const sw = App.gtrSwitch || (App.gtrSwitch = { mineId: null, ti: null, theirsId: null });
    const D0 = TRAIN_DEPTH;
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };
    add(gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.8)
        .setInteractive().setDepth(D0));
    const title = themeTitle(gameScene, 960, stageTop() + 70,
        '🔀 Výhybka – vyměň svou kartu ve hře za cizí', { fontSize: '30px' });
    title.bg.setDepth(D0 + 2);
    title.txt.setDepth(D0 + 3);
    const pairs = gtrSwitchPairs(state, myIndex);
    const row = (cards, y, selId, okId, onPick) => {
        const sc = 0.26, cw = CARD_TEX_W * sc, gap = 18;
        const x0 = 960 - (cards.length - 1) * (cw + gap) / 2;
        cards.forEach((c, k) => {
            const ok = okId(c.id);
            const img = add(gameScene.add.image(x0 + k * (cw + gap), y, getCardTex(c.id)).setScale(sc).setDepth(D0 + 4));
            if (selId === c.id) img.setTint(0xffff66);
            if (!ok) { img.setAlpha(0.4); return; }
            img.setInteractive({ useHandCursor: true });
            img.on('pointerover', () => img.setScale(sc * 1.06));
            img.on('pointerout', () => img.setScale(sc));
            img.on('pointerdown', () => { if (!App.blockInput) { onPick(c.id); renderUI(); } });
        });
        return CARD_TEX_H * sc;
    };
    const label = (txt, y) => add(gameScene.add.text(960, y, txt,
        { fontFamily: THEME.fontUI, fontSize: '22px', color: THEME.color.textMuted }).setOrigin(0.5).setDepth(D0 + 3));
    let y = stageTop() + 130;
    label('1) Tvoje karta ve hře', y);
    const mine = gtrSwitchCards(state.players[myIndex]);
    const h1 = row(mine, y + 30 + CARD_TEX_H * 0.13, sw.mineId,
        id => pairs.some(p => p.mineId === id),
        id => { App.gtrSwitch = { mineId: id, ti: sw.ti, theirsId: null }; });
    y += 30 + h1 + 30;
    label('2) Komu', y);
    const tis = [...new Set(pairs.filter(p => sw.mineId == null || p.mineId === sw.mineId).map(p => p.ti))];
    if (sw.ti != null && !tis.includes(sw.ti)) sw.ti = null;
    const bw = 180, bgap = 12, bx0 = 960 - (tis.length - 1) * (bw + bgap) / 2;
    tis.forEach((ti, k) => {
        const { bg } = themeButton(gameScene, bx0 + k * (bw + bgap), y + 40, bw, 42, state.players[ti].name || `#${ti}`, {
            ...themeToggleStyle(sw.ti === ti), fontSize: '18px',
            onClick: () => { if (!App.blockInput) { App.gtrSwitch = { ...sw, ti, theirsId: null }; renderUI(); } },
        });
        bg.setDepth(D0 + 4);
    });
    y += 90;
    if (sw.ti != null) {
        label('3) Jeho karta ve hře', y);
        const theirs = gtrSwitchCards(state.players[sw.ti]);
        const h3 = row(theirs, y + 30 + CARD_TEX_H * 0.13, sw.theirsId,
            id => pairs.some(p => p.ti === sw.ti && p.theirsId === id && (sw.mineId == null || p.mineId === sw.mineId)),
            id => { App.gtrSwitch = { ...sw, theirsId: id }; });
        y += 30 + h3 + 20;
    }
    const ready = sw.mineId != null && sw.ti != null && sw.theirsId != null &&
        gtrSwitchOk(state, myIndex, sw.mineId, sw.ti, sw.theirsId);
    const by = Math.max(y + 30, stageTop() + 760);
    const { bg: ok } = themeButton(gameScene, 960 - 170, by, 300, 52, '🔀 VYMĚNIT', {
        ...themeToggleStyle(ready), fontSize: '21px',
        onClick: () => {
            if (!ready || App.blockInput) return;
            socket.emit('gtr_switch', { cardIdx: selectedState.cardIndex, mineId: sw.mineId, targetIdx: sw.ti, theirsId: sw.theirsId });
            optimisticRemoveCard(selectedState.cardIndex);
            selectedState = { cardIndex: null, action: null };
            App.gtrSwitch = null;
            App.blockInput = true;
            renderUI();
        },
    });
    ok.setDepth(D0 + 6);
    if (!ready) ok.setAlpha(0.5);
    const { bg: no } = themeButton(gameScene, 960 + 170, by, 300, 52, '✖ ZRUŠIT', {
        ...themeToggleStyle(true), fontSize: '21px',
        onClick: () => { selectedState = { cardIndex: null, action: null }; App.gtrSwitch = null; renderUI(); },
    });
    no.setDepth(D0 + 6);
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
// Přepínač ve slotu schopnosti (view/board.js) ji drží v `App.gtrBlazeExempt` a tenhle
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

// Sgt. Blaze na konečné ve svém tahu (fáze GTR_BLAZE): koho efekt lokomotivy mine.
function renderGtrBlazeOverlay() {
    if (!state || myIndex == null || !gtrBlazePhase(state, myIndex)) return;
    const D0 = TRAIN_DEPTH;
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };
    add(gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.8)
        .setInteractive().setDepth(D0));
    const iron = state.gtrTrain && state.gtrTrain.loco === 'IRONHORSE';
    const title = themeTitle(gameScene, 960, stageTop() + 110,
        `🎖 Sgt. Blaze – koho vyjmeš z efektu lokomotivy ${iron ? 'Ironhorse (BANG! na každého)' : 'Leland (Hokynářství)'}?`,
        { fontSize: '30px' });
    title.bg.setDepth(D0 + 2);
    title.txt.setDepth(D0 + 3);
    const ok = state.players.map((p, i) => i).filter(i => gtrBlazePickOk(state, myIndex, i));
    const send = (ex) => {
        if (App.blockInput) return;
        socket.emit('gtr_blaze', { exempt: ex });
        App.blockInput = true;
        renderUI();
    };
    const bw = 220, gap = 14, per = Math.min(ok.length, 6);
    ok.forEach((ti, k) => {
        const row = Math.floor(k / per), col = k % per;
        const inRow = Math.min(per, ok.length - row * per);
        const x = 960 - (inRow - 1) * (bw + gap) / 2 + col * (bw + gap);
        const label = ti === myIndex ? 'sebe' : (state.players[ti].name || `#${ti}`);
        const { bg } = themeButton(gameScene, x, stageTop() + 260 + row * 64, bw, 48, label, {
            ...themeToggleStyle(true), fontSize: '19px', onClick: () => send(ti) });
        bg.setDepth(D0 + 4);
        if (App.blockInput) bg.setAlpha(0.5);
    });
    const { bg: no } = themeButton(gameScene, 960, stageTop() + 260 + Math.ceil(ok.length / per) * 64 + 40, 260, 52, '✋ NIKOHO', {
        fill: THEME.color.panelNum, fillHover: THEME.color.panelHiNum, stroke: THEME.color.borderNum,
        fontSize: '20px', onClick: () => send(null) });
    no.setDepth(D0 + 6);
}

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
// Vlaková loupež: cíl za každou svou kartu ve hře rozhodne – odhodit, nebo BANG!.
// Okno drží fáze GTR_ROBBERY (jen pro cíl); vybraná karta žije v `App.gtrRobPick`.
function renderGtrRobberyOverlay() {
    if (!state || myIndex == null || !gtrRobberyPhase(state, myIndex)) { App.gtrRobPick = null; return; }
    const r = state.pendingGtrRobbery;
    const cards = gtrRobberyCards(state.players[myIndex], r.done || []);
    if (!cards.some(c => c.id === App.gtrRobPick)) App.gtrRobPick = cards.length ? cards[0].id : null;
    const D0 = TRAIN_DEPTH;
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };
    add(gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.8)
        .setInteractive().setDepth(D0));
    const by = state.players[r.byIdx]?.name || '';
    const title = themeTitle(gameScene, 960, stageTop() + 90,
        `🚂 Vlaková loupež (${by}) – za každou kartu ve hře: odhodit, nebo BANG!`, { fontSize: '30px' });
    title.bg.setDepth(D0 + 2);
    title.txt.setDepth(D0 + 3);
    const n = cards.length;
    const sc = n > 6 ? 0.3 : 0.38, cw = CARD_TEX_W * sc, gap = 26;
    const cy = stageTop() + 150 + CARD_TEX_H * sc / 2;
    const x0 = 960 - (n - 1) * (cw + gap) / 2;
    cards.forEach((c, k) => {
        const img = add(gameScene.add.image(x0 + k * (cw + gap), cy, getCardTex(c.id)).setScale(sc).setDepth(D0 + 4));
        if (App.gtrRobPick === c.id) img.setTint(0xffff66);
        img.setInteractive({ useHandCursor: true });
        img.on('pointerover', () => img.setScale(sc * 1.05));
        img.on('pointerout', () => img.setScale(sc));
        img.on('pointerdown', () => { if (!App.blockInput) { App.gtrRobPick = c.id; renderUI(); } });
    });
    const byY = cy + CARD_TEX_H * sc / 2 + 50;
    add(gameScene.add.text(960, byY, `Rozhoduješ o vybrané kartě (zbývá ${n}).`,
        { fontFamily: THEME.fontUI, fontSize: '22px', color: THEME.color.textMuted }).setOrigin(0.5).setDepth(D0 + 3));
    const send = (bang) => {
        if (App.blockInput || App.gtrRobPick == null) return;
        socket.emit('gtr_robbery', { cardId: App.gtrRobPick, bang });
        App.blockInput = true;
        App.gtrRobPick = null;
        renderUI();
    };
    const { bg: b1 } = themeButton(gameScene, 960 - 170, byY + 70, 300, 52, '🗑️ ODHODIT KARTU',
        { ...themeToggleStyle(true), fontSize: '21px', onClick: () => send(false) });
    b1.setDepth(D0 + 6);
    const { bg: b2 } = themeButton(gameScene, 960 + 170, byY + 70, 300, 52, '💥 NECHAT SI – BANG!',
        { ...themeToggleStyle(true), fontSize: '21px', onClick: () => send(true) });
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
