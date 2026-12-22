// core/pending.js — ČISTÁ izomorfní logika „na koho hra čeká".
// Jediný zdroj pravdy sdílený botem (core/botPolicy.js) i klientem (view/board.js):
//   pendingActor(state)              -> { idx, kind } | null   — na koho a na jaké rozhodnutí hra čeká
//   pendingActors(state)             -> [{ idx, kind }, …]     — všichni, na koho se čeká (kolečko voleb)
//   waitingStatus(state)             -> { idx, kind, text } | null — lidsky čitelný status pro UI štítek
//   waitingStatusFor(state, idx)     -> totéž pro konkrétního hráče
//   safeActionFor(state, idx)        -> { event, payload? } | null — nouzová akce bota
//   describePendingResponse(state,v) -> { forMe, attackerName, targetName, sourceLabel, need } | null
//   describePendingCheck(state,v)    -> { forMe, kind, short, title, detail, waitingName } | null — co a proč se líže
// Globál v prohlížeči (<script> v index.html), require v Node/testech. Viz CLAUDE.md.
// Popis fází leží v registru (core/phases.js) – v prohlížeči se načítá dřív, v Node
// se tady require-uje i se zrcadly rozšíření, která do něj registrují.
// (Každé jméno zvlášť – kdo vystaví jedno, nesmí tím přeskočit ostatní.)
if (typeof require === 'function' && typeof module !== 'undefined') {
    const __ph = require('./phases.js');
    if (typeof phaseDescriptor === 'undefined') globalThis.phaseDescriptor = __ph.phaseDescriptor;
    if (typeof phaseSourceLabel === 'undefined') globalThis.phaseSourceLabel = __ph.phaseSourceLabel;
    // Fáze rozšíření se registrují při načtení jejich zrcadel.
    require('./highNoon.js'); require('./goldRush.js'); require('./valley.js'); require('./armed.js'); require('./trainRobbery.js');
}

// ── Dotazy nad registrem fází (core/phases.js) ───────────────────────────────
// Popis fáze (aktér, štítek, nouzová akce) drží její descriptor; tady se jen ptá.
function pendingActor(state) {
    const d = phaseDescriptor(state.phase);
    if (!d) return null;
    const a = d.actor(state);
    if (!a) return null;
    return { idx: a.idx, kind: a.kind || state.phase };
}

// VŠICHNI, na koho se právě čeká. Skoro vždycky jeden (= pendingActor). Víc jich je jen
// u fáze s `parallel` (kolečko voleb Údolí stínů: kdokoli z `waiting` smí vybrat hned).
// Ptá se tím bot driver (server/bots.js), guard (server/guard.js) i klient.
function pendingActors(state) {
    const d = state && phaseDescriptor(state.phase);
    const many = d && d.parallel ? d.parallel(state) : null;
    if (many) return many.map(idx => ({ idx, kind: state.phase }));
    const pa = pendingActor(state);
    return pa ? [pa] : [];
}

// Krátký český popis, co čekaný hráč právě řeší: { idx, kind, text } | null.
function waitingStatus(state) {
    const pa = pendingActor(state);
    if (!pa) return null;
    const d = phaseDescriptor(state.phase);
    const text = d.label ? d.label(state, pa) : (d.text || '');
    return { idx: pa.idx, kind: pa.kind, text };
}

// Totéž pro KONKRÉTNÍHO hráče: { idx, kind, text }, když se na něj právě čeká (i jako
// na jednoho z víc naráz – pendingActors), jinak null. Klient podle toho rozsvítí
// jantarově všechny, kdo něco mají udělat.
function waitingStatusFor(state, idx) {
    if (idx == null) return null;
    const st = waitingStatus(state);
    if (st && st.idx === idx) return st;
    if (pendingActors(state).some(a => a.idx === idx)) {
        return { idx, kind: state.phase, text: phaseDescriptor(state.phase)?.text || '' };
    }
    return null;
}

// Nouzová akce pro hráče `idx` v aktuální fázi (descriptor `safeAction`), jinak null.
// Bot driver ji pošle, když se hra jen botů na jednom rozhodnutí zasekne.
function safeActionFor(state, idx) {
    const d = phaseDescriptor(state.phase);
    return d && d.safeAction ? d.safeAction(state, idx) : null;
}

// ── describePendingResponse — co ohrožuje hráče ve fázi RESPOND ───────────────
function describePendingResponse(state, viewerIdx) {
    const pr = state.pendingResponse;
    if (!pr || !pr.active) return null;
    // Fistful of Cards útočí BEZ útočníka (jako dynamit) → attackerName zůstane null
    // a UI větu „od hráče X" vynechá.
    const attacker = pr.originatorIdx == null ? null : state.players[pr.originatorIdx];
    const target = state.players[pr.targetIdx];

    // Údolí stínů – Colorado Bill sejmul piky: BANG! nejde zrušit (viz vosUnavoidable).
    // Hráč může jen schytat zásah (nebo zachránit poslední život), výzva to musí říct.
    const unavoidable = !!(pr.vos && pr.vos.unavoidable);

    let need;
    if (pr.requiredCard === 'Vedle!') {
        const total = state.missesRequired || 1;
        const done = state.missesPlayed || 0;
        const remaining = Math.max(1, total - done);
        need = remaining > 1 ? remaining + '× Vedle!' : 'Vedle!';
    } else {
        need = pr.requiredCard || 'Vedle!';
    }

    // Fistful – Odražená střela: neohrožuje život, ale konkrétní vyloženou kartu. UI
    // podle toho mění výzvu („nech kartu zničit" místo „schytej zásah") a zvýrazní ji.
    let ricochet = null;
    if (pr.ricochet) {
        const owner = state.players[pr.ricochet.targetIdx];
        const card = pr.ricochet.area === 'weapon'
            ? (owner?.weapon && owner.weapon.id !== -1 ? owner.weapon : null)
            : (owner?.board || []).find(c => c && c.id === pr.ricochet.cardId) || null;
        ricochet = { targetIdx: pr.ricochet.targetIdx, area: pr.ricochet.area,
                     cardId: pr.ricochet.cardId, cardName: card ? card.name : null };
    }

    return {
        forMe: pr.targetIdx === viewerIdx,
        attackerName: attacker ? attacker.name : (pr.originatorIdx == null ? null : '?'),
        targetName: target ? target.name : '?',
        sourceLabel: phaseSourceLabel(pr),
        requiredCard: pr.requiredCard,
        need,
        ricochet,
        unavoidable,
        // Údolí stínů – Dvojitá rána: zásah stojí 2 životy (UI to řekne ve výzvě).
        aim: !!(pr.vos && pr.vos.aim),
        // Údolí stínů – Henry Block: výstřel za kartu, kterou mu obránce bere.
        henry: !!(pr.vos && pr.vos.shot === 'HENRY'),
    };
}

// ── describePendingCheck — kontrolní líznutí (Barel/Jourdonnais, Dynamit, Vězení) ─
// Vrací, CO se líže a PROČ, ať hráč u balíčku neklikne naslepo:
//   { forMe, kind, playerIdx, title, detail, waitingName } | null
// kind: 'BARREL' | 'JOURDONNAIS' | 'DYNAMITE' | 'JAIL' | 'RATTLESNAKE' | 'AD_BOMB' | …
function describePendingCheck(state, viewerIdx) {
    const nameOf = (idx) => state.players[idx]?.name || '?';

    if (state.phase === 'BARREL_DRAW' && state.pendingBarrelCheck?.active) {
        const pbc = state.pendingBarrelCheck;
        const isJourdonnais = pbc.reason === 'JOURDONNAIS';
        const left = pbc.checksLeft > 1 ? ` (2 pokusy)` : '';
        const from = pbc.attackerIdx != null && pbc.attackerIdx !== pbc.targetIdx
            ? ` od hráče ${nameOf(pbc.attackerIdx)}` : '';
        // Fistful – Ruská ruleta: sejmutí nahrazuje odhozenou kartu Vedle! (FAQ Q13),
        // takže „musíš zahrát Vedle!" by lhalo – odhazuje se, nehraje.
        if (pbc.roulette) {
            return {
                forMe: pbc.targetIdx === viewerIdx,
                kind: isJourdonnais ? 'JOURDONNAIS' : 'BARREL',
                playerIdx: pbc.targetIdx,
                waitingName: nameOf(pbc.targetIdx),
                short: isJourdonnais ? 'Jourdonnais' : 'Barel',
                title: (isJourdonnais ? '🛢️ Jourdonnais' : '🛢️ Barel') + ' – lízni si kontrolní kartu' + left,
                detail: `♥ = prošel jsi zadarmo, jinak musíš odhodit Vedle! · Ruská ruleta`,
            };
        }
        return {
            forMe: pbc.targetIdx === viewerIdx,
            kind: isJourdonnais ? 'JOURDONNAIS' : 'BARREL',
            playerIdx: pbc.targetIdx,
            waitingName: nameOf(pbc.targetIdx),
            short: isJourdonnais ? 'Jourdonnais' : 'Barel',
            title: (isJourdonnais ? '🛢️ Jourdonnais' : '🛢️ Barel') + ' – lízni si kontrolní kartu' + left,
            detail: `♥ = uhnul jsi (platí jako Vedle!), jinak musíš zahrát Vedle! · ${phaseSourceLabel(pbc) || 'Bang!'}${from}`,
        };
    }

    if (state.phase === 'CHECK_DRAW' && state.pendingCheckDraw?.active) {
        const pcd = state.pendingCheckDraw;
        // Údolí stínů – Colorado Bill: sejmutí hned po zahrání karty BANG!, ještě před
        // obranou cíle. Rozehraný BANG! nese `pcd.colorado` (komu míří).
        if (pcd.reason === 'COLORADO') {
            const tName = nameOf(pcd.colorado?.targetIdx);
            return {
                forMe: pcd.playerIdx === viewerIdx,
                kind: 'COLORADO',
                playerIdx: pcd.playerIdx,
                waitingName: nameOf(pcd.playerIdx),
                short: 'Colorado Bill',
                title: '🎯 Colorado Bill – lízni si kontrolní kartu',
                detail: `♠ = BANG! na hráče ${tName} nejde zrušit (žádné Vedle!, Barel ani Jourdonnais)`,
            };
        }
        // Fistful – Vendeta: sejmutí na KONCI tahu (nemá kartu na stole, jen důvod).
        if (pcd.reason === 'VENDETTA') {
            return {
                forMe: pcd.playerIdx === viewerIdx,
                kind: 'VENDETTA',
                playerIdx: pcd.playerIdx,
                waitingName: nameOf(pcd.playerIdx),
                short: 'Vendeta',
                title: '🔫 Vendeta – lízni si kontrolní kartu',
                detail: '♥ = hraješ ještě jeden tah, jinak tah končí',
            };
        }
        // Velká vlaková loupež – Jídelní vůz: sejmutí na začátku tahu (bez karty v indexu).
        if (pcd.reason === 'GTR_DINING') {
            return {
                forMe: pcd.playerIdx === viewerIdx,
                kind: 'GTR_DINING',
                playerIdx: pcd.playerIdx,
                waitingName: nameOf(pcd.playerIdx),
                short: 'Jídelní vůz',
                title: '🍽️ Jídelní vůz – lízni si kontrolní kartu',
                detail: '♥ = získáváš 1 život',
            };
        }
        // Velká vlaková loupež – Kaktus (po obraně) a Revolver s nožem (po výstřelu).
        if (pcd.reason === 'GTR_CACTUS' || pcd.reason === 'GTR_KNIFE') {
            const cactus = pcd.reason === 'GTR_CACTUS';
            return {
                forMe: pcd.playerIdx === viewerIdx,
                kind: pcd.reason,
                playerIdx: pcd.playerIdx,
                waitingName: nameOf(pcd.playerIdx),
                short: cactus ? 'Kaktus' : 'Revolver s nožem',
                title: (cactus ? '🌵 Kaktus' : '🔪 Revolver s nožem') + ' – lízni si kontrolní kartu',
                detail: cactus ? '♥ nebo ♦ = získáváš 1 život' : 'J, Q, K nebo A = Revolver s nožem se ti vrací do ruky',
            };
        }
        // Velká vlaková loupež – Nejhledanější: každý hráč po řadě sejme.
        if (pcd.reason === 'GTR_WANTED') {
            return {
                forMe: pcd.playerIdx === viewerIdx,
                kind: 'GTR_WANTED',
                playerIdx: pcd.playerIdx,
                waitingName: nameOf(pcd.playerIdx),
                short: 'Nejhledanější',
                title: '📜 Nejhledanější – lízni si kontrolní kartu',
                detail: '♠ = ztrácíš 1 život',
            };
        }
        // Zlatá horečka – Don Bell: sejmutí na KONCI tahu, stejně jako Vendeta.
        if (pcd.reason === 'DON_BELL') {
            return {
                forMe: pcd.playerIdx === viewerIdx,
                kind: 'DON_BELL',
                playerIdx: pcd.playerIdx,
                waitingName: nameOf(pcd.playerIdx),
                short: 'Don Bell',
                title: '🔔 Don Bell – lízni si kontrolní kartu',
                detail: '♥ nebo ♦ = hraješ ještě jeden tah, jinak tah končí',
            };
        }
        // Ozbrojení a nebezpeční – Julie Cutter: sejmutí za zranění od jiného hráče.
        if (pcd.reason === 'AD_JULIE') {
            const aName = nameOf(pcd.adJulie?.attackerIdx);
            return {
                forMe: pcd.playerIdx === viewerIdx,
                kind: 'AD_JULIE',
                playerIdx: pcd.playerIdx,
                waitingName: nameOf(pcd.playerIdx),
                short: 'Julie Cutter',
                title: '🔪 Julie Cutter – lízni si kontrolní kartu',
                detail: `♥ nebo ♦ = hráč ${aName} je cílem efektu BANG!`,
            };
        }
        // Divoký západ – Teren Kill: sejmutí na vlastní vyřazení (taky bez karty na stole).
        if (pcd.reason === 'TEREN_KILL') {
            return {
                forMe: pcd.playerIdx === viewerIdx,
                kind: 'TEREN_KILL',
                playerIdx: pcd.playerIdx,
                waitingName: nameOf(pcd.playerIdx),
                short: 'Teren Kill',
                title: '💀 Teren Kill – lízni si kontrolní kartu',
                detail: '♠ = jsi vyřazen, jinak zůstáváš na 1 životě a lízneš si kartu',
            };
        }
        const isDynamite = pcd.dynamiteIdx !== null && pcd.dynamiteIdx !== undefined;
        const isJail = pcd.jailIdx !== null && pcd.jailIdx !== undefined;
        // Ozbrojení a nebezpeční – Bomba: snímá se až po Dynamitu, Vězení a Chřestýši.
        if (!isDynamite && !isJail && pcd.rattlesnakeIdx == null && pcd.bombIdx != null) {
            const bomb = (state.players[pcd.playerIdx]?.board || [])[pcd.bombIdx];
            const loads = (bomb && bomb.adLoads) || 0;
            return {
                forMe: pcd.playerIdx === viewerIdx,
                kind: 'AD_BOMB',
                playerIdx: pcd.playerIdx,
                waitingName: nameOf(pcd.playerIdx),
                short: 'Bomba',
                title: '💣 Bomba – lízni si kontrolní kartu',
                detail: loads > 2
                    ? `♥♦ = pošleš Bombu jinému hráči, ♣♠ = Bomba ztratí 2 ⛁ (má ${loads})`
                    : `♥♦ = pošleš Bombu jinému hráči, ♣♠ = Bomba vybuchne (−2 životy)`,
            };
        }
        // Údolí stínů – Chřestýš: snímá se až po Dynamitu a Vězení (Dynamite Box).
        if (!isDynamite && !isJail && pcd.rattlesnakeIdx != null) {
            return {
                forMe: pcd.playerIdx === viewerIdx,
                kind: 'RATTLESNAKE',
                playerIdx: pcd.playerIdx,
                waitingName: nameOf(pcd.playerIdx),
                short: 'Chřestýš',
                title: '🐍 Chřestýš – lízni si kontrolní kartu',
                detail: '♠ = ztrácíš 1 život, jinak nic (Chřestýš zůstává ležet)',
            };
        }
        return {
            forMe: pcd.playerIdx === viewerIdx,
            kind: isDynamite ? 'DYNAMITE' : 'JAIL',
            playerIdx: pcd.playerIdx,
            waitingName: nameOf(pcd.playerIdx),
            short: isDynamite ? 'Dynamit' : 'Vězení',
            title: isDynamite
                ? '💥 Dynamit – lízni si kontrolní kartu'
                : '🔒 Vězení – lízni si kontrolní kartu',
            detail: isDynamite
                ? '♠ 2–9 = dynamit vybuchne (−3 životy), jinak putuje dál'
                : '♥ = vyskočíš z vězení a hraješ, jinak tah přeskakuješ',
        };
    }

    return null;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { pendingActor, pendingActors, waitingStatus, waitingStatusFor, safeActionFor, describePendingResponse, describePendingCheck };
}
