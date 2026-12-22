// core/phases.js — REGISTR FÁZÍ: jeden popis (descriptor) na každou fázi hry.
//
// Fáze je holý string ve `state.phase` ("PLAY", "AD_PLACE"…). Co o ní potřebuje vědět
// zbytek hry – na koho se čeká, jaký štítek svítí, … – se dřív odvozovalo zvlášť
// v každém souboru (switch v pending.js, seznam v guardu, nouzová akce bota…). Tady je
// to na jednom místě: nová fáze = jeden `registerPhase`. Viz GLOSSARY.md.
//
//   registerPhase(name, desc)   zaregistruje fázi (podruhé stejné jméno = chyba)
//   phaseDescriptor(name)       -> desc | null
//   registeredPhases()          -> [name, …]
//   registeredPhaseKinds()      -> [kind, …]   všechna rozhodnutí, na která se může čekat
//
// Descriptor fáze:
//   actor(state)    -> { idx, kind? } | null   AKTÉR – na koho se čeká; `kind` chybí =
//                                              název fáze. null = přechodný stav, na
//                                              nikoho se nečeká (guard propustí, bot čeká).
//   kinds?          ['A', 'B']                 když actor vrací i jiné kindy než název fáze
//   parallel?(state)-> [idx, …] | null         víc aktérů NARÁZ (kolečko voleb Údolí stínů)
//   text            'vybírá postavu'           čekací štítek
//   label?(state, pa) -> string                štítek podle stavu (jinak `text`)
//
// Izomorfní: v prohlížeči <script> PŘED ostatními core/* (zrcadla rozšíření do něj
// registrují), v Node require. Nic nerequiruje.

const _PHASES = new Map();

function registerPhase(name, desc) {
    if (_PHASES.has(name)) throw new Error(`fáze ${name} je zaregistrovaná dvakrát`);
    if (!desc || typeof desc.actor !== 'function') throw new Error(`fáze ${name}: chybí actor(state)`);
    _PHASES.set(name, Object.assign({ name }, desc));
}

function phaseDescriptor(name) {
    return _PHASES.get(name) || null;
}

function registeredPhases() {
    return [..._PHASES.keys()];
}

function registeredPhaseKinds() {
    const out = new Set();
    for (const d of _PHASES.values()) for (const k of (d.kinds || [d.name])) out.add(k);
    return [...out];
}

// Karta, která útok skutečně spustila. `sourceCard` je TYP efektu (Houfnice se řeší
// jako Kulomet, Nůž/Derringer/Úder jako Bang!) – pro hráče ale musí být vidět reálně
// zahraná karta, proto má přednost `sourceCardName` (doplní ji logic/*).
function phaseSourceLabel(pr) {
    return pr?.sourceCardName || pr?.sourceCard || null;
}

// ── Fáze ─────────────────────────────────────────────────────────────────────
// (IIFE: v prohlížeči sdílí <script> globální scope, pomocné `by` nesmí uniknout.)
(function () {
    // Nejčastější tvar: aktér je `state[field][key]`, dokud `state[field]` existuje.
    const by = (field, key = 'playerIdx') => s => s[field] ? { idx: s[field][key] } : null;

    // ── Základní hra ──
    registerPhase('CHARACTER_SELECT', {
        kinds: ['CHARACTER_SELECT', 'KEEP_CHOICE'],
        actor(state) {
            const keep = state.players.findIndex(p => p._awaitingKeepChoice);
            if (keep !== -1) return { idx: keep, kind: 'KEEP_CHOICE' };
            const pick = state.players.findIndex(p => !p.character && p.charChoices && p.charChoices.length);
            return pick === -1 ? null : { idx: pick };
        },
        text: 'vybírá postavu',
    });
    registerPhase('PLAY',    { actor: s => ({ idx: s.currentPlayerIndex }), text: 'na tahu' });
    registerPhase('DISCARD', { actor: s => ({ idx: s.currentPlayerIndex }), text: 'odhazuje karty' });
    registerPhase('DRAW', {
        actor: s => s.drawPhaseState?.active ? { idx: s.drawPhaseState.playerIdx } : null,
        text: 'líže si karty',
        // Sloučená odložená líznutí (Bart Cassidy, Boty, Madam Yto, Úhyb – viz
        // _processSpecialQueue v logic/characters.js) běží jako běžná fáze lízání.
        label(state) {
            if (state.drawPhaseState?.queuedDraw?.length) {
                const n = state.drawPhaseState.cardsNeeded;
                return `${state.drawPhaseState.queuedDraw.join(' + ')} – líže ${n} ${n === 1 ? 'kartu' : (n < 5 ? 'karty' : 'karet')}`;
            }
            return this.text;
        },
    });
    registerPhase('KIT_CARLSON', { actor: s => ({ idx: s.currentPlayerIndex }), text: 'Kit Carlson – vybírá karty' });
    registerPhase('BLACK_JACK_CHECK', {
        actor: s => ({ idx: s.drawPhaseState?.playerIdx ?? s.currentPlayerIndex }),
        text: 'Black Jack – druhá karta',
    });
    registerPhase('RESPOND', {
        actor: s => s.pendingResponse?.active ? { idx: s.pendingResponse.targetIdx } : null,
        text: 'brání se',
        label(state) {
            let text = this.text;
            if (state.pendingResponse?.sourceCard) {
                text = 'brání se proti ' + phaseSourceLabel(state.pendingResponse);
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
            return text;
        },
    });
    registerPhase('STORE',       { actor: s => ({ idx: s.storePickerIndex }), text: 'vybírá v hokynářství' });
    registerPhase('BARREL_DRAW', {
        actor: s => s.pendingBarrelCheck?.active ? { idx: s.pendingBarrelCheck.targetIdx } : null,
        text: 'kontrola barelu',
    });
    registerPhase('CHECK_DRAW', {
        actor: s => s.pendingCheckDraw?.active ? { idx: s.pendingCheckDraw.playerIdx } : null,
        text: 'kontrola',
    });
    registerPhase('CHECKING', { actor: by('currentCheck'), text: 'kontrola' });
    registerPhase('LUCKY_DUKE', {
        actor: s => s.luckyDukeState ? { idx: s.luckyDukeState.checkContext.playerIdx } : null,
        text: 'Lucky Duke – vybírá kartu',
        // Zlatá horečka – Podkova: „odkryj o kartu navíc a vyber výsledek." Jede po TÉŽE
        // fázi jako Lucky Duke (viz startLuckyDukeCheck), takže se popisek řídí tím, čím
        // výběr vznikl – jinak by hráč bez Lucky Duka četl cizí jméno.
        label: state => state.luckyDukeState?.via === 'Podkova' ? 'Podkova – vybírá kartu' : 'Lucky Duke – vybírá kartu',
    });
    registerPhase('DYNAMITE_DAMAGE', {
        actor: by('pendingDynamiteDamage'),
        text: 'výbuch dynamitu',
        // Klikaný zásah nese svůj zdroj – dynamit je jen jeden z nich.
        label(state) {
            const pd = state.pendingDynamiteDamage;
            // Údolí stínů – Chřestýš.
            if (pd?.source === 'RATTLESNAKE') return 'Chřestýš – ztrácí život';
            // Ozbrojení a nebezpeční – výbuch Bomby: 2 životy, každý se kliká zvlášť.
            if (pd?.source === 'AD_BOMB') {
                const left = pd.hitsLeft;
                return `výbuch Bomby – ztrácí ${left === 1 ? 'život' : left + ' životy'}`;
            }
            // Údolí stínů – Dvojitá rána: zásah za dva životy, každý se kliká zvlášť.
            if (pd?.source === 'AIM') {
                const left = pd.hitsLeft;
                return `Dvojitá rána – ztrácí ${left === 1 ? 'život' : left + ' životy'}`;
            }
            return this.text;
        },
    });
    registerPhase('SELECTING_TARGET_CARD', {
        actor: by('pendingSelection', 'attackerIdx'),
        text: 'vybírá kartu soupeře',
        label(state) {
            // High Noon – Daltonové: hráč vybírá kartu na VLASTNÍM stole, ne soupeřovu.
            if (state.pendingSelection?.isDaltons) return 'Daltonové – odhazuje modrou kartu';
            // Víc Vulture Samů si dělí karty vyřazeného hráče (viz logic/characters.js).
            if (state.pendingSelection?.isVultureSplit) return 'Vulture Sam – dělí karty vyřazeného';
            return this.text;
        },
    });
    // Odložená líznutí postav (fronta odložených akcí, logic/characters.js).
    registerPhase('BART_DRAW',       { actor: by('pendingBartDraw'),      text: 'Bart Cassidy – líže za zranění' });
    registerPhase('EL_GRINGO_STEAL', { actor: by('pendingElGringoSteal'), text: 'El Gringo – bere kartu' });
    registerPhase('SUZY_DRAW',       { actor: by('pendingSuzyDraw'),      text: 'Suzy Lafayette – líže si kartu' });
    registerPhase('UHYB_DRAW',       { actor: by('pendingUhybDraw'),      text: 'Úhyb – líže si kartu' });
    // Dodge City – „odhoď další kartu": cíl se volí PŘED zaplacením, pak se čeká
    // jen na výběr ceny (DISCARD_ANOTHER). Následný steal/rvačka běží přes SELECTING_TARGET_CARD.
    registerPhase('DISCARD_ANOTHER', { actor: by('pendingDiscardAnother'), text: 'odhazuje další kartu' });
    // Dodge City – Vera Custer si na začátku tahu volí, kterou postavu kopíruje.
    registerPhase('VERA_COPY',       { actor: by('pendingVeraCopy'),       text: 'Vera Custer – kopíruje postavu' });

    // ── Divoký západ ──
    // Miláček Valentýn: hráč na tahu odhazuje ruku po jedné kartě.
    registerPhase('VALENTINE_DISCARD', { actor: by('pendingValentine'), text: 'Miláček Valentýn – odhazuje ruku' });
    // Youl Grinner: kdo má víc karet než on, dá mu jednu (před lízáním).
    registerPhase('GRINNER_GIVE', {
        actor: s => s.pendingGrinner?.queue?.length ? { idx: s.pendingGrinner.queue[0] } : null,
        text: 'Youl Grinner – dává kartu',
    });
    // Zuřivá Doroty: kartu i poručeného už hráč na tahu jmenoval, teď vybírá CÍL
    // poručené karty (R5) – pořád se čeká na NĚJ, ne na poručeného.
    registerPhase('DOROTHY_TARGET', { actor: by('pendingDorothy'), text: 'Zuřivá Doroty – vybírá cíl poručené karty' });
    // Greygory Deck: nechat si dvojici postav, nebo líznout novou?
    registerPhase('GREYGORY_OFFER', { actor: by('pendingGreygory'), text: 'Greygory Deck – vybírá si postavy' });

    // ── High Noon ── (přesune se do core/highNoon.js)
    registerPhase('NOON_DAMAGE',    { actor: by('pendingNoonDamage'),  text: 'Pravé poledne – ztrácí život' });
    registerPhase('HANDCUFFS_SUIT', { actor: by('pendingHandcuffs'),   text: 'Želízka – volí barvu' });
    registerPhase('NEW_IDENTITY',   { actor: by('pendingNewIdentity'), text: 'Nová identita – rozmýšlí si postavu' });

    // ── A Fistful of Cards ── (přesune se do core/highNoon.js)
    // Claus "The Saint": rozdává po jedné kartě ostatním hráčům.
    registerPhase('CLAUS_GIVE', {
        actor: s => s.clausState ? { idx: s.currentPlayerIndex } : null,
        text: 'Claus the Saint – rozděluje karty',
    });
    registerPhase('PEYOTE',           { actor: by('pendingPeyote'),   text: 'Peyote – hádá barvu' });
    registerPhase('RANCH',            { actor: by('pendingRanch'),    text: 'Ranč – vyměňuje karty' });
    registerPhase('BLOOD_BROTHERS',   { actor: by('pendingBlood'),    text: 'Pokrevní bratři – rozdává život' });
    registerPhase('ROULETTE_DISCARD', { actor: by('pendingRoulette'), text: 'Ruská ruleta – odhazuje Vedle!' });

    // ── Zlatá horečka ── (přesune se do core/goldRush.js)
    // Režimy Láhve a Komplice – jen pro popisek (kopie GEAR_MODE_LABEL, zmizí přesunem).
    const GEAR_MODE_NAMES = {
        PANIC: 'Panika!', BEER: 'Pivo', BANG: 'BANG!',
        STORE: 'Hokynářství', DUEL: 'Duel', CAT_BALOU: 'Cat Balou',
    };
    // Hnědé vybavení s volbou (Panák): kupující vybírá, komu efekt patří.
    registerPhase('GEAR_TARGET', {
        actor: by('pendingGearTarget'),
        text: 'vybírá, komu vybavení pomůže',
        label(state) {
            const pg = state.pendingGearTarget;
            // Wanted se vykládá na CIZÍ stůl, takže „komu pomůže" by lhalo.
            if (pg?.card) return `${pg.cardName} – vybírá, na koho ho zahraje`;
            // Láhev / Komplic zahraná „jako" jiná karta.
            if (pg?.mode) return `${pg.cardName} jako ${GEAR_MODE_NAMES[pg.mode] || pg.mode} – vybírá cíl`;
            return this.text;
        },
    });
    // Josh McCloud si lízl Láhev / Komplice: způsob se volí až teď.
    registerPhase('GEAR_MODE',     { actor: by('pendingGearMode'),     text: 'vybírá, jak vybavení zahraje' });
    // Dutch Will: odhoz jedné z právě líznutých karet (fáze 1).
    registerPhase('DUTCH_DISCARD', { actor: by('pendingDutchDiscard'), text: 'Dutch Will – odhazuje líznutou kartu' });
    registerPhase('BOOTS_DRAW',    { actor: by('pendingBootsDraw'),    text: 'Boty – líže za zranění' });
    registerPhase('YTO_DRAW',      { actor: by('pendingYtoDraw'),      text: 'Madam Yto – líže za Pivo' });

    // ── Údolí stínů ── (přesune se do core/valley.js)
    // Brokovnice: zasažený odhazuje kartu dle své volby. Buntline Special odhazuje stejnou fází.
    registerPhase('SHOTGUN_DISCARD', {
        actor: by('pendingShotgun'),
        text: 'Brokovnice – odhazuje kartu',
        label: state => state.pendingShotgun?.label ? state.pendingShotgun.label + ' – odhazuje kartu' : 'Brokovnice – odhazuje kartu',
    });
    // Limonádový Jim: za cizí Pivo odhodí kartu za +1 život, nebo odmítne.
    registerPhase('LEMONADE_OFFER', { actor: by('pendingLemonade'), text: 'Limonádový Jim – rozmýšlí, jestli si za kartu doplní život' });
    // Okno úniku: cíl karty se rozmýšlí, jestli se vyhne (Útěk / Mick, Ms. Abigail).
    registerPhase('EVADE_OFFER', {
        actor: by('pendingEvade', 'targetIdx'),
        text: 'rozmýšlí, jestli se vyhne',
        label(state) {
            const pe = state.pendingEvade;
            if (!pe?.cardName) return this.text;
            return (pe.abigail ? 'Ms. Abigail – rozmýšlí, jestli ignoruje kartu '
                               : 'rozmýšlí, jestli se vyhne kartě ') + pe.cardName;
        },
    });
    // Okno záchrany: zachránce se rozmýšlí, jestli zahraje Obětavý skok. KDO to je, vidí
    // jen on sám (redactState mu jedinému nechá `saverIdx`) – ostatním vyjde null (R4).
    registerPhase('SAVE_OFFER', {
        actor: s => s.pendingSave && s.pendingSave.saverIdx != null ? { idx: s.pendingSave.saverIdx } : null,
        text: 'Obětavý skok – rozmýšlí, jestli zachrání',
        label(state) {
            const v = state.players?.[state.pendingSave?.victimIdx];
            return v ? `Obětavý skok – rozmýšlí, jestli zachrání hráče ${v.name}` : this.text;
        },
    });
    // …a odměna: zachránce volí 2 karty z ruky zachráněného, nebo z balíčku (veřejné).
    registerPhase('SAVE_REWARD', { actor: by('pendingSaveReward', 'saverIdx'), text: 'Obětavý skok – vybírá odměnu' });
    // Kolečko voleb: Divoká banda (odhoz), Tornádo (karty pro souseda) a Poker (karta lícem
    // dolů) vybírají z ruky VŠICHNI NARÁZ (`pendingVosRound.waiting`) – actor vrací prvního
    // z nich (popisek, log, pauza), celý seznam dává `parallel`.
    const vosRound = {
        actor(s) {
            const idx = s.pendingVosRound ? (s.pendingVosRound.waiting || [])[0] : null;
            return idx != null ? { idx } : null;
        },
        parallel: s => s.pendingVosRound ? (s.pendingVosRound.waiting || []) : null,
    };
    registerPhase('BANDIDOS_DISCARD', Object.assign({ text: 'Divoká banda – odhazuje BANG!, nebo 2 karty' }, vosRound));
    registerPhase('TORNADO_PICK',     Object.assign({ text: 'Tornádo – vybírá karty pro souseda po levici' }, vosRound));
    registerPhase('POKER_PICK',       Object.assign({ text: 'Poker – vykládá kartu lícem dolů' }, vosRound));
    // Výběr z vyložených karet Pokeru dělá jen hráč, který Poker zahrál.
    registerPhase('POKER_TAKE', {
        actor: s => s.pendingVosRound && s.pendingVosRound.playerIdx != null ? { idx: s.pendingVosRound.playerIdx } : null,
        text: 'Poker – bere si z vyložených karet',
    });

    // ── Ozbrojení a nebezpeční ── (přesune se do core/armed.js)
    // Rozmístění žetonů nabití ze zásoby (klik na kartu/postavu): kolik ještě a proč
    // (kopie AD_PLACE_REASON, zmizí přesunem).
    registerPhase('AD_PLACE', {
        actor: by('pendingAdPlace'),
        text: 'rozmisťuje žetony nabití',
        label(state) {
            const pp = state.pendingAdPlace;
            const why = { BLUE: 'za modrou kartu', DISCARD: 'za odhozené karty', RELOAD: 'Nabíjení',
                          BASS: 'Bass Greeves', RINGO: 'Red Ringo' }[pp.reason];
            return `rozmisťuje žetony nabití (${pp.left})${why ? ' – ' + why : ''}`;
        },
    });
    // …a předání Bomby po červeném sejmutí (majitel klikne na hráče, komu ji pošle).
    registerPhase('AD_BOMB_PASS',    { actor: by('pendingAdBombPass'),          text: 'Bomba – vybírá, komu ji pošle' });
    // …a okno Stepního běžce: majitel karty rozhoduje, jestli se sejmutí zopakuje.
    registerPhase('AD_REDRAW_OFFER', { actor: by('pendingAdRedraw', 'ownerIdx'), text: 'Stepní běžec – zopakuje sejmutí?' });
    // …a okno Al Preachera: zaplatí 2 ⛁ a lízne si (i mimo svůj tah), nebo ne.
    registerPhase('AD_AL_OFFER',     { actor: by('pendingAdAl'),                text: 'Al Preacher – lízne si za 2 ⛁?' });
})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { registerPhase, phaseDescriptor, registeredPhases, registeredPhaseKinds, phaseSourceLabel };
}
