// view/train.js — Velká vlaková loupež: textury vlaku a jeho kreslení na stole.
// Plán: docs/vlakova-loupez-plan.md §2.13 B (kompaktní stůl) a §11 (assety).
//
// Fáze V0: STATICKÝ vlak (bez animací, bez klikání). Na desktopu pás z ořezů spodního
// pruhu karet (vlak na kolejích tvoří souvislý vlak) s cedulemi stanic nad ním, na mobilu
// „jízdní řád" (úzká kapsa vlevo od balíčků). Celé karty ukáže zoom po podržení kurzoru.
// Geometrie je v core/layout.js (trainStrip), invarianty v test/positions.test.js.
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
}

// ── Kreslení na stole ─────────────────────────────────────────────────────────
// Volá renderGameBoard (view/board.js). Během Hokynářství se balíčky zvednou a cinematika
// by pás přikryla, takže se tou dobou nekreslí (plán §2.13 B).
function drawGtrTrain(L) {
    if (!state || !state.gtrTrain || !gtrOn(state)) return;
    const n = state.gtrStationCount || (state.gtrStations || []).length;
    const t = trainStrip(L, n);
    if (App.storePileLiftY) return;
    if (t.kind === 'widget') { _drawGtrWidget(t, n); return; }
    _drawGtrStrip(t, n);
}

// Neviditelná plocha pro zoom: ořez karty má bounds celé karty, takže by se zoomy
// sousedních sloupců překrývaly – zoom proto nese obdélník přesně přes sloupec.
function _gtrZoomZone(x, y, w, h, tex, key) {
    const z = gameScene.add.rectangle(x, y, w, h, 0x000000, 0.001).setDepth(4);
    z.setInteractive({ useHandCursor: false });
    z._zoomKey = key;
    z.on('pointerover', () => startCardZoom(tex, key));
    z.on('pointerout', scheduleZoomFade);
    gameScene.cardsSprites.add(z);
}

// Ořez spodního pruhu karty (vlak na kolejích) do sloupce `x` (střed), horní hrana `y`.
function _gtrCropImage(tex, x, y, colW, alpha) {
    const s = colW / CARD_TEX_W;
    const cy = CARD_TEX_H * GTR_TRAIN_CROP.y, ch = CARD_TEX_H * GTR_TRAIN_CROP.h;
    const img = gameScene.add.image(x, y - cy * s, tex).setOrigin(0.5, 0).setScale(s).setDepth(3).setAlpha(alpha);
    img.setCrop(0, cy, CARD_TEX_W, ch);
    gameScene.cardsSprites.add(img);
    return img;
}

function _drawGtrStrip(t, n) {
    const r = t.rect;
    const tr = state.gtrTrain;
    const bg = gameScene.add.rectangle((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, r.x1 - r.x0, r.y1 - r.y0, 0x1a0f08, 0.35)
        .setDepth(1);
    gameScene.cardsSprites.add(bg);

    // Kolej pod celým pásem.
    const railY = t.carY + t.carH - 2;
    const rail = gameScene.add.rectangle((t.left + r.x1) / 2, railY, r.x1 - t.left, 3, 0x6b5440, 1).setDepth(2);
    gameScene.cardsSprites.add(rail);

    // Balíček vagonů (rub) vlevo + počet.
    const deckN = (state.deck && state.deck.railcars ? state.deck.railcars.length : 0);
    const dw = 30, dh = 46;
    const back = gameScene.add.rectangle(t.deckX, t.deckY, dw, dh, 0x7a4a24, 1).setStrokeStyle(2, 0xf0c070).setDepth(2);
    gameScene.cardsSprites.add(back);
    const cnt = gameScene.add.text(t.deckX, t.deckY, String(deckN),
        { fontFamily: THEME.fontUI, fontSize: '16px', color: '#ffe9b0', fontStyle: 'bold' }).setOrigin(0.5).setDepth(3);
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
        .setStrokeStyle(2, 0x8a5a2b).setDepth(1);
    gameScene.cardsSprites.add(bg);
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
