// Profil rozložení (core/layout.js). V prohlížeči je globál (načítá se dřív),
// v Node/testech se dotáhne přes require. Vlastní název modulové proměnné, ať se
// nekříží s lexikálními globály z core/layout.js.
var _layoutMod = (typeof module !== 'undefined' && module.exports) ? require('./core/layout.js') : null;
function _L() { return _layoutMod ? _layoutMod.currentLayout() : currentLayout(); }
function _stretchAnchors(row, L) { return (_layoutMod ? _layoutMod.stretchAnchors : stretchAnchors)(row, L); }
// Kompaktní řada soupeřů (mobil) – geometrii vlastní core/layout.js, tady se jen volá,
// aby zacílení animací sedělo s tím, co kreslí view/board.js.
function _compactMetrics(n, L)  { return (_layoutMod ? _layoutMod.compactMetrics : compactMetrics)(n, L); }
function _compactAnchors(n, L)  { return (_layoutMod ? _layoutMod.compactAnchors : compactAnchors)(n, L); }
function _compactBoardPos(a, i, k, m) { return (_layoutMod ? _layoutMod.compactBoardPos : compactBoardPos)(a, i, k, m); }
function _compactHandPos(a, i, k, m)  { return (_layoutMod ? _layoutMod.compactHandPos : compactHandPos)(a, i, k, m); }
function _myHandSlotX(L, i, k)  { return (_layoutMod ? _layoutMod.myHandSlotX : myHandSlotX)(L, i, k); }
// Pás vyložených karet (pevný počet slotů, od přeplnění se zmenšuje rozestup v řadě).
function _boardBand(k, rows, perRow, ext, gap) { return (_layoutMod ? _layoutMod.boardBand : boardBand)(k, rows, perRow, ext, gap); }
function _boardSlot(i, band)    { return (_layoutMod ? _layoutMod.boardSlot : boardSlot)(i, band); }
// Měřítko karet soupeře. U okruhu závisí na POČTU soupeřů (oppScaleByCount), u kompaktní
// řady se dopočítává ze šířky sloupce – ptát se proto přes tohle, ne na L.scaleOpp.
function _oppScale(L, n)        { return (_layoutMod ? _layoutMod.oppScale : oppScale)(L, n); }
// Dráha životů (portrét jede po nábojích) – potřebuje ji zacílení dvojice Greygoryho Decka,
// která se kreslí VEDLE PORTRÉTU, ne do pásu vyložených karet.
function _livesTrack(mh, sc, mc)  { return (_layoutMod ? _layoutMod.livesTrack : livesTrack)(mh, sc, mc); }
function _livesSlot(t, h)         { return (_layoutMod ? _layoutMod.livesSlot : livesSlot)(t, h); }
// Divoký západ – Greygory Deck: kde leží jeho dvojice líznutých postav (core/layout.js).
function _greyDetached(L)         { return (_layoutMod ? _layoutMod.greyDetached : greyDetached)(L); }
function _greyMySlot(L, k, n)     { return (_layoutMod ? _layoutMod.greyMySlot : greyMySlot)(L, k, n); }
function _greyOppSlot(sd, x, y, sc, k, n) { return (_layoutMod ? _layoutMod.greyOppSlot : greyOppSlot)(sd, x, y, sc, k, n); }
// Kolik slotů v pásu vyložených karet dvojice zabírá. V okruhu (desktop) žádný – leží
// vedle portrétu; v kompaktním profilu (mobil) na tu geometrii není místo, takže tam
// zůstává na konci pásu jako dřív. MUSÍ zrcadlit view/board.js.
function _greyBandCount(player, L) {
    const n = player && player._greygoryChars ? player._greygoryChars.length : 0;
    return _greyDetached(L) ? 0 : n;
}
// Zlatá horečka: koupené vybavení leží před hráčem a zabírá sloty v pásu vyložených
// karet – vždy až ZA skutečnými kartami (a za dvojicí Greygoryho), takže indexy karet
// na stole neposouvá, jen roztahuje pás. MUSÍ zrcadlit view/board.js.
function _gearBandCount(player) {
    return (player && player.gear) ? player.gear.length : 0;
}

// Jediný zdroj pravdy pro kotevní body soupeřů. Klíč = počet protihráčů
// (= počet hráčů − 1). Konzumuje positions.js i view/board.js. Mobilní profil
// si přináší vlastní tabulku (L.anchors), tahle je základní/desktopová.
const OPPONENT_ANCHORS = {
    1: [{x:960,y:150,side:'top'}],
    // Hra pro 3 (Město duchů): oba soupeři sedí NAPROTI vedle sebe, ne po bocích –
    // rozteč je z řádku pro 4 soupeře, takže je odzkoušená.
    2: [{x:600,y:150,side:'top'},{x:1320,y:150,side:'top'}],
    3: [{x:180,y:540,side:'left'},{x:960,y:150,side:'top'},{x:1740,y:540,side:'right'}],
    4: [{x:180,y:640,side:'left'},{x:600,y:150,side:'top'},{x:1320,y:150,side:'top'},{x:1740,y:587,side:'right'}],
    5: [{x:180,y:665,side:'left'},{x:180,y:240,side:'left'},{x:960,y:150,side:'top'},{x:1740,y:187,side:'right'},{x:1740,y:612,side:'right'}],
    6: [{x:180,y:665,side:'left'},{x:180,y:240,side:'left'},{x:715,y:150,side:'top'},{x:1205,y:150,side:'top'},{x:1740,y:187,side:'right'},{x:1740,y:612,side:'right'}],
    // Hra pro 8 (Město duchů): 2 vlevo, 3 nahoře, 2 vpravo. Boky mají y jako u 6 soupeřů,
    // nahoře se rozteč zmenší na 390 – proto se při 7 soupeřích zmenší i karty
    // (oppScaleByCount v core/layout.js), aby na sebe skupiny nedosáhly. Krajní dvojice
    // nahoře je navíc přisunutá o půl karty (~40 px) ke střednímu hráči: se čtyřmi a víc
    // vyloženými kartami se skupina roztáhne doprostřed stolu a zasahovala do soupeřů
    // na bocích (bug 52). Mezi horními skupinami na to místo je, u boků nebylo.
    7: [{x:180,y:665,side:'left'},{x:180,y:240,side:'left'},
        {x:570,y:150,side:'top'},{x:960,y:150,side:'top'},{x:1350,y:150,side:'top'},
        {x:1740,y:187,side:'right'},{x:1740,y:612,side:'right'}],
};
// Kotvy roztažené na skutečnou šířku jeviště: krajní soupeři zůstávají stejně daleko
// od OKRAJE jako dnes od kraje plátna, takže na širším displeji sedí u kraje a ne
// v pruhu uprostřed. Na 16:9 vrací přesně tabulku (stretchAnchors je tam identita).
function getOpponentAnchors(totalPlayers) {
    const L = _L();
    const n = totalPlayers - 1;
    // Mobil: soupeři stojí v jedné řadě nahoře, kotvy se počítají ze šířky jeviště.
    if (L.oppMode === 'compact') return n > 0 ? _compactAnchors(n, L) : [];
    const table = L.anchors || OPPONENT_ANCHORS;
    const out = _stretchAnchors(table[n] || [], L);
    // Režim „celý stůl" (Velká vlaková loupež, core/layout.js tableBand): horní skupina
    // soupeřů se posune o `tableShift` nahoru i se vším, co k ní patří (všechno se
    // odvozuje od kotvy), a uprostřed stolu vznikne místo pro pás vlaku.
    const D = L.tableShift || 0;
    if (!D) return out;
    const shiftY = (_layoutMod ? _layoutMod.TABLE_SHIFT_Y : TABLE_SHIFT_Y);
    return out.map(a => a.y < shiftY ? { ...a, y: a.y - D } : a);
}

function getPlayerPosition(myIdx, targetIdx, totalPlayers) {
    const diff = (targetIdx - myIdx + totalPlayers) % totalPlayers;
    if (diff === 0) return 'bottom';
    const third = Math.ceil((totalPlayers - 1) / 3);
    if (diff <= third) return 'left';
    if (diff <= third * 2) return 'top';
    return 'right';
}

function getPlayerHandPos(playerIdx) {
    if (!state) return { x: 960, y: 540 };
    // Divák (myIndex === null) sleduje z pohledu hráče 0 dole (viz renderMyIndex v board.js).
    const view = myIndex === null ? 0 : myIndex;
    const total = state.players.length;
    const L = _L();
    const cardH = 500 * _oppScale(L, total - 1);
    if (playerIdx === view) {
        // Spodní hráč: u diváka vykreslen vystředěně dole (drawSpectatorPlayer), u hráče vpravo dole.
        return myIndex === null ? { x: L.centerX, y: L.specHandY } : { x: L.myHandAnchorX, y: L.handY };
    }
    const diff = (playerIdx - view + total) % total;
    const anchor = getOpponentAnchors(total)[diff - 1];
    if (!anchor) return { x: 960, y: 540 };
    if (anchor.side === 'compact') {
        // Střed vějíře rubů (pozice je ve slotu lineární, takže prostřední slot = střed).
        const k = Math.max(1, state.players[playerIdx].hand?.length || 1);
        return _compactHandPos(anchor, (k - 1) / 2, k, _compactMetrics(total - 1, L));
    }
    if (anchor.side === 'left') return { x: anchor.x - cardH * L.oppHandOff, y: anchor.y };
    if (anchor.side === 'top') return { x: anchor.x, y: anchor.y - cardH * L.oppHandOff };
    if (anchor.side === 'right') return { x: anchor.x + cardH * L.oppHandOff, y: anchor.y };
    return { x: anchor.x, y: anchor.y };
}

// ── Divák: spodní hráč (seat 0) ──────────────────────────────────────────────
// Zrcadlí drawSpectatorPlayer ve view/board.js (bug 77 – dřív se mířilo přibližně
// na střed, takže karta dosedla jinam, než pak ležela). Kreslí se v měřítku specScale
// a jako soupeř: bez Colta .45, karta role jen u odkrytých rolí.
function _specHandSlotPos(slotIndex, len, L) {
    const cW = 325 * L.specScale;
    const hSpacing = Math.min(cW * 0.35, 32);
    const totalSpread = (len - 1) * hSpacing;
    return { x: L.centerX - totalSpread / 2 + slotIndex * hSpacing, y: L.specHandY };
}
// `boardIdx` má sémantiku spodního hráče (0 = slot zbraně, k ≥ 1 = board[k − 1]),
// převádí se na index do pásu, jak ho skládá drawSpectatorPlayer.
function _specBoardPos(player, boardIdx, L) {
    const s = L.specScale, cW = 325 * s, cH = 500 * s, g = 8;
    const roleSlot = !!state.mode3p || (player?.health <= 0) || !!player?._ghost || !!player?._shadow;
    const hasW = !!(player?.weapon && player.weapon.id !== -1);
    const off = roleSlot ? 1 : 0;
    const allLen = off + (hasW ? 1 : 0) + (player?.board?.length || 0)
        + (player?._greygoryChars?.length || 0);
    const i = boardIdx === 0 ? off : off + (hasW ? 1 : 0) + boardIdx - 1;
    const firstRowN = Math.max(1, Math.min(Math.max(allLen, i + 1), 3));
    const groupW = (firstRowN + 1) * cW + firstRowN * g;
    const groupLeft = L.centerX - groupW / 2;
    const col = i < firstRowN ? i : i - firstRowN;
    return { x: groupLeft + (firstRowN - 1 - col) * (cW + g) + cW / 2,
             y: i < firstRowN ? L.specLivesY : L.specLivesY - (cH + g) };
}

// Pozice konkrétního slotu v ruce: kam dosedne karta s indexem `slotIndex`, když
// bude v ruce celkem `totalCards` karet. MUSÍ zrcadlit rozložení ruky ve
// view/board.js (drawMyArea pro spodního hráče, drawOpponents fan pro soupeře).
// Slouží k zacílení animace líznutí na finální místo karty v ruce.
function getHandSlotPos(playerIdx, slotIndex, totalCards) {
    if (!state) return { x: 960, y: 540 };
    const view = myIndex === null ? 0 : myIndex;
    const total = state.players.length;
    const len = Math.max(1, totalCards);
    const L = _L();

    if (playerIdx === view) {
        // Divák (myIndex === null) má spodního hráče vystředěného jinak (drawSpectatorPlayer).
        if (myIndex === null) return _specHandSlotPos(slotIndex, len, L);
        // Zrcadlí drawMyArea: vodorovný pás dole od handStartX do handEndX, Y = handY
        // (na desktopu je handY = myBaseY, na mobilu má ruka vlastní řadu pod stolem).
        return { x: _myHandSlotX(L, slotIndex, len), y: L.handY };
    }

    const diff = (playerIdx - view + total) % total;
    const anchor = getOpponentAnchors(total)[diff - 1];
    if (!anchor) return getPlayerHandPos(playerIdx);
    if (anchor.side === 'compact') return _compactHandPos(anchor, slotIndex, len, _compactMetrics(total - 1, L));
    // Zrcadlí fan ruky soupeřů v drawOpponents (left/right svisle, top vodorovně).
    const scaleOpp = _oppScale(L, total - 1);
    const cardW = 325 * scaleOpp, cardH = 500 * scaleOpp;
    const maxHand = cardH * L.oppFanSpan;
    const rawSpacing = len > 1 ? Math.min(cardW * L.oppFanFrac, L.oppFanMax) : 0;
    const handSpacing = len > 1 ? Math.min(rawSpacing, maxHand / (len - 1)) : 0;
    const span = (len - 1) * handSpacing;
    if (anchor.side === 'left')  return { x: anchor.x - cardH * L.oppHandOff, y: anchor.y - span / 2 + slotIndex * handSpacing };
    if (anchor.side === 'right') return { x: anchor.x + cardH * L.oppHandOff, y: anchor.y - span / 2 + slotIndex * handSpacing };
    if (anchor.side === 'top')   return { x: anchor.x - span / 2 + slotIndex * handSpacing, y: anchor.y - cardH * L.oppHandOff };
    return getPlayerHandPos(playerIdx);
}

function getBoardCardPos(playerIdx, boardIdx) {
    if (!state) return { x: 960, y: 540 };
    const player = state.players[playerIdx];
    const view = myIndex === null ? 0 : myIndex;
    const total = state.players.length;
    const L = _L();
    const scaleOpp = _oppScale(L, total - 1);
    const scaleMe = L.scaleMe;

    if (playerIdx === view) {
        // Divák: spodní hráč (seat 0) má desku vystředěnou dole (drawSpectatorPlayer).
        if (myIndex === null) return _specBoardPos(player, boardIdx, L);
        const myBaseY = L.myBaseY, roleX = L.livesX + L.roleOffX;
        const myCardW = 325 * scaleMe;
        const boardCardH = 500 * scaleMe;
        // Pás vyložených karet – MUSÍ zrcadlit drawMyArea v view/board.js. Ve stole je
        // vždycky i zbraň (bez skutečné leží na jejím místě Colt .45), proto 1 + board.
        // Divoký západ – Greygory Deck: dvojice postav leží vedle portrétu, ne v pásu
        // (viz getGreygoryCardPos). Slot si bere jen v kompaktním profilu, a to na KONCI
        // pásu, takže indexy skutečných karet nemění – jen roztahuje band.
        const myCount = Math.max(boardIdx + 1, 1 + (player.board?.length || 0)
            + _greyBandCount(player, L) + _gearBandCount(player));
        const band = _boardBand(myCount, L.myBoardRows, L.boardMaxPerRow, myCardW, L.boardGap);
        const s = _boardSlot(boardIdx, band);
        const bx = roleX - (myCardW + L.boardGap) - s.col * band.step;
        const by = myBaseY - s.row * (boardCardH + L.boardGap);
        return { x: bx, y: by };
    }

    const cardW = 325 * scaleOpp;
    const cardH = 500 * scaleOpp;
    const gap = L.oppGap;
    const diff = (playerIdx - view + total) % total;
    const anchor = getOpponentAnchors(total)[diff - 1];
    if (!anchor) return { x: 960, y: 540 };

    // Karta role zabírá první slot skupiny: u vyřazeného hráče (odhalí se při smrti) a ve
    // hře pro 3 (Město duchů) u každého od začátku hry. MUSÍ zrcadlit `_roleSlot`
    // v drawOpponents (view/board.js), jinak by animace mířily o kartu vedle. Dokud
    // vyřazenému ještě leží karty (cinematika vyřazení, dělení mezi víc Vulture Samů),
    // slot role deska nekreslí – deathCardsStillShown je z view/board.js, v Node chybí.
    const hasRoleCard = !!state.mode3p || (player.health <= 0 &&
        !(typeof deathCardsStillShown === 'function' && deathCardsStillShown(playerIdx)));
    // Divoký západ – Greygory Deck: dvojice postav leží vedle portrétu (getGreygoryCardPos);
    // slot v pásu si bere jen v kompaktním profilu, a to na KONCI – do počtu slotů se pak
    // počítá, ale displayIdx skutečných karet neposouvá.
    const numBoardCards = Math.max(boardIdx, (hasRoleCard ? 1 : 0) + (player.weapon?.id !== -1 ? 1 : 0)
        + (player.board?.length || 0) + _greyBandCount(player, L) + _gearBandCount(player));
    const numBlue = Math.min(numBoardCards, L.oppBoardPerRow);
    const displayIdx = hasRoleCard ? boardIdx + 1 : boardIdx;
    const count = Math.max(displayIdx + 1, numBoardCards);

    if (anchor.side === 'compact') {
        // Jedna řada pod jmenovkou; rozestup zná compactBoardStep (od 4. karty překryv).
        return _compactBoardPos(anchor, displayIdx, count, _compactMetrics(total - 1, L));
    }
    // Pás vyložených karet – MUSÍ zrcadlit drawOpponents v view/board.js. `band.row` roste
    // dovnitř stolu (k balíčkům) a je zastropovaný, `band.col` jde podél řady se
    // zmenšujícím se rozestupem.
    const band = _boardBand(count, L.oppBoardRows, L.oppBoardPerRow, cardW, gap);
    const s = _boardSlot(displayIdx, band);
    if (anchor.side === 'left') {
        const groupH = (1 + numBlue) * cardW + numBlue * gap;
        const livesCY = anchor.y + groupH / 2 - cardH / 2;
        return { x: anchor.x + s.row * (cardH + gap), y: livesCY - (cardW + gap) - s.col * band.step };
    }
    if (anchor.side === 'top') {
        const groupW = (1 + numBlue) * cardW + numBlue * gap;
        const groupStartX = anchor.x - groupW / 2;
        return { x: groupStartX + (cardW + gap) + cardW / 2 + s.col * band.step, y: anchor.y + s.row * (cardH + gap) };
    }
    if (anchor.side === 'right') {
        const groupH = (1 + numBlue) * cardW + numBlue * gap;
        const livesCY = anchor.y - groupH / 2 + cardH / 2;
        return { x: anchor.x - s.row * (cardH + gap), y: livesCY + (cardW + gap) + s.col * band.step };
    }
    return getPlayerHandPos(playerIdx);
}

// ── Divoký západ – Greygory Deck: kde leží jeho dvojice líznutých postav ─────
// Nejsou to karty ve hře, takže do pásu vyloženého vybavení nepatří – leží VEDLE
// PORTRÉTU směrem ke středu stolu a jedou s ním po nábojích (u mě si berou slot
// tlačítka schopnosti, které jim uhne doprava). MUSÍ zrcadlit view/board.js.
// V kompaktním profilu (mobil) a v diváckém pohledu na spodního hráče na tu geometrii
// místo není – tam dvojice zůstává na konci pásu a pozice se dopočítá přes getBoardCardPos.
// `countOverride` = kolik karet dvojice BUDE. Potřebuje ho cinematika líznutí (nová
// dvojice letí na místo, kde ve stavu ještě není – stav dorazí až za animací).
function getGreygoryCardPos(playerIdx, k, countOverride) {
    if (!state) return { x: 960, y: 540 };
    const player = state.players[playerIdx];
    if (!player) return { x: 960, y: 540 };
    const L = _L();
    const view = myIndex === null ? 0 : myIndex;
    const count = Math.max(1, countOverride || (player._greygoryChars || []).length);
    const isSpectatedBottom = myIndex === null && playerIdx === view;

    if (!_greyDetached(L) || isSpectatedBottom) {
        // Pás: dvojice sedí za skutečnými kartami (viz drawOpponents / drawMyArea).
        const before = playerIdx === view
            ? 1 + (player.board?.length || 0)
            : ((player.weapon && player.weapon.id !== -1) ? 1 : 0) + (player.board?.length || 0);
        // (vybavení Zlaté horečky sedí v pásu AŽ ZA dvojicí, takže `before` neposouvá)
        const p = getBoardCardPos(playerIdx, before + k);
        return { ...p, scale: null, angle: null };
    }
    if (playerIdx === view) return _greyMySlot(L, k, count);

    const total = state.players.length;
    const scaleOpp = _oppScale(L, total - 1);
    const anchor = getOpponentAnchors(total)[(playerIdx - view + total) % total - 1];
    if (!anchor) return { x: 960, y: 540 };
    const c = _oppPortraitPos(player, anchor, L, scaleOpp);
    return _greyOppSlot(anchor.side, c.x, c.y, scaleOpp, k, count);
}

// ── Zlatá horečka: kde leží k-tá karta vybavení hráče ────────────────────────
// Vybavení sedí v pásu vyložených karet AŽ ZA skutečnými kartami a za dvojicí
// Greygoryho Decka (drawOpponents / drawMyArea). `k` smí být i o jedna za koncem
// (`player.gear.length`) – tam dosedne karta, která teprve přiletí z obchodu
// (getBoardCardPos počet slotů roztáhne sám).
function getGearCardPos(playerIdx, k) {
    if (!state) return { x: 960, y: 540 };
    const player = state.players[playerIdx];
    if (!player) return { x: 960, y: 540 };
    const L = _L();
    const view = myIndex === null ? 0 : myIndex;
    const before = (playerIdx === view
        ? 1 + (player.board?.length || 0)
        : ((player.weapon && player.weapon.id !== -1) ? 1 : 0) + (player.board?.length || 0))
        + _greyBandCount(player, L);
    return getBoardCardPos(playerIdx, before + k);
}

// Kde stojí PORTRÉT soupeře (jede po kartě životů). MUSÍ zrcadlit drawOpponents.
function _oppPortraitPos(player, anchor, L, scaleOpp) {
    const cardW = 325 * scaleOpp, cardH = 500 * scaleOpp, gap = L.oppGap;
    const hasRoleCard = !!state.mode3p || player.health <= 0;
    const shown = (hasRoleCard ? 1 : 0) + ((player.weapon && player.weapon.id !== -1) ? 1 : 0)
        + (player.board?.length || 0) + _greyBandCount(player, L) + _gearBandCount(player);
    const numBlue = Math.min(shown, L.oppBoardPerRow);
    const group = (1 + numBlue) * cardW + numBlue * gap;
    const track = _livesTrack(player.maxHealth, scaleOpp, anchor.side === 'compact' ? 1 : 2);
    const off = track.step * _livesSlot(track, player.health);
    if (anchor.side === 'left')  return { x: anchor.x + off, y: anchor.y + group / 2 - cardH / 2 };
    if (anchor.side === 'right') return { x: anchor.x - off, y: anchor.y - group / 2 + cardH / 2 };
    return { x: anchor.x - group / 2 + cardW / 2, y: anchor.y + off };   // 'top'
}

// Kde by stál PORTRÉT hráče `player`, kdyby seděl na sedadle `seatIdx` a stůl se
// kreslil z pohledu sedadla `viewIdx` – i hypoteticky (Lady Růže z Texasu: cinematika
// výměny míst míří na sedadla, která hráči obsadí teprve se stavem, a tomu, kdo se
// stěhuje sám, se pootočí celý okruh). Vrací i úhel a měřítko, ve kterých se tam kreslí.
// Spodní sedadlo umí jen u diváka (drawSpectatorPlayer); hráč u stolu se dole nehýbe.
function getSeatPortraitPos(player, seatIdx, viewIdx) {
    if (!state || !player) return { x: 960, y: 540, angle: 0, scale: 0.3 };
    const L = _L();
    const total = state.players.length;
    const d = (seatIdx - viewIdx + total) % total;
    if (d === 0) {
        const s = L.specScale, cW = 325 * s, g = 8;
        const roleSlot = !!state.mode3p || player.health <= 0 || !!player._ghost || !!player._shadow;
        const allLen = (roleSlot ? 1 : 0) + ((player.weapon && player.weapon.id !== -1) ? 1 : 0)
            + (player.board?.length || 0) + (player._greygoryChars?.length || 0);
        const firstRowN = Math.min(allLen, 3);
        const groupLeft = L.centerX - ((firstRowN + 1) * cW + firstRowN * g) / 2;
        const track = _livesTrack(player.maxHealth, s);
        return { x: groupLeft + firstRowN * (cW + g) + cW / 2,
                 y: L.specLivesY - track.step * _livesSlot(track, player.health),
                 angle: 0, scale: s };
    }
    const anchor = getOpponentAnchors(total)[d - 1];
    if (!anchor) return { x: 960, y: 540, angle: 0, scale: 0.3 };
    const scaleOpp = _oppScale(L, total - 1);
    const c = _oppPortraitPos(player, anchor, L, scaleOpp);
    const angle = anchor.side === 'left' ? 90 : anchor.side === 'right' ? -90 : anchor.side === 'top' ? 180 : 0;
    return { x: c.x, y: c.y, angle, scale: scaleOpp };
}

// Kam u vyřazeného hráče dosedne jeho odhalená karta role: je to display-slot 0
// jeho skupiny (viz displayCards v drawOpponents), tj. o jednu pozici PŘED prvním
// „logickým" boardIdx – proto boardIdx = −1 (getBoardCardPos mrtvému připočítává +1).
// Volat až ve chvíli, kdy je hráč ve stavu opravdu mrtvý a stůl prázdný.
function getDeadRoleCardPos(playerIdx) {
    return getBoardCardPos(playerIdx, -1);
}

// Pozice i-tého slotu řady hokynářství na stole (vodorovná řada pod zvednutými
// balíčky). lift = aktuální vyzvednutí balíčků (App.storePileLiftY). MUSÍ zrcadlit
// rozložení v board.js (drawPhaseOverlays STORE + drawDrawPiles).
function getStoreSlotPos(i, count, lift) {
    const L = _L();
    const pileY = L.pileY - (lift || 0);
    const rowY = pileY + L.storeRowOffY;   // řada kousek pod zvednutými balíčky (o trochu větší mezera)
    const spacing = L.storeSpacing;
    const startX = L.centerX - (count - 1) * spacing / 2;
    return { x: startX + i * spacing, y: rowY };
}

// Panel odkrytých karet u sejmutí, ze kterých si hráč vybere výsledek (Lucky Duke,
// Zlatá horečka – Podkova, obojí naráz = 3 karty). JEDINÝ zdroj geometrie pro rozdání
// karet do panelu (`startLuckyDukeDeal` v game.js) i pro jejich kreslení a klikání
// (view/board.js) – kdyby se ta dvě místa rozešla, karta by dosedla vedle svého slotu.
// Dvě karty musí zůstat pixelově tam, kde byly (660 / 1260); tři se rozestoupí
// symetricky kolem středu tak, aby se ve své velikosti nepřekrývaly.
const LUCKY_SLOT_Y = 480;
const LUCKY_SLOT_SCALE = 0.65;
function getLuckySlotPos(i, count) {
    const spacing = count >= 3 ? 440 : 600;
    const startX = 960 - (count - 1) * spacing / 2;
    return { x: startX + i * spacing, y: LUCKY_SLOT_Y, scale: LUCKY_SLOT_SCALE };
}

// Izomorfní: v prohlížeči globály, v Node/testech require('./positions.js').
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { getPlayerPosition, getPlayerHandPos, getHandSlotPos, getBoardCardPos, getGreygoryCardPos, getGearCardPos, getSeatPortraitPos, getDeadRoleCardPos, getStoreSlotPos, getLuckySlotPos, getOpponentAnchors, OPPONENT_ANCHORS };
}
