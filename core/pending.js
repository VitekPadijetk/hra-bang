// core/pending.js — ČISTÁ izomorfní logika „na koho hra čeká".
// Jediný zdroj pravdy sdílený botem (core/botPolicy.js) i klientem (view/board.js):
//   pendingActor(state)              -> { idx, kind } | null   — na koho a na jaké rozhodnutí hra čeká
//   waitingStatus(state)             -> { idx, kind, text } | null — lidsky čitelný status pro UI štítek
//   describePendingResponse(state,v) -> { forMe, attackerName, targetName, sourceLabel, need } | null
//   describePendingCheck(state,v)    -> { forMe, kind, short, title, detail, waitingName } | null — co a proč se líže
// Globál v prohlížeči (<script> v index.html), require v Node/testech. Viz CLAUDE.md.
// Popis fází leží v registru (core/phases.js) – v prohlížeči se načítá dřív, v Node
// se tady require-uje i se zrcadly rozšíření, která do něj registrují.
if (typeof phaseDescriptor === 'undefined' && typeof require === 'function') {
    globalThis.phaseDescriptor = require('./phases.js').phaseDescriptor;
    // Fáze rozšíření se registrují při načtení jejich zrcadel.
    require('./highNoon.js'); require('./goldRush.js'); require('./valley.js'); require('./armed.js');
}

// ── pendingActor — kdo a jaké rozhodnutí hra očekává ─────────────────────────
function _legacyPendingActor(state) {
    switch (state.phase) {
        case 'CHARACTER_SELECT': {
            const keep = state.players.findIndex(p => p._awaitingKeepChoice);
            if (keep !== -1) return { idx: keep, kind: 'KEEP_CHOICE' };
            const pick = state.players.findIndex(p => !p.character && p.charChoices && p.charChoices.length);
            return pick === -1 ? null : { idx: pick, kind: 'CHARACTER_SELECT' };
        }
        case 'PLAY':    return { idx: state.currentPlayerIndex, kind: 'PLAY' };
        case 'DISCARD': return { idx: state.currentPlayerIndex, kind: 'DISCARD' };
        case 'DRAW':    return state.drawPhaseState?.active ? { idx: state.drawPhaseState.playerIdx, kind: 'DRAW' } : null;
        case 'KIT_CARLSON':      return { idx: state.currentPlayerIndex, kind: 'KIT_CARLSON' };
        // Fistful – Claus "The Saint": rozdává po jedné kartě ostatním hráčům.
        case 'CLAUS_GIVE':       return state.clausState ? { idx: state.currentPlayerIndex, kind: 'CLAUS_GIVE' } : null;
        case 'BLACK_JACK_CHECK': return { idx: state.drawPhaseState?.playerIdx ?? state.currentPlayerIndex, kind: 'BLACK_JACK_CHECK' };
        case 'RESPOND':          return state.pendingResponse?.active ? { idx: state.pendingResponse.targetIdx, kind: 'RESPOND' } : null;
        case 'STORE':            return { idx: state.storePickerIndex, kind: 'STORE' };
        case 'BARREL_DRAW':      return state.pendingBarrelCheck?.active ? { idx: state.pendingBarrelCheck.targetIdx, kind: 'BARREL_DRAW' } : null;
        case 'CHECK_DRAW':       return state.pendingCheckDraw?.active ? { idx: state.pendingCheckDraw.playerIdx, kind: 'CHECK_DRAW' } : null;
        case 'CHECKING':         return state.currentCheck ? { idx: state.currentCheck.playerIdx, kind: 'CHECKING' } : null;
        case 'LUCKY_DUKE':       return state.luckyDukeState ? { idx: state.luckyDukeState.checkContext.playerIdx, kind: 'LUCKY_DUKE' } : null;
        case 'DYNAMITE_DAMAGE':  return state.pendingDynamiteDamage ? { idx: state.pendingDynamiteDamage.playerIdx, kind: 'DYNAMITE_DAMAGE' } : null;
        // High Noon – Pravé poledne: ztráta života na začátku tahu (klik na životy).
        case 'NOON_DAMAGE':      return state.pendingNoonDamage ? { idx: state.pendingNoonDamage.playerIdx, kind: 'NOON_DAMAGE' } : null;
        // High Noon (přibalené) – Želízka: volba barvy po lízání; Nová identita: výměna postavy.
        case 'HANDCUFFS_SUIT':   return state.pendingHandcuffs ? { idx: state.pendingHandcuffs.playerIdx, kind: 'HANDCUFFS_SUIT' } : null;
        // Fistful – Peyote: hádá barvu místo lízání; Ranč: po lízání mění karty z ruky.
        case 'PEYOTE':           return state.pendingPeyote ? { idx: state.pendingPeyote.playerIdx, kind: 'PEYOTE' } : null;
        case 'RANCH':            return state.pendingRanch ? { idx: state.pendingRanch.playerIdx, kind: 'RANCH' } : null;
        // Fistful – Pokrevní bratři: na začátku tahu smí hráč darovat 1 život zraněnému.
        case 'BLOOD_BROTHERS':   return state.pendingBlood ? { idx: state.pendingBlood.playerIdx, kind: 'BLOOD_BROTHERS' } : null;
        // Fistful – Ruská ruleta: kolečko „odhoď kartu Vedle!" (mimo tah i mimo obranu).
        case 'ROULETTE_DISCARD': return state.pendingRoulette ? { idx: state.pendingRoulette.playerIdx, kind: 'ROULETTE_DISCARD' } : null;
        // Divoký západ – Miláček Valentýn: hráč na tahu odhazuje ruku po jedné kartě.
        case 'VALENTINE_DISCARD': return state.pendingValentine
            ? { idx: state.pendingValentine.playerIdx, kind: 'VALENTINE_DISCARD' } : null;
        // Divoký západ – Youl Grinner: kdo má víc karet než on, dá mu jednu (před lízáním).
        case 'GRINNER_GIVE':     return state.pendingGrinner?.queue?.length
            ? { idx: state.pendingGrinner.queue[0], kind: 'GRINNER_GIVE' } : null;
        case 'NEW_IDENTITY':     return state.pendingNewIdentity ? { idx: state.pendingNewIdentity.playerIdx, kind: 'NEW_IDENTITY' } : null;
        // Divoký západ – Zuřivá Doroty: kartu i poručeného už hráč na tahu jmenoval,
        // teď vybírá CÍL poručené karty (R5) – pořád se čeká na NĚJ, ne na poručeného.
        case 'DOROTHY_TARGET':   return state.pendingDorothy
            ? { idx: state.pendingDorothy.playerIdx, kind: 'DOROTHY_TARGET' } : null;
        // Divoký západ – Greygory Deck: nechat si dvojici postav, nebo líznout novou?
        case 'GREYGORY_OFFER':   return state.pendingGreygory ? { idx: state.pendingGreygory.playerIdx, kind: 'GREYGORY_OFFER' } : null;
        // Zlatá horečka – hnědé vybavení s volbou (Panák): kupující vybírá, komu efekt
        // patří. Kupuje se ve fázi PLAY, takže tohle je jediná fáze, kterou obchod má.
        case 'GEAR_TARGET':      return state.pendingGearTarget
            ? { idx: state.pendingGearTarget.playerIdx, kind: 'GEAR_TARGET' } : null;
        // Zlatá horečka – Josh McCloud si lízl Láhev / Komplice: způsob se volí až teď
        // (u nákupu se volí předem, protože se za něj platí).
        case 'GEAR_MODE':        return state.pendingGearMode
            ? { idx: state.pendingGearMode.playerIdx, kind: 'GEAR_MODE' } : null;
        // Zlatá horečka – Dutch Will: odhoz jedné z právě líznutých karet (fáze 1).
        case 'DUTCH_DISCARD':    return state.pendingDutchDiscard
            ? { idx: state.pendingDutchDiscard.playerIdx, kind: 'DUTCH_DISCARD' } : null;
        // Údolí stínů – Brokovnice: zasažený odhazuje kartu dle své volby (fronta odložených akcí).
        case 'SHOTGUN_DISCARD':  return state.pendingShotgun
            ? { idx: state.pendingShotgun.playerIdx, kind: 'SHOTGUN_DISCARD' } : null;
        // Údolí stínů – Limonádový Jim: za cizí Pivo odhodí kartu za +1 život, nebo odmítne.
        case 'LEMONADE_OFFER':   return state.pendingLemonade
            ? { idx: state.pendingLemonade.playerIdx, kind: 'LEMONADE_OFFER' } : null;
        // Údolí stínů – okno úniku: cíl karty se rozmýšlí, jestli se vyhne (Útěk / Mick).
        case 'EVADE_OFFER':      return state.pendingEvade
            ? { idx: state.pendingEvade.targetIdx, kind: 'EVADE_OFFER' } : null;
        // Údolí stínů – okno záchrany: zachránce se rozmýšlí, jestli zahraje Obětavý skok.
        // KDO to je, vidí jen on sám (redactState mu jedinému nechá `saverIdx`) – ostatním
        // tady vyjde null: že se čeká, poznají, na koho, ne (R4).
        case 'SAVE_OFFER':       return state.pendingSave && state.pendingSave.saverIdx != null
            ? { idx: state.pendingSave.saverIdx, kind: 'SAVE_OFFER' } : null;
        // …a odměna: zachránce volí 2 karty z ruky zachráněného, nebo z balíčku (veřejné).
        case 'SAVE_REWARD':      return state.pendingSaveReward
            ? { idx: state.pendingSaveReward.saverIdx, kind: 'SAVE_REWARD' } : null;
        // Údolí stínů – kolečko voleb: Divoká banda (odhoz), Tornádo (karty pro souseda),
        // Poker (karta lícem dolů) a výběr z vyložených karet Pokeru. Z ruky vybírají
        // VŠICHNI NARÁZ (`pendingVosRound.waiting`) – tady se vrací první z nich (popisek,
        // log, pauza); celý seznam dává pendingActors. Výběr z vyložených karet dělá jen
        // hráč, který Poker zahrál (`playerIdx`).
        case 'BANDIDOS_DISCARD':
        case 'TORNADO_PICK':
        case 'POKER_PICK':
        case 'POKER_TAKE': {
            const r = state.pendingVosRound;
            if (!r) return null;
            const idx = state.phase === 'POKER_TAKE' ? r.playerIdx : (r.waiting || [])[0];
            return idx != null ? { idx, kind: state.phase } : null;
        }
        // Ozbrojení a nebezpeční – rozmístění žetonů nabití ze zásoby (klik na kartu/postavu).
        case 'AD_PLACE':         return state.pendingAdPlace
            ? { idx: state.pendingAdPlace.playerIdx, kind: 'AD_PLACE' } : null;
        // …a předání Bomby po červeném sejmutí (majitel klikne na hráče, komu ji pošle).
        case 'AD_BOMB_PASS':     return state.pendingAdBombPass
            ? { idx: state.pendingAdBombPass.playerIdx, kind: 'AD_BOMB_PASS' } : null;
        // …a okno Stepního běžce: majitel karty rozhoduje, jestli se sejmutí zopakuje.
        case 'AD_REDRAW_OFFER':  return state.pendingAdRedraw
            ? { idx: state.pendingAdRedraw.ownerIdx, kind: 'AD_REDRAW_OFFER' } : null;
        // …a okno Al Preachera: zaplatí 2 ⛁ a lízne si (i mimo svůj tah), nebo ne.
        case 'AD_AL_OFFER':      return state.pendingAdAl
            ? { idx: state.pendingAdAl.playerIdx, kind: 'AD_AL_OFFER' } : null;
        case 'SELECTING_TARGET_CARD': return state.pendingSelection ? { idx: state.pendingSelection.attackerIdx, kind: 'SELECTING_TARGET_CARD' } : null;
        case 'BART_DRAW':        return state.pendingBartDraw ? { idx: state.pendingBartDraw.playerIdx, kind: 'BART_DRAW' } : null;
        // Zlatá horečka – Boty: líznutí za ztracený život (klik na balíček, jako Bart).
        case 'BOOTS_DRAW':       return state.pendingBootsDraw ? { idx: state.pendingBootsDraw.playerIdx, kind: 'BOOTS_DRAW' } : null;
        // Zlatá horečka – Madam Yto: líznutí za zahrané Pivo (klik na balíček, jako Bart).
        case 'YTO_DRAW':         return state.pendingYtoDraw ? { idx: state.pendingYtoDraw.playerIdx, kind: 'YTO_DRAW' } : null;
        case 'EL_GRINGO_STEAL':  return state.pendingElGringoSteal ? { idx: state.pendingElGringoSteal.playerIdx, kind: 'EL_GRINGO_STEAL' } : null;
        case 'SUZY_DRAW':        return state.pendingSuzyDraw ? { idx: state.pendingSuzyDraw.playerIdx, kind: 'SUZY_DRAW' } : null;
        case 'UHYB_DRAW':        return state.pendingUhybDraw ? { idx: state.pendingUhybDraw.playerIdx, kind: 'UHYB_DRAW' } : null;
        // Dodge City – „odhoď další kartu": cíl se volí PŘED zaplacením, pak se čeká
        // jen na výběr ceny (DISCARD_ANOTHER). Následný steal/rvačka běží přes SELECTING_TARGET_CARD.
        case 'DISCARD_ANOTHER':  return state.pendingDiscardAnother ? { idx: state.pendingDiscardAnother.playerIdx, kind: 'DISCARD_ANOTHER' } : null;
        // Dodge City – Vera Custer si na začátku tahu volí, kterou postavu kopíruje.
        case 'VERA_COPY':        return state.pendingVeraCopy ? { idx: state.pendingVeraCopy.playerIdx, kind: 'VERA_COPY' } : null;
        default: return null;
    }
}

// ── pendingActors — VŠICHNI, na koho se právě čeká ───────────────────────────
// Skoro vždycky jeden (= pendingActor). Víc jich je jen při současném výběru z ruky
// v kolečku Údolí stínů (Divoká banda, Tornádo, Poker): kdokoli z `waiting` smí vybrat
// hned. Ptá se tím bot driver (server/bots.js – rozhýbe kteréhokoli čekajícího bota),
// guard (server/guard.js) i klient (kdo svítí jako „něco má dělat").
const _VOS_PARALLEL = ['BANDIDOS_DISCARD', 'TORNADO_PICK', 'POKER_PICK'];
function _legacyPendingActors(state) {
    if (state && _VOS_PARALLEL.includes(state.phase) && state.pendingVosRound) {
        return (state.pendingVosRound.waiting || []).map(idx => ({ idx, kind: state.phase }));
    }
    const pa = _legacyPendingActor(state);
    return pa ? [pa] : [];
}

// ── waitingStatus — krátký český popis, co čekaný hráč právě řeší ─────────────
const _WAIT_LABELS = {
    KEEP_CHOICE:           'vybírá postavu',
    CHARACTER_SELECT:      'vybírá postavu',
    PLAY:                  'na tahu',
    DISCARD:               'odhazuje karty',
    DRAW:                  'líže si karty',
    KIT_CARLSON:           'Kit Carlson – vybírá karty',
    CLAUS_GIVE:            'Claus the Saint – rozděluje karty',
    BLACK_JACK_CHECK:      'Black Jack – druhá karta',
    RESPOND:               'brání se',
    STORE:                 'vybírá v hokynářství',
    BARREL_DRAW:           'kontrola barelu',
    CHECK_DRAW:            'kontrola',
    CHECKING:              'kontrola',
    LUCKY_DUKE:            'Lucky Duke – vybírá kartu',
    DYNAMITE_DAMAGE:       'výbuch dynamitu',
    NOON_DAMAGE:           'Pravé poledne – ztrácí život',
    HANDCUFFS_SUIT:        'Želízka – volí barvu',
    PEYOTE:                'Peyote – hádá barvu',
    RANCH:                 'Ranč – vyměňuje karty',
    BLOOD_BROTHERS:        'Pokrevní bratři – rozdává život',
    ROULETTE_DISCARD:      'Ruská ruleta – odhazuje Vedle!',
    GRINNER_GIVE:          'Youl Grinner – dává kartu',
    VALENTINE_DISCARD:     'Miláček Valentýn – odhazuje ruku',
    NEW_IDENTITY:          'Nová identita – rozmýšlí si postavu',
    GREYGORY_OFFER:        'Greygory Deck – vybírá si postavy',
    DOROTHY_TARGET:        'Zuřivá Doroty – vybírá cíl poručené karty',
    GEAR_TARGET:           'vybírá, komu vybavení pomůže',
    GEAR_MODE:             'vybírá, jak vybavení zahraje',
    DUTCH_DISCARD:         'Dutch Will – odhazuje líznutou kartu',
    SHOTGUN_DISCARD:       'Brokovnice – odhazuje kartu',
    LEMONADE_OFFER:        'Limonádový Jim – rozmýšlí, jestli si za kartu doplní život',
    EVADE_OFFER:           'rozmýšlí, jestli se vyhne',
    SAVE_OFFER:            'Obětavý skok – rozmýšlí, jestli zachrání',
    SAVE_REWARD:           'Obětavý skok – vybírá odměnu',
    BANDIDOS_DISCARD:      'Divoká banda – odhazuje BANG!, nebo 2 karty',
    TORNADO_PICK:          'Tornádo – vybírá karty pro souseda po levici',
    POKER_PICK:            'Poker – vykládá kartu lícem dolů',
    POKER_TAKE:            'Poker – bere si z vyložených karet',
    AD_PLACE:              'rozmisťuje žetony nabití',
    AD_BOMB_PASS:          'Bomba – vybírá, komu ji pošle',
    AD_REDRAW_OFFER:       'Stepní běžec – zopakuje sejmutí?',
    AD_AL_OFFER:           'Al Preacher – lízne si za 2 ⛁?',
    SELECTING_TARGET_CARD: 'vybírá kartu soupeře',
    BART_DRAW:             'Bart Cassidy – líže za zranění',
    BOOTS_DRAW:            'Boty – líže za zranění',
    YTO_DRAW:              'Madam Yto – líže za Pivo',
    EL_GRINGO_STEAL:       'El Gringo – bere kartu',
    SUZY_DRAW:             'Suzy Lafayette – líže si kartu',
    UHYB_DRAW:             'Úhyb – líže si kartu',
    DISCARD_ANOTHER:       'odhazuje další kartu',
    VERA_COPY:             'Vera Custer – kopíruje postavu',
};

// Režimy Láhve a Komplice (Zlatá horečka) – jen pro popisek. Kopie GEAR_MODE_LABEL
// z core/goldRush.js, protože pending.js se načítá i tam, kde goldRush.js není (server
// log, testy) a sám nic nerequiruje.
const _GEAR_MODE_NAMES = {
    PANIC: 'Panika!', BEER: 'Pivo', BANG: 'BANG!',
    STORE: 'Hokynářství', DUEL: 'Duel', CAT_BALOU: 'Cat Balou',
};

// Karta, která útok skutečně spustila. `sourceCard` je TYP efektu (Houfnice se řeší
// jako Kulomet, Nůž/Derringer/Úder jako Bang!) – pro hráče ale musí být vidět reálně
// zahraná karta, proto má přednost `sourceCardName` (doplní ji logic/*).
function _sourceLabel(pr) {
    return pr?.sourceCardName || pr?.sourceCard || null;
}

function _legacyWaitingStatus(state) {
    const pa = _legacyPendingActor(state);
    if (!pa) return null;
    let text = _WAIT_LABELS[pa.kind] || '';
    if (pa.kind === 'RESPOND' && state.pendingResponse?.sourceCard) {
        text = 'brání se proti ' + _sourceLabel(state.pendingResponse);
        // Údolí stínů – Colorado Bill sejmul piky: bránit se vlastně nejde.
        if (state.pendingResponse.vos?.unavoidable) text += ' (nejde zrušit)';
        // Údolí stínů – Dvojitá rána: zásah stojí dva životy.
        if (state.pendingResponse.vos?.aim) text += ' + Dvojitá rána';
        // Údolí stínů – Henry Block: střílí na toho, kdo mu bere kartu (karta počká).
        if (state.pendingResponse.vos?.shot === 'HENRY') text = 'brání se výstřelu Henryho Blocka';
        // Ozbrojení a nebezpeční – zaplacené efekty zbraní (stav bez animace, §2.16).
        if (state.pendingResponse.vos?.adBigFifty) text += ' (Big Fifty – bez schopnosti a karet)';
        if (state.pendingResponse.vos?.adBuntline) text += ' (Buntline – po zrušení odhodí kartu)';
    }
    // Buntline Special odhazuje stejnou fází jako Brokovnice.
    if (pa.kind === 'SHOTGUN_DISCARD' && state.pendingShotgun?.label) {
        text = state.pendingShotgun.label + ' – odhazuje kartu';
    }
    if (pa.kind === 'EVADE_OFFER' && state.pendingEvade?.cardName) {
        text = (state.pendingEvade.abigail ? 'Ms. Abigail – rozmýšlí, jestli ignoruje kartu '
                                           : 'rozmýšlí, jestli se vyhne kartě ') + state.pendingEvade.cardName;
    }
    // Údolí stínů – Obětavý skok: komu zachránce brání ztratit život.
    if (pa.kind === 'SAVE_OFFER') {
        const v = state.players?.[state.pendingSave?.victimIdx];
        if (v) text = `Obětavý skok – rozmýšlí, jestli zachrání hráče ${v.name}`;
    }
    // Sloučená odložená líznutí (Bart Cassidy, Boty, Madam Yto, Úhyb – viz
    // _processSpecialQueue v logic/characters.js) běží jako běžná fáze lízání.
    if (pa.kind === 'DRAW' && state.drawPhaseState?.queuedDraw?.length) {
        const n = state.drawPhaseState.cardsNeeded;
        text = `${state.drawPhaseState.queuedDraw.join(' + ')} – líže ${n} ${n === 1 ? 'kartu' : (n < 5 ? 'karty' : 'karet')}`;
    }
    // Klikaný zásah nese svůj zdroj – dynamit je jen jeden z nich (Údolí stínů: Chřestýš).
    if (pa.kind === 'DYNAMITE_DAMAGE' && state.pendingDynamiteDamage?.source === 'RATTLESNAKE') {
        text = 'Chřestýš – ztrácí život';
    }
    // Ozbrojení a nebezpeční – výbuch Bomby: 2 životy, každý se kliká zvlášť.
    if (pa.kind === 'DYNAMITE_DAMAGE' && state.pendingDynamiteDamage?.source === 'AD_BOMB') {
        const left = state.pendingDynamiteDamage.hitsLeft;
        text = `výbuch Bomby – ztrácí ${left === 1 ? 'život' : left + ' životy'}`;
    }
    // Údolí stínů – Dvojitá rána: zásah za dva životy, každý se kliká zvlášť.
    if (pa.kind === 'DYNAMITE_DAMAGE' && state.pendingDynamiteDamage?.source === 'AIM') {
        const left = state.pendingDynamiteDamage.hitsLeft;
        text = `Dvojitá rána – ztrácí ${left === 1 ? 'život' : left + ' životy'}`;
    }
    // Víc Vulture Samů si dělí karty vyřazeného hráče (viz logic/characters.js).
    if (pa.kind === 'SELECTING_TARGET_CARD' && state.pendingSelection?.isVultureSplit) {
        text = 'Vulture Sam – dělí karty vyřazeného';
    }
    // High Noon – Daltonové: hráč vybírá kartu na VLASTNÍM stole, ne soupeřovu.
    if (pa.kind === 'SELECTING_TARGET_CARD' && state.pendingSelection?.isDaltons) {
        text = 'Daltonové – odhazuje modrou kartu';
    }
    // Ozbrojení a nebezpeční: kolik žetonů ještě rozmisťuje a proč (kopie AD_PLACE_REASON
    // z core/armed.js – pending.js nic nerequiruje).
    if (pa.kind === 'AD_PLACE' && state.pendingAdPlace) {
        const why = { BLUE: 'za modrou kartu', DISCARD: 'za odhozené karty', RELOAD: 'Nabíjení',
                      BASS: 'Bass Greeves', RINGO: 'Red Ringo' }[state.pendingAdPlace.reason];
        text = `rozmisťuje žetony nabití (${state.pendingAdPlace.left})${why ? ' – ' + why : ''}`;
    }
    // Zlatá horečka – Podkova: „odkryj o kartu navíc a vyber výsledek." Jede po TÉŽE
    // fázi jako Lucky Duke (viz startLuckyDukeCheck), takže se popisek řídí tím, čím
    // výběr vznikl – jinak by hráč bez Lucky Duka četl cizí jméno.
    if (pa.kind === 'LUCKY_DUKE' && state.luckyDukeState?.via === 'Podkova') {
        text = 'Podkova – vybírá kartu';
    }
    // Zlatá horečka – Láhev / Komplic zahraná „jako" jiná karta: cíl se vybírá ve stejné
    // fázi jako u Panáku, jen „komu vybavení pomůže" by tu lhalo.
    if (pa.kind === 'GEAR_TARGET' && state.pendingGearTarget?.mode) {
        const pg = state.pendingGearTarget;
        text = `${pg.cardName} jako ${_GEAR_MODE_NAMES[pg.mode] || pg.mode} – vybírá cíl`;
    }
    // …a Wanted se vykládá na CIZÍ stůl, takže „komu pomůže" by lhalo ještě víc.
    if (pa.kind === 'GEAR_TARGET' && state.pendingGearTarget?.card) {
        text = `${state.pendingGearTarget.cardName} – vybírá, na koho ho zahraje`;
    }
    return { idx: pa.idx, kind: pa.kind, text };
}

// Totéž pro KONKRÉTNÍHO hráče: { idx, kind, text }, když se na něj právě čeká (i jako
// na jednoho z víc naráz – pendingActors), jinak null. Klient podle toho rozsvítí
// jantarově všechny, kdo něco mají udělat.
function _legacyWaitingStatusFor(state, idx) {
    if (idx == null) return null;
    const st = _legacyWaitingStatus(state);
    if (st && st.idx === idx) return st;
    if (_legacyPendingActors(state).some(a => a.idx === idx)) {
        return { idx, kind: state.phase, text: _WAIT_LABELS[state.phase] || '' };
    }
    return null;
}

// ── Nové: dotazy nad registrem fází (core/phases.js) ─────────────────────────
// Popis fáze (aktér, štítek, …) drží její descriptor; tady se jen ptá. Staré funkce
// výš (_legacy*) běží do smazání souběžně – zátěžové hry botů porovnávají výsledky.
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
        sourceLabel: _sourceLabel(pr),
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
            detail: `♥ = uhnul jsi (platí jako Vedle!), jinak musíš zahrát Vedle! · ${_sourceLabel(pbc) || 'Bang!'}${from}`,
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
    module.exports = { pendingActor, pendingActors, waitingStatus, waitingStatusFor, safeActionFor, describePendingResponse, describePendingCheck,
                       _legacyPendingActor, _legacyPendingActors, _legacyWaitingStatus, _legacyWaitingStatusFor };
}
