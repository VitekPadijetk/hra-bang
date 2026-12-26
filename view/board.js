// Render herního stolu (čistě Phaser) – vytaženo z renderUI() v game.js.
// Běží ve sdíleném globálním scope (klasický <script>): čte i přepisuje globály
// game.js (gameScene, state, myIndex, selectedState, App, socket, renderUI, …)
// a sdílené čisté funkce (computeDistance/computeCanHit). Načítá se ZA game.js.
//
// isSpectator se zde přepočítává (v renderUI byl lokál); zbytek je beze změny.

// Vera Custer: portrét kopírované postavy se v update() cyklicky přepíná (viz state.js).
// Zaregistruj portrét hráče, pokud je to Vera s aktuálně zkopírovanou postavou.
// getCharTex převede jméno postavy na texturu. Bez efektu pro ne-Veru / bez kopie.
// `slideKey` / `playerIdx` = klíč reflow slidu a index hráče, pod kterými může portrét
// zrovna letět PLOVOUCÍM spritem (reflowCard při přeskládání skupiny, runHealthSlide při
// zásahu). Statický sprite je po tu dobu skrytý, takže bez registrace té plovoucí kopie
// problikávání uprostřed pohybu zamrzlo na Veře a po dosednutí skočilo zpátky do fáze
// cyklu (bug 50).

// Zlatá horečka – Stínoví pistolníci: stínový odpadlík má kartu role otočenou na stranu,
// se kterou právě hraje (`_shadowSide`, logic/shadow.js) – „stínový pomocník / bandita".
// Než dorazí art oboustranné karty, stojí za ni karta té strany. Ostatním vrací `fallback`.
const SHADOW_ROLE_TEX = { Deputy: 'role_shadow_deputy', Outlaw: 'role_shadow_outlaw' };

// Údolí stínů – Duch: vyřazený hráč s kartou Duch hraje dál s nulou životů a kreslí se
// úplně stejně jako hrající. Průsvitný portrét být nesmí: na nule leží přesně na kartě
// životů, takže by prosvítaly náboje a nedalo se nic přečíst (bug 83). Ducha poznáš podle
// vyložené karty Duch.
function roleTexFor(player, fallback) {
    const side = player && player._shadowSide;
    if (!side) return fallback;
    const tex = SHADOW_ROLE_TEX[side];
    if (tex && gameScene && gameScene.textures.exists(tex)) return tex;
    return RoleImages[side] || fallback;
}

function registerVeraPortrait(sprite, player, getCharTex, slideKey, playerIdx) {
    if (!sprite || !player) return;
    if (player.character !== 'Vera Custer' || !player._copiedCharacter) return;
    if (player._noAbility) return;   // Kocovina (High Noon): kopie neplatí → jen Vera
    if (player._copiedCharacter === 'Vera Custer') return;
    // Vyřazená Vera už žádnou schopnost nekopíruje – na jejím místě zůstane Vera.
    // (Duch z Města duchů má 0 životů, ale ve hře je → tomu problikávání zůstává.)
    if (!isInPlay(player)) return;
    const push = (sp) => App.veraPortraits.push({
        sprite: sp,
        selfTex: getCharTex('Vera Custer'),
        copyTex: getCharTex(player._copiedCharacter),
        // Původní obarvení (zvýraznění tahu/čekání/mrtvý) – během „vlastní Very" fáze
        // ho vrátíme; během kopie ho přebije jemný zelený nádech.
        baseTint: sp.isTinted ? sp.tintTopLeft : null,
        // Základní scaleX (pro plynulý překlopení-přechod mezi Verou a kopií).
        baseScaleX: sp.scaleX,
    });
    push(sprite);
    const floating = [
        slideKey ? App.cardSlides[slideKey]?.sprite : null,
        playerIdx != null ? App.healthAnims[playerIdx]?.sprite : null,
    ];
    for (const sp of floating) if (sp?.active) push(sp);
}

// ── Rozsvícení hráče na tahu ─────────────────────────────────────────────────
// Postava hráče, který je na tahu, je zeleně obarvená. Naskočit naráz vypadalo tvrdě
// (nejvíc na startu hry, kdy se šerif rozsvítil ve stejný okamžik, jako se objevila
// deska), takže se obarvení plynule nafaduje z neobarvené karty. Fade je vázaný na
// ČAS změny tahu (App.turnTintStart), ne na sprite – renderUI karty vytváří znovu při
// každém překreslení, takže by tween jinak pokaždé začínal od nuly.
const TURN_TINT = 0x88ff88;
const TURN_TINT_MS = 420;

function _turnTintAt(t) {
    const c = Phaser.Display.Color.Interpolate.ColorWithColor(
        Phaser.Display.Color.IntegerToColor(0xffffff),
        Phaser.Display.Color.IntegerToColor(TURN_TINT),
        100, Math.max(0, Math.min(100, Math.round(t * 100))));
    return Phaser.Display.Color.GetColor(c.r, c.g, c.b);
}

// Claus "The Saint" (Fistful): komu se právě vybírá karta z odkryté řady – jeho postava
// se rozsvítí, ať je u stolu vidět, PRO KOHO ta karta je (nejdřív Claus sobě, pak po
// směru ostatním). Jediný zdroj pravdy je clausState.toIdx ze serveru.
const CLAUS_TINT = 0xffff44;
function clausTargetIdx() {
    return (state?.phase === 'CLAUS_GIVE' && state.clausState) ? state.clausState.toIdx : null;
}

// ── Útočník: kdo právě míří na cíl (fáze RESPOND s jediným cílem) ───────────
// Cíl musí na první pohled vidět, KDO na něj střílí – postava útočníka se proto
// obarví červeně. Hromadné útoky (Kulomet/Indiáni) sem nepatří: cílem je celý
// stůl, takže „samotný cíl" neexistuje a rozsvítit útočníka nic nevysvětluje.
// blink = útok vyžaduje víc než jedno Vedle! (Slab the Killer) → postava bliká,
// ať je hned jasné, proč jedno Vedle! nestačí. Bang-efekt (Úder) Slabův bonus
// nemá, takže tam missesRequired zůstane 1 a nebliká se.
const ATTACK_TINT = 0xff6666;
// Terč Odražené střely (Fistful): vyložená karta, na kterou jde vystřelit. Červená
// odlišuje útok od žluté „vezmu/zničím ti kartu" (Panika/Cat Balou/Ragtime).
const RICOCHET_TINT = 0xff8866;

function attackHighlight() {
    if (!state || state.phase !== 'RESPOND') return null;
    const pr = state.pendingResponse;
    if (!pr || !pr.active) return null;
    if (pr.sourceCard === CardType.GATLING || pr.sourceCard === CardType.INDIANS) return null;
    // Duel: útočníkem je vždy ten druhý – strany se v odpovídání střídají.
    const idx = (pr.sourceCard === CardType.DUEL && pr.targetIdx === pr.originatorIdx)
        ? pr.initialTargetIdx : pr.originatorIdx;
    if (idx == null || idx === pr.targetIdx) return null;
    const atk = state.players[idx];
    // Blikání = „jedno Vedle! nestačí". Rozhoduje POČET potřebných Vedle!, ne jméno
    // postavy: kromě Slaba the Killer to platí i pro Odstřelovače (Fistful), kde
    // útočník žádnou zvláštní schopnost mít nemusí.
    const blink = !!atk && pr.requiredCard === CardType.MISSED && (state.missesRequired || 1) > 1;
    return { idx, blink };
}

// Obarvi postavu útočníka; blikání řeší _tickAttackPulse (game.js) nad seznamem,
// který se – stejně jako u Very Custer – staví od nuly při každém renderu desky.
function applyAttackTint(sprite, playerIdx, hl) {
    if (!sprite || !hl || hl.idx !== playerIdx) return false;
    sprite.setTint(ATTACK_TINT);
    if (hl.blink) App.attackPulse.push(sprite);
    return true;
}

function applyTurnTint(sprite) {
    if (!sprite) return;
    const t0 = App.turnTintStart || 0;
    const el = t0 ? Date.now() - t0 : TURN_TINT_MS;
    if (el >= TURN_TINT_MS) { sprite.setTint(TURN_TINT); return; }
    sprite.setTint(_turnTintAt(el / TURN_TINT_MS));
    gameScene.tweens.addCounter({
        from: el, to: TURN_TINT_MS, duration: TURN_TINT_MS - el, ease: 'Sine.easeOut',
        onUpdate: (tw) => { if (sprite.active) sprite.setTint(_turnTintAt(tw.getValue() / TURN_TINT_MS)); },
    });
}

function renderGameBoard() {
    const isSpectator = myIndex === null && !!state;

    // Změna hráče na tahu → jeho postava se rozsvítí plynule (applyTurnTint).
    if (state && App.lastCurrentIdx !== state.currentPlayerIndex) {
        App.lastCurrentIdx = state.currentPlayerIndex;
        App.turnTintStart = Date.now();
    }

    // Reflow slide: v tomto renderu si značíme, které karty jsme viděli (App._cardSeen),
    // po dokreslení desky (pruneCardSlides) se nepoužité klíče uklidí.
    App._cardSeen = new Set();
    // Vera Custer: seznam portrétů k cyklickému přepínání se staví od nuly každý render
    // (sprity jsou nové). scene.update() pak jen animuje aktuální seznam.
    App.veraPortraits = [];
    // Blikající postava útočníka (Slab the Killer) – stejný princip jako veraPortraits.
    App.attackPulse = [];
    adBandSync();

    const centerX = 1920 / 2;
    const centerY = 1080 / 2;
    const getTex = (id) => {
        if (id === null || id === undefined) return 'card_back';
        const t = texIdOf(id);   // creative karta má vlastní id, grafiku pod texId
        return gameScene.textures.exists('card_' + t) ? 'card_' + t : 'placeholder';
    };

    const getCharTex = (name) => {
        if (!name) return 'placeholder';
        let charData = gameScene.cache.json.get('characters_data');
        if (!charData) return 'placeholder';
        let charInfo = charData.find(c => c.name === name);
        if (!charInfo) return 'placeholder';
        return gameScene.textures.exists('char_' + charInfo.id) ? 'char_' + charInfo.id : 'placeholder';
    };

    // Profil rozložení (core/layout.js) – jediný zdroj geometrie desky. positions.js
    // čte tentýž profil, takže zacílení animací a vykreslení nemůžou utéct od sebe.
    const L = currentLayout();
    const scaleMe = L.scaleMe;
    // Měřítko karet soupeře závisí na jejich POČTU: kompaktní řada (mobil) si ho dopočítá
    // ze šířky sloupce, okruh ho při 7 soupeřích (8 hráčů) zmenší podle oppScaleByCount.
    // Proto vždy přes oppScale, nikdy z L.scaleOpp napřímo.
    const scaleOpp = oppScale(L, state.players.length - 1);
    const scaleDeck = L.scaleDeck;

    const anchors = getOpponentAnchors(state.players.length);

    const me = state.players[isSpectator ? 0 : myIndex];

    // --- 1. BALÍČKY ---
    const isMyDraw = drawDrawPiles({ getTex, scaleDeck, me, L });
    drawEventPile({ scaleDeck }, 'hn');
    drawEventPile({ scaleDeck }, 'ff');
    drawEventPile({ scaleDeck }, 'wws');
    drawGearPile({ scaleDeck });
    // Velká vlaková loupež: pás vlaku nad balíčky (mobil: jízdní řád vlevo od nich).
    drawGtrTrain(L);

    const handlePanicCBClick = (targetIdx, area, boardIdx = null) => {
        // Zlatá horečka – Láhev / Komplic jako Panika! / Cat Balou: kliká se rovnou na kartu,
        // cíl i karta jdou v jednom sledu. Kdyby server napřed otevřel okno úniku, výběr
        // karty odmítne a hráč klikne znovu (jako u adBoardPickClick).
        if (gearCardPickOk(targetIdx)) {
            socket.emit('gear_target', { targetIdx });
            setTimeout(() => {
                socket.emit('select_target_card', { attackerIdx: myIndex, targetIdx, area, cardIdx: boardIdx });
            }, 50);
            App.blockInput = true;
            renderUI();
            return true;
        }
        // Zelená karta se steal/discard efektem ze stolu (Krytý vůz / Kankán): klik na
        // kartu soupeře = cíl aktivace. Pošleme activate_green_card.
        if (selectedState.greenCardId != null &&
            (selectedState.action === 'DE_STEAL' || selectedState.action === 'GREEN_DISCARD')) {
            // Velká vlaková loupež: vagon nese doplňky (režim Zavazadlového vozu). Co server
            // přijme, říká gtrUseOk – neplatný klik (Panika dál než 1, Vagon s uhlím na
            // kartu, která není vagon) se tu tiše ignoruje, výběr zůstává.
            const _gx = selectedState.gtrExtra || null;
            const _gt = { targetIdx, area, boardIdx, ...(_gx || {}) };
            if (_gx) {
                const _gc = (me.board || []).find(c => c.id === selectedState.greenCardId);
                if (_gc && !gtrUseOk(state, myIndex, _gc, _gt)) return true;
            }
            socket.emit('activate_green_card', { playerIdx: myIndex, cardId: selectedState.greenCardId, target: _gt });
            selectedState = { cardIndex: null, action: null };
            App.blockInput = true;
            renderUI();
            return true;
        }
        // Ragtime (DE_STEAL): klik na kartu soupeře = zvolení CÍLE efektu „odhoď další
        // kartu". Pošleme cíl (hráč + konkrétní karta); server přejde na výběr ceny.
        if (selectedState.action === 'DE_STEAL' && selectedState.cardIndex !== null) {
            socket.emit('discard_extra_choose', { cardIdx: selectedState.cardIndex, targetIdx, area, boardIdx });
            selectedState = { cardIndex: null, action: null };
            App.blockInput = true;
            renderUI();
            return true;
        }
        // Fistful – Odražená střela: s vybraným Bang! se klikem na CIZÍ vyloženou kartu
        // střílí na ni (klikatelná je jen tehdy, viz isRicochetTarget v drawOpponents).
        if (area !== 'hand' && targetIdx !== myIndex && selectedState.action === 'SHOOT' &&
            selectedState.cardIndex !== null && !selectedState.sniper && selectedState.aim == null &&
            ricochetOffer(state, me, myIndex, me.hand[selectedState.cardIndex])) {
            const victim = state.players[targetIdx];
            const shotId = area === 'weapon' ? victim?.weapon?.id : victim?.board?.[boardIdx]?.id;
            if (shotId == null) return false;
            const capturedIdx = selectedState.cardIndex;
            socket.emit('play_ricochet', { attackerIdx: myIndex, targetIdx, area, cardId: shotId, cardIdx: capturedIdx });
            // Slot, ze kterého Bang! vzlétá (jako u Paniky/Cat Balou) – kdyby kartu z ruky
            // odebral dřív room_update, ať vyletí přesně odtud, ne z obecné kotvy ruky.
            const shotCard = state?.players?.[myIndex]?.hand?.[capturedIdx];
            if (shotCard?.id != null) {
                App.playedCardFromPos[shotCard.id] =
                    getHandSlotPos(myIndex, capturedIdx, state.players[myIndex].hand.length);
            }
            state.phase = "RESPOND";
            selectedState = { cardIndex: null, action: null };
            App.blockInput = true;
            renderUI();
            return true;
        }
        // Server-driven výběr karty (Dodge City: Rvačka odhazuje po směru).
        // pendingSelection už na serveru existuje – jen pošli, kterou kartu vzít.
        if (state.phase === 'SELECTING_TARGET_CARD' && state.pendingSelection?.attackerIdx === myIndex &&
            state.pendingSelection?.targetIdx === targetIdx) {
            // Ozbrojení a nebezpeční – Bič a Squaw: „má vliv pouze na karty ve hře".
            if (area === 'hand' && state.pendingSelection.adNoHand) return false;
            // targetIdx = pro KOHO kartu vybírám. Server podle něj pozná opožděný klik do
            // už vyřízeného výběru (Rvačka/Vulture split posune výběr na dalšího hráče,
            // aktér zůstává stejný) a zahodí ho – viz server/guard.js.
            socket.emit('select_target_card', { attackerIdx: myIndex, targetIdx, area, cardIdx: boardIdx });
            App.blockInput = true;
            renderUI();
            return true;
        }
        // Ozbrojení a nebezpeční – Squaw / Bič rovnou na kartu ve hře (bug V).
        if (adBoardPick()) return adBoardPickClick(targetIdx, area, boardIdx);
        if (!['Panika!', 'Cat Balou'].includes(selectedState.action) || selectedState.cardIndex === null) return false;

        if (selectedState.action === 'Panika!' && targetIdx !== myIndex) {
            const dist = computeDistance(state, myIndex, targetIdx);
            if (dist > 1) return false;
        }

        const capturedIdx = selectedState.cardIndex;
        socket.emit('play_special', {
            attackerIdx: myIndex,
            targetIdx: targetIdx,
            cardIdx: capturedIdx
        });
        setTimeout(() => {
            socket.emit('select_target_card', { attackerIdx: myIndex, targetIdx, area: area, cardIdx: boardIdx });
        }, 50);
        // Klik je odeslán → zhasni zvýraznění a zamkni vstup do dojezdu animace (odemkne
        // ho až nový stav). Jinak jde v mezičase kliknout na další kartu a rozjet druhou
        // paniku/CB, kterou už ruka nemá čím zaplatit.
        App.blockInput = true;

        // Kartu (Panika/Cat Balou) NEodebíráme z ruky hned – nechť v ní zůstane, dokud
        // ji nezvedne letová animace (viz _liftCardFromHand v card_animation). Jinak
        // by z ruky zmizela dřív, než animace začne (vizuální „předčasné" zmizení).
        // Pozici slotu si ale zapamatuj (jako u běžného zahození) – kdyby kartu z ruky
        // odebral dřív room_update, ať panika/CB stále vyletí přesně z jejího slotu, ne
        // z obecné kotvy ruky (jinak by „naskočila" jinde a už otočená).
        const playedCard = state?.players?.[myIndex]?.hand?.[capturedIdx];
        if (playedCard?.id != null) {
            App.playedCardFromPos[playedCard.id] =
                getHandSlotPos(myIndex, capturedIdx, state.players[myIndex].hand.length);
        }
        selectedState = { cardIndex: null, action: null };
        renderUI();
        return true;
    };

    // --- 2. SOUPEŘI ---
    drawOpponents({ anchors, scaleOpp, getTex, getCharTex, isMyDraw, handlePanicCBClick, L });

    if (me && !isSpectator) drawMyArea({ me, scaleMe, getTex, getCharTex, handlePanicCBClick, L });

    // --- SPECTATOR: hráč 0 dole ---
    if (isSpectator && me) drawSpectatorPlayer({ me, getTex, getCharTex, L });

    const _bannerFrom = gameScene.cardsSprites.getLength();
    drawPhaseOverlays({ getTex, me, L });
    _shiftTopBanners(_bannerFrom, L);

    // Reflow slide: karty jsou dokresleny → ukliď klíče karet, které v tomto renderu nebyly.
    pruneCardSlides();

    if (isSpectator) {
        let specBg = gameScene.add.rectangle(960, 40, 400, 55, 0x000000, 0.7);
        gameScene.cardsSprites.add(specBg);
        let specTxt = gameScene.add.text(960, 40, '👁 DIVÁK – hra právě probíhá',
            { fontSize: '22px', color: '#aaa' }).setOrigin(0.5);
        gameScene.cardsSprites.add(specTxt);
        return;
    }
}


// Cinematika vyřazení hráče (core/deathAnim.js): dokud postava klesá na nulu a
// odhazuje karty, patří karty pořád jemu a kreslí se – jen postupně mizí, jak
// odlétají (App.stealHideIds / App.deathHandHide). Teprve fáze 'settled' má stůl
// i ruku prázdné a drží jen slot pro kartu role, která zrovna letí doprostřed.
// Totéž platí po celou dobu dělení karet mezi víc Vulture Samů: karty mrtvého leží
// dál na svém místě (je z čeho vybírat) a role se odhalí až po rozdělení.
function deathCardsStillShown(playerIdx) {
    if (App.vultureSplitIdx === playerIdx) return true;
    const s = App.deathSeq[playerIdx];
    return s === 'dying' || s === 'discarding';
}

// Šerifova hvězda leží prostorově NAD kartou postavy, takže musí být nad kartami
// vyloženými vedle ní (modré/zelené/zbraň se kreslí až po ní → bez depth by je měla
// pod sebou a schovaly by ji). Pod jmenovkami (50) a overlaye (200+) zůstává.
const STAR_DEPTH = 46;

// Zásah / vyléčení (Návrh 1): postava se posune po kartě životů o bulletH × Δživotů
// správným směrem. Plovoucí sprite (mimo cardsSprites → přežije re-render) jede ze
// staré pozice na aktuální (tx,ty = pozice pro nové životy); statická postava je po
// tu dobu skrytá. dirX/dirY = směr posunu o +1 život. Vrací true → statickou skrýt.
// `slots` = kapacita dráhy životů (core/layout.js livesTrack): v kompaktním sloupci se
// portrét nad 5 životy zastaví na konci dráhy a zbytek drží číslo, takže se o stejný
// strop musí opřít i posun – jinak by slide vyjel z pozice, kde portrét nikdy nebyl.
function runHealthSlide(playerIdx, curHealth, tx, ty, bulletH, dirX, dirY, angle, scale, charTex, starOpts, slots) {
    const anim = App.healthAnims[playerIdx];
    if (!anim) return false;
    const cap = (h) => Math.max(0, Math.min(slots ?? Infinity, h));
    const delta = cap(curHealth) - cap(anim.fromHealth);
    if (delta === 0) { delete App.healthAnims[playerIdx]; return false; }
    if (!anim.sprite || !anim.sprite.active) {
        const sx = tx - dirX * bulletH * delta;
        const sy = ty - dirY * bulletH * delta;
        const spr = gameScene.add.image(sx, sy, charTex).setScale(scale).setAngle(angle).setDepth(45);
        anim.sprite = spr;
        const ref = anim;
        // Šerifova hvězda jede spolu s postavou (prostorově NAD kartou postavy) – jinak by
        // zůstala na nové pozici, zatímco postava klouže. Statickou hvězdu volající vynechá.
        let starSpr = null;
        if (starOpts) {
            starSpr = gameScene.add.image(sx + starOpts.dx, sy + starOpts.dy, 'sheriff_star')
                .setScale(starOpts.scale).setAngle(angle).setDepth(STAR_DEPTH);
            gameScene.tweens.add({ targets: starSpr, x: tx + starOpts.dx, y: ty + starOpts.dy, duration: 280, ease: 'Cubic.easeOut' });
        }
        gameScene.tweens.add({
            targets: spr, x: tx, y: ty, duration: 280, ease: 'Cubic.easeOut',
            onComplete: () => {
                if (spr.active) spr.destroy();
                if (starSpr?.active) starSpr.destroy();
                if (App.healthAnims[playerIdx] === ref) delete App.healthAnims[playerIdx];
                if (typeof renderUI === 'function') renderUI();
            }
        });
    }
    return true;
}

// ── Reflow slide: plynulé přeskládání karet v ruce / na stole ─────────────────
// Když se změní počet karet, ostatní nemají skočit na nové místo, ale doklouzat.
// Idiom je stejný jako runHealthSlide: plovoucí sprite žije MIMO cardsSprites (přežije
// re-render), statická (interaktivní) verze se po dobu klouzání skryje. `key` = stabilní
// identita karty napříč rendery (u ruky card.id, u rubů soupeřů per-slot). Voláme těsně
// po vytvoření statického spritu na jeho cílové (x,y).
const REFLOW_MS = 240;
// Jak dlouho se Colt .45 nafaduje, když nahradí sebranou/zničenou zbraň (drawMyArea).
const COLT_FADE_MS = 320;
function reflowCard(key, staticSprite, x, y, tex, scale, angle, depth = 0) {
    App._cardSeen.add(key);
    // Statická karta je po dobu klouzání skrytá, takže obarvení musí převzít ta plovoucí –
    // jinak karta během přeskládání ztratí zvýraznění (červené „musíš odhodit" na konci
    // tahu mizelo přesně těm kartám, které se zrovna posouvaly). Přenáší se při každém
    // renderu, aby změna zvýraznění za letu (konec fáze, výběr) dosedla i na klouzající.
    const syncTint = (spr) => {
        if (!spr?.active) return;
        if (staticSprite?.isTinted) spr.setTint(staticSprite.tintTopLeft);
        else spr.clearTint();
    };
    // Klouzající (plovoucí) sprite musí v display-listu ležet přesně tam, kde leží jeho
    // statická karta – jinak se pořadí vrstev rozpadne. Statické karty renderUI vytváří
    // znovu každý snímek (tedy AŽ ZA přeživšími plovoucími), takže karta, která se zrovna
    // neposouvá (typicky ta úplně vlevo, která je ukotvená), se ocitla NAD všemi
    // klouzajícími, ačkoli patří dolů. Přerovnáme proto plovoucí sprite pod jeho statický
    // protějšek při KAŽDÉM renderu (statická je po dobu klouzání skrytá, takže se tím
    // jen zdědí její místo ve vrstvách).
    const stackUnderStatic = (spr) => {
        if (!spr?.active || !staticSprite?.active) return;
        if (gameScene.children?.moveBelow) gameScene.children.moveBelow(spr, staticSprite);
    };
    const slide = App.cardSlides[key];
    if (slide) {
        syncTint(slide.sprite);
        stackUnderStatic(slide.sprite);
        // Klouzání už běží → drž statickou skrytou, plovoucí doletí sama. Když se cíl
        // za letu změnil (další přeskládání), přesměruj tween (jako retargetDrawAnims).
        if (slide.tween && (slide.tx !== x || slide.ty !== y)) {
            slide.tx = x; slide.ty = y;
            slide.tween.updateTo('x', x, true);
            slide.tween.updateTo('y', y, true);
        }
        staticSprite.setVisible(false);
        App.cardHome[key] = { x, y };
        return;
    }
    const home = App.cardHome[key];
    if (home && (Math.abs(home.x - x) > 0.5 || Math.abs(home.y - y) > 0.5)) {
        // Depth 0 (jako statické karty): renderUI přeplňuje cardsSprites každý frame, takže
        // statické karty se do display-listu vloží PO tomto (přežívajícím) slide spritu →
        // klouzající karta zůstane POD čerstvě dosednutou/statickou kartou (dřív depth 30 ji
        // chybně kreslil NAD novou kartu). Pozadí je vloženo dřív, takže slide je nad ním.
        // Výjimka: co má vlastní depth i staticky (šerifova hvězda), si ho drží i za letu.
        const spr = gameScene.add.image(home.x, home.y, tex).setScale(scale).setAngle(angle).setDepth(depth);
        syncTint(spr);
        stackUnderStatic(spr);
        const rec = { sprite: spr, tx: x, ty: y };
        rec.tween = gameScene.tweens.add({
            targets: spr, x, y, duration: REFLOW_MS, ease: 'Cubic.easeOut',
            onComplete: () => {
                if (spr.active) spr.destroy();
                if (App.cardSlides[key] === rec) delete App.cardSlides[key];
                if (typeof renderUI === 'function') renderUI();
            }
        });
        App.cardSlides[key] = rec;
        staticSprite.setVisible(false);
    }
    App.cardHome[key] = { x, y };
}

// Po dokreslení desky proberou nepoužité klíče: karta, která zmizela (odešla z ruky,
// hráč umřel, změnil se pohled…), nesmí příště klouzat z dávné pozice. Běžící slide
// takové karty ukonči a plovoucí sprite ukliď.
function pruneCardSlides() {
    for (const key in App.cardHome) {
        if (!App._cardSeen.has(key)) delete App.cardHome[key];
    }
    for (const key in App.cardSlides) {
        if (App._cardSeen.has(key)) continue;
        const rec = App.cardSlides[key];
        if (rec?.tween) rec.tween.stop();
        if (rec?.sprite?.active) rec.sprite.destroy();
        delete App.cardSlides[key];
    }
}

// Tvrdý reset klouzání: zapomeň všechny domovské pozice a ukliď rozjeté slidy. Volá se,
// když deska začíná „od nuly" (start hry po intru, debug start, návrat z výběru postav /
// vítězné obrazovky) – v cardHome jsou tehdy pozice z PŘEDCHOZÍ hry a každá karta i
// postava by doklouzala z dávného místa. Vypadalo to jako posun všech postav o kousek,
// i když se reálně nic neposunulo (statická karta už ležela na správném místě).
// Stejně tak zahoď nedojeté posuny životů – patřily k minulé hře.
function resetBoardSlides() {
    for (const key in App.cardSlides) {
        const rec = App.cardSlides[key];
        if (rec?.tween) rec.tween.stop();
        if (rec?.sprite?.active) rec.sprite.destroy();
    }
    App.cardSlides = {};
    App.cardHome = {};
    // Druhá karta životů se nesmí nafadovat z minulé hry (viz drawExtraLivesCards)
    // a blok se nesmí přeškálovat z velikosti, kterou měl v předchozí hře (bug 42).
    App.livesFade = {};
    App.myLivesFit = null;
    // Deska začíná „od nuly": Colt .45 ani zvýraznění hráče na tahu nesmí naskočit
    // fade-inem/rozsvícením – z intra už oboje na svém místě je.
    App.coltVisible = null;
    App.coltFadeStart = 0;
    App.lastCurrentIdx = null;
    App.turnTintStart = 0;
    for (const idx in App.healthAnims) {
        const spr = App.healthAnims[idx]?.sprite;
        if (spr?.active) spr.destroy();
    }
    App.healthAnims = {};
}

// Plynulý posun „statické" postavy / životů / šerifovy hvězdy, když se skupina soupeře
// přeskládá (přibude/ubyde karta na boardu → skupina se přecentruje a postava se posune).
// Reuse reflowCard (klouže z minulé pozice na novou). Když ale zrovna běží health-slide
// (postava jede po liště životů), nech pohyb na runHealthSlide a jen udrž home + skryj
// statický sprite, ať se nepokusí klouzat podruhé. Board-změna a health-změna u téhož
// hráče nenastávají zároveň (modrá karta vs zásah), takže si nekonkurují.
function reflowStatic(key, sprite, tex, scale, angle, sliding, depth = 0) {
    if (sliding) {
        App._cardSeen.add(key);
        App.cardHome[key] = { x: sprite.x, y: sprite.y };
        sprite.setVisible(false);
        return;
    }
    reflowCard(key, sprite, sprite.x, sprite.y, tex, scale, angle, depth);
}

// ── Druhá karta životů (postavy nad 5 životů – Divoký západ) ─────────────────
// Leží v OSE POHYBU portrétu o 5 nábojů dál, takže dvojice tvoří jednu souvislou dráhu
// o 10 slotech (livesTrack v core/layout.js) a portrét po ní jede beze změny vzorce.
// Kreslí se hned za nultou kartou a PŘED portrétem, aby ji portrét překryl.
//
// Vykládá se ale až podle SOUČASNÝCH životů (livesCardsShown): pod 6 životy nemá po čem
// jezdit a jen by zabírala místo, takže při poklesu na 5 plynule zmizí a při vyléčení
// na 6 se zase objeví (bug 56). Přechod musí přežít překreslení – renderUI sprity vytváří
// znovu, takže si App.livesFade pamatuje počet karet i okamžik změny a alfa se dopočítá
// z času (stejný idiom jako fade Coltu .45).
const LIVES_FADE_MS = 300;
function livesFadePlan(key, shown) {
    const plain = { draw: shown, fadeFrom: shown, alpha: 1, left: 0, grow: true };
    if (!key) return plain;
    const rec = App.livesFade[key] || (App.livesFade[key] = { shown, t0: 0 });
    if (rec.shown !== shown) { rec.from = rec.shown; rec.shown = shown; rec.t0 = Date.now(); }
    if (!rec.t0) return plain;
    const el = Date.now() - rec.t0;
    if (el >= LIVES_FADE_MS) { rec.t0 = 0; return plain; }
    const grow = shown > rec.from;
    return {
        draw: Math.max(shown, rec.from),        // mizející karta se ještě kreslí
        fadeFrom: Math.min(shown, rec.from),    // od tohoto indexu se fáduje
        alpha: grow ? el / LIVES_FADE_MS : 1 - el / LIVES_FADE_MS,
        left: LIVES_FADE_MS - el,
        grow,
    };
}
function drawExtraLivesCards(track, x, y, dirX, dirY, scale, angle, key, health, fadeKey) {
    const shown = livesCardsShown(track, health == null ? track.slots : health);
    const plan = livesFadePlan(fadeKey || key, shown);
    const out = [];
    for (let i = 1; i < plan.draw; i++) {
        const sp = gameScene.add.image(x + dirX * i * track.cardOff, y + dirY * i * track.cardOff, 'lives')
            .setScale(scale).setAngle(angle);
        gameScene.cardsSprites.add(sp);
        if (i >= plan.fadeFrom) {
            sp.setAlpha(plan.alpha);
            gameScene.tweens.add({
                targets: sp, alpha: plan.grow ? 1 : 0, duration: plan.left, ease: 'Power2',
                // Po dojetí mizení překresli – teprve tehdy karta z desky opravdu zmizí.
                onComplete: () => { if (!plan.grow && typeof renderUI === 'function') renderUI(); },
            });
        }
        if (key) reflowStatic(key + i, sp, 'lives', scale, angle, false);
        out.push(sp);
    }
    return out;
}

// Kompaktní sloupec soupeře (mobil) je široký přesně jednu kartu, takže se dráha nedělí
// a životy nad 5 se dopíšou číslem vedle portrétu (rozhodnutí R11 plánu).
function drawLivesCounter(track, player, x, y) {
    if (!track.counter) return;
    const txt = gameScene.add.text(x, y, String(Math.max(0, player.health)),
        { fontSize: '20px', color: '#ffdd66', fontStyle: 'bold',
          backgroundColor: 'rgba(0,0,0,0.75)', padding: { x: 6, y: 2 } })
        .setOrigin(0.5).setDepth(STAR_DEPTH);
    gameScene.cardsSprites.add(txt);
}

// ── Zlatá horečka: zlaté valouny hráče ───────────────────────────────────────
// „Své zlaté valouny pokládejte VIDITELNĚ PŘED SEBE" – jsou veřejné, vidí je celý stůl
// (redakce je neskrývá, viz server/rooms.js). Každý hráč má hromádku přesně tolika
// valounů, kolik jich vlastní, a u ní číslo: já mezi kartou role a postavou
// (drawMyNuggets), ostatní i divák na tácku vedle jména (drawNuggetTray). Zásoba
// uprostřed stolu (drawNuggetSupply) je bez limitu, tedy jen ozdoba. Rozmístění valounů
// v hromádce počítá nuggetHeap (core/layout.js), lety mezi nimi playNuggets.
//
// Kolik valounů hráč právě UKAZUJE: stav pod animací opravený o to, co už odletělo/přiletělo.
function nuggetCount(seat) {
    const n = state?.players?.[seat]?.nuggets || 0;
    return Math.max(0, n - (App.nugOut[seat] || 0) + (App.nugIn[seat] || 0));
}
// Místo k-tého valounu hromádky (`spot` = { x, y, size, cols, maxH }, x/y = střed spodní hrany).
function nuggetSpotPlace(spot, k) {
    const heap = nuggetHeap(k + 1, spot);
    const p = heap[heap.length - 1];
    return { x: spot.x + p.x, y: spot.y + p.y, size: spot.size, rot: p.rot };
}
function drawNuggetHeap(spot, n, depth, alpha = 1) {
    if (!gameScene.textures.exists('nugget')) return;
    const scale = spot.size / gameScene.textures.get('nugget').getSourceImage().width;
    nuggetHeap(n, spot).forEach((p, k) => {
        const img = gameScene.add.image(spot.x + p.x, spot.y + p.y, 'nugget')
            .setScale(scale).setAngle(p.rot).setAlpha(alpha).setDepth(depth + k * 0.001);
        gameScene.cardsSprites.add(img);
    });
}
const NUGGET_TEXT = { fontFamily: THEME.fontUI, fontSize: '17px', color: '#ffd24d', fontStyle: 'bold' };

// Moje hromádka. Nula se kreslí taky (vybledlý valoun): kolik mám na nákup, potřebuju vědět vždy.
function drawMyNuggets(L) {
    if (!goldRushOn(state)) return;
    const spot = myNuggetSlot(L);
    App.nugSpots[myIndex] = spot;
    const n = nuggetCount(myIndex);
    drawNuggetHeap(spot, n || 1, STAR_DEPTH, n ? 1 : 0.3);
    const txt = gameScene.add.text(spot.x, spot.labelY, String(n),
        { ...NUGGET_TEXT, fontSize: '20px', backgroundColor: 'rgba(0,0,0,0.7)', padding: { x: 7, y: 2 } })
        .setOrigin(0.5, 0.5).setDepth(STAR_DEPTH + 1);
    gameScene.cardsSprites.add(txt);
}

// Tácek soupeře: [hromádka číslo] vlevo od jmenovky; co by vlevo přeteklo přes `minX`
// (okraj jeviště / sloupce), jde na pravou stranu. Hráč bez valounů tácek nemá, ale místo
// se zapamatuje, ať první valoun ví, kam letí.
function drawNuggetTray(seat, nameTxt, minX = stageLeft() + 4) {
    if (!goldRushOn(state)) return;
    const n = nuggetCount(seat);
    const b = nameTxt.getBounds();
    const size = 17, pad = 5;
    // Dvě řady; od 7 valounů se rozšiřuje, strop 5 sloupců drží maxH (řady se zhustí).
    const cols = Math.min(5, Math.max(2, Math.ceil((n + 1) / 2)));
    const heapW = size * (1 + (cols - 1) * 0.84);
    const num = gameScene.add.text(0, b.centerY, String(n), NUGGET_TEXT).setOrigin(0, 0.5).setDepth(STAR_DEPTH + 1);
    const w = pad + heapW + 4 + num.width + pad;
    let x = b.left - 5 - w;
    if (x < minX) x = b.right + 5;
    const spot = { x: x + pad + heapW / 2, y: b.bottom - 1, size, cols, maxH: Math.max(32, b.height + 5) };
    App.nugSpots[seat] = spot;
    if (!n) { num.destroy(); return; }
    num.setX(x + pad + heapW + 4);
    const h = b.height;
    const plate = gameScene.add.graphics().setDepth(STAR_DEPTH);
    plate.fillStyle(0x000000, 0.7).fillRoundedRect(x, b.top, w, h, 6);
    gameScene.cardsSprites.add(plate);
    gameScene.cardsSprites.add(num);
    drawNuggetHeap(spot, n, STAR_DEPTH + 0.5);
}

// Společná zásoba uprostřed stolu (pod žetony nabití). `lift` = zvednutí při hokynářství.
function drawNuggetSupply(L, lift = 0) {
    if (!goldRushOn(state)) return;
    const s = nuggetSupplySlot(L, adOn(state));
    drawNuggetHeap({ ...s, y: s.y - lift }, s.n, 2);
}

// Ozbrojení a nebezpeční: žetony nabití na postavě jako štítek „⛁2" – jen kompaktní
// sloupec (mobil), kde je portrét na kostičky malý. Nula se nekreslí.
function drawAdLoadsLabel(player, x, y) {
    // Bug X: kostičky, které z postavy právě odletěly (playAdTokens), se už nepočítají.
    const seat = (player && state?.players) ? state.players.indexOf(player) : -1;
    const key = seat >= 0 ? 'c' + seat : null;
    const loads = Math.max(0, ((player && player.adLoads) || 0) - ((key && App.adTokOut[key]) || 0));
    // Odkud/kam letí kostičky postavy, i když štítek zrovna není (nula žetonů).
    if (key) App.adSpots[key] = { x, y, label: true };
    if (!loads) return;
    const txt = gameScene.add.text(x, y, '⛁' + loads,
        { ...NUGGET_TEXT, backgroundColor: 'rgba(0,0,0,0.7)', padding: { x: 5, y: 3 } })
        .setOrigin(0.5, 0.5).setDepth(STAR_DEPTH);
    gameScene.cardsSprites.add(txt);
}

// ── Ozbrojení a nebezpeční: žetony nabití na kartách ve hře ──────────────────
// Až 4 kostičky v mřížce 2×2 přes pravý dolní roh karty – v souřadnicích KARTY, takže
// sedí správně i u otočených karet soupeřů po stranách stolu. Kreslí se podle karty
// (`card.adLoads`), ne podle slotu, takže pás vyložených karet ani positions.js nemění
// počet slotů. Na kompaktním profilu (mobil) je karta na kostičky moc malá – tam stojí
// štítek „⛁3". Nula se nekreslí (karta s nulou žetonů ve hře neleží, hned se odhodí).
// Bug W: stejně se kreslí i žetony na MÉ postavě (`card` = { id: null, adLoads }, id null
// = rezervace platby z postavy) – `alwaysCubes`, protože moje postava je i na mobilu
// dost velká.
// Hlášení 2026-11-28: v okruhu (PC) mají kostičky na postavě i soupeři – `card.seat` je
// jejich sedadlo. Po dobu, co portrét klouže (statický je skrytý), se nekreslí. Štítek
// u jména zůstal jen v kompaktní řadě, kde je portrét na kostičky malý.
function drawAdCubes(sprite, card, alwaysCubes = false) {
    // Bug X: kde se žetony kreslí, si render pamatuje pro lety kostiček (playAdTokens) –
    // klíč 'k'+id karty, u mé postavy (id null) 'c'+moje sedadlo. Kostičky, které odsud
    // právě odletěly, se už nekreslí (App.adTokOut).
    const key = (!card || card._pseudo) ? null
        : (card.id != null ? 'k' + card.id
            : card.seat != null ? 'c' + card.seat : (myIndex != null ? 'c' + myIndex : null));
    const out = (key && App.adTokOut[key]) || 0;
    // Žetony, které hráč právě naklikal do platby, na kartě vizuálně ubudou (odletí až
    // po potvrzení) – adPayReserved je čte z rozpracované platby (jen moje karty).
    const n = Math.min(4, Math.max(0, ((card && !card._pseudo && card.adLoads) || 0) - (card && card.seat != null ? 0 : adPayReserved(card && card.id)) - out));
    const compact = !alwaysCubes && currentLayout().oppMode === 'compact';
    if (key && sprite) {
        App.adSpots[key] = { x: sprite.x, y: sprite.y, w: sprite.displayWidth, h: sprite.displayHeight,
                             rot: sprite.rotation || 0, angle: sprite.angle || 0, compact };
    }
    if (!n || !sprite || !sprite.visible) return;
    const w = sprite.displayWidth, h = sprite.displayHeight;
    const rot = sprite.rotation || 0, cos = Math.cos(rot), sin = Math.sin(rot);
    const at = (lx, ly) => ({ x: sprite.x + lx * cos - ly * sin, y: sprite.y + lx * sin + ly * cos });
    const depth = (sprite.depth || 0) + 1;
    if (compact) {
        const p = at(w * 0.28, h * 0.36);
        const txt = gameScene.add.text(p.x, p.y, '⛁' + n,
            { fontFamily: THEME.fontUI, fontSize: '15px', color: '#ffd9a0', fontStyle: 'bold',
              backgroundColor: 'rgba(60,30,5,0.85)', padding: { x: 3, y: 1 } })
            .setOrigin(0.5, 0.5).setAngle(sprite.angle || 0).setDepth(depth);
        gameScene.cardsSprites.add(txt);
        return;
    }
    if (!gameScene.textures.exists('ad_cube')) return;
    const s = w * 0.24;                       // šířka kostičky
    const scale = s / AD_CUBE_W;
    const cx = w / 2 - s * 1.0, cy = h / 2 - s * 1.15;   // střed mřížky 2×2
    for (let k = 0; k < n; k++) {
        const col = k % 2, row = Math.floor(k / 2);
        const p = at(cx + (col - 0.5) * s * 0.95, cy + (row - 0.5) * s * 1.0);
        const cube = gameScene.add.image(p.x, p.y, 'ad_cube').setScale(scale)
            .setAngle(sprite.angle || 0).setDepth(depth);
        gameScene.cardsSprites.add(cube);
    }
}

// Bug X: kam na zapamatovaném místě (App.adSpots) patří k-tá kostička – stejná mřížka
// 2×2 jako v drawAdCubes, na štítku (soupeřova postava, kompaktní karta) střed štítku.
// Vrací i měřítko a úhel, ve kterých tam kostička leží (lety vzlétají/dosedají v nich).
function adCubePlace(spot, k) {
    const angle = spot.angle || 0;
    const w = spot.w || 0, h = spot.h || 0;
    const rot = spot.rot || 0, cos = Math.cos(rot), sin = Math.sin(rot);
    const at = (lx, ly) => ({ x: spot.x + lx * cos - ly * sin, y: spot.y + lx * sin + ly * cos });
    if (spot.label) return { x: spot.x, y: spot.y, scale: 16 / AD_CUBE_W, angle: 0 };
    if (spot.compact) return Object.assign(at(w * 0.28, h * 0.36), { scale: 14 / AD_CUBE_W, angle });
    const s = w * 0.24;
    const cx = w / 2 - s * 1.0, cy = h / 2 - s * 1.15;
    const kk = Math.min(3, Math.max(0, k | 0));
    const col = kk % 2, row = Math.floor(kk / 2);
    return Object.assign(at(cx + (col - 0.5) * s * 0.95, cy + (row - 0.5) * s * 1.0), { scale: s / AD_CUBE_W, angle });
}

// ── Ozbrojení a nebezpeční: ovládání žetonů (fáze A1) ───────────────────────
// Všechno „smí se to?" jde přes core/armed.js – tytéž predikáty má server i bot.
//
// Rozmístění (fáze AD_PLACE): jsem na řadě a smím klikat?
function adPlacePicking() {
    return !App.blockInput && state?.phase === 'AD_PLACE' &&
        state.pendingAdPlace?.playerIdx === myIndex;
}
// …a je tahle moje karta (cardId) / postava (null) platný cíl?
function adPlaceTargetOk(cardId) {
    return adPlacePicking() && adPlaceOk(state, myIndex, myIndex, cardId);
}

// Platba za vylepšení vybrané karty z ruky. Rozpracovaná platba žije jen v klientu
// (`selectedState.adUp` = počet vylepšení, `selectedState.adPay` = naklikané adresy
// žetonů) – server dostane hotový seznam s akcí a ověří ho adUpgradeOk. Zrušení výběru
// karty (nový selectedState) platbu zahodí, takže nic nezůstane viset.
// Fáze A2: vylepšit jde i kartu, kterou se míří (Křesadlovka, Rychlopalba – akce SHOOT).
function adPaySelCard() {
    if (!state || myIndex == null || selectedState.cardIndex == null) return null;
    // Fáze A3: Šíp a Squaw se míří na hráče (vlastní akce), vylepšují se stejně.
    if (!['PLAY_CARD', 'SHOOT', 'Šíp', 'Squaw'].includes(selectedState.action)) return null;
    const c = state.players[myIndex]?.hand?.[selectedState.cardIndex];
    return (c && c.upgrade) ? c : null;
}
// Kolik se má zaplatit. Kromě vylepšení vybrané karty (fáze A2) ještě Skrč se! v obraně
// (`selectedState.adDuck`, vylepšení 2 ⛁) a výstřel Mexicali Kida (`selectedState.adMex`).
// Fáze A6: líznutí Al Preachera (`selectedState.adAl`, 2 ⛁ i mimo tah).
function adPayNeed() {
    if (selectedState.adAl) return AD_AL_COST;
    if (selectedState.adMex) return AD_MEXICALI_COST;
    if (selectedState.adDuck != null) return 2;
    const c = adPaySelCard();
    return c ? (selectedState.adUp || 0) * adUpgradeCost(c) : 0;
}
function adPayPaid() {
    return (selectedState.adPay || []).length;
}
// Je rozpracovaná platba hotová (nebo žádná)? Do té doby se nemíří ani nezahrává.
function adPayDone() {
    return adPayPaid() >= adPayNeed();
}
// Kolik žetonů z tohohle zdroje (cardId; null = moje postava) je už naklikaných.
function adPayReserved(cardId) {
    if (!adPayNeed()) return 0;
    const cid = cardId == null ? null : cardId;
    return (selectedState.adPay || []).filter(x => x.cardId === cid).length;
}
// Smí se teď kliknout na zdroj a vzít z něj další žeton do platby?
function adPaySourceOk(cardId) {
    if (App.blockInput || adPayPaid() >= adPayNeed()) return false;
    const cid = cardId == null ? null : cardId;
    const src = adSources(state, myIndex).find(s => s.cardId === cid);
    return !!src && src.loads - adPayReserved(cid) > 0;
}
function adPayTake(cardId) {
    if (!adPaySourceOk(cardId)) return;
    selectedState.adPay = (selectedState.adPay || []).concat([{ seat: myIndex, cardId: cardId == null ? null : cardId }]);
    // Skrč se!: s druhým žetonem se rovnou hraje (cíl nemá, není na co čekat).
    if (selectedState.adDuck != null && adPayDone()) { adDuckPlay(true); return; }
    renderUI();
}

// ── Skrč se! v obraně: klik na kartu ji připraví, klik na 2 žetony ji zahraje s vylepšením
// (karta zpátky do ruky), klik na odhazovací balíček bez něj. `selectedState.adDuck` = ID karty.
function adDuckCardOk(card) {
    const pr = state?.pendingResponse;
    return !App.blockInput && !!card && card.type === 'Skrč se!' && state.phase === 'RESPOND' && !!pr?.active &&
        pr.targetIdx === myIndex && pr.requiredCard === 'Vedle!' && !vosUnavoidable(state) &&
        playsAsMissed(state, state.players[myIndex], card) && adUpgradeMax(state, myIndex, card) >= 1;
}
function adDuckArmed() {
    if (selectedState.adDuck == null || myIndex == null) return null;
    const c = (state.players[myIndex].hand || []).find(x => x && x.id === selectedState.adDuck);
    return adDuckCardOk(c) ? c : null;
}
function adDuckPlay(upgraded) {
    const c = adDuckArmed();
    if (!c) return;
    const index = state.players[myIndex].hand.indexOf(c);
    socket.emit('respond_to_card', { playerIdx: myIndex, cardIndex: index,
        ...(upgraded ? { up: 1, pay: selectedState.adPay || [] } : {}) });
    if (state.pendingResponse) state.pendingResponse.active = false;
    optimisticRemoveCard(index);
    selectedState = { cardIndex: null, action: null };
    App.blockInput = true;
    renderUI();
}

// Pyramida zásoby mezi dobíracím balíčkem a odhozem: až 6 kostiček (3-2-1) a pod nimi
// počet „×29". Geometrie je v core/layout.js (adSupplySlot), invarianty hlídá
// test/positions.test.js. `lift` = zvednutí balíčků při hokynářství.
function drawAdSupply(L, lift = 0) {
    if (!adOn(state) || !gameScene.textures.exists('ad_cube')) return;
    const slot = adSupplySlot(L, goldRushOn(state));
    // Bug X: kostičky, které ze zásoby právě vyletěly / do ní doletěly (playAdTokens).
    const supply = Math.max(0, adSupply(state) - (App.adTokOut.S || 0) + (App.adTokIn.S || 0));
    const s = slot.cube, scale = s / AD_CUBE_W;
    const rows = [3, 2, 1];
    let left = Math.min(6, supply);
    const baseY = slot.y - lift + slot.pyramidBottom;
    for (let r = 0; r < rows.length && left > 0; r++) {
        const cnt = Math.min(rows[r], left);
        for (let k = 0; k < cnt; k++) {
            const x = slot.x + (k - (rows[r] - 1) / 2) * s * 0.92;
            const y = baseY - r * s * 0.62;
            const cube = gameScene.add.image(x, y, 'ad_cube').setScale(scale).setDepth(2 + r);
            gameScene.cardsSprites.add(cube);
        }
        left -= cnt;
    }
    const txt = gameScene.add.text(slot.x, slot.y - lift + slot.labelY, '×' + supply,
        { fontFamily: THEME.fontUI, fontSize: '18px', color: '#ffd9a0', fontStyle: 'bold',
          backgroundColor: 'rgba(0,0,0,0.6)', padding: { x: 5, y: 2 } })
        .setOrigin(0.5, 0.5).setDepth(5);
    gameScene.cardsSprites.add(txt);
}

// ── Údolí stínů – Dvojitá rána a Roztříštěná kulka (F3) ─────────────────────
// Dvojitá rána se hraje jako karta (bug U): klik na ni ji vybere (akce 'AIM'), klik na
// kartu BANG! ji k ní připojí (akce 'SHOOT') a míří se jako obvykle – `selectedState.aim`
// = ID karty Dvojitá rána, rozhoduje decideCardClick (core/selection.js). Platí, jen
// dokud ji pravidla k té kartě pořád pouštějí (aimOk) – stav se mezi výběrem a výstřelem
// mohl změnit a server by celé zahrání mlčky odmítl.
function _vosAimFor(me, card) {
    const id = selectedState.aim;
    if (id == null || !me || !card || typeof aimOk !== 'function') return null;
    const aim = (me.hand || []).find(c => c && c.id === id);
    return aim && aimOk(state, me, myIndex, card, aim) ? aim : null;
}

// ── Fistful – Odražená střela na moji kartu ────────────────────────────────────
// Neubránit se = klik na ohroženou kartu (na životy ne, o život nejde).
function ricoAccept() {
    if (App.blockInput) return;
    socket.emit('respond_to_card', { playerIdx: myIndex, cardIndex: null });
    if (state.pendingResponse) state.pendingResponse.active = false;
    selectedState = { cardIndex: null, action: null };
    App.blockInput = true;
    renderUI();
}
// Jde ohroženou kartou samotnou střelu odrazit (Bedna, zelená karta Vedle!)?
function ricoSelfDefends(card) {
    if (!card) return false;
    if (card.type === 'Bedna') return adCrateOk(state, myIndex);
    if (!card.green || card.activate !== 'miss' || boardDeadFor(state) || vosUnavoidable(state)) return false;
    const o = state.pendingResponse?.originatorIdx;
    return !(o != null && o === state.currentPlayerIndex && hasAbility(state.players[o], 'Belle Star'));
}

// ── Ozbrojení a nebezpeční – zapnutý Bandalír (bug V) ───────────────────────────
// Klik na Bandalír na stole ho zapne (`selectedState.adBand`) a pak smí jít jen karta
// BANG! nad limit (adBandCards) – play_bang ponese `band: true` a žeton se zaplatí s ní.
// Pravidla poznají zapnutí podle příznaku `_adBandArm` na hráči (adBandolierExtra):
// klient ho na svou kopii stavu nastaví každý render podle výběru, takže limit, zvýraznění
// cílů i hratelnost karet počítají s Bandalírem stejnými dotazy jako server. Přestane-li
// Bandalír platit (nový stav, vystřeleno), výběr se tu sám zruší.
function adBandSync() {
    if (!state || myIndex == null || !state.players?.[myIndex]) return;
    const me = state.players[myIndex];
    delete me._adBandArm;
    if (!selectedState.adBand) return;
    if (App.blockInput || !adBandArmOk(state, myIndex)) { delete selectedState.adBand; return; }
    me._adBandArm = state.turnId;
}
// Smí se karta z ruky zahrát, když je Bandalír zapnutý? Jen ty z adBandCards.
function adBandHandOk(card) {
    if (!selectedState.adBand || !card) return true;
    const ids = adBandWith(state, myIndex, false, () => adBandCards(state, myIndex)).map(c => c.id);
    return ids.includes(card.id);
}

// Výstřel vybranou kartou z ruky (s Dvojitou ranou, je-li nabitá). Jediné místo, kudy
// klient posílá play_bang z ruky – obě karty se z ruky odeberou optimisticky.
function emitPlayBang(targetIdx, cardIdx) {
    const me = state.players[myIndex];
    const card = me?.hand[cardIdx];
    const aim = _vosAimFor(me, card);
    // Ozbrojení a nebezpeční: zaplacený efekt zbraně, vylepšení a cíle Rychlopalby
    // (první cíl + další naklikané – `selectedState.adTargets`, viz adQuickClick).
    const ad = {};
    if (selectedState.adWeapon && adWeaponSpecialOk(state, myIndex, card)) ad.adWeapon = true;
    if (selectedState.adBand) ad.band = true;   // zapnutý Bandalír (bug V)
    if (selectedState.adUp && adPaySelCard() === card) {
        ad.up = selectedState.adUp;
        ad.pay = selectedState.adPay || [];
        if (card.type === 'Rychlopalba') {
            const ts = selectedState.adTargets || [];
            targetIdx = ts[0];
            ad.extra = ts.slice(1);
        }
    }
    socket.emit('play_bang', { attackerIdx: myIndex, targetIdx, cardIdx, ...(aim ? { aimCardId: aim.id } : {}), ...ad });
    const aimIdx = aim ? me.hand.findIndex(c => c && c.id === aim.id) : -1;
    // Vyšší index napřed, ať se nižší neposune.
    if (aimIdx > cardIdx) { optimisticRemoveCard(aimIdx); optimisticRemoveCard(cardIdx); }
    else { optimisticRemoveCard(cardIdx); if (aimIdx !== -1) optimisticRemoveCard(aimIdx); }
}

// Ozbrojení a nebezpeční – Rychlopalba s vylepšením míří na 1 + N různých cílů: každý
// klik přidá cíl do `selectedState.adTargets`. Vrací true, když se má ještě čekat na
// další cíl (výstřel se pak NEodesílá); false = cílů je dost, emitPlayBang je přečte.
function adQuickClick(idx) {
    const c = adPaySelCard();
    if (!c || c.type !== 'Rychlopalba' || !selectedState.adUp) return false;
    const ts = selectedState.adTargets || [];
    if (ts.includes(idx)) return true;   // stejný cíl dvakrát nejde
    selectedState.adTargets = ts.concat([idx]);
    return selectedState.adTargets.length < 1 + selectedState.adUp;
}
// Je hráč už zvolený jako cíl Rychlopalby? (zvýraznění jinou barvou)
function adQuickPicked(idx) {
    return (selectedState.adTargets || []).includes(idx);
}

// ── Ozbrojení a nebezpeční – fáze A3: míření bez ohledu na vzdálenost ────────
// Klik na POSTAVU hráče `idx` v jednom z pěti režimů: Šíp a Squaw z ruky (vybraná karta,
// zaplacené vylepšení), nabitý Paklíč / Bič ze stolu (`selectedState.adUse`) a Frankie
// Canton bere žeton z cizí postavy (`selectedState.adFrankie`). Co je platný cíl, říkají
// predikáty z core/armed.js – tytéž, kterými se ptá server i bot.
function adAimRole(idx) {
    if (App.blockInput || !state || myIndex == null) return false;
    // Velká vlaková loupež – Plošinový vůz / Vagon duchů: komu vzatý vagon vyložit (klik
    // na postavu, i vlastní). Běží i na konečné (GTR_EOTL_TAKE), proto před dotazem na fázi.
    // Stejně se dává šerifův Vagon duchů a vybírá, koho vyjme Sgt. Blaze (view/train.js).
    if (gtrAimRole(idx)) return true;
    if (selectedState.gtrPlace) return false;
    // Fáze A4: předání Bomby po červeném sejmutí – klik na hráče, komu ji pošlu.
    if (state.phase === 'AD_BOMB_PASS') {
        return state.pendingAdBombPass?.playerIdx === myIndex && adBombPassTargets(state, myIndex).includes(idx);
    }
    if (state.phase !== 'PLAY' || state.currentPlayerIndex !== myIndex) return false;
    const me = state.players[myIndex];
    if (selectedState.adUse) {
        const c = adFindCard(me, selectedState.adUse.cardId);
        if (c && c.type === 'Bič') return false;   // Bič míří rovnou na kartu (adBoardPick)
        return !!c && adUseOk(state, myIndex, c) && adUseTargetOk(state, myIndex, c, idx);
    }
    if (selectedState.adFrankie) return adFrankieOk(state, myIndex) && adFrankieSourceOk(state, myIndex, idx, null);
    const c = selectedState.cardIndex != null ? me?.hand?.[selectedState.cardIndex] : null;
    if (!c || !adPayDone()) return false;
    if (selectedState.action === 'Šíp') return adArrowTargets(state, myIndex).includes(idx) && !adQuickPicked(idx);
    // (Squaw míří rovnou na kartu ve hře – adBoardPick, bug V.)
    // Bomba: na libovolného hráče (i na sebe), kdo ji ještě nemá.
    if (selectedState.action === 'Bomba') return adBombTargetOk(state, myIndex, idx);
    // Velká vlaková loupež – Vlaková loupež: kdokoli jiný ve hře (bez vzdálenosti).
    if (selectedState.action === 'Vlaková loupež') return gtrRobberyTargetOk(state, myIndex, idx);
    // …a Pytel peněz s cílem: cíl jako u kopírované karty (i sebe – léčení, Ragtime, Squaw).
    if (selectedState.action === 'GTR_BAG') return gtrBagTargetOk(state, me, myIndex, idx);
    return false;
}
// …a co klik udělá. Šíp s vylepšením sbírá 1 + N různých cílů (`selectedState.adTargets`)
// a odejde až s posledním; Squaw pak pokračuje výběrem karty na stole cíle (řídí server).
function adAimClick(idx) {
    if (!adAimRole(idx)) return;
    if (gtrAimRole(idx)) { gtrAimClick(idx); return; }
    if (state.phase === 'AD_BOMB_PASS') {
        socket.emit('ad_bomb_pass', { targetIdx: idx });
    } else if (selectedState.adUse) {
        socket.emit('ad_use', { cardId: selectedState.adUse.cardId, targetIdx: idx });
    } else if (selectedState.adFrankie) {
        socket.emit('ad_frankie', { seat: idx, cardId: null });
    } else {
        const ci = selectedState.cardIndex;
        const up = selectedState.adUp || 0;
        const pay = selectedState.adPay || [];
        if (selectedState.action === 'Šíp') {
            const ts = (selectedState.adTargets || []).concat([idx]);
            if (ts.length < 1 + up) { selectedState.adTargets = ts; renderUI(); return; }
            socket.emit('play_special', { attackerIdx: myIndex, targetIdx: ts[0], cardIdx: ci,
                                          ...(up ? { up, pay, extra: ts.slice(1) } : {}) });
        } else {
            socket.emit('play_special', { attackerIdx: myIndex, targetIdx: idx, cardIdx: ci,
                                          ...(up ? { up, pay } : {}) });
        }
        optimisticRemoveCard(ci);
    }
    selectedState = { cardIndex: null, action: null };
    App.blockInput = true;
    renderUI();
}
// Frankie Canton: klik na Nebezpečnou kartu ve hře (kohokoli, i vlastní) = vezmi z ní žeton.
function adFrankieCardOk(seat, cardId) {
    return !App.blockInput && !!selectedState.adFrankie && adFrankieOk(state, myIndex) &&
        adFrankieSourceOk(state, myIndex, seat, cardId);
}
function adFrankieTake(seat, cardId) {
    if (!adFrankieCardOk(seat, cardId)) return;
    socket.emit('ad_frankie', { seat, cardId });
    selectedState = { cardIndex: null, action: null };
    App.blockInput = true;
    renderUI();
}
// Squaw z ruky a Bič ze stolu míří jako Cat Balou (bug V): klik ROVNOU na kartu ve hře
// (kohokoli, i na vlastním stole), žádný mezikrok přes postavu. Vrací 'squaw' | 'whip'
// | null = jestli teď takové míření běží (Squaw až po zaplacení vylepšení).
function adBoardPick() {
    if (App.blockInput || !state || myIndex == null) return null;
    if (state.phase !== 'PLAY' || state.currentPlayerIndex !== myIndex) return null;
    const me = state.players[myIndex];
    if (selectedState.adUse) {
        const c = adFindCard(me, selectedState.adUse.cardId);
        return c && c.type === 'Bič' && adUseOk(state, myIndex, c) ? 'whip' : null;
    }
    if (selectedState.action === 'Squaw' && selectedState.cardIndex != null &&
        me?.hand?.[selectedState.cardIndex] && adPayDone()) return 'squaw';
    return null;
}
// Zlatá horečka – Láhev / Komplic zahrané jako Panika! / Cat Balou (fáze GEAR_TARGET):
// vybírá se rovnou karta cíle, ne nejdřív hráč. Platné cíle posílá server.
function gearCardPick() {
    return !App.blockInput && state?.phase === 'GEAR_TARGET' && myIndex != null &&
        state.pendingGearTarget?.playerIdx === myIndex &&
        ['PANIC', 'CAT_BALOU'].includes(state.pendingGearTarget.mode);
}
function gearCardPickOk(idx) {
    return gearCardPick() && (state.pendingGearTarget.targets || []).includes(idx);
}
// Smí se při tom míření kliknout na karty ve hře hráče `idx`?
function adBoardPickOk(idx) {
    const kind = adBoardPick();
    if (kind === 'squaw') return adBoardTargets(state, myIndex).includes(idx);
    if (kind === 'whip') {
        const c = adFindCard(state.players[myIndex], selectedState.adUse.cardId);
        return adUseTargetOk(state, myIndex, c, idx);
    }
    return false;
}
// Klik na kartu ve hře: zahraj Squaw / použij Bič na jejího majitele a hned pošli, kterou
// kartu – stejně jako Panika/Cat Balou (handlePanicCBClick). Kdyby server napřed otevřel
// okno úniku (Ms. Abigail), výběr karty se odmítne a hráč klikne znovu (adNoHand výběr).
function adBoardPickClick(targetIdx, area, boardIdx) {
    const kind = adBoardPick();
    if (!kind || area === 'hand' || !adBoardPickOk(targetIdx)) return false;
    if (kind === 'whip') {
        socket.emit('ad_use', { cardId: selectedState.adUse.cardId, targetIdx });
    } else {
        const ci = selectedState.cardIndex;
        const up = selectedState.adUp || 0;
        socket.emit('play_special', { attackerIdx: myIndex, targetIdx, cardIdx: ci,
                                      ...(up ? { up, pay: selectedState.adPay || [] } : {}) });
        optimisticRemoveCard(ci);
    }
    setTimeout(() => {
        socket.emit('select_target_card', { attackerIdx: myIndex, targetIdx, area, cardIdx: boardIdx });
    }, 50);
    selectedState = { cardIndex: null, action: null };
    App.blockInput = true;
    renderUI();
    return true;
}

// Bič / Squaw: výběr karty cíle řídí server a ruka se ho netýká (`adNoHand`).
function adNoHandSel() {
    return state?.phase === 'SELECTING_TARGET_CARD' && !!state.pendingSelection?.adNoHand;
}

// Roztříštěná kulka se míří na dvakrát: klik na první cíl (`selectedState.fanning.
// firstIdx`), pak na druhý ve vzdálenosti 1 od něj. Kdo smí být prvním a druhým cílem,
// říká fanningTargets (core/valley.js) – tentýž predikát, kterým se ptá server i bot.
// Vrací 'first' | 'second' | null = jak smí hráč `idx` v tuhle chvíli kliknout.
function _vosFanningRole(idx) {
    if (selectedState.action !== 'FANNING' || selectedState.cardIndex == null) return null;
    if (App.blockInput || state.phase !== 'PLAY' || state.currentPlayerIndex !== myIndex) return null;
    const ts = fanningTargets(state, myIndex);
    const first = selectedState.fanning?.firstIdx;
    if (first == null) return ts.some(t => t.first === idx) ? 'first' : null;
    const t = ts.find(x => x.first === first);
    return t && t.seconds.includes(idx) ? 'second' : null;
}

function _vosFanningClick(idx) {
    const role = _vosFanningRole(idx);
    if (!role) return false;
    const cardIdx = selectedState.cardIndex;
    let first = selectedState.fanning?.firstIdx, second = null;
    if (role === 'first') {
        first = idx;
        const t = fanningTargets(state, myIndex).find(x => x.first === idx);
        // Druhý cíl je povinný, když existuje – počkej na druhý klik.
        if (t && t.seconds.length) {
            selectedState.fanning = { firstIdx: idx };
            renderUI();
            return true;
        }
    } else {
        second = idx;
    }
    socket.emit('play_fanning', { cardIdx, firstIdx: first, secondIdx: second });
    optimisticRemoveCard(cardIdx);
    state.phase = "RESPOND";
    selectedState = { cardIndex: null, action: null };
    App.blockInput = true;
    renderUI();
    return true;
}

// ── Soupeři kolem stolu (vykresleno relativně k mému indexu) ──────────────────
function drawOpponents(ctx) {
    const { anchors, scaleOpp, getTex, getCharTex, isMyDraw, handlePanicCBClick, L } = ctx;

    // Hráč, na kterého hra čeká mimo normální tah (Suzy líže, kontrola, reakce…) → jantarové zvýraznění.
    const _waiting = (typeof waitingStatus === 'function') ? waitingStatus(state) : null;
    const WAIT_TINT = 0xffb84d;
    // Útočník u jediného cíle (RESPOND) – jeho postava se rozsvítí červeně, u Slaba bliká.
    const _attack = attackHighlight();

    const renderMyIndex = myIndex ?? 0;
    // Fistful – Odražená střela / Odstřelovač: obojí se rozehrává z VYBRANÉ karty Bang!
    // v ruce, takže se kontext spočítá jednou pro celý okruh.
    //   _selCard        = právě vybraná karta z ruky (u zelených karet / Doca je null),
    //   _ricoArmed      = smí ta karta letět na vyloženou kartu soupeře (R1: dostřel platí),
    //   _shootAtPlayer  = smí letět na POSTAVU. Odražená střela se do limitu 1× Bang!/tah
    //                     nepočítá (R2), takže karta může být vybraná i s vyčerpaným
    //                     limitem – tehdy svítí jen vyložené karty, postavy ne.
    const _selMe = myIndex != null ? state.players[myIndex] : null;
    const _selCard = (_selMe && selectedState.cardIndex != null) ? _selMe.hand[selectedState.cardIndex] : null;
    // Odstřelovač je nabitý jen tehdy, když ho pravidla pořád nabízejí – stav se mohl
    // mezi nabitím a klikem změnit a server by akci mlčky zahodil.
    const _sniperArmed = !!selectedState.sniper && !!_selCard && selectedState.action === 'SHOOT' &&
        sniperOffer(state, _selMe, myIndex, _selCard);
    // (S připojenou Dvojitou ranou se na vyloženou kartu nestřílí – ta „zasáhnout" nejde.)
    const _ricoArmed = !App.blockInput && !_sniperArmed && selectedState.action === 'SHOOT' &&
        selectedState.aim == null && !!_selCard && ricochetOffer(state, _selMe, myIndex, _selCard);
    // Ozbrojení a nebezpeční: s rozpracovanou platbou (vylepšení Křesadlovky/Rychlopalby)
    // se míří až po zaplacení celé ceny (banner „Zaplať N ⛁").
    const _shootAtPlayer = (!_selCard || bangAtPlayerOk(state, _selMe, myIndex, _selCard)) && adPayDone();
    // Mexicali Kid: zaplaceno → svítí hráči v dostřelu zbraně, klik vystřelí.
    const _adMexPick = !!selectedState.adMex && !App.blockInput && adPayDone() && adMexicaliOk(state, myIndex);
    // Zlatá horečka – Jacky Murieta: zapnuté tlačítko → svítí hráči v dostřelu, klik zaplatí
    // 2 valouny a vystřelí.
    const _jackyPick = !!selectedState.jacky && !App.blockInput && jackyMurietaOk(state, myIndex);
    let oppIdx = 0;
    for (let i = 1; i < state.players.length; i++) {
        let actualIdx = (renderMyIndex + i) % state.players.length;
        let player = state.players[actualIdx];
        let anchor = anchors[oppIdx];
        oppIdx++;
        // Kotva pro tenhle počet soupeřů v tabulce chybí (getOpponentAnchors vrátí []).
        // Ostatní konzumenti kotev mají fallback, tady by `anchor.side` níž hru shodil –
        // radši soupeře nevykreslit než ztuhnout na hnědé obrazovce.
        if (!anchor) continue;
        // Lady Růže z Texasu: hráč právě mění místo – letí jen jeho portrét (playSeatSwap
        // v net/handlers.js), karty se znovu objeví s novým stavem na novém sedadle (bug 75).
        if (App.seatSwapHide && App.seatSwapHide.has(actualIdx)) continue;

        const panicInRange = selectedState.action !== 'Panika!' ||
            computeDistance(state, myIndex, actualIdx) <= 1;
        const isPanicCBActive = ['Panika!', 'Cat Balou'].includes(selectedState.action);
        // Ragtime (DE_STEAL) i zelené Krytý vůz (steal) / Kankán (discard): klik na kartu
        // libovolného živého soupeře bez ohledu na vzdálenost.
        const isDeSteal = selectedState.action === 'DE_STEAL' || selectedState.action === 'GREEN_DISCARD';
        // Server-driven výběr karty (Rvačka): klikatelné jsou karty právě vybíraného cíle.
        const isServerCardSelect = state.phase === 'SELECTING_TARGET_CARD' &&
            state.pendingSelection?.attackerIdx === myIndex &&
            state.pendingSelection?.targetIdx === actualIdx;
        // !App.blockInput: klik na kartu odemyká zvýraznění AŽ nový stav (dorazí po dojezdu
        // animace, viz core/animQueue.js). Do té doby drží stav pořád starý pendingSelection,
        // takže bez tohohle šlo klikat dál – u Rvačky/dělení mezi Vulture Samy se druhý klik
        // (do stále zvýrazněné ruky už vyřízeného hráče) vyhodnotil jako výběr karty DALŠÍHO
        // hráče v pořadí. Stejně to platí pro Paniku/Cat Balou/Ragtime/zelené krádeže.
        // Squaw / Bič (bug V): jen karty ve hře, ruka ne (hlídá _adPickHere u ruky).
        const _adPickHere = !!adBoardPick() && adBoardPickOk(actualIdx);
        const canTargetThisPlayer = !App.blockInput && (
            (isPanicCBActive && panicInRange && isInPlay(player)) ||      // i Duch (Údolí stínů)
            (isDeSteal && isInPlay(player)) || isServerCardSelect || _adPickHere || gearCardPickOk(actualIdx));
        // Fistful – Odražená střela: klikatelné jsou VYLOŽENÉ karty kteréhokoli soupeře
        // (vzdálenost nehraje roli, FAQ Q15).
        const isRicochetTarget = _ricoArmed && ricochetTargetOk(state, myIndex, actualIdx);
        // Dodge City – Vera Custer: kopírovanou postavu si vybírá klikem na hráče
        // u stolu (dřív k tomu bylo vlastní okno, do kterého se v osmi hráčích
        // nevešlo sedm portrétů vedle sebe – bug 27). Seznam postav posílá server
        // (pendingVeraCopy.choices), ať se klient s pravidly nerozejde.
        const isVeraPick = state.phase === 'VERA_COPY' && !App.blockInput &&
            state.pendingVeraCopy?.playerIdx === myIndex;
        const veraValid = isVeraPick &&
            (state.pendingVeraCopy.choices || []).includes(player.character);
        // Fistful – Pokrevní bratři: na začátku svého tahu smí hráč darovat 1 život
        // zraněnému spoluhráči. Cíl se vybírá klikem na jeho postavu; seznam platných
        // cílů posílá server (pendingBlood.targets), ať se klient s pravidly nerozejde.
        const isBloodMine = state.phase === 'BLOOD_BROTHERS' && !App.blockInput &&
            state.pendingBlood?.playerIdx === myIndex;
        const bloodValid = isBloodMine && (state.pendingBlood.targets || []).includes(actualIdx);
        // Zlatá horečka – Panák: „hráč dle tvé volby (i ty) si doplní 1 život." Cíl se
        // vybírá klikem na postavu; seznam platných cílů posílá server (pendingGearTarget
        // .targets), ať se klient s pravidly nerozejde. Sebe si hráč vybere klikem na
        // vlastní postavu (gearSelfPick v drawMyArea, bug 74).
        // (Láhev / Komplic jako Panika! a Cat Balou se klikají rovnou na kartu – gearCardPick.)
        const isGearTargetMine = state.phase === 'GEAR_TARGET' && !App.blockInput &&
            state.pendingGearTarget?.playerIdx === myIndex && !gearCardPick();
        const gearTargetValid = isGearTargetMine &&
            (state.pendingGearTarget.targets || []).includes(actualIdx);
        // Divoký západ – Flint Westwood: nabitá schopnost čeká na klik na postavu soupeře
        // (dostřel neplatí – karta o vzdálenosti nemluví). Cíl musí mít aspoň 1 kartu.
        const isFlintPick = !!selectedState.flint && selectedState.flint.targetIdx == null &&
            !App.blockInput && state.phase === 'PLAY' && state.currentPlayerIndex === myIndex;
        const flintValid = isFlintPick && isInPlay(player) && (player.hand || []).length > 0;
        // Divoký západ – Lee Van Kliff: karta BANG! je zaplacená, teď se vybírá CÍL
        // opakovaného efektu (FAQ Q13 – smí být jiný než původní). Co je platný cíl,
        // říká lvkTargetOk – tentýž predikát, jakým se ptá server i bot.
        const isLvkPick = !!selectedState.lvk && selectedState.lvk.cardId != null &&
            !App.blockInput && state.phase === 'PLAY' && state.currentPlayerIndex === myIndex;
        const lvkValid = isLvkPick && lvkTargetOk(state, _selMe, myIndex, actualIdx);
        // Divoký západ – Zuřivá Doroty: druh karty už je vybraný v mřížce
        // (renderDorothyOverlay), teď se kliká na postavu PORUČENÉHO. Komu to jde
        // poručit, spočítal `dorothyOffer` – tentýž predikát, kterým se ptá server.
        const isDorothyPick = !!selectedState.dorothy?.cardName && !App.blockInput &&
            state.phase === 'PLAY' && state.currentPlayerIndex === myIndex;
        const dorothyPickValid = isDorothyPick &&
            (selectedState.dorothy.players || []).includes(actualIdx);
        // …a druhé kliknutí: CÍL poručené karty (R5). Seznam legálních cílů počítá server
        // z pozice PORUČENÉHO (FAQ Q05) a posílá ho v `pendingDorothy.targets`.
        const isDorothyAim = state.phase === 'DOROTHY_TARGET' && !App.blockInput &&
            state.pendingDorothy?.playerIdx === myIndex;
        const dorothyAimValid = isDorothyAim &&
            (state.pendingDorothy.targets || []).includes(actualIdx);
        // Pat Brennan (Dodge City): ve své fázi lízání smí místo balíčku vzít 1 kartu ze
        // stolu libovolného hráče do ruky (klik na kartu na stole soupeře).
        // !App.blockInput: jakmile Pat kliknutím vezme kartu (nastaví blockInput), zvýraznění
        // i klikatelnost karet na stole HNED zmizí (nečekej na room_update na konci animace) –
        // jinak jde na ně klikat znovu a spustit „falešnou" animaci karty, co nedoletí do ruky.
        const isPatDraw = isMyDraw && !App.blockInput && (state.drawPhaseState?.options || []).includes('board') &&
            state.drawPhaseState?.cardsDrawn === 0 && isInPlay(player);

        let isCurrent = state.currentPlayerIndex === actualIdx;
        // Na víc hráčů naráz se čeká jen u kolečka voleb Údolí stínů – svítí všichni z nich.
        const _wst = (typeof waitingStatusFor === 'function') ? waitingStatusFor(state, actualIdx)
                   : (_waiting && _waiting.idx === actualIdx ? _waiting : null);
        const isWaiting = !!_wst && actualIdx !== state.currentPlayerIndex;
        const isClausTarget = clausTargetIdx() === actualIdx;
        const cardW = 325 * scaleOpp;
        const cardH = 500 * scaleOpp;
        const gap = L.oppGap;

        // Dráha životů: nad 5 životů (Big Spencer, Gary Looter) se v ose pohybu portrétu
        // vyloží druhá karta a dvojice se chová jako jedna dráha o 10 slotech. Kompaktní
        // sloupec (mobil) zůstává jednokartový a přebytek ukáže číslem (R11).
        const livesT = livesTrack(player.maxHealth, scaleOpp, anchor.side === 'compact' ? 1 : 2);
        const bulletH = livesT.step;
        const healthSlot = livesSlot(livesT, player.health);

        let allBoardCards = [];
        if (player.weapon && player.weapon.id !== -1) allBoardCards.push(player.weapon);
        if (player.board) allBoardCards.push(...player.board);

        // Fallback je RUB, ne 'role_001' (bandita): roli chvíli neznáme (stav ji do konce
        // cinematiky vyřazení schovává – viz redactState), a nakreslit místo ní banditu
        // znamená ukázat lež, kterou pak příchozí stav „opraví" na jinou kartu.
        const deadRoleMap = { 'Sheriff': 'role_000', 'Outlaw': 'role_001', 'Renegade': 'role_002', 'Deputy': 'role_003' };
        // Duch (Město duchů) má roli odkrytou od svého vyřazení – i když si během svého
        // tahu naléčí životy, karta role mu ze stolu zmizet nesmí (`_ghost` proto zůstává
        // „mrtvý" pro slot role; cílení a interakci řeší `isDead && !player._ghost` níž).
        // Stín (Stínoví pistolníci) je na tom stejně: roli má odkrytou, na svůj tah hraje.
        const isDead = player.health <= 0 || !!player._ghost || !!player._shadow;
        // Cinematika vyřazení (core/deathAnim.js): dokud hráč klesá na nulu a odhazuje
        // karty, kreslí se jeho místo pořád ještě BEZ karty role – ta se odhaluje až
        // nakonec. Ve fázi 'settled' je slot role rezervovaný (postava se k němu posune),
        // ale karta se nekreslí: zrovna letí doprostřed obrazovky a teprve doletí sem.
        const _deathStage = App.deathSeq[actualIdx] || null;
        // Hra pro 3 (Město duchů): karta role leží lícem nahoru u každého od začátku hry –
        // je to týž slot, jaký dostane vyřazený hráč (MUSÍ zrcadlit getBoardCardPos
        // v positions.js, jinak by animace mířily o kartu vedle).
        const _roleSlot = !!state.mode3p || (isDead && !deathCardsStillShown(actualIdx));
        // Divoký západ – Greygory Deck: dvojice líznutých postav leží vedle jeho karty
        // a vidí ji celý stůl (schopnost je veřejná). Zabírá slot v pásu vyložených karet,
        // proto se přidává na KONEC – indexy skutečných karet se tím nehnou a animace
        // (positions.js) míří pořád na totéž místo. Nese ji i Vera Custer, když Greygoryho
        // kopíruje, takže se ptáme rovnou na pole hráče.
        // V okruhu (desktop) leží dvojice vedle portrétu, ne v pásu – kreslí ji
        // drawGreygoryPair na konci téhle větve. Slot v pásu si bere jen kompaktní
        // profil (mobil), kde na geometrii vedle portrétu není místo.
        const _greyCards = greyDetached(L) ? [] : (player._greygoryChars || []).map((n, k) => ({
            _pseudo: true, _tex: getCharTex(n), _zoomKey: 'greygory:' + actualIdx + ':' + k
        }));
        // Zlatá horečka: koupené vybavení leží před hráčem („pokládejte viditelně před
        // sebe"), ale je to VLASTNÍ pole vedle `board` – Panika, Cat Balou ani Pat Brennan
        // na něj nesmí (rozhodnutí R3). V pásu proto sedí až ZA skutečnými kartami:
        // indexy karet na stole se tím nehnou a klikací větve výš se ho netýkají.
        const _gearCards = (player.gear || []).map((g, k) => ({
            _pseudo: true, _gear: k, _tex: gearTexKey(g), _zoomKey: 'gear:' + actualIdx + ':' + g.id,
            _gearHide: 'gear:' + g.id,
        }));
        const displayCards = (_roleSlot
            ? [{ _isRole: true, _pseudo: true, _zoomKey: 'role:' + actualIdx,
                 _tex: roleTexFor(player, deadRoleMap[player.role] || 'role_card_back') }, ...allBoardCards]
            : [...allBoardCards]).concat(_greyCards, _gearCards);

        const numBluePrimary = Math.min(displayCards.length, L.oppBoardPerRow);
        // Pás vyložených karet – MUSÍ zrcadlit getBoardCardPos v positions.js. Řady jsou
        // zastropované (rostou k balíčkům uprostřed stolu), přeplněná řada se místo další
        // řady jen zhustí. `row` = napříč řadami (dovnitř stolu), `col` = podél řady.
        const oppBand = boardBand(displayCards.length, L.oppBoardRows, L.oppBoardPerRow, cardW, gap);

        // oppHandHideCount: dočasně skryté karty v ruce soupeře, které k němu právě LETÍ
        // (Kit Carlson – vybraná karta). Objeví se v ruce teprve po dosednutí animace,
        // ne hned s room_update. Klíč = reálný index hráče.
        //   handFan = kolik karet ruka NAKONEC bude (vějíř se rozestupem počítá z tohoto),
        //   handLen = kolik se jich právě kreslí (skryté jsou vždy ty poslední).
        // Bez odděleného handFan mířily letící karty na sloty finálního vějíře, zatímco se
        // ruka kreslila po starém – dosedaly namačkané na sebe a srovnaly se až s příchodem
        // stavu (nejvíc vidět u Vulture Sama, kterému přiletí celá ruka mrtvého naráz).
        const handFan = player.hand.length;
        const handLen = Math.max(0, handFan - (App.oppHandHideCount?.[actualIdx] || 0));

        // Údolí stínů – karta Duch se vykládá právě před VYŘAZENÉHO hráče, takže jeho
        // portrét musí jít kliknout i jako mrtvý.
        const _duchTarget = (selectedState.action === 'Duch' && !!_selCard &&
            vosPlaceTargetOk(state, actualIdx, _selCard)) ||
            // …a Vagon duchů (Velká vlaková loupež) vrací do hry i vyřazeného.
            gtrAimRole(actualIdx);
        const addCharInteraction = (sprite) => {
            // Duch (Město duchů, High Noon) je na svůj tah zpátky ve hře – kreslí se
            // jako hráč na tahu a dá se na něj cílit, i když má 0 životů. Duch z Údolí
            // stínů ve hře sedí natrvalo (isInPlay).
            if (isDead && !isInPlay(player) && !_duchTarget) {
                sprite.setInteractive({ useHandCursor: false });
                return;
            }

            const isShoot = selectedState.action === 'SHOOT';
            // Velká vlaková loupež – Vězeňský vůz: na jeho majitele nejde Duel.
            const isDuel = selectedState.action === 'Duel' && !gtrPrisonerShield(state, actualIdx, myIndex);
            // …a Soukromý vůz: na majitele s prázdnou rukou nejde karta BANG! z ruky (server
            // se ptá v playBang a u Odstřelovače – sniperTargetOk; zelené karty ani Doc
            // Holyday kartou BANG! nejsou, ty ho neruší).
            const _gtrPrivHere = isShoot && selectedState.cardIndex != null && selectedState.greenCardId == null &&
                !selectedState.doc && _selCard?.effect !== 'GTR_KNIFE_REVOLVER' &&
                gtrPrivateShield(state, myIndex, actualIdx);
            const _canHitHere = !_gtrPrivHere && computeCanHit(state, myIndex, actualIdx, selectedState.reach,
                selectedState.doc ? { noBell: true } : null);   // Zvonice platí jen na karty
            const isJail = selectedState.action === 'Vězení';
            // Údolí stínů – Chřestýš / Odměna: před libovolného hráče (i šerifa), jen ne
            // dvakrát stejné jméno. Jediný zdroj pravdy je vosPlaceTargetOk (core/valley.js).
            const isPlace = (selectedState.action === 'Chřestýš' || selectedState.action === 'Odměna' ||
                             selectedState.action === 'Duch') && !!_selCard;
            const placeOk = isPlace && vosPlaceTargetOk(state, actualIdx, _selCard);
            // Dodge City „odhoď další kartu" – volba cíle PŘED zaplacením: Tequila (DE_HEAL)
            // léčí zvoleného hráče, Springfield (DE_BANG) na něj vystřelí bang-efekt.
            const deMode =
                selectedState.action === 'DE_BANG' ? 'bang' :
                selectedState.action === 'DE_HEAL' ? 'heal' : null;
            const deValid = !deMode ? false : (deMode === 'bang'
                ? player.health > 0
                : (canHeal(player)));   // duch (Město duchů) se léčit smí
            // Ozbrojení a nebezpeční – Mexicali Kid (zaplaceno, cíl v dostřelu zbraně).
            const adMexTarget = _adMexPick && adQuickTargets(state, myIndex, true).includes(actualIdx);
            // Zlatá horečka – Jacky Murieta: výstřel za 2 valouny (cíl v dostřelu zbraně).
            const jackyTarget = _jackyPick && jackyTargets(state, myIndex).includes(actualIdx);
            // Fáze A3: Šíp, Squaw, Paklíč, Bič a Frankie Canton (cíl bez vzdálenosti).
            const adAimHere = adAimRole(actualIdx);
            const canActuallyTarget = (
                adMexTarget || jackyTarget || adAimHere ||
                (isShoot && _shootAtPlayer && _canHitHere) ||
                isDuel ||
                (isJail && player.role !== "Sheriff" && !(player.board||[]).some(c => c.type === "Vězení")) ||
                placeOk ||
                (deMode && deValid)
            );
            // Jediné setInteractive s korektním kurzorem (opakované volání by kurzor nepřepsalo).
            sprite.setInteractive({ useHandCursor: canActuallyTarget });
            sprite._zoomKey = 'char:' + actualIdx;   // stabilní klíč zoomu (přežije překreslení)

            if (adMexTarget || adAimHere) {
                    // Zlatě = koho vyjme Sgt. Blaze.
                    sprite.setTint(App.gtrBlazeExempt === actualIdx ? 0xffd27a : 0x88ff88);
                } else if (adQuickPicked(actualIdx) && selectedState.action === 'Šíp') {
                    sprite.setTint(0xffd27a);   // Šíp: už zvolený cíl
                } else if (isShoot) {
                    const canShoot = _shootAtPlayer && _canHitHere;
                    // Rychlopalba: už zvolený cíl svítí zlatě.
                    sprite.setTint(adQuickPicked(actualIdx) ? 0xffd27a : (canShoot ? 0x88ff88 : 0xff6666));
                } else if (selectedState.action === 'Duel') {
                    sprite.setTint(isDuel ? 0x88ff88 : 0xff6666);
                } else if (isJail) {
                    const alreadyJailed = (player.board || []).some(c => c.type === "Vězení");
                    const isSheriff = player.role === "Sheriff";
                    sprite.setTint((!alreadyJailed && !isSheriff) ? 0x88ff88 : 0xff6666);
                } else if (isPlace) {
                    sprite.setTint(placeOk ? 0x88ff88 : 0xff6666);
                } else if (isCurrent) {
                    sprite.setTint(0x88ff88);
                } else if (isWaiting) {
                    sprite.setTint(WAIT_TINT);
                }

            sprite.on('pointerdown', () => {
                // Ozbrojení a nebezpeční – fáze A3 (Šíp, Squaw, Paklíč, Bič, Frankie).
                if (adAimHere) { adAimClick(actualIdx); return; }
                // Ozbrojení a nebezpeční – Mexicali Kid: výstřel za zaplacené 2 ⛁.
                if (adMexTarget) {
                    if (App.blockInput) return;
                    socket.emit('ad_mexicali', { targetIdx: actualIdx, pay: selectedState.adPay || [] });
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                    return;
                }
                if (jackyTarget) {
                    if (App.blockInput) return;
                    socket.emit('jacky_murieta', { targetIdx: actualIdx });
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                    return;
                }
                if (selectedState.action === 'SHOOT' && (selectedState.cardIndex !== null || selectedState.greenCardId != null || selectedState.doc)) {
                    if (_shootAtPlayer && _canHitHere) {
                        if (_sniperArmed) {
                            // Fistful – Odstřelovač: cíl je zvolený, druhou kartu Bang!
                            // (cenu) vybere hráč ve fázi DISCARD_ANOTHER.
                            socket.emit('sniper_choose', { cardIdx: selectedState.cardIndex, targetIdx: actualIdx });
                        } else if (selectedState.doc) {
                            // Doc Holyday: 2 odhozené karty + cíl → bang-efekt.
                            socket.emit('doc_holyday', { cardIndices: selectedState.doc.staged, targetIdx: actualIdx });
                        } else if (selectedState.greenCardId != null) {
                            // Aktivace zelené bang-efekt karty ze stolu (Pepperbox/Nůž/…).
                            socket.emit('activate_green_card', { playerIdx: myIndex, cardId: selectedState.greenCardId,
                                target: { targetIdx: actualIdx, ...(selectedState.gtrExtra || {}) } });
                        } else if (adQuickClick(actualIdx)) {
                            // Rychlopalba: čeká se na další cíl – výstřel ještě neodchází.
                            renderUI();
                            return;
                        } else {
                            emitPlayBang(actualIdx, selectedState.cardIndex);
                        }
                        // Odstřelovač jde nejdřív na výběr druhé karty (DISCARD_ANOTHER),
                        // ne rovnou do obrany – fázi si tedy dopředu nepřepisuj.
                        if (!_sniperArmed) state.phase = "RESPOND";
                        selectedState = { cardIndex: null, action: null };
                        App.blockInput = true;
                        renderUI();
                    } else {
                        sprite.setTint(0xff2222);
                        gameScene.time.delayedCall(300, () => renderUI());
                    }
                    return;
                }
                if (isPlace && selectedState.cardIndex !== null) {
                    if (!placeOk || App.blockInput) {
                        sprite.setTint(0xff2222);
                        gameScene.time.delayedCall(300, () => renderUI());
                        return;
                    }
                    const capturedIdx = selectedState.cardIndex;
                    socket.emit('play_special', { attackerIdx: myIndex, targetIdx: actualIdx, cardIdx: capturedIdx });
                    optimisticRemoveCard(capturedIdx);
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                    return;
                }
                if (['Duel', 'Vězení'].includes(selectedState.action) && selectedState.cardIndex !== null) {
                    if (selectedState.action === 'Duel' && !isDuel) {   // Vězeňský vůz
                        sprite.setTint(0xff2222);
                        gameScene.time.delayedCall(300, () => renderUI());
                        return;
                    }
                    if (selectedState.action === 'Vězení') {
                        const alreadyJailed = (player.board || []).some(c => c.type === "Vězení");
                        if (player.role === "Sheriff" || alreadyJailed) {
                            sprite.setTint(0xff2222);
                            gameScene.time.delayedCall(300, () => renderUI());
                            return;
                        }
                    }
                    const capturedIdx = selectedState.cardIndex;
                    socket.emit('play_special', { attackerIdx: myIndex, targetIdx: actualIdx, cardIdx: capturedIdx });
                    optimisticRemoveCard(capturedIdx);
                    if (selectedState.action === 'Duel') state.phase = "RESPOND";
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                }
            });

            sprite.on('pointerover', () => {
                startCardZoom(getCharTex(player.character), 'char:' + actualIdx);
                if (selectedState.action === 'SHOOT') {
                    sprite.setTint((_shootAtPlayer && _canHitHere) ? 0x00ff00 : 0xff0000);
                    sprite.setScale(scaleOpp * 1.1);
                } else if (selectedState.action === 'Duel') {
                    sprite.setTint(isDuel ? 0x00ff00 : 0xff0000);
                    sprite.setScale(scaleOpp * 1.1);
                } else if (selectedState.action === 'Vězení') {
                    const alreadyJailed = (player.board || []).some(c => c.type === "Vězení");
                    const isSheriff = player.role === "Sheriff";
                    sprite.setTint((!alreadyJailed && !isSheriff) ? 0x00ff00 : 0xff0000);
                    sprite.setScale(scaleOpp * 1.1);
                } else if (isPlace) {
                    sprite.setTint(placeOk ? 0x00ff00 : 0xff0000);
                    sprite.setScale(scaleOpp * 1.1);
                } else if (!['SHOOT','Duel','Vězení'].includes(selectedState.action)) {
                    if (isCurrent) sprite.setTint(0xaaffaa);
                }
            });

            sprite.on('pointerout', () => {
                scheduleZoomFade();
                sprite.setScale(scaleOpp);
                if (selectedState.action === 'SHOOT') sprite.setTint((_shootAtPlayer && _canHitHere) ? 0x88ff88 : 0xff6666);
                else if (selectedState.action === 'Duel') sprite.setTint(isDuel ? 0x88ff88 : 0xff6666);
                else if (selectedState.action === 'Vězení') {
                    const aj = (player.board || []).some(c => c.type === "Vězení");
                    sprite.setTint((!aj && player.role !== "Sheriff") ? 0x88ff88 : 0xff6666);
                } else if (isPlace) sprite.setTint(placeOk ? 0x88ff88 : 0xff6666);
                else if (adMexTarget || adAimHere) sprite.setTint(App.gtrBlazeExempt === actualIdx ? 0xffd27a : 0x88ff88);
                else if (isCurrent) sprite.setTint(0x88ff88);
                else if (isWaiting) sprite.setTint(WAIT_TINT);
                else sprite.clearTint();
            });

            // Fistful – Pokrevní bratři: klik na zraněného spoluhráče mu daruje 1 život.
            // Stejný vzor jako u „odhoď další kartu" níž – vlastní blok, aby se nemíchal
            // s cílením karet (ve fázi BLOOD_BROTHERS se stejně žádná karta hrát nedá).
            if (isBloodMine) {
                sprite.setInteractive({ useHandCursor: bloodValid });
                sprite.setTint(bloodValid ? 0x88ff88 : 0xff6666);
                sprite.on('pointerover', () => { if (bloodValid) { sprite.setTint(0x00ff00); sprite.setScale(scaleOpp * 1.1); } });
                sprite.on('pointerout', () => { sprite.setScale(scaleOpp); sprite.setTint(bloodValid ? 0x88ff88 : 0xff6666); });
                sprite.on('pointerdown', () => {
                    if (!bloodValid || App.blockInput) return;
                    socket.emit('blood_brothers', { targetIdx: actualIdx });
                    App.blockInput = true;
                    renderUI();
                });
            }

            // Zlatá horečka – Panák: klik na hráče mu doplní 1 život. Stejný vzor jako
            // Pokrevní bratři – vlastní blok, ať se nemíchá s cílením karet (ve fázi
            // GEAR_TARGET se stejně žádná karta zahrát nedá).
            if (isGearTargetMine) {
                sprite.setInteractive({ useHandCursor: gearTargetValid });
                sprite.setTint(gearTargetValid ? 0x88ff88 : 0xff6666);
                sprite.on('pointerover', () => { if (gearTargetValid) { sprite.setTint(0x00ff00); sprite.setScale(scaleOpp * 1.1); } });
                sprite.on('pointerout', () => { sprite.setScale(scaleOpp); sprite.setTint(gearTargetValid ? 0x88ff88 : 0xff6666); });
                sprite.on('pointerdown', () => {
                    if (!gearTargetValid || App.blockInput) return;
                    socket.emit('gear_target', { targetIdx: actualIdx });
                    App.blockInput = true;
                    renderUI();
                });
            }

            // Dodge City – Vera Custer: klik na hráče = jeho postavu tenhle tah kopíruju.
            // Zvýrazňuje se stejnou řečí jako cíl výstřelu, takže je vidět, kdo přichází
            // v úvahu (druhá Vera ani vyřazený hráč mezi volbami nejsou).
            if (isVeraPick) {
                sprite.setInteractive({ useHandCursor: veraValid });
                sprite.setTint(veraValid ? 0x88ff88 : 0xff6666);
                sprite.on('pointerover', () => { if (veraValid) { sprite.setTint(0x00ff00); sprite.setScale(scaleOpp * 1.1); } });
                sprite.on('pointerout', () => { sprite.setScale(scaleOpp); sprite.setTint(veraValid ? 0x88ff88 : 0xff6666); });
                sprite.on('pointerdown', () => {
                    if (!veraValid || App.blockInput) return;
                    socket.emit('vera_copy', { charName: player.character });
                    App.blockInput = true;
                    renderUI();
                });
            }

            // Divoký západ – Lee Van Kliff: klik na postavu = na koho míří opakovaný
            // efekt. Kartu (u Paniky/Cat Balou/Ragtime) pak vybírá server-driven fáze.
            if (isLvkPick) {
                sprite.setInteractive({ useHandCursor: lvkValid });
                sprite.setTint(lvkValid ? 0x88ff88 : 0xff6666);
                sprite.on('pointerover', () => { if (lvkValid) { sprite.setTint(0x00ff00); sprite.setScale(scaleOpp * 1.1); } });
                sprite.on('pointerout', () => { sprite.setScale(scaleOpp); sprite.setTint(lvkValid ? 0x88ff88 : 0xff6666); });
                sprite.on('pointerdown', () => {
                    if (!lvkValid || App.blockInput) return;
                    socket.emit('lee_van_kliff', { cardId: selectedState.lvk.cardId, targetIdx: actualIdx });
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                });
            }

            // Údolí stínů – Roztříštěná kulka: první cíl (v dostřelu), pak druhý ve
            // vzdálenosti 1 od něj. Vybraný první cíl svítí zlatě, dokud se nevybere druhý.
            if (selectedState.action === 'FANNING' && selectedState.cardIndex != null) {
                const fanRole = _vosFanningRole(actualIdx);
                const isFirst = selectedState.fanning?.firstIdx === actualIdx;
                const baseTint = isFirst ? 0xffd24d : (fanRole ? 0x88ff88 : 0xff6666);
                sprite.setInteractive({ useHandCursor: !!fanRole });
                sprite.setTint(baseTint);
                sprite.on('pointerover', () => { if (fanRole) { sprite.setTint(0x00ff00); sprite.setScale(scaleOpp * 1.1); } });
                sprite.on('pointerout', () => { sprite.setScale(scaleOpp); sprite.setTint(baseTint); });
                sprite.on('pointerdown', () => { _vosFanningClick(actualIdx); });
            }

            // Údolí stínů – Evelyn Shebang: nabitý výstřel místo karty → klik na hráče ve
            // vzdálenosti 1 (evelynTargets – stejný seznam, jakým se ptá server i bot).
            if (selectedState.evelyn && typeof evelynOffer === 'function' && evelynOffer(state, myIndex)) {
                const evValid = !App.blockInput && evelynTargets(state, myIndex).includes(actualIdx);
                sprite.setInteractive({ useHandCursor: evValid });
                sprite.setTint(evValid ? 0x88ff88 : 0xff6666);
                sprite.on('pointerover', () => { if (evValid) { sprite.setTint(0x00ff00); sprite.setScale(scaleOpp * 1.1); } });
                sprite.on('pointerout', () => { sprite.setScale(scaleOpp); sprite.setTint(evValid ? 0x88ff88 : 0xff6666); });
                sprite.on('pointerdown', () => {
                    if (!evValid || App.blockInput) return;
                    socket.emit('draw_card', { source: 'evelyn', sourceIdx: actualIdx });
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                });
            }

            // Divoký západ – Flint Westwood: klik na postavu vybere, s kým se mění.
            // Karta z vlastní ruky se vybírá až potom (viz decideCardClick).
            if (isFlintPick) {
                sprite.setInteractive({ useHandCursor: flintValid });
                sprite.setTint(flintValid ? 0x88ff88 : 0xff6666);
                sprite.on('pointerover', () => { if (flintValid) { sprite.setTint(0x00ff00); sprite.setScale(scaleOpp * 1.1); } });
                sprite.on('pointerout', () => { sprite.setScale(scaleOpp); sprite.setTint(flintValid ? 0x88ff88 : 0xff6666); });
                sprite.on('pointerdown', () => {
                    if (!flintValid || App.blockInput) return;
                    selectedState.flint = { targetIdx: actualIdx };
                    renderUI();
                });
            }

            // Divoký západ – Zuřivá Doroty: klik na postavu = komu poručím jmenovanou
            // kartu. Jestli ji doopravdy má, se člověk dozví až teď (jinak ukáže ruku).
            if (isDorothyPick) {
                sprite.setInteractive({ useHandCursor: dorothyPickValid });
                sprite.setTint(dorothyPickValid ? 0x88ff88 : 0xff6666);
                sprite.on('pointerover', () => { if (dorothyPickValid) { sprite.setTint(0x00ff00); sprite.setScale(scaleOpp * 1.1); } });
                sprite.on('pointerout', () => { sprite.setScale(scaleOpp); sprite.setTint(dorothyPickValid ? 0x88ff88 : 0xff6666); });
                sprite.on('pointerdown', () => {
                    if (!dorothyPickValid || App.blockInput) return;
                    socket.emit('dorothy_command', { cardName: selectedState.dorothy.cardName, targetIdx: actualIdx });
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                });
            }

            // …a klik na CÍL poručené karty (fáze DOROTHY_TARGET).
            if (isDorothyAim) {
                sprite.setInteractive({ useHandCursor: dorothyAimValid });
                sprite.setTint(dorothyAimValid ? 0x88ff88 : 0xff6666);
                sprite.on('pointerover', () => { if (dorothyAimValid) { sprite.setTint(0x00ff00); sprite.setScale(scaleOpp * 1.1); } });
                sprite.on('pointerout', () => { sprite.setScale(scaleOpp); sprite.setTint(dorothyAimValid ? 0x88ff88 : 0xff6666); });
                sprite.on('pointerdown', () => {
                    if (!dorothyAimValid || App.blockInput) return;
                    socket.emit('dorothy_target', { targetIdx: actualIdx });
                    App.blockInput = true;
                    renderUI();
                });
            }

            // Klik na cíl efektu „odhoď další kartu" (Tequila léčí / Springfield bang).
            // (Ragtime = klik na kartu soupeře, viz handlePanicCBClick.) Kurzor už řeší
            // canActuallyTarget výše – tady jen tint + interakce.
            if (deMode) {
                sprite.setTint(deValid ? 0x88ff88 : 0xff6666);
                sprite.on('pointerover', () => { if (deValid) { sprite.setTint(0x00ff00); sprite.setScale(scaleOpp * 1.1); } });
                sprite.on('pointerout', () => { sprite.setScale(scaleOpp); sprite.setTint(deValid ? 0x88ff88 : 0xff6666); });
                sprite.on('pointerdown', () => {
                    if (!deValid) return;
                    socket.emit('discard_extra_choose', { cardIdx: selectedState.cardIndex, targetIdx: actualIdx });
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                });
            }
        };

        const drawBoardCard = (x, y, card, angle, bIdx) => {
            // Karta právě ukradená Panikou/Cat Balou: po dobu letu ji nekresli (slot
            // ale zůstává obsazený – jiné karty se neposunou), objeví se zpět po doletu.
            // Stejnou cestou mizí i karty odlétající při smrti – jedna po druhé.
            if (!card._pseudo && App.stealHideIds.has(card.id)) return;
            // Zlatá horečka: vybavení zrovna letí pod balíček vybavení (vyřazení, odchod
            // ducha / stínu) – vlastní klíč, ID vybavení s hracími kartami nesdílí.
            if (card._gearHide && App.stealHideIds.has(card._gearHide)) return;
            // Karta role letí zrovna doprostřed obrazovky (odhalení) – slot drž prázdný.
            if (card._isRole && _deathStage === 'settled') return;
            // Divoký západ – Hřbitov / Helena Zontero: karta role zrovna letí doprostřed
            // stolu na zamíchání (roles_reshuffle, net/handlers.js). Slot zůstává
            // rezervovaný, karta se v něm nekreslí – jinak by byla vidět dvakrát.
            if (card._isRole && App.roleShuffleHide.has(actualIdx)) return;
            const tex = card._pseudo ? card._tex : getTex(card.id);
            let bCard = gameScene.add.image(x, y, tex).setScale(scaleOpp).setAngle(angle);

            // Vybavení (Zlatá horečka) je pseudo-karta, takže ho běžné cílení míjí – ručičku
            // dostane jen tehdy, když je nabité „donutit odhodit" (viz níž).
            const _gearForceHere = card._gear != null && !!selectedState.gearForce &&
                gearForceOk(state, myIndex, actualIdx, card._gear);
            // Velká vlaková loupež – Výhybka: cizí karta, za kterou měním svou (view/train.js).
            const _gtrRole = card._pseudo ? null : gtrTableRole(actualIdx, card, 'board');
            bCard.setInteractive({ useHandCursor: ((canTargetThisPlayer || isPatDraw || isRicochetTarget || !!_gtrRole) && !card._pseudo) || _gearForceHere });
            // Zvětšit jde i karta role (vyřazený hráč / hra pro 3) – text na ní je vysázený
            // drobně a v herní velikosti se nedá přečíst. Klik na ni nikdy nejde (kurzor
            // zůstává šipkou), klíč zoomu je stejný jako u mojí role v drawMyArea.
            const zoomKey = card._pseudo ? card._zoomKey : card.id;
            bCard._zoomKey = zoomKey;
            bCard.on('pointerover', () => startCardZoom(tex, zoomKey));
            bCard.on('pointerout', scheduleZoomFade);

            // Zlatá horečka: nabité „donutit odhodit vybavení" (cena karty + 1) čeká na klik
            // na CIZÍ kartu vybavení. Vlastník se nebrání, takže je to jeden krok bez fáze.
            if (card._gear != null && selectedState.gearForce) {
                bCard.setTint(_gearForceHere ? 0x88ff88 : 0xff6666);
                bCard.on('pointerdown', () => {
                    if (!_gearForceHere || App.blockInput) return;
                    socket.emit('gear_force_discard', { targetIdx: actualIdx, gearIdx: card._gear });
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                });
            }

            // Ozbrojení a nebezpeční – Frankie Canton: klik na Nebezpečnou kartu soupeře
            // = vezmi z ní 1 žeton (karta na posledním žetonu odejde).
            if (_gtrRole) {
                bCard.setTint(_gtrRole.tint);
                bCard.on('pointerdown', () => { if (!App.blockInput) _gtrRole.onClick(); });
            } else if (!card._pseudo && card.dangerous && adFrankieCardOk(actualIdx, card.id)) {
                bCard.setTint(0x88ff88);
                if (bCard.input) bCard.input.cursor = 'pointer';
                bCard.on('pointerdown', () => adFrankieTake(actualIdx, card.id));
            } else if (canTargetThisPlayer && !card._pseudo) {
                bCard.setTint(0xffff44);
                bCard.on('pointerdown', () => {
                    const realBIdx = bIdx - (_roleSlot ? 1 : 0);
                    const hasWeapon = player.weapon && player.weapon.id !== -1;
                    const isWeapon = hasWeapon && realBIdx === 0;
                    const boardIdx = isWeapon ? null : (hasWeapon ? realBIdx - 1 : realBIdx);
                    handlePanicCBClick(actualIdx, isWeapon ? 'weapon' : 'board', boardIdx);
                });
            } else if (isPatDraw && !card._pseudo) {
                // Pat Brennan: klik na kartu ze stolu soupeře = vezmi si ji (konec lízání).
                bCard.setTint(0xffff44);
                bCard.on('pointerdown', () => {
                    const realBIdx = bIdx - (_roleSlot ? 1 : 0);
                    const hasWeapon = player.weapon && player.weapon.id !== -1;
                    const isWeapon = hasWeapon && realBIdx === 0;
                    const boardIdx = isWeapon ? null : (hasWeapon ? realBIdx - 1 : realBIdx);
                    socket.emit('draw_card', { source: 'board', sourceIdx: actualIdx, area: isWeapon ? 'weapon' : 'board', cardIdx: boardIdx });
                    App.blockInput = true;
                    renderUI();
                });
            } else if (isRicochetTarget && !card._pseudo) {
                // Fistful – Odražená střela: klik na vyloženou kartu = vystřel na NI.
                // Terč se od žluté krádeže odlišuje červenou (je to útok, ne braní karty).
                bCard.setTint(RICOCHET_TINT);
                bCard.on('pointerover', () => bCard.setTint(0xff5555));
                bCard.on('pointerout', () => bCard.setTint(RICOCHET_TINT));
                bCard.on('pointerdown', () => {
                    const realBIdx = bIdx - (_roleSlot ? 1 : 0);
                    const hasWeapon = player.weapon && player.weapon.id !== -1;
                    const isWeapon = hasWeapon && realBIdx === 0;
                    const boardIdx = isWeapon ? null : (hasWeapon ? realBIdx - 1 : realBIdx);
                    handlePanicCBClick(actualIdx, isWeapon ? 'weapon' : 'board', boardIdx);
                });
            }
            gameScene.cardsSprites.add(bCard);
            drawAdCubes(bCard, card);   // Ozbrojení a nebezpeční: žetony nabití na kartě
            // Reflow slide: modré/výzbroj soupeře se přeskládají plynule (klíč = id karty).
            reflowCard('ob' + actualIdx + '_' + (card._pseudo ? card._zoomKey : card.id), bCard, x, y, tex, scaleOpp, angle);
        };

        // scl = měřítko rubu; kompaktní řada (mobil) kreslí vějíř ruky menší než
        // vyložené karty, jinak se použije měřítko soupeře.
        const drawHandCard = (x, y, angle, slot, scl) => {
            const hScale = scl || scaleOpp;
            // Smrt: karta z tohoto slotu už odletěla do odhozu / k Vulture Samovi.
            // Slot zůstává prázdný, zbytek vějíře se pod ní nepřeskládá.
            if (slot !== undefined && App.deathHandHide[actualIdx]?.has(slot)) return;
            // Divoký západ – Sacagaway: celý vějíř právě drží cinematika (přetáčení při
            // příchodu/odchodu karty, krádež z odkryté ruky) – kreslí si ho sama.
            if (App.sacaHandHide?.has(actualIdx)) return;
            // Sacagaway: ruce leží lícem nahoru (redakce je pod ní pouští, viz redactState
            // v server/rooms.js), takže se karta s ID kreslí LÍCEM. Ve `sacaHandDown` je
            // vějíř, který si oběť právě otočila lícem dolů a zamíchala (FAQ Q17) – ten
            // zůstává rubem, dokud krádež nedoběhne.
            const _handCard = slot !== undefined ? player.hand[slot] : null;
            const _handTex = (_handCard && _handCard.id != null && !App.sacaHandDown?.has(actualIdx))
                ? getTex(_handCard.id) : 'card_back';
            // Jesse Jones: !App.jesseStealLock – po kliknutí zvýraznění cizích rukou HNED
            // zhasne a nejde na ně klikat znovu (server druhý pokus stejně zahodí, protože
            // už nelíže z ruky). Nepoužívá se blockInput jako u Pata Brennana: Jesse musí
            // hned nato kliknout na BALÍČEK pro druhou kartu, a ten by mu zámek zhasl taky.
            // Zámek odemkne až potvrzení stavu (viz _applyRoomUpdate), stejně jako u Pedra.
            const isJesseJonesDraw = isMyDraw && !App.jesseStealLock &&
                state.drawPhaseState.options.includes('opponent_hand') && state.drawPhaseState.cardsDrawn === 0;
            const isElGringoSteal = state.phase === "EL_GRINGO_STEAL" &&
                state.pendingElGringoSteal?.playerIdx === myIndex &&
                state.pendingElGringoSteal?.attackerIdx === actualIdx;
            // Fistful – Právo západu: vynucená karta se ukáže VEŘEJNĚ hned při líznutí
            // (cinematika law_reveal, viz net/handlers.js) a pak putuje do ruky jako
            // každá jiná – ve vějíři soupeře tedy leží rubem nahoru.
            let hCard = gameScene.add.sprite(x, y, _handTex).setAngle(angle).setScale(hScale);
            if (isJesseJonesDraw) {
                hCard.setTint(0xffff44);
                hCard.setInteractive({ useHandCursor: true });
                hCard.on('pointerdown', () => {
                    if (App.jesseStealLock) return;
                    App.jesseStealLock = true;
                    socket.emit('draw_card', { source: 'opponent_hand', sourceIdx: actualIdx });
                    renderUI();          // zhasni ruce soupeřů hned, balíček zůstává aktivní
                });
            } else if (isElGringoSteal) {
                hCard.setTint(0xffff44);
                hCard.setInteractive({ useHandCursor: true });
                hCard.on('pointerdown', () => {
                    const attackerState = state?.players?.[actualIdx];
                    if (attackerState?.hand?.length > 0) {
                        attackerState.hand.splice(attackerState.hand.length - 1, 1);
                    }
                    socket.emit('el_gringo_steal');
                    state.pendingElGringoSteal = null;
                    App.blockInput = true;
                    renderUI();
                });
            } else if (canTargetThisPlayer && !adNoHandSel() && !_adPickHere) {
                // (Bič a Squaw z ruky nevybírají – adNoHandSel.)
                hCard.setTint(0xffff44);
                hCard.setInteractive({ useHandCursor: true });
                hCard.on('pointerdown', () => handlePanicCBClick(actualIdx, 'hand', null));
            }
            gameScene.cardsSprites.add(hCard);
            // Reflow slide: rub nemá identitu → klíč per-slot; vějíř ruky se při ubrání/
            // přibytí karty plynule přeskládá (slot = pozice ve vějíři).
            if (slot !== undefined) reflowCard('oh' + actualIdx + '_' + slot, hCard, x, y, _handTex, hScale, angle);
        };

        const showElGringoHint = () => {};  // hint odstraněn

        const starScale = 0.3;

        if (anchor.side === 'compact') {
            drawCompactOpponent({
                player, actualIdx, anchor, scaleOpp, getCharTex, L,
                cardW, cardH, bulletH, livesT, healthSlot, displayCards, handFan, handLen,
                isCurrent, isWaiting, isClausTarget, attack: _attack,
                waiting: _wst, waitTint: WAIT_TINT, starScale,
                drawBoardCard, drawHandCard, addCharInteraction,
            });
        }
        else if (anchor.side === 'left') {
            const charX = anchor.x;
            const charY = anchor.y;
            const angle = 90;

            const groupH = (1 + numBluePrimary) * cardW + numBluePrimary * gap;
            const livesCX = charX;
            const livesCY = charY + groupH / 2 - cardH / 2;

            let livesOpp = gameScene.add.image(livesCX, livesCY, 'lives').setScale(scaleOpp).setAngle(angle);
            gameScene.cardsSprites.add(livesOpp);
            drawExtraLivesCards(livesT, livesCX, livesCY, 1, 0, scaleOpp, angle, 'olives' + actualIdx + '_', player.health);

            let charOpp = gameScene.add.image(livesCX + bulletH * healthSlot, livesCY, getCharTex(player.character))
                .setScale(scaleOpp).setAngle(angle);
            if (applyAttackTint(charOpp, actualIdx, _attack)) { /* útočník – červeně */ }
            else if (isClausTarget) charOpp.setTint(CLAUS_TINT);
            else if (isCurrent) applyTurnTint(charOpp);
            else if (isWaiting) charOpp.setTint(WAIT_TINT);
            addCharInteraction(charOpp);
            gameScene.cardsSprites.add(charOpp);
            const _slidingL = runHealthSlide(actualIdx, player.health, charOpp.x, charOpp.y, bulletH, 1, 0, angle, scaleOpp, getCharTex(player.character),
                player.role === "Sheriff" ? { dx: cardH * 0.45, dy: -cardW * 0.42, scale: starScale } : null, livesT.slots);
            reflowStatic('olives' + actualIdx, livesOpp, 'lives', scaleOpp, angle, false);
            reflowStatic('ochar' + actualIdx, charOpp, getCharTex(player.character), scaleOpp, angle, _slidingL);
            registerVeraPortrait(charOpp, player, getCharTex, 'ochar' + actualIdx, actualIdx);
            drawAdCubes(charOpp, { id: null, seat: actualIdx, adLoads: player.adLoads || 0 }, true);

            if (player.role === "Sheriff") {
                let star = gameScene.add.image(
                    charOpp.x + cardH * 0.45,
                    charOpp.y - cardW * 0.42,
                    'sheriff_star').setScale(starScale).setAngle(90).setDepth(STAR_DEPTH);
                gameScene.cardsSprites.add(star);
                reflowStatic('ostar' + actualIdx, star, 'sheriff_star', starScale, angle, _slidingL, STAR_DEPTH);
            }

            displayCards.forEach((card, bIdx) => {
                const s = boardSlot(bIdx, oppBand);
                const bY = livesCY - (cardW + gap) - s.col * oppBand.step;
                const bX = livesCX + s.row * (cardH + gap);
                drawBoardCard(bX, bY, card, angle, bIdx);
            });

            const handStartX = charX - cardH * L.oppHandOff;
            const maxHandH = cardH * L.oppFanSpan;
            const rawSpacingL = (handFan > 1) ? Math.min(cardW * L.oppFanFrac, L.oppFanMax) : 0;
            const handSpacing = handFan > 1
                ? Math.min(rawSpacingL, maxHandH / (handFan - 1))
                : 0;
            const totalHandH = (handFan - 1) * handSpacing;
            for (let c = 0; c < handLen; c++) {
                drawHandCard(handStartX, charY - totalHandH / 2 + c * handSpacing, angle, c);
            }

            showElGringoHint();

            {
                const nameY = livesCY + cardW * 0.5 + 18;
                let nameTxt = gameScene.add.text(charX, nameY,
                    player.name,
                    { fontSize: '18px', color: isCurrent ? '#ffff88' : (isWaiting ? '#ffcc44' : '#cccccc'),
                      backgroundColor: 'rgba(0,0,0,0.7)', padding: { x: 6, y: 3 } })
                    .setOrigin(0.5, 0).setDepth(50);
                gameScene.cardsSprites.add(nameTxt);
                drawNuggetTray(actualIdx, nameTxt);
                if (isWaiting && _wst.text) {
                    let stTxt = gameScene.add.text(charX, nameY + 30, '⏳ ' + _wst.text,
                        { fontSize: '15px', color: '#ffcc44',
                          backgroundColor: 'rgba(60,30,0,0.88)', padding: { x: 6, y: 2 } })
                        .setOrigin(0.5, 0).setDepth(51);
                    gameScene.cardsSprites.add(stTxt);
                }
            }
        }
        else if (anchor.side === 'top') {
            const charX = anchor.x;
            const charY = anchor.y;
            const angle = 180;

            const groupW = (1 + numBluePrimary) * cardW + numBluePrimary * gap;
            const groupStartX = charX - groupW / 2;
            const livesCX = groupStartX + cardW / 2;
            const livesCY = charY;

            let livesOpp = gameScene.add.image(livesCX, livesCY, 'lives').setScale(scaleOpp).setAngle(angle);
            gameScene.cardsSprites.add(livesOpp);
            drawExtraLivesCards(livesT, livesCX, livesCY, 0, 1, scaleOpp, angle, 'olives' + actualIdx + '_', player.health);

            let charOpp = gameScene.add.image(livesCX, livesCY + bulletH * healthSlot, getCharTex(player.character))
                .setScale(scaleOpp).setAngle(angle);
            if (applyAttackTint(charOpp, actualIdx, _attack)) { /* útočník – červeně */ }
            else if (isClausTarget) charOpp.setTint(CLAUS_TINT);
            else if (isCurrent) applyTurnTint(charOpp);
            else if (isWaiting) charOpp.setTint(WAIT_TINT);
            addCharInteraction(charOpp);
            gameScene.cardsSprites.add(charOpp);
            const _slidingT = runHealthSlide(actualIdx, player.health, charOpp.x, charOpp.y, bulletH, 0, 1, angle, scaleOpp, getCharTex(player.character),
                player.role === "Sheriff" ? { dx: cardW * 0.42, dy: cardH * 0.45, scale: starScale } : null, livesT.slots);
            reflowStatic('olives' + actualIdx, livesOpp, 'lives', scaleOpp, angle, false);
            reflowStatic('ochar' + actualIdx, charOpp, getCharTex(player.character), scaleOpp, angle, _slidingT);
            registerVeraPortrait(charOpp, player, getCharTex, 'ochar' + actualIdx, actualIdx);
            drawAdCubes(charOpp, { id: null, seat: actualIdx, adLoads: player.adLoads || 0 }, true);

            if (player.role === "Sheriff") {
                let star = gameScene.add.image(
                    charOpp.x + cardW * 0.42,
                    charOpp.y + cardH * 0.45,
                    'sheriff_star').setScale(starScale).setAngle(180).setDepth(STAR_DEPTH);
                gameScene.cardsSprites.add(star);
                reflowStatic('ostar' + actualIdx, star, 'sheriff_star', starScale, angle, _slidingT, STAR_DEPTH);
            }

            displayCards.forEach((card, bIdx) => {
                const s = boardSlot(bIdx, oppBand);
                const bX = groupStartX + (cardW + gap) + cardW / 2 + s.col * oppBand.step;
                const bY = livesCY + s.row * (cardH + gap);
                drawBoardCard(bX, bY, card, angle, bIdx);
            });

            const handStartY = charY - cardH * L.oppHandOff;
            const maxHandW = cardH * L.oppFanSpan;
            const rawSpacingT = handFan > 1 ? Math.min(cardW * L.oppFanFrac, L.oppFanMax) : 0;
            const handSpacing = handFan > 1
                ? Math.min(rawSpacingT, maxHandW / (handFan - 1))
                : 0;
            const totalHandW = (handFan - 1) * handSpacing;
            for (let c = 0; c < handLen; c++) {
                drawHandCard(charX - totalHandW / 2 + c * handSpacing, handStartY, angle, c);
            }

            showElGringoHint();

            {
                const nameY = charY + cardH * 0.5 + 18;
                let nameTxt = gameScene.add.text(charX, nameY,
                    player.name,
                    { fontSize: '18px', color: isCurrent ? '#ffff88' : (isWaiting ? '#ffcc44' : '#cccccc'),
                      backgroundColor: 'rgba(0,0,0,0.7)', padding: { x: 6, y: 3 } })
                    .setOrigin(0.5, 0).setDepth(50);
                gameScene.cardsSprites.add(nameTxt);
                drawNuggetTray(actualIdx, nameTxt);
                if (isWaiting && _wst.text) {
                    let stTxt = gameScene.add.text(charX, nameY + 30, '⏳ ' + _wst.text,
                        { fontSize: '15px', color: '#ffcc44',
                          backgroundColor: 'rgba(60,30,0,0.88)', padding: { x: 6, y: 2 } })
                        .setOrigin(0.5, 0).setDepth(51);
                    gameScene.cardsSprites.add(stTxt);
                }
            }
        }
        else if (anchor.side === 'right') {
            const charX = anchor.x;
            const charY = anchor.y;
            const angle = -90;

            const groupH = (1 + numBluePrimary) * cardW + numBluePrimary * gap;
            const livesCX = charX;
            const livesCY = charY - groupH / 2 + cardH / 2;

            let livesOpp = gameScene.add.image(livesCX, livesCY, 'lives').setScale(scaleOpp).setAngle(angle);
            gameScene.cardsSprites.add(livesOpp);
            drawExtraLivesCards(livesT, livesCX, livesCY, -1, 0, scaleOpp, angle, 'olives' + actualIdx + '_', player.health);

            let charOpp = gameScene.add.image(livesCX - bulletH * healthSlot, livesCY, getCharTex(player.character))
                .setScale(scaleOpp).setAngle(angle);
            if (applyAttackTint(charOpp, actualIdx, _attack)) { /* útočník – červeně */ }
            else if (isClausTarget) charOpp.setTint(CLAUS_TINT);
            else if (isCurrent) applyTurnTint(charOpp);
            else if (isWaiting) charOpp.setTint(WAIT_TINT);
            addCharInteraction(charOpp);
            gameScene.cardsSprites.add(charOpp);
            const _slidingR = runHealthSlide(actualIdx, player.health, charOpp.x, charOpp.y, bulletH, -1, 0, angle, scaleOpp, getCharTex(player.character),
                player.role === "Sheriff" ? { dx: -cardH * 0.45, dy: cardW * 0.42, scale: starScale } : null, livesT.slots);
            reflowStatic('olives' + actualIdx, livesOpp, 'lives', scaleOpp, angle, false);
            reflowStatic('ochar' + actualIdx, charOpp, getCharTex(player.character), scaleOpp, angle, _slidingR);
            registerVeraPortrait(charOpp, player, getCharTex, 'ochar' + actualIdx, actualIdx);
            drawAdCubes(charOpp, { id: null, seat: actualIdx, adLoads: player.adLoads || 0 }, true);

            if (player.role === "Sheriff") {
                let star = gameScene.add.image(
                    charOpp.x - cardH * 0.45,
                    charOpp.y + cardW * 0.42,
                    'sheriff_star').setScale(starScale).setAngle(-90).setDepth(STAR_DEPTH);
                gameScene.cardsSprites.add(star);
                reflowStatic('ostar' + actualIdx, star, 'sheriff_star', starScale, angle, _slidingR, STAR_DEPTH);
            }

            displayCards.forEach((card, bIdx) => {
                const s = boardSlot(bIdx, oppBand);
                const bY = livesCY + (cardW + gap) + s.col * oppBand.step;
                const bX = livesCX - s.row * (cardH + gap);
                drawBoardCard(bX, bY, card, angle, bIdx);
            });

            const handStartX = charX + cardH * L.oppHandOff;
            const maxHandHR = cardH * L.oppFanSpan;
            const rawSpacingR = handFan > 1 ? Math.min(cardW * L.oppFanFrac, L.oppFanMax) : 0;
            const handSpacing = handFan > 1
                ? Math.min(rawSpacingR, maxHandHR / (handFan - 1))
                : 0;
            const totalHandH = (handFan - 1) * handSpacing;
            for (let c = 0; c < handLen; c++) {
                drawHandCard(handStartX, charY - totalHandH / 2 + c * handSpacing, angle, c);
            }

            showElGringoHint();

            {
                const groupBottom = livesCY + numBluePrimary * (cardW + gap) + cardW * 0.5;
                const nameY = groupBottom + 18;
                let nameTxt = gameScene.add.text(charX, nameY,
                    player.name,
                    { fontSize: '18px', color: isCurrent ? '#ffff88' : (isWaiting ? '#ffcc44' : '#cccccc'),
                      backgroundColor: 'rgba(0,0,0,0.7)', padding: { x: 6, y: 3 } })
                    .setOrigin(0.5, 0).setDepth(50);
                gameScene.cardsSprites.add(nameTxt);
                drawNuggetTray(actualIdx, nameTxt);
                if (isWaiting && _wst.text) {
                    let stTxt = gameScene.add.text(charX, nameY + 30, '⏳ ' + _wst.text,
                        { fontSize: '15px', color: '#ffcc44',
                          backgroundColor: 'rgba(60,30,0,0.88)', padding: { x: 6, y: 2 } })
                        .setOrigin(0.5, 0).setDepth(51);
                    gameScene.cardsSprites.add(stTxt);
                }
            }
        }

        // Dvojice Greygoryho Decka leží vedle portrétu (viz drawGreygoryPair) – až tady,
        // protože musí ležet NAD kartami skupiny a portrét už stojí na svém místě.
        if (greyDetached(L)) drawGreygoryPair(actualIdx, player, getCharTex);
    }
}

// ── Divoký západ – Greygory Deck: dvojice líznutých postav ───────────────────
// Není to karta ve hře (ukrást, odhodit ani zničit ji nejde) – je to počítadlo
// schopností, které si hráč právě půjčil, takže do pásu vyloženého vybavení nepatří.
// Leží vedle portrétu směrem ke středu stolu a jede s ním po nábojích; zvětšit si ji
// jde jako každou kartu (text schopnosti je na ní vysázený drobně). Geometrii vlastní
// positions.js (getGreygoryCardPos), aby na totéž místo mířily i animace.
// V kompaktním profilu (mobil) na tuhle geometrii místo není – tam zůstává dvojice
// na konci pásu a nakreslí ji rovnou drawOpponents/drawMyArea (viz greyDetached).
function drawGreygoryPair(playerIdx, player, getCharTex) {
    // Dvojice zrovna letí do balíčku a zpátky (cinematika líznutí, net/handlers.js),
    // nebo je zvětšená v nabídce „nechat, nebo líznout novou?" (view/screens.js) –
    // v obou případech ji kreslí ten, kdo ji drží, a tady by ležela podruhé.
    if (App.greygoryHide.has(playerIdx)) return;
    if (App.greyOffer.active && playerIdx === myIndex) return;
    const names = (player && player._greygoryChars) || [];
    names.forEach((name, k) => {
        const pos = getGreygoryCardPos(playerIdx, k);
        const tex = getCharTex(name);
        const key = 'greygory:' + playerIdx + ':' + k;
        const spr = gameScene.add.image(pos.x, pos.y, tex)
            .setScale(pos.scale).setAngle(pos.angle || 0);
        gameScene.cardsSprites.add(spr);
        spr.setInteractive({ useHandCursor: false });
        spr._zoomKey = key;
        spr.on('pointerover', () => startCardZoom(tex, key));
        spr.on('pointerout', scheduleZoomFade);
        reflowCard('grey' + playerIdx + '_' + k, spr, pos.x, pos.y, tex, pos.scale, pos.angle || 0);
    });
}

// ── Kompaktní sloupec soupeře (mobilní profil) ───────────────────────────────
// Mobil nemá místo na okruh kolem stolu, takže soupeři stojí v jedné řadě nahoře.
// Sloupec: otočená karta životů s portrétem (chová se přesně jako soupeř vlevo –
// portrét jede po nábojích doprava), pod ní menší vějíř rubů ruky, jmenovka se
// stavem a řada vyložených karet. Veškerá geometrie je v core/layout.js (compact*),
// aby ji stejně počítalo i zacílení animací v positions.js.
// Chování karet (klikatelnost, zvýraznění, reflow) přebírá z uzávěrů drawOpponents,
// proto se sem předávají v ctx – tělo zůstává jen kreslení.
function drawCompactOpponent(ctx) {
    const { player, actualIdx, anchor, scaleOpp, getCharTex, L,
            cardW, cardH, bulletH, livesT, healthSlot, displayCards, handFan, handLen,
            isCurrent, isWaiting, isClausTarget, attack, waiting, waitTint, starScale,
            drawBoardCard, drawHandCard, addCharInteraction } = ctx;

    const m = compactMetrics(state.players.length - 1, L);
    const angle = 90;
    const livesCX = anchor.x;
    const livesCY = anchor.y;

    let livesOpp = gameScene.add.image(livesCX, livesCY, 'lives').setScale(scaleOpp).setAngle(angle);
    gameScene.cardsSprites.add(livesOpp);

    let charOpp = gameScene.add.image(livesCX + bulletH * healthSlot, livesCY, getCharTex(player.character))
        .setScale(scaleOpp).setAngle(angle);
    if (applyAttackTint(charOpp, actualIdx, attack)) { /* útočník – červeně */ }
    else if (isClausTarget) charOpp.setTint(CLAUS_TINT);
    else if (isCurrent) applyTurnTint(charOpp);
    else if (isWaiting) charOpp.setTint(waitTint);
    addCharInteraction(charOpp);
    gameScene.cardsSprites.add(charOpp);
    const _slidingC = runHealthSlide(actualIdx, player.health, charOpp.x, charOpp.y, bulletH, 1, 0, angle, scaleOpp, getCharTex(player.character),
        player.role === "Sheriff" ? { dx: cardH * 0.45, dy: -cardW * 0.42, scale: starScale } : null, livesT.slots);
    reflowStatic('olives' + actualIdx, livesOpp, 'lives', scaleOpp, angle, false);
    reflowStatic('ochar' + actualIdx, charOpp, getCharTex(player.character), scaleOpp, angle, _slidingC);
    registerVeraPortrait(charOpp, player, getCharTex, 'ochar' + actualIdx, actualIdx);

    if (player.role === "Sheriff") {
        let star = gameScene.add.image(
            charOpp.x + cardH * 0.45,
            charOpp.y - cardW * 0.42,
            'sheriff_star').setScale(starScale).setAngle(90).setDepth(STAR_DEPTH);
        gameScene.cardsSprites.add(star);
        reflowStatic('ostar' + actualIdx, star, 'sheriff_star', starScale, angle, _slidingC, STAR_DEPTH);
    }

    // Sloupec je široký jednu kartu, takže se dráha životů nedělí – nad 5 se dopíše
    // číslo do rohu naproti hvězdě (viz drawLivesCounter / R11 plánu).
    drawLivesCounter(livesT, player, charOpp.x + cardH * 0.4, charOpp.y + cardW * 0.34);
    // Žetony nabití na postavě do zbylého rohu; valouny leží na tácku u jména (níž).
    drawAdLoadsLabel(player, charOpp.x - cardH * 0.4, charOpp.y - cardW * 0.3);

    // Vyložené karty stojí (angle 0) v jedné řadě – čitelné stejně jako moje.
    displayCards.forEach((card, bIdx) => {
        const p = compactBoardPos(anchor, bIdx, displayCards.length, m);
        drawBoardCard(p.x, p.y, card, 0, bIdx);
    });

    // Ruka zůstává vějířem rubů (žádné číslo místo karet), jen v menším měřítku.
    for (let c = 0; c < handLen; c++) {
        const p = compactHandPos(anchor, c, handFan, m);
        drawHandCard(p.x, p.y, 0, c, m.fanScale);
    }

    {
        const nameX = compactColCenter(anchor, m);
        const nameY = compactNameY(anchor, m);
        let nameTxt = gameScene.add.text(nameX, nameY,
            player.name,
            { fontSize: '18px', color: isCurrent ? '#ffff88' : (isWaiting ? '#ffcc44' : '#cccccc'),
              backgroundColor: 'rgba(0,0,0,0.7)', padding: { x: 6, y: 3 } })
            .setOrigin(0.5, 0).setDepth(50);
        gameScene.cardsSprites.add(nameTxt);
        drawNuggetTray(actualIdx, nameTxt, compactColLeft(anchor, m));
        if (isWaiting && waiting.text) {
            let stTxt = gameScene.add.text(nameX, nameY + 30, '⏳ ' + waiting.text,
                { fontSize: '15px', color: '#ffcc44',
                  backgroundColor: 'rgba(60,30,0,0.88)', padding: { x: 6, y: 2 } })
                .setOrigin(0.5, 0).setDepth(51);
            gameScene.cardsSprites.add(stTxt);
        }
    }
}

// ── Vlastní oblast dole (role, životy, postava, stůl, ruka, akční tlačítka) ──
function drawMyArea(ctx) {
    const { me, scaleMe, getTex, getCharTex, handlePanicCBClick, L } = ctx;
    // Fistful – Právo západu: odkrytou druhou lízanou kartu musí hráč zahrát, dokud to
    // jde – do té doby má zamčený zbytek tahu (karty v ruce, zelené karty na stole
    // i tlačítka aktivních schopností). Stejný helper používá server (tryEndTurn,
    // _lawLocked) i bot – rozejít se nesmí, jinak by UI slibovalo akce, které server
    // tiše odmítá.
    const _lawForced = lawForcedCard(state, me, myIndex);
    // Údolí stínů – Dvojitá rána (bug U): vybraná karta, ke které se kliká karta BANG!
    // (`_aimPicking`), nebo už připojená ke kartě BANG!, se kterou se míří (`_aimAttached`).
    // Stav se mezi kliky mohl změnit (karta odešla, skončil tah, karta BANG! už nejde),
    // takže se výběr nejdřív srovná – jinak by se kreslil podle už neplatného režimu.
    let _aimSel = null;
    if (selectedState.aim != null) {
        _aimSel = (me.hand || []).find(c => c && c.id === selectedState.aim) || null;
        const _aimLive = !!_aimSel && state.phase === "PLAY" && state.currentPlayerIndex === myIndex;
        if (selectedState.action === 'AIM') {
            if (_aimLive && aimPartners(state, me, myIndex, _aimSel).length > 0) {
                selectedState.cardIndex = me.hand.indexOf(_aimSel);   // index se mohl posunout
            } else {
                selectedState = { cardIndex: null, action: null };
                _aimSel = null;
            }
        } else if (!_aimLive || selectedState.action !== 'SHOOT') {
            delete selectedState.aim;   // karta BANG! zůstává vybraná, jen bez Dvojité rány
            _aimSel = null;
        }
    }
    const _aimPicking = !!_aimSel && selectedState.action === 'AIM';
    const _aimAttached = !!_aimSel && selectedState.action === 'SHOOT';
    // Fistful – Odstřelovač: s vybranou kartou Bang! jde nabídnout útok dvěma kartami
    // naráz (cíl se pak ubrání JEN dvěma Vedle!). Tlačítko obsadí slot schopností, takže
    // se v tu chvíli Sid/Chuck/José/Doc/Will nekreslí – hráč zrovna míří.
    // S připojenou Dvojitou ranou se nenabízí (platí se druhou kartou BANG!, ne Dvojitou ranou).
    const _selHandCard = selectedState.cardIndex != null ? me.hand[selectedState.cardIndex] : null;
    // (Pod Zúčtováním se `action` na SHOOT přepíná tlačítkem – dokud je nabité, drží se
    //  slot přepínači, ať jde výstřel zase odznačit. Odstřelovač se nabízí z karty Bang!
    //  přímo, takže o možnost nikdo nepřijde.)
    const _sniperCan = selectedState.action === 'SHOOT' && !!_selHandCard && !selectedState.showdown &&
        !_aimAttached && sniperOffer(state, me, myIndex, _selHandCard);
    // Divoký západ – Zúčtování: každá karta smí jít jako Bang!, ale svou vlastní akci
    // si přitom ponechává (obě věty na kartě jsou povolující, R1). Které z toho hráč
    // chce, se z kliknutí poznat nedá – u Vězení/Paniky/Duelu je cílem taky soupeř –
    // takže se to přepíná tlačítkem, a to POVINNĚ u všech karet (bug 30). I karta bez
    // vlastní akce (Vedle!, Úhyb, druhý Barel) se proto jen vybere a čeká na tlačítko:
    // dřív mířila rovnou a klik na vlastní postavu z ní udělal výstřel do sebe (bug 34).
    // Údolí stínů – Lemat dělá z karty BANG! stejným přepínačem (altBangOk).
    // Karta připojená k Dvojité ráně už jako BANG! letí (vybrala se jako karta BANG!),
    // takže přepínač nepotřebuje; vybraná Dvojitá rána sama ho pod Zúčtováním má dál.
    const _showdownCan = !!_selHandCard && !_sniperCan && !_aimAttached &&
        altBangOk(state, me, myIndex, _selHandCard);
    // Velká vlaková loupež – Plnou parou vpřed: kolikrát proběhne efekt lokomotivy (0×/2×)
    // se volí se zahráním (R16) – přepínač ve slotu schopností, potvrzení klikem na odhoz.
    const _steamCan = !!_selHandCard && !_showdownCan && selectedState.action === 'PLAY_CARD' &&
        (_selHandCard.type === 'Plnou parou vpřed' ||
         (_selHandCard.type === 'Pytel peněz' && gtrBagSpec(state)?.effect === 'GTR_FULL_STEAM')) && !!state.gtrTrain;
    // Fistful – Odražená střela: v obraně nejde o život, ale o konkrétní vyloženou kartu.
    const _ricoDefend = (state.phase === "RESPOND" && state.pendingResponse?.active &&
        state.pendingResponse.targetIdx === myIndex) ? (state.pendingResponse.ricochet || null) : null;

        const livesX = L.livesX;
        const myBaseY = L.myBaseY;
        const roleX = livesX + L.roleOffX;

        const roleMap = { 'Sheriff': '000', 'Outlaw': '001', 'Renegade': '002', 'Deputy': '003' };
        const roleTex = roleTexFor(me, 'role_' + (roleMap[me.role] || '001'));
        // Divoký západ – Hřbitov / Helena Zontero: moje karta role zrovna letí doprostřed
        // stolu na zamíchání (roles_reshuffle, net/handlers.js) a pak leží rubem nahoru,
        // dokud si novou roli neprohlédnu. Po tu dobu se tady nekreslí – jinak by byla
        // vidět dvakrát, a to ještě se STAROU rolí (stav dorazí až za celou cinematikou).
        if (!App.roleShuffleHide.has(myIndex)) {
            let roleImg = gameScene.add.image(roleX, myBaseY, roleTex).setScale(scaleMe);
            gameScene.cardsSprites.add(roleImg);
            // Zvětšení karty (hover / long press) jako u postavy a karet na stole – text role
            // je na kartě vysázený drobně a v herní velikosti se nedá přečíst. Kurzor zůstává
            // šipkou (na vlastní kartu role se nikdy neklika), klíč zoomu přežije překreslení.
            roleImg.setInteractive({ useHandCursor: false });
            roleImg._zoomKey = 'role:' + myIndex;
            roleImg.on('pointerover', () => startCardZoom(roleTex, 'role:' + myIndex));
            roleImg.on('pointerout', scheduleZoomFade);
        }
        // Zlatá horečka: moje valouny (bug 69) – hromádka mezi kartou role a postavou.
        // Žetony nabití na mé postavě leží kostičkami přímo na ní (drawAdCubes u charImg).
        drawMyNuggets(L);

        {
            const isCurrentMe = state.currentPlayerIndex === myIndex;
            const _myWaiting = (typeof waitingStatusFor === 'function') ? waitingStatusFor(state, myIndex)
                             : ((typeof waitingStatus === 'function') ? waitingStatus(state) : null);
            const isWaitingMe = !!_myWaiting && _myWaiting.idx === myIndex && myIndex !== state.currentPlayerIndex;
            let myNameTxt = gameScene.add.text(roleX, myBaseY + L.myNameOffY,
                me.name,
                { fontSize: '20px', color: isCurrentMe ? '#ffff88' : (isWaitingMe ? '#ffcc44' : '#cccccc'),
                  backgroundColor: 'rgba(0,0,0,0.6)', padding: { x: 7, y: 4 } })
                .setOrigin(0.5, 0);
            gameScene.cardsSprites.add(myNameTxt);
            if (isWaitingMe && _myWaiting.text) {
                let myStTxt = gameScene.add.text(roleX, myBaseY + L.myStatusOffY, '⏳ ' + _myWaiting.text,
                    { fontSize: '16px', color: '#ffcc44',
                      backgroundColor: 'rgba(60,30,0,0.88)', padding: { x: 6, y: 2 } })
                    .setOrigin(0.5, 0).setDepth(51);
                gameScene.cardsSprites.add(myStTxt);
            }
        }

        // Dráha životů (core/layout.js): nad 5 životů leží druhá karta o 5 nábojů výš
        // a portrét po dvojici jede jako po jedné desetislotové dráze.
        // Nad 7 životů (Big Spencer) by se blok nevešel pod balíčky, takže se CELÝ
        // zmenší – zarovnaný dolů (myLivesGeom). Do 7 životů vrací dnešní geometrii.
        const myLivesG = myLivesGeom(L, me.health, me.maxHealth);
        const myLivesT = myLivesG.track;
        const myLivesScale = myLivesG.scale;
        const myLivesY = myLivesG.baseY;
        const myHealthSlot = livesSlot(myLivesT, me.health);
        let livesImg = gameScene.add.image(livesX, myLivesY, 'lives').setScale(myLivesScale);
        // High Noon (přibalené) – Nová identita: odložená druhá postava JE tahle karta
        // (rub karty postavy = počítadlo životů), žádná další se nepřidává. Během
        // cinematiky výměny (App.niHideSecond) letí doprostřed → na svém místě není.
        if (App.niHideSecond) livesImg.setVisible(false);

        // Obarvení a klik patří CELÉ dráze životů, ne jen nulté kartě – hráč klika na
        // „životy". Větve níž je nastaví pro livesImg a druhá karta je pak převezme.
        let _myLivesTint = null, _myLivesClick = null;

        const isMyDynamiteDamage = state.phase === "DYNAMITE_DAMAGE" &&
            state.pendingDynamiteDamage?.playerIdx === myIndex;
        // High Noon – Pravé poledne: ztráta života na začátku tahu (klik na životy).
        const isMyNoonDamage = state.phase === "NOON_DAMAGE" &&
            state.pendingNoonDamage?.playerIdx === myIndex;

        if (state.phase === "RESPOND" && state.pendingResponse?.active && state.pendingResponse.targetIdx === myIndex &&
            !_ricoDefend) {   // Odražená střela míří na kartu, ne na život – kliká se na ni
            _myLivesTint = 0xff4444;
            _myLivesClick = () => {
                // Zamčené UI (běží animace / cinematika vyřazení) → klik ignoruj; jinak
                // by šlo „schytat zásah" ještě jednou, než dorazí nový stav.
                if (App.blockInput) return;
                socket.emit('respond_to_card', { playerIdx: myIndex, cardIndex: null });
                if (state.pendingResponse) state.pendingResponse.active = false;
                App.blockInput = true;
                renderUI();
            };
        } else if (isMyDynamiteDamage) {
            _myLivesTint = 0xff4444;
            _myLivesClick = () => {
                if (App.blockInput) return;
                socket.emit('take_dynamite_hit');
                App.blockInput = true;
                renderUI();
            };
        } else if (isMyNoonDamage) {
            _myLivesTint = 0xff4444;
            _myLivesClick = () => {
                if (App.blockInput) return;
                socket.emit('take_noon_hit');
                App.blockInput = true;
                renderUI();
            };
        } else if (gtrPayingCost() === 'LIFE') {
            // Velká vlaková loupež: stanice za 1 život – potvrzuje se klikem na životy.
            _myLivesTint = 0xff8844;
            _myLivesClick = () => { gtrTakeCommit(); renderUI(); };
        } else if (selectedState.chuck && state.phase === "PLAY" && state.currentPlayerIndex === myIndex) {
            // Chuck Wengam nabitý: klik na životy = ztrať 1 život → lízni 2 (ručně na balíček).
            _myLivesTint = 0xff8844;
            _myLivesClick = () => {
                if (App.blockInput) return;
                socket.emit('chuck_wengam');
                selectedState = { cardIndex: null, action: null };
                App.blockInput = true;
                renderUI();
            };
        }
        gameScene.cardsSprites.add(livesImg);
        // Druhá karta dráhy (nad 5 životů) dostane totéž obarvení i klik jako nultá.
        const _myLivesAll = [livesImg, ...drawExtraLivesCards(myLivesT, livesX, myLivesY, 0, -1, myLivesScale, 0, null, me.health, 'mylives')];
        for (const sp of _myLivesAll) {
            if (_myLivesTint !== null) sp.setTint(_myLivesTint);
            if (_myLivesClick) { sp.setInteractive({ useHandCursor: true }); sp.on('pointerdown', _myLivesClick); }
        }
        // Změna velikosti bloku (bug 42) musí být plynulá: karty se vytvoří na NOVÉ
        // geometrii a doklouzají do ní ze staré. Poslední použitý fit se drží v App
        // (ne na spritu) ze stejného důvodu jako u ostatních slide/fade idiomů –
        // renderUI karty vytváří znovu. Portrét po tu dobu jede vlastní animací posunu
        // po nábojích (runHealthSlide), takže se sem neplete.
        const _fitPrev = App.myLivesFit;
        App.myLivesFit = myLivesG.fit;
        if (_fitPrev != null && Math.abs(_fitPrev - myLivesG.fit) > 0.0001) {
            const gPrev = myLivesGeom(L, me.health, me.maxHealth, _fitPrev);
            _myLivesAll.forEach((sp, i) => {
                const toY = sp.y;
                sp.y = gPrev.baseY - i * gPrev.track.cardOff;
                sp.setScale(gPrev.scale);
                gameScene.tweens.add({
                    targets: sp, y: toY, scaleX: myLivesScale, scaleY: myLivesScale,
                    duration: 280, ease: 'Cubic.easeOut',
                });
            });
        }

        // Pravé poledne – výzva ke ztrátě života
        if (isMyNoonDamage) {
            const noonTxt = gameScene.add.text(livesX, myBaseY + L.myHintOffY,
                '🌞 Pravé poledne – klikni na Životy',
                { fontSize: '19px', color: '#ff8800', backgroundColor: 'rgba(0,0,0,0.7)', padding: { x: 8, y: 4 } })
                .setOrigin(0.5);
            gameScene.cardsSprites.add(noonTxt);
        }

        // Dynamit – info o zbývajících hitech
        if (isMyDynamiteDamage) {
            const pdd = state.pendingDynamiteDamage;
            // Klikaný zásah nemusí být dynamit (Údolí stínů – Chřestýš).
            const ddIcon = pdd.source === 'RATTLESNAKE' ? '🐍 Chřestýš –'
                : pdd.source === 'AIM' ? '🎯 Dvojitá rána –'
                : pdd.source === 'AD_BOMB' ? '💣 Bomba –' : '💥';
            const ddTxt = gameScene.add.text(livesX, myBaseY + L.myHintOffY,
                `${ddIcon} ${pdd.hitsLeft}× klikni na Životy`,
                { fontSize: '19px', color: '#ff8800', backgroundColor: 'rgba(0,0,0,0.7)', padding: { x: 8, y: 4 } })
                .setOrigin(0.5);
            gameScene.cardsSprites.add(ddTxt);
        }

        const bulletH = myLivesT.step;

        let charImg = gameScene.add.image(livesX, myLivesY - (bulletH * myHealthSlot), getCharTex(me.character)).setScale(myLivesScale);
        // Nová identita (High Noon, přibalené): stará postava se během cinematiky výměny
        // překlápí na rub a sjíždí na slot odložené karty → na svém místě zatím není.
        if (App.niHideChar) charImg.setVisible(false);
        gameScene.cardsSprites.add(charImg);
        if (runHealthSlide(myIndex, me.health, charImg.x, charImg.y, bulletH, 0, -1, 0, myLivesScale, getCharTex(me.character), null, myLivesT.slots)) charImg.setVisible(false);
        // Ozbrojení a nebezpeční – žetony na mé postavě kostičkami jako na oranžových
        // kartách (bug W). Během posunu životů se nekreslí – po dojezdu přijde renderUI.
        if (charImg.visible) drawAdCubes(charImg, { id: null, adLoads: me.adLoads || 0 }, true);
        // Střílím zrovna na někoho? Červeně se útočník rozsvítí OSTATNÍM u stolu
        // (cíl musí vidět, kdo na něj míří) – sobě ne: já vím, že střílím já, a
        // vlastní portrét načervenalý jako terč jen mate (bug 5).
        // Divák (drawSpectatorPlayer) útočníka obarveného vidí, ten u stolu nesedí.
        registerVeraPortrait(charImg, me, getCharTex, null, myIndex);
        // Claus (Fistful) si právě bere kartu pro sebe → moje postava svítí stejně jako
        // postava kohokoli jiného, komu zrovna vybírá.
        if (clausTargetIdx() === myIndex) charImg.setTint(CLAUS_TINT);

        // Dodge City: Tequila (DE_HEAL) může vyléčit +1 i sám sebe → moje postava klikatelná
        // (jen když jsem zraněný – léčení na plný život nedává smysl).
        const healSelfMode = selectedState.action === 'DE_HEAL' && selectedState.cardIndex !== null && me.health < me.maxHealth;
        // Divoký západ – Lee Van Kliff: opakovaná Tequila léčí i mě, opakovaný Ragtime
        // smí sáhnout na můj vlastní stůl – obojí se cílí klikem na moji postavu.
        const lvkSelfMode = !!selectedState.lvk && selectedState.lvk.cardId != null &&
            !App.blockInput && lvkTargetOk(state, me, myIndex, myIndex);
        // Zlatá horečka – Panák / Wanted / cílené režimy Láhve a Komplice: sebe si hráč
        // vybírá klikem na vlastní postavu, stejně jako ostatní (bug 74 – dřív tlačítko).
        // Zvýrazňuje se stejnou řečí jako soupeři v drawOpponents: zelená = platný cíl,
        // červená = ne (třeba Panák na plný život).
        // Údolí stínů – Chřestýš / Odměna smí i před mě (klik na vlastní postavu).
        const _placeCard = (selectedState.action === 'Chřestýš' || selectedState.action === 'Odměna') &&
            selectedState.cardIndex != null ? me.hand[selectedState.cardIndex] : null;
        const placeSelfMode = !!_placeCard && !App.blockInput && vosPlaceTargetOk(state, myIndex, _placeCard);
        const gearSelfPick = state.phase === 'GEAR_TARGET' && !App.blockInput &&
            state.pendingGearTarget?.playerIdx === myIndex && !gearCardPick();
        const gearSelfValid = gearSelfPick && (state.pendingGearTarget.targets || []).includes(myIndex);
        // Ozbrojení a nebezpeční: postava je cíl rozmístění žetonu (AD_PLACE) i zdroj
        // platby za vylepšení (žeton z postavy).
        const adCharPlace = adPlaceTargetOk(null);
        const adCharPay = !adCharPlace && adPaySourceOk(null);
        // Fáze A3: Squaw / Bič na sebe (vlastní Vězení, Dynamit) – klik na vlastní postavu.
        const adSelfAim = !adCharPlace && !adCharPay && adAimRole(myIndex);
        // S nulou životů (Duch, duch Města duchů) leží portrét PŘESNĚ na kartě životů a kliky
        // jí bere – „schytat zásah" by nešlo potvrdit a hra by visela. Klik proto převezme.
        const charTakesLives = !!_myLivesClick && myHealthSlot === 0 &&
            !adCharPlace && !adCharPay && !adSelfAim && !gearSelfPick;
        const charNeedsCursor = charTakesLives || (selectedState.action === "PLAY_BLUE" && selectedState.cardIndex !== null)
            || selectedState.action === 'SHOOT'
            || healSelfMode || lvkSelfMode || gearSelfValid || placeSelfMode || adCharPlace || adCharPay || adSelfAim
            || (['Panika!', 'Cat Balou'].includes(selectedState.action) && me.board.length > 0);
        charImg.setInteractive({ useHandCursor: charNeedsCursor });
        charImg._zoomKey = 'char:' + myIndex;
        charImg.on('pointerover', () => startCardZoom(getCharTex(me.character), 'char:' + myIndex));
        charImg.on('pointerout', scheduleZoomFade);

        if (charTakesLives) {
            charImg.setTint(_myLivesTint);
            charImg.on('pointerdown', _myLivesClick);
        } else if (adCharPlace) {
            charImg.setTint(0x88ff88);
            charImg.on('pointerdown', () => {
                if (App.blockInput) return;
                socket.emit('ad_place', { seat: myIndex, cardId: null });
                App.blockInput = true;
                renderUI();
            });
        } else if (adCharPay) {
            charImg.setTint(0xffd27a);
            charImg.on('pointerdown', () => adPayTake(null));
        } else if (adSelfAim) {
            charImg.setTint(App.gtrBlazeExempt === myIndex ? 0xffd27a : 0x88ff88);
            charImg.on('pointerdown', () => adAimClick(myIndex));
        }

        if (healSelfMode) {
            charImg.setTint(0x88ff88);
            charImg.on('pointerdown', () => {
                socket.emit('discard_extra_choose', { cardIdx: selectedState.cardIndex, targetIdx: myIndex });
                selectedState = { cardIndex: null, action: null };
                App.blockInput = true;
                renderUI();
            });
        }

        if (placeSelfMode) {
            charImg.setTint(0x88ff88);
            charImg.on('pointerdown', () => {
                if (App.blockInput) return;
                const capturedIdx = selectedState.cardIndex;
                socket.emit('play_special', { attackerIdx: myIndex, targetIdx: myIndex, cardIdx: capturedIdx });
                optimisticRemoveCard(capturedIdx);
                selectedState = { cardIndex: null, action: null };
                App.blockInput = true;
                renderUI();
            });
        }

        if (gearSelfPick) {
            charImg.setTint(gearSelfValid ? 0x88ff88 : 0xff6666);
            charImg.on('pointerover', () => { if (gearSelfValid) { charImg.setTint(0x00ff00); charImg.setScale(myLivesScale * 1.1); } });
            charImg.on('pointerout', () => { charImg.setScale(myLivesScale); charImg.setTint(gearSelfValid ? 0x88ff88 : 0xff6666); });
            charImg.on('pointerdown', () => {
                if (!gearSelfValid || App.blockInput) return;
                socket.emit('gear_target', { targetIdx: myIndex });
                App.blockInput = true;
                renderUI();
            });
        }

        if (lvkSelfMode) {
            charImg.setTint(0x88ff88);
            charImg.on('pointerdown', () => {
                if (App.blockInput) return;
                socket.emit('lee_van_kliff', { cardId: selectedState.lvk.cardId, targetIdx: myIndex });
                selectedState = { cardIndex: null, action: null };
                App.blockInput = true;
                renderUI();
            });
        }

        if (['Panika!', 'Cat Balou'].includes(selectedState.action) && me.board.length > 0) {
            charImg.on('pointerdown', () => {
                selectedState.selfTarget = true;
                renderUI();
            });
        }

        // Střelba na sebe (pravidla to umožňují): Bang!/Úder z ruky i zelené bang-efekty
        // (Pepperbox/Puška na bizony/Nůž/Derringer). Postava se NEzvýrazňuje – jen kurzor
        // ručička (charNeedsCursor) + klik zacílí útok na mě.
        if (selectedState.action === 'SHOOT') {
            if (selectedState.greenCardId != null) {
                charImg.on('pointerdown', () => {
                    socket.emit('activate_green_card', { playerIdx: myIndex, cardId: selectedState.greenCardId,
                        target: { targetIdx: myIndex, ...(selectedState.gtrExtra || {}) } });
                    state.phase = "RESPOND";
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                });
            } else if (selectedState.cardIndex !== null) {
                charImg.on('pointerdown', () => {
                    // Ozbrojení a nebezpeční: nejdřív zaplatit; Rychlopalba s vylepšením na sebe ne.
                    // (Klik na postavu jako zdroj platby nesmí zároveň vystřelit do sebe.)
                    if (App.blockInput || adCharPay || !adPayDone()) return;
                    if (selectedState.adUp && adPaySelCard()?.type === 'Rychlopalba') return;
                    emitPlayBang(myIndex, selectedState.cardIndex);
                    state.phase = "RESPOND";
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                });
            }
        }

        // Fistful – Právo západu: vynucený Bang!, na který v dostřelu nikdo jiný není,
        // musí hráč poslat SÁM NA SEBE – výjimečně se mu proto vlastní postava zvýrazní
        // jako platný cíl (jinak se při střelbě na sebe nezvýrazňuje). Stejné pravidlo
        // počítá server i bot přes lawSelfShootOnly (core/playability.js).
        if (selectedState.action === 'SHOOT' && selectedState.cardIndex !== null) {
            const _lawShotCard = me.hand[selectedState.cardIndex];
            if (_lawShotCard && _lawShotCard.id === me._lawCardId &&
                lawForcedCard(state, me, myIndex) &&
                lawSelfShootOnly(state, me, myIndex, _lawShotCard)) {
                charImg.setTint(0x88ff88);
            }
        }

        if (selectedState.action === "PLAY_BLUE" && selectedState.cardIndex !== null) {
            charImg.setTint(0xaaddff);
            charImg.on('pointerdown', () => {
                const capturedIdx = selectedState.cardIndex;
                socket.emit('play_card', capturedIdx);
                optimisticRemoveCard(capturedIdx);
                selectedState = { cardIndex: null, action: null };
                renderUI();
            });
        }

        let myBoardCards = [];

        // Umírám-li, moje karty zůstávají na stole, dokud jedna po druhé neodletí
        // (viz deathCardsStillShown) – ne že by všechny zmizely v okamžiku zásahu.
        // Duch (Město duchů, High Noon) hraje s 0 životy, takže potřebuje svůj stůl vidět.
        if (isInPlay(me) || deathCardsStillShown(myIndex)) {   // i Duch (Údolí stínů)
            if (me.weapon && me.weapon.id !== -1) {
                myBoardCards.push({ ...me.weapon, _isWeapon: true });
            } else {
                myBoardCards.push({ id: '_colt', _isColt: true });
            }
            if (me.board) myBoardCards.push(...me.board);
        }

        // Colt .45 se objeví přesně tam, kde do teď ležela zbraň (někdo mi ji zničil/ukradl,
        // nebo jsem ji vyměnil) – bez fade-inu na tom místě jen problikne. Fázi fade-inu
        // počítáme z času, protože renderUI kreslí sprite znovu při každém snímku (tween od
        // nuly by se tak pořád restartoval a Colt by blikal dál).
        // `null` = deska se kreslí poprvé (start hry po intru) – Colt na ní už leží
        // z intra, takže se NEfaduje. Fade patří jen skutečné výměně zbraň → Colt.
        const _coltNow = myBoardCards.some(c => c._isColt);
        if (_coltNow && App.coltVisible === false) App.coltFadeStart = Date.now();
        App.coltVisible = _coltNow;

        const myCardW = 325 * scaleMe;
        const boardCardH = 500 * scaleMe;
        // Pás vyložených karet – MUSÍ zrcadlit getBoardCardPos v positions.js. Řady rostou
        // vzhůru, tedy k balíčkům uprostřed stolu, proto je jejich počet zastropovaný a
        // přeplněná řada se místo další řady jen zhustí.
        // Divoký západ – Greygory Deck: v kompaktním profilu dvojice líznutých postav
        // zabírá sloty v pásu, takže se musí započítat do bandu (jinak by řada dosáhla až
        // na balíčky). Kreslí se až za skutečnými kartami, aby se jejich indexy nehnuly.
        // V okruhu (desktop) leží dvojice u slotu tlačítka schopnosti, ne v pásu – slot
        // si bere jen kompaktní profil (mobil). Viz greyDetached (core/layout.js).
        const _myGreyAll = me?._greygoryChars || [];
        const _myGrey = greyDetached(L) ? [] : _myGreyAll;
        // Slot tlačítka schopnosti uhne doprava, až za dvojici postav (bug 41).
        const _abilX = L.btnAbilX + greyAbilShift(L, _myGreyAll.length);
        // Zlatá horečka: moje koupené vybavení sedí v pásu za skutečnými kartami (a za
        // dvojicí Greygoryho) – je to vlastní pole vedle `board`, takže se ho cílení
        // Paniky/Cat Balou ani Daltonů netýká (rozhodnutí R3).
        const _myGear = me?.gear || [];
        const myBand = boardBand(myBoardCards.length + _myGrey.length + _myGear.length,
                                 L.myBoardRows, L.boardMaxPerRow, myCardW, L.boardGap);
        // Squaw / Bič (bug V) smí i na vlastní stůl – klik jde stejnou cestou jako Panika/CB.
        const isPanicCBMyTurn = ['Panika!', 'Cat Balou'].includes(selectedState.action) ||
            (!!adBoardPick() && adBoardPickOk(myIndex));
        // Na SEBE: klik na vlastní kartu na stole (výzbroj/modrá/zelená) zacílí efekt na mě.
        // Tři případy: Krytý vůz (DE_STEAL + greenCardId) / Kankán (GREEN_DISCARD) – zelené;
        // Ragtime (DE_STEAL + cardIndex, bez greenCardId) – hnědá „odhoď další kartu".
        const isGreenStealSelf = (selectedState.action === 'DE_STEAL' || selectedState.action === 'GREEN_DISCARD')
            && selectedState.greenCardId != null;
        const isRagtimeSelf = selectedState.action === 'DE_STEAL'
            && selectedState.greenCardId == null && selectedState.cardIndex !== null;
        // High Noon – Daltonové: výběr řídí server (pendingSelection s attacker === target),
        // hráč odhazuje MODROU kartu ze svého stolu. Klik jde přes handlePanicCBClick, kde
        // ho vyzvedne server-driven větev. !App.blockInput ze stejného důvodu jako u Rvačky:
        // stav se vymění až po dojezdu animace, do té doby by šlo kliknout znovu.
        const isDaltonsMine = !App.blockInput && state.phase === 'SELECTING_TARGET_CARD' &&
            state.pendingSelection?.isDaltons && state.pendingSelection?.targetIdx === myIndex;
        // Divoký západ – Lee Van Kliff opakující Ragtime na VLASTNÍ stůl: výběr karty
        // řídí server (attacker === target === já), z vlastní ruky se nebere.
        // Daltonové mají výběr postavený úplně stejně (attacker === target === já,
        // ignoreDistance), jen se u nich smí sáhnout POUZE na modrou – jinak by zelenou
        // kartu rozsvítila a poslala tahle větev a server ji vrátil (bug 44).
        const isSelfStealMine = !App.blockInput && state.phase === 'SELECTING_TARGET_CARD' &&
            state.pendingSelection?.ignoreDistance && state.pendingSelection?.attackerIdx === myIndex &&
            state.pendingSelection?.targetIdx === myIndex && !state.pendingSelection?.isDaltons;
        // Probíhá výběr karty na mém stole (Panika/Cat Balou/Krytý vůz/Kankán/Ragtime)?
        // Pak se zelená karta položená tento tah nešediví – je legitimní cíl a musí
        // vypadat normálně (a u Paniky/CB být vidět žluté zvýraznění).
        const isPickingMyBoard = isPanicCBMyTurn || isGreenStealSelf || isRagtimeSelf || isDaltonsMine || isSelfStealMine;
        // Reakce zelenou Vedle!-kartou ze stolu (Železný plát/Stetson/Sombrero/Bible).
        // Počítá se i pro kartu položenou TENTO tah (server ji jako reakci uznává, viz
        // handleResponse s boardCardId) → taková karta se nešediví, jde o ni.
        // Belle Star útočí (na svém tahu) → cizí karty na stole (i zelené Vedle!) neplatí,
        // server je odmítne. Nenabízej je pak jako reakci (zrcadlí server _belleIgnoresBoard).
        // Fistful – Laso ruší karty na stole úplně stejně, jen všem naráz (_boardDead).
        const _origIdx = state.pendingResponse?.originatorIdx;
        const _belleIgnoresBoard = _origIdx != null &&
            actingIdx(state) === _origIdx &&
            hasAbility(state.players[_origIdx], "Belle Star");
        const isRespondMiss = (state.phase === 'RESPOND' && state.pendingResponse?.active &&
            state.pendingResponse.targetIdx === myIndex && state.pendingResponse.requiredCard === 'Vedle!' &&
            !_belleIgnoresBoard && !boardDeadFor(state) &&
            !vosUnavoidable(state))   // Údolí stínů – Colorado Bill ♠: BANG! nejde zrušit
            // Fistful – Ruská ruleta: odhodit se smí i zelená Vedle!-karta ze stolu.
            // Chová se stejně (klikatelná, nešediví se), jen se posílá jiná akce – zdroj
            // pravdy „co se počítá" je rouletteDiscardable (core/playability.js).
            || (state.phase === 'ROULETTE_DISCARD' && state.pendingRoulette?.playerIdx === myIndex
                && !boardDeadFor(state));
        const _isRouletteMine = state.phase === 'ROULETTE_DISCARD' && state.pendingRoulette?.playerIdx === myIndex;
        const myBoardSprites = [];
        myBoardCards.forEach((card, i) => {
            // Karta právě ukradená Panikou/Cat Balou: po dobu letu ji nekresli (slot
            // zůstává prázdný), objeví se zpět po doletu animace.
            // (i Colt .45 – při smrti se místo letu rozplyne, viz _fadeOutColt; jeho
            //  klíč '_colt' se s ID skutečných karet nikdy nepotká)
            if (App.stealHideIds.has(card.id)) return;
            const s = boardSlot(i, myBand);
            const bx = roleX - (myCardW + L.boardGap) - s.col * myBand.step;
            const by = myBaseY - s.row * (boardCardH + L.boardGap);
            let tex = card._isColt ? 'colt_.45' : getTex(card.id);
            // Ručička kurzoru: jediné setInteractive na sprite (opakované volání by ji už
            // nepřepsalo) → musí pokrýt VŠECHNY režimy míření na vlastní stůl, i Ragtime /
            // Krytý vůz / Kankán na sebe. Aktivovaná zelená karta sama cílem být nemůže.
            const canTarget = isPickingMyBoard && !card._isColt &&
                !(selectedState.greenCardId != null && card.id === selectedState.greenCardId) &&
                !(isDaltonsMine && !daltonsCardOk(card));   // Daltonové: jen skutečné modré karty
            let bSprite = gameScene.add.image(bx, by, tex).setScale(scaleMe);
            gameScene.cardsSprites.add(bSprite);
            myBoardSprites.push({ sprite: bSprite, card, i });
            drawAdCubes(bSprite, card);   // Ozbrojení a nebezpeční: žetony nabití na kartě

            // Dodge City: zelená karta položená TENTO tah se zatím nedá aktivovat →
            // vykresli ji černobíle (grayscale), ať je to jasné. Šedá drží po CELÝ můj
            // tah, ne jen ve fázi PLAY: když mezitím dělá něco jiný hráč (RESPOND na můj
            // Bang!, sejmutí, barel…), karta pořád není aktivovatelná a nemá zezelenat a
            // zase zešednout – zezelená až dalším tahem (turnId se změní).
            // Výjimka: odhazování (DISCARD/DISCARD_ANOTHER) – tam hint „nejde aktivovat"
            // nedává smysl a černobílá zbytečně mate (má vypadat normálně, ne zašedle).
            // Totéž při výběru cíle na vlastním stole (Panika/CB/Krytý vůz/Kankán/Ragtime).
            const _greyPhase = state.phase !== 'DISCARD' && state.phase !== 'DISCARD_ANOTHER' &&
                !(isRespondMiss && card.activate === 'miss');   // zrovna použitelná jako Vedle!
            if (card.green && card._playedTurn === state.turnId && _greyPhase && !isPickingMyBoard) {
                if (bSprite.preFX) bSprite.preFX.addColorMatrix().grayscale(1);
                else bSprite.setTint(0x777777);   // fallback (Canvas renderer bez preFX)
            }

            // Colt .45 právě naskočil na místo sebrané zbraně → dofadeuj ho do plna.
            if (card._isColt && App.coltFadeStart) {
                const el = Date.now() - App.coltFadeStart;
                if (el < COLT_FADE_MS) {
                    bSprite.setAlpha(Math.max(0, el / COLT_FADE_MS));
                    gameScene.tweens.add({ targets: bSprite, alpha: 1, duration: COLT_FADE_MS - el, ease: 'Power2' });
                } else {
                    App.coltFadeStart = 0;
                }
            }

            // Reflow slide: modré/výzbroj se při přibytí/ubrání přeskládají plynule.
            reflowCard('mb' + (card._isColt ? 'colt' : card.id), bSprite, bx, by, tex, scaleMe, 0);

            bSprite.setInteractive({ useHandCursor: canTarget });
            bSprite._zoomKey = card.id;
            bSprite.on('pointerover', () => startCardZoom(tex, card.id));
            bSprite.on('pointerout', scheduleZoomFade);
        });

        // Divoký západ – Greygory Deck: moje líznutá dvojice. Cílit na ni nejde (není to
        // karta ve hře, jen počítadlo schopností), zvětšit ano – text schopnosti je na ní
        // vysázený drobně. Klíč zoomu i reflowu je vlastní, s ID karet se nepotká.
        if (greyDetached(L)) drawGreygoryPair(myIndex, me, getCharTex);
        _myGrey.forEach((name, k) => {
            const s = boardSlot(myBoardCards.length + k, myBand);
            const gx = roleX - (myCardW + L.boardGap) - s.col * myBand.step;
            const gy = myBaseY - s.row * (boardCardH + L.boardGap);
            const gTex = getCharTex(name);
            const gKey = 'greygory:me:' + k;
            const gSprite = gameScene.add.image(gx, gy, gTex).setScale(scaleMe);
            gameScene.cardsSprites.add(gSprite);
            gSprite.setInteractive({ useHandCursor: false });
            gSprite._zoomKey = gKey;
            gSprite.on('pointerover', () => startCardZoom(gTex, gKey));
            gSprite.on('pointerout', scheduleZoomFade);
            reflowCard('mb_' + gKey, gSprite, gx, gy, gTex, scaleMe, 0);
        });

        // Zlatá horečka: moje vybavení. Cílit na něj nejde (Panika ani Cat Balou na
        // vybavení nesmí; odhodit ho může jen soupeř zaplacením ceny + 1), zvětšit ano –
        // text karty je na štítku vysázený drobně.
        // Placené vybavení (fáze 3) se POUŽÍVÁ klikem na kartu, stejně jako zelené karty
        // Dodge City: Rýžovací mísa a Batoh ve svém tahu, Batoh navíc jako záchrana
        // posledního života (pak svítí žlutě jako záchranné Pivo). Co je zrovna klikací,
        // říkají predikáty z core/goldRush.js – tytéž, podle kterých rozhoduje server.
        const _gearUseFree = !App.blockInput && selectedState.cardIndex === null && !gtrTablePicking() &&
            selectedState.sidKetchum === undefined && !selectedState.gearForce;
        const _rucksackSave = _gearUseFree && gearRucksackSaveOk(state, myIndex);
        const _gearUseEvent = (g) => {
            if (!_gearUseFree) return null;
            if (g.effect === 'ZH_RYZOVACI_MISA' && gearPanOk(state, myIndex)) return 'gear_pan';
            if (g.effect === 'ZH_BATOH' && (_rucksackSave || gearRucksackOk(state, myIndex))) return 'gear_rucksack';
            return null;
        };
        _myGear.forEach((g, k) => {
            const s2 = boardSlot(myBoardCards.length + _myGrey.length + k, myBand);
            const gx = roleX - (myCardW + L.boardGap) - s2.col * myBand.step;
            const gy = myBaseY - s2.row * (boardCardH + L.boardGap);
            const gTex = gearTexKey(g);
            if (!gTex || !gameScene.textures.exists(gTex)) return;
            // Karta zrovna letí pod balíček vybavení (moje vyřazení / odchod stínu).
            if (App.stealHideIds.has('gear:' + g.id)) return;
            const gKey = 'gear:me:' + g.id;
            const gSprite = gameScene.add.image(gx, gy, gTex).setScale(scaleMe);
            gameScene.cardsSprites.add(gSprite);
            gSprite.setInteractive({ useHandCursor: false });
            gSprite._zoomKey = gKey;
            gSprite.on('pointerover', () => startCardZoom(gTex, gKey));
            gSprite.on('pointerout', scheduleZoomFade);
            reflowCard('mb_' + gKey, gSprite, gx, gy, gTex, scaleMe, 0);

            const useEvent = _gearUseEvent(g);
            if (!useEvent) return;
            // Záchrana posledního života svítí trvale (jako Pivo v ruce), použití ve
            // vlastním tahu jen při najetí myší (jako zelené karty).
            const saveTint = useEvent === 'gear_rucksack' && _rucksackSave;
            const baseTint = saveTint ? 0xffff44 : null;
            if (baseTint != null) gSprite.setTint(baseTint);
            gSprite.setInteractive({ useHandCursor: true });
            if (gSprite.input) gSprite.input.cursor = 'pointer';   // setInteractive kurzor nepřepíše
            gSprite.on('pointerover', (pointer) => {
                if (pointer?.wasTouch) return;
                gSprite.setTint(saveTint ? 0xffff88 : 0xddffdd);
            });
            gSprite.on('pointerout', () => {
                if (baseTint != null) gSprite.setTint(baseTint); else gSprite.clearTint();
            });
            gSprite.on('pointerdown', () => {
                if (App.blockInput) return;
                selectedState = { cardIndex: null, action: null };
                App.blockInput = true;
                socket.emit(useEvent, {});
                renderUI();
            });
        });

        // Velká vlaková loupež – výběr karet přímo na stole: platba stanice, Výhybka a
        // Vlaková loupež (gtrTableRole, view/train.js). Jiné kliky tehdy karty nemají.
        const _gtrPicking = gtrTablePicking();
        if (_gtrPicking) {
            myBoardSprites.forEach(({ sprite, card }) => {
                const role = gtrTableRole(myIndex, card, 'board');
                if (!role) return;
                sprite.setTint(role.tint);
                if (sprite.input) sprite.input.cursor = 'pointer';   // setInteractive kurzor nepřepíše
                sprite.on('pointerdown', () => { if (!App.blockInput) role.onClick(); });
            });
        }

        // Fistful – Odražená střela: karta, o kterou právě jde. Ať hráč vidí, co brání
        // (životy zůstávají netknuté – Pivo ani Sid ji zachránit nemůžou).
        if (_ricoDefend) {
            myBoardSprites.forEach(({ sprite, card }) => {
                if (card._isColt || card.id !== _ricoDefend.cardId) return;
                sprite.setTint(RICOCHET_TINT);
                App.attackPulse.push(sprite);
                // Klik na ohroženou kartu = nebráním se, ať se zničí. (Když jde právě tahle
                // karta použít k obraně, klik ji použije a zničit ji nechá tlačítko níž.)
                if (App.blockInput || ricoSelfDefends(card)) return;
                if (sprite.input) sprite.input.cursor = 'pointer';
                sprite.on('pointerdown', ricoAccept);
            });
        }

        // Ozbrojení a nebezpeční: moje Nebezpečné karty. Ve fázi AD_PLACE jsou cílem žetonu,
        // při placení vylepšení zdrojem a jinak (nic nevybráno, fáze PLAY) se klikem
        // POUŽÍVAJÍ (Eso v rukávu, Bečka piva, Zvonice) – jako placené vybavení Zlaté
        // horečky. Co je klikací, říkají predikáty z core/armed.js.
        if (adOn(state)) {
            const _adUseFree = !App.blockInput && selectedState.cardIndex === null && !_gtrPicking &&
                selectedState.sidKetchum === undefined && !selectedState.gearForce && !selectedState.adBand;
            myBoardSprites.forEach(({ sprite, card }) => {
                if (card._isColt || !card.dangerous) return;
                let tint = null, hover = null, onClick = null;
                if (selectedState.adBand && card.type === 'Bandalír') {
                    // Zapnutý Bandalír: svítí, druhý klik ho vypne (i s vybranou kartou BANG!).
                    tint = 0xffd27a; hover = 0xffe9b0;
                    onClick = () => { selectedState = { cardIndex: null, action: null }; renderUI(); };
                } else if (!App.blockInput && card.type === 'Bedna' && selectedState.adDuck == null && adCrateOk(state, myIndex)) {
                    // Bedna (bug V): v obraně se použije klikem na ni („jako Vedle!" za 2 ⛁),
                    // v RESPOND i ještě ve fázi BARREL_DRAW – kdy smí, říká adCrateOk.
                    tint = 0x88ff88; hover = 0x00ff00;
                    onClick = () => {
                        socket.emit('ad_crate');
                        selectedState = { cardIndex: null, action: null };
                        App.blockInput = true;
                        renderUI();
                    };
                } else if (_adUseFree && card.type === 'Bandalír' && adBandArmOk(state, myIndex)) {
                    // Bandalír se používá vědomě (bug V): klik ho zapne, pak se zahraje BANG!.
                    hover = 0xddffdd;
                    onClick = () => { selectedState = { cardIndex: null, action: null, adBand: true }; renderUI(); };
                } else if (adPlaceTargetOk(card.id)) {
                    tint = 0x88ff88; hover = 0x00ff00;
                    onClick = () => {
                        socket.emit('ad_place', { seat: myIndex, cardId: card.id });
                        App.blockInput = true;
                        renderUI();
                    };
                } else if (adPaySourceOk(card.id)) {
                    tint = 0xffd27a; hover = 0xffe9b0;
                    onClick = () => adPayTake(card.id);
                } else if (adFrankieCardOk(myIndex, card.id)) {
                    // Frankie Canton smí vzít žeton i z vlastní Nebezpečné karty.
                    tint = 0x88ff88; hover = 0x00ff00;
                    onClick = () => adFrankieTake(myIndex, card.id);
                } else if (selectedState.adUse && selectedState.adUse.cardId === card.id) {
                    // Nabitý Paklíč / Bič: druhý klik na kartu = zrušit.
                    tint = 0xffd27a; hover = 0xffe9b0;
                    onClick = () => { selectedState = { cardIndex: null, action: null }; renderUI(); };
                } else if (_adUseFree && adUseOk(state, myIndex, card)) {
                    hover = 0xddffdd;
                    onClick = AD_USE_AIMED.includes(card.type)
                        // Paklíč / Bič: klik kartu „nabije", cíl se vybere klikem na postavu.
                        ? () => { selectedState = { cardIndex: null, action: null, adUse: { cardId: card.id } }; renderUI(); }
                        : () => {
                            selectedState = { cardIndex: null, action: null };
                            socket.emit('ad_use', { cardId: card.id });
                            App.blockInput = true;
                            renderUI();
                        };
                }
                if (!onClick) return;
                if (tint != null) sprite.setTint(tint);
                if (sprite.input) sprite.input.cursor = 'pointer';   // setInteractive kurzor nepřepíše
                sprite.on('pointerover', (pointer) => { if (!pointer?.wasTouch) sprite.setTint(hover); });
                sprite.on('pointerout', () => { if (tint != null) sprite.setTint(tint); else sprite.clearTint(); });
                sprite.on('pointerdown', () => { if (!App.blockInput) onClick(); });
            });
        }

        if (isPanicCBMyTurn) {
            myBoardSprites.forEach(({ sprite, card, i }) => {
                if (card._isColt) return;
                // Bič, kterým se právě míří, má vlastní klik (druhý klik = zrušit).
                if (selectedState.adUse && card.id === selectedState.adUse.cardId) return;
                sprite.setTint(0xffff44);
                sprite.on('pointerdown', () => {
                    const hasRealWeapon = me.weapon && me.weapon.id !== -1;
                    const isWeapon = hasRealWeapon && i === 0;
                    const area = isWeapon ? 'weapon' : 'board';
                    const boardIdx = isWeapon ? null : (i - 1);
                    handlePanicCBClick(myIndex, area, boardIdx);
                });
            });
        }

        // High Noon – Daltonové: zvýrazni MODRÉ karty (daltonsCardOk – bez zelených,
        // oranžových, vagonů a Coltu .45) a pošli výběr serveru.
        if (isDaltonsMine) {
            myBoardSprites.forEach(({ sprite, card, i }) => {
                if (card._isColt || !daltonsCardOk(card)) return;
                sprite.setTint(0xffff44);
                sprite.on('pointerdown', () => {
                    const hasRealWeapon = me.weapon && me.weapon.id !== -1;
                    const isWeapon = hasRealWeapon && i === 0;
                    const area = isWeapon ? 'weapon' : 'board';
                    const boardIdx = isWeapon ? null : (i - 1);
                    handlePanicCBClick(myIndex, area, boardIdx);
                });
            });
        }

        // Lee Van Kliff opakující Ragtime na sebe: výběr karty na mém stole řídí server.
        if (isSelfStealMine) {
            myBoardSprites.forEach(({ sprite, card, i }) => {
                if (card._isColt) return;
                sprite.setTint(0xffff44);
                sprite.on('pointerdown', () => {
                    const hasRealWeapon = me.weapon && me.weapon.id !== -1;
                    const isWeapon = hasRealWeapon && i === 0;
                    const area = isWeapon ? 'weapon' : 'board';
                    const boardIdx = isWeapon ? null : (i - 1);
                    handlePanicCBClick(myIndex, area, boardIdx);
                });
            });
        }

        // Cílení na vlastní stůl (viz isGreenStealSelf/isRagtimeSelf výše).
        // Na samotnou aktivovanou zelenou kartu cílit nelze. Bez zvýraznění (jen kurzor).
        if (isGreenStealSelf || isRagtimeSelf) {
            myBoardSprites.forEach(({ sprite, card, i }) => {
                if (card._isColt || (selectedState.greenCardId != null && card.id === selectedState.greenCardId)) return;
                sprite.setInteractive({ useHandCursor: true });
                sprite.on('pointerdown', () => {
                    const hasRealWeapon = me.weapon && me.weapon.id !== -1;
                    const isWeapon = hasRealWeapon && i === 0;
                    const area = isWeapon ? 'weapon' : 'board';
                    const boardIdx = isWeapon ? null : (i - 1);
                    if (isGreenStealSelf) {
                        socket.emit('activate_green_card', { playerIdx: myIndex, cardId: selectedState.greenCardId,
                            target: { targetIdx: myIndex, area, boardIdx, ...(selectedState.gtrExtra || {}) } });
                    } else {
                        socket.emit('discard_extra_choose', { cardIdx: selectedState.cardIndex, targetIdx: myIndex, area, boardIdx });
                    }
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                });
            });
        }

        // ── Velká vlaková loupež: vagony na mém stole (V3) ───────────────────────
        // (a) Obrana: Zavazadlový vůz jako Vedle! / BANG!, Služební a Spací vůz odhazují
        // JINOU modrou kartu (i zbraň) – klikatelné jsou přímo karty, kterými jde platit
        // (gtrReactOptions). (b) Ve vlastním tahu klik na vagon „odhoď" / Spací vůz
        // spustí míření cestou zelených karet (activate_green_card); druhý klik ruší.
        // (c) Spací vůz ve vlastním tahu: nejdřív výběr modré karty, kterou odhodí.
        if (state.gtrTrain) {
            const _gtrReact = !App.blockInput ? gtrReactOptions(state, myIndex) : [];
            const _gtrSlPay = selectedState.action === 'GTR_SLEEPER_PAY' && selectedState.greenCardId != null
                ? gtrBlueSources(state, myIndex, selectedState.greenCardId).map(c => c.id) : [];
            const _gtrTurn = state.phase === 'PLAY' && state.currentPlayerIndex === myIndex && !App.blockInput &&
                selectedState.cardIndex === null && !_lawForced && !_gtrPicking;
            myBoardSprites.forEach(({ sprite, card }) => {
                if (!card || card._isColt) return;
                let tint = null, hover = 0xddffdd, onClick = null;
                // (Kartou, o kterou v Odražené střele jde, se vagonem neplatí – přišel by o ni tak jako tak.)
                const _rx = _ricoDefend && _ricoDefend.cardId === card.id ? null
                    : _gtrReact.find(o => o.payId === card.id);
                if (_rx) {
                    tint = 0xffff44; hover = 0xffff88;
                    onClick = () => {
                        // Fistful – Ruská ruleta: táž karta se jen odhazuje jinou akcí.
                        if (_isRouletteMine) {
                            socket.emit('roulette_discard', { cardId: card.id, fromBoard: true,
                                                              ...(_rx.via !== _rx.payId ? { gtrVia: _rx.via } : {}) });
                            App.blockInput = true;
                            renderUI();
                            return;
                        }
                        if (state.pendingResponse) state.pendingResponse.active = false;
                        socket.emit('respond_to_card', { playerIdx: myIndex, cardIndex: null, boardCardId: card.id,
                                                         ...(_rx.via !== _rx.payId ? { gtrVia: _rx.via } : {}) });
                        App.blockInput = true;
                        renderUI();
                    };
                } else if (_gtrSlPay.includes(card.id)) {
                    tint = 0xffd27a; hover = 0xffe9b0;
                    onClick = () => {
                        selectedState = { cardIndex: null, action: 'SHOOT', greenCardId: selectedState.greenCardId,
                                          gtrExtra: { gtrPay: card.id } };
                        renderUI();
                    };
                } else if (card.railcar && selectedState.greenCardId === card.id) {
                    tint = 0xddffdd;
                    onClick = () => { selectedState = { cardIndex: null, action: null }; renderUI(); };
                } else if (card.railcar && _gtrTurn && selectedState.greenCardId == null && !selectedState.adBand) {
                    const kind = gtrUseKind(state, myIndex, card);
                    if (!kind) return;
                    onClick = () => {
                        if (kind === 'BAGGAGE') selectedState = { cardIndex: null, action: 'SHOOT', greenCardId: card.id, gtrExtra: { gtr: 'bang' } };
                        else if (kind === 'SLEEPER') selectedState = { cardIndex: null, action: 'GTR_SLEEPER_PAY', greenCardId: card.id };
                        else if (kind === 'STEAL') selectedState = { cardIndex: null, action: 'DE_STEAL', greenCardId: card.id, gtrExtra: {} };
                        else if (kind === 'COAL') selectedState = { cardIndex: null, action: 'GREEN_DISCARD', greenCardId: card.id, gtrExtra: {} };
                        else selectedState = { cardIndex: null, action: 'GREEN_SELF', greenCardId: card.id };
                        renderUI();
                    };
                }
                if (!onClick) return;
                sprite.setInteractive({ useHandCursor: true });
                if (sprite.input) sprite.input.cursor = 'pointer';
                if (tint != null) sprite.setTint(tint);
                sprite.on('pointerover', (pointer) => { if (!pointer?.wasTouch) sprite.setTint(hover); });
                sprite.on('pointerout', () => { if (tint != null) sprite.setTint(tint); else sprite.clearTint(); });
                sprite.on('pointerdown', () => { if (!App.blockInput) onClick(); });
            });
        }

        // ── Dodge City: zelené karty na mém stole ──────────────────────────────
        // (a) aktivace ve svém tahu (klik → efekt / míření), (b) Vedle!-zelené jako
        // reakce v RESPOND. Vzhled zeleného okraje je součástí artu karty.
        {
            // Fistful – Laso: zelenou kartu na stole nejde aktivovat (server ji odmítne).
            // Fistful – Právo západu: dokud drží vynucenou kartu, nesmí hráč nic jiného –
            // zelený bang-efekt by jinak vyčerpal limit Bang! (server to odmítne, viz
            // _lawLocked).
            const greenTurn = state.phase === 'PLAY' && state.currentPlayerIndex === myIndex &&
                selectedState.cardIndex === null && !App.blockInput && !isPanicCBMyTurn && !_gtrPicking &&
                !boardDeadFor(state) && !_lawForced;
            // isRespondMiss / _belleIgnoresBoard viz výše (počítá se před kreslením desky,
            // rozhoduje i o tom, jestli se zelená Vedle!-karta smí šedivit).

            myBoardSprites.forEach(({ sprite, card }) => {
                if (card._isColt || card._isWeapon || !card || !card.green) return;

                // (b) Reakce zelenou Vedle!-kartou (Železný plát/Stetson/Sombrero/Bible).
                if (isRespondMiss && card.activate === 'miss' && !App.blockInput) {
                    sprite.setTint(0xffff44);
                    sprite.setInteractive({ useHandCursor: true });
                    if (sprite.input) sprite.input.cursor = 'pointer';   // setInteractive kurzor nepřepíše (viz ř. ~947)
                    sprite.on('pointerover', () => { sprite.setTint(0xffff88); sprite.setScale(scaleMe * 1.06); });
                    sprite.on('pointerout', () => { sprite.setTint(0xffff44); sprite.setScale(scaleMe); });
                    sprite.on('pointerdown', () => {
                        if (_isRouletteMine) {
                            socket.emit('roulette_discard', { cardId: card.id, fromBoard: true });
                        } else {
                            if (state.pendingResponse) state.pendingResponse.active = false;
                            socket.emit('respond_to_card', { playerIdx: myIndex, cardIndex: null, boardCardId: card.id });
                        }
                        App.blockInput = true;
                        renderUI();
                    });
                    return;
                }

                // Zrušení rozjeté aktivace: klik na právě zvolenou zelenou kartu.
                if (selectedState.greenCardId === card.id) {
                    sprite.setTint(0xddffdd);
                    sprite.setInteractive({ useHandCursor: true });
                    if (sprite.input) sprite.input.cursor = 'pointer';   // setInteractive kurzor nepřepíše (viz ř. ~947)
                    sprite.on('pointerdown', () => { selectedState = { cardIndex: null, action: null }; renderUI(); });
                    return;
                }

                if (!greenTurn || selectedState.greenCardId != null || selectedState.adBand) return;
                if (card.activate === 'miss') return;             // Vedle!-zelené jen jako reakce
                if (card._playedTurn === state.turnId) return;    // položená tento tah

                // Je aktivace teď smysluplná? (server stejně validuje)
                const reach = bangEffectReach(card);
                let ok = true;
                if (card.bangEffect && card.range !== 'mass') {
                    ok = true;   // lze vystřelit i na sebe (klik na vlastní postavu) → vždy aktivovatelná
                } else if (card.bangEffect && card.range === 'mass') {
                    ok = state.players.some((pl, idx) => idx !== myIndex && pl.health > 0);
                } else if (card.activate === 'heal_self') {
                    ok = canHeal(me);   // duch se léčit smí
                } else if (card.activate === 'steal_any' || card.activate === 'discard_any') {
                    // Cíl může být soupeř (má kartu) NEBO já sám (moje karta na stole – mimo
                    // tuhle aktivovanou zelenou), pravidla umožňují cílit i na sebe.
                    ok = state.players.some((pl, idx) => idx !== myIndex && isInPlay(pl) &&
                            (pl.hand.length > 0 || (pl.weapon && pl.weapon.id !== -1) || (pl.board || []).length > 0))
                        || (me.weapon && me.weapon.id !== -1)
                        || (me.board || []).some(c => c.id !== card.id);
                }
                if (!ok) return;

                // Žádné permanentní zelené zvýraznění – karta vypadá normálně a teprve
                // po najetí myší se lehce zvětší a podbarví (jako karty v ruce) + ručička.
                // setInteractive kurzor po dřívějším volání (ř. ~947) nepřepíše, proto ho
                // nastavíme napřímo přes input.cursor.
                sprite.setInteractive({ useHandCursor: true });
                if (sprite.input) sprite.input.cursor = 'pointer';
                sprite.on('pointerover', (pointer) => {
                    if (pointer?.wasTouch) return;
                    sprite.setTint(0xddffdd); sprite.setScale(scaleMe * 1.05);
                });
                sprite.on('pointerout', () => { sprite.clearTint(); sprite.setScale(scaleMe); });
                sprite.on('pointerdown', () => {
                    if (card.bangEffect && card.range !== 'mass') {
                        // Míření jako Bang! – cíl vybereš klikem na soupeře (viz addCharInteraction).
                        selectedState = { cardIndex: null, action: 'SHOOT', greenCardId: card.id, reach };
                        renderUI();
                    } else if (card.activate === 'steal_any') {
                        selectedState = { cardIndex: null, action: 'DE_STEAL', greenCardId: card.id };
                        renderUI();
                    } else if (card.activate === 'discard_any') {
                        selectedState = { cardIndex: null, action: 'GREEN_DISCARD', greenCardId: card.id };
                        renderUI();
                    } else if (card.bangEffect && card.range === 'mass') {
                        // Houfnice (masový útok): dvoukrok jako Kulomet/Indiáni – tenhle klik
                        // kartu jen oznaří, spustí ji teprve klik na ODHAZOVACÍ hromádku.
                        selectedState = { cardIndex: null, action: 'GREEN_MASS', greenCardId: card.id };
                        renderUI();
                    } else if (card.activate === 'draw_3' || card.activate === 'heal_self') {
                        // Pony express (lízni 3) i Čutora (uzdrav se): dvoukrok jako Houfnice –
                        // klik kartu jen oznaří, spustí ji teprve potvrzovací klik na
                        // ODHAZOVACÍ hromádku (karta se přitom odhodí).
                        selectedState = { cardIndex: null, action: 'GREEN_SELF', greenCardId: card.id };
                        renderUI();
                    } else {
                        // Bezpečnostní záloha pro případnou jinou „vlastní" zelenou: aktivuj hned.
                        socket.emit('activate_green_card', { playerIdx: myIndex, cardId: card.id, target: null });
                        App.blockInput = true;
                        renderUI();
                    }
                });
            });
        }

        // Čistá logika hratelnosti je v core/playability.js. `me` předáváme explicitně,
        // protože ve spectator módu to NENÍ state.players[myIndex] (viz výpočet `me` výše).
        // Zlatá horečka – Pivo za valoun: Pivo, které nejde zahrát na život (plné životy),
        // jde pořád vyměnit za valoun tlačítkem u karty – svítí tedy jako hratelné
        // (a „Ukončit tah" kvůli němu nebliká). Výběr bez akce řeší decideCardClick.
        // Údolí stínů – Dvojitá rána se vybírá jako první a k ní karta BANG! (bug U): sama
        // hratelná není (cardPlayability – server ji bez karty BANG! nepustí), ale dokud je
        // v ruce karta BANG!, se kterou jde (aimPartners), svítí jako hratelná.
        const getCardPlayability = (card) => {
            // Zapnutý Bandalír (bug V): hrát jde jen karta BANG! nad limit, nic jiného.
            if (selectedState.adBand) return adBandHandOk(card);
            const p = cardPlayability(state, me, myIndex, card);
            if (p === false && card && card.type === "Pivo" && beerNuggetOk(state, myIndex, card)) return true;
            if (p === false && card && card.type === "Dvojitá rána" && state.phase === "PLAY" &&
                aimPartners(state, me, myIndex, card).length > 0) return true;
            return p;
        };
        if (me.hand.length > 0) {
            // Ruka má vlastní řadu i měřítko (na mobilu je pod stolem a větší, na
            // desktopu je handY = myBaseY a scaleHand = scaleMe, tedy dnešní stav).
            const handY = L.handY;
            const scaleHand = L.scaleHand;
            // Rozteč i začátek řady počítá core/layout.js (myHandRow) – stejnou funkci
            // volá positions.js, takže se zacílení animací nemůže rozejít s renderem.
            // Na mobilu je pás přes celou šířku a ruka se v něm vystředí (handAlign).
            const handRow = myHandRow(L, me.hand.length);
            const handAreaStart = handRow.startX;
            const spacing = handRow.spacing;

            App.gatedSlotPos = {};   // přepočítáme rezervované sloty letících líznutí
            me.hand.forEach((card, index) => {
                let posX = handAreaStart + (index * spacing);
                // Karta ještě letí do ruky (staging) – slot necháme prázdný, objeví se
                // až po dosednutí své animace. Přesnou pozici slotu si zapamatuje
                // retargetDrawAnims, aby karta dosedla přesně sem.
                if (App.pendingDrawIds.has(card.id)) {
                    App.gatedSlotPos[card.id] = { x: posX, y: handY };
                    return;
                }
                // Smrt: karta z tohoto slotu už odletěla do odhozu. Slot zůstává
                // prázdný – ruka se během odhazování nepřeskládá (viz deathHandHide).
                if (App.deathHandHide[myIndex]?.has(index)) return;
                const isMySidMode = selectedState.sidKetchum !== undefined;
                const isStagedCard = isMySidMode && selectedState.sidKetchum?.stagedIdx === index;
                // „Odhoď další kartu" (Dodge City): hlavní (hraná) karta se zmenší jako u
                // Sida Ketchuma, hráč pak klikne na jinou kartu (cenu). Ostatní se zvýrazní.
                const isDiscardAnother = state.phase === "DISCARD_ANOTHER" && state.pendingDiscardAnother?.playerIdx === myIndex;
                const isDAmain = isDiscardAnother && card.id === state.pendingDiscardAnother.mainCardId;
                // Fistful – Právo západu: vynucenou kartou se platit ani vyměňovat nedá
                // (odhodila by se, ne zahrála) – server ji odmítne, takže se v režimech
                // ceny (Sid, Doc, José, Uncle Will, „odhoď další kartu", Ranč) nesmí
                // nabízet. Ptá se stejným helperem jako server, viz core/playability.js.
                const _lawProt = lawProtectedCard(state, me, myIndex, card);
                // Fistful – Odstřelovač: „cenou" smí být JEN druhá karta Bang! (u Calamity
                // Janet i Vedle!) – server jiný klik ignoruje, takže se ani nesmí nabízet.
                const _payOk = !isDiscardAnother || isDAmain ||
                    (!_lawProt && (state.pendingDiscardAnother.effect !== 'sniper' ||
                     bangCardFromHand(state, me, myIndex, card)));
                // Uncle Will: nabitá schopnost čeká na kartu, kterou zahraje jako
                // Hokynářství (stejný režim jako José/Doc).
                // (Claus "The Saint" tudy NECHODÍ – rozděluje odkrytou řadu uprostřed
                // stolu, ruky se to netýká a její indexy s ní nemají nic společného.)
                const isWillActive = !!selectedState.will;
                // Uncle Will × Želízka (High Noon): karta jde Z RUKY ven, takže smí být
                // jen zvolené barvy – jinou server odmítne. Bez tohohle zůstalo UI po
                // kliknutí zamčené (bug 68). Ptá se stejným predikátem jako server i bot.
                const _willPayOk = isWillActive && willPayOk(state, me, myIndex, card);
                // Doc Holyday: jako Sid – v aktivním režimu jsou všechny karty červené,
                // vybrané (2) se zmenší a zašednou. José: modré karty se zvýrazní.
                const isDocActive = !!selectedState.doc;
                const isDocStaged = isDocActive && selectedState.doc.staged.includes(index);
                const isJoseBlue = !!selectedState.jose && isBlueCard(card);
                // Divoký západ – Lee Van Kliff: nabitá schopnost čeká na kartu BANG!
                // (pod Zúčtováním na libovolnou). Stejná řeč jako u ceny „odhoď další
                // kartu": platné karty červeně, ostatní zašedle.
                const _lvkPayMode = !!selectedState.lvk && selectedState.lvk.cardId == null;
                const _lvkPayOk = _lvkPayMode && lvkPayOk(state, me, myIndex, card);
                // Údolí stínů – Dvojitá rána (bug U): vybraná čeká na kartu BANG! – ty, se
                // kterými jde, svítí žlutě (jako volba v obraně), zbytek ruky zašedne.
                // Připojená ke kartě BANG! zůstává vysunutá vedle ní (`_isAimAttached`).
                const _isAimCard = !!_aimSel && card.id === _aimSel.id;
                const _aimPartner = _aimPicking && !_isAimCard && aimPartnerOk(state, me, myIndex, card, _aimSel);
                const _aimGrey = _aimPicking && !_isAimCard && !_aimPartner;
                const _isAimAttached = _aimAttached && _isAimCard;
                // Fistful – Ranč: po fázi lízání se z ruky vybírá, co vyměnit. Označená karta
                // se zmenší a zašedne – stejná řeč jako u Sida/Doca („tahle jde pryč“).
                const isRanchMine = state.phase === "RANCH" && state.pendingRanch?.playerIdx === myIndex;
                const isRanchPicked = isRanchMine && App.ranchSel.has(card.id);
                // Údolí stínů – kolečko voleb (Divoká banda, Tornádo, Poker): na řadě jsem já,
                // celá ruka je klikací (světle modře) a označené karty se zmenší a zašednou –
                // stejná řeč jako u Ranče. Kdo už volil a čeká na ostatní (Tornádo, Poker),
                // má své vybrané karty zašedlé, ať ví, co půjde pryč.
                const _vosR = state.pendingVosRound;
                const isVosMine = !!_vosR && !_vosR.pool && (_vosR.waiting || []).includes(myIndex) &&
                    ['BANDIDOS_DISCARD', 'TORNADO_PICK', 'POKER_PICK'].includes(state.phase);
                const _vosDone = !!_vosR && (_vosR.picks || []).some(pk => pk.playerIdx === myIndex && pk.cardIds.includes(card.id));
                const isVosPicked = (isVosMine && App.vosSel.has(card.id)) || _vosDone;
                const cScale = (isStagedCard || isDAmain || isDocStaged || isRanchPicked || isVosPicked) ? scaleHand * 0.88 : scaleHand;
                let cSprite = gameScene.add.image(posX, handY, getTex(card.id))
                    .setScale(cScale)
                    .setAngle(0);
                if (isDAmain) {
                    // Hlavní (hraná) karta jde kliknout pro ZRUŠENÍ „odhoď další kartu".
                    cSprite.setInteractive({ useHandCursor: true });
                } else if (!isStagedCard) {
                    cSprite.setInteractive({ useHandCursor: true });
                }

                const isMySidActive = selectedState.sidKetchum !== undefined ||
                                    state.sidKetchumPending?.playerIdx === myIndex;

                // playable musí být definováno PŘED prvním použitím (viz _isResponsePlayable)
                const playable = isStagedCard ? null : getCardPlayability(card, index);
                const baseScale = scaleHand;

                if (state.phase === "DISCARD" && state.currentPlayerIndex === myIndex) cSprite.setTint(0xff6666);
                if (isMySidActive) cSprite.setTint(0xff6666);
                if (isDocActive) cSprite.setTint(0xff6666);   // Doc: všechny karty červené (jako Sid)
                // Uncle Will: platné karty červeně, ostatní zašedle (jako u ceny „odhoď další kartu").
                if (isWillActive) cSprite.setTint(_willPayOk ? 0xff6666 : 0x777777);
                if (isStagedCard) cSprite.setTint(0xbbbbbb);

                // „Odhoď další kartu": hlavní (zmenšená) karta zašedne, ostatní červeně
                // (vyber cenu) – stejné zvýraznění jako u odhazování Sida Ketchuma.
                if (isDiscardAnother) cSprite.setTint(isDAmain ? 0xbbbbbb : (_payOk ? 0xff6666 : 0x777777));
                // Doc: vybrané (2) karty zašednou; José Delgado: modré karty žlutě.
                if (isDocStaged) cSprite.setTint(0xbbbbbb);
                if (isJoseBlue) cSprite.setTint(0xffff44);
                if (_lvkPayMode) cSprite.setTint(_lvkPayOk ? 0xff6666 : 0x777777);
                if (_aimPartner) cSprite.setTint(0xffff44);
                if (_aimGrey) cSprite.setTint(0x777777);
                // Ranč: celá ruka je klikací (světle modře), označené karty zašednou.
                if (isRanchMine) cSprite.setTint(isRanchPicked ? 0xbbbbbb : 0xaaddff);
                if (isVosMine) cSprite.setTint(isVosPicked ? 0xbbbbbb : 0xaaddff);
                else if (_vosDone) cSprite.setTint(0xbbbbbb);
                // Fistful – Právo západu: v režimech ceny je vynucená karta mimo hru.
                // Ve fázi PLAY (Sid/Doc/José/Will) ji stejně přebije zlatá níž; ve fázích
                // DISCARD_ANOTHER a RANCH je tohle jediné, co ji odliší.
                const _lawCostMode = isMySidActive || isDocActive || isWillActive ||
                    !!selectedState.jose || isRanchMine;
                if (_lawProt && !isDAmain && _lawCostMode) cSprite.setTint(0x777777);

                // Pivo jako záchrana při posledním životě (RESPOND nebo DYNAMITE_DAMAGE).
                // Reverend (High Noon) Pivo zakazuje i tady → nezvýrazňovat (klik ho také
                // nepustí, viz decideCardClick v core/selection.js).
                const _aliveNow = inPlayCount(state.players);   // duch se počítá (Město duchů)
                const _isLastLifeBeer = card.type === "Pivo" && me.health === 1 && _aliveNow > 2 && !isMySidActive &&
                    !beerBlockedFor(state) &&
                    ((state.phase === "RESPOND" && state.pendingResponse?.active && state.pendingResponse.targetIdx === myIndex
                      && !state.pendingResponse.ricochet) ||
                     (state.phase === "DYNAMITE_DAMAGE" && state.pendingDynamiteDamage?.playerIdx === myIndex) ||
                     (state.phase === "NOON_DAMAGE" && state.pendingNoonDamage?.playerIdx === myIndex));
                if (_isLastLifeBeer) cSprite.setTint(0xffff44);

                // Fistful – Právo západu: vynucená karta svítí zlatě, dokud ji hráč nezahraje
                // (do té doby nejde ukončit tah – viz tlačítko níž). Zlatá se nastavuje
                // až ÚPLNĚ NAKONEC (viz níž), aby přebila každé jiné zvýraznění – hráč
                // musí pořád vidět, která karta ho drží, i když si zrovna vybral jinou.
                const _isLawForced = !isStagedCard && _lawForced?.card?.id === card.id;

                // Zvýraznění VŠECH hratelných karet v RESPOND (Vedle!, Bang!, pivo, ...)
                const _isResponsePlayable = !isMySidActive && playable === true && !isStagedCard &&
                    state.phase === "RESPOND" && state.pendingResponse?.active &&
                    state.pendingResponse.targetIdx === myIndex;
                if (_isResponsePlayable) cSprite.setTint(0xffff44);
                // Fistful – Ruská ruleta: stejná řeč jako obrana – svítí jen karty
                // s efektem Vedle! (odhod je povinný, nic jiného kliknout nejde).
                const _isRoulettePick = !isMySidActive && playable === true && !isStagedCard &&
                    state.phase === "ROULETTE_DISCARD" && state.pendingRoulette?.playerIdx === myIndex;
                if (_isRoulettePick) cSprite.setTint(0xffff44);
                // Divoký západ – Youl Grinner: dát mu kartu je povinné a vybírá si ji
                // dávající, takže svítí CELÁ ruka.
                const _isGrinnerPick = !isMySidActive && playable === true && !isStagedCard &&
                    state.phase === "GRINNER_GIVE" && state.pendingGrinner?.queue?.[0] === myIndex;
                if (_isGrinnerPick) cSprite.setTint(0xffff44);
                // Divoký západ – Miláček Valentýn: odhazuje se CELÁ ruka, takže svítí
                // taky celá – jen se kliká kartu po kartě (bug 35).
                const _isValentinePick = !isMySidActive && playable === true && !isStagedCard &&
                    state.phase === "VALENTINE_DISCARD" && state.pendingValentine?.playerIdx === myIndex;
                if (_isValentinePick) cSprite.setTint(0xffff44);
                // Zlatá horečka – Dutch Will: svítí JEN právě líznuté karty (ne celá ruka),
                // které karty to jsou, říká pendingDutchDiscard.cardIds přes cardPlayability.
                const _isDutchPick = !isMySidActive && playable === true && !isStagedCard &&
                    state.phase === "DUTCH_DISCARD" && state.pendingDutchDiscard?.playerIdx === myIndex;
                if (_isDutchPick) cSprite.setTint(0xffff44);
                // Údolí stínů – Brokovnice: odhazuje se karta „dle svého výběru" → svítí celá ruka.
                const _isShotgunPick = !isMySidActive && playable === true && !isStagedCard &&
                    state.phase === "SHOTGUN_DISCARD" && state.pendingShotgun?.playerIdx === myIndex;
                if (_isShotgunPick) cSprite.setTint(0xffff44);
                // Údolí stínů – Limonádový Jim: za cizí Pivo smí odhodit libovolnou kartu.
                const _isLemonadePick = !isMySidActive && playable === true && !isStagedCard &&
                    state.phase === "LEMONADE_OFFER" && state.pendingLemonade?.playerIdx === myIndex;
                if (_isLemonadePick) cSprite.setTint(0xffff44);
                // Údolí stínů – okno úniku: svítí Útěk (a u Micka Defendera karty Vedle!).
                const _isEvadePick = !isMySidActive && playable === true && !isStagedCard &&
                    state.phase === "EVADE_OFFER" && state.pendingEvade?.targetIdx === myIndex;
                if (_isEvadePick) cSprite.setTint(0xffff44);
                // Údolí stínů – okno záchrany: zachránci svítí Obětavý skok.
                const _isSavePick = !isMySidActive && playable === true && !isStagedCard &&
                    state.phase === "SAVE_OFFER" && state.pendingSave?.saverIdx === myIndex;
                if (_isSavePick) cSprite.setTint(0xffff44);
                // Velká vlaková loupež: modrá karta z ruky, kterou jde zaplatit Služební / Spací
                // vůz (obrana, Ruská ruleta, BANG! navíc). Kartou, která se brání sama, se neplatí.
                const _gtrRx = state.gtrTrain && !App.blockInput && !isStagedCard && !isMySidActive && playable !== true
                    ? gtrReactOptions(state, myIndex).find(o => o.payId === card.id) || null : null;
                const _gtrSlHand = selectedState.action === 'GTR_SLEEPER_PAY' && selectedState.greenCardId != null &&
                    !App.blockInput && gtrBlueSources(state, myIndex, selectedState.greenCardId).some(c => c.id === card.id);
                const _gtrHandPay = !!_gtrRx || _gtrSlHand;
                if (_gtrHandPay) cSprite.setTint(0xffff44);
                // Kombinovaný flag: karta musí zůstat žlutá i po hover-out
                const _keepHighlight = _gtrHandPay || _isLastLifeBeer || _isResponsePlayable || _isRoulettePick ||
                                       _isGrinnerPick || _isValentinePick || _isDutchPick ||
                                       _isShotgunPick || _isLemonadePick || _isEvadePick || _isSavePick ||
                                       _aimPartner || _isLawForced;

                // Vybraná karta se vysune – s připojenou Dvojitou ranou obě (hrají se spolu).
                const _isSelected = selectedState.cardIndex === index || _isAimAttached ||
                    (selectedState.adDuck != null && selectedState.adDuck === card.id);
                if (_isSelected) {
                    cSprite.y -= 20;
                    cSprite.setTint(0xddffdd);
                }
                // Zlatá vynucené karty (Právo západu) má přednost přede vším ostatním –
                // i před zeleným zvýrazněním právě vybrané karty (ta se pozná vysunutím).
                if (_isLawForced) cSprite.setTint(0xffcc33);

                // Velká vlaková loupež: platím stanici – svítí karty, kterými to jde, zbytek zašedne.
                const _gtrPaying = gtrPayingCost() != null;
                const _gtrHandRole = _gtrPaying ? gtrTableRole(myIndex, card, 'hand') : null;
                const _gtrHandTint = !_gtrPaying ? null : _gtrHandRole ? _gtrHandRole.tint : 0x777777;
                if (_gtrPaying) {
                    cSprite.setTint(_gtrHandTint);
                    if (_gtrHandRole?.picked) cSprite.y -= 20;
                }

                // Reflow slide: když se změnil počet karet, ostatní dokloužou na nové místo
                // místo skoku. Staged (Sid) / zmenšenou hlavní kartu nekloužeme – mají vlastní transformaci.
                // AŽ ZA obarvením – reflowCard si tint ze statické karty přebírá, aby ho
                // klouzající karta neztratila.
                if (!isStagedCard && !isDAmain && !isDocStaged && !isRanchPicked) {
                    reflowCard('h' + card.id, cSprite, posX, handY, getTex(card.id), scaleHand, 0);
                }

                let isHovered = false;
                cSprite._zoomKey = card.id;

                cSprite.on('pointerover', (pointer) => {
                    // Dotyk: „pointerover" naskočí už při ťuknutí a Phaser k němu nepošle
                    // „pointerout" → karta by zůstala zvětšená/podbarvená, i když nic nedržíš.
                    // Na dotykovém zařízení proto hover efekt (zoom i zvětšení) přeskoč.
                    if (pointer?.wasTouch) return;
                    startCardZoom(getTex(card.id), card.id);
                    isHovered = true;
                    if (_gtrPaying) { if (_gtrHandRole) cSprite.setScale(baseScale * 1.05); return; }
                    // Údolí stínů – kolečko voleb: barva (modrá = vybírej, šedá = označeno)
                    // zůstává, hover kartu jen trochu zvětší (jako u Ranče).
                    if (isVosMine || _vosDone) { if (!isVosPicked) cSprite.setScale(baseScale * 1.05); return; }
                    if (isMySidActive || isDocActive || isWillActive || isRanchMine || state.phase === "DISCARD") return;
                    // „Odhoď další kartu": drž červené zvýraznění ceny i při hoveru (jako Sid).
                    if (isDiscardAnother) { if (!isDAmain) cSprite.setScale(baseScale * 1.05); return; }
                    if (_isSelected) return;
                    if (_aimGrey) return;   // Dvojitá rána s ní nejde – zůstává šedá

                    if (_isLawForced) {
                        cSprite.setTint(0xffdd77); // světlejší zlatá při hoveru
                        cSprite.setScale(baseScale * 1.05);
                    } else if (_keepHighlight) {
                        cSprite.setTint(0xffff88); // světlejší žlutá při hoveru
                        cSprite.setScale(baseScale * 1.05);
                    } else if (playable === false) {
                        cSprite.setTint(0xff6666);
                        cSprite.setScale(baseScale * 1.05);
                    } else if (playable === true || playable === null) {
                        cSprite.setTint(0xddffdd);
                        cSprite.setScale(baseScale * 1.05);
                    }
                });

                cSprite.on('pointerout', () => {
                    scheduleZoomFade();
                    isHovered = false;
                    if (_gtrPaying) { cSprite.setScale(baseScale); cSprite.setTint(_gtrHandTint); return; }
                    // Zlatá (Právo západu) drží i nad vybranou kartou – jen měřítko zpět.
                    if (_isLawForced) { cSprite.setScale(baseScale); cSprite.setTint(0xffcc33); return; }
                    if (isVosMine || _vosDone) {
                        cSprite.setScale(isVosPicked ? baseScale * 0.88 : baseScale);
                        cSprite.setTint(isVosPicked ? 0xbbbbbb : 0xaaddff);
                        return;
                    }
                    if (_isSelected) return;
                    cSprite.setScale((isDAmain || isDocStaged || isRanchPicked) ? baseScale * 0.88 : baseScale);
                    if (_aimGrey) { cSprite.setTint(0x777777); return; }
                    if (isRanchMine) { cSprite.setTint(isRanchPicked ? 0xbbbbbb : 0xaaddff); return; }
                    if (isDiscardAnother) { cSprite.setTint(isDAmain ? 0xbbbbbb : 0xff6666); return; }
                    if (isDocActive) { cSprite.setTint(isDocStaged ? 0xbbbbbb : 0xff6666); return; }
                    if (isWillActive) { cSprite.setTint(0xff6666); return; }
                    if (state.phase === "DISCARD" && state.currentPlayerIndex === myIndex) { cSprite.setTint(0xff6666); return; }
                    if (isMySidActive) { cSprite.setTint(0xff6666); return; }
                    if (_keepHighlight) { cSprite.setTint(0xffff44); return; }
                    cSprite.clearTint();
                });

                cSprite.on('pointerdown', () => {
                    // Zamčený vstup (běží animace po předchozím kliku / míchání) = ignoruj.
                    // Hlavní cesta to řeší přes decideCardClick(blockInput) níž, ale větve
                    // „odhoď další kartu"/José/Doc jdou mimo ni – bez tohohle šel v mezidobí
                    // odeslat druhý klik (a zvýraznění zůstalo svítit až do příchodu stavu).
                    if (App.blockInput) return;
                    if (_gtrPaying) { if (_gtrHandRole) _gtrHandRole.onClick(); return; }
                    if (_gtrSlHand) {   // Spací vůz: zaplaceno kartou z ruky → míření
                        selectedState = { cardIndex: null, action: 'SHOOT', greenCardId: selectedState.greenCardId,
                                          gtrExtra: { gtrPay: card.id } };
                        renderUI();
                        return;
                    }
                    if (_gtrRx) {
                        const via = { gtrVia: _gtrRx.via };
                        if (state.phase === 'ROULETTE_DISCARD') {
                            socket.emit('roulette_discard', { cardId: card.id, fromBoard: true, ...via });
                        } else {
                            if (state.pendingResponse) state.pendingResponse.active = false;
                            socket.emit('respond_to_card', { playerIdx: myIndex, cardIndex: null, boardCardId: card.id, ...via });
                        }
                        App.blockInput = true;
                        renderUI();
                        return;
                    }
                    // Fistful – Právo západu: vynucenou kartou se platit ani vyměňovat nedá
                    // (server klik zahodí) – v režimech ceny na ni klik nedělá nic.
                    if (_lawProt && !isDAmain && _lawCostMode) return;
                    // „Odhoď další kartu": klik na hlavní kartu = zrušit; na jinou = zaplatit.
                    if (isDiscardAnother) {
                        if (isDAmain) {
                            socket.emit('cancel_discard_another');
                            App.blockInput = true;
                            renderUI();
                            return;
                        }
                        if (!_payOk) return;   // Odstřelovač: jen druhý Bang! / Právo západu
                        socket.emit('discard_another_card', { playerIdx: myIndex, extraCardIdx: index });
                        App.blockInput = true;
                        renderUI();
                        return;
                    }
                    // Uncle Will: klik = zahraj tuhle kartu jako Hokynářství (1×/tah).
                    if (isWillActive) {
                        if (!_willPayOk) return;   // Želízka / Právo západu – server by ji odmítl
                        socket.emit('uncle_will', { cardIdx: index });
                        selectedState = { cardIndex: null, action: null };
                        App.blockInput = true;
                        renderUI();
                        return;
                    }
                    // José Delgado: klik na modrou kartu = odhoď ji → lízni 2.
                    if (selectedState.jose) {
                        if (isBlueCard(card)) {
                            socket.emit('jose_delgado', { cardIdx: index });
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                        }
                        return;
                    }
                    // Ozbrojení a nebezpeční – Bass Greeves: klik = odhoď tuhle kartu → 2 ⛁
                    // na jedno místo (pak fáze AD_PLACE). Vynucenou kartu (Právo západu) ne.
                    if (selectedState.adBass) {
                        if (adBassCardOk(state, myIndex, card)) {
                            socket.emit('ad_bass', { cardId: card.id });
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                        }
                        return;
                    }
                    // Doc Holyday: klik postupně označí 2 karty; po druhé se zapne míření (SHOOT).
                    if (selectedState.doc) {
                        const st = selectedState.doc.staged;
                        const at = st.indexOf(index);
                        if (at !== -1) st.splice(at, 1);           // odznač
                        else if (st.length < 2) st.push(index);    // označ (max 2)
                        if (st.length === 2) { selectedState.action = 'SHOOT'; selectedState.reach = undefined; }
                        else { selectedState.action = null; }
                        renderUI();
                        return;
                    }
                    // Rozhodnutí je čistá funkce (core/selection.js); zde jen vykonáme efekty.
                    const intent = decideCardClick({
                        state, me, myIndex, selectedState, card, index,
                        blockInput: App.blockInput, isMySidActive, playable,
                    });
                    switch (intent.type) {
                        case 'NONE':
                            return;
                        case 'RENDER':
                            renderUI();
                            return;
                        case 'DESELECT':
                            // Zapnutý Bandalír zrušení výběru karty přežije (vypíná se klikem na něj).
                            selectedState = { cardIndex: null, action: null,
                                              ...(selectedState.adBand ? { adBand: true } : {}) };
                            renderUI();
                            return;
                        // Údolí stínů – Dvojitá rána (bug U): vybrat ji (čeká na kartu BANG!)…
                        case 'AIM_ARM':
                            selectedState = { cardIndex: intent.index, action: 'AIM', aim: intent.cardId };
                            renderUI();
                            return;
                        // …a připojit k ní kartu BANG!, se kterou se pak míří jako obvykle.
                        case 'AIM_PICK':
                            selectedState = { cardIndex: intent.index, action: 'SHOOT', aim: intent.aimCardId,
                                              reach: bangEffectReach(me.hand[intent.index]) };
                            renderUI();
                            return;
                        case 'VOS_ROUND_TOGGLE':
                            // Údolí stínů – kolečko voleb: jen označit/odznačit, odesílá
                            // tlačítko (viz drawVosRoundButtons). Víc karet, než se vybírá,
                            // označit nejde – nová vytlačí nejstarší (Poker = jen 1, bug 82).
                            {
                                const _cap = vosRoundPickCount(state.pendingVosRound?.kind, (me.hand || []).length);
                                const _next = vosToggleCapped([...App.vosSel], intent.cardId, _cap);
                                App.vosSel.clear();
                                _next.forEach(id => App.vosSel.add(id));
                            }
                            renderUI();
                            return;
                        case 'RANCH_TOGGLE':
                            // Fistful – Ranč: druhý klik označení zruší. Seznam se odesílá až
                            // tlačítkem „VYMĚNIT“, tady se jen překresluje.
                            if (App.ranchSel.has(intent.cardId)) App.ranchSel.delete(intent.cardId);
                            else App.ranchSel.add(intent.cardId);
                            renderUI();
                            return;
                        case 'ROULETTE_DISCARD':
                            // Fistful – Ruská ruleta: odhod je povinný, žádné potvrzení.
                            socket.emit('roulette_discard', { cardId: intent.cardId, fromBoard: false });
                            optimisticRemoveCard(intent.index);
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'LVK_PAY': {
                            // Divoký západ – Lee Van Kliff: karta BANG! je vybraná.
                            // Efekt bez cíle (Pivo, Hokynářství, Rvačka…) se posílá
                            // rovnou, cílený čeká na klik na postavu.
                            if (state._lastBrown && state._lastBrown.aim) {
                                selectedState = { cardIndex: null, action: null, lvk: { cardId: intent.cardId } };
                                renderUI();
                                return;
                            }
                            socket.emit('lee_van_kliff', { cardId: intent.cardId, targetIdx: null });
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        }
                        case 'FLINT_EXCHANGE':
                            // Divoký západ – Flint Westwood: cíl je vybraný, tohle je
                            // jeho karta na výměnu.
                            socket.emit('flint_westwood', { targetIdx: intent.targetIdx, cardId: intent.cardId });
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'GRINNER_GIVE':
                            // Divoký západ – Youl Grinner: dát kartu je povinné, žádné potvrzení.
                            socket.emit('grinner_give', { cardId: intent.cardId });
                            optimisticRemoveCard(intent.index);
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'VALENTINE_DISCARD':
                            // Divoký západ – Miláček Valentýn: odhoz je povinný, žádné potvrzení.
                            socket.emit('valentine_discard', { cardId: intent.cardId });
                            optimisticRemoveCard(intent.index);
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'DUTCH_DISCARD':
                            // Zlatá horečka – Dutch Will: odhoz jedné z právě líznutých karet
                            // (pořád fáze 1). Taky povinný, takže bez potvrzení.
                            socket.emit('dutch_discard', { cardId: intent.cardId });
                            optimisticRemoveCard(intent.index);
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'VOS_PICK':
                            // Údolí stínů – Brokovnice: odhoz je povinný, bez potvrzení.
                            // `playerIdx` hlídá server/guard.js proti opožděnému kliku.
                            socket.emit('vos_pick', { cardIds: [intent.cardId], playerIdx: myIndex });
                            optimisticRemoveCard(intent.index);
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'VOS_EVADE':
                            // Údolí stínů – okno úniku: klik na Útěk / kartu Vedle! (Mick)
                            // = vyhnout se efektu (odmítnutí je tlačítko).
                            socket.emit('vos_evade', { cardId: intent.cardId, playerIdx: myIndex });
                            optimisticRemoveCard(intent.index);
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'VOS_SAVE':
                            // Údolí stínů – okno záchrany: klik na Obětavý skok = zabránit
                            // ztrátě života (odmítnutí je tlačítko).
                            socket.emit('vos_save', { use: true, playerIdx: myIndex });
                            optimisticRemoveCard(intent.index);
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'VOS_LEMONADE':
                            // Údolí stínů – Limonádový Jim: klik na kartu = odhodit ji za
                            // +1 život (banner nahoře to říká, odmítnutí je tlačítko).
                            socket.emit('vos_lemonade', { cardId: intent.cardId, playerIdx: myIndex });
                            optimisticRemoveCard(intent.index);
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'SID_STAGE':
                            selectedState.sidKetchum = { stagedIdx: intent.index, stagedId: intent.cardId };
                            renderUI();
                            return;
                        case 'SID_DISCARD_BOTH':
                            socket.emit('sid_ketchum_discard_both', { playerIdx: myIndex, cardIdx1: intent.cardIdx1, cardIdx2: intent.cardIdx2 });
                            optimisticRemoveCard(Math.max(intent.cardIdx1, intent.cardIdx2));
                            optimisticRemoveCard(Math.min(intent.cardIdx1, intent.cardIdx2));
                            selectedState.sidKetchum = undefined;
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'BEER_DYNAMITE_SAVE':
                            socket.emit('beer_dynamite_save', { playerIdx: myIndex, cardIdx: intent.index });
                            optimisticRemoveCard(intent.index);
                            selectedState = { cardIndex: null, action: null }; // resetuje i sidKetchum
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'BEER_NOON_SAVE':
                            socket.emit('beer_noon_save', { playerIdx: myIndex, cardIdx: intent.index });
                            optimisticRemoveCard(intent.index);
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'UNPLAYABLE_FLASH':
                            cSprite.setTint(0xff2222);
                            gameScene.time.delayedCall(500, () => {
                                if (cSprite.scene && selectedState.cardIndex !== index) {
                                    if (_aimGrey) {
                                        cSprite.setTint(0x777777);   // k Dvojité ráně nejde
                                    } else if (isHovered) {
                                        cSprite.setTint(0xff6666);
                                    } else {
                                        cSprite.clearTint();
                                    }
                                }
                            });
                            return;
                        case 'RESPOND_BEER':
                            socket.emit('respond_with_beer', { playerIdx: myIndex, cardIdx: intent.index });
                            optimisticRemoveCard(intent.index);
                            if (state.pendingResponse) state.pendingResponse.active = false;
                            selectedState = { cardIndex: null, action: null }; // resetuje i sidKetchum
                            App.blockInput = true;
                            renderUI();
                            return;
                        case 'RESPOND': {
                            // Ozbrojení a nebezpeční – Skrč se!, které jde vylepšit: klik ho jen
                            // připraví (druhý klik zruší), zahraje ho až žetony nebo klik na
                            // odhazovací balíček (adDuckPlay).
                            if (adDuckCardOk(card)) {
                                selectedState = selectedState.adDuck === card.id ? { cardIndex: null, action: null }
                                    : { cardIndex: null, action: null, adDuck: card.id, adPay: [] };
                                renderUI();
                                return;
                            }
                            if (state.pendingResponse) state.pendingResponse.active = false;
                            socket.emit('respond_to_card', { playerIdx: myIndex, cardIndex: intent.index });
                            optimisticRemoveCard(intent.index);
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            renderUI();
                            return;
                        }
                        case 'DISCARD': {
                            socket.emit('discard_card', intent.index);
                            optimisticRemoveCard(intent.index);
                            // Sean Mallory (Dodge City) drží až 10 karet místo počtu životů,
                            // Nábojový pás (Zlatá horečka) zvedá limit na 8 – zrcadlo _handLimit (logic.js).
                            const _limit = hasAbility(me, "Sean Mallory") ? 10
                                : (gearOnFor(state, myIndex, 'ZH_NABOJOVY_PAS') ? Math.max(me.health, 8) : me.health);
                            if (me.hand.length <= _limit) {
                                state.phase = "TRANSITIONING";
                                App.blockInput = true;
                            }
                            renderUI();
                        }
                            return;
                        case 'SELECT':
                            selectedState.cardIndex = intent.index;
                            selectedState.action = intent.action;
                            delete selectedState.gtrSteam;   // Plnou parou vpřed: volba patří kartě
                            // Velká vlaková loupež – Vodojem: vagon se vybírá klikem ve vlaku
                            // (v kompaktním režimu v okně „Vlak") a tím se karta zahraje.
                            if (intent.action === 'GTR_WATER') {
                                App.gtrTrain = { mode: 'water', cardIdx: intent.index, carIdx: null,
                                                 advance: false, pay: [] };
                            } else {
                                App.gtrTrain = null;
                            }
                            App.gtrBlazeExempt = null;   // volba Sgt. Blaze patří kartě
                            // Fistful – Odstřelovač: nabití patří KONKRÉTNÍ kartě, výběr
                            // jiné ho ruší (jinak by zůstalo viset u karty, se kterou už
                            // pravidla Odstřelovače nenabízejí).
                            delete selectedState.sniper;
                            // Divoký západ – Zúčtování: „hrát jako Bang!" patří KONKRÉTNÍ
                            // kartě, výběr jiné ho ruší (stejně jako u Odstřelovače).
                            delete selectedState.showdown;
                            // Údolí stínů: Dvojitá rána i míření Roztříštěné kulky patří
                            // KONKRÉTNÍ kartě – výběr jiné je ruší.
                            delete selectedState.aim;
                            delete selectedState.fanning;
                            // Dostřel pro míření: u karet s bang-efektem (Úder) se liší od
                            // zbraně (undefined = dostřel zbraně, číslo, nebo Infinity).
                            selectedState.reach = bangEffectReach(card);
                            renderUI();
                            return;
                    }
                });

                gameScene.cardsSprites.add(cSprite);
            });
        }

        // Slot tlačítka schopnosti (_abilX/L.btnAbilY) je JEDEN a všechna tlačítka postav
        // se do něj kreslí přes sebe. Divoký západ – Lady Růže z Texasu do něj přidala
        // první nabídku, která NENÍ schopností postavy: je to událost, takže se může
        // potkat s kteroukoli postavou a platí desítky tahů. Zabrat slot natrvalo nesmí,
        // proto tlačítku postavy ustupuje – kreslí se, jen když slot nikdo nezabral.
        let _abilSlotUsed = false;
        if (state.phase === "PLAY" && (!state.pendingResponse?.active) &&
        state.currentPlayerIndex === myIndex &&
        selectedState.sidKetchum === undefined &&
        state.sidKetchumPending?.playerIdx !== myIndex) {
            const sidCanHeal = hasAbility(me, "Sid Ketchum") &&
                me.hand.filter(c => !c._placeholder).length >= 2 &&
                canHeal(me);
            // Zelená karta na mém stole, kterou lze teď aktivovat, se počítá jako
            // hratelná akce (blikání „Ukončit tah" pak nemá smysl). Zrcadlí `ok`-logiku
            // aktivace zelených karet výše v drawMyArea.
            // Fistful – Laso: karty na stole nemají efekt, takže se ani zelená
            // aktivovat nedá (zrcadlí greenTurn níže). Bez toho zůstalo „Ukončit
            // tah" nebliká, i když hráč neměl co zahrát (bug 18).
            const hasPlayableGreen = !boardDeadFor(state) && (me.board || []).some(card => {
                if (!card || !card.green) return false;
                if (card.activate === 'miss') return false;        // Vedle!-zelené jen jako reakce
                if (card._playedTurn === state.turnId) return false; // položená tento tah
                const reach = bangEffectReach(card);
                if (card.bangEffect && card.range !== 'mass') {
                    return state.players.some((pl, idx) => idx !== myIndex && pl.health > 0 && computeCanHit(state, myIndex, idx, reach));
                } else if (card.bangEffect && card.range === 'mass') {
                    return state.players.some((pl, idx) => idx !== myIndex && pl.health > 0);
                } else if (card.activate === 'heal_self') {
                    return canHeal(me);   // duch se léčit smí
                } else if (card.activate === 'steal_any' || card.activate === 'discard_any') {
                    return state.players.some((pl, idx) => idx !== myIndex && isInPlay(pl) &&
                        (pl.hand.length > 0 || (pl.weapon && pl.weapon.id !== -1) || (pl.board || []).length > 0));
                }
                return true;
            });
            // Aktivní schopnosti postav se počítají jako hratelná akce → blikání „Ukončit
            // tah" pak nemá smysl (zrcadlí podmínky tlačítek Chuck/Doc/José níže).
            const hasActiveAbility =
                (hasAbility(me, "Chuck Wengam") && me.health > 1) ||
                (hasAbility(me, "Doc Holyday") && !me._docUsed && me.hand.length >= 2) ||
                (hasAbility(me, "José Delgado") && (me._joseUses || 0) < 2 && me.hand.some(isBlueCard)) ||
                // Fistful – Uncle Will: 1×/tah libovolná karta jako Hokynářství. Dokud
                // schopnost nevyužil, má co hrát a „Ukončit tah" blikat nesmí (bug 31).
                // Co všechno ji musí pustit (Želízka, Právo západu), ví willOffer.
                willOffer(state, me, myIndex) ||
                // Ozbrojení a nebezpeční – Mexicali Kid: výstřel za 2 ⛁ (tlačítko schopnosti).
                adMexicaliOk(state, myIndex) ||
                // Zlatá horečka – Jacky Murieta: výstřel za 2 valouny.
                jackyMurietaOk(state, myIndex) ||
                // …a Bandalír, který jde zapnout (bug V) – BANG! nad limit bez něj nesvítí.
                adBandArmOk(state, myIndex) ||
                // Divoký západ – Flint Westwood (výměna karty za dvě) a Lee Van Kliff
                // (zopakování efektu hnědé karty); obojí je tlačítko ve slotu schopnosti.
                (hasAbility(me, "Flint Westwood") && me._flintUsedTurn !== state.turnId && me.hand.length > 0 &&
                    state.players.some((pl, i) => i !== myIndex && isInPlay(pl) && (pl.hand || []).length > 0)) ||
                !!lvkOffer(state, me, myIndex) ||
                // Divoký západ – Lady Růže z Texasu: výměna míst není schopnost postavy,
                // ale je to hratelná akce ve stejném slotu.
                roseSwapOffer(state, myIndex) != null ||
                // Zlatá horečka: nákup v obchodě je hratelná akce fáze 2 – dokud si hráč
                // má za co koupit, „Ukončit tah" blikat nemá.
                (state.gearRow || []).some((c, i) => c && gearBuyOk(state, myIndex, i)) ||
                // …a použití placeného vybavení před sebou (Rýžovací mísa, Batoh).
                gearPanOk(state, myIndex) || gearRucksackOk(state, myIndex) ||
                // Ozbrojení a nebezpeční – Nebezpečná (oranžová) karta před hráčem, kterou jde
                // teď použít (Eso v rukávu, Bečka piva, Zvonice, Paklíč, Bič). Tentýž dotaz
                // kartu rozsvěcí v drawMyArea.
                (me.board || []).some(c => c && c.dangerous && adUseOk(state, myIndex, c)) ||
                // Velká vlaková loupež – vagon, který jde vzít (i Sancho zdarma), posun Zippyho
                // Roye a použitelný vagon na stole. Stejné dotazy rozsvěcí pás vlaku a vagon.
                gtrCanTakeNow() || gtrZippyOk(state, myIndex) ||
                (me.board || []).some(c => c && c.railcar && gtrUseOk(state, myIndex, c));
            const hasPlayable = sidCanHeal || hasPlayableGreen || hasActiveAbility || me.hand.some((card, idx) => {
                const p = getCardPlayability(card, idx);
                return p !== false;
            });

            const { bg: endBtn } = themeButton(gameScene, L.btnEndX, L.btnEndY, 260, L.btnH,
                _lawForced ? 'MUSÍŠ ZAHRÁT ⚡' : 'UKONČIT TAH', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: _lawForced ? '20px' : '24px',
                onClick: () => {
                    if (App.blockInput || _lawForced) return;
                    selectedState = { cardIndex: null, action: null };
                    // Zamkni do příchodu nového stavu. Na pomalé lince se dřív stihlo
                    // kliknout víckrát (tlačítko svítilo dál, stav ještě nedorazil) a KAŽDÝ
                    // klik ukončil další tah → přeskočilo se několik hráčů. Server duplikát
                    // odmítne sám (server/guard.js), tohle je okamžitá zpětná vazba.
                    App.blockInput = true;
                    socket.emit('end_turn');
                    renderUI();
                },
            });

            if (App.blockInput || _lawForced) {
                // Čeká se na server (běžící animace nebo právě odeslaný konec tahu), nebo hráče
                // drží v tahu vynucená karta Práva západu (Fistful): tlačítko zůstane na místě,
                // ale zhasnuté a neklikatelné.
                endBtn.setAlpha(0.45);
                endBtn.disableInteractive();
            } else if (!hasPlayable) {
                gameScene.tweens.add({
                    targets: endBtn,
                    alpha: { from: 1, to: 0.2 },
                    duration: 420,
                    yoyo: true,
                    repeat: -1,
                    ease: 'Sine.easeInOut'
                });
            }
        }

        if (hasAbility(me, "Sid Ketchum") && me.hand.length >= 2 && canHeal(me)
            // PEYOTE/RANCH (Fistful) mají OBA slotky tlačítek obsazené (tip na barvu,
            // resp. vyměnit/přeskočit), takže by se Sid překrýval. Léčit může hned potom.
            && !['SID_SAVE', 'DISCARD', 'CHARACTER_SELECT', 'MENU', 'RESPOND', 'DYNAMITE_DAMAGE',
                 'NOON_DAMAGE', 'PEYOTE', 'RANCH', 'BLOOD_BROTHERS', 'ROULETTE_DISCARD',
                 'GRINNER_GIVE', 'VALENTINE_DISCARD', 'DUTCH_DISCARD', 'GEAR_MODE',
                 'SHOTGUN_DISCARD', 'LEMONADE_OFFER', 'EVADE_OFFER', 'SAVE_OFFER', 'SAVE_REWARD',
                 'BANDIDOS_DISCARD', 'TORNADO_PICK', 'POKER_PICK', 'POKER_TAKE',
                 'AD_REDRAW_OFFER', 'AD_AL_OFFER', 'GTR_ROBBERY', 'GTR_EOTL_TAKE', 'GTR_BLAZE',
                 'GTR_GHOST_GIVE'].includes(state.phase)
            // Fistful – Právo západu: dokud drží vynucenou kartu, nesmí hráč nic jiného
            // (server to odmítne, viz _lawLocked) – tlačítko by jen slibovalo.
            && !_lawForced && !_sniperCan && !_showdownCan && !_steamCan
            && state.sidKetchumPending?.playerIdx !== myIndex) {
            _abilSlotUsed = true;
            const sidPending = !!selectedState.sidKetchum;
            const btnLabel = sidPending ? 'SID: zrušit ↩' : 'SID: 2 KARTY → ❤️';
            themeButton(gameScene, _abilX, L.btnAbilY, 320, L.btnH, btnLabel, {
                ...themeToggleStyle(sidPending), fontSize: '23px',
                onClick: () => {
                    if (sidPending) {
                        selectedState.sidKetchum = undefined;
                        renderUI();
                    } else {
                        selectedState.cardIndex = null;
                        selectedState.action = null;
                        selectedState.sidKetchum = [];
                        renderUI();
                    }
                },
            });
        }

        // Sid Ketchum záchrana při posledním životě (RESPOND nebo DYNAMITE_DAMAGE)
        {
            // Ve dvou hráčích platí taky – „nemá efekt" se týká jen karty Pivo (FAQ Q25, Q26).
            const _sidLastLifeCtx = hasAbility(me, "Sid Ketchum") && me.health === 1 &&
                me.hand.filter(c => !c._placeholder).length >= 2 &&
                ((state.phase === "RESPOND" && state.pendingResponse?.active && state.pendingResponse.targetIdx === myIndex
                  && !state.pendingResponse.ricochet) ||
                 (state.phase === "DYNAMITE_DAMAGE" && state.pendingDynamiteDamage?.playerIdx === myIndex) ||
                 (state.phase === "NOON_DAMAGE" && state.pendingNoonDamage?.playerIdx === myIndex));
            if (_sidLastLifeCtx) {
                const _sidSavePending = !!selectedState.sidKetchum;
                const _sidSaveLabel = _sidSavePending ? 'SID: zrušit ↩' : 'SID: 2 KARTY → PŘEŽÍT';
                themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH, _sidSaveLabel, {
                    ...themeToggleStyle(_sidSavePending), fontSize: '23px',
                    onClick: () => {
                        if (_sidSavePending) {
                            selectedState.sidKetchum = undefined;
                        } else {
                            selectedState.cardIndex = null;
                            selectedState.action = null;
                            selectedState.sidKetchum = [];
                        }
                        renderUI();
                    },
                });
            }
        }

        // ── A Fistful of Cards – Pálenka: vynechat fázi lízání za 1 život ──────────
        // Sedí v místě „Ukončit tah" – to se ve fázi lízání nekreslí, takže je slot volný
        // (na místě schopností může stát tlačítko Sida Ketchuma). Nabízí se jen místo PRVNÍ
        // karty; `options` je stejný zdroj pravdy jako na serveru (viz _drawOptionsBase).
        {
            const _ds = state.drawPhaseState;
            // `options` ze serveru už 'liquor' při plných životech neobsahuje (léčit se
            // není kam a hráč by se zdarma vzdal celé fáze lízání); podmínka na životy
            // je tu jako druhá pojistka, aby tlačítko nikdy neproblesklo.
            const _canLiquor = state.phase === "DRAW" && _ds?.active && _ds.playerIdx === myIndex &&
                (_ds.options || []).includes('liquor') && _ds.cardsDrawn === 0 &&
                canHeal(me) &&
                App.pendingDrawCount === 0 && !App.blockInput;
            if (_canLiquor) {
                themeButton(gameScene, L.btnEndX, L.btnEndY, 260, L.btnH, '🥃 PÁLENKA: +1 ❤️', {
                    ...themeToggleStyle(false), fontSize: '20px',
                    onClick: () => {
                        if (App.blockInput) return;
                        App.blockInput = true;
                        socket.emit('draw_card', { source: 'liquor', sourceIdx: null });
                        renderUI();
                    },
                });
            }
        }

        // ── A Fistful of Cards – Peyote: tip na barvu vrchní karty balíčku ───────
        // Místo klikání na balíček (fáze PEYOTE má `drawPhaseState.active === false`, takže
        // hromádka klikací není) se tipuje dvěma tlačítky. Přestat nejde – hádá se, dokud
        // hráč netrefi (pak fáze lízání končí), takže tu žádné třetí tlačítko není.
        if (state.phase === "PEYOTE" && state.pendingPeyote?.playerIdx === myIndex) {
            const _peyoteGuess = (red) => {
                if (App.blockInput) return;
                App.blockInput = true;
                socket.emit('peyote_guess', { red });
                renderUI();
            };
            const _peyoteBtn = (x, y, label, red, stroke) => {
                const { bg } = themeButton(gameScene, x, y, 260, L.btnH, label, {
                    fill: THEME.color.panelNum, fillHover: THEME.color.panelHiNum, stroke,
                    fontSize: '22px', onClick: () => _peyoteGuess(red),
                });
                if (App.blockInput) { bg.setAlpha(0.45); bg.disableInteractive(); }
            };
            _peyoteBtn(L.btnEndX, L.btnEndY, '♥ ♦ ČERVENÁ', true, THEME.color.dangerNum);
            _peyoteBtn(_abilX, L.btnAbilY, '♠ ♣ ČERNÁ', false, THEME.color.borderNum);
        }

        // ── A Fistful of Cards – Ranč: výměna karet z ruky po fázi lízání ───────
        // Karty se označují klikáním v ruce (App.ranchSel, viz drawMyArea výš); tady jsou
        // jen dvě tlačítka. „Přeskočit“ = prázdný seznam, tedy stejná akce jako výměna nuly.
        if (state.phase === "RANCH" && state.pendingRanch?.playerIdx === myIndex) {
            const _ranchIds = me.hand.filter(c => c && !c._placeholder && App.ranchSel.has(c.id)).map(c => c.id);
            const _ranchSend = (ids) => {
                if (App.blockInput) return;
                App.blockInput = true;
                App.ranchSel.clear();
                socket.emit('ranch_exchange', { cardIds: ids });
                renderUI();
            };
            const { bg: _ranchBtn } = themeButton(gameScene, L.btnEndX, L.btnEndY, 260, L.btnH,
                _ranchIds.length ? `VYMĚNIT (${_ranchIds.length})` : 'VYBER KARTY', {
                ...themeToggleStyle(_ranchIds.length > 0), fontSize: '22px',
                onClick: () => { if (_ranchIds.length) _ranchSend(_ranchIds); },
            });
            if (App.blockInput || !_ranchIds.length) { _ranchBtn.setAlpha(0.45); _ranchBtn.disableInteractive(); }
            const { bg: _skipBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 260, L.btnH, 'PŘESKOČIT ↷', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '22px', onClick: () => _ranchSend([]),
            });
            if (App.blockInput) { _skipBtn.setAlpha(0.45); _skipBtn.disableInteractive(); }
        }

        // ── Údolí stínů – kolečko voleb: potvrzení výběru z ruky ─────────────────
        // Karty se označují klikáním v ruce (App.vosSel, viz drawMyArea výš). Tlačítko se
        // rozsvítí, až je výběr platný – rozhoduje vosRoundPickOk (core/valley.js), stejný
        // predikát jako na serveru. Přeskočit nejde: volba je povinná.
        const _vosRound = state.pendingVosRound;
        if (_vosRound && !_vosRound.pool && (_vosRound.waiting || []).includes(myIndex) &&
            ['BANDIDOS_DISCARD', 'TORNADO_PICK', 'POKER_PICK'].includes(state.phase)) {
            const _vIds = me.hand.filter(c => c && !c._placeholder && App.vosSel.has(c.id)).map(c => c.id);
            const _vOk = vosRoundPickOk(state, myIndex, _vIds);
            const _verb = _vosRound.kind === 'BANDIDOS' ? 'ODHODIT' : (_vosRound.kind === 'TORNADO' ? 'PŘEDAT' : 'VYLOŽIT');
            const { bg: _vBtn } = themeButton(gameScene, L.btnEndX, L.btnEndY, 260, L.btnH,
                _vIds.length ? `${_verb} (${_vIds.length})` : 'VYBER KARTY', {
                ...themeToggleStyle(_vOk), fontSize: '22px',
                onClick: () => {
                    if (App.blockInput || !_vOk) return;
                    App.blockInput = true;
                    if (_vosRound.kind !== 'BANDIDOS') App.vosSentIds = _vIds.slice();
                    App.vosSel.clear();
                    // (Karty z ruky neodebírej – i Divoká banda odhazuje, až na hráče přijde řada.)
                    socket.emit('vos_pick', { cardIds: _vIds, playerIdx: myIndex });
                    renderUI();
                },
            });
            if (App.blockInput || !_vOk) { _vBtn.setAlpha(0.45); _vBtn.disableInteractive(); }
        }
        // Poker – výběr z vyložených karet (klik na kartu v řadě uprostřed, viz
        // drawVosPokerPool). Nebrat nic je taky platná volba.
        if (_vosRound && _vosRound.pool && state.phase === 'POKER_TAKE' && _vosRound.playerIdx === myIndex) {
            const _tIds = _vosRound.pool.map(e => e.card.id).filter(id => App.vosTakeSel.has(id));
            const _tOk = pokerTakeOk(state, myIndex, _tIds);
            const { bg: _tBtn } = themeButton(gameScene, L.btnEndX, L.btnEndY, 260, L.btnH,
                _tIds.length ? `VZÍT (${_tIds.length})` : 'NEBRAT NIC', {
                ...themeToggleStyle(_tOk && _tIds.length > 0), fontSize: '22px',
                onClick: () => {
                    if (App.blockInput || !_tOk) return;
                    App.blockInput = true;
                    socket.emit('vos_poker_take', { cardIds: _tIds, playerIdx: myIndex });
                    renderUI();
                },
            });
            if (App.blockInput || !_tOk) { _tBtn.setAlpha(0.45); _tBtn.disableInteractive(); }
        }

        // ── A Fistful of Cards – Pokrevní bratři: darovat 1 život ────────────────
        // Cíl se vybírá klikem na postavu soupeře (viz drawOpponents), tady je jen
        // odmítnutí. Sedí v místě „Ukončit tah" – to se v téhle fázi nekreslí.
        if (state.phase === "BLOOD_BROTHERS" && state.pendingBlood?.playerIdx === myIndex) {
            const { bg: _bbSkip } = themeButton(gameScene, L.btnEndX, L.btnEndY, 280, L.btnH, 'NE, DĚKUJI ↷', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '22px',
                onClick: () => {
                    if (App.blockInput) return;
                    App.blockInput = true;
                    socket.emit('blood_brothers', { targetIdx: null });
                    renderUI();
                },
            });
            if (App.blockInput) { _bbSkip.setAlpha(0.45); _bbSkip.disableInteractive(); }
        }

        // ── Údolí stínů – Limonádový Jim: odmítnout nabídku ──────────────────────
        // Karta se odhazuje klikem v ruce (viz VOS_LEMONADE), tady je jen „nechci".
        // Sedí v místě „Ukončit tah" – mimo fázi PLAY se nekreslí, takže je slot volný.
        if (state.phase === "LEMONADE_OFFER" && state.pendingLemonade?.playerIdx === myIndex) {
            const { bg: _lmSkip } = themeButton(gameScene, L.btnEndX, L.btnEndY, 280, L.btnH, 'NE, DĚKUJI ↷', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '22px',
                onClick: () => {
                    if (App.blockInput) return;
                    App.blockInput = true;
                    socket.emit('vos_lemonade', { cardId: null, playerIdx: myIndex });
                    renderUI();
                },
            });
            if (App.blockInput) { _lmSkip.setAlpha(0.45); _lmSkip.disableInteractive(); }
        }

        // ── Ozbrojení a nebezpeční – rozmístění žetonů: „stačí" (jen Red Ringo) ──────
        // Žetony se dávají klikem na moji Nebezpečnou kartu / postavu a vzít se musí;
        // přestat smí jen Red Ringo („až 2" z postavy) – adPlaceStopOk (core/armed.js).
        // Sedí v místě „Ukončit tah" – mimo fázi PLAY se nekreslí, takže je slot volný.
        if (state.phase === "AD_PLACE" && adPlaceStopOk(state, myIndex)) {
            const { bg: _adSkip } = themeButton(gameScene, L.btnEndX, L.btnEndY, 320, L.btnH, 'NECHAT NA POSTAVĚ ↷', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '22px',
                onClick: () => {
                    if (App.blockInput) return;
                    App.blockInput = true;
                    socket.emit('ad_place_done');
                    renderUI();
                },
            });
            if (App.blockInput) { _adSkip.setAlpha(0.45); _adSkip.disableInteractive(); }
        }

        // ── Údolí stínů – okno úniku: nevyhýbat se ───────────────────────────────
        // Únik je klik na Útěk / kartu Vedle! v ruce (VOS_EVADE), tady je „nechat proběhnout".
        if (state.phase === "EVADE_OFFER" && state.pendingEvade?.targetIdx === myIndex) {
            const { bg: _evSkip } = themeButton(gameScene, L.btnEndX, L.btnEndY, 280, L.btnH, 'NEVYHÝBAT SE ↷', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '22px',
                onClick: () => {
                    if (App.blockInput) return;
                    App.blockInput = true;
                    socket.emit('vos_evade', { cardId: null, playerIdx: myIndex });
                    renderUI();
                },
            });
            if (App.blockInput) { _evSkip.setAlpha(0.45); _evSkip.disableInteractive(); }
        }

        // ── Ozbrojení a nebezpeční – okno Stepního běžce: zopakovat / nechat ─────────
        // Dvě tlačítka ve slotu schopnosti a v místě „Ukončit tah" (fáze PLAY to není,
        // takže jsou oba sloty volné). Sejmutá karta čeká zvětšená uprostřed (parkCheckCard
        // v game.js, bug 99), výsledek říká banner nahoře (drawPhaseOverlays).
        if (state.phase === "AD_REDRAW_OFFER" && state.pendingAdRedraw?.ownerIdx === myIndex) {
            const _rdEmit = (redo) => {
                if (App.blockInput) return;
                App.blockInput = true;
                socket.emit('ad_redraw', { redo });
                renderUI();
            };
            const { bg: _rdYes } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH, '🌵 ZOPAKOVAT (1 ⛁)', {
                ...themeToggleStyle(true), fontSize: '22px',
                onClick: () => _rdEmit(true),
            });
            if (App.blockInput) { _rdYes.setAlpha(0.45); _rdYes.disableInteractive(); }
            const { bg: _rdNo } = themeButton(gameScene, L.btnEndX, L.btnEndY, 280, L.btnH, 'NECHAT ↷', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '22px',
                onClick: () => _rdEmit(false),
            });
            if (App.blockInput) { _rdNo.setAlpha(0.45); _rdNo.disableInteractive(); }
        }

        // ── Ozbrojení a nebezpeční – okno Al Preachera: zaplatit 2 ⛁ a líznout / ne ────
        // První klik zapne platební lištu (banner nahoře, zdroje svítí), po zaplacení
        // se z téhož tlačítka stane LÍZNOUT. „Ne" sedí v místě „Ukončit tah".
        if (state.phase === "AD_AL_OFFER" && state.pendingAdAl?.playerIdx === myIndex) {
            const _alOn = !!selectedState.adAl;
            const _alPaid = _alOn && adPayDone();
            const { bg: _alBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH,
                _alPaid ? '📜 LÍZNOUT ✔' : _alOn ? 'AL PREACHER: zrušit ↩' : `📜 AL PREACHER: LÍZNI (${AD_AL_COST} ⛁)`, {
                ...themeToggleStyle(_alOn), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    if (_alPaid) {
                        App.blockInput = true;
                        socket.emit('ad_al', { pay: selectedState.adPay || [] });
                        selectedState = { cardIndex: null, action: null };
                    } else {
                        selectedState = _alOn ? { cardIndex: null, action: null }
                                              : { cardIndex: null, action: null, adAl: true, adPay: [] };
                    }
                    renderUI();
                },
            });
            if (App.blockInput) { _alBtn.setAlpha(0.45); _alBtn.disableInteractive(); }
            const { bg: _alNo } = themeButton(gameScene, L.btnEndX, L.btnEndY, 280, L.btnH, 'NELÍZAT ↷', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '22px',
                onClick: () => {
                    if (App.blockInput) return;
                    App.blockInput = true;
                    selectedState = { cardIndex: null, action: null };
                    socket.emit('ad_al', { pay: null });
                    renderUI();
                },
            });
            if (App.blockInput) { _alNo.setAlpha(0.45); _alNo.disableInteractive(); }
        } else if (selectedState.adAl) {
            delete selectedState.adAl;   // okno skončilo – rozpracovaná platba propadá
            selectedState.adPay = [];
        }

        // ── Ozbrojení a nebezpeční – Ms. Abigail: IGNOROVAT ────────────────────────
        // V okně úniku (Panika, Cat Balou, Duel… J–A) i v obraně proti výstřelu J–A.
        // Slot schopnosti je volný: v obraně i v okně úniku se jiná schopnost nekreslí.
        const _abbyEvade = state.phase === "EVADE_OFFER" && state.pendingEvade?.targetIdx === myIndex &&
                           !!state.pendingEvade.abigail;
        if (_abbyEvade || adAbigailRespondOk(state, myIndex)) {
            const { bg: _abBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH, '🙅 IGNOROVAT (Ms. Abigail)', {
                ...themeToggleStyle(true), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    App.blockInput = true;
                    socket.emit('ad_abigail');
                    renderUI();
                },
            });
            if (App.blockInput) { _abBtn.setAlpha(0.45); _abBtn.disableInteractive(); }
        }

        // ── Velká vlaková loupež – Evan Babbit: ODKLONIT BANG! ──────────────────────
        // Otevře okno (view/train.js, renderGtrEvanOverlay): karta stejné barvy + nový cíl.
        if (gtrEvanOk(state, myIndex, null)) {
            const { bg: _evBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH, '↪ ODKLONIT (Evan Babbit)', {
                ...themeToggleStyle(true), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    App.gtrEvan = { cardId: null, toIdx: null };
                    renderUI();
                },
            });
            if (App.blockInput) { _evBtn.setAlpha(0.45); _evBtn.disableInteractive(); }
        }

        // ── Údolí stínů – okno záchrany: nezachraňovat ───────────────────────────
        // Záchrana je klik na Obětavý skok v ruce (VOS_SAVE), tady je „nechat to být".
        if (state.phase === "SAVE_OFFER" && state.pendingSave?.saverIdx === myIndex) {
            const { bg: _svSkip } = themeButton(gameScene, L.btnEndX, L.btnEndY, 300, L.btnH, 'NEZACHRAŇOVAT ↷', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '22px',
                onClick: () => {
                    if (App.blockInput) return;
                    App.blockInput = true;
                    socket.emit('vos_save', { use: false, playerIdx: myIndex });
                    renderUI();
                },
            });
            if (App.blockInput) { _svSkip.setAlpha(0.45); _svSkip.disableInteractive(); }
        }

        // ── Údolí stínů – odměna za záchranu: z ruky zachráněného, nebo z balíčku ──
        // Dvě tlačítka ve slotu schopnosti a v místě „Ukončit tah" (fáze PLAY to není,
        // takže jsou oba sloty volné). Z balíčku se pak líže klikáním jako každá odměna.
        if (state.phase === "SAVE_REWARD" && state.pendingSaveReward?.saverIdx === myIndex) {
            const _srN = saveRewardHandCount(state);
            const _srName = state.players[state.pendingSaveReward.victimIdx]?.name || '?';
            const _srEmit = (from) => {
                if (App.blockInput) return;
                App.blockInput = true;
                socket.emit('vos_save_reward', { from, playerIdx: myIndex });
                renderUI();
            };
            if (_srN > 0) {
                const { bg: _srHand } = themeButton(gameScene, _abilX, L.btnAbilY, 360, L.btnH,
                    `🃏 Z RUKY: ${_srName} (${_srN})`, {
                    ...themeToggleStyle(true), fontSize: '21px',
                    onClick: () => _srEmit('hand'),
                });
                if (App.blockInput) { _srHand.setAlpha(0.45); _srHand.disableInteractive(); }
            }
            const { bg: _srDeck } = themeButton(gameScene, L.btnEndX, L.btnEndY, 300, L.btnH, '🂠 Z BALÍČKU (2)', {
                ...themeToggleStyle(true), fontSize: '22px',
                onClick: () => _srEmit('deck'),
            });
            if (App.blockInput) { _srDeck.setAlpha(0.45); _srDeck.disableInteractive(); }
        }

        // ── Zlatá horečka: zrušit nabité „donutit odhodit vybavení" ─────────────
        if (selectedState.gearForce) {
            const { bg: _gfBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH, 'ODHOZENÍ: zrušit ↩', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '21px',
                onClick: () => { selectedState = { cardIndex: null, action: null }; renderUI(); },
            });
            if (App.blockInput) { _gfBtn.setAlpha(0.45); _gfBtn.disableInteractive(); }
        }

        // ── A Fistful of Cards – Odstřelovač: 2 karty Bang! naráz ──────────────
        // Nabídne se jen s vybranou kartou Bang! v ruce (a druhou v záloze). Nabitý
        // režim pak čeká na klik na postavu cíle; cenu vybere hráč až ve fázi
        // DISCARD_ANOTHER (stejná cesta jako „odhoď další kartu" z Dodge City).
        if (_sniperCan) {
            const _snArmed = !!selectedState.sniper;
            const { bg: _snBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH,
                _snArmed ? 'ODSTŘELOVAČ: zrušit ↩' : '🎯 ODSTŘELOVAČ: 2× BANG!', {
                ...themeToggleStyle(_snArmed), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    if (_snArmed) delete selectedState.sniper; else selectedState.sniper = true;
                    renderUI();
                },
            });
            if (App.blockInput) { _snBtn.setAlpha(0.45); _snBtn.disableInteractive(); }
        }

        // ── Divoký západ – Zúčtování: přepnout vybranou kartu na výstřel ──────────
        // Nabídne se jen u karty, která má obě možnosti. Nabito = akce SHOOT, takže se
        // dál míří úplně stejně jako kartou Bang! (zvýrazněné postavy v dostřelu).
        if (_showdownCan) {
            const _sdArmed = !!selectedState.showdown;
            const { bg: _sdBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH,
                _sdArmed ? 'ZÚČTOVÁNÍ: zrušit ↩' : '💥 ZAHRÁT JAKO BANG!', {
                ...themeToggleStyle(_sdArmed), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    if (_sdArmed) {
                        delete selectedState.showdown;
                        if (_selHandCard.type === "Dvojitá rána" &&
                            aimPartners(state, me, myIndex, _selHandCard).length > 0) {
                            // Dvojitá rána se vrací k výběru karty BANG! (bug U).
                            selectedState.action = 'AIM';
                            selectedState.aim = _selHandCard.id;
                        } else {
                            // Karta bez vlastní akce se vrací do „jen vybraná" (action null),
                            // ne do akce, kterou zahrát nesmí – viz decideCardClick.
                            selectedState.action = nativePlayInTurn(state, me, myIndex, _selHandCard)
                                ? getActionForCard(_selHandCard, abilitiesOf(me)) : null;
                        }
                        selectedState.reach = bangEffectReach(_selHandCard);
                    } else {
                        selectedState.showdown = true;
                        selectedState.action = 'SHOOT';
                        // Vybraná Dvojitá rána letí sama jako BANG! – už nic nepřipojuje.
                        delete selectedState.aim;
                        selectedState.reach = bangEffectReach(_selHandCard);
                    }
                    renderUI();
                },
            });
            if (App.blockInput) { _sdBtn.setAlpha(0.45); _sdBtn.disableInteractive(); }
        }

        // ── Velká vlaková loupež – Zavazadlový vůz: jako BANG! / Panika! / Cat Balou ──
        // Klik na přepínač cykluje režim; míří se pak jako u té karty (BANG! na hráče,
        // Panika / Cat Balou na kartu soupeře).
        const _bagSel = selectedState.greenCardId != null && selectedState.gtrExtra && selectedState.gtrExtra.gtr &&
            (me.board || []).some(c => c.id === selectedState.greenCardId && c.effect === 'GTR_BAGGAGE');
        if (_bagSel) {
            const _bm = selectedState.gtrExtra.gtr;
            const _bmLabel = { bang: 'BANG! (mimo limit)', panic: 'Panika! (vzdálenost 1)', catbalou: 'Cat Balou' }[_bm];
            const { bg: _bmBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 380, L.btnH,
                `🧳 Zavazadlový vůz: ${_bmLabel}`, {
                ...themeToggleStyle(true), fontSize: '19px',
                onClick: () => {
                    if (App.blockInput) return;
                    const next = { bang: 'panic', panic: 'catbalou', catbalou: 'bang' }[_bm];
                    selectedState = { cardIndex: null, greenCardId: selectedState.greenCardId, gtrExtra: { gtr: next },
                                      action: next === 'bang' ? 'SHOOT' : next === 'panic' ? 'DE_STEAL' : 'GREEN_DISCARD' };
                    renderUI();
                },
            });
            if (App.blockInput) { _bmBtn.setAlpha(0.45); _bmBtn.disableInteractive(); }
        }

        // ── Velká vlaková loupež – Plnou parou vpřed: efekt lokomotivy 2× / vůbec ──
        if (_steamCan) {
            const _stCancel = selectedState.gtrSteam === 'cancel';
            const _locoName = state.gtrTrain.loco === 'IRONHORSE' ? 'Ironhorse' : 'Leland';
            const { bg: _stBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 380, L.btnH,
                _stCancel ? `🚂 ${_locoName}: efekt VŮBEC` : `🚂 ${_locoName}: efekt 2×`, {
                ...themeToggleStyle(!_stCancel), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    selectedState.gtrSteam = _stCancel ? 'double' : 'cancel';
                    renderUI();
                },
            });
            if (App.blockInput) { _stBtn.setAlpha(0.45); _stBtn.disableInteractive(); }
        }

        // ── Zlatá horečka – Pivo za valoun: tlačítko u vybrané karty Pivo ─────────
        // „Zahráním karty Pivo z ruky si vezmeš 1 valoun místo doplnění života." Klik na
        // odhoz Pivo zahraje na život (jen když léčit jde), tohle tlačítko na valoun.
        // Sedí NAD slotem schopností (abilExtraSlot), tedy vedle „ZAHRÁT JAKO BANG!" pod
        // Zúčtováním – a když je výstřel nabitý, nekreslí se (hráč se rozhodl střílet).
        if (_selHandCard && _selHandCard.type === "Pivo" && !selectedState.showdown && !_aimAttached &&
            beerNuggetOk(state, myIndex, _selHandCard)) {
            const _bnSlot = abilExtraSlot(L, _abilX);
            const _bnIdx = selectedState.cardIndex;
            const { bg: _bnBtn } = themeButton(gameScene, _bnSlot.x, _bnSlot.y, _bnSlot.w, _bnSlot.h,
                '🍺 ZA VALOUN → +1 💰', {
                fill: 0x4a3a12, fillHover: 0x5c4915, stroke: THEME.color.goldNum, textColor: THEME.color.gold,
                fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    socket.emit('beer_for_nugget', { cardIdx: _bnIdx });
                    optimisticRemoveCard(_bnIdx);
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                },
            });
            if (App.blockInput) { _bnBtn.setAlpha(0.45); _bnBtn.disableInteractive(); }
        }

        // ── Ozbrojení a nebezpeční – vylepšení vybrané hnědé karty (Kolona, Malý doušek) ─
        // Každý klik přidá jedno vylepšení (do toho, co jde zaplatit – adUpgradeMax); na
        // maximu tlačítko vylepšení zruší. Odkud se platí, hráč naklikne na své postavě
        // a Nebezpečných kartách (banner „Zaplať N ⛁"), kartu pak zahraje klikem na odhoz.
        const _adUpCard = adPaySelCard();
        const _adUpMax = _adUpCard ? adUpgradeMax(state, myIndex, _adUpCard) : 0;
        if (_adUpCard && _adUpMax > 0 && !selectedState.showdown) {
            const _upSlot = abilExtraSlot(L, _abilX);
            const _up = selectedState.adUp || 0;
            const _upCost = adUpgradeCost(_adUpCard);
            const _upLabel = _up < _adUpMax
                ? `⛁ VYLEPŠIT +1 (${_upCost} ⛁)${_up ? ' · ' + _up + '×' : ''}`
                : `VYLEPŠENÍ ${_up}×: zrušit ↩`;
            const { bg: _upBtn, txt: _upTxt } = themeButton(gameScene, _upSlot.x, _upSlot.y, _upSlot.w, _upSlot.h, _upLabel, {
                ...themeToggleStyle(_up > 0), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    if (_up < _adUpMax) selectedState.adUp = _up + 1;
                    else { selectedState.adUp = 0; selectedState.adPay = []; }
                    selectedState.adTargets = [];   // Rychlopalba: cíle se naklikají znovu
                    renderUI();
                },
            });
            if (_upTxt.width > _upSlot.w - 20) _upTxt.setScale((_upSlot.w - 20) / _upTxt.width);
            if (App.blockInput) { _upBtn.setAlpha(0.45); _upBtn.disableInteractive(); }
        }

        // ── Ozbrojení a nebezpeční – zvláštní efekt Nebezpečné zbraně (fáze A2) ─────
        // U vybrané karty BANG! přepínač „+ THUNDERER (1 ⛁)"; cena jde z té zbraně, takže
        // se nic neklikání (volba není). Ptá se adWeaponSpecialOk – tentýž dotaz má server
        // i bot (Dvouhlavňovka jen u kárového BANG!). S připojenou Dvojitou ranou sedí o řádek
        // výš, ať se tlačítka nepřekryjí.
        const _adW = adWeaponOf(me);
        if (_adW && _selHandCard && selectedState.action === 'SHOOT' && !_selHandCard.upgrade &&
            adWeaponSpecialOk(state, myIndex, _selHandCard)) {
            const _wSlot = abilExtraSlot(L, _abilX);
            const _wY = (_aimPicking || _aimAttached) ? _wSlot.y - (L.btnH + 12) : _wSlot.y;
            const _wOn = !!selectedState.adWeapon;
            const _wLabel = _wOn
                ? `✓ ${_adW.name.toUpperCase()}: ${AD_WEAPON_EFFECTS[_adW.effect]} ↩`
                : `⛁ + ${_adW.name.toUpperCase()} (${adCardCost(_adW)} ⛁)`;
            const { bg: _wBtn, txt: _wTxt } = themeButton(gameScene, _wSlot.x, _wY, _wSlot.w, _wSlot.h, _wLabel, {
                ...themeToggleStyle(_wOn), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    selectedState.adWeapon = !_wOn;
                    renderUI();
                },
            });
            if (_wTxt.width > _wSlot.w - 20) _wTxt.setScale((_wSlot.w - 20) / _wTxt.width);
            if (App.blockInput) { _wBtn.setAlpha(0.45); _wBtn.disableInteractive(); }
        }

        // Bedna se v obraně používá klikem na kartu na stole (bug V, drawMyArea).

        // Skrč se! s vylepšením nemá tlačítko – klik na kartu ji připraví (adDuckCardOk).
        if (selectedState.adDuck != null && !App.blockInput && !adDuckArmed()) {
            selectedState = { cardIndex: null, action: null };   // obrana skončila – platba propadá
        }

        // ── Fistful – Odražená střela na kartu, kterou se sám můžu bránit (Bedna, zelená) ──
        // Klik na ni ji použije k obraně, takže „nech ji zničit" potřebuje tlačítko.
        if (_ricoDefend && ricoSelfDefends([me.weapon, ...(me.board || [])].find(c => c && c.id === _ricoDefend.cardId))) {
            const { bg: _rcBtn } = themeButton(gameScene, L.btnEndX, L.btnEndY, 300, L.btnH, 'NECHAT ZNIČIT ↷', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '22px', onClick: ricoAccept,
            });
            if (App.blockInput) { _rcBtn.setAlpha(0.45); _rcBtn.disableInteractive(); }
        }

        // ── Ozbrojení a nebezpeční – Mexicali Kid: výstřel za 2 ⛁ (jednou za tah) ────
        // Přepínač zapne platbu (banner), po zaplacení svítí cíle v dostřelu (drawOpponents).
        if (adMexicaliOk(state, myIndex) && selectedState.cardIndex == null) {
            const _mxOn = !!selectedState.adMex;
            const { bg: _mxBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH,
                _mxOn ? 'MEXICALI KID: zrušit ↩' : `💥 MEXICALI KID: BANG! (${AD_MEXICALI_COST} ⛁)`, {
                ...themeToggleStyle(_mxOn), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    selectedState = _mxOn ? { cardIndex: null, action: null }
                                          : { cardIndex: null, action: null, adMex: true, adPay: [] };
                    renderUI();
                },
            });
            if (App.blockInput) { _mxBtn.setAlpha(0.45); _mxBtn.disableInteractive(); }
        } else if (selectedState.adMex && !adMexicaliOk(state, myIndex)) {
            delete selectedState.adMex;
            selectedState.adPay = [];
        }

        // ── Ozbrojení a nebezpeční – schopnosti postav fáze A3 (slot schopnosti) ────
        // Bass Greeves: zapne výběr karty v ruce (odhodí ji → 2 ⛁ na jedno místo).
        // Frankie Canton: zapne výběr zdroje (Nebezpečná karta kohokoli / cizí postava).
        // Red Ringo: rovnou fáze AD_PLACE (až 2 ⛁ z postavy na své karty).
        const _adAbil = adBassOk(state, myIndex) ? { key: 'adBass', label: '🃏 BASS: odhoď kartu → 2 ⛁' }
            : adFrankieOk(state, myIndex) ? { key: 'adFrankie', label: '🤏 FRANKIE: vezmi 1 ⛁' }
            : adRingoOk(state, myIndex) ? { key: 'adRingo', label: '➡ RED RINGO: ⛁ na karty' } : null;
        if (_adAbil && selectedState.cardIndex == null) {
            const _abOn = !!selectedState[_adAbil.key];
            const { bg: _abBtn, txt: _abTxt } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH,
                _abOn ? 'zrušit ↩' : _adAbil.label, {
                ...themeToggleStyle(_abOn), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    if (_adAbil.key === 'adRingo') {
                        socket.emit('ad_ringo', {});
                        selectedState = { cardIndex: null, action: null };
                        App.blockInput = true;
                    } else {
                        selectedState = _abOn ? { cardIndex: null, action: null }
                                              : { cardIndex: null, action: null, [_adAbil.key]: true };
                    }
                    renderUI();
                },
            });
            if (_abTxt.width > 320) _abTxt.setScale(320 / _abTxt.width);
            if (App.blockInput) { _abBtn.setAlpha(0.45); _abBtn.disableInteractive(); }
        }
        // ── Velká vlaková loupež – výběr přímo na stole (view/train.js): tlačítka k němu ──
        // Sgt. Blaze tlačítko nemá: u vybrané karty na víc hráčů se kliká na postavu
        // (gtrAimRole) a volbu přibalí ke kartě obal socket.emit.
        if (App.gtrBlazeExempt != null && !App.blockInput && !gtrBlazeCard()) App.gtrBlazeExempt = null;
        {
            const _gtrBtn = (slot, label, danger, onClick) => {
                const { bg, txt } = themeButton(gameScene, slot.x, slot.y, slot.w, slot.h, label, {
                    ...(danger ? { fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum }
                               : themeToggleStyle(true)), fontSize: '20px', onClick });
                if (txt.width > slot.w - 20) txt.setScale((slot.w - 20) / txt.width);
                if (App.blockInput) { bg.setAlpha(0.45); bg.disableInteractive(); }
            };
            const _endSlot = { x: L.btnEndX, y: L.btnEndY, w: 280, h: L.btnH };
            const _abilSlot = { x: _abilX, y: L.btnAbilY, w: 340, h: L.btnH };
            const _tSel = App.gtrTrain;
            if (_tSel && _tSel.carIdx != null) {
                const _tCar = (state.gtrTrain?.cars || [])[_tSel.carIdx];
                _gtrBtn(abilExtraSlot(L, _abilX), `${(_tCar?.name || 'VAGON').toUpperCase()}: zrušit ↩`, false, () => {
                    if (App.blockInput) return;
                    App.gtrTrain = { carIdx: null, advance: _tSel.advance, pay: [] };
                    renderUI();
                });
            } else if (_tSel && _tSel.mode !== 'water' && L.gtrBand && gtrFreeAdvanceOk(state, myIndex)) {
                _gtrBtn(abilExtraSlot(L, _abilX), _tSel.advance ? '➡ POSUN ZDARMA: ano ↩' : '➡ POSUNOUT VLAK ZDARMA', false, gtrToggleAdvance);
            }
            // Na konečné musí jít šance vzít vagon i vzdát (fáze se jinak neposune).
            if (gtrEotlTakePhase(state, myIndex)) _gtrBtn(_endSlot, 'NEBRAT VAGON ↷', true, gtrEotlPass);
            if (gtrBlazePhase(state, myIndex)) _gtrBtn(_endSlot, 'NIKOHO ↷', true, () => {
                if (App.blockInput) return;
                socket.emit('gtr_blaze', { exempt: null });
                App.blockInput = true;
                renderUI();
            });
            if (gtrRobberyPhase(state, myIndex) && gtrRobPickId() != null) {
                _gtrBtn(_abilSlot, '💥 NECHAT SI – BANG!', false, () => gtrRobberySend(true));
                _gtrBtn(_endSlot, '🗑️ ODHODIT KARTU', true, () => gtrRobberySend(false));
            }
        }

        // ── Velká vlaková loupež – Zippy Roy: posun vlaku o 1 stanici (1× za tah) ──
        if (!_adAbil && gtrZippyOk(state, myIndex) && selectedState.cardIndex == null) {
            const { bg: _zpBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH,
                '🚂 ZIPPY ROY: posunout vlak', {
                fill: THEME.color.panelNum, fillHover: THEME.color.panelHiNum, stroke: THEME.color.borderNum,
                fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    socket.emit('gtr_zippy', {});
                    selectedState = { cardIndex: null, action: null };
                    App.blockInput = true;
                    renderUI();
                },
            });
            if (App.blockInput) { _zpBtn.setAlpha(0.45); _zpBtn.disableInteractive(); }
        }
        if (selectedState.adBass && !adBassOk(state, myIndex)) delete selectedState.adBass;
        if (selectedState.adFrankie && !adFrankieOk(state, myIndex)) delete selectedState.adFrankie;

        // Nabitý Paklíč / Bič čeká na klik na postavu – tlačítko výběr ruší.
        if (selectedState.adUse) {
            const _auCard = adFindCard(me, selectedState.adUse.cardId);
            if (!_auCard || !adUseOk(state, myIndex, _auCard)) {
                delete selectedState.adUse;
            } else {
                const _auSlot = abilExtraSlot(L, _abilX);
                const { bg: _auBtn, txt: _auTxt } = themeButton(gameScene, _auSlot.x, _auSlot.y, _auSlot.w, _auSlot.h,
                    `${_auCard.name.toUpperCase()}: vyber hráče ↩`, {
                    ...themeToggleStyle(true), fontSize: '20px',
                    onClick: () => {
                        if (App.blockInput) return;
                        selectedState = { cardIndex: null, action: null };
                        renderUI();
                    },
                });
                if (_auTxt.width > _auSlot.w - 20) _auTxt.setScale((_auSlot.w - 20) / _auTxt.width);
            }
        }

        // Velká vlaková loupež – vzatý vagon čeká na příjemce (klik na postavu). Tlačítko
        // vrátí výběr zpět k vagonům; neplatný výběr (vagon odjel) propadne.
        if (selectedState.gtrPlace) {
            const _gp = selectedState.gtrPlace;
            if (!App.blockInput && !state.players.some((pl, i) => gtrPlaceAimOk(i))) {
                selectedState = { cardIndex: null, action: null };
            } else {
                const _gpCar = (state.gtrTrain?.cars || [])[_gp.carIdx];
                const _gpSlot = abilExtraSlot(L, _abilX);
                const { bg: _gpBtn, txt: _gpTxt } = themeButton(gameScene, _gpSlot.x, _gpSlot.y, _gpSlot.w, _gpSlot.h,
                    `${(_gpCar?.name || 'VAGON').toUpperCase()}: komu? ↩`, {
                    ...themeToggleStyle(true), fontSize: '20px',
                    onClick: () => {
                        if (App.blockInput) return;
                        selectedState = _gp.water
                            ? { cardIndex: _gp.cardIdx, action: 'GTR_WATER' } : { cardIndex: null, action: null };
                        App.gtrTrain = { ...(_gp.water ? { mode: 'water', cardIdx: _gp.cardIdx } : {}),
                                         carIdx: null, advance: _gp.advance, pay: [] };
                        renderUI();
                    },
                });
                if (_gpTxt.width > _gpSlot.w - 20) _gpTxt.setScale((_gpSlot.w - 20) / _gpTxt.width);
            }
        }

        // ── Údolí stínů – Dvojitá rána: zrušit vybranou / připojenou ─────────────
        // Hraje se jako karta (bug U): vybírá se klikem na ni a na kartu BANG! v ruce
        // (decideCardClick), tohle tlačítko jen říká, na co se čeká, a výběr ruší. Sedí NAD
        // slotem schopností, protože ten si v tu chvíli může brát Zúčtování / Lemat – na
        // mobilu ještě o řádek výš, nad „Ukončit tah" (abilExtraSlot v core/layout.js).
        if (_aimPicking || _aimAttached) {
            const _aimSlot = abilExtraSlot(L, _abilX);
            const { bg: _aimBtn, txt: _aimTxt } = themeButton(gameScene, _aimSlot.x, _aimSlot.y, _aimSlot.w, _aimSlot.h,
                _aimPicking ? '🎯 DVOJITÁ RÁNA: vyber BANG! ↩' : '🎯 DVOJITÁ RÁNA (−2 ❤): zrušit ↩', {
                ...themeToggleStyle(true), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    selectedState = { cardIndex: null, action: null };
                    renderUI();
                },
            });
            // Delší popisek se do pevné šířky slotu nevejde – raději ho zmenšit než přetéct.
            if (_aimTxt.width > _aimSlot.w - 20) _aimTxt.setScale((_aimSlot.w - 20) / _aimTxt.width);
            if (App.blockInput) { _aimBtn.setAlpha(0.45); _aimBtn.disableInteractive(); }
        }

        // ── Údolí stínů – Evelyn Shebang: vystřelit místo jedné karty ────────────
        // Ve fázi 1 před první kartou. Nabito → svítí hráči ve vzdálenosti 1 (klik na
        // postavu, drawOpponents); nenabito → líže se klasicky klikem na balíček.
        if (typeof evelynOffer === 'function' && evelynOffer(state, myIndex)) {
            const _evArmed = !!selectedState.evelyn;
            const { bg: _evBtn } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH,
                _evArmed ? 'EVELYN: zrušit ↩' : '💥 EVELYN: −1 karta → BANG!', {
                ...themeToggleStyle(_evArmed), fontSize: '20px',
                onClick: () => {
                    if (App.blockInput) return;
                    selectedState = _evArmed ? { cardIndex: null, action: null }
                                             : { cardIndex: null, action: null, evelyn: true };
                    renderUI();
                },
            });
            if (App.blockInput) { _evBtn.setAlpha(0.45); _evBtn.disableInteractive(); }
        } else if (selectedState.evelyn) {
            delete selectedState.evelyn;
        }

        // ── Dodge City: tlačítka aktivních schopností (na úrovni tlačítka Sida) ─────
        {
            // Fistful – Právo západu: dokud hráč drží vynucenou kartu, nesmí udělat nic
            // jiného (server to odmítne, viz _lawLocked) – tlačítka schopností se proto
            // vůbec nekreslí. Po zahrání vynucené karty jsou zase k dispozici.
            const myPlayTurn = state.phase === "PLAY" && state.currentPlayerIndex === myIndex &&
                !App.blockInput && !_lawForced && !_sniperCan && !_showdownCan && !_steamCan;
            const BTN_Y = L.btnAbilY;   // stejné místo jako [ SID: … ]
            // Chuck Wengam: klik → nabít (zvýrazní se životy); klik na životy = −1 ❤ → 2 karty.
            if (myPlayTurn && hasAbility(me, "Chuck Wengam") && me.health > 1) {
                _abilSlotUsed = true;
                const armed = !!selectedState.chuck;
                themeButton(gameScene, _abilX, BTN_Y, 320, 58, armed ? 'CHUCK: zrušit ↩' : 'CHUCK: −1 ❤ → 2 🂠', {
                    ...themeToggleStyle(armed), fontSize: '21px',
                    onClick: () => { selectedState = armed ? { cardIndex: null, action: null } : { cardIndex: null, action: null, chuck: true }; renderUI(); },
                });
            }
            // José Delgado: odhoď modrou → 2 karty (max 2×). Aktivní režim vybere modrou v ruce.
            if (hasAbility(me, "José Delgado") && (state.phase === "PLAY") && state.currentPlayerIndex === myIndex &&
                (me._joseUses || 0) < 2 && (selectedState.jose || me.hand.some(isBlueCard)) && !App.blockInput && !_sniperCan && !_showdownCan && !_steamCan) {
                _abilSlotUsed = true;
                const active = !!selectedState.jose;
                themeButton(gameScene, _abilX, BTN_Y, 320, 58, active ? 'JOSÉ: zrušit ↩' : 'JOSÉ: modrá → 2 🂠', {
                    ...themeToggleStyle(active), fontSize: '21px',
                    onClick: () => { selectedState = active ? { cardIndex: null, action: null } : { cardIndex: null, action: null, jose: true }; renderUI(); },
                });
            }
            // Doc Holyday: odhoď 2 karty → bang-efekt na cíl v dostřelu (1×/tah).
            if (hasAbility(me, "Doc Holyday") && (state.phase === "PLAY") && state.currentPlayerIndex === myIndex &&
                !me._docUsed && (selectedState.doc || me.hand.length >= 2) && !App.blockInput && !_sniperCan && !_showdownCan && !_steamCan) {
                _abilSlotUsed = true;
                const active = !!selectedState.doc;
                themeButton(gameScene, _abilX, BTN_Y, 320, 58, active ? 'DOC: zrušit ↩' : 'DOC: 2 karty → BANG', {
                    ...themeToggleStyle(active), fontSize: '21px',
                    onClick: () => { selectedState = active ? { cardIndex: null, action: null } : { cardIndex: null, action: null, doc: { staged: [] } }; renderUI(); },
                });
            }
            // Flint Westwood (Divoký západ): 1× za tah vymění 1 kartu z ruky za 2 náhodné
            // z ruky jiného hráče. Nabito → klik na postavu (drawOpponents), pak na kartu
            // v ruce (decideCardClick). Dostřel neplatí, cíl jen musí mít karty.
            if (myPlayTurn && hasAbility(me, "Flint Westwood") &&
                me._flintUsedTurn !== state.turnId && (selectedState.flint || me.hand.length > 0) &&
                state.players.some((pl, i) => i !== myIndex && isInPlay(pl) && (pl.hand || []).length > 0)) {
                _abilSlotUsed = true;
                const active = !!selectedState.flint;
                const label = active
                    ? (selectedState.flint.targetIdx == null ? 'FLINT: zrušit ↩' : 'FLINT: vyber kartu ↩')
                    : '🤝 FLINT: vyměnit';
                themeButton(gameScene, _abilX, BTN_Y, 320, 58, label, {
                    ...themeToggleStyle(active), fontSize: '21px',
                    onClick: () => { selectedState = active ? { cardIndex: null, action: null } : { cardIndex: null, action: null, flint: { targetIdx: null } }; renderUI(); },
                });
            }
            // Lee Van Kliff (Divoký západ): odhoď kartu BANG! a zopakuj efekt hnědé
            // karty, kterou právě zahrál. Nabito → klik na kartu v ruce (cena),
            // pak podle efektu buď rovnou odchází, nebo se čeká na klik na postavu.
            // Co je k opakování a čím se smí platit, říká lvkOffer (core/playability.js).
            {
                const _lvk = (myPlayTurn || selectedState.lvk) ? lvkOffer(state, me, myIndex) : null;
                if (_lvk) {
                    _abilSlotUsed = true;
                    const active = !!selectedState.lvk;
                    const label = active
                        ? (selectedState.lvk.cardId == null ? 'LEE: zrušit ↩' : 'LEE: vyber cíl ↩')
                        : '🔁 OPAKOVAT: ' + _lvk.name;
                    themeButton(gameScene, _abilX, BTN_Y, 360, 58, label, {
                        ...themeToggleStyle(active), fontSize: '18px',
                        onClick: () => { selectedState = active ? { cardIndex: null, action: null } : { cardIndex: null, action: null, lvk: { cardId: null } }; renderUI(); },
                    });
                }
            }
            // Uncle Will (Fistful): 1× za tah zahraj libovolnou kartu jako Hokynářství.
            // Aktivní režim pak čeká na klik na kartu v ruce (stejně jako José/Doc).
            if (myPlayTurn && (selectedState.will || willOffer(state, me, myIndex))) {
                _abilSlotUsed = true;
                const active = !!selectedState.will;
                themeButton(gameScene, _abilX, BTN_Y, 320, 58, active ? 'WILL: zrušit ↩' : 'WILL: karta → 🏪', {
                    ...themeToggleStyle(active), fontSize: '21px',
                    onClick: () => { selectedState = active ? { cardIndex: null, action: null } : { cardIndex: null, action: null, will: true }; renderUI(); },
                });
            }
            // Divoký západ – Lady Růže z Texasu: „vyměnit si místo s hráčem po své
            // pravici". Jediné kliknutí, žádné míření – kdo je po pravici a jestli se
            // to ještě smí (strop x použití za sebou, FAQ Q08), říká roseSwapOffer
            // (core/playability.js), tedy tentýž predikát, jakým se ptá server i bot.
            if (myPlayTurn && !_abilSlotUsed) {
                const _roseIdx = roseSwapOffer(state, myIndex);
                if (_roseIdx != null) {
                    const _roseName = state.players[_roseIdx]?.name || '';
                    themeButton(gameScene, _abilX, BTN_Y, 360, 58, '🔄 VYMĚNIT MÍSTO: ' + _roseName, {
                        fill: THEME.color.panelNum, fillHover: THEME.color.panelHiNum,
                        stroke: THEME.color.goldNum,
                        fontSize: '18px',
                        onClick: () => {
                            if (App.blockInput) return;
                            selectedState = { cardIndex: null, action: null };
                            App.blockInput = true;
                            socket.emit('lady_rose', {});
                            renderUI();
                        },
                    });
                }
            }
            // ── Zlatá horečka: postavy placené valouny (fáze 6) ───────────────
            // Josh a Raddie jsou JEDEN klik bez míření; Jacky je přepínač – zapne míření
            // a vystřelí až klik na cíl v dostřelu (drawOpponents). Ptají se
            // stejnými predikáty jako server i bot (core/goldRush.js), aby klient
            // nenabízel akci, kterou pravidla mlčky odmítnou.
            if (myPlayTurn && !_abilSlotUsed && jackyMurietaOk(state, myIndex)) {
                _abilSlotUsed = true;
                const _jOn = !!selectedState.jacky;
                themeButton(gameScene, _abilX, BTN_Y, 340, 58,
                    _jOn ? 'JACKY: zrušit ↩' : `💥 JACKY: BANG! (${JACKY_COST} 💰)`, {
                    ...themeToggleStyle(_jOn), fontSize: '19px',
                    onClick: () => {
                        if (App.blockInput) return;
                        selectedState = _jOn ? { cardIndex: null, action: null }
                                             : { cardIndex: null, action: null, jacky: true };
                        renderUI();
                    },
                });
            }
            if (myPlayTurn && !_abilSlotUsed && joshMcCloudOk(state, myIndex)) {
                _abilSlotUsed = true;
                themeButton(gameScene, _abilX, BTN_Y, 340, 58, `JOSH: ${JOSH_COST} 💰 → vybavení`, {
                    fill: THEME.color.panelNum, fillHover: THEME.color.panelHiNum,
                    stroke: THEME.color.goldNum, fontSize: '19px',
                    onClick: () => {
                        if (App.blockInput) return;
                        selectedState = { cardIndex: null, action: null };
                        App.blockInput = true;
                        socket.emit('josh_mccloud', {});
                        renderUI();
                    },
                });
            }
            if (myPlayTurn && !_abilSlotUsed && raddieSnakeOk(state, myIndex)) {
                _abilSlotUsed = true;
                const _left = raddieUsesLeft(state, myIndex);
                themeButton(gameScene, _abilX, BTN_Y, 340, 58, `RADDIE: 1 💰 → karta (${_left}×)`, {
                    fill: THEME.color.panelNum, fillHover: THEME.color.panelHiNum,
                    stroke: THEME.color.goldNum, fontSize: '19px',
                    onClick: () => {
                        if (App.blockInput) return;
                        selectedState = { cardIndex: null, action: null };
                        App.blockInput = true;
                        socket.emit('raddie_snake', {});
                        renderUI();
                    },
                });
            }
            // Divoký západ – Zuřivá Doroty: „jmenuj kartu a vyber hráče, který ji musí
            // zahrát". Nabito → přes desku se rozloží mřížka DRUHŮ karet
            // (renderDorothyOverlay, view/screens.js), po výběru se kliká na postavu.
            // Co jde poručit a komu, říká dorothyOffer (core/playability.js) – tentýž
            // predikát, jakým se ptá server i bot. (S Lady Růží se o slot nepere: obě
            // jsou karty událostí Divokého západu a platí vždycky jen jedna z nich.)
            if (myPlayTurn && !_abilSlotUsed) {
                const _dorOffer = dorothyOffer(state, myIndex, clientCardKinds());
                if (_dorOffer) {
                    _abilSlotUsed = true;
                    const _dorArmed = !!selectedState.dorothy;
                    themeButton(gameScene, _abilX, BTN_Y, 360, 58,
                        _dorArmed ? 'DOROTY: zrušit ↩' : '🎭 DOROTY: porouč kartu', {
                        ...themeToggleStyle(_dorArmed), fontSize: '19px',
                        onClick: () => {
                            selectedState = _dorArmed ? { cardIndex: null, action: null }
                                : { cardIndex: null, action: null, dorothy: { cardName: null, offer: _dorOffer } };
                            renderUI();
                        },
                    });
                }
            }
        }

        // Divoký západ – Zuřivá Doroty: rozmyslet si už jmenovanou kartu jde do chvíle,
        // než se vybere cíl. Samo poručení je už započítané do stropu za tah, takže se
        // tím nedá nic vyzískat (a hra se nemá jak zacyklit).
        if (state.phase === 'DOROTHY_TARGET' && state.pendingDorothy?.playerIdx === myIndex) {
            const { bg: _dorCancel } = themeButton(gameScene, _abilX, L.btnAbilY, 340, L.btnH,
                'DOROTY: zrušit poručení ↩', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '19px',
                onClick: () => {
                    if (App.blockInput) return;
                    App.blockInput = true;
                    socket.emit('dorothy_cancel', {});
                    renderUI();
                },
            });
            if (App.blockInput) { _dorCancel.setAlpha(0.45); _dorCancel.disableInteractive(); }
        }

        if (state.isDebug) {
            // Debug nástroje – sjednocený vzhled s herními tlačítky (themeButton). Levý
            // sloupec POD rohovým „Ukončit hru" (30..78), ať se nepřekrývají.
            const _dbgStyle = { origin: [0, 0], fontSize: '16px', textColor: THEME.color.gold };
            themeButton(gameScene, stageLeft() + 30, stageTop() + 90, 156, 42, '🃏 CREATIVE',
                { ..._dbgStyle, onClick: () => showCreativeMode(myIndex) }).bg.setDepth(1000);
            themeButton(gameScene, stageLeft() + 30, stageTop() + 138, 156, 42, '🔎 KARTY',
                { ..._dbgStyle, onClick: () => showCardGallery() }).bg.setDepth(1000);
        }
}


// ── Divácký pohled na hráče 0 (dolní pozice) ─────────────────────────────────
function drawSpectatorPlayer(ctx) {
    const { me, getTex, getCharTex, L } = ctx;
    if (App.seatSwapHide && App.seatSwapHide.has(0)) return;   // Lady Růže – viz drawOpponents

        const player = me;
        const isCurrent = state.currentPlayerIndex === 0;
        const isDead = player.health <= 0 || !!player._ghost || !!player._shadow;   // duch/stín: role zůstává odkrytá (viz drawOpponents)
        const sOpp = L.specScale;
        const cW = 325 * sOpp;
        const cH = 500 * sOpp;
        // Dráha životů jako u hráče u stolu (drawMyArea/drawOpponents): nad 5 životů
        // se v ose pohybu portrétu vyloží druhá karta.
        const specT = livesTrack(player.maxHealth, sOpp);
        const bH = specT.step;   // pozice na životech: 5 nábojnic na kartu
        const g  = 8;
        const livesCX = L.centerX, livesCY = L.specLivesY;

        // Mrtvý hráč dole (divák): zobraz postavu + ODHALENOU roli + zbylé karty jako
        // u soupeřů (drawOpponents), ne lebku.
        const deadRoleMap = { 'Sheriff': 'role_000', 'Outlaw': 'role_001', 'Renegade': 'role_002', 'Deputy': 'role_003' };
        // Cinematika vyřazení – viz shodné gate v drawOpponents: karta role se objeví
        // teprve po odhalení uprostřed obrazovky, ve fázi 'settled' jen drží slot.
        const _deathStage = App.deathSeq[0] || null;
        // Hra pro 3 (Město duchů): role jsou odkryté u všech, viz drawOpponents.
        const _roleSlot = !!state.mode3p || (isDead && !deathCardsStillShown(0));
        const allBoard = [];
        if (_roleSlot) allBoard.push({ _isRole: true, _pseudo: true, _zoomKey: 'role:0',
                                       _tex: roleTexFor(player, deadRoleMap[player.role] || 'role_card_back') });
        if (player.weapon && player.weapon.id !== -1) allBoard.push(player.weapon);
        if (player.board) allBoard.push(...player.board);
        // Divoký západ – Greygory Deck: líznutá dvojice postav leží na konci pásu
        // (stejně jako u soupeřů v drawOpponents) – schopnost je veřejná.
        (player._greygoryChars || []).forEach((nm, k) => allBoard.push({
            _pseudo: true, _tex: getCharTex(nm), _zoomKey: 'greygory:0:' + k
        }));

        const firstRowN = Math.min(allBoard.length, 3);
        const groupW = (firstRowN + 1) * cW + firstRowN * g;
        const groupLeft = livesCX - groupW / 2;
        const livesX_adj = groupLeft + firstRowN * (cW + g) + cW / 2;

        const livesImg2 = gameScene.add.image(livesX_adj, livesCY, 'lives').setScale(sOpp);
        if (isCurrent) livesImg2.setTint(0x44ff44);
        gameScene.cardsSprites.add(livesImg2);
        for (const sp of drawExtraLivesCards(specT, livesX_adj, livesCY, 0, -1, sOpp, 0, null, player.health, 'speclives')) {
            if (isCurrent) sp.setTint(0x44ff44);
        }
        const charY2 = livesCY - bH * livesSlot(specT, player.health);
        const charImg2 = gameScene.add.image(livesX_adj, charY2, getCharTex(player.character)).setScale(sOpp);
        if (applyAttackTint(charImg2, 0, attackHighlight())) { /* útočník – červeně */ }
        else if (isCurrent) charImg2.setTint(0x88ff88);
        gameScene.cardsSprites.add(charImg2);
        registerVeraPortrait(charImg2, player, getCharTex);
        drawAdCubes(charImg2, { id: null, seat: 0, adLoads: player.adLoads || 0 }, true);
        if (player.role === 'Sheriff') {
            gameScene.cardsSprites.add(
                gameScene.add.image(livesX_adj + cW * 0.42, charY2 - cH * 0.45, 'sheriff_star').setScale(sOpp).setDepth(STAR_DEPTH)
            );
        }
        const specNameTxt = gameScene.add.text(livesX_adj, charY2 - cH * 0.52 - 4, player.name,
            { fontSize: '17px', color: isCurrent ? '#ffff88' : '#ccc',
              backgroundColor: 'rgba(0,0,0,0.65)', padding: { x: 5, y: 3 } }).setOrigin(0.5, 1);
        gameScene.cardsSprites.add(specNameTxt);
        drawNuggetTray(0, specNameTxt);

        const texOf = (c) => c._pseudo ? c._tex : getTex(c.id);
        // Skrytá při letu Paniky/Cat Balou i při odhazování karet po smrti; karta role
        // se nekreslí, dokud letí doprostřed obrazovky (fáze 'settled').
        const stealHidden = (c) => c._isRole
            ? (_deathStage === 'settled' || App.roleShuffleHide.has(0))
            : (!c._pseudo && App.stealHideIds.has(c.id));
        const specBoardKey = (c) => 'ob0_' + (c._pseudo ? c._zoomKey : c.id);
        // Divák si karty jen prohlíží (nikam neklika), ale zvětšit si je musí umět stejně
        // jako hráč – včetně odhalené karty role (klíč jako v drawOpponents).
        const specZoom = (img, c) => {
            const key = c._pseudo ? c._zoomKey : c.id;
            img.setInteractive({ useHandCursor: false });
            img._zoomKey = key;
            img.on('pointerover', () => startCardZoom(texOf(c), key));
            img.on('pointerout', scheduleZoomFade);
        };
        for (let i = 0; i < firstRowN; i++) {
            if (stealHidden(allBoard[i])) continue;
            const bX = groupLeft + (firstRowN - 1 - i) * (cW + g) + cW / 2;
            const bImg = gameScene.add.image(bX, livesCY, texOf(allBoard[i])).setScale(sOpp);
            specZoom(bImg, allBoard[i]);
            gameScene.cardsSprites.add(bImg);
            drawAdCubes(bImg, allBoard[i]);
            reflowCard(specBoardKey(allBoard[i]), bImg, bX, livesCY, texOf(allBoard[i]), sOpp, 0);
        }
        for (let i = firstRowN; i < allBoard.length; i++) {
            if (stealHidden(allBoard[i])) continue;
            const col = i - firstRowN;
            const bX = groupLeft + (firstRowN - 1 - col) * (cW + g) + cW / 2;
            const bY = livesCY - (cH + g);
            const bImg = gameScene.add.image(bX, bY, texOf(allBoard[i])).setScale(sOpp);
            specZoom(bImg, allBoard[i]);
            gameScene.cardsSprites.add(bImg);
            drawAdCubes(bImg, allBoard[i]);
            reflowCard(specBoardKey(allBoard[i]), bImg, bX, bY, texOf(allBoard[i]), sOpp, 0);
        }

        const handCount = player.hand?.length || 0;
        if (handCount > 0 && !App.sacaHandHide?.has(0)) {
            const handY = L.specHandY;
            const hSpacing = Math.min(cW * 0.35, 32);
            const totalSpread = (handCount - 1) * hSpacing;
            for (let h = 0; h < handCount; h++) {
                if (App.deathHandHide[0]?.has(h)) continue;   // slot už odletěl (smrt)
                const hx = livesCX - totalSpread / 2 + h * hSpacing;
                // Sacagaway (Divoký západ): divák vidí odkryté ruce stejně jako hráči –
                // karta říká „všichni hráči hrají s odhalenými kartami", je to veřejná
                // informace u stolu (redakce ji pouští i divákovi, viz redactState).
                const hc = player.hand[h];
                const hTex = (hc && hc.id != null && !App.sacaHandDown?.has(0))
                    ? texOf(hc) : 'card_back';
                const hImg = gameScene.add.image(hx, handY, hTex).setScale(sOpp);
                gameScene.cardsSprites.add(hImg);
                reflowCard('oh0_' + h, hImg, hx, handY, hTex, sOpp, 0);
            }
        }
}

// ── Fázové overlaye (kontrola, Black Jack, Kit Carlson, Lucky Duke, store, Sid) ─
// Režim „celý stůl" (Velká vlaková loupež): bannery fáze leží na pevném y 60–160,
// tedy nad horní skupinou soupeřů – a ta se o `L.tableShift` posunula nahoru, takže by
// bannery ležely přes pás vlaku. Posunou se proto s ní (jen to, co drawPhaseOverlays
// nakreslil nad y 170; nic z toho se neodvozuje od stageTop()).
function _shiftTopBanners(from, L) {
    const D = L && L.tableShift;
    if (!D) return;
    const kids = gameScene.cardsSprites.getChildren();
    for (let i = from; i < kids.length; i++) {
        const o = kids[i];
        if (o && typeof o.y === 'number' && o.y <= 170) o.y -= D;
    }
}

function drawPhaseOverlays(ctx) {
    const { getTex, me } = ctx;

    // ── High Noon (přibalené) – Želízka: zvolená barva platí celý tah, ať ji vidí
    // celý stůl (jinak by hráči nechápali, proč soupeř polovinu karet nehraje).
    if (state.activeEvent?.key === 'ZELIZKA') {
        const cp = state.players[state.currentPlayerIndex];
        if (cp && cp._handcuffsSuit) {
            const red = cp._handcuffsSuit === '♥️' || cp._handcuffsSuit === '♦️';
            const txt = gameScene.add.text(1280, 650, `🔗 ${cp._handcuffsSuit}`,
                { fontSize: '26px', color: red ? '#ff8888' : '#ddddee', fontStyle: 'bold',
                  backgroundColor: 'rgba(0,0,0,0.72)', padding: { x: 10, y: 4 } })
                .setOrigin(0.5).setDepth(60);
            gameScene.cardsSprites.add(txt);
        }
    }

    // ── RESPOND: nemodální banner nahoře – co tě ohrožuje / na koho se čeká ──
    // (Připravené Skrč se! má na témže místě svůj banner s platbou.)
    if (selectedState.adDuck == null && state.phase === "RESPOND" && state.pendingResponse?.active && typeof describePendingResponse === 'function') {
        const d = describePendingResponse(state, myIndex);
        if (d) {
            let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
            bg.setStrokeStyle(3, d.forMe ? 0xff5555 : 0xffaa33);
            mAdd(bg, 205);
            // Fistful of Cards útočí BEZ útočníka (jako dynamit) → „od hráče X" vynech
            // a místo toho ukaž, kolik zásahů ze série ještě zbývá.
            const _from = d.attackerName ? ` od hráče ${d.attackerName}` : '';
            const _pf = state.pendingFistful;
            const _ffLeft = (_pf && _pf.playerIdx === state.pendingResponse.targetIdx) ? _pf.hitsLeft : 0;
            const _more = _ffLeft > 0 ? ` (pak ještě ${_ffLeft}×)` : '';
            // Fistful – Odražená střela: neohrožuje život, ale konkrétní vyloženou kartu
            // (ta se zároveň rozsvítí, viz _ricoDefend v drawMyArea).
            const _rcName = d.ricochet ? (d.ricochet.cardName || 'vyloženou kartu') : null;
            if (d.forMe) {
                // Údolí stínů – Dvojitá rána: zásah stojí dva životy (jedno Vedle! stačí).
                const _aim = d.aim ? ' + 🎯 Dvojitá rána (−2 ❤)' : '';
                // Údolí stínů – Henry Block: střílí, protože mu bereš / odhazuješ kartu.
                // Karta se pohne, až výstřel přežiješ.
                let l1 = gameScene.add.text(960, 66,
                    _rcName ? `⚔️ Odražená střela${_from} – ${_rcName}!`
                    : d.henry ? `⚔️ Henry Block (${d.attackerName}) střílí – sáhl jsi na jeho kartu!`
                    : `⚔️ ${d.sourceLabel}${_aim}${_from}!${_more}`,
                    { fontSize: '34px', color: '#ff6666', fontStyle: 'bold' }).setOrigin(0.5);
                mAdd(l1, 206);
                // Údolí stínů – Colorado Bill sejmul piky: nic se zahrát nedá (jen zachránit
                // poslední život – Pivo / Sid / Batoh, to nabízí ruka a tlačítka samy).
                let l2 = gameScene.add.text(960, 112,
                    d.unavoidable ? '🎯 Colorado Bill sejmul ♠ – tenhle BANG! nejde zrušit, klikni na své životy'
                    : _rcName ? `Zahraj ${d.need}, nebo klikni na ohroženou kartu a nech ji zničit`
                            : `Zahraj ${d.need}, nebo klikni na své životy a schytej zásah`,
                    { fontSize: '23px', color: '#ffdddd' }).setOrigin(0.5);
                mAdd(l2, 206);
            } else {
                let l1 = gameScene.add.text(960, 92,
                    _rcName
                        ? `⏳ Čeká se na hráče ${d.targetName} – brání ${_rcName} před Odraženou střelou${_from ? ' (' + _from.trim() + ')' : ''}`
                        : d.henry ? `⏳ Čeká se na hráče ${d.targetName} – brání se výstřelu Henryho Blocka (${d.attackerName}), karta se pohne až po něm`
                        : `⏳ Čeká se na hráče ${d.targetName} – brání se proti ${d.sourceLabel}${_from ? ' (' + _from.trim() + ')' : ''}${_more}`,
                    { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
                mAdd(l1, 206);
            }
        }
    }

    // ── Dodge City – Vera Custer: banner „klikni na postavu, kterou zkopíruješ" ──
    // Volba se dřív klikala ve vlastním okně; v osmi hráčích se do něj sedm portrétů
    // vedle sebe nevešlo (bug 27), takže se kliká rovnou na hráče u stolu. KOHO si
    // vybrala, ostatní vidět nesmí – banner pro ně mluví jen o čekání.
    if (state.phase === "VERA_COPY" && state.pendingVeraCopy) {
        const _vMine = state.pendingVeraCopy.playerIdx === myIndex;
        const _vName = state.players[state.pendingVeraCopy.playerIdx]?.name || '?';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _vMine ? 0xff5555 : 0xffaa33);
        mAdd(bg, 205);
        if (_vMine) {
            let l1 = gameScene.add.text(960, 66, '🎭 Vera Custer – kterou postavu tenhle tah zkopíruješ?',
                { fontSize: '32px', color: '#ff8888', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112, 'Klikni na hráče, jehož schopnost si vezmeš (platí do začátku tvého dalšího tahu)',
                { fontSize: '22px', color: '#ffdddd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_vName} – Vera Custer (kopíruje postavu)`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── A Fistful of Cards – Pokrevní bratři: banner s výzvou ────────────────
    if (state.phase === "BLOOD_BROTHERS" && state.pendingBlood) {
        const _bbMine = state.pendingBlood.playerIdx === myIndex;
        const _bbName = state.players[state.pendingBlood.playerIdx]?.name || '?';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _bbMine ? 0xff5555 : 0xffaa33);
        mAdd(bg, 205);
        if (_bbMine) {
            let l1 = gameScene.add.text(960, 66, '🩸 Pokrevní bratři – dát 1 život?',
                { fontSize: '32px', color: '#ff8888', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112, 'Klikni na zraněného spoluhráče, kterému ho dáš (ty o něj přijdeš)',
                { fontSize: '22px', color: '#ffdddd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_bbName} – Pokrevní bratři (rozdává život)`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Zlatá horečka – Panák / Láhev / Komplic: banner s výzvou k výběru cíle ──
    // Zaplaceno je, teď se jen vybírá, na koho karta půjde (klik na postavu – i vlastní,
    // bug 74). Režim Láhve / Komplice je v titulku, ať je
    // vidět, CO se na cíl zahraje – kartou z ruky to není.
    if (state.phase === "GEAR_TARGET" && state.pendingGearTarget) {
        const _pg = state.pendingGearTarget;
        const _gtMine = _pg.playerIdx === myIndex;
        const _gtName = state.players[_pg.playerIdx]?.name || '?';
        const _gtWhat = _pg.mode ? `${_pg.cardName} jako ${GEAR_MODE_LABEL[_pg.mode]}` : _pg.cardName;
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _gtMine ? 0xff5555 : 0xffaa33);
        mAdd(bg, 205);
        if (_gtMine) {
            let l1 = gameScene.add.text(960, 66, `💰 ${_gtWhat} – vyber ${gearCardPick() ? 'kartu' : 'cíl'}`,
                { fontSize: '32px', color: '#ff8888', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112,
                _pg.card
                    ? 'Klikni na hráče, před kterého kartu vyložíš (i na sebe)'
                    : gearCardPick()
                        ? (_pg.mode === 'PANIC' ? 'Klikni rovnou na kartu, kterou si vezmeš (z ruky, nebo ze stolu)'
                                                : 'Klikni rovnou na kartu, kterou hráč odhodí (z ruky, nebo ze stolu)')
                    : (_pg.mode
                        ? 'Klikni na hráče, na kterého ji zahraješ (zvýraznění jsou platné cíle)'
                        : 'Klikni na hráče, kterému doplníš 1 život (i na sebe)'),
                { fontSize: '22px', color: '#ffdddd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_gtName} – ${_gtWhat} (vybírá cíl)`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Divoký západ – Youl Grinner: banner „dej mu kartu" ────────────────────────
    if (state.phase === "GRINNER_GIVE" && state.pendingGrinner?.queue?.length) {
        const _gIdx = state.pendingGrinner.queue[0];
        const _gMine = _gIdx === myIndex;
        const _gName = state.players[_gIdx]?.name || '?';
        const _gTo = state.players[state.pendingGrinner.grinnerIdx]?.name || '?';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _gMine ? 0xff5555 : 0xffaa33);
        mAdd(bg, 205);
        if (_gMine) {
            let l1 = gameScene.add.text(960, 66, `😁 Youl Grinner – dej hráči ${_gTo} kartu z ruky`,
                { fontSize: '32px', color: '#ff8888', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112, 'Máš víc karet než on – vybíráš si sám, kterou mu dáš',
                { fontSize: '22px', color: '#ffdddd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_gName} – Youl Grinner (dává kartu)`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Divoký západ – Miláček Valentýn: banner „odhoď celou ruku" ────────────────
    if (state.phase === "VALENTINE_DISCARD" && state.pendingValentine) {
        const _vMine = state.pendingValentine.playerIdx === myIndex;
        const _vName = state.players[state.pendingValentine.playerIdx]?.name || '?';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _vMine ? 0xff5555 : 0xffaa33);
        mAdd(bg, 205);
        if (_vMine) {
            let l1 = gameScene.add.text(960, 66, '💘 Miláček Valentýn – odhoď celou ruku',
                { fontSize: '32px', color: '#ff8888', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112,
                `Klikej na karty jednu po druhé – stejný počet si pak dobereš z balíčku (${state.pendingValentine.count})`,
                { fontSize: '22px', color: '#ffdddd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_vName} – Miláček Valentýn (odhazuje ruku)`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }


    // ── Zlatá horečka – Dutch Will: banner „odhoď jednu z líznutých karet" ───────
    if (state.phase === "DUTCH_DISCARD" && state.pendingDutchDiscard) {
        const _dMine = state.pendingDutchDiscard.playerIdx === myIndex;
        const _dName = state.players[state.pendingDutchDiscard.playerIdx]?.name || '?';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _dMine ? 0xffcc44 : 0xffaa33);
        mAdd(bg, 205);
        if (_dMine) {
            let l1 = gameScene.add.text(960, 66, '💰 Dutch Will – odhoď jednu z líznutých karet',
                { fontSize: '32px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112, 'Za odhozenou kartu si vezmeš 1 valoun',
                { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_dName} – Dutch Will (odhazuje líznutou kartu)`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Údolí stínů – Brokovnice: banner „odhoď kartu dle své volby" ─────────────
    if (state.phase === "SHOTGUN_DISCARD" && state.pendingShotgun) {
        const _sMine = state.pendingShotgun.playerIdx === myIndex;
        const _sName = state.players[state.pendingShotgun.playerIdx]?.name || '?';
        const _sBy = state.players[state.pendingShotgun.attackerIdx]?.name || '?';
        // Ozbrojení a nebezpeční – Buntline Special odhazuje stejnou fází (`label`).
        const _sSrc = state.pendingShotgun.label || 'Brokovnice';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _sMine ? 0xff5555 : 0xffaa33);
        mAdd(bg, 205);
        if (_sMine) {
            let l1 = gameScene.add.text(960, 66, `🔫 ${_sSrc} – odhoď kartu z ruky`,
                { fontSize: '32px', color: '#ff8888', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112, `${state.pendingShotgun.label ? 'Výstřel hráče ' + _sBy + ' jsi zrušil' : 'Zasáhl tě ' + _sBy} – kterou kartu odhodíš, vybíráš sám`,
                { fontSize: '22px', color: '#ffdddd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_sName} – ${_sSrc} (odhazuje kartu)`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Údolí stínů – Limonádový Jim: banner „odhoď kartu za +1 život?" ──────────
    if (state.phase === "LEMONADE_OFFER" && state.pendingLemonade) {
        const _lMine = state.pendingLemonade.playerIdx === myIndex;
        const _lName = state.players[state.pendingLemonade.playerIdx]?.name || '?';
        const _lBy = state.players[state.pendingLemonade.beerByIdx]?.name || '?';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _lMine ? 0xffcc44 : 0xffaa33);
        mAdd(bg, 205);
        if (_lMine) {
            let l1 = gameScene.add.text(960, 66, '🍋 Limonádový Jim – odhodíš kartu za +1 ❤️?',
                { fontSize: '32px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112, `${_lBy} zahrál Pivo – klikni na kartu, kterou odhodíš, nebo „Ne, děkuji"`,
                { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_lName} – Limonádový Jim (za Pivo si může doplnit život)`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Ozbrojení a nebezpeční – rozmístění žetonů: banner „rozmísti N ⛁" ────────
    if (state.phase === "AD_PLACE" && state.pendingAdPlace) {
        const _ap = state.pendingAdPlace;
        const _apMine = _ap.playerIdx === myIndex;
        const _apName = state.players[_ap.playerIdx]?.name || '?';
        const _apWhy = AD_PLACE_REASON[_ap.reason] || '';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _apMine ? 0xffcc44 : 0xffaa33);
        mAdd(bg, 205);
        if (_apMine) {
            let l1 = gameScene.add.text(960, 66,
                `⛁ Rozmísti ${_ap.left} ${_ap.left === 1 ? 'žeton' : (_ap.left < 5 ? 'žetony' : 'žetonů')} nabití${_apWhy ? ' (' + _apWhy + ')' : ''}`,
                { fontSize: '32px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            // Bass Greeves: obě na jedno místo, nechat nejde; Red Ringo: jen na karty.
            const _apHint = _ap.oneTarget ? 'Klikni na svou Nebezpečnou kartu nebo postavu – oba žetony půjdou tam'
                : _ap.from === 'CHAR' ? 'Klikni na svou Nebezpečnou kartu – zbytek může zůstat na postavě'
                : 'Klikni na svou Nebezpečnou kartu nebo postavu – zbytek můžeš nechat v zásobě';
            let l2 = gameScene.add.text(960, 112, _apHint,
                { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_apName} – rozmisťuje žetony nabití${_apWhy ? ' (' + _apWhy + ')' : ''}`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Ozbrojení a nebezpeční – předání Bomby (♥♦): „komu ji pošleš?" ──────────
    if (state.phase === "AD_BOMB_PASS" && state.pendingAdBombPass) {
        const _bp = state.pendingAdBombPass;
        const _bpMine = _bp.playerIdx === myIndex;
        const _bpName = state.players[_bp.playerIdx]?.name || '?';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _bpMine ? 0xffcc44 : 0xffaa33);
        mAdd(bg, 205);
        if (_bpMine) {
            let l1 = gameScene.add.text(960, 66, '💣 Bomba – pošli ji jinému hráči',
                { fontSize: '32px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112, 'Klikni na postavu hráče – Bomba k němu odejde i se žetony',
                { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_bpName} – vybírá, komu pošle Bombu`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Ozbrojení a nebezpeční – platba za vylepšení: „zaplať N ⛁ · 1/N" ─────────
    if (adPayNeed() > 0) {
        const _need = adPayNeed(), _paid = adPayPaid();
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _paid >= _need ? 0x88ff88 : 0xffcc44);
        mAdd(bg, 205);
        let l1 = gameScene.add.text(960, 66, `⛁ Zaplať ${_need} · ${_paid}/${_need}`,
            { fontSize: '32px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
        mAdd(l1, 206);
        // Co se po zaplacení dělá (fáze A2: mířit, Skrč se!, Mexicali Kid).
        const _quick = selectedState.adUp && adPaySelCard()?.type === 'Rychlopalba';
        const _done = selectedState.adAl ? 'Zaplaceno – potvrď tlačítkem LÍZNOUT (Al Preacher)'
            : selectedState.adMex ? 'Zaplaceno – klikni na cíl v dostřelu (Mexicali Kid)'
            : (_quick || selectedState.action === 'Šíp')
                ? `Zaplaceno – vyber ${1 + selectedState.adUp} různé cíle (${(selectedState.adTargets || []).length} vybráno)`
            : selectedState.action === 'Squaw' ? 'Zaplaceno – klikni na kartu ve hře, kterou si vezmeš'
            : selectedState.action === 'SHOOT' ? 'Zaplaceno – klikni na cíl'
            : 'Zaplaceno – zahraj kartu klikem na odhazovací balíček';
        let l2 = gameScene.add.text(960, 112, _paid >= _need
            ? _done
            : selectedState.adDuck != null
                ? 'Skrč se!: vezmi 2 žetony (karta se ti vrátí), nebo klikni na odhazovací balíček (bez vylepšení)'
            : 'Klikni na svou postavu nebo Nebezpečnou kartu, odkud žeton vezmeš',
            { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
        if (l2.width > 1090) l2.setScale(1090 / l2.width);
        mAdd(l2, 206);
    }

    // ── Ozbrojení a nebezpeční – fáze A3: na co se čeká (bez platby) ────────────
    const _gtrHint = gtrTableHint();   // Velká vlaková loupež: výběr na stole (view/train.js)
    const _adHint = _gtrHint || adPayNeed() > 0 ? null
        : selectedState.adBass ? '🃏 Bass Greeves – klikni na kartu v ruce, kterou odhodíš (pak 2 ⛁ na jedno místo)'
        : selectedState.adBand ? (selectedState.cardIndex != null
            ? '🎯 Bandalír – klikni na hráče, na kterého vystřelíš BANG! navíc (1 ⛁ z Bandalíru)'
            : 'Bandalír zapnutý – vyber kartu BANG! (druhý klik na Bandalír ho vypne)')
        : selectedState.adFrankie ? '🤏 Frankie Canton – klikni na Nebezpečnou kartu nebo cizí postavu se žetonem'
        : selectedState.adUse ? (adFindCard(state.players[myIndex], selectedState.adUse.cardId)?.type === 'Paklíč'
            ? '🎯 Klikni na hráče – vezmeš mu náhodnou kartu z ruky (Paklíč)'
            : '🎯 Bič – klikni na kartu ve hře (i svou), kterou odhodíš')
        : (selectedState.action === 'Šíp' && selectedState.cardIndex != null)
            ? `🏹 Šíp – vyber ${1 + (selectedState.adUp || 0)} ${(selectedState.adUp || 0) ? 'různé cíle' : 'cíl'} (bez ohledu na vzdálenost)`
        : (selectedState.action === 'Squaw' && selectedState.cardIndex != null)
            ? 'Squaw – klikni na kartu ve hře (i svou), kterou odhodíš'
        : null;
    if (_gtrHint || (_adHint && myIndex != null && state.phase === 'PLAY' && state.currentPlayerIndex === myIndex)) {
        let bg = gameScene.add.rectangle(960, 92, 1120, 64, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, 0xffcc44);
        mAdd(bg, 205);
        let l1 = gameScene.add.text(960, 92, _gtrHint || _adHint, { fontSize: '24px', color: '#ffdd88' }).setOrigin(0.5);
        if (l1.width > 1090) l1.setScale(1090 / l1.width);
        mAdd(l1, 206);
    }

    // ── Údolí stínů – okno úniku: „vyhneš se kartě X?" ───────────────────────────
    if (state.phase === "EVADE_OFFER" && state.pendingEvade) {
        const _pe = state.pendingEvade;
        const _eMine = _pe.targetIdx === myIndex;
        const _eName = state.players[_pe.targetIdx]?.name || '?';
        const _eBy = state.players[_pe.attackerIdx]?.name || '?';
        const _eMick = _eMine && (evadeOptions(state, myIndex) || []).some(c => c.type !== 'Útěk');
        // Ozbrojení a nebezpeční – Ms. Abigail: kartu J–A smí i ignorovat (tlačítko).
        const _eAbby = !!_pe.abigail;
        const _eHasEsc = _eMine && (evadeOptions(state, myIndex) || []).length > 0;
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _eMine ? 0xffcc44 : 0xffaa33);
        mAdd(bg, 205);
        if (_eMine) {
            let l1 = gameScene.add.text(960, 66, `🏃 ${_eBy} na tebe hraje ${_pe.cardName} – vyhneš se?`,
                { fontSize: '32px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            const _eHint = !_eAbby
                ? `Klikni na ${_eMick ? 'Útěk nebo kartu Vedle! (Mick Defender)' : 'Útěk'}, nebo „Nevyhýbat se"`
                : _eHasEsc
                    ? `„Ignorovat" (Ms. Abigail), ${_eMick ? 'Útěk nebo karta Vedle!' : 'Útěk'}, nebo „Nevyhýbat se"`
                    : '„Ignorovat" (Ms. Abigail), nebo „Nevyhýbat se"';
            let l2 = gameScene.add.text(960, 112, _eHint,
                { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
            if (l2.width > 1090) l2.setScale(1090 / l2.width);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_eName} – může se vyhnout kartě ${_pe.cardName}`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Ozbrojení a nebezpeční – okno Al Preachera ───────────────────────────────
    // Al sám vidí po zapnutí platební lištu (níž, adPayNeed) – do té doby tenhle banner.
    if (state.phase === "AD_AL_OFFER" && state.pendingAdAl && !selectedState.adAl) {
        const _al = state.pendingAdAl;
        const _alMine = _al.playerIdx === myIndex;
        const _alName = state.players[_al.playerIdx]?.name || '?';
        const _alBy = _al.fromIdx === myIndex ? 'Ty' : (state.players[_al.fromIdx]?.name || '?');
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _alMine ? 0xffcc44 : 0xffaa33);
        mAdd(bg, 205);
        let l1 = gameScene.add.text(960, 66, _alMine
            ? `📜 Al Preacher – zaplatíš ${AD_AL_COST} ⛁ a lízneš si kartu?`
            : `⏳ ${_alName} (Al Preacher) může za ${AD_AL_COST} ⛁ líznout kartu`,
            { fontSize: _alMine ? '32px' : '24px', color: _alMine ? '#ffdd88' : '#ffcc88',
              fontStyle: _alMine ? 'bold' : 'normal' }).setOrigin(0.5);
        mAdd(l1, 206);
        let l2 = gameScene.add.text(960, 112, `${_alBy} – zahraná karta: ${_al.cardName || '?'}`,
            { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
        mAdd(l2, 206);
    }

    // ── Ozbrojení a nebezpeční – okno Stepního běžce: „zopakuješ sejmutí?" ───────
    // Výsledek sejmutí i jeho popis bere z core/armed.js (adCheckVerdict) – týž dotaz,
    // podle kterého se rozhoduje bot.
    if (state.phase === "AD_REDRAW_OFFER" && state.pendingAdRedraw && state.currentCheck?.card) {
        const _rd = state.pendingAdRedraw;
        const _rdMine = _rd.ownerIdx === myIndex;
        const _rdOwner = state.players[_rd.ownerIdx]?.name || '?';
        const _rdWho = _rd.checkerIdx === myIndex ? 'Ty' : (state.players[_rd.checkerIdx]?.name || '?');
        const _rdCard = state.currentCheck.card;
        const _rdWhat = AD_CHECK_LABEL[state.currentCheck.reason] || 'sejmutí';
        const _rdV = adCheckVerdict(state, state.currentCheck);
        const _rdLoads = (adFindCard(state.players[_rd.ownerIdx], _rd.cardId)?.adLoads) || 0;
        const _rdLine = `${_rdWhat}: ${_rdWho} – ${_rdCard.value}${_rdCard.suit} → ${_rdV ? _rdV.text : '?'}`;
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _rdMine ? 0xffcc44 : 0xffaa33);
        mAdd(bg, 205);
        if (_rdMine) {
            let l1 = gameScene.add.text(960, 66, `🌵 Stepní běžec – zopakuješ sejmutí? (${_rdLoads} ⛁)`,
                { fontSize: '32px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112, _rdLine,
                { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 66, `⏳ ${_rdOwner} může Stepním běžcem nechat sejmutí zopakovat`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112, _rdLine,
                { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
            mAdd(l2, 206);
        }
    }

    // ── Údolí stínů – okno záchrany: „zachráníš ho Obětavým skokem?" ─────────────
    // Kdo je zachránce, ví jen on (redactState mu jedinému nechá `saverIdx`). Ostatní –
    // i oběť – vidí jen to, že se čeká, jestli někdo nezasáhne (R4).
    if (state.phase === "SAVE_OFFER" && state.pendingSave) {
        const _ps = state.pendingSave;
        const _sMine = _ps.saverIdx != null && _ps.saverIdx === myIndex;
        const _vName = state.players[_ps.victimIdx]?.name || '?';
        const _what = _ps.resume === 'NOON' ? 'Pravé poledne'
            : _ps.resume === 'CLICK'
                ? ({ RATTLESNAKE: 'Chřestýš', ROULETTE: 'Ruská ruleta', ZUZANA: 'Madam Zuzana',
                     GAG: 'Roubík', AIM: 'Dvojitá rána' }[state.pendingDynamiteDamage?.source] || 'Dynamit')
                : (state.pendingResponse?.sourceCardName || state.pendingResponse?.sourceCard || 'zásah');
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _sMine ? 0xffcc44 : 0xffaa33);
        mAdd(bg, 205);
        if (_sMine) {
            let l1 = gameScene.add.text(960, 66, `🦸 ${_vName} ztrácí život (${_what}) – zachráníš ho?`,
                { fontSize: '30px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112,
                'Klikni na Obětavý skok (pak si vezmeš 2 karty), nebo „Nezachraňovat"',
                { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ ${_vName} ztrácí život (${_what}) – čeká se, jestli někdo nezasáhne…`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Údolí stínů – odměna za záchranu ─────────────────────────────────────────
    if (state.phase === "SAVE_REWARD" && state.pendingSaveReward) {
        const _pr = state.pendingSaveReward;
        const _rMine = _pr.saverIdx === myIndex;
        const _sName = state.players[_pr.saverIdx]?.name || '?';
        const _vName = state.players[_pr.victimIdx]?.name || '?';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _rMine ? 0xffcc44 : 0xffaa33);
        mAdd(bg, 205);
        if (_rMine) {
            let l1 = gameScene.add.text(960, 66, `🦸 Obětavý skok – ${_vName} přežil, vezmi si odměnu`,
                { fontSize: '30px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112,
                `2 karty z ruky hráče ${_vName} (náhodně), nebo 2 karty z balíčku – kombinovat nejde`,
                { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_sName} – Obětavý skok (vybírá odměnu)`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Údolí stínů – kolečko voleb: Divoká banda, Tornádo, Poker ────────────────
    const _vr = state.pendingVosRound;
    if (_vr && ['BANDIDOS_DISCARD', 'TORNADO_PICK', 'POKER_PICK', 'POKER_TAKE'].includes(state.phase)) {
        // Z ruky vybírají všichni naráz (`waiting`), z vyložených karet Pokeru jen ten,
        // kdo ho zahrál (`playerIdx`).
        const _vWait = state.phase === 'POKER_TAKE' ? [_vr.playerIdx] : (_vr.waiting || []);
        const _vMine = _vWait.includes(myIndex);
        const _vName = _vWait.map(i => state.players[i]?.name).filter(Boolean).join(', ') || '?';
        const _vBy = state.players[_vr.byIdx]?.name || '?';
        const _me = myIndex !== null ? state.players[myIndex] : null;
        const _n = _me ? (_me.hand || []).length : 0;
        const T = {
            BANDIDOS_DISCARD: ['🤠 Divoká banda – odhoď kartu BANG!, nebo 2 karty',
                               _n === 1 ? `${_vBy} zahrál Divokou bandu – máš jedinou kartu, odhodíš ji`
                                        : `${_vBy} zahrál Divokou bandu – označ karty a potvrď`,
                               'Divoká banda (odhazuje)'],
            TORNADO_PICK:     ['🌪️ Tornádo – vyber karty pro hráče po levici',
                               `Dáš ${Math.min(2, _n)} ${Math.min(2, _n) === 1 ? 'kartu' : 'karty'} – předávají všichni najednou, až vyberou všichni`,
                               'Tornádo (vybírá karty pro souseda)'],
            POKER_PICK:       ['🃏 Poker – vylož 1 kartu lícem dolů',
                               `${_vBy} zahrál Poker – když nikdo nevyloží Eso, vezme si až 2 z vyložených`,
                               'Poker (vykládá kartu)'],
            POKER_TAKE:       ['🃏 Poker – vezmi si až 2 vyložené karty',
                               'Klikni na karty uprostřed stolu – zbytek půjde do odhozu',
                               'Poker (bere si z vyložených karet)'],
        }[state.phase];
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _vMine ? 0xffcc44 : 0xffaa33);
        mAdd(bg, 205);
        if (_vMine) {
            mAdd(gameScene.add.text(960, 66, T[0], { fontSize: '32px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5), 206);
            mAdd(gameScene.add.text(960, 112, T[1], { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5), 206);
        } else {
            // Kdo už volil a čeká na ostatní (Tornádo, Poker), ví, že jeho karty ještě nikam nešly.
            const _waitMine = (_vr.picks || []).some(pk => pk.playerIdx === myIndex);
            mAdd(gameScene.add.text(960, _waitMine ? 76 : 92, `⏳ Čeká se na hráče ${_vName} – ${T[2]}`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5), 206);
            if (_waitMine) {
                mAdd(gameScene.add.text(960, 112, state.phase === 'BANDIDOS_DISCARD'
                    ? 'Svou volbu máš hotovou – karty odhodíš, až na tebe přijde řada'
                    : 'Svou volbu máš hotovou – karty se přesunou, až vyberou všichni',
                    { fontSize: '20px', color: '#ffeedd' }).setOrigin(0.5), 206);
            }
        }
    }
    // Poker – vyložené karty leží v řadě uprostřed stolu (stejná místa jako cinematika
    // poker_reveal – geometrie je pokerRow v core/layout.js, na mobilu jinde a menší).
    // Hráč, který Poker zahrál, si klikáním označí až 2.
    if (_vr && _vr.pool && state.phase === 'POKER_TAKE' && !App.vosPoolHide) {
        const _pL = currentLayout();
        const P = pokerRow(_pL);
        const n = _vr.pool.length;
        const _take = _vr.playerIdx === myIndex;
        _vr.pool.forEach((e, i) => {
            const sel = App.vosTakeSel.has(e.card.id);
            const spr = gameScene.add.image(pokerSlotX(_pL, i, n), P.y - (sel ? P.lift : 0), getTex(e.card.id))
                .setScale(P.scale);
            mAdd(spr, 820 + i);
            if (sel) spr.setTint(0xddffdd);
            if (_take && !App.blockInput) {
                spr.setInteractive({ useHandCursor: true });
                spr.on('pointerdown', () => {
                    if (App.blockInput) return;
                    // Stejné pravidlo jako výběr z ruky v kolečku: třetí karta vytlačí nejstarší.
                    const _next = vosToggleCapped([...App.vosTakeSel], e.card.id, POKER_TAKE_MAX);
                    App.vosTakeSel.clear();
                    _next.forEach(id => App.vosTakeSel.add(id));
                    renderUI();
                });
            }
            const from = state.players[e.fromIdx]?.name;
            if (from) {
                mAdd(gameScene.add.text(pokerSlotX(_pL, i, n), P.labelY, from,
                    { fontSize: '18px', color: '#ffeedd', backgroundColor: 'rgba(0,0,0,0.6)', padding: { x: 6, y: 2 } })
                    .setOrigin(0.5), 821 + i);
            }
        });
    }

    // ── Zlatá horečka – Josh McCloud si lízl Láhev / Komplice: jak ji zahraje? ────
    // Nabídka je plochá řada tlačítek uprostřed desky; režimy prověřila pravidla
    // (pendingGearMode.modes), takže je každý z nich opravdu hratelný. Zrušit nejde –
    // karta je zaplacená a nabídka není prázdná.
    if (state.phase === "GEAR_MODE" && state.pendingGearMode) {
        const _gmMine = state.pendingGearMode.playerIdx === myIndex;
        const _gmName = state.players[state.pendingGearMode.playerIdx]?.name || '?';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _gmMine ? 0xffcc44 : 0xffaa33);
        mAdd(bg, 205);
        if (_gmMine) {
            let l1 = gameScene.add.text(960, 70,
                `🥃 ${state.pendingGearMode.cardName} – jak ji zahraješ?`,
                { fontSize: '30px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            const modes = state.pendingGearMode.modes || [];
            const W = 220, GAP = 16;
            const total = modes.length * W + (modes.length - 1) * GAP;
            modes.forEach((m, k) => {
                const x = 960 - total / 2 + k * (W + GAP) + W / 2;
                const { bg: b, txt: t } = themeButton(gameScene, x, 150, W, 52,
                    GEAR_MODE_LABEL[m] || m, {
                    fill: THEME.color.panelNum, fillHover: THEME.color.panelHiNum,
                    stroke: THEME.color.goldNum, fontSize: '20px',
                    onClick: () => {
                        if (App.blockInput) return;
                        App.blockInput = true;
                        socket.emit('gear_mode', { mode: m });
                        renderUI();
                    },
                });
                b.setDepth(206); if (t) t.setDepth(207);
            });
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_gmName} – vybírá, jak vybavení zahraje`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Fistful – Ruská ruleta: banner kolečka „odhoď kartu Vedle!" ────────────────
    if (state.phase === "ROULETTE_DISCARD" && state.pendingRoulette) {
        const _rMine = state.pendingRoulette.playerIdx === myIndex;
        const _rName = state.players[state.pendingRoulette.playerIdx]?.name || '?';
        let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
        bg.setStrokeStyle(3, _rMine ? 0xff5555 : 0xffaa33);
        mAdd(bg, 205);
        if (_rMine) {
            let l1 = gameScene.add.text(960, 66, '🎲 Ruská ruleta – odhoď kartu Vedle!',
                { fontSize: '32px', color: '#ff8888', fontStyle: 'bold' }).setOrigin(0.5);
            mAdd(l1, 206);
            let l2 = gameScene.add.text(960, 112, 'Odhodit musíš – kdo nemůže, ztrácí 2 životy a efekt končí',
                { fontSize: '22px', color: '#ffdddd' }).setOrigin(0.5);
            mAdd(l2, 206);
        } else {
            let l1 = gameScene.add.text(960, 92,
                `⏳ Čeká se na hráče ${_rName} – Ruská ruleta (odhazuje Vedle!)`,
                { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
            mAdd(l1, 206);
        }
    }

    // ── Kontrolní líznutí (Barel/Jourdonnais, Dynamit, Vězení): banner „co a proč" ──
    // Bez něj se jen rozsvítí balíček a hráč netuší, na co kliká ani co karta rozhodne.
    if ((state.phase === "BARREL_DRAW" || state.phase === "CHECK_DRAW") && typeof describePendingCheck === 'function') {
        const c = describePendingCheck(state, myIndex);
        if (c) {
            let bg = gameScene.add.rectangle(960, 92, 1120, 96, 0x000000, 0.8).setDepth(205);
            bg.setStrokeStyle(3, c.forMe ? 0xff8800 : 0xffaa33);
            mAdd(bg, 205);
            if (c.forMe) {
                let l1 = gameScene.add.text(960, 66, c.title,
                    { fontSize: '32px', color: '#ffbb55', fontStyle: 'bold' }).setOrigin(0.5);
                mAdd(l1, 206);
                let l2 = gameScene.add.text(960, 112, c.detail,
                    { fontSize: '22px', color: '#ffeedd' }).setOrigin(0.5);
                mAdd(l2, 206);
            } else {
                let l1 = gameScene.add.text(960, 92,
                    `⏳ Čeká se na hráče ${c.waitingName} – kontrolní líznutí (${c.short})`,
                    { fontSize: '24px', color: '#ffcc88' }).setOrigin(0.5);
                mAdd(l1, 206);
            }
        }
    }

    // CHECKING (Dynamit/Vězení/Barel/Jourdonnais) a BLACK_JACK_CHECK už NEMAJÍ modal
    // s tlačítkem – běží automatická reveal animace (startCheckReveal / startBlackJackReveal
    // v game.js, spuštěná z přechodu fáze v net/handlers.js). Čekajícího hráče zvýrazní
    // standardní „čekací" highlight (pendingActor). Kontrolní karta se v odhozu nezobrazí,
    // dokud tam reveal nedoletí (viz drawDrawPiles).

    if (state.phase === "KIT_CARLSON" && state.currentPlayerIndex === myIndex) {
        const kc = state.kitCarlsonState;

        const spacing = 260;
        const startX = 960 - spacing;

        kc.revealed.forEach((card, i) => {
            // Karta ještě letí z balíčku do panelu (rozdávání) – slot zatím prázdný.
            if (App.kitDealIds.has(card.id)) return;
            // Už vybraná (letí/je v ruce) – v panelu ji nekresli (server: pickedIds,
            // lokálně optimisticky: App.kitPicked hned po kliknutí).
            if (kc.pickedIds?.includes(card.id) || App.kitPicked.includes(card.id)) return;
            let cx = startX + i * spacing;
            let cSprite = gameScene.add.image(cx, 480, getTex(card.id)).setScale(0.6);
            cSprite.setInteractive({ useHandCursor: true });
            cSprite.on('pointerover', () => { cSprite.setScale(0.65); cSprite.setTint(0xddffdd); });
            cSprite.on('pointerout', () => { cSprite.setScale(0.6); cSprite.clearTint(); });
            // Fistful – Právo západu: vynucená je druhá karta, kterou si Kit nechá, a to
            // v pořadí BALÍČKU, ne v pořadí klikání (FAQ Q12) – řada leží v pořadí balíčku,
            // takže je to ta ponechaná s druhým nejnižším indexem. Rozhodne se až posledním
            // výběrem; ukáže se pak celému stolu (server pošle law_reveal, který ji sám
            // dopraví do ruky), takže by se s ní vlastní let zdvojil. Když ale vynucená
            // vyjde na kartu vybranou DŘÍV, tahle poslední letí do ruky normálně a
            // law_reveal si tu dřívější vytáhne z ruky zpátky (stará se o staging sám).
            const _kitPicks = kc.pendingAdd || [];
            const _kitLastPick = _kitPicks.length === (kc.needed || 2) - 1;
            const _kitLawPick = eventActive(state, 'PRAVO_ZAPADU') && _kitLastPick &&
                [..._kitPicks, i].sort((a, b) => a - b)[1] === i;
            let _kitPickSent = false;
            cSprite.on('pointerdown', () => {
                if (_kitPickSent || App.revealLocked) return;
                _kitPickSent = true;
                if (!App.kitPicked.includes(card.id)) App.kitPicked.push(card.id);
                // Vybraná velká karta letí rovnou do ruky se zmenšením (0.6 → ruka),
                // nečeká na druhý výběr. Staging skryje kartu v ruce do doletu.
                if (!_kitLawPick) {
                    animateDrawToMyHand(myIndex, card.id, cx, 480, { faceUp: true, startScale: 0.6, duration: 460 });
                }
                renderUI();   // panel ji hned přestane kreslit (App.kitPicked)
                socket.emit('kit_carlson_pick', i);
            });
            mAdd(cSprite);
        });
    }

    if (state.phase === "LUCKY_DUKE") {
        const ld = state.luckyDukeState;
        const isMyCheck = ld.checkContext.playerIdx === myIndex;

        ld.cards.forEach((card, i) => {
            // Karta ještě letí z balíčku do panelu (rozdávání) – slot zatím prázdný.
            if (App.luckyDealIds.has(card.id)) return;
            // Sdílená geometrie s rozdáváním (startLuckyDukeDeal) – karet je 2, nebo 3
            // (Zlatá horečka, Podkova: „odkryj o kartu navíc a vyber výsledek").
            const _slot = getLuckySlotPos(i, ld.cards.length);
            let cSprite = gameScene.add.image(_slot.x, _slot.y, getTex(card.id)).setScale(_slot.scale);
            mAdd(cSprite);

            // Marky se při výběru ZÁMĚRNĚ nezvýrazňují (blikání na obou kartách mate) –
            // pulz proběhne až na vybrané kartě uprostřed obrazovky, viz playLuckyDukeResult.
            // revealLocked: dokud se karty rozdávají / míchá se uprostřed, nevybírá se.
            if (isMyCheck && !App.revealLocked) {
                cSprite.setInteractive({ useHandCursor: true });
                cSprite.setTint(0xddffdd);
                cSprite.on('pointerover', () => { cSprite.setScale(_slot.scale * 1.11); cSprite.setTint(0xffff44); });
                cSprite.on('pointerout', () => { cSprite.setScale(_slot.scale); cSprite.setTint(0xddffdd); });
                cSprite.on('pointerdown', () => socket.emit('lucky_duke_pick', i));
            }
        });
    }

    if (state.phase === "STORE") {
        // Žádný overlay ani text – řada karet (stejně velkých jako balíčky) leží na
        // stole těsně pod zvednutými balíčky.
        const lift = App.storePileLiftY || 0;
        const cards = state.storeCards || [];
        const count = cards.length;
        const isMyPickTurn = state.storePickerIndex === myIndex && !App.storeLocked;
        // Jeden výběr na jedno vykreslení: dokud nedorazí nový stav (na pomalé lince
        // to je i půl vteřiny), zůstávají všechny karty nakreslené a klikatelné –
        // druhý klik by vybíral už za dalšího hráče. Server to odmítne (server/guard.js),
        // tady jen zhasneme UI, ať to nesvádí.
        let _storePickSent = false;

        cards.forEach((card, i) => {
            if (!card) return;
            // Karta ještě letí z balíčku (rozdávání) – slot zatím prázdný, objeví se po doletu.
            if (App.storeDealIds.has(card.id)) return;
            const slot = getStoreSlotPos(i, count, lift);
            let cSprite = gameScene.add.image(slot.x, slot.y, getTex(card.id)).setScale(0.3).setDepth(58);

            if (isMyPickTurn) {
                cSprite.setInteractive({ useHandCursor: true });
                cSprite.setTint(0xddffdd);
                // Po najetí jen lehce zvětšit (do všech stran), ne posouvat nahoru.
                // Dotyk: hover efekt přeskoč (jinak karta zůstane zvětšená bez „pointerout").
                cSprite.on('pointerover', (pointer) => { if (pointer?.wasTouch) return; cSprite.setTint(0xffff44); cSprite.setScale(0.34); });
                cSprite.on('pointerout', () => { cSprite.setTint(0xddffdd); cSprite.setScale(0.3); });
                cSprite.on('pointerdown', () => {
                    if (_storePickSent) return;
                    _storePickSent = true;
                    socket.emit('store_pick', { playerIdx: myIndex, cardIdx: i });
                });
            }
            mAdd(cSprite, 58);
        });
    }

    // Claus "The Saint" (Fistful): odkrytá řada + banner s tím, PRO KOHO se právě vybírá.
    // Claus vidí líce uprostřed stolu a kliká; ostatní i divák vidí ruby zaparkované
    // u jeho místa (redactState je zakrývá), pod úhlem jeho sedadla – jako u Kita Carlsona.
    // Geometrie řady je v clausPanelLayout (game.js) – jediný zdroj pro kreslení i lety.
    if (state.phase === "CLAUS_GIVE" && state.clausState) {
        const cs = state.clausState;
        const revealed = cs.revealed || [];
        const P = App.clausPanel || clausPanelLayout(revealed.length);
        const mine = state.currentPlayerIndex === myIndex && myIndex !== null;
        // Jeden výběr na jedno vykreslení: dokud nedorazí nový stav, zůstávají karty
        // nakreslené a klik navíc by vybíral už za dalšího příjemce (server ho odmítne,
        // tady jen zhasneme UI). Stejná dohoda jako u hokynářství.
        let _clausPickSent = false;
        // Stůl s vlakem: řada leží na pásu vlaku, podklad ho po dobu rozdělování zakryje.
        if (P.panel) {
            const bg = gameScene.add.rectangle(P.panel.x, P.panel.y, P.panel.w, P.panel.h, 0x1a0f06, 0.88)
                .setStrokeStyle(2, 0xc9a25a, 0.9);
            mAdd(bg, 5);
        }
        revealed.forEach((card, i) => {
            if (App.clausDealSlots?.has(i)) return;      // ještě letí z balíčku
            if (cs.picked?.includes(i)) return;          // už rozdaná (stav)
            if (App.clausTakenSlots?.has(i)) return;     // právě odlétá k příjemci
            const slot = clausSlotPos(i);
            const cSprite = gameScene.add.image(slot.x, slot.y, getTex(card?.id))
                .setScale(P.scale).setAngle(P.angle || 0);
            if (mine && !App.blockInput && !App.revealLocked) {
                cSprite.setInteractive({ useHandCursor: true });
                cSprite.setTint(0xddffdd);
                cSprite.on('pointerover', (pointer) => {
                    if (pointer?.wasTouch) return;
                    cSprite.setScale(P.scale * 1.08); cSprite.setTint(0xffff44);
                });
                cSprite.on('pointerout', () => { cSprite.setScale(P.scale); cSprite.setTint(0xddffdd); });
                cSprite.on('pointerdown', () => {
                    if (_clausPickSent) return;
                    _clausPickSent = true;
                    App.blockInput = true;
                    socket.emit('claus_give', { cardIdx: i });
                });
            }
            mAdd(cSprite);
        });

        const toIdx = cs.toIdx;
        const self = toIdx === state.currentPlayerIndex;
        const left = self ? Math.max(0, (cs.keep || 0) - (cs.taken || 0)) : (cs.queue || []).length;
        const plural = (n) => n === 1 ? 'kartu' : n < 5 ? 'karty' : 'karet';
        const txt = !mine ? 'Claus the Saint rozděluje karty…'
            : self ? `Claus the Saint – vezmi si ${left} ${plural(left)} pro sebe`
                   : `Claus the Saint – dej kartu hráči ${state.players[toIdx]?.name || '?'} (zbývá ${left})`;
        const l1 = gameScene.add.text(P.panel ? P.panel.x : 960, P.panel ? P.panel.headY : 70, txt,
            { fontSize: '26px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
        mAdd(l1, 206);
    }

    // „Odhoď další kartu" (Dodge City): banner. Zrušení = klik zpět na hlavní (hranou) kartu.
    if (state.phase === "DISCARD_ANOTHER" && state.pendingDiscardAnother?.playerIdx === myIndex) {
        // Fistful – Odstřelovač: cenou je DRUHÁ karta Bang!, ne libovolná karta.
        const _daSniper = state.pendingDiscardAnother.effect === 'sniper';
        let l1 = gameScene.add.text(960, 70,
            _daSniper ? '🎯 Odstřelovač – klikni na druhou kartu Bang!'
                      : 'Klikni na kartu, kterou odhodíš jako cenu',
            { fontSize: '26px', color: '#ffdd88', fontStyle: 'bold' }).setOrigin(0.5);
        mAdd(l1, 206);
    }

    if (state.phase === "SID_SAVE" && state.pendingSidSave?.playerIdx === myIndex) {
        let overlay = gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.6).setDepth(200);
        gameScene.cardsSprites.add(overlay);
        const needed = state.pendingSidSave.firstDiscarded ? 1 : 2;
        let label = gameScene.add.text(960, 300,
            `⚠️ Sid Ketchum – zahoď ${needed} kartu${needed > 1 ? 'y' : 'u'} abys přežil!`,
            { fontSize: '36px', color: '#ff8800', backgroundColor: 'rgba(0,0,0,0.8)', padding: 15 })
            .setOrigin(0.5);
        mAdd(label);
        me.hand.forEach((card, index) => {
            let posX = 600 + index * 120;
            let cSprite = gameScene.add.image(posX, 540, getTex(card.id))
                .setScale(0.35).setTint(0xff6666).setInteractive({ useHandCursor: true });
            cSprite.on('pointerdown', () => {
                socket.emit('sid_save_discard', { playerIdx: myIndex, cardIdx: index });
            });
            mAdd(cSprite);
        });
    }
}


// ── Balíčky: dobírací + odhazovací hromádka, zvýraznění lízání/check (vrací isMyDraw) ─
// Rozšíření High Noon / A Fistful of Cards / Divoký západ: balíček událostí rubem nahoru a vedle něj
// hromádka už odkrytých karet lícem nahoru (nová vždy překryje předchozí, hromádka roste
// do výšky – stejně jako odhoz). Kreslí se pro OBA balíčky; kde který leží, rozhoduje
// eventSlot (game.js) podle toho, která rozšíření se hrají. Balíčky se zvedají při
// hokynářství (řada rozdaných karet sahá při 7 hráčích až na x=1320, takže bez zvednutí
// by přes ně ležela).
// Vrchní (platná) karta jde zvětšit najetím kurzoru – stejná cesta jako u vrchní karty odhozu.
// Pole stavu a klientský „zbytek balíčku" podle toho, o který balíček událostí jde.
const EVENT_DECK_FIELDS = {
    hn:  { deck: 'eventDeck', pile: 'eventPile', left: 'hnDeckLeft' },
    ff:  { deck: 'ffDeck',    pile: 'ffPile',    left: 'ffDeckLeft' },
    wws: { deck: 'wwsDeck',   pile: 'wwsPile',   left: 'wwsDeckLeft' },
};
// Divoký západ – Madam Zuzana: „Během svého tahu musí každý hráč zahrát alespoň 3 karty."
// Hráč na tahu vidí svůj závazek přímo na kartě události – jemný tint místo dalšího
// textu nebo rámečku (stůl už má tři zvýrazňovací barvy a čtvrtý křiklavý prvek uprostřed
// by je přebíjel). Sytost je proto výrazně níž než u ATTACK_TINT. Kreslí se to JEN jemu:
// ostatním leží karta neobarvená, je to ukazatel jeho vlastního závazku, ne stav stolu.
const ZUZANA_OK_TINT   = 0xbfe6bf;   // 3+ karet – splněno
const ZUZANA_WARN_TINT = 0xe6bfbf;   // 0–2 karty – hrozí ztráta života
function zuzanaTint(card) {
    if (!card || card.key !== 'MADAM_ZUZANA') return null;
    if (!state || myIndex === null || myIndex === undefined) return null;   // divák
    if (state.currentPlayerIndex !== myIndex) return null;
    const me = state.players?.[myIndex];
    if (!me || me.health <= 0) return null;
    return (me._playedThisTurn || 0) >= 3 ? ZUZANA_OK_TINT : ZUZANA_WARN_TINT;
}

function drawEventPile(ctx, which) {
    const { scaleDeck } = ctx;
    if (!state) return;
    const F = EVENT_DECK_FIELDS[which] || EVENT_DECK_FIELDS.hn;
    // App.hnDeckLeft / ffDeckLeft / wwsDeckLeft: po dobu cinematiky odkrytí kreslíme
    // balíček podle animace, ne podle stavu (ten dorazí až po ní). Karta z balíčku odchází
    // HNED, takže při odkrytí poslední musí balíček zmizet se startem letu, ne až na konci.
    const left = App[F.left] ?? (state[F.deck]?.length || 0);
    const pile = state[F.pile] || [];
    if (!left && !pile.length) return;   // tohle rozšíření se nehraje

    const slot = eventSlot(which);
    if (!slot) return;
    const pxPerCard = 0.25;
    const baseY = slot.y;
    const prefix = eventTexPrefix(which);

    if (left > 0) {
        const backKey = prefix + 'back';
        const backTex = gameScene.textures.exists(backKey) ? backKey : 'card_back';
        const topY = baseY - (left - 1) * pxPerCard / 2;
        for (let k = left - 1; k >= 0; k--) {
            const layer = gameScene.add.image(slot.deckX, topY + k * pxPerCard, backTex).setScale(scaleDeck);
            gameScene.cardsSprites.add(layer);
        }
    }

    // Hromádka odkrytých: spodní karty vykukují nepatrně natočené, vrchní leží rovně
    // a je čitelná. Natočení je deterministické z ID karty (stejné u všech hráčů).
    // Nová karta se sem NEPŘIDÁVÁ dřív, než dorazí stav – během její cinematiky letí
    // jako samostatný sprite a stav (s ní na vrcholu) čeká ve frontě (net/handlers.js),
    // takže tady je pořád vidět předchozí platná karta.
    const topY = baseY - (pile.length - 1) * pxPerCard / 2;
    for (let i = 0; i < pile.length; i++) {
        const card = pile[i];
        const facePrefix = eventTexPrefix(which, card);
        const tex = facePrefix + card.art;
        if (!gameScene.textures.exists(tex)) continue;
        const isTop = i === pile.length - 1;
        const angle = isTop ? 0 : (((card.id * 2654435761) >>> 0) % 700) / 100 - 3.5;
        const spr = gameScene.add.image(slot.activeX, topY + (pile.length - 1 - i) * pxPerCard, tex)
            .setScale(scaleDeck).setAngle(angle).setDepth(i);
        gameScene.cardsSprites.add(spr);
        if (!isTop) continue;
        const zt = zuzanaTint(card);
        if (zt !== null) spr.setTint(zt);
        const zoomKey = facePrefix + card.id;
        spr.setInteractive();
        spr._zoomKey = zoomKey;
        spr.on('pointerover', () => startCardZoom(tex, zoomKey));
        spr.on('pointerout', scheduleZoomFade);
    }
}

// ── Zlatá horečka: rub balíčku vybavení = vstup do obchodu ───────────────────
// Obchod má 3 karty lícem vzhůru + rub, a na to na desce místo není: po zapnutí všech
// tří balíčků událostí zabírá vodorovné pásmo balíčků x 420–1330 a nad ním leží druhá
// řada karet horních soupeřů. Nabídka se proto otevírá KLIKEM na tenhle rub jako
// překryvné okno (renderGearShopOverlay, view/screens.js) a na stole zůstává jen
// hromádka s počtem karet.
//
// Rub vybavení (`zh_back`) dotahuje loader rozšíření; do té doby ho zastoupí rub
// hrací karty (gearBackTex v game.js).
//
// Na CELÉM STOLE leží rub i nabídka v pásu a žádné okno není (drawGearShopBand,
// view/shop.js).
function drawGearPile(ctx) {
    const { scaleDeck } = ctx;
    if (!state || !goldRushOn(state)) return;
    if (currentLayout().shopBand) { drawGearShopBand(currentLayout().shopBand); return; }
    const slot = gearDeckSlot();
    const backTex = gearBackTex();
    // Do hromádky se počítají i odhozené karty – leží lícem vzhůru POD balíčkem
    // a zamíchají se do něj, jakmile se na vrch dostanou (viz _gearDraw).
    const left = (state.gearDeck?.length || 0) + (state.gearPile?.length || 0);
    const pxPerCard = 0.25;
    const layers = Math.max(1, Math.min(left, 40));
    const topY = slot.y - (layers - 1) * pxPerCard / 2;
    let top = null;
    for (let k = layers - 1; k >= 0; k--) {
        const img = gameScene.add.image(slot.x, topY + k * pxPerCard, backTex).setScale(scaleDeck);
        if (!left) img.setAlpha(0.35);
        gameScene.cardsSprites.add(img);
        if (k === 0) top = img;
    }
    const myTurn = myIndex != null && gearShopOpen(state, myIndex);
    const label = gameScene.add.text(slot.x, topY - 500 * scaleDeck / 2 - 6,
        myTurn ? '💰 OBCHOD' : 'VYBAVENÍ',
        { fontFamily: THEME.fontUI, fontSize: '17px', fontStyle: 'bold',
          color: myTurn ? '#ffd24d' : '#bbbbbb',
          backgroundColor: 'rgba(0,0,0,0.7)', padding: { x: 6, y: 3 } })
        .setOrigin(0.5, 1).setDepth(46);
    gameScene.cardsSprites.add(label);
    const count = gameScene.add.text(slot.x, topY + 500 * scaleDeck / 2 + 4, String(left),
        { fontFamily: THEME.fontUI, fontSize: '16px', color: '#dddddd',
          backgroundColor: 'rgba(0,0,0,0.6)', padding: { x: 5, y: 2 } })
        .setOrigin(0.5, 0).setDepth(46);
    gameScene.cardsSprites.add(count);

    // Nahlédnout do obchodu smí kdokoli (nabídka je veřejná) – kupovat jen hráč na tahu,
    // což řeší samo okno (zašedlé karty + důvod z gearBuyReason).
    if (!top) return;
    top.setInteractive({ useHandCursor: true });
    if (myTurn) top.setTint(0xffe98a);
    top.on('pointerdown', () => { App.gearShop = true; renderUI(); });
}

function drawDrawPiles(ctx) {
    const { getTex, scaleDeck, me } = ctx;

    // Hokynářství zvedne oba balíčky nahoru, aby se pod ně vešla řada karet.
    const _lift = App.storePileLiftY || 0;
    const deckX = DECK_X, deckY = DECK_Y - _lift;
    const discardX = DISCARD_X, discardY = DISCARD_Y - _lift;

    // Ozbrojení a nebezpeční: zásoba žetonů nabití leží mezi oběma balíčky a zvedá se s nimi.
    drawAdSupply(ctx.L || currentLayout(), _lift);
    // Zlatá horečka: společná zásoba valounů hned pod nimi.
    drawNuggetSupply(ctx.L || currentLayout(), _lift);

    const pxPerCard = 0.25;   // tenčí hromádky (dříve 0.5)
    const stackTop = (count) => deckY - (count - 1) * pxPerCard / 2;

    // Během míchání se balíček nekreslí (místo počtu 🔀) – platí i pro míchání
    // v hokynářství, které běží ve zvednuté poloze (App.storeShuffling).
    const _hideDeck = App.reshuffleAnimating || App.reshuffleIsProactive || App.storeShuffling ||
                      App.revealShuffling;
    // Po dobu rozdávání (hokynářství i odkrytá řada Kita/Clause) kreslíme balíček podle
    // vlastního počtu (App.dealDeckCount), ne podle stavu – ten už obsahuje zamíchaný
    // balíček. Viz startStoreCinematic/dealStoreCards a dealRevealRow v game.js.
    const _deckCount = App.dealDeckCount !== null && App.dealDeckCount !== undefined
        ? App.dealDeckCount : (state.deck.cards?.length ?? 0);

    {
        const total = _hideDeck ? 0 : _deckCount;
        if (total > 0) {
            const topY = stackTop(total);
            // Vykreslíme jen horních max 80 vrstev (výkon), ale VŽDY včetně k===0 –
            // to je interaktivní vrch balíčku (tint/klik). Dřív se ořezávalo odspodu
            // (renderFrom = total-80), takže při balíčku >80 karet (rozšíření!) se k===0
            // nevykreslil a zvýraznění/klikatelnost se odpojily o kus níž.
            const renderCount = Math.min(total, 80);
            for (let k = renderCount - 1; k >= 0; k--) {
                const ly = topY + k * pxPerCard;
                const layer = gameScene.add.image(deckX, ly, 'card_back').setScale(scaleDeck);
                gameScene.cardsSprites.add(layer);
                if (k === 0) {
                    var _deckTopY = ly;
                    var _deckSprite = layer;
                }
            }
        }
    }
    if (typeof _deckTopY === 'undefined') { var _deckTopY = deckY; var _deckSprite = null; }
    let deckSprite = _deckSprite || (() => {
        const s = gameScene.add.image(deckX, deckY, 'card_back').setScale(scaleDeck).setAlpha(0);
        gameScene.cardsSprites.add(s); return s;
    })();

    if (_hideDeck) {
        deckSprite.setAlpha(0);
    }

    let discardSprite = null;
    // Pedro Ramirez: z odhozu se bere jen PRVNÍ karta fáze lízání. Jakmile hráč klikne na
    // balíček, volba padá – a padnout musí HNED, ne až s potvrzením serveru: do té doby
    // šlo na odhoz kliknout a hra si z něj vzala kartu navíc (bug 57). Naklikané, ještě
    // nepotvrzené líznutí drží App.pendingDrawCount (core/drawCounter.js).
    const isPedroDraw = state.phase === "DRAW" &&
                        state.drawPhaseState?.playerIdx === myIndex &&
                        (state.drawPhaseState?.options || []).includes('discard') &&
                        state.deck.discardPile.length > 0 &&
                        App.pendingDrawCount === 0 && !App.pedroDrawLock;
    // A Fistful of Cards – Opuštěný důl: z odhozu se líže JEN ve fázi 1 hráče na tahu
    // (FAQ Q03/Q04, viz mineOn v game.js). Jen tehdy se prohodí, na kterou hromádku se
    // kliká a která svítí; sejmutí, hokynářství i zahrané karty zůstávají na svých
    // místech. Odhoz nad limit karet na konci tahu sice pod dolem letí na balíček, ale
    // ten se klika z RUKY, takže se zvýraznění hromádek netýká.
    const _mine = !!state._mineTurn && state.phase === "DRAW" &&
                  !!state.drawPhaseState?.isStartOfTurn && (state.deck.discardPile?.length || 0) > 0;
    // POZOR: setInteractive lze na sprite nastavit jen JEDNOU – opakované volání už
    // `useHandCursor` nepřepíše. Všechny důvody, proč má pravá hromádka ručičku, proto
    // musí být tady (níž se sprite jen tintuje a věší se na něj klik). DE_DECK = „odhoď
    // další kartu" bez cíle (Whisky/Rvačka) – potvrzuje se klikem na odhazovací balíček.
    const _wantsDiscardClick = (selectedState.action === "PLAY_CARD" && selectedState.cardIndex !== null && adPayPaid() >= adPayNeed()) ||
        (selectedState.action === "DE_DECK" && selectedState.cardIndex !== null) ||
        ((selectedState.action === "GREEN_MASS" || selectedState.action === "GREEN_SELF") && selectedState.greenCardId != null) || isPedroDraw ||
        !!adDuckArmed();
    // Pod dolem se na pravou hromádku naopak kliká kvůli LÍZÁNÍ – všechny fáze, které
    // jinde rozsvěcí balíček (viz bloky níž), musí být i tady.
    const _wantsDrawClick =
        (state.phase === "DRAW" && state.drawPhaseState?.playerIdx === myIndex) ||
        (state.phase === "CHECK_DRAW" && state.pendingCheckDraw?.playerIdx === myIndex) ||
        (state.phase === "BARREL_DRAW" && state.pendingBarrelCheck?.targetIdx === myIndex) ||
        (state.phase === "BART_DRAW" && state.pendingBartDraw?.playerIdx === myIndex) ||
        (state.phase === "BOOTS_DRAW" && state.pendingBootsDraw?.playerIdx === myIndex) ||
        (state.phase === "YTO_DRAW" && state.pendingYtoDraw?.playerIdx === myIndex) ||
        (state.phase === "SUZY_DRAW" && state.pendingSuzyDraw?.playerIdx === myIndex) ||
        (state.phase === "UHYB_DRAW" && state.pendingUhybDraw?.playerIdx === myIndex);
    const discardNeedsCursor = _mine ? _wantsDrawClick : _wantsDiscardClick;

    // Během sejmutí je kontrolní karta navrchu odhozu, ale vizuálně je teď uprostřed
    // (reveal animace). V odhozu ji proto zatím nezobrazuj – naskočí, až tam dolétne.
    let _dpile = state.deck.discardPile;
    if (state.phase === "CHECKING" && state.currentCheck?.active && _dpile.length > 0 &&
        _dpile[_dpile.length - 1]?.id === state.currentCheck.card?.id) {
        _dpile = _dpile.slice(0, -1);
    }
    // Karta právě letí do odhozu (dynamit bum / vězení) – navrchu ji zatím neukazuj,
    // objeví se až po dosednutí své animace (viz dynamite_explode / board_to_discard).
    if (App.discardAnimHideId != null && _dpile.length > 0 &&
        _dpile[_dpile.length - 1]?.id === App.discardAnimHideId) {
        _dpile = _dpile.slice(0, -1);
    }
    // Karty odhazované při smrti hráče (Návrh 2) – navrchu odhozu je nezobrazuj,
    // dokud nedoletí jejich animace; mizí postupně, jak dosedají (jsou na vrcholu).
    while (App.deathDiscardHideIds.size > 0 && _dpile.length > 0 &&
           App.deathDiscardHideIds.has(_dpile[_dpile.length - 1]?.id)) {
        _dpile = _dpile.slice(0, -1);
    }
    // Karty letící do odhozu (Lucky Duke) – skryj je kdekoli v hromádce do doletu
    // (výsledek checku nad ně mohl přidat další), jinak naskočí dřív než dolétnou.
    if (App.discardFlyHideIds.size > 0 && _dpile.length > 0) {
        _dpile = _dpile.filter(c => !App.discardFlyHideIds.has(c.id));
    }

    if (_dpile.length > 0) {
        const pile = _dpile;
        const n = pile.length;
        const topY    = discardY - (n - 1) * pxPerCard / 2;
        const renderFrom = Math.max(0, n - 80);

        for (let k = renderFrom; k < n - 1; k++) {
            const card = pile[k];
            const ly = topY + (n - 1 - k) * pxPerCard;
            const seed = (card.id * 2654435761) >>> 0;
            const angle = ((seed % 1000) / 1000 - 0.5) * 10;
            gameScene.cardsSprites.add(
                gameScene.add.image(discardX, ly, getTex(card.id))
                    .setScale(scaleDeck).setAngle(angle)
            );
        }

        const topCard = pile[n - 1];
        const topSeed = (topCard.id * 2654435761) >>> 0;
        const topAngle = ((topSeed % 1000) / 1000 - 0.5) * 4;
        discardSprite = gameScene.add.image(discardX, topY, getTex(topCard.id))
            .setScale(scaleDeck).setAngle(topAngle);
        gameScene.cardsSprites.add(discardSprite);
        discardSprite.setInteractive({ useHandCursor: discardNeedsCursor });
        discardSprite._zoomKey = 'discard:' + topCard.id;
        discardSprite.on('pointerover', () => startCardZoom(getTex(topCard.id), 'discard:' + topCard.id));
        discardSprite.on('pointerout', scheduleZoomFade);

        var _discardTopY = topY;
    } else {
        const cW = 325 * scaleDeck, cH = 500 * scaleDeck;
        discardSprite = gameScene.add.rectangle(discardX, discardY, cW, cH, 0x000000, 0);
        discardSprite.setStrokeStyle(2, 0x444444, 0.6);
        gameScene.cardsSprites.add(discardSprite);
        // Poprvé (typicky přechod intro → hra) ohraničení plynule nafadeujeme,
        // ne aby naskočilo naráz. Tweenem alpha 0→1 zesílí jen okraj (výplň je 0).
        if (!App.discardBorderShown) {
            App.discardBorderShown = true;
            discardSprite.setAlpha(0);
            gameScene.tweens.add({ targets: discardSprite, alpha: 1, duration: 500, ease: 'Power2' });
        }
        if (discardNeedsCursor) discardSprite.setInteractive({ useHandCursor: true });
        var _discardTopY = discardY;
    }

    const deck    = { x: deckX,    y: _deckTopY    };
    const discard = { x: discardX, y: _discardTopY };

    // Od téhle chvíle se pracuje s ROLÍ hromádky, ne s jejím místem: ve fázi 1 pod
    // Opuštěným dolem se líže z odhozu. Zrcadlí to minePhase1Pos() v game.js, takže klik
    // i cíl animace míří na totéž. Odhazuje se pořád na odhoz (fázi 3 řeší klik z ruky).
    // Prázdný odhoz je obdélník bez setTint, proto tintPile.
    const drawPileSprite = _mine ? discardSprite : deckSprite;
    const discPileSprite = discardSprite;
    const tintPile = (sp, color) => {
        if (!sp) return;
        if (sp.setTint) sp.setTint(color); else sp.setStrokeStyle(3, color, 1);
    };

    const isMyDraw = !_hideDeck && state.phase === "DRAW" &&
                    state.drawPhaseState?.playerIdx === myIndex;

    const _serverDrawn     = state.drawPhaseState?.cardsDrawn ?? 0;
    const _neededTotal     = state.drawPhaseState?.cardsNeeded ?? 2;
    const _effectiveDrawn  = _serverDrawn + App.pendingDrawCount;
    const _drawStillNeeded = _neededTotal - _effectiveDrawn;
    // !App.blockInput: po Patině vzetí karty ze stolu (nastaví blockInput) zhasni i balíček
    // HNED se startem animace, ne až po ní. Normální lízání z balíčku blockInput nenastavuje
    // (řídí se pendingDrawCount), takže víceklik zůstává funkční.
    const _isMyDrawActive  = isMyDraw && _drawStillNeeded > 0 && !App.blockInput;

    if (_isMyDrawActive) {
        tintPile(drawPileSprite, 0xffff44);
        drawPileSprite.setAlpha(1);
        drawPileSprite.setInteractive({ useHandCursor: true });
        drawPileSprite.on('pointerdown', () => {
            if (App.reshuffleAnimating) return;
            // Guard přes STABILNÍ hodnoty (server potvrzené + naklikané) – ne přes
            // _drawStillNeeded, který už pendingDrawCount odečítá. Jinak by re-render
            // během stagingu (renderUI z animateDrawToMyHand) zablokoval druhý klik,
            // dokud nedorazí broadcast (= dokud první karta není v ruce).
            if (_serverDrawn + App.pendingDrawCount >= _neededTotal) return;
            App.pendingDrawCount++;
            socket.emit('draw_card', { source: 'deck', sourceIdx: null });
            // Presne 380ms od tohoto kliku: karta se objevi v ruce
            // Server posle room_update za 350ms (< 380ms) takze stav bude ready
            setTimeout(() => renderUI(), 380);
            // Okamzite odzvyrazni balicek pokud to byl posledni povoleny klik.
            // Stejně tak Pedrovu nabídku „z odhozu": tou volbou byla první karta,
            // takže odhoz musí přestat svítit i být klikatelný hned (bug 57).
            if (_drawStillNeeded - App.pendingDrawCount <= 0 || isPedroDraw) renderUI();
        });
        // Pedro Ramirez: PRVNÍ kartu může vzít z odhozu. Tahle volba musí být dostupná
        // i během aktivního lízání (drawStillNeeded>0), jinak se odhoz jen označil
        // kurzorem, ale nešel kliknout (žádný tint, žádný pointerdown).
        // Zůstává na `discardSprite` (ne na aliasu): Pedrovým zdrojem JE odhoz a pod
        // Opuštěným dolem mu server volbu vůbec nenabídne (_getDrawOptions).
        if (isPedroDraw) {
            discardSprite?.setTint(0xffff44);
            discardSprite?.setInteractive({ useHandCursor: true });
            discardSprite?.on('pointerdown', () => {
                if (App.pedroDrawLock) return;
                App.pedroDrawLock = true;            // zamkni odhoz do potvrzení serverem
                discardSprite?.clearTint();
                discardSprite?.disableInteractive();
                socket.emit('draw_card', { source: 'discard', sourceIdx: null });
            });
        }
    } else if (isMyDraw) {
        drawPileSprite.setAlpha(1);

        if (isPedroDraw) {
            discardSprite?.setTint(0xffff44);
            discardSprite?.setInteractive({ useHandCursor: true });
            discardSprite?.on('pointerdown', () => {
                if (App.pedroDrawLock) return;
                App.pedroDrawLock = true;
                discardSprite?.clearTint();
                discardSprite?.disableInteractive();
                socket.emit('draw_card', { source: 'discard', sourceIdx: null });
            });
        }
    }

    const isMyCheckDraw = state.phase === "CHECK_DRAW" &&
                        state.pendingCheckDraw?.playerIdx === myIndex;

    if (isMyCheckDraw) {
        tintPile(drawPileSprite, 0xff8800);
        drawPileSprite.setInteractive({ useHandCursor: true });
        drawPileSprite.on('pointerdown', () => {
            socket.emit('trigger_check_draw');
        });
    }

    const isMyBarrelDraw = state.phase === "BARREL_DRAW" &&
                            state.pendingBarrelCheck?.targetIdx === myIndex;

    if (isMyBarrelDraw) {
        tintPile(drawPileSprite, 0xff8800);
        drawPileSprite.setInteractive({ useHandCursor: true });
        drawPileSprite.on('pointerdown', () => socket.emit('trigger_barrel_draw'));
    }

    // Ozbrojení a nebezpeční: s rozpracovanou platbou za vylepšení se karta zahraje až
    // po zaplacení celé ceny (banner „Zaplať N ⛁").
    if (selectedState.action === "PLAY_CARD" && selectedState.cardIndex !== null &&
        adPayPaid() >= adPayNeed()) {
        discPileSprite.setInteractive({ useHandCursor: true });
        tintPile(discPileSprite, 0xffff44);
        discPileSprite.on('pointerover', () => tintPile(discPileSprite, 0xffff88));
        discPileSprite.on('pointerout',  () => tintPile(discPileSprite, 0xffff44));
        discPileSprite.on('pointerdown', () => {
            const capturedIdx = selectedState.cardIndex;
            const card = me.hand[capturedIdx];
            if (card?.type === "Kulomet" || card?.type === "Indiáni!") {
                socket.emit('play_special', { attackerIdx: myIndex, targetIdx: null, cardIdx: capturedIdx });
                state.phase = "RESPOND";
            } else if (adPayNeed() > 0) {
                socket.emit('play_card', { index: capturedIdx, up: selectedState.adUp, pay: selectedState.adPay || [] });
            } else if (card?.type === 'Plnou parou vpřed' ||
                       (card?.type === 'Pytel peněz' && gtrBagSpec(state)?.effect === 'GTR_FULL_STEAM')) {
                // Velká vlaková loupež: volba efektu lokomotivy jde se zahráním (R16).
                socket.emit('play_card', { index: capturedIdx, fullSteam: selectedState.gtrSteam === 'cancel' ? 'cancel' : 'double' });
            } else {
                socket.emit('play_card', capturedIdx);
            }
            optimisticRemoveCard(capturedIdx);
            selectedState = { cardIndex: null, action: null };
            App.blockInput = true;
            renderUI();
        });
    }

    // Ozbrojení a nebezpeční – připravené Skrč se!: klik na odhoz = zahrát bez vylepšení.
    if (adDuckArmed()) {
        discPileSprite.setInteractive({ useHandCursor: true });
        tintPile(discPileSprite, 0xffff44);
        discPileSprite.on('pointerover', () => tintPile(discPileSprite, 0xffff88));
        discPileSprite.on('pointerout',  () => tintPile(discPileSprite, 0xffff44));
        discPileSprite.on('pointerdown', () => adDuckPlay(false));
    }

    // Houfnice (masový útok) i „vlastní" zelené (Pony express, Čutora): potvrzení klikem
    // na ODHAZOVACÍ hromádku (jako Kulomet) – karta se přitom odhodí.
    if ((selectedState.action === "GREEN_MASS" || selectedState.action === "GREEN_SELF") && selectedState.greenCardId != null) {
        discPileSprite.setInteractive({ useHandCursor: true });
        tintPile(discPileSprite, 0xffff44);
        discPileSprite.on('pointerover', () => tintPile(discPileSprite, 0xffff88));
        discPileSprite.on('pointerout',  () => tintPile(discPileSprite, 0xffff44));
        discPileSprite.on('pointerdown', () => {
            socket.emit('activate_green_card', { playerIdx: myIndex, cardId: selectedState.greenCardId, target: null });
            selectedState = { cardIndex: null, action: null };
            App.blockInput = true;
            renderUI();
        });
    }

    if (state.phase === "BART_DRAW" && state.pendingBartDraw?.playerIdx === myIndex) {
        tintPile(drawPileSprite, 0xffff44);
        drawPileSprite.setInteractive({ useHandCursor: true });
        drawPileSprite.on('pointerdown', () => {
            socket.emit('bart_cassidy_draw');
            state.pendingBartDraw = null;
            state.phase = state.interruptedPhase || 'PLAY';
            renderUI();
        });
    }

    // Zlatá horečka – Boty: líznutí za ztracený život (stejné jako Bart Cassidy výš).
    if (state.phase === "BOOTS_DRAW" && state.pendingBootsDraw?.playerIdx === myIndex) {
        tintPile(drawPileSprite, 0xffff44);
        drawPileSprite.setInteractive({ useHandCursor: true });
        drawPileSprite.on('pointerdown', () => {
            socket.emit('boots_draw');
            state.pendingBootsDraw = null;
            state.phase = state.interruptedPhase || 'PLAY';
            renderUI();
        });
    }

    // Zlatá horečka – Madam Yto: líznutí za zahrané Pivo (totéž).
    if (state.phase === "YTO_DRAW" && state.pendingYtoDraw?.playerIdx === myIndex) {
        tintPile(drawPileSprite, 0xffff44);
        drawPileSprite.setInteractive({ useHandCursor: true });
        drawPileSprite.on('pointerdown', () => {
            socket.emit('madam_yto_draw');
            state.pendingYtoDraw = null;
            state.phase = state.interruptedPhase || 'PLAY';
            renderUI();
        });
    }

    if (state.phase === "SUZY_DRAW" && state.pendingSuzyDraw?.playerIdx === myIndex) {
        tintPile(drawPileSprite, 0xffff44);
        drawPileSprite.setInteractive({ useHandCursor: true });
        drawPileSprite.on('pointerdown', () => {
            state.pendingSuzyDraw = null;
            App.blockInput = true;
            renderUI();
            socket.emit('suzy_draw');
        });
    }

    if (state.phase === "UHYB_DRAW" && state.pendingUhybDraw?.playerIdx === myIndex) {
        tintPile(drawPileSprite, 0xffff44);
        drawPileSprite.setInteractive({ useHandCursor: true });
        drawPileSprite.on('pointerdown', () => {
            socket.emit('uhyb_draw');
            state.pendingUhybDraw = null;
            state.phase = state.interruptedPhase || 'PLAY';
            renderUI();
        });
    }

    // Dodge City „odhoď další kartu" – Whisky/Rvačka nemají jeden cíl, potvrzují se
    // kliknutím na ODHAZOVACÍ balíček (DE_DECK). Pak se přejde na výběr ceny (DISCARD_ANOTHER).
    if (selectedState.action === "DE_DECK" && selectedState.cardIndex !== null && discPileSprite) {
        discPileSprite.setInteractive({ useHandCursor: true });
        tintPile(discPileSprite, 0xffff44);
        discPileSprite.on('pointerover', () => tintPile(discPileSprite, 0xffff88));
        discPileSprite.on('pointerout',  () => tintPile(discPileSprite, 0xffff44));
        discPileSprite.on('pointerdown', () => {
            socket.emit('discard_extra_choose', { cardIdx: selectedState.cardIndex, targetIdx: null });
            selectedState = { cardIndex: null, action: null };
            App.blockInput = true;
            renderUI();
        });
    }

    return isMyDraw;
}
