// view/shop.js — Zlatá horečka: obchod na „celém stole" (rub balíčku vybavení + 3 nabídky
// lícem nahoru v pásu uprostřed stolu). Geometrie je `L.shopBand` z tableBand
// (core/layout.js); bez ní platí kompaktní stůl a obchod je okno (renderGearShopOverlay,
// view/screens.js). Co je legální, rozhoduje výhradně core/goldRush.js – jako v okně.
//
// Klik na nabídku ji jen VYBERE a pod obchodem k ní ukáže tlačítka (koupit / způsob
// zahrání Láhve a Komplice), nebo důvod, proč koupit nejde. Rovnou kupovat nejde: na
// dotyku začíná podržení prstu (zvětšení karty) stejným stiskem jako klik.

// Nákup ze slotu `i` – společný pro okno i pro stůl.
function gearBuyClick(i, mode) {
    if (App.blockInput) return;
    socket.emit('gear_buy', mode ? { rowIdx: i, mode } : { rowIdx: i });
    App.gearShop = false;
    App.gearPick = null;
    App.blockInput = true;
    renderUI();
}

// Vybraná nabídka platí jen ve fázi nákupu a dokud hráč nezačne dělat něco jiného.
// Volá game.js před vykreslením desky (vzor gtrTrainSync).
function gearPickSync() {
    if (App.gearPick == null) return;
    const busy = Object.values(selectedState || {}).some(v => v != null && v !== false);
    if (!currentLayout().shopBand || App.blockInput || App.gtrTrain || busy ||
        myIndex == null || !gearShopOpen(state, myIndex) ||
        !(state.gearRow || []).some(c => c && c.id === App.gearPick)) App.gearPick = null;
}

// Co ve slotu právě leží: karta ze stavu, nebo – než dorazí stav po nákupu – mezera
// a po doletu nová karta (App.gearRowSwap, playGearRefill).
function _gearRowCard(i) {
    const card = (state.gearRow || [])[i] || null;
    const sw = App.gearRowSwap[i];
    if (!sw) return card;
    if (card && card.id === sw.oldId) return sw.card;
    delete App.gearRowSwap[i];
    return card;
}

function drawGearShopBand(B) {
    // Hokynářství zvedá balíčky do pásu – ten se tou dobou nekreslí (stejně jako vlak).
    if (App.storePileLiftY) return;
    const add = (o) => { gameScene.cardsSprites.add(o); return o; };
    const open = myIndex != null && gearShopOpen(state, myIndex);
    const live = open && !App.blockInput && !gtrTablePicking();

    // Rub: balíček i s odhozenými kartami, které leží pod ním (viz _gearDraw).
    const left = (state.gearDeck?.length || 0) + (state.gearPile?.length || 0);
    const layers = Math.max(1, Math.min(left, 40));
    const topY = _gearPileTopY(B.deck);
    for (let k = layers - 1; k >= 0; k--) {
        add(gameScene.add.image(B.deck.x, topY + k * 0.25, gearBackTex()).setScale(B.scale)
            .setDepth(2).setAlpha(left ? 1 : 0.35));
    }

    B.row.forEach((pos, i) => {
        const card = _gearRowCard(i);
        if (!card) return;
        const key = gearTexKey(card), tex = gameScene.textures.exists(key) ? key : 'placeholder';
        const zoomKey = 'gearrow:' + card.id;
        const img = add(gameScene.add.image(pos.x, pos.y, tex).setScale(B.scale).setDepth(3));
        const picked = App.gearPick === card.id;
        const ok = live && gearBuyOk(state, myIndex, i);
        if (picked || ok) {
            add(gameScene.add.rectangle(pos.x, pos.y, B.cardW + (picked ? 6 : 4), B.cardH + (picked ? 6 : 4))
                .setStrokeStyle(picked ? 5 : 3, picked ? 0xffd24d : 0x66dd66, 1).setDepth(4));
        }
        img._zoomKey = zoomKey;
        img.setInteractive({ useHandCursor: live });
        img.on('pointerover', () => startCardZoom(tex, zoomKey));
        img.on('pointerout', scheduleZoomFade);
        if (live) img.on('pointerdown', () => {
            App.gearPick = picked ? null : card.id;
            App.gtrTrain = null;
            selectedState = { cardIndex: null, action: null };
            renderUI();
        });
        if (picked) _drawGearPickMenu(B, i, card, pos);
    });

    // Druhá možnost fáze 2: donutit jiného hráče odhodit vybavení. Tlačítko leží na rubu
    // (jinde v pásu místo není); nabije stejný režim jako tlačítko v okně obchodu.
    if (live && !selectedState.gearForce && gearForceAvailable(state, myIndex)) {
        const { bg } = themeButton(gameScene, B.deck.x, B.deck.y, B.cardW - 4, 62, 'DONUTIT\nODHODIT\n(cena +1)', {
            fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
            fontSize: '14px',
            onClick: () => {
                if (App.blockInput) return;
                App.gearPick = null;
                App.gtrTrain = null;
                selectedState = { cardIndex: null, action: null, gearForce: true };
                renderUI();
            },
        });
        bg.setDepth(5);
    }
}

// Tlačítka k vybrané nabídce, pod obchodem. Leží přes balíčky událostí, ale jen po dobu
// výběru – druhý klik na kartu (nebo klik na cokoli jiného) je zavře.
const GEAR_MENU_W = 300, GEAR_MENU_H = 44;
function _drawGearPickMenu(B, i, card, pos) {
    const x = Math.max(stageLeft() + GEAR_MENU_W / 2 + 10,
        Math.min(stageRight() - GEAR_MENU_W / 2 - 10, pos.x));
    const why = gearBuyReason(state, myIndex, i);
    const modes = gearModesOf(card);
    const cost = gearCostFor(state, myIndex, card);
    // Způsoby Láhve / Komplice se rozepíšou, jen když by kartu jinak koupit šlo.
    const rows = modes && why === null
        ? modes.map(mode => {
            const w = gearBuyReason(state, myIndex, i, mode);
            return { ok: w === null, mode, txt: w === null ? `jako ${GEAR_MODE_LABEL[mode]} – ${cost} 💰`
                                                          : `${GEAR_MODE_LABEL[mode]}: ${w}` };
        })
        : [{ ok: why === null, txt: why === null
            ? `KOUPIT za ${cost} 💰${gearAimedBlack(card) ? ' → na hráče' : ''}` : why }];
    rows.forEach((r, k) => {
        const y = B.rect.y1 + 12 + GEAR_MENU_H / 2 + k * (GEAR_MENU_H + 6);
        const { bg, txt } = themeButton(gameScene, x, y, GEAR_MENU_W, GEAR_MENU_H, r.txt, {
            ...themeToggleStyle(r.ok), fontSize: '19px',
            onClick: () => { if (r.ok) gearBuyClick(i, r.mode); },
        });
        if (txt.width > GEAR_MENU_W - 16) txt.setScale((GEAR_MENU_W - 16) / txt.width);
        bg.setDepth(210);
        if (!r.ok) bg.disableInteractive();
    });
}

// Uvolněný slot obchodu se hned doplní: nová nabídka vyletí z rubu a otočí se. Do
// příchodu stavu drží výměnu App.gearRowSwap (za nákupem může ve frontě běžet ještě
// celý Rum, takže se nedá spoléhat na letící sprite).
function playGearRefill(data) {
    const B = currentLayout().shopBand, i = data.rowIdx;
    const now = (state.gearRow || [])[i];
    // Stav už výměnu zná (opožděná animace)? Pak není co skrývat.
    if (!B || !now || (now.id !== data.card?.id && !App.gearRowSwap[i])) return;
    const sw = App.gearRowSwap[i] = { oldId: now.id, card: null };
    renderUI();
    if (!data.refill) return;
    gameScene.time.delayedCall(GEAR_ANIM.refillDelayMs, () => {
        if (App.gearRowSwap[i] !== sw) return;
        animateCardFlip(B.deck.x, _gearPileTopY(B.deck), B.row[i].x, B.row[i].y, gearBackTex(),
            _gearFaceTex(data.refill.effect), {
                startScale: B.scale, endScale: B.scale, duration: GEAR_ANIM.refillMs,
                onComplete: () => { sw.card = data.refill; renderUI(); },
            });
    });
}

// ── Intro ─────────────────────────────────────────────────────────────────────
// Kde leží a míchá se balíček vybavení: celý stůl rovnou na herním místě v pásu (na konci
// intra se nehýbe), kompaktní v řadě intro balíčků.
function introGearDeckPos() {
    const B = currentLayout().shopBand;
    return B ? { x: B.deck.x, y: B.deck.y, scale: B.scale } : INTRO_GEAR_DECK;
}
// Zamícháno → nabídka se po jedné rozdá z rubu. Co dosedlo, drží `_introState.gearRow`.
function playIntroGearRow(row) {
    const s = _introState;
    if (!s || !gameScene || !currentLayout().shopBand) return;
    row.forEach((card, i) => {
        if (!card) return;
        gameScene.time.delayedCall(150 + i * 220, () => {
            const B = currentLayout().shopBand;
            if (_introState !== s || !B) return;
            animateCardFlip(B.deck.x, B.deck.y, B.row[i].x, B.row[i].y, gearBackTex(), _gearFaceTex(card.effect), {
                startScale: B.scale, endScale: B.scale, duration: 380,
                onComplete: () => { if (_introState === s) { s.gearRow[i] = card; renderUI(); } },
            });
        });
    });
}
function drawIntroGear(s, shuffling) {
    const P = introGearDeckPos();
    if (s.gearCount > 0 && !shuffling('shuffle_gear') && !s.gearMoving)
        _drawIntroStack(P.x, P.y, 'zh_back', s.gearCount, P.scale || 0.30);
    const B = currentLayout().shopBand;
    if (B) (s.gearRow || []).forEach((card, i) => {
        if (card) _iAdd(gameScene.add.image(B.row[i].x, B.row[i].y, _gearFaceTex(card.effect)).setScale(B.scale).setDepth(3));
    });
}
