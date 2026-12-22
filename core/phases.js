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
//   queueOwned?     true                       FÁZE FRONTY: vzniká jen z fronty odložených
//                                              akcí, takže se jako „přerušená" nepamatuje
//                                              (logic/characters.js, _processSpecialQueue).
//   safeAction?(state, idx) -> { event, payload? } | null
//                                              NOUZOVÁ AKCE: vždy postupující volba, kterou
//                                              bot driver pošle, když se hra jen botů
//                                              zasekne (server/bots.js). Bez ní se čeká.
//
// Kde fáze leží: základní hra a Divoký západ tady, rozšíření s vlastním zrcadlem v core/
// u sebe – High Noon a Fistful v core/highNoon.js, Zlatá horečka v core/goldRush.js,
// Údolí stínů v core/valley.js, Ozbrojení v core/armed.js.
//
// Izomorfní: v prohlížeči <script> PŘED ostatními core/* (zrcadla rozšíření do něj
// registrují), v Node require. Nic nerequiruje. Kdo v Node potřebuje VŠECHNY fáze,
// require-uje core/pending.js (ten natáhne i zrcadla rozšíření).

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

// Nejčastější tvar aktéra: `state[field][key]`, dokud `state[field]` existuje.
// Sdílí ho i zrcadla rozšíření (core/*.js), která do registru zapisují svoje fáze.
function phaseActorBy(field, key = 'playerIdx') {
    return s => s[field] ? { idx: s[field][key] } : null;
}

// ── Fáze ─────────────────────────────────────────────────────────────────────
// (IIFE: v prohlížeči sdílí <script> globální scope, pomocné `by` nesmí uniknout.)
(function () {
    const by = phaseActorBy;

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
    registerPhase('PLAY',    { actor: s => ({ idx: s.currentPlayerIndex }), text: 'na tahu',
                               safeAction: () => ({ event: 'end_turn' }) });
    registerPhase('DISCARD', { actor: s => ({ idx: s.currentPlayerIndex }), text: 'odhazuje karty',
                               safeAction: () => ({ event: 'end_turn' }) });
    registerPhase('DRAW', {
        actor: s => s.drawPhaseState?.active ? { idx: s.drawPhaseState.playerIdx } : null,
        text: 'líže si karty',
        safeAction: () => ({ event: 'draw_card', payload: { source: 'deck', sourceIdx: null } }),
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
        safeAction: (s, idx) => ({ event: 'respond_to_card', payload: { playerIdx: idx, cardIndex: null } }),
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
        safeAction: () => ({ event: 'take_dynamite_hit' }),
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
            // Velká vlaková loupež – Cirkusácký vagon: odhazuje vlastní kartu ve hře.
            if (state.pendingSelection?.isGtrCircus) return 'Cirkusácký vagon – odhazuje kartu ve hře';
            return this.text;
        },
    });
    // Odložená líznutí postav (fronta odložených akcí, logic/characters.js).
    registerPhase('BART_DRAW',       { actor: by('pendingBartDraw'),      text: 'Bart Cassidy – líže za zranění', queueOwned: true });
    registerPhase('EL_GRINGO_STEAL', { actor: by('pendingElGringoSteal'), text: 'El Gringo – bere kartu',         queueOwned: true });
    registerPhase('SUZY_DRAW',       { actor: by('pendingSuzyDraw'),      text: 'Suzy Lafayette – líže si kartu', queueOwned: true });
    // (`label` = čím se líže, když to není Úhyb – Pokladna z Velké vlakové loupeže.)
    registerPhase('UHYB_DRAW',       { actor: by('pendingUhybDraw'),      text: 'Úhyb – líže si kartu',           queueOwned: true,
        label(state) { const l = state.pendingUhybDraw && state.pendingUhybDraw.label; return l ? `${l} – líže si kartu` : this.text; } });
    // Dodge City – „odhoď další kartu": cíl se volí PŘED zaplacením, pak se čeká
    // jen na výběr ceny (DISCARD_ANOTHER). Následný steal/rvačka běží přes SELECTING_TARGET_CARD.
    registerPhase('DISCARD_ANOTHER', { actor: by('pendingDiscardAnother'), text: 'odhazuje další kartu' });
    // Dodge City – Vera Custer si na začátku tahu volí, kterou postavu kopíruje.
    registerPhase('VERA_COPY',       { actor: by('pendingVeraCopy'),       text: 'Vera Custer – kopíruje postavu' });

    // ── Divoký západ ──
    // Miláček Valentýn: hráč na tahu odhazuje ruku po jedné kartě.
    // Nouzově odhodí celou ruku – začne se první kartou.
    registerPhase('VALENTINE_DISCARD', {
        actor: by('pendingValentine'),
        text: 'Miláček Valentýn – odhazuje ruku',
        safeAction(s, idx) {
            const c = s.players[idx]?.hand?.[0];
            return c ? { event: 'valentine_discard', payload: { cardId: c.id } } : null;
        },
    });
    // Youl Grinner: kdo má víc karet než on, dá mu jednu (před lízáním).
    registerPhase('GRINNER_GIVE', {
        actor: s => s.pendingGrinner?.queue?.length ? { idx: s.pendingGrinner.queue[0] } : null,
        text: 'Youl Grinner – dává kartu',
        // Dát kartu je povinné – nouzově se dá ta první v ruce.
        safeAction(s, idx) {
            const c = s.players[idx]?.hand?.[0];
            return c ? { event: 'grinner_give', payload: { cardId: c.id } } : null;
        },
    });
    // Zuřivá Doroty: kartu i poručeného už hráč na tahu jmenoval, teď vybírá CÍL
    // poručené karty (R5) – pořád se čeká na NĚJ, ne na poručeného.
    registerPhase('DOROTHY_TARGET', { actor: by('pendingDorothy'), text: 'Zuřivá Doroty – vybírá cíl poručené karty' });
    // Greygory Deck: nechat si dvojici postav, nebo líznout novou?
    registerPhase('GREYGORY_OFFER', { actor: by('pendingGreygory'), text: 'Greygory Deck – vybírá si postavy' });

})();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { registerPhase, phaseDescriptor, registeredPhases, registeredPhaseKinds, phaseSourceLabel, phaseActorBy };
}
