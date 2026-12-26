// Renderery samostatných obrazovek herního klienta (čistě Phaser).
// Vytaženo z renderUI() v game.js. Funkce běží ve sdíleném globálním
// scope (klasické <script>), takže čtou globály game.js (gameScene, state,
// roomState, socket, App, myIndex, …) a volají renderUI()/showStats() za běhu.
// Načítá se v index.html až ZA game.js.

// MRTVÁ – nic ji nevolá: konec hry (S12), účast v další hře (S13) i statistiky (S14) kreslí
// HTML vrstva (view/menuDom.js) a eventy, které posílá, server od fáze 6 nezná. Smaže se
// ve fázi 8 (docs/menu-ui-plan.md).
function renderWinnerScreen() {
        const isLeader = roomState?.leaderSocketId === socket.id;
        const myP = roomState?.players?.find(p => p.socketId === socket.id);
        const rPhase = roomState?.roomPhase;
        const isSpectator = myIndex === null;

        themeTitle(gameScene, 960, 120, state.winner, { fontSize: '64px' });

        themeButton(gameScene, 960, 240, 280, 56, '📊 STATISTIKY', {
            fontSize: '24px', onClick: () => showStats(state.players),
        });

        // Divák (vč. sledování hry jen botů) nehlasuje o další hře – jen zpět do menu.
        if (isSpectator) {
            themeButton(gameScene, 960, 380, 340, 64, '◀ ZPĚT DO MENU', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '28px', onClick: () => socket.emit('go_to_menu'),
            });
            return;
        }

        if (rPhase === 'finished') {
            const wantY = 330;
            const wantTxt = gameScene.add.text(960, wantY, 'Koho uvidíme v další hře?',
                { fontFamily: THEME.fontUI, fontSize: '26px', color: THEME.color.textMuted }).setOrigin(0.5);
            gameScene.cardsSprites.add(wantTxt);

            (roomState?.players || []).forEach((p, i) => {
                const icon = p.wantsNext === true ? '✅' : p.wantsNext === false ? '❌' : '…';
                const col  = p.wantsNext === true ? '#5fae5f' : p.wantsNext === false ? '#d64545' : '#9a9088';
                const isMe = p.socketId === socket.id;
                gameScene.cardsSprites.add(
                    gameScene.add.text(960, 380 + i * 48, `${icon}  ${p.name}${isMe ? ' (ty)' : ''}`,
                        { fontSize: '22px', color: col,
                          backgroundColor: 'rgba(0,0,0,0.5)', padding: { x: 12, y: 4 } })
                        .setOrigin(0.5)
                );
            });

            const btY = 380 + (roomState?.players?.length || 4) * 48 + 30;

            const timer = roomState?.nextGameTimer;
            if (timer !== null && timer !== undefined) {
                const timerCol = timer <= 5 ? '#ff4444' : timer <= 10 ? '#ffaa44' : '#ffff88';
                const timerTxt = gameScene.add.text(960, btY - 45,
                    `⏱ Zbývá ${timer}s na potvrzení`,
                    { fontSize: '24px', color: timerCol, fontStyle: 'bold',
                      backgroundColor: 'rgba(0,0,0,0.65)', padding: { x: 12, y: 6 } })
                    .setOrigin(0.5);
                gameScene.cardsSprites.add(timerTxt);
                if (timer <= 5) {
                    gameScene.tweens.add({
                        targets: timerTxt, alpha: { from: 1, to: 0.3 },
                        duration: 350, yoyo: true, repeat: -1
                    });
                }
            }

            if (isLeader) {
                const players = roomState?.players || [];
                const allDecided = players.every(p => p.wantsNext !== null && p.wantsNext !== undefined);
                const allIn = players.every(p => p.wantsNext === true);
                const roomFull = players.length >= (roomState?.maxPlayers || 99);
                const canStartDirect = allIn && roomFull;

                themeButton(gameScene, 700, btY, 280, 60, 'ZRUŠIT HRU', {
                    fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                    fontSize: '22px', onClick: () => socket.emit('cancel_game'),
                });

                if (allDecided) {
                    const label = canStartDirect ? 'ZAHÁJIT HRU ▶' : 'DOPLNIT HRÁČE';
                    themeButton(gameScene, 1220, btY, 300, 60, label, {
                        fill: canStartDirect ? THEME.color.successDarkNum : 0x4a3a12,
                        fillHover: canStartDirect ? 0x3f7a3f : 0x5c4915,
                        stroke: canStartDirect ? THEME.color.successNum : THEME.color.goldNum,
                        fontSize: '22px',
                        onClick: () => canStartDirect
                            ? socket.emit('check_start_next')
                            : socket.emit('open_next_lobby'),
                    });
                } else {
                    gameScene.cardsSprites.add(
                        gameScene.add.text(1220, btY, 'Čekám na rozhodnutí hráčů…',
                            { fontFamily: THEME.fontUI, fontSize: '20px', color: THEME.color.textMuted }).setOrigin(0.5));
                }

            } else {
                if (!myP || myP.wantsNext === null || myP.wantsNext === undefined) {
                    const { bg: confirmB } = themeButton(gameScene, 960, btY, 360, 64, '✅ CHCI HRÁT DÁL', {
                        fill: THEME.color.successDarkNum, fillHover: 0x3f7a3f, stroke: THEME.color.successNum,
                        fontSize: '24px', onClick: () => socket.emit('confirm_next_game'),
                    });
                    gameScene.tweens.add({
                        targets: confirmB,
                        alpha: { from: 1, to: 0.25 },
                        duration: 450,
                        yoyo: true, repeat: -1, ease: 'Sine.easeInOut'
                    });
                } else if (myP.wantsNext === true) {
                    gameScene.cardsSprites.add(
                        gameScene.add.text(960, btY, '✅ Připojen – čekám na ostatní',
                            { fontFamily: THEME.fontUI, fontSize: '24px', color: THEME.color.success }).setOrigin(0.5));
                }

                themeButton(gameScene, 960, btY + 70, 280, 54, 'OPUSTIT HRU', {
                    fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                    fontSize: '22px', onClick: () => socket.emit('go_to_menu'),
                });
            }

        } else {
            const wantCount = (roomState?.players || []).filter(p => p.wantsNext === true).length;

            if (isLeader) {
                if (wantCount > 0) {
                    gameScene.cardsSprites.add(
                        gameScene.add.text(960, 320, `${wantCount} hráč(ů) chce hrát dál`,
                            { fontFamily: THEME.fontUI, fontSize: '22px', color: THEME.color.gold }).setOrigin(0.5));
                }

                themeButton(gameScene, 700, 430, 300, 60, '✕ ZRUŠIT HRU', {
                    fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                    fontSize: '24px', onClick: () => socket.emit('cancel_game'),
                });

                themeButton(gameScene, 1220, 430, 300, 60, '▶ DALŠÍ HRA', {
                    fill: THEME.color.successDarkNum, fillHover: 0x3f7a3f, stroke: THEME.color.successNum,
                    fontSize: '24px', onClick: () => socket.emit('leader_start_next'),
                });

            } else {
                const voted = myP?.wantsNext === true;
                themeButton(gameScene, 700, 380, 340, 60, voted ? '✓ HLASOVÁNO' : '▶ CHCI DALŠÍ HRU', {
                    ...(voted
                        ? { fill: 0x1e3a3a, fillHover: 0x1e3a3a, stroke: THEME.color.goldDarkNum, textColor: THEME.color.success }
                        : { fill: THEME.color.successDarkNum, fillHover: 0x3f7a3f, stroke: THEME.color.successNum }),
                    fontSize: '26px',
                    onClick: voted ? undefined : () => { socket.emit('vote_next_game', true); renderUI(); },
                });

                themeButton(gameScene, 1220, 380, 260, 60, '✕ DO MENU', {
                    fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                    fontSize: '26px', onClick: () => socket.emit('go_to_menu'),
                });
            }
        }
        return;
}

function renderCharacterSelectScreen() {
        const myPlayer = state.players[myIndex];

        // Divák nemá sedadlo, takže si nic nevybírá – jen vidí, na koho se čeká.
        if (!myPlayer) {
            const waitFor = state.players.filter(p => !p.character || p._awaitingKeepChoice).map(p => p.name).join(', ');
            const title = gameScene.add.text(960, 460, '⏳ Hráči si vybírají postavy…',
                { fontFamily: THEME.fontUI, fontSize: '38px', color: THEME.color.textMuted, backgroundColor: 'rgba(0,0,0,0.7)', padding: 18 })
                .setOrigin(0.5);
            gameScene.cardsSprites.add(title);
            if (waitFor) {
                const sub = gameScene.add.text(960, 560, `Čeká se na: ${waitFor}`,
                    { fontFamily: THEME.fontUI, fontSize: '26px', color: THEME.color.textMuted,
                      align: 'center', wordWrap: { width: 1400 } }).setOrigin(0.5);
                gameScene.cardsSprites.add(sub);
            }
            return;
        }

        if (myPlayer._awaitingKeepChoice && myPlayer._survivorChar) {
            themeTitle(gameScene, 960, 120, 'Přežil jsi – nová role:', { fontSize: '40px' });

            const roleMap = { 'Sheriff': 'role_000', 'Outlaw': 'role_001', 'Renegade': 'role_002', 'Deputy': 'role_003' };
            const roleTex = roleMap[myPlayer.role] || 'role_001';
            let roleImg = gameScene.add.image(560, 370, roleTex).setScale(0.6);
            gameScene.cardsSprites.add(roleImg);

            const charData = gameScene.cache.json.get('characters_data');
            const charInfo = charData?.find(c => c.name === myPlayer._survivorChar);
            const texKey = charInfo && gameScene.textures.exists('char_' + charInfo.id)
                ? 'char_' + charInfo.id : 'placeholder';
            let charImg = gameScene.add.image(1360, 370, texKey).setScale(0.6);
            gameScene.cardsSprites.add(charImg);

            let keepLabel = gameScene.add.text(960, 620,
                `Chceš si nechat postavu ${myPlayer._survivorChar}?`,
                { fontFamily: THEME.fontUI, fontSize: '28px', color: THEME.color.text }).setOrigin(0.5);
            gameScene.cardsSprites.add(keepLabel);

            themeButton(gameScene, 700, 730, 380, 60, '✓ ANO, NECHÁM SI JI', {
                fill: THEME.color.successDarkNum, fillHover: 0x3f7a3f, stroke: THEME.color.successNum,
                fontSize: '26px', onClick: () => socket.emit('keep_character', true),
            });

            themeButton(gameScene, 1220, 730, 300, 60, '✗ CHCI JINOU', {
                fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
                fontSize: '26px', onClick: () => socket.emit('keep_character', false),
            });
            return;
        }

        const survivorsDeciding = state.players.some(p => p._awaitingKeepChoice);
        if (!myPlayer.character && !myPlayer.charChoices && survivorsDeciding) {
            const names = state.players.filter(p => p._awaitingKeepChoice).map(p => p.name).join(', ');
            let title = gameScene.add.text(960, 380, '⏳ Čekáme na přeživší hráče…',
                { fontFamily: THEME.fontUI, fontSize: '38px', color: THEME.color.textMuted, backgroundColor: 'rgba(0,0,0,0.7)', padding: 18 })
                .setOrigin(0.5);
            gameScene.cardsSprites.add(title);
            let sub = gameScene.add.text(960, 480, `Rozhodují: ${names}`,
                { fontFamily: THEME.fontUI, fontSize: '26px', color: THEME.color.textMuted }).setOrigin(0.5);
            gameScene.cardsSprites.add(sub);
            return;
        }

        if (state.isDebug) {
            const charData = gameScene.cache.json.get('characters_data');
            const allUnchosenIdxs = state.players.map((p,i) => i).filter(i => !state.players[i].character);

            if (!allUnchosenIdxs.length) return;

            if (App.debugSelectFor === undefined || App.debugSelectFor === null ||
                state.players[App.debugSelectFor]?.character) {
                App.debugSelectFor = allUnchosenIdxs[0];
            }
            const selIdx = App.debugSelectFor;
            const selPlayer = state.players[selIdx];

            state.players.forEach((p, i) => {
                const chosen = !!p.character;
                const isActive = i === selIdx;
                const col = chosen ? '#2a5' : (isActive ? '#44a' : '#333');
                let tab = gameScene.add.text(120 + i * 230, 30, `${p.name}${chosen ? ' ✓' : ''}`,
                    { fontSize: '18px', color: isActive ? '#8cf' : (chosen ? '#4d4' : '#888'),
                      backgroundColor: col, padding: { x: 10, y: 6 } })
                    .setOrigin(0.5, 0).setInteractive({ useHandCursor: !chosen });
                if (!chosen) tab.on('pointerdown', () => { App.debugSelectFor = i; renderUI(); });
                gameScene.cardsSprites.add(tab);
            });

            const roleMap = { 'Sheriff': 'role_000', 'Outlaw': 'role_001', 'Renegade': 'role_002', 'Deputy': 'role_003' };
            const roleTex = roleMap[selPlayer.role];
            let title = gameScene.add.text(960, 55, `Vybíráš pro: ${selPlayer.name} (${roleNameCz(selPlayer.role)})`,
                { fontSize: '26px', color: '#8cf' }).setOrigin(0.5);
            gameScene.cardsSprites.add(title);
            if (roleTex) {
                let rImg = gameScene.add.image(1820, 55, roleTex).setScale(0.3);
                gameScene.cardsSprites.add(rImg);
            }

            const cols = 4, spacing = 240;
            const startX = 960 - ((cols - 1) * spacing) / 2;
            const allChoices = selPlayer.charChoices || ALL_CHARACTERS_CLIENT;
            // Stránkování – se všemi postavami rozšíření (31) se nevejdou na jednu obrazovku.
            const PER_PAGE = 16;   // 4 sloupce × 4 řady
            const totalPages = Math.max(1, Math.ceil(allChoices.length / PER_PAGE));
            if (App.debugCharPage == null) App.debugCharPage = 0;
            App.debugCharPage = Math.max(0, Math.min(App.debugCharPage, totalPages - 1));
            const page = App.debugCharPage;
            const pageChoices = allChoices.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE);

            pageChoices.forEach((charName, i) => {
                const charInfo = charData?.find(c => c.name === charName);
                const texKey = charInfo && gameScene.textures.exists('char_' + charInfo.id)
                    ? 'char_' + charInfo.id : 'placeholder';
                const col = i % cols;
                const row = Math.floor(i / cols);
                const cx = startX + col * spacing;
                const cy = 140 + row * 200;
                let cs = gameScene.add.image(cx, cy, texKey).setScale(0.34)
                    .setInteractive({ useHandCursor: true });
                cs.on('pointerover', () => { cs.setScale(0.39); cs.setTint(0xddffdd); });
                cs.on('pointerout',  () => { cs.setScale(0.34); cs.clearTint(); });
                cs.on('pointerdown', () => {
                    socket.emit('debug_select_char', { playerIdx: selIdx, charName });
                    const nextIdx = allUnchosenIdxs.find(i2 => i2 !== selIdx);
                    App.debugSelectFor = nextIdx ?? null;
                });
                let nameLbl = gameScene.add.text(cx, cy + 92, charName,
                    { fontSize: '13px', color: '#ccc', backgroundColor: 'rgba(0,0,0,0.7)', padding: { x: 3, y: 2 } })
                    .setOrigin(0.5);
                gameScene.cardsSprites.add(cs);
                gameScene.cardsSprites.add(nameLbl);
            });

            // Ovládání stránek
            if (totalPages > 1) {
                const py = 1010;
                if (page > 0) {
                    let prev = gameScene.add.text(700, py, '◀ Předchozí',
                        { fontSize: '22px', color: '#8cf', backgroundColor: '#234', padding: { x: 12, y: 8 } })
                        .setOrigin(0.5).setInteractive({ useHandCursor: true });
                    prev.on('pointerdown', () => { App.debugCharPage = page - 1; renderUI(); });
                    gameScene.cardsSprites.add(prev);
                }
                let ind = gameScene.add.text(960, py, `Strana ${page + 1}/${totalPages}`,
                    { fontSize: '22px', color: '#ccc' }).setOrigin(0.5);
                gameScene.cardsSprites.add(ind);
                if (page < totalPages - 1) {
                    let next = gameScene.add.text(1220, py, 'Další ▶',
                        { fontSize: '22px', color: '#8cf', backgroundColor: '#234', padding: { x: 12, y: 8 } })
                        .setOrigin(0.5).setInteractive({ useHandCursor: true });
                    next.on('pointerdown', () => { App.debugCharPage = page + 1; renderUI(); });
                    gameScene.cardsSprites.add(next);
                }
            }
            return;
        }

        if (!myPlayer.character && myPlayer.charChoices) {
            const charData = gameScene.cache.json.get('characters_data');
            themeTitle(gameScene, 960, 80, 'Vyber si postavu', { fontSize: '52px' });

                const roleMap2 = { 'Sheriff': 'role_000', 'Outlaw': 'role_001', 'Renegade': 'role_002', 'Deputy': 'role_003' };
                const myRole = state.players[myIndex]?.role;
                if (myRole && roleMap2[myRole]) {
                    let roleSprite = gameScene.add.image(960, 850, roleMap2[myRole]).setScale(0.5);
                    gameScene.cardsSprites.add(roleSprite);
                }

                myPlayer.charChoices.forEach((charName, idx) => {
                    const charInfo = charData?.find(c => c.name === charName);
                    const texKey = charInfo && gameScene.textures.exists('char_' + charInfo.id)
                        ? 'char_' + charInfo.id : 'placeholder';
                    const cardX = idx === 0 ? 560 : 1360;
                    const cardY = 520;
                    let charSprite = gameScene.add.image(cardX, cardY, texKey)
                        .setScale(0.75).setInteractive({ useHandCursor: true });
                    charSprite.on('pointerover', () => { charSprite.setScale(0.82); charSprite.setTint(0xddffdd); });
                    charSprite.on('pointerout',  () => { charSprite.setScale(0.75); charSprite.clearTint(); });
                    charSprite.on('pointerdown', () => socket.emit('select_character', charName));
                    gameScene.cardsSprites.add(charSprite);
                });

                const waiting = state.players.filter(p => !p.character).length - 1;
                if (waiting > 0) {
                    let waitHint = gameScene.add.text(960, 1010, 'Ostatní hráči také vybírají...',
                        { fontFamily: THEME.fontUI, fontSize: '24px', color: THEME.color.textMuted }).setOrigin(0.5);
                    gameScene.cardsSprites.add(waitHint);
                }

        } else if (!myPlayer.character) {
            let waitText = gameScene.add.text(960, 540, 'Načítání...',
                { fontFamily: THEME.fontUI, fontSize: '30px', color: THEME.color.textMuted }).setOrigin(0.5);
            gameScene.cardsSprites.add(waitText);
        } else {
            let doneText = gameScene.add.text(960, 460, '✓ Postava vybrána!',
                { fontFamily: THEME.fontUI, fontSize: '48px', color: THEME.color.success }).setOrigin(0.5);
            gameScene.cardsSprites.add(doneText);

            const charData = gameScene.cache.json.get('characters_data');
            const charInfo = charData?.find(c => c.name === myPlayer.character);
            const texKey = charInfo && gameScene.textures.exists('char_' + charInfo.id)
                        ? 'char_' + charInfo.id : 'placeholder';

            let myChar = gameScene.add.image(960, 230, texKey).setScale(0.45);
            gameScene.cardsSprites.add(myChar);

            const stillChoosing = state.players.filter(p => !p.character);
            let waitText = gameScene.add.text(960, 620,
                stillChoosing.length > 0
                    ? `Čekám na ${stillChoosing.length} hráče...`
                    : 'Všichni vybrali, hra začíná!',
                { fontFamily: THEME.fontUI, fontSize: '32px', color: THEME.color.textMuted }).setOrigin(0.5);
            gameScene.cardsSprites.add(waitText);
        }
        return;
}

// ── High Noon (přibalené) – Želízka: volba barvy pro tenhle tah ──────────────
// Vykresluje se přes herní desku (renderGameBoard už proběhl). Vidí ho jen hráč,
// který volí; ostatním stačí čekací štítek (core/pending.js).
function renderHandcuffsOverlay() {
    const ph = state.pendingHandcuffs;
    if (!ph || ph.playerIdx !== myIndex) return;

    const backdrop = gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.78)
        .setInteractive();   // spolkne kliknutí mimo tlačítka
    gameScene.cardsSprites.add(backdrop);

    themeTitle(gameScene, 960, 250, '🔗 Želízka – vyber barvu', { fontSize: '42px' });

    // Fistful – Právo západu: drží-li hráč vynucenou kartu, která by ve své barvě šla
    // zahrát, musí si vybrat právě tu barvu (server jinou odmítne). Ostatní zašednou.
    const forcedSuit = typeof lawHandcuffsSuit === 'function'
        ? lawHandcuffsSuit(state, state.players[myIndex], myIndex) : null;

    const hint = gameScene.add.text(960, 330, forcedSuit
        ? `Právo západu: musíš zahrát odkrytou kartu, takže volba je jen ${forcedSuit}.`
        : 'V tomhle tahu smíš zahrát jen karty zvolené barvy.',
        { fontFamily: THEME.fontUI, fontSize: '26px', color: THEME.color.textMuted }).setOrigin(0.5);
    gameScene.cardsSprites.add(hint);

    // Pořadí i symboly odpovídají Suits v logic/entities.js (server porovnává přesně je).
    const SUITS = [
        { s: '♥️', label: 'Srdce',  red: true },
        { s: '♦️', label: 'Káry',   red: true },
        { s: '♣️', label: 'Kříže',  red: false },
        { s: '♠️', label: 'Piky',   red: false },
    ];
    const spacing = 300;
    const startX = 960 - (SUITS.length - 1) * spacing / 2;

    SUITS.forEach((it, i) => {
        const cx = startX + i * spacing;
        // Kolik karet té barvy zrovna držím – ať se hráč rozhoduje podle ruky.
        const mine = (state.players[myIndex]?.hand || [])
            .filter(c => (typeof effSuit === 'function' ? effSuit(state, c) : c.suit) === it.s).length;

        const locked = !!forcedSuit && forcedSuit !== it.s;
        const { bg } = themeButton(gameScene, cx, 560, 230, 230, `${it.s}\n${it.label}`, {
            fill: locked ? 0x232328 : (it.red ? 0x4a1414 : 0x1c1c26),
            fillHover: locked ? 0x232328 : (it.red ? 0x6b1d1d : 0x2c2c3a),
            stroke: locked ? 0x555566 : (it.red ? 0xd05050 : 0x8888aa),
            textColor: locked ? '#6a6a76' : (it.red ? '#ff9a9a' : '#dfe0f0'), fontSize: '40px',
            onClick: () => {
                if (App.blockInput || locked) return;
                App.blockInput = true;
                socket.emit('handcuffs_suit', { suit: it.s });
                renderUI();
            },
        });
        bg.setDepth(1001);

        const cnt = gameScene.add.text(cx, 700, `${mine}× v ruce`,
            { fontFamily: THEME.fontUI, fontSize: '20px', color: THEME.color.textMuted }).setOrigin(0.5);
        cnt.setDepth(1002);
        gameScene.cardsSprites.add(cnt);
    });
}

// ── High Noon (přibalené) – Nová identita: výměna postavy na začátku tahu ────
// Odložená postava vyletí zpod karty životů doprostřed a překlopí se (animaci spouští
// net/handlers.js `startNewIdentityReveal`). Tohle je STATICKÁ část, která se kreslí,
// až karta doletí (App.niReveal.ready) – zvětšená karta + tlačítka ANO/NE.
function renderNewIdentityOverlay() {
    const pni = state.pendingNewIdentity;
    if (!pni || pni.playerIdx !== myIndex) return;
    if (!App.niReveal || !App.niReveal.ready || App.niReveal.decided) return;

    const charData = gameScene.cache.json.get('characters_data');
    const info = charData?.find(c => c.name === pni.character);
    const texKey = info && gameScene.textures.exists('char_' + info.id)
        ? 'char_' + info.id : 'placeholder';

    const card = gameScene.add.image(960, 420, texKey).setScale(0.80).setDepth(1000);
    gameScene.cardsSprites.add(card);

    const q = gameScene.add.text(960, 760, `Vezmeš si novou identitu (${pni.character}) a klesneš na 2 životy?`,
        { fontFamily: THEME.fontUI, fontSize: '30px', color: THEME.color.text,
          backgroundColor: 'rgba(0,0,0,0.72)', padding: { x: 18, y: 8 } })
        .setOrigin(0.5).setDepth(1001);
    gameScene.cardsSprites.add(q);

    const { bg: yesBg } = themeButton(gameScene, 700, 880, 380, 64, '✓ ANO, VYMĚNIT', {
        fill: THEME.color.successDarkNum, fillHover: 0x3f7a3f, stroke: THEME.color.successNum,
        fontSize: '26px', onClick: () => confirmNewIdentity(true),
    });
    yesBg.setDepth(1001);

    const { bg: noBg } = themeButton(gameScene, 1220, 880, 340, 64, '✗ ZŮSTÁVÁM', {
        fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
        fontSize: '26px', onClick: () => confirmNewIdentity(false),
    });
    noBg.setDepth(1001);
}

function confirmNewIdentity(take) {
    if (!App.niReveal || App.niReveal.decided) return;
    App.niReveal.decided = true;
    App.blockInput = true;
    socket.emit('new_identity_choose', { take: !!take });
    renderUI();   // tlačítka i zvětšená karta zmizí; dojezd dohraje new_identity_result
}

// ── Divoký západ – Greygory Deck: výměna dvojice postav na začátku tahu ──────
// Schopnost zní „na začátku svého tahu si SMÍ líznout 2 postavy náhodně", takže je to
// rozhodnutí, ne automat. Vyměnit jde jen OBĚ naráz (FAQ Q01: předchozí se zamíchají
// zpátky a můžou padnout znovu). Nabídka se dává jen tomu, kdo Greygoryho doopravdy
// hraje – Vera Custer si dvojici líže rovnou při volbě kopie.
// Kolik karet je ve skutečném balíčku postav volných, je v nabídce vidět: výměna může
// vyjít i na jedinou kartu nebo na žádnou, a to je past, kterou hráč musí vidět dopředu.
// ── Divoký západ – Zuřivá Doroty: mrřížka druhů karet ──────────────────
// „Hráč na tahu může jmenovat kartu a vybrat hráče, který ji musí zahrát."
//
// Jmenuje se z ARTŮ, ne ze seznamu jmen: hra je celá o obrázcích karet a hráč hledá
// „tu s dynamitem", ne řetězec. Textury `card_<id>` jsou zapečené pro každou kartu
// (buildCardTextures), takže se pro každý druh vezme první id z dat jako zástupce.
//
// Není to fáze – dokud se jméno neodešle, žije volba jen v `selectedState.dorothy`
// (stejně jako nabité schopnosti Doca nebo Flinta). Nabídku (co jde poručit a komu)
// spočítal `dorothyOffer` už při nabití – tentýž predikát, kterým se ptá server.
// Hloubka okna: musí být nad VŠÍM, co kreslí deska (banner nahoře je 205, debug
// tlačítka 1000) – jinak přes ztmavení prosvítá hvězdička šerifa, jména hráčů
// a karty na stole (bug 63).
const DOROTHY_DEPTH = 1000;

function renderDorothyOverlay() {
    const sel = selectedState.dorothy;
    const offer = sel && sel.offer;
    if (!offer || !offer.length) return;

    // Deska kreslí hvězdičku šerifa (STAR_DEPTH), jména hráčů (50/51) i karty (58+)
    // s vlastní hloubkou, takže by se ztmavením v hloubce 0 prosvítily do mřížky
    // (bug 63). Celé okno proto sedí NAD nimi – backdrop 1000, obsah výš.
    const backdrop = gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.82)
        .setInteractive().setDepth(DOROTHY_DEPTH);   // spolkne kliknutí mimo karty
    gameScene.cardsSprites.add(backdrop);

    const title = themeTitle(gameScene, 960, stageTop() + 90, '🎭 Zuřivá Doroty – jmenuj kartu', { fontSize: '40px' });
    title.bg.setDepth(DOROTHY_DEPTH + 2);
    title.txt.setDepth(DOROTHY_DEPTH + 3);
    const hint = gameScene.add.text(960, stageTop() + 145,
        'Vybranou kartu pak musí zahrát hráč, na kterého klikneš – pokud ji má. Jestli ne, ukáže ruku.',
        { fontFamily: THEME.fontUI, fontSize: '22px', color: THEME.color.textMuted })
        .setOrigin(0.5).setDepth(DOROTHY_DEPTH + 3);
    gameScene.cardsSprites.add(hint);

    // Mřížka se škáluje podle počtu druhů (se zapnutým Dodge City jich je kolem 30) –
    // stejný princip jako rozteč v Clausově řadě: raději menší karty než přetečený stůl.
    const n = offer.length;
    const cols = Math.min(n, Math.ceil(Math.sqrt(n * 1.9)));
    const rows = Math.ceil(n / cols);
    const availW = (stageRight() - stageLeft()) - 120;
    const availH = 1080 - 300;
    const scale = Math.min(availW / (cols * 340), availH / (rows * 520), 0.5);
    const cw = 325 * scale * 1.06;
    const ch = 500 * scale * 1.12;
    const startX = 960 - (cols - 1) * cw / 2;
    const startY = 540 + 40 - (rows - 1) * ch / 2;

    offer.forEach((entry, i) => {
        const cx = startX + (i % cols) * cw;
        const cy = startY + Math.floor(i / cols) * ch;
        const texKey = gameScene.textures.exists('card_' + entry.card.id)
            ? 'card_' + entry.card.id : 'placeholder';
        const img = gameScene.add.image(cx, cy, texKey).setScale(scale)
            .setInteractive({ useHandCursor: true }).setDepth(DOROTHY_DEPTH + 1);
        gameScene.cardsSprites.add(img);
        img.on('pointerover', () => img.setScale(scale * 1.18).setDepth(DOROTHY_DEPTH + 5));
        img.on('pointerout', () => img.setScale(scale).setDepth(DOROTHY_DEPTH + 1));
        img.on('pointerdown', () => {
            if (App.blockInput) return;
            // Jméno je vybrané – teď se kliká na postavu poručeného (viz drawOpponents).
            selectedState.dorothy = { cardName: entry.card.name, players: entry.players, offer };
            renderUI();
        });
    });

    const { bg: cancel } = themeButton(gameScene, 960, 1080 - 46, 220, 52, '✕ Zrušit', {
        fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
        fontSize: '20px',
        onClick: () => { selectedState = { cardIndex: null, action: null }; renderUI(); },
    });
    cancel.setDepth(DOROTHY_DEPTH + 6);
}

// ── Zlatá horečka: obchod jako překryvné okno ────────────────────────────────
// Na desku se obchod nevešel: po zapnutí tří balíčků událostí zabírá vodorovné pásmo
// balíčků x 420–1330 a nad ním leží druhá řada karet horních soupeřů. Nabídku proto
// otevírá klik na rub balíčku vybavení (drawGearPile ve view/board.js) a tady se vysází
// celá – včetně druhé možnosti fáze 2, která do obchodu patří:
//   1. nákup jedné nebo více karet vybavení,
//   2. donucení jiného hráče odhodit vybavení (cena + 1).
// Třetí možnost, Pivo z ruky za 1 valoun, je tlačítko u vybrané karty Pivo
// (view/board.js) – hraje se jako každá jiná karta z ruky, ne z obchodu.
// Co je legální, rozhoduje VÝHRADNĚ core/goldRush.js – týmiž predikáty se ptá server
// i bot, takže okno nikdy nenabídne akci, kterou by pravidla mlčky odmítla.
//
// Okno má vlastní hloubku ze stejného důvodu jako Zuřivá Doroty: deska si kreslí
// hvězdičku šerifa, jména i karty s hloubkou 46–205, takže ztmavení v hloubce 0
// by pod nimi prosvítalo.
const GEAR_DEPTH = 1000;

function renderGearShopOverlay() {
    if (!state || !goldRushOn(state)) return;
    const me = myIndex != null ? state.players[myIndex] : null;

    const backdrop = gameScene.add.rectangle(stageCX(), stageCY(), stageW(), stageH(), 0x000000, 0.82)
        .setInteractive().setDepth(GEAR_DEPTH);   // spolkne kliknutí mimo okno
    gameScene.cardsSprites.add(backdrop);

    const nug = me ? (me.nuggets || 0) : 0;
    const title = themeTitle(gameScene, 960, stageTop() + 80,
        me ? `💰 Obchod – máš ${nug} valounů` : '💰 Obchod s vybavením', { fontSize: '38px' });
    title.bg.setDepth(GEAR_DEPTH + 2);
    title.txt.setDepth(GEAR_DEPTH + 3);

    const canBuyNow = me && gearShopOpen(state, myIndex);
    const hint = gameScene.add.text(960, stageTop() + 132,
        canBuyNow
            ? 'Hnědý rám se použije hned, černý ti zůstane ležet před tebou. Koupená karta se rovnou nahradí.'
            : 'Kupovat smíš jen ve svém tahu (fáze 2).',
        { fontFamily: THEME.fontUI, fontSize: '21px', color: THEME.color.textMuted })
        .setOrigin(0.5).setDepth(GEAR_DEPTH + 3);
    gameScene.cardsSprites.add(hint);

    // ── Nabídka: 3 karty lícem vzhůru ───────────────────────────────────────
    const SCALE = 0.62;
    const step = 340;
    const row = state.gearRow || [];
    const startX = 960 - (row.length - 1) * step / 2;
    row.forEach((card, i) => {
        const cx = startX + i * step, cy = 470;
        if (!card) {
            const empty = gameScene.add.text(cx, cy, '(prázdné)',
                { fontFamily: THEME.fontUI, fontSize: '22px', color: '#777' })
                .setOrigin(0.5).setDepth(GEAR_DEPTH + 1);
            gameScene.cardsSprites.add(empty);
            return;
        }
        const tex = gearTexKey(card);
        const img = gameScene.add.image(cx, cy, gameScene.textures.exists(tex) ? tex : 'placeholder')
            .setScale(SCALE).setDepth(GEAR_DEPTH + 1);
        gameScene.cardsSprites.add(img);

        const why = me ? gearBuyReason(state, myIndex, i) : 'není tvůj tah';
        const ok = why === null && !App.blockInput;
        // Láhev a Komplic („může být zahrána jako…"): jak se zahraje, se volí rovnou
        // s nákupem – tlačítkem pod kartou, jedním na každý způsob. Klik na samotnou
        // kartu by nevěděl, co koupit. Cíl se pak vybírá klikem na hráče (GEAR_TARGET).
        const modes = gearModesOf(card);
        if (!ok) img.setTint(0x777777);
        img.setInteractive({ useHandCursor: ok && !modes });
        img.on('pointerover', () => { if (ok) img.setScale(SCALE * 1.06).clearTint(); });
        img.on('pointerout', () => { img.setScale(SCALE); if (!ok) img.setTint(0x777777); });
        img.on('pointerdown', () => {
            if (!ok || modes) return;
            // Okno se zavře: koupená karta vyletí z balíčku vybavení na desce na místo
            // před hráčem (gear_acquire) a okno v hloubce GEAR_DEPTH by ten let zakrylo.
            gearBuyClick(i);
        });

        // Důvod, který platí pro celou kartu (není tah, málo valounů, Právo západu…),
        // stačí napsat jednou. Tlačítka se kreslí, jen když rozhoduje až způsob zahrání –
        // každé pak řekne, proč zrovna tenhle způsob nejde („nikdo v dostřelu").
        const MODES_NONE = 'teď ji nejde zahrát ani jedním způsobem';
        if (modes && me && (why === null || why === MODES_NONE)) {
            const cost = gearCostFor(state, myIndex, card);
            modes.forEach((mode, k) => {
                const mWhy = gearBuyReason(state, myIndex, i, mode);
                const mOk = mWhy === null && !App.blockInput;
                const txt = mOk ? `jako ${GEAR_MODE_LABEL[mode]} – ${cost} 💰`
                                : `${GEAR_MODE_LABEL[mode]}: ${mWhy || ''}`;
                const { bg } = themeButton(gameScene, cx, cy + 500 * SCALE / 2 + 32 + k * 42, 310, 36, txt, {
                    ...themeToggleStyle(mOk), fontSize: mOk ? '19px' : '16px',
                    onClick: () => {
                        if (mOk) gearBuyClick(i, mode);
                    },
                });
                bg.setDepth(GEAR_DEPTH + 4);
                if (!mOk) { bg.setAlpha(0.5); bg.disableInteractive(); }
            });
            return;
        }

        // Wanted končí před hráčem dle volby, ne před kupujícím – ať to je vidět ještě
        // před zaplacením (obecný text okna nahoře slibuje „černý ti zůstane ležet").
        const label = gameScene.add.text(cx, cy + 500 * SCALE / 2 + 12,
            ok ? `KOUPIT za ${gearCostFor(state, myIndex, card)} 💰${gearAimedBlack(card) ? ' → na hráče' : ''}`
               : (why || ''),
            { fontFamily: THEME.fontUI, fontSize: '21px', fontStyle: ok ? 'bold' : 'normal',
              color: ok ? '#ffd24d' : '#aa8888',
              backgroundColor: 'rgba(0,0,0,0.7)', padding: { x: 10, y: 5 } })
            .setOrigin(0.5, 0).setDepth(GEAR_DEPTH + 3);
        gameScene.cardsSprites.add(label);
    });

    // ── Donutit odhodit vybavení: okno se zavře a kliká se na kartu soupeře ──
    if (me && gearForceAvailable(state, myIndex)) {
        const { bg: forceBtn } = themeButton(gameScene, 960, 830, 460, 60, '🗑 DONUTIT ODHODIT (cena +1)', {
            fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
            fontSize: '21px',
            onClick: () => {
                if (App.blockInput) return;
                App.gearShop = false;
                selectedState = { cardIndex: null, action: null, gearForce: true };
                renderUI();
            },
        });
        forceBtn.setDepth(GEAR_DEPTH + 4);
        if (App.blockInput) { forceBtn.setAlpha(0.45); forceBtn.disableInteractive(); }
    }

    const { bg: close } = themeButton(gameScene, 960, 1080 - 46, 220, 52, '✕ Zavřít', {
        fill: THEME.color.panelNum, fillHover: THEME.color.panelHiNum, stroke: THEME.color.borderNum,
        fontSize: '20px',
        onClick: () => { App.gearShop = false; renderUI(); },
    });
    close.setDepth(GEAR_DEPTH + 6);
}

// Kam a jak velké se zvětšené karty nabídky posadí (a odkud se pak smrští zpátky).
const GREY_OFFER_Y = 420;
const GREY_OFFER_SCALE = 0.62;

function renderGreygoryOverlay() {
    const pg = state.pendingGreygory;
    if (!pg || pg.playerIdx !== myIndex) return;

    const charData = gameScene.cache.json.get('characters_data');
    const texFor = (name) => {
        const info = charData?.find(c => c.name === name);
        return info && gameScene.textures.exists('char_' + info.id) ? 'char_' + info.id : 'placeholder';
    };

    const cur = pg.current || [];
    // Karty u portrétu jsou malé a text schopnosti se z nich nepřečte, takže se na dobu
    // rozhodování zvětší – vyrostou ze svých míst a po volbě se tam zase smrští
    // (bug 40). Originály se po tu dobu nekreslí, jinak by ležely dvakrát; přepíná to
    // `App.greyOffer.active`, které nastavuje renderUI ještě PŘED deskou (game.js).
    if (cur.length === 0) {
        const none = gameScene.add.text(960, 420, 'Zatím žádné postavy',
            { fontFamily: THEME.fontUI, fontSize: '30px', color: THEME.color.textMuted,
              backgroundColor: 'rgba(0,0,0,0.72)', padding: { x: 18, y: 10 } })
            .setOrigin(0.5).setDepth(1000);
        gameScene.cardsSprites.add(none);
    } else if (!App.greyOffer.decided) {
        // Jedna karta doprostřed, dvě vedle sebe – ať se střed nehne podle počtu.
        const step = 320;
        const x0 = 960 - (cur.length - 1) * step / 2;
        cur.forEach((name, i) => {
            const bx = x0 + i * step;
            const card = gameScene.add.image(bx, GREY_OFFER_Y, texFor(name))
                .setScale(GREY_OFFER_SCALE).setDepth(1000);
            gameScene.cardsSprites.add(card);
            // Růst se hraje jednou – další renderUI (jiná zpráva, tik) kreslí karty
            // rovnou velké, jinak by se animace pořád restartovala.
            if (!App.greyOffer.grown) {
                const from = getGreygoryCardPos(myIndex, i);
                card.setPosition(from.x, from.y).setScale(from.scale || GREY_OFFER_SCALE);
                gameScene.tweens.add({ targets: card, x: bx, y: GREY_OFFER_Y,
                                       scaleX: GREY_OFFER_SCALE, scaleY: GREY_OFFER_SCALE,
                                       duration: GREYGORY_OFFER_ZOOM.growMs, ease: 'Back.easeOut' });
            }
            const lbl = gameScene.add.text(bx, 620, name,
                { fontFamily: THEME.fontUI, fontSize: '22px', color: THEME.color.text,
                  backgroundColor: 'rgba(0,0,0,0.72)', padding: { x: 10, y: 4 } })
                .setOrigin(0.5).setDepth(1001);
            gameScene.cardsSprites.add(lbl);
        });
        App.greyOffer.grown = true;
    }

    const free = pg.free || 0;
    const q = gameScene.add.text(960, 730,
        `Líznout si dvě nové postavy? (volných karet: ${free})`,
        { fontFamily: THEME.fontUI, fontSize: '30px', color: THEME.color.text,
          backgroundColor: 'rgba(0,0,0,0.72)', padding: { x: 18, y: 8 } })
        .setOrigin(0.5).setDepth(1001);
    gameScene.cardsSprites.add(q);

    const { bg: yesBg } = themeButton(gameScene, 700, 850, 400, 64, '🔀 LÍZNOUT NOVÉ', {
        fill: THEME.color.successDarkNum, fillHover: 0x3f7a3f, stroke: THEME.color.successNum,
        fontSize: '26px', onClick: () => confirmGreygory(true),
    });
    yesBg.setDepth(1001);

    const { bg: noBg } = themeButton(gameScene, 1220, 850, 360, 64, '✓ NECHAT SI', {
        fill: THEME.color.dangerDarkNum, fillHover: 0x9a3030, stroke: THEME.color.dangerNum,
        fontSize: '26px', onClick: () => confirmGreygory(false),
    });
    noBg.setDepth(1001);
}

// Zvětšené karty se po volbě smrští zpátky na svá místa u portrétu. Sprity jsou
// záměrně MIMO `gameScene.cardsSprites` (ta se při každém renderUI ruší) – doletí tedy
// i přes překreslení desky. Originály se odkryjí až na jejich dosednutí.
function _greygoryShrinkBack(names) {
    if (!gameScene || myIndex === null) return;
    const charData = gameScene.cache.json.get('characters_data');
    const D = GREYGORY_OFFER_ZOOM;
    const step = 320;
    const x0 = 960 - (names.length - 1) * step / 2;
    let left = names.length;
    names.forEach((name, i) => {
        const info = charData && charData.find(c => c.name === name);
        const tex = (info && gameScene.textures.exists('char_' + info.id)) ? 'char_' + info.id : 'placeholder';
        const to = getGreygoryCardPos(myIndex, i);
        const spr = gameScene.add.image(x0 + i * step, GREY_OFFER_Y, tex)
            .setScale(GREY_OFFER_SCALE).setDepth(1000);
        gameScene.tweens.add({
            targets: spr, x: to.x, y: to.y, scaleX: to.scale, scaleY: to.scale,
            duration: D.shrinkMs, ease: 'Cubic.easeIn',
            onComplete: () => {
                if (spr.active) spr.destroy();
                if (--left > 0) return;
                App.greyOffer.active = false;
                renderUI();
            }
        });
    });
}

function confirmGreygory(swap) {
    if (App.blockInput) return;
    App.blockInput = true;
    // Zvětšené karty se přestanou kreslit z nabídky a doletí zpátky vlastními sprity.
    App.greyOffer.decided = true;
    _greygoryShrinkBack(state.pendingGreygory?.current || []);
    socket.emit('greygory_choice', { swap: !!swap });
    renderUI();
}
