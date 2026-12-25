// Čisté pravidlo: smí hráč `me` právě teď zahrát danou kartu z ruky?
// Návratová hodnota:
//   true  = hratelná, false = nehratelná, null = neinteraktivní (placeholder / není můj tah).
// BEZ závislosti na Phaseru/DOM. `me` se předává explicitně (ve spectator módu to NENÍ
// state.players[myIndex], proto se neodvozuje uvnitř). Izomorfní: prohlížeč globál, Node require.

if (typeof require === 'function') {
    if (typeof computeDistance === 'undefined' || typeof computeCanHit === 'undefined' || typeof bangEffectReach === 'undefined' || typeof effectiveCharacter === 'undefined') {
        const __d = require('./distance.js');
        if (typeof computeDistance === 'undefined') globalThis.computeDistance = __d.computeDistance;
        if (typeof computeCanHit === 'undefined') globalThis.computeCanHit = __d.computeCanHit;
        if (typeof bangEffectReach === 'undefined') globalThis.bangEffectReach = __d.bangEffectReach;
        if (typeof effectiveCharacter === 'undefined') globalThis.effectiveCharacter = __d.effectiveCharacter;
    }
    // Samostatný guard: `hasAbility`/`abilitiesOf` (Greygory Deck – Divoký západ) je nový
    // trychtýř dotazů „umí X?"; blok výš hlídaný effectiveCharacter by ho mohl minout.
    if (typeof hasAbility === 'undefined') {
        const __ab = require('./distance.js');
        globalThis.hasAbility = __ab.hasAbility;
        globalThis.abilitiesOf = __ab.abilitiesOf;
    }
    // Samostatný guard: kdo načte distance.js dřív (botPolicy), doplní si jen část globálů.
    if (typeof isInPlay === 'undefined') {
        globalThis.isInPlay = require('./distance.js').isInPlay;
    }
    // Stínoví pistolníci: „smí se léčit?" (stín ne) – samostatný guard, přibyl později.
    if (typeof canHeal === 'undefined') {
        globalThis.canHeal = require('./distance.js').canHeal;
    }
    if (typeof inPlayCount === 'undefined') {
        globalThis.inPlayCount = require('./distance.js').inPlayCount;
    }
    // Údolí stínů – karta Duch (samostatný guard, přibyl později).
    if (typeof isVosGhost === 'undefined') {
        const __vg = require('./distance.js');
        globalThis.isVosGhost = __vg.isVosGhost;
        globalThis.staysInPlay = __vg.staysInPlay;
        globalThis.hasDuchCard = __vg.hasDuchCard;
    }
    if (typeof isResponseTurn === 'undefined') {
        const __ph = require('./phaseInfo.js');
        globalThis.isResponseTurn = __ph.isResponseTurn;
        globalThis.isPlayTurn = __ph.isPlayTurn;
    }
    if (typeof bangLimitFor === 'undefined') {
        const __hn = require('./highNoon.js');
        globalThis.bangLimitFor = __hn.bangLimitFor;
        globalThis.bangBlockedFor = __hn.bangBlockedFor;
        globalThis.beerBlockedFor = __hn.beerBlockedFor;
    }
    // Samostatný guard: kdo načte highNoon.js dřív (botPolicy), doplní si jen část
    // globálů – bez tohohle by tady suitBlockedFor chyběl.
    if (typeof suitBlockedFor === 'undefined') {
        globalThis.suitBlockedFor = require('./highNoon.js').suitBlockedFor;
    }
    // Barva, která u karty PLATÍ (Požehnání/Prokletí) – potřebuje ji lawHandcuffsSuit.
    if (typeof effSuit === 'undefined') {
        globalThis.effSuit = require('./highNoon.js').effSuit;
    }
    // A Fistful of Cards – Laso a Soudce (stejný důvod pro samostatné guardy).
    if (typeof boardDeadFor === 'undefined') {
        globalThis.boardDeadFor = require('./highNoon.js').boardDeadFor;
    }
    if (typeof judgeBlocksFor === 'undefined') {
        globalThis.judgeBlocksFor = require('./highNoon.js').judgeBlocksFor;
    }
    // Právo západu (viz lawForcedCard níž) se ptá na aktivní událost i na to,
    // jakou akci karta spouští – cardRules.js na nikoho nesahá, cyklus nevzniká.
    if (typeof eventActive === 'undefined') {
        globalThis.eventActive = require('./highNoon.js').eventActive;
    }
    if (typeof getActionForCard === 'undefined') {
        globalThis.getActionForCard = require('./cardRules.js').getActionForCard;
    }
    if (typeof GTR_BLUE_TYPES === 'undefined') {
        globalThis.GTR_BLUE_TYPES = require('./cardRules.js').GTR_BLUE_TYPES;
    }
    // Ozbrojení a nebezpeční – smí se Nebezpečná karta vyložit (3 žetony v zásobě)?
    // armed.js si playability.js (Právo západu) bere až při volání, cyklus při načtení nevzniká.
    if (typeof adArmOk === 'undefined') {
        globalThis.adArmOk = require('./armed.js').adArmOk;
    }
    if (typeof adCrateReady === 'undefined') {
        globalThis.adCrateReady = require('./armed.js').adCrateReady;
    }
    if (typeof gtrMissOptions === 'undefined') {
        globalThis.gtrMissOptions = (...a) => require('./trainRobbery.js').gtrMissOptions(...a);
    }
    if (typeof adReloadOk === 'undefined') {
        globalThis.adReloadOk = require('./armed.js').adReloadOk;
    }
    if (typeof adBandolierExtra === 'undefined') {
        globalThis.adBandolierExtra = require('./armed.js').adBandolierExtra;
    }
    if (typeof adDorothyOk === 'undefined') {
        globalThis.adDorothyOk = require('./armed.js').adDorothyOk;
    }
    // Fáze A3: Šíp, Squaw, Rez – hratelné, jen když je na koho / od koho.
    if (typeof adArrowTargets === 'undefined') {
        const __ad3 = require('./armed.js');
        globalThis.adArrowTargets = __ad3.adArrowTargets;
        globalThis.adBoardTargets = __ad3.adBoardTargets;
        globalThis.adRustOk = __ad3.adRustOk;
    }
    // Fáze A4: Bomba – hratelná, jen když je na koho (a v zásobě jsou 3 žetony).
    if (typeof adBombTargets === 'undefined') {
        globalThis.adBombTargets = require('./armed.js').adBombTargets;
    }
    // Údolí stínů – které druhy karet smí Zuřivá Doroty poručit (plán §2.17).
    if (typeof vosDorothyOk === 'undefined') {
        globalThis.vosDorothyOk = require('./valley.js').vosDorothyOk;
    }
    // Údolí stínů (F1) – Lemat a karty vykládané před libovolného hráče.
    if (typeof lematActive === 'undefined') {
        const __vos = require('./valley.js');
        globalThis.lematActive = __vos.lematActive;
        globalThis.vosPlaceTargetOk = __vos.vosPlaceTargetOk;
        globalThis.VOS_PLACE_TYPES = __vos.VOS_PLACE_TYPES;
    }
    // Údolí stínů (F2) – Colorado Bill: pikový BANG! nejde zrušit.
    if (typeof vosUnavoidable === 'undefined') {
        globalThis.vosUnavoidable = require('./valley.js').vosUnavoidable;
    }
    // Údolí stínů (F3) – Roztříštěná kulka (cíle) a zapnuté rozšíření (Dvojitá rána).
    if (typeof fanningTargets === 'undefined') {
        const __vos3 = require('./valley.js');
        globalThis.fanningTargets = __vos3.fanningTargets;
        globalThis.vosOn = __vos3.vosOn;
    }
    // Údolí stínů (F6) – Útěk: odpověď na bang-efekt a okno úniku.
    if (typeof escapeRespondOk === 'undefined') {
        const __vos6 = require('./valley.js');
        globalThis.escapeRespondOk = __vos6.escapeRespondOk;
        globalThis.evadeOptions = __vos6.evadeOptions;
    }
    // Velká vlaková loupež – ochranné vagony (Soukromý, Vězeňský).
    // (Celé zrcadlo naráz – hrací karty V5 se ptají i na Dragoon, Revolver s nožem…)
    {
        const __gtr = require('./trainRobbery.js');
        Object.keys(__gtr).forEach(k => { if (typeof globalThis[k] === 'undefined') globalThis[k] = __gtr[k]; });
    }
}

// Údolí stínů – Opětovná palba: „Počítá se jako karta VEDLE!." Je to tedy KARTA Vedle!
// všude, kde se na kartu Vedle! ptá pravidlo: obrana, Calamity Janet ji smí zahrát jako
// BANG! (dV 2427678), Big Spencer ji hrát nesmí, Lemat z ní BANG! neudělá a Ruská ruleta
// ji bere jako odhoz. Výstřel zpět přidá jen obrana (logic/response.js).
function isMissedCard(card) {
    return !!card && (card.type === "Vedle!" || card.type === "Opětovná palba");
}

// ── Co se počítá za kartu Bang! a co za kartu Vedle! ────────────────────────
// Jediný zdroj pravdy pro server (playBang, handleResponse, _rouletteValidCard,
// _sniperValidCard), klienta (cardPlayability, decideCardClick, zvýraznění cílů)
// i bota. Slévají se tu tři pravidla, která se dřív ručně držela v souladu na deseti
// místech – a přesně kvůli tomu existuje invariant „bot se nikdy nezasekne":
//   • Calamity Janet – Bang! a Vedle! jsou pro ni zaměnitelné,
//   • Elena Fuente   – jako Vedle! jí poslouží libovolná karta z ruky,
//   • Zúčtování (Divoký západ) – KAŽDÁ karta smí jít jako Bang!, každá karta Bang!
//     navíc i jako Vedle!. Obě věty na kartě jsou POVOLUJÍCÍ (R1): Bang! zůstává
//     kartou Bang! a Pivo se pořád smí vypít, jen k tomu přibude druhá možnost.
//
// Pozor: „jako karta Bang!" NENÍ totéž co bang-EFEKT (Úder, Springfield, zelené karty).
// Ty mají vlastní typ, do limitu 1× Bang!/tah se nepočítají a ptá se na ně card.bangEffect.
// Barvu si karta nese svou (Apache Kid, Barel, Jourdonnais fungují normálně) a Želízka
// (High Noon) se ptají na SKUTEČNOU kartu, ne na to, čím se tváří – proto tady nejsou.
function playsAsBang(state, me, card) {
    if (!card || card._placeholder) return false;
    if (card.type === "Bang!") return true;
    if (hasAbility(me, "Calamity Janet") && isMissedCard(card)) return true;
    if (eventActive(state, 'ZUCTOVANI')) return true;      // Zúčtování: každá karta
    return false;
}

// Divoký západ – Big Spencer: „nemůže hrát karty Vedle!". Zákaz míří na KARTU Vedle!,
// ne na roli, ve které se hraje: Barel i Jourdonnais fungují (FAQ Q07, nejsou to karty),
// zelené Vedle! ze stolu (Železný plát / Sombrero / Bible) mají vlastní typ, Úhyb je jiná
// karta a pod Zúčtováním smí Big Spencer hrát jako Vedle! kartu BANG! (R9). Odhodit
// kartu Vedle! (Ruská ruleta) smí – odhoz není zahrání, viz rouletteDiscardable.
function bigSpencerBlocked(me, card) {
    return hasAbility(me, "Big Spencer") && isMissedCard(card);
}

function playsAsMissed(state, me, card) {
    if (!card || card._placeholder) return false;
    if (bigSpencerBlocked(me, card)) return false;
    // Ozbrojení a nebezpeční – Skrč se!: účinkuje jako Vedle!, kartou Vedle! ale není
    // (R12) – Big Spencer ji smí, Calamity Janet ji jako BANG! nezahraje.
    if (isMissedCard(card) || card.type === "Úhyb" || card.type === "Skrč se!") return true;
    // Velká vlaková loupež – Kaktus a K zemi!: „Vedle!" s efektem navíc. Kartami Vedle!
    // nejsou (stanice Vedle!, Calamity Janet, Big Spencer – stejně jako Úhyb).
    if (card.type === "Kaktus" || card.type === "K zemi!") return true;
    if (hasAbility(me, "Elena Fuente")) return true;
    if (card.type === "Bang!") {
        return hasAbility(me, "Calamity Janet") || eventActive(state, 'ZUCTOVANI');
    }
    return false;
}

// High Noon – Kazatel: ve svém tahu nesmí hráč zahrát KARTU Bang! – ani jako reakci
// v duelu (FAQ H2). Zákaz míří na KARTU, ne na roli, ve které se hraje: Calamity Janet
// pod něj spadá i se svým Vedle! (FAQ H5, karta se jí na Bang! doslova mění) – a pod
// Zúčtováním (Divoký západ) i libovolná karta, protože tou se jako Bang! zahrát dá taky.
// Vlastní akce karet tím dotčené nejsou: preacherBlocks se ptá jen tam, kde se STŘÍLÍ
// (větev pro Bang! v nativePlayInTurn, showdownBangOk, Odstřelovač, Odražená střela
// a obrana v duelu), takže Pivo se pod Kazatelem vypít pořád dá.
// Bez `card` odpovídá na obecné „platí teď Kazatel?".
function preacherBlocks(state, me, myIndex, card) {
    if (!bangBlockedFor(state, myIndex)) return false;
    if (!card) return true;
    if (card.type === "Bang!") return true;
    if (hasAbility(me, "Calamity Janet") && isMissedCard(card)) return true;
    // Zúčtování (Divoký západ): kartou Bang! je KAŽDÁ karta, kterou se hráč rozhodne
    // jako Bang! zahrát, takže Kazatel pod ním výstřel zakazuje úplně (bug 36).
    return eventActive(state, 'ZUCTOVANI');
}

// Divoký západ – Zúčtování: smí hráč TOUHLE kartou právě teď vystřelit, i když to karta
// Bang! sama o sobě není? Vlastní akci karty to nepřebíjí (proto se ptá jen na karty,
// které kartami Bang! nejsou) – v UI je to přepínač, ne náhrada. Podmínky výstřelu
// zůstávají všechny: Kazatel, limit 1× Bang!/tah (Zúčtování z něj pumpu nedělá),
// Odražená střela i Odstřelovač jako náhradní využití vyčerpaného limitu.
function showdownBangOk(state, me, myIndex, card) {
    if (!eventActive(state, 'ZUCTOVANI')) return false;
    if (!card || card._placeholder) return false;
    if (!isPlayTurn(state, myIndex)) return false;
    if (card.type === "Bang!") return false;                                  // řeší větev pro pravý Bang!
    if (hasAbility(me, "Calamity Janet") && isMissedCard(card)) return false;
    if (card.bangEffect && !card.green) return false;                         // Úder a spol. míří samy
    // Velká vlaková loupež – Revolver s nožem se míří sám a playBang ho vždy předá vlastní
    // cestě (_gtrPlayKnife, cíl gtrKnifeTargetOk). „Jako BANG!" by ho pustil i bez cíle
    // v dostřelu – Právo západu ho pak vynutilo jako výstřel na sebe, který server
    // odmítá, a hra se zasekla (soak V8, seed 2501). Stejně ho vyřazuje _adBandCardOk.
    if (card.effect === 'GTR_KNIFE_REVOLVER') return false;
    if (preacherBlocks(state, me, myIndex, card)) return false;               // Kazatel (High Noon)
    // Fistful – Právo západu: obyčejný výstřel čerpá limit karet Bang!, takže jím jde
    // vynucenou kartu „vypnout" (s Přestřelkou dvěma cizími kartami zahranými jako Bang!
    // a povinnost je pryč). Karta sama o sobě kartou Bang! není, takže to _lawCountsBang
    // nepozná – musí se to říct výslovně (asBang).
    if (bangLimitFree(state, me) &&
        !lawLocksOther(state, me, myIndex, card, { asBang: true })) return true;
    return ricochetAvailable(state, me, myIndex) || sniperOffer(state, me, myIndex, card);
}

// Údolí stínů – Lemat: „Ve svém tahu můžeš použít libovolnou kartu (kromě VEDLE!) z ruky
// jako BANG!." Stejně jako u Zúčtování si karta svou vlastní akci ponechává a výstřel se
// přepíná tlačítkem. Rozdíl: karta se tím STÁVÁ kartou BANG! (R5) – počítá se do limitu
// (Willy the Kid smí víckrát, Dynamite Box), spouští Odměnu i Brokovnici a Kazatel ji
// zakazuje. Jen „ve svém tahu" a jen při střelbě – v duelu ani proti Indiánům ne (dV).
// „Kromě VEDLE!" = karta Vedle! (Calamity Janet ji smí jako BANG! zahrát i bez Lematu)
// a Opětovná palba, která se jako karta Vedle! počítá (isMissedCard).
function lematBangOk(state, me, myIndex, card) {
    if (!lematActive(state, me)) return false;
    if (!card || card._placeholder) return false;
    if (!isPlayTurn(state, myIndex)) return false;
    if (card.type === "Bang!" || isMissedCard(card)) return false;
    if (card.bangEffect && !card.green) return false;                         // Úder a spol. míří samy
    if (card.effect === 'GTR_KNIFE_REVOLVER') return false;                   // míří se sám (viz showdownBangOk)
    if (preacherBlocks(state, me, myIndex, null)) return false;               // Kazatel – každá karta BANG!
    return bangLimitFree(state, me) &&
        !lawLocksOther(state, me, myIndex, card, { asBang: true });
}

// Smí se TOUHLE kartou vystřelit, i když to karta BANG! sama o sobě není? Zúčtování
// (Divoký západ) nebo Lemat (Údolí stínů) – obojí je přepínač „ZAHRÁT JAKO BANG!".
// Klient (tlačítko), bot i cardPlayability se ptají tímhle; server v playBang taky.
function altBangOk(state, me, myIndex, card) {
    return showdownBangOk(state, me, myIndex, card) || lematBangOk(state, me, myIndex, card);
}

// Údolí stínů (R5): je tohle zahrání KARTOU BANG!? Pravá karta BANG!, Calamity Janet,
// Zúčtování a Lemat ano; bang-EFEKT (Úder, Tomahawk, Springfield…), Kulomet ani výstřel
// bez karty ne. Ptá se na to Odměna, Brokovnice (a později Colorado Bill a Dvojitá rána),
// a to V OKAMŽIKU ZAHRÁNÍ – útok si výsledek nese až do zásahu (`pendingResponse.vos`),
// protože karta už tou dobou leží v odhozu. Volá se před započtením do limitu.
function isBangCardPlay(state, me, myIndex, card) {
    if (!card || card._placeholder || card.bangEffect) return false;
    return playsAsBang(state, me, card) || lematBangOk(state, me, myIndex, card);
}

// Údolí stínů – Dvojitá rána: „Tuto kartu zahraješ společně s kartou BANG!. Je-li
// napadený hráč zasažen, ztrácí dva životy." Smí jít k TÉHLE kartě? Jen ke KARTĚ BANG!
// (R5 – pravá, Calamity, Zúčtování, Lemat), ne k bang-efektu, a jen ve vlastním tahu.
// Dvojitá rána se hraje z ruky, takže na ni platí i Želízka (High Noon). Ptá se server
// (playBang s aimCardId), klient (přepínač u vybrané karty) i bot.
function aimOk(state, me, myIndex, card, aim) {
    if (!vosOn(state) || !aim || aim._placeholder || aim.type !== "Dvojitá rána") return false;
    if (!card || card._placeholder || card.id === aim.id) return false;
    if (!isPlayTurn(state, myIndex)) return false;
    if (suitBlockedFor(state, myIndex, aim)) return false;
    // Fistful – Právo západu: Dvojitá rána odchází z ruky navíc (jako cena).
    if (lawProtectedCard(state, me, myIndex, aim)) return false;
    if (lawLocksOther(state, me, myIndex, card, { asBang: true, discards: 1 })) return false;
    return isBangCardPlay(state, me, myIndex, card);
}

// Kterou Dvojitou ránu z ruky jde přidat k téhle kartě? (null = žádnou)
function aimCardFor(state, me, myIndex, card) {
    return (me?.hand || []).find(c => c && c.type === "Dvojitá rána" &&
        aimOk(state, me, myIndex, card, c)) || null;
}

// Klient hraje Dvojitou ránu JAKO KARTU (bug U): vybere se první a k ní se klikne karta
// BANG!, se kterou poletí. Smí TAHLE karta s TOUHLE Dvojitou ranou vystřelit hned teď na
// postavu? Nad aimOk („je to karta BANG!") přidává to, co jinak hlídá až výběr karty
// k výstřelu: Želízka u karty BANG!, Kazatel a volný limit karet BANG! – playBang totéž
// odmítne. Výjimky na vyčerpaný limit (Odražená střela, Odstřelovač) tu nejsou: první
// míří na kartu, ne na hráče, druhý se platí druhou kartou BANG! – s Dvojitou ranou nejde ani jedno.
function aimPartnerOk(state, me, myIndex, card, aim) {
    if (!aimOk(state, me, myIndex, card, aim)) return false;
    if (suitBlockedFor(state, myIndex, card)) return false;
    if (preacherBlocks(state, me, myIndex, card)) return false;
    return bangLimitFree(state, me);
}

// Se kterými kartami z ruky jde Dvojitá rána `aim` zahrát? (prázdné = vybrat ji nejde)
function aimPartners(state, me, myIndex, aim) {
    return (me?.hand || []).filter(c => c && aimPartnerOk(state, me, myIndex, c, aim));
}

// Údolí stínů – Roztříštěná kulka: smí se teď zahrát? „Účinkuje jako BANG! na dostřel"
// a podle Dynamite Boxu „nesmíte už ve stejném tahu zahrát svou standardní 1 kartu BANG!
// (a naopak)" – čerpá tedy limit karet BANG!, i když kartou BANG! NENÍ (žádná Odměna,
// Colorado, Brokovnice ani Slab; Kazatel ji nezakazuje). Cíl se volí přes fanningTargets
// (core/valley.js). Želízka a Soudce řeší cardPlayability, tady jen to, co je její.
function fanningOk(state, me, myIndex, card) {
    if (!card || card._placeholder || card.type !== "Roztříštěná kulka") return false;
    if (!isPlayTurn(state, myIndex)) return false;
    if (!bangLimitFree(state, me)) return false;
    if (lawLocksOther(state, me, myIndex, card, { asBang: true })) return false;
    return fanningTargets(state, myIndex).length > 0;
}

// Smí se karta zahrát ve své VLASTNÍ roli (Bang! střílí, Pivo léčí, modrá jde na stůl)?
// Vytažené z cardPlayability kvůli Zúčtování (Divoký západ): pod ním je hratelná i karta,
// jejíž vlastní akce zrovna nedává smysl (Vedle! ve svém tahu, druhá zelená téhož jména) –
// zahrát ji ale jde JEN jako Bang!. Kdo chce nabídnout vlastní akci karty (klient přes
// getActionForCard, bot přes decidePlay), musí se proto ptát tímhle predikátem, jinak by
// poslal akci, kterou server mlčky odmítne.
// POZOR: je to DOPLNĚK cardPlayability, ne náhrada – zákazy platné pro celý tah
// (Právo západu, Soudce, Želízka) zůstávají v ní.
function nativePlayInTurn(state, me, myIndex, card) {
    // Karta s bang-efektem (Úder, …) mimo zelené: nepočítá se do limitu Bang!.
    // Vystřelit lze i sám na sebe (pravidla to umožňují), takže je hratelná vždy –
    // i když není v dostřelu žádný soupeř (na sebe se klikne přes vlastní postavu).
    if (card.bangEffect && !card.green) {
        return true;
    }
    if (card.type === "Bang!" || (hasAbility(me, "Calamity Janet") && isMissedCard(card))) {
        // (Zúčtování sem NEpatří – karta, která je Bang! jen „jako by", si svou vlastní
        //  akci ponechává; tu možnost přidává navrch showdownBangOk v cardPlayability.)
        if (preacherBlocks(state, me, myIndex, card)) return false;   // Kazatel (High Noon)
        if (bangLimitFree(state, me)) return true;
        // Fistful – Odražená střela ani Odstřelovač se do limitu 1× Bang!/tah NEpočítají
        // (FAQ Q07/Q09): i s vyčerpaným limitem je karta hratelná, jen s ní pak nejde
        // klasicky vystřelit na postavu (klient podle bangAtPlayerOk zhasne postavy) –
        // zbývá střela na vyloženou kartu nebo zaplacení Odstřelovače.
        return ricochetAvailable(state, me, myIndex) || sniperOffer(state, me, myIndex, card);
    }
    if (card.type === "Úhyb") return false; // Úhyb jen jako reakce (mimo tah), ne ve svém tahu
    if (card.type === "Skrč se!") return false; // Ozbrojení – Skrč se! taky jen jako reakce
    // Velká vlaková loupež – Kaktus a K zemi! jsou Vedle! (jen jako reakce).
    if (card.type === "Kaktus" || card.type === "K zemi!") return false;
    // Revolver s nožem: do limitu karet BANG! se počítá, kartou BANG! ale není (R13) –
    // Kazatel ho nezakazuje. Cíl v dostřelu (gtrKnifeTargetOk – tentýž dotaz má server).
    // Pytel peněz: na vrchu odhozu kopírovatelná hnědá karta (gtrBagOk).
    if (card.type === "Pytel peněz") return gtrBagOk(state, me, myIndex);
    // Výhybka: hratelná, když existuje aspoň jedna platná výměna.
    if (card.type === "Výhybka") return gtrSwitchPairs(state, myIndex).length > 0;
    // Vlaková loupež: totéž (limit, kartou BANG! není), cíl kdokoli jiný ve hře.
    if (card.type === "Vlaková loupež") {
        return bangLimitFree(state, me) && (state.players || []).some((p, i) => gtrRobberyTargetOk(state, myIndex, i));
    }
    if (card.type === "Revolver s nožem") {
        return bangLimitFree(state, me) && (state.players || []).some((p, i) => gtrKnifeTargetOk(state, myIndex, i));
    }
    // Údolí stínů – Útěk se hraje jen jako reakce (okno úniku, obrana proti bang-efektu).
    if (card.type === "Útěk") return false;
    // …a Obětavý skok taky – „lze zahrát pouze mimo tvůj tah" (okno záchrany, F8).
    if (card.type === "Obětavý skok") return false;
    // Zelené karty se vykládají na stůl; nelze mít 2 stejného jména (D7).
    if (card.green) return !(me.board || []).some(c => c.name === card.name);
    // Dodge City „odhoď další kartu": potřebuje aspoň 1 další kartu k odhození +
    // pro cílené efekty musí existovat smysluplný cíl (jinak by se nic nestalo).
    if (card.discardExtra) {
        // Musí zbýt ČÍM zaplatit. Vynucená karta (Právo západu) se počítat nesmí –
        // zaplatit se jí nedá (lawProtectedCard), takže by hráč skončil ve fázi
        // DISCARD_ANOTHER, ze které vede jen „zrušit" (a bot by se v ní zacyklil).
        if (!(me.hand || []).some(c => c && !c._placeholder && c.id !== card.id &&
            !lawProtectedCard(state, me, myIndex, c))) return false;
        // Léčit lze každého VE HŘE – duch (Město duchů, High Noon) v ní na svůj tah je,
        // takže i jeho (isInPlay, ne health > 0).
        if (card.discardExtra === 'heal_self_2') return canHeal(me);
        if (card.discardExtra === 'heal_any') return state.players.some(p => canHeal(p));
        if (card.discardExtra === 'bang_any') return state.players.some((p, idx) => idx !== myIndex && p.health > 0);
        // Krást a odhazovat jde i Duchovi (Údolí stínů) – ve hře je (isInPlay). Střílet
        // na něj ne (bang_any výš): život ztratit nemůže.
        if (card.discardExtra === 'steal_any') return state.players.some((p, idx) =>
            idx !== myIndex && isInPlay(p) && (p.hand.length > 0 || (p.weapon && p.weapon.id !== -1) || (p.board || []).length > 0))
            || (me.weapon && me.weapon.id !== -1) || (me.board || []).length > 0;
        if (card.discardExtra === 'brawl') return state.players.some((p, idx) =>
            idx !== myIndex && isInPlay(p) && (p.hand.length > 0 || (p.weapon && p.weapon.id !== -1) || (p.board || []).length > 0));
        return true;
    }
    if (isMissedCard(card)) return false;   // Calamity Janet řeší větev výš, Zúčtování showdownBangOk
    // Údolí stínů – Dvojitá rána se sama nehraje, jen SPOLU s kartou BANG! (aimOk). Klient
    // ji vybírá jako první a k ní pak kartu BANG! (aimPartners) – to je ale tok výběru,
    // zahrání pořád jde přes kartu BANG! (playBang s aimCardId).
    if (card.type === "Dvojitá rána") return false;
    // Údolí stínů – Roztříštěná kulka: vlastní akce se dvěma cíli (fanningOk).
    if (card.type === "Roztříštěná kulka") return fanningOk(state, me, myIndex, card);
    if (card.type === "Vězení") {
        return state.players.some((p, idx) => idx !== myIndex && isInPlay(p) && p.role !== "Sheriff" && !(p.board||[]).some(c => c.type === "Vězení"));
    }
    if (card.type === "Panika!") {
        // Panika! potřebuje cíl do vzdálenosti 1 s alespoň jednou kartou
        // Cílem může být i sám hráč (vlastní zbraň nebo modrá karta na stole)
        const canTargetSelf = (me.weapon && me.weapon.id !== -1) ||
                             (me.board && me.board.length > 0);
        const canTargetOther = state.players.some((p, idx) =>
            idx !== myIndex && isInPlay(p) &&
            computeDistance(state, myIndex, idx) <= 1 &&
            (p.hand.length > 0 || (p.weapon && p.weapon.id !== -1) || (p.board && p.board.length > 0))
        );
        return canTargetSelf || canTargetOther;
    }
    // Velká vlaková loupež – Vězeňský vagon: na jeho držitele Duel vyhlásit nejde.
    if (card.type === "Duel") return state.players.some((p, idx) => idx !== myIndex && p.health > 0 &&
                                                         !gtrPrisonerShield(state, idx, myIndex));
    if (card.type === "Pivo") {
        if (beerBlockedFor(state)) return false;   // Reverend (High Noon)
        const aliveCount = inPlayCount(state.players);   // duch se počítá (Město duchů)
        if (aliveCount <= 2) return false;
        if (!canHeal(me)) return false;   // duch se léčit smí
        return true;
    }
    if (card.type === "Salon") return state.players.some(p => canHeal(p));
    // Údolí stínů – Poslední pivo: +1 život ve svém tahu, a to i ve dvou hráčích. Není to
    // karta Pivo, takže ho nebrzdí Reverend (High Noon) ani pravidlo „dva hráči".
    if (card.type === "Poslední pivo") return canHeal(me);
    // Údolí stínů – Chřestýš a Odměna: před libovolného hráče (i sebe, i šerifa), ne dvakrát.
    if (VOS_PLACE_TYPES.includes(card.type)) {
        return state.players.some((p, i) => vosPlaceTargetOk(state, i, card));
    }
    // Ozbrojení a nebezpeční – Nabíjení jen když je kam žetony dát (jako Pivo na plném
    // životě), Malý doušek jen se ztraceným životem. Kolona jde vždycky (jako Dostavník).
    if (card.type === "Nabíjení") return adReloadOk(state, myIndex);
    if (card.type === "Malý doušek") return canHeal(me);
    // Fáze A3: Šíp na kohokoli jiného (ne Ducha), Squaw na kartu ve hře kohokoli (i svou),
    // Rez jen když má někdo jiný žeton – jinak by karta nic neudělala.
    if (card.type === "Šíp") return adArrowTargets(state, myIndex).length > 0;
    if (card.type === "Squaw") return adBoardTargets(state, myIndex).length > 0;
    if (card.type === "Rez") return adRustOk(state, myIndex);
    // Velká vlaková loupež (V2): karty, které hýbou vlakem, potřebují vlak; Vodojem
    // i vagon, který jde vzít (gtrWaterOk – tentýž dotaz má server i bot).
    if (card.type === "Příští stanice" || card.type === "Plnou parou vpřed") return !!state.gtrTrain;
    if (card.type === "Vodojem") return gtrWaterOk(state, myIndex, null);
    // Fáze A4: Bomba jde na libovolného hráče (i sebe), jen ne na toho, kdo ji už má,
    // a jen se 3 žetony v zásobě (adBombTargets, core/armed.js).
    if (card.type === "Bomba") return adBombTargets(state, myIndex).length > 0;
    // Ozbrojení a nebezpeční: Nebezpečná karta se vykládá jako modrá, jen potřebuje 3 žetony
    // v zásobě (adArmOk, core/armed.js – tentýž dotaz jako server).
    if (card.dangerous) return adArmOk(state, me, card);
    if (["Zbraň","Barel","Vybavení","Dynamit"].concat(GTR_BLUE_TYPES).includes(card.type)) {
        if (card.type === "Zbraň") { if (me.weapon?.id !== -1 && me.weapon?.name === card.name) return false; }
        else { if ((me.board||[]).some(c => c.name === card.name)) return false; }
        return true;
    }
    return true;
}

// Jakou akci karta spustí ve VLASTNÍM tahu. Nad getActionForCard přidává jedinou věc:
// pod Zúčtováním (Divoký západ) je karta, jejíž vlastní akce zrovna nejde (Vedle!/Úhyb
// ve svém tahu, druhá zelená téhož jména, Salon bez zraněných), hratelná už JEN jako
// Bang! – takže se míří. Ptá se tím klient (decideCardClick), bot (forcedLawIntent)
// i Právo západu (co vlastně vynucená karta dělá a jestli má cíl).
function turnActionForCard(state, me, myIndex, card) {
    const action = getActionForCard(card, abilitiesOf(me));
    if (action === 'SHOOT') return action;
    if (eventActive(state, 'ZUCTOVANI') && !nativePlayInTurn(state, me, myIndex, card)) return 'SHOOT';
    // Údolí stínů – Lemat: totéž pro kartu, která jde zahrát už jen jako BANG!.
    if (lematBangOk(state, me, myIndex, card) && !nativePlayInTurn(state, me, myIndex, card)) return 'SHOOT';
    return action;
}

function cardPlayability(state, me, myIndex, card) {
    if (card?._placeholder) return null;
    // Fistful – Ruská ruleta: vlastní fáze mimo tah i mimo obranu, klikatelné jsou jen
    // karty s efektem Vedle! (odhod je povinný, „přeskočit" neexistuje). Musí to být
    // dřív než cokoli jiného – hráč na řadě nemusí být na tahu ani cílem útoku.
    if (state.phase === "ROULETTE_DISCARD") {
        return state.pendingRoulette?.playerIdx === myIndex
            ? rouletteDiscardable(state, me, card, false) : null;
    }
    // Divoký západ – Youl Grinner: kdo má víc karet než on, mu jednu dává, a to
    // PODLE SVÉ VOLBY – klikatelná je tedy každá karta v ruce. Taky mimo tah, takže
    // stejně brzy jako Ruská ruleta.
    if (state.phase === "GRINNER_GIVE") {
        return state.pendingGrinner?.queue?.[0] === myIndex ? true : null;
    }
    // Divoký západ – Miláček Valentýn: odhazuje se CELÁ ruka, takže je klikatelná každá
    // karta a odhoz je povinný (žádné „přeskočit"). Zase mimo tah v běžném smyslu –
    // je to krok startu tahu, ne fáze 1 – proto stejně brzy jako obojí výš.
    if (state.phase === "VALENTINE_DISCARD") {
        return state.pendingValentine?.playerIdx === myIndex ? true : null;
    }
    // Údolí stínů – Brokovnice: zasažený odhodí kartu „dle svého výběru" – klikatelná je
    // celá ruka a odhoz je povinný. Je to v cizím tahu, proto stejně brzy jako výš.
    if (state.phase === "SHOTGUN_DISCARD") {
        return state.pendingShotgun?.playerIdx === myIndex ? true : null;
    }
    // Údolí stínů – Limonádový Jim: za cizí Pivo smí odhodit LIBOVOLNOU kartu za +1 život
    // (odmítnout jde tlačítkem). Klikatelná je celá ruka kromě vynucené karty Práva
    // západu (zrcadlo _lawProtected) – to se ale týká jen jeho vlastního tahu.
    if (state.phase === "LEMONADE_OFFER") {
        if (state.pendingLemonade?.playerIdx !== myIndex) return null;
        return !lawProtectedCard(state, me, myIndex, card);
    }
    // Údolí stínů – okno úniku: cíl karty se smí vyhnout Útěkem, Mick Defender i kartou
    // Vedle! (evadeOptions). Odmítnutí je tlačítko. Je to v cizím tahu, proto tak brzy.
    if (state.phase === "EVADE_OFFER") {
        if (state.pendingEvade?.targetIdx !== myIndex) return null;
        return evadeOptions(state, myIndex).some(c => c.id === card.id);
    }
    // Údolí stínů – okno záchrany (F8): zachránce smí zahrát Obětavý skok (odmítnutí je
    // tlačítko). Kdo zachránce je, vidí jen on sám (redactState), takže ostatním nesvítí nic.
    if (state.phase === "SAVE_OFFER") {
        if (state.pendingSave?.saverIdx == null || state.pendingSave.saverIdx !== myIndex) return null;
        return card.type === "Obětavý skok";
    }
    // …a odměna za záchranu se volí tlačítky (z ruky zachráněného / z balíčku).
    if (state.phase === "SAVE_REWARD") return null;
    // Údolí stínů – kolečko voleb (Divoká banda, Tornádo, Poker): hráč na řadě si vybírá
    // z CELÉ ruky (označuje klikáním, odesílá tlačítkem – co je platná volba, říká
    // vosRoundPickOk). Ve výběru z vyložených karet Pokeru ruka klikací není.
    if (['BANDIDOS_DISCARD', 'TORNADO_PICK', 'POKER_PICK', 'POKER_TAKE'].includes(state.phase)) {
        if (state.phase === 'POKER_TAKE') return null;
        return (state.pendingVosRound?.waiting || []).includes(myIndex) ? true : null;
    }
    // Zlatá horečka – Dutch Will: odhazuje JEDNU z právě líznutých karet, takže na rozdíl
    // od Valentýna není klikatelná celá ruka – jen ty, které přibyly ve fázi 1 (seznam
    // nese `pendingDutchDiscard.cardIds`). Je to jeho vlastní fáze 1, ale sedí tady
    // nahoře ze stejného důvodu jako předchozí tři: fáze PLAY v tu chvíli neběží.
    if (state.phase === "DUTCH_DISCARD") {
        const pd = state.pendingDutchDiscard;
        if (pd?.playerIdx !== myIndex) return null;
        if (!pd.cardIds.includes(card.id)) return false;
        // Právo západu: vynucenou kartu odhodit nejde (zrcadlo _lawProtected).
        return !lawProtectedCard(state, me, myIndex, card);
    }
    const isMyResponseTurn = isResponseTurn(state, myIndex);
    const isMyPlayTurn = isPlayTurn(state, myIndex);
    // High Noon – Želízka: ve svém tahu jen karty zvolené barvy (i jako reakce).
    if ((isMyResponseTurn || isMyPlayTurn) && suitBlockedFor(state, myIndex, card)) return false;
    if (isMyResponseTurn) {
        const req = state.pendingResponse.requiredCard;
        const _aliveForBeer = inPlayCount(state.players);   // duch se počítá (Město duchů)
        // Pivo jako záchrana při posledním životě (Reverend ho zakazuje – High Noon).
        // Fistful – Odražená střela neohrožuje život, ale kartu na stole: zachraňovat
        // se před ní Pivem (ani Sidem) nejde, jinak by šlo za jedno Pivo ubránit kartu.
        if (card.type === "Pivo" && me.health === 1 && _aliveForBeer > 2 && !state.pendingResponse.ricochet)
            return !beerBlockedFor(state);
        // Co se počítá za Vedle! (Elena Fuente, Zúčtování) řeší playsAsMissed.
        // Údolí stínů – Colorado Bill sejmul piky: tenhle BANG! nejde zrušit ničím.
        // Údolí stínů – Útěk proti bang-efektu na jediný cíl (escapeRespondOk).
        if (req === "Vedle!") return (playsAsMissed(state, me, card) && !vosUnavoidable(state)) ||
                                     escapeRespondOk(state, myIndex, card);
        // Kazatel (High Noon): Bang! nesmí hráč zahrát ani jako reakci ve svém tahu (FAQ H2).
        if (req === "Bang!")  return playsAsBang(state, me, card) && !preacherBlocks(state, me, myIndex, card);
        return false;
    }
    if (isMyPlayTurn) {
        // Fistful – Právo západu: zamčené jsou jen karty, po jejichž zahrání by vynucená
        // (odkrytá) karta přestala jít zahrát – doléčené Pivo/Salon nebo vyčerpaný limit
        // Bang! (viz lawLocksOther). Zbytek ruky zůstává volný: vynucenou kartu stejně
        // nejde zaplatit ani odhodit (lawProtectedCard), takže se povinnost obejít nedá.
        // Sama vynucená karta se sem nezacyklí: pro ni se gate přeskočí ještě před
        // dotazem na lawForcedCard.
        if (me._lawCardId != null && card.id !== me._lawCardId &&
            lawLocksOther(state, me, myIndex, card)) return false;
        // Fistful – Soudce: nic se nesmí vyložit před hráče (výzbroj, modré, zelené, Vězení).
        if (judgeBlocksFor(state, card)) return false;
        if (nativePlayInTurn(state, me, myIndex, card)) return true;
        // Divoký západ – Zúčtování a Údolí stínů – Lemat: karta SMÍ jít jako Bang!, ale
        // nemusí – proto se možnost jen přidává navrch vlastní akci karty (viz altBangOk).
        return altBangOk(state, me, myIndex, card);
    }
    return null;
}

// ── A Fistful of Cards – Právo západu ──────────────────────────────
// Druhá karta, kterou hráč ve fázi lízání vezme do ruky, se odkryje a MUSÍ ji v tomhle
// tahu zahrát, pokud to jde. Vrací { card, idx }, dokud ho drží v tahu, jinak null.
//
// „Pokud to jde“ je záměrně opatrné: kromě cardPlayability se u cílených karet ověřuje,
// že existuje KONKRÉTNÍ cíl. Bez toho by šlo tah zamknout kartou Bang!, na kterou nikdo
// nedosáhne, nebo Cat Balouem ve chvíli, kdy nikdo nic nemá.
//
// JEDINÝ zdroj pravdy pro server (tryEndTurn), bota (decidePlay) i klienta (zlatý rámeček
// a zašedlé „Ukončit tah“). Rozejít se nesmí: server by tah odmítl ukončit, bot by posílal
// end_turn donekonečna a hra by se zasekla.
function lawForcedCard(state, me, myIndex) {
    if (!me || me._lawCardId == null || !eventActive(state, 'PRAVO_ZAPADU')) return null;
    // Povinnost platí JEN ve vlastním tahu. `_lawCardId` se nuluje až na začátku dalšího
    // tahu hráče (_beginTurn), takže mezitím zůstává nastavené – a bez téhle závory by ho
    // ožila každá obrana v cizím tahu, ve které karta projde cardPlayability: v duelu je
    // vynucený Bang! platnou odpovědí, takže by se hráči uprostřed cizího tahu rozsvítil
    // zlatý rámeček i „MUSÍŠ ZAHRÁT" a zamkla tlačítka schopností.
    if (!state || state.currentPlayerIndex !== myIndex) return null;
    const idx = (me.hand || []).findIndex(c => c && !c._placeholder && c.id === me._lawCardId);
    if (idx === -1) return null;
    const card = me.hand[idx];
    if (cardPlayability(state, me, myIndex, card) !== true) return null;
    if (!_lawHasTarget(state, me, myIndex, card)) return null;
    return { card, idx };
}

// Existuje cíl, na který se vynucená karta dá zahrát? Doplňuje cardPlayability tam, kde
// se na cíl neptá (Bang!/bang-efekt, Cat Balou) nebo kde by jako cíl stačil sám hráč
// (Ragtime) – klient i bot musí mít na co kliknout. Zbytek pokrývá cardPlayability
// (Vězení, Duel, Pivo, Salon, ostatní „odhoď další kartu“).
function _lawHasTarget(state, me, myIndex, card) {
    const other = (i) => i !== myIndex && isInPlay(state.players[i]);   // jen Panika / Cat Balou – Duch se počítá
    const hasCards = (p) => p.hand.length > 0 || (p.weapon && p.weapon.id !== -1) || (p.board || []).length > 0;
    switch (turnActionForCard(state, me, myIndex, card)) {
        case 'SHOOT':
            // Cíl je vždycky: když hráč nedosáhne na nikoho jiného, musí střelit SÁM NA SEBE
            // (viz lawSelfShootOnly – klient mu k tomu výjimečně zvýrazní vlastní postavu).
            // Údolí stínů – Duch na sebe střílet nemůže (život ztratit nesmí, playBang ho
            // jako cíl odmítne): bez jiného cíle se vynucená karta zahrát nedá. Bez téhle
            // výjimky zůstal Duch v tahu zamčený – výstřel i „Ukončit tah" server odmítal.
            if (isVosGhost(me)) return !lawSelfShootOnly(state, me, myIndex, card);
            return true;
        case 'Panika!':
            return state.players.some((p, i) => other(i) && hasCards(p) && computeDistance(state, myIndex, i) <= 1);
        case 'Cat Balou':
        case 'DE_STEAL':
            return state.players.some((p, i) => other(i) && hasCards(p));
        default:
            return true;
    }
}

// Musí hráč vynucený Bang! (nebo bang-efekt) poslat sám na sebe? Platí, když na NIKOHO
// jiného nedosáhne – pravidlo ho pak nutí střelit sebe. Jediný zdroj pravdy pro server
// (playBang povolí cíl = útočník), klienta (zvýrazní vlastní postavu) i bota.
function lawSelfShootOnly(state, me, myIndex, card) {
    if (!card || turnActionForCard(state, me, myIndex, card) !== 'SHOOT') return false;
    const reach = bangEffectReach(card);
    // Velká vlaková loupež – Soukromý vůz: na hráče s prázdnou rukou nejde KARTA BANG!
    // (server ji v playBang odmítne), takže se mezi dosažitelné cíle nepočítá.
    return !state.players.some((p, i) =>
        i !== myIndex && p.health > 0 && computeCanHit(state, myIndex, i, reach) &&
        (card.bangEffect || card.effect === 'GTR_KNIFE_REVOLVER' || !gtrPrivateShield(state, myIndex, i)));
}

// Kolik karet hráči za zahrání karty PŘIBUDE do ruky. Modeluje se jen to, co si vezme
// sám (hokynářství = jedna karta pro každého, tedy i pro něj) – rozdané karty soupeřů
// vynucenou kartu ovlivnit nemůžou.
function _lawDrawGain(card) {
    if (!card) return 0;
    if (card.type === "Wells Fargo") return 3;
    if (card.type === "Dostavník") return 2;
    if (card.type === "Hokynářství") return 1;
    return 0;
}

// Počítá se zahrání téhle karty do limitu „1× Bang! za tah"? (Karty s bang-EFEKTEM
// – Úder, Springfield, zelené – se do něj nepočítají, viz playBang isEffect.)
// POZOR: pod Zúčtováním (Divoký západ) se to z karty samotné poznat NEDÁ – kartou Bang!
// je tam každá, ale jen když se tak zahraje. Tenhle dotaz proto odpovídá na „počítá se
// SAMA od sebe" a volající, který kartu posílá jako Bang!, to řekne přes `opts.asBang`.
function _lawCountsBang(me, card) {
    return !!card && !card.bangEffect &&
        (card.type === "Bang!" || card.type === "Roztříštěná kulka" ||
         (hasAbility(me, "Calamity Janet") && isMissedCard(card)));
}

// Hypotetický stav PO akci, z pohledu vynucené karty. Kopíruje se MĚLCE (skutečným
// stavem se nehne) a modeluje se jen to, co si hráč způsobí SÁM a co může vynucenou
// kartu „vypnout": ruka (karty odejdou / přibudou), limit karet Bang! a vlastní životy.
// Zásahy do stavu soupeřů (zabití, sebraná poslední karta) se nemodelují – to by
// znamenalo dohrát celé pravidlo; jsou to okrajové případy, kde povinnost prostě
// odpadne, ne kde by se hra zasekla.
function _lawAfterAction(state, me, myIndex, forcedCard, card, opts) {
    const players = state.players.slice();
    const sim = Object.assign({}, state, { players });
    const simMe = Object.assign({}, me);
    players[myIndex] = simMe;
    simMe.hand = (me.hand || []).slice();

    // 1) Karty, které z ruky odejdou. Vynucená karta mezi nimi nikdy není – tu chrání
    //    lawProtectedCard, takže se jí zaplatit ani odhodit nedá.
    const drop = (pred) => {
        const i = simMe.hand.findIndex(c => c && c.id !== forcedCard.id && pred(c));
        if (i !== -1) simMe.hand.splice(i, 1);
    };
    if (card) drop(c => c.id === card.id);
    // „Odhoď další kartu" (Springfield/Tequila/Whisky/Ragtime/Rvačka, Odstřelovač) stojí
    // ještě jednu kartu z ruky.
    let discards = (opts.discards || 0) + (card && card.discardExtra ? 1 : 0);
    for (let k = 0; k < discards; k++) drop(() => true);
    // 2) Karty, které přibudou (Dostavník, Wells Fargo, hokynářství, schopnosti).
    const draws = (opts.draws || 0) + _lawDrawGain(card);
    for (let k = 0; k < draws; k++) simMe.hand.push({ id: null, name: "", type: "" });
    // 3) Limit karet Bang! (Odstřelovač ani Odražená střela ho nečerpají → noBangLimit).
    //    `opts.asBang` = karta letí jako Bang!, i když jí sama o sobě není (Zúčtování).
    if (!opts.noBangLimit && (opts.asBang || _lawCountsBang(me, card)))
        simMe.bangsPlayedThisTurn = (simMe.bangsPlayedThisTurn || 0) + 1;
    // 4) Doléčené životy – kvůli nim „nejde zahrát" vynucené Pivo/Salon/Whisky/Tequila.
    const heal = (p, n) => { if (isInPlay(p)) p.health = Math.max(0, Math.min(p.maxHealth, (p.health || 0) + n)); };
    if (opts.heal) heal(simMe, opts.heal);
    if (card) {
        if (card.type === "Pivo") heal(simMe, hasAbility(me, "Tequila Joe") ? 2 : 1);
        else if (card.type === "Salon") players.forEach((p, i) => {
            if (i === myIndex) { heal(simMe, 1); return; }
            const q = Object.assign({}, p); players[i] = q; heal(q, 1);
        });
        else if (card.discardExtra === 'heal_self_2') heal(simMe, 2);
        // Tequila léčí zvoleného hráče – koho, se v tuhle chvíli ještě neví (klient se ptá
        // před výběrem cíle), takže se počítá nejhorší případ „vyléčí sebe".
        else if (card.discardExtra === 'heal_any') heal(simMe, 1);
    }
    return { state: sim, me: simMe };
}

// Zamyká vynucená karta tuhle akci? Právo západu NEZAMYKÁ celý zbytek tahu: hráč smí
// dělat cokoli, po čem vynucená karta pořád půjde zahrát. Blokují se jen akce, které by
// ji „vypnuly" – vyčerpaly by limit karet Bang!, doléčily život, na který čeká
// (Pivo/Salon/Whisky/Tequila), nebo ubraly z ruky karty, které potřebuje jako cenu.
// Vynucenou kartu samotnou zaplatit ani odhodit nejde vůbec (lawProtectedCard), takže
// „zahrát Springfield a zaplatit jím povinnost" nehrozí a zbytek tahu zůstává volný.
// `card` = karta hraná Z RUKY; null = schopnost postavy / aktivace zelené karty ze stolu.
// `opts` = co akce udělá navíc: { discards, draws, heal, noBangLimit, asBang }.
// Zrcadlo serverového _lawLocked.
function lawLocksOther(state, me, myIndex, card, opts = {}) {
    if (!me || me._lawCardId == null) return false;
    if (card && card.id === me._lawCardId) return false;
    const forced = lawForcedCard(state, me, myIndex);
    if (!forced) return false;
    const after = _lawAfterAction(state, me, myIndex, forced.card, card, opts);
    return !lawForcedCard(after.state, after.me, myIndex);
}

// Smí se tahle karta z ruky ODHODIT nebo jí ZAPLATIT? Vynucenou kartu ne – jinak by se
// jí hráč zbavil, aniž by ji zahrál (cena za „odhoď další kartu" a za Odstřelovače,
// Sid Ketchum, Doc Holyday, José Delgado, Uncle Will, Ranč). Tohle je protiváha
// uvolněného lawLocksOther: zbytek tahu je volný právě proto, že povinnost nejde
// zaplatit. Ptá se i mimo fázi PLAY (cena se vybírá ve fázi DISCARD_ANOTHER, Ranč má
// svou vlastní), proto se hratelnost vynucené karty posuzuje proti fázi PLAY.
function lawProtectedCard(state, me, myIndex, card) {
    if (!card || !me || me._lawCardId == null || card.id !== me._lawCardId) return false;
    if (state.currentPlayerIndex !== myIndex) return false;
    const s = state.phase === "PLAY" ? state : Object.assign({}, state, { phase: "PLAY" });
    return !!lawForcedCard(s, me, myIndex);
}

// Želízka (High Noon) × Právo západu (Fistful): jakou barvu si hráč MUSÍ vybrat.
// Drží-li vynucenou kartu, která by ve své barvě šla zahrát, je volba jediná – jinou
// barvou by si povinnost jen zrušil (a `lawForcedCard` by ji přestal hlásit, protože
// _suitBlocked kartu vypne). Vrací null, když se vybírat dá svobodně: vynucená karta
// není, nebo by nešla zahrát ani ve své barvě (typicky Vedle!, ve svém tahu nehratelné).
// Jediný zdroj pravdy pro server (chooseHandcuffsSuit), klienta (overlay) i bota.
function lawHandcuffsSuit(state, me, myIndex) {
    if (!me || me._lawCardId == null) return null;
    if (!eventActive(state, 'PRAVO_ZAPADU') || !eventActive(state, 'ZELIZKA')) return null;
    const card = (me.hand || []).find(c => c && !c._placeholder && c.id === me._lawCardId);
    if (!card) return null;
    const suit = effSuit(state, card);
    if (!suit) return null;
    // Barva se volí ve fázi HANDCUFFS_SUIT (hned po lízání), takže se hratelnost posuzuje
    // proti hypotetické fázi PLAY se ZVOLENOU barvou.
    const simMe = Object.assign({}, me, { _handcuffsSuit: suit });
    const players = state.players.slice();
    players[myIndex] = simMe;
    const sim = Object.assign({}, state, { players, phase: "PLAY" });
    return lawForcedCard(sim, simMe, myIndex) ? suit : null;
}

// ── A Fistful of Cards – Uncle Will: co smí jít jako Hokynářství ─────────────
// „Jednou za svůj tah smí zahrát libovolnou kartu z ruky jako Hokynářství." Karta jde
// Z RUKY ven, takže ji omezují dvě pravidla:
//   • Právo západu (Fistful) – vynucenou kartou se platit nedá (lawProtectedCard),
//   • Želízka (High Noon) – hrát smí jen karty zvolené barvy (suitBlockedFor).
// Jediný zdroj pravdy pro server (useUncleWill v logic/characters.js), klientské
// zvýraznění (view/board.js) i bota. Rozejít se nesmí: server by klik mlčky odmítl,
// hráči by zůstalo zamčené UI a bot by akci posílal donekonečna.
function willPayOk(state, me, myIndex, card) {
    if (!card || card._placeholder) return false;
    if (lawProtectedCard(state, me, myIndex, card)) return false;
    if (suitBlockedFor(state, myIndex, card)) return false;
    return true;
}

// Je schopnost právě teď k dispozici? (Umí ji, tenhle tah ji ještě nepoužil, Právo
// západu ji nezamyká – jedna karta z ruky ven, jedna z hokynářství zpátky – a hlavně
// je čím zaplatit.) Podle toho se kreslí tlačítko a rozhoduje bot.
function willOffer(state, me, myIndex) {
    if (!me || !hasAbility(me, "Uncle Will")) return false;
    if (state.currentPlayerIndex !== myIndex) return false;
    if (me._willUsedTurn === state.turnId) return false;
    if (lawLocksOther(state, me, myIndex, null, { discards: 1, draws: 1 })) return false;
    return (me.hand || []).some(c => willPayOk(state, me, myIndex, c));
}

// ── A Fistful of Cards – Ruská ruleta: co se počítá za „kartu Vedle!" ────────
// „Počínaje šerifem každý hráč odhodí kartu Vedle!. První, kdo nemůže, ztrácí 2 životy."
// Jediný zdroj pravdy pro server (_rouletteValidCard v logic/fistful.js), klientské
// zvýraznění (cardPlayability níž + zelené karty ve view/board.js) i bota. Rozejít se
// nesmí: server by klik odmítl, bot by ho posílal donekonečna a hra by se zasekla.
//   • z ruky  – Vedle!, Úhyb, u Calamity Janet i Bang!, u Eleny Fuente libovolná karta
//               (stejný výčet jako obrana proti Bang! v logic/response.js),
//   • ze stolu – zelená karta s efektem Vedle! (Železný plát/Sombrero/Bible); s Lasem
//               karty na stole nic neumí, takže tehdy se nepočítají.
// Karta se ODHAZUJE, nehraje: její vlastní efekt (líznutí za Úhyb/Bibli) se nespustí.
function rouletteDiscardable(state, me, card, fromBoard) {
    if (!card || card._placeholder) return false;
    if (fromBoard) return !!card.green && card.activate === 'miss' && !boardDeadFor(state);
    // Big Spencer nesmí kartu Vedle! ZAHRÁT, ale ODHODIT ji smí – jeho zákaz z
    // playsAsMissed se proto tady obchází (plán §5.1).
    return playsAsMissed(state, me, card) || bigSpencerBlocked(me, card);
}

// Má hráč vůbec co odhodit? Kdo nemá (a neuhne ani barelem), ztrácí 2 životy a efekt končí.
function rouletteHasCard(state, p) {
    if (!p) return false;
    return (p.hand || []).some(c => rouletteDiscardable(state, p, c, false)) ||
           (p.board || []).some(c => rouletteDiscardable(state, p, c, true)) ||
           adCrateReady(state, p) ||   // Bedna (Ozbrojení) za 2 ⛁ účinkuje jako Vedle!
           // Služební a Zavazadlový vůz (Velká vlaková loupež) taky.
           gtrMissOptions(state, (state.players || []).indexOf(p)).length > 0;
}

// Kolik kontrolních sejmutí smí hráč v Ruské ruletě zkusit místo odhozu karty (FAQ Q13:
// „Barel, Bible atd. i schopnosti postav jako Jourdonnaisova fungují"). Stejný výčet jako
// u obyčejného Bang! (_beginBangResolution): Barel 1, Jourdonnais 1, obojí 2. Laso
// (Fistful) vypíná Barel jako kartu na stole, Jourdonnaisova VROZENÁ schopnost platí dál.
// Sejmutí se zkouší PŘED odhozem – při ♥ hráč projde zadarmo, jinak kartu odhodit musí.
function rouletteBarrelChecks(state, p) {
    if (!p) return 0;
    const hasBarrel = !boardDeadFor(state) && (p.board || []).some(c => c.type === "Barel");
    const jourdonnais = hasAbility(p, "Jourdonnais");
    return (hasBarrel ? 1 : 0) + (jourdonnais ? 1 : 0);
}

// ── A Fistful of Cards – Odstřelovač a Odražená střela ──────────────────────
// Obě karty pracují s „kartou Bang!" v ruce, takže výčet co se za ni počítá je jeden
// jediný: Bang!, u Calamity Janet i Vedle!. Karta se HRAJE z ruky, proto přes ni musí
// projít i Želízka (High Noon). Karty s bang-EFEKTEM (Úder, Nůž…) kartami Bang! nejsou,
// a protože mají vlastní typ, vypadnou samy.
function bangCardFromHand(state, me, myIndex, card) {
    if (!card || card._placeholder) return false;
    if (suitBlockedFor(state, myIndex, card)) return false;
    return playsAsBang(state, me, card);
}

// Zbývá hráči volný limit karet Bang! na tenhle tah? (Willy the Kid a Volcanic ho nemají;
// Laso zbraň na stole vypíná, takže s ním Volcanic neplatí. Přestřelka zvedá limit na 2.)
function bangLimitFree(state, me) {
    if (hasAbility(me, "Willy the Kid")) return true;
    if (!boardDeadFor(state) && me.weapon?.name?.includes("Volcanic")) return true;
    // Velká vlaková loupež – Dragoon: 1 karta BANG! navíc (gtrDragoonExtra).
    return me.bangsPlayedThisTurn < bangLimitFor(state) + adBandolierExtra(state, me) +
        gtrDragoonExtra(state, me);
}

// ── Ozbrojení a nebezpeční – Bandalír se používá VĚDOMĚ (bug V) ─────────────────
// Klik na Bandalír ho „zapne" a pak smí jít jen karta BANG! nad limit; cena (1 žeton)
// se zaplatí s ní (play_bang `band: true`). Zapnutí je dočasný příznak `_adBandArm`
// na hráči (adBandolierExtra) – tady se nastaví jen na dobu dotazu a zase uklidí.
function _adMod() {
    return (typeof adCardsInPlay !== 'undefined')
        ? { adOn, adCardsInPlay, adLoadsOf, adCardCost }
        : require('./armed.js');
}
// Zavolá fn(me) s Bandalírem zapnutým (on = true) / vypnutým (on = false) a vrátí příznak,
// jak byl. Klient příznak drží po dobu výběru, proto i „vypnuto" musí jít nastavit.
function adBandWith(state, idx, on, fn) {
    const me = state.players[idx];
    const had = Object.prototype.hasOwnProperty.call(me, '_adBandArm');
    const old = me._adBandArm;
    if (on) me._adBandArm = state.turnId; else delete me._adBandArm;
    try { return fn(me); }
    finally { if (had) me._adBandArm = old; else delete me._adBandArm; }
}
// Smí TAHLE karta letět jako BANG! nad limit (s už zapnutým Bandalírem)? Karta BANG!
// (i Vedle! u Calamity) svým vlastním zahráním, ostatní přepínačem „jako BANG!"
// (Zúčtování, Lemat). Úder a spol. limit nečerpají, Bandalír s nimi nemá smysl.
function _adBandCardOk(state, me, idx, card) {
    if (!card || card._placeholder || card.bangEffect) return false;
    // Velká vlaková loupež – Revolver s nožem jde vlastní cestou (_gtrPlayKnife) i pod
    // Zúčtováním / Lematem, kde by „jako BANG!" jinak prošel: kartou BANG! není (R13).
    if (card.effect === 'GTR_KNIFE_REVOLVER') return false;
    if (card.type === "Bang!" || (hasAbility(me, "Calamity Janet") && isMissedCard(card))) {
        return cardPlayability(state, me, idx, card) === true && bangAtPlayerOk(state, me, idx, card);
    }
    return altBangOk(state, me, idx, card);
}
// Které karty z ruky jde se zapnutým Bandalírem zahrát? Prázdné = zapnout ho nejde:
// není nabitý, už v tomhle tahu pomohl, limit je ještě volný (Willy, Volcanic, první
// BANG!), Laso – nebo v ruce není karta BANG!, kterou by šlo vystřelit.
function adBandCards(state, idx) {
    const A = _adMod();
    if (!A.adOn(state) || !isPlayTurn(state, idx)) return [];
    const me = state.players[idx];
    if (!me || me._adBandTurn === state.turnId || boardDeadFor(state)) return [];
    const b = A.adCardsInPlay(me).find(c => c.type === "Bandalír");
    if (!b || A.adLoadsOf(b) < A.adCardCost(b)) return [];
    if (adBandWith(state, idx, false, m => bangLimitFree(state, m))) return [];
    return adBandWith(state, idx, true, m => (m.hand || []).filter(c => _adBandCardOk(state, m, idx, c)));
}
function adBandArmOk(state, idx) { return adBandCards(state, idx).length > 0; }

// Smí vybraná karta letět na POSTAVU (klasický výstřel)? Odražená střela se do limitu
// nepočítá (R2), takže karta Bang! může být hratelná i s vyčerpaným limitem – tehdy jde
// zamířit jen na vyloženou kartu. Klient se tím řídí při zvýrazňování postav, server
// stejné pravidlo vynucuje v playBang.
function bangAtPlayerOk(state, me, myIndex, card) {
    if (!card || card.bangEffect) return true;   // Úder a spol. limit neřeší
    if (!bangCardFromHand(state, me, myIndex, card)) return true;   // není to karta Bang!
    return bangLimitFree(state, me);
}

// Odražená střela: „Hráči smí hrát karty Bang! proti kartám vyloženým před ostatními
// hráči." Smí hráč TOUHLE kartou střílet na vyložené karty? (Do limitu se to nepočítá –
// R2; Kazatel ale zakazuje kartu Bang! zahrát vůbec.)
function ricochetOffer(state, me, myIndex, card) {
    if (!eventActive(state, 'ODRAZENA_STRELA')) return false;
    if (!isPlayTurn(state, myIndex)) return false;
    if (!bangCardFromHand(state, me, myIndex, card)) return false;
    if (preacherBlocks(state, me, myIndex, card)) return false;   // Kazatel (High Noon)
    // Právo západu: zamčené jsou jen střely, po kterých by vynucená karta přestala jít
    // zahrát. Odražená střela limit Bang! nečerpá (R2) → noBangLimit.
    return !lawLocksOther(state, me, myIndex, card, { noBangLimit: true });
}

// Je vyložená karta hráče `targetIdx` platným cílem Odražené střely? Na vlastní karty se
// střílet nedá, ale VZDÁLENOST NEHRAJE ROLI (FAQ Q15): střílí se na kteroukoli vyloženou
// kartu u stolu bez ohledu na dostřel zbraně. Jediný zdroj pravdy pro server (playRicochet),
// klienta (zvýraznění vyložených karet) i bota.
function ricochetTargetOk(state, myIndex, targetIdx) {
    if (targetIdx === myIndex) return false;
    const t = state.players[targetIdx];
    return !!t && isInPlay(t);
}

// Je vůbec na co střílet? (Jediné, kvůli čemu je karta Bang! hratelná i s vyčerpaným
// limitem – bez cíle by šla vybrat a nedala se s ní udělat vůbec nic.)
function ricochetAvailable(state, me, myIndex) {
    if (!eventActive(state, 'ODRAZENA_STRELA')) return false;
    return state.players.some((p, i) => ricochetTargetOk(state, myIndex, i) &&
        ((p.weapon && p.weapon.id !== -1) || (p.board || []).length > 0));
}

// Odstřelovač: „Hráč smí ve svém tahu odhodit 2 karty Bang! najednou proti jinému hráči."
// Smí hráč TEĎ nabídnout Odstřelovače s touhle kartou jako první ze dvou? Obě karty se
// ODHAZUJÍ, nehrají (FAQ Q07), takže se to do limitu 1× Bang!/tah NEpočítá a jde to
// opakovat, dokud jsou v ruce karty Bang! – hráč navíc smí ve stejném tahu vystřelit
// i svůj normální Bang!. Kazatel (High Noon) kartu Bang! zakazuje zahrát vůbec, takže
// platí i tady. V ruce musí být druhá karta Bang! a v dostřelu někdo, na koho zamířit.
function sniperOffer(state, me, myIndex, card) {
    if (!eventActive(state, 'ODSTRELOVAC')) return false;
    if (!isPlayTurn(state, myIndex)) return false;
    if (!bangCardFromHand(state, me, myIndex, card)) return false;
    if (preacherBlocks(state, me, myIndex, card)) return false;   // Kazatel (High Noon)
    // Právo západu: Odstřelovač stojí druhou kartu Bang! z ruky a do limitu se nepočítá
    // (FAQ Q07). Vynucená karta jako ta druhá posloužit nesmí – odhazuje se, nehraje.
    if (lawLocksOther(state, me, myIndex, card, { noBangLimit: true, discards: 1 })) return false;
    const other = (me.hand || []).some(c => c && c.id !== card.id &&
        !lawProtectedCard(state, me, myIndex, c) && bangCardFromHand(state, me, myIndex, c));
    if (!other) return false;
    return state.players.some((p, i) => sniperTargetOk(state, myIndex, i));
}

// Smí Odstřelovač mířit na hráče `targetIdx`? Jiný hráč ve hře v dostřelu – a protože
// jsou to dvě KARTY BANG!, chrání před nimi i Soukromý vůz (Velká vlaková loupež: „Pokud
// nemáš v ruce žádné karty, nemůžeš být cílem karet BANG!"). Ptá se server (startSniper),
// nabídka výš, klient (zvýraznění cíle) i bot.
function sniperTargetOk(state, myIndex, targetIdx) {
    const p = state.players[targetIdx];
    if (targetIdx === myIndex || !p || !isInPlay(p)) return false;
    return computeCanHit(state, myIndex, targetIdx) && !gtrPrivateShield(state, myIndex, targetIdx);
}

// ── Divoký západ – Lee Van Kliff ─────────────────────────────────
// „Během svého tahu smí odhodit kartu BANG! a zopakovat efekt hnědé karty, kterou
// právě zahrál."
//
// Paměť poslední hnědé karty (`state._lastBrown`) staví server (`_markBrownPlayed`
// v logic/wildWest.js) a nese v sobě i to, JAKÝ cíl opakování potřebuje (`aim`) –
// klient, bot i server se tak ptají jedním a týmž predikátem a nemají jak se rozejít.
// Aktivuje ji jen skutečná karta BANG! (Sciarra Q23), ne karta s bang-EFEKTEM – ptá se
// proto přes `bangCardFromHand`, takže pod Zúčtováním postačí libovolná karta (poznámka
// v pravidlech). Odhozený BANG! se do limitu 1× Bang!/tah nepočítá (není zahraný, Q24).

// Co je teď k opakování? (deskriptor `_lastBrown`, nebo null)
function lvkRepeat(state, me, myIndex) {
    if (!hasAbility(me, "Lee Van Kliff")) return null;
    if (!isPlayTurn(state, myIndex)) return null;
    const lb = state._lastBrown;
    if (!lb || lb.repeated) return null;                       // každý efekt jen jednou
    if (lb.playerIdx !== myIndex || lb.turnId !== state.turnId) return null;
    return lb;
}

// Smí táhle karta z ruky zaplatit opakování?
function lvkPayOk(state, me, myIndex, card) {
    if (!lvkRepeat(state, me, myIndex)) return false;
    if (!bangCardFromHand(state, me, myIndex, card)) return false;
    // Právo západu (Fistful): vynucenou kartou se platit nedá a zamknout může i samotný
    // úbytek karty z ruky. Opakování limit Bang! nečerpá → noBangLimit.
    if (lawProtectedCard(state, me, myIndex, card)) return false;
    return !lawLocksOther(state, me, myIndex, null, { noBangLimit: true, discards: 1 });
}

// Dostřel opakovaného výstřelu: undefined = dostřel zbraně (Bang!), číslo (Úder = 1),
// Infinity (Springfield). Uložený `range` je syrová hodnota z karty, protože Infinity
// by se přes JSON nepřeneslo.
function lvkReach(lb) {
    if (!lb || lb.aim !== 'shoot') return undefined;
    if (lb.range === 'any') return Infinity;
    return typeof lb.range === 'number' ? lb.range : undefined;
}

// Má hráč vůbec kartu, o kterou by šlo přijít? (Z vlastní ruky se nekrade – stejně
// jako u Ragtime na sebe, viz startDiscardExtra.)
function lvkHasCard(state, myIndex, i) {
    const p = state.players[i];
    if (!p) return false;
    const hand = i === myIndex ? 0 : (p.hand || []).length;
    return hand > 0 || (p.board || []).length > 0 || !!(p.weapon && p.weapon.id !== -1);
}

// Je hráč `targetIdx` platným cílem opakovaného efektu? (FAQ Q13: cíl smí být jiný než
// původní.) Jediný zdroj pravdy pro server (useLeeVanKliff), klienta i bota.
function lvkTargetOk(state, me, myIndex, targetIdx) {
    const lb = lvkRepeat(state, me, myIndex);
    if (!lb || !lb.aim) return false;
    return repeatAimOk(state, myIndex, lb, targetIdx);
}

// Velká vlaková loupež – Pytel peněz: kopíruje efekt vrchní hnědé karty odhozu (gtrBagSpec).
// Kopie výstřelu / Vlakové loupeže se počítá do limitu karet BANG!; cíl jako u originálu.
function gtrBagOk(state, me, myIndex) {
    if (!isPlayTurn(state, myIndex)) return false;
    const spec = gtrBagSpec(state);
    if (!spec) return false;
    if (gtrBagCountsBang(spec) && !bangLimitFree(state, me)) return false;
    if (spec.aim && !(state.players || []).some((p, i) => repeatAimOk(state, myIndex, spec, i))) return false;
    // Kopie Vodojemu / Výhybky / Plnou parou vpřed: musí mít co dělat jako originál.
    if (spec.effect === 'GTR_WATER') return gtrWaterOk(state, myIndex, null);
    if (spec.effect === 'GTR_SWITCH') return gtrSwitchPairs(state, myIndex).length > 0;
    if (spec.effect === 'GTR_FULL_STEAM') return !!state.gtrTrain;
    return true;
}
function gtrBagTargetOk(state, me, myIndex, targetIdx) {
    const spec = gtrBagSpec(state);
    return !!spec && !!spec.aim && gtrBagOk(state, me, myIndex) && repeatAimOk(state, myIndex, spec, targetIdx);
}

// Cíl opakovaného / kopírovaného efektu hnědé karty (deskriptor `lb` s `aim`). Sdílí
// ho Lee Van Kliff i Pytel peněz.
function repeatAimOk(state, myIndex, lb, targetIdx) {
    const t = state.players[targetIdx];
    if (!t || !isInPlay(t)) return false;
    switch (lb.aim) {
        case 'shoot':
            // Soukromý vagon chrání před kartou BANG! – i před jejím opakováním a kopií.
            if (lb.effect === 'BANG' && gtrPrivateShield(state, myIndex, targetIdx)) return false;
            return targetIdx !== myIndex &&
                   computeCanHit(state, myIndex, targetIdx, lvkReach(lb));
        case 'duel':     // …a Vězeňský před Duelem
            return targetIdx !== myIndex && !gtrPrisonerShield(state, targetIdx, myIndex);
        case 'knife':    // Pytel peněz – Revolver s nožem: dostřel zbraně
            return gtrKnifeTargetOk(state, myIndex, targetIdx);
        case 'panic':    // Panika!: dosah 1 (Ragtime má vlastní aim)
            return targetIdx !== myIndex && lvkHasCard(state, myIndex, targetIdx) &&
                   computeDistance(state, myIndex, targetIdx) <= 1;
        case 'catbalou':
            return targetIdx !== myIndex && lvkHasCard(state, myIndex, targetIdx);
        case 'steal':    // Ragtime: bez ohledu na vzdálenost, i na vlastní stůl
            return lvkHasCard(state, myIndex, targetIdx);
        case 'heal':     // Tequila: kdokoli ve hře (i sám sebe)
            return true;
        // Ozbrojení a nebezpeční – opakuje se jen základní efekt (jeden cíl, bez vylepšení).
        case 'arrow':    // Šíp: kdokoli jiný bez ohledu na vzdálenost, ne Duch
            return adArrowTargets(state, myIndex).includes(targetIdx);
        case 'squaw':    // Squaw: karta ve hře kohokoli, i vlastní
            return adBoardTargets(state, myIndex).includes(targetIdx);
        // Velká vlaková loupež – Vlaková loupež: kdokoli jiný ve hře, bez vzdálenosti.
        case 'robbery':
            return gtrRobberyTargetOk(state, myIndex, targetIdx);
        default:
            return false;
    }
}

// ── Divoký západ – Lady Růže z Texasu ────────────────────────────
// „Během svého tahu si může každý hráč vyměnit místo s hráčem po své pravici a ten tak
// přeskočí svůj nejbližší tah."
//
// Počet použití karta sama neomezuje, hra ale ano, a to DVĚMA pojistkami:
//   1. JEDNOU ZA TAH (`state._roseUsedThisTurn`, nuluje ho začátek každého tahu),
//   2. nikdo nesmí přijít o DVA TAHY ZA SEBOU (`p._roseSkippedLast` na oběti, shazuje
//      ho tah, který si doopravdy odehraje).
// Bez té druhé vzniká smyčka, ve které jeden hráč nikdy nepřijde na tah: v koncovce
// chce přesednout každý (soused je nepřítel), takže se zbytek stolu střídá v tom, koho
// přeskočí – a on jen sedí. Naměřeno v zátěži: hra pro 3, 865 tahů, oběť odehrála 1 tah
// a 861× byla přeskočena. Nestačí přitom hlídat „tutéž dvojici": přeskakovat ho může
// pokaždé někdo jiný, proto příznak patří OBĚTI.
// Obě pojistky musí znát server, klient i bot, tedy tenhle helper.

// Kdo sedí „po pravici"? = předchozí hráč PO SMĚRU hodinových ručiček, tedy
// (i − 1 + n) % n, a to BEZ ohledu na Zlatou horečku (High Noon). Je to efekt karty,
// a ty jdou v tomhle projektu vždycky po směru (FAQ H3 – stejné pravidlo jako posun
// dynamitu, hokynářství nebo Daltonové). Vyřazení se přeskakují: s prázdným sedadlem
// se místo neměří. Duch (Město duchů) ve hře je, ten se počítá.
function roseRightNeighbor(state, myIndex) {
    const list = (state && state.players) || [];
    const n = list.length;
    for (let k = 1; k < n; k++) {
        const j = ((myIndex - k) % n + n) % n;
        if (j === myIndex) break;
        if (isInPlay(list[j])) return j;
    }
    return null;
}

// Smí hráč TEĎ vyměnit místo? Vrací sedadlo souseda po pravici, nebo null.
// Podle toho se kreslí tlačítko, rozhoduje bot i pouští server.
function roseSwapOffer(state, myIndex) {
    if (!eventActive(state, 'LADY_RUZE_Z_TEXASU')) return null;
    if (!isPlayTurn(state, myIndex)) return null;
    const j = roseRightNeighbor(state, myIndex);
    if (j == null) return null;
    if (state._roseUsedThisTurn) return null;
    if (state.players[j]._roseSkippedLast) return null;   // o dva tahy za sebou nikdo nepřijde
    // A Fistful of Cards – Právo západu: vynucená karta zamyká jen akce, po kterých už
    // by nešla zahrát (viz lawLocksOther). Výměna míst sice kartami nehýbe, ale MĚNÍ
    // VZDÁLENOSTI – přesednutím by se hráč mohl vyvléknout z dostřelu vynuceného Bang!
    // (nebo z dosahu Paniky) a povinnost tím zrušit. Ověří se to na kopii stavu
    // s prohozenými sedadly, ne odhadem.
    const me = state.players[myIndex];
    if (me && me._lawCardId != null && lawForcedCard(state, me, myIndex)) {
        const seats = state.players.slice();
        seats[myIndex] = state.players[j];
        seats[j] = me;
        const sim = Object.assign({}, state, { players: seats, currentPlayerIndex: j });
        if (!lawForcedCard(sim, me, j)) return null;
    }
    return j;
}

// ── Divoký západ – Zuřivá Doroty ────────────────────────────────
// „Hráč na tahu může jmenovat kartu a vybrat hráče, který ji musí zahrát (pokud ji má)."
// Poznámka v pravidlech: nemá-li ji, ukáže ruku; má-li ji, hraje ji, JAKO BY BYL NA TAHU
// (i pro počítání vzdáleností), ale cíl(e) vybírá poroučející.
//
// Tenhle blok je jediný zdroj pravdy pro server (dorothyCommand v logic/wildWest.js),
// klienta (tlačítko + mřížka druhů karet) i bota. Rozejít se nesmí: server by poručení
// mlčky odmítl, bot by ho poslal znovu a hra jen botů by zamrzla.
//
// POZOR: všechny dotazy jsou HYPOTETICKÉ – ptají se „šlo by to, KDYBY tu kartu měl".
// Jestli ji doopravdy má, se poroučející dozvědět nesmí (zjistí to až tím, že ji zahraje,
// nebo že ukáže prázdné ruce).

// Druhy karet, které Doroty poroučet neumí: „odhoď další kartu" (Dodge City). Cenu by
// platil poručený kartou VLASTNÍ volby a u Ragtime by si sám vybíral i okradenou kartu,
// takže by věta „cíl(e) vybíráš ty" neplatila ani z poloviny.
// Údolí stínů má vlastní tabulku (VOS_KINDS v core/valley.js): Roztříštěná kulka (dva cíle),
// Dvojitá rána (jen s kartou BANG!) a reakce (Útěk, Obětavý skok, Opětovná palba) ne.
function dorothyCommandable(card) {
    return !!card && !card._placeholder && !card.discardExtra && vosDorothyOk(card) && adDorothyOk(card) &&
        gtrDorothyOk(card);
}

// Kolik poručení ještě zbývá. Strop je JEDNO ZA TAH – stejně jako u Lady Růže z Texasu.
// Není to kosmetika: neúspěšné poručení (cíl kartu nemá → jen ukáže ruku) stav nezmění,
// takže bez stropu by ho bot posílal donekonečna.
function dorothyBudget(state) {
    return 1 - ((state && state._dorothyUsed) || 0);
}

// Tutéž dvojici (druh karty, poručený) nelze v jednom tahu poručit dvakrát – podruhé
// už se nic nedozvíš a nic se nestane.
function dorothyDone(state, cardName, commandedIdx) {
    return ((state && state._dorothyDone) || []).some(
        d => d && d.name === cardName && d.commandedIdx === commandedIdx);
}

// Levá závora: smí hráč vůbec poroučet? (Bez katalogu karet, takže se jí ptá i tlačítko.)
function dorothyReady(state, myIndex) {
    if (!eventActive(state, 'ZURIVA_DOROTY')) return false;
    if (!isPlayTurn(state, myIndex)) return false;
    if (dorothyBudget(state) <= 0) return false;
    const me = state.players[myIndex];
    if (!me) return false;
    // A Fistful of Cards – Právo západu: dokud drží vynucenou kartu, nesmí dělat nic
    // jiného než ji zahrát (poručení je „něco jiného").
    if (me._lawCardId != null && lawForcedCard(state, me, myIndex)) return false;
    return state.players.some((p, i) => i !== myIndex && isInPlay(p));
}

// Stav „jako by byl poručený na tahu" (FAQ Q05: vzdálenosti i schopnosti se počítají
// podle NĚJ). Omezení vázaná na VLASTNÍ tah se přitom musí sundat – Želízka (High Noon),
// Právo západu (Fistful) i vyčerpaný limit 1× Bang! drží hráč jen ve svém tahu a stejně
// se mu nulují na jeho začátku, takže by tu jinak strašila jeho minulá volba. Bez toho
// se nedal poručit Bang! nikomu, kdo v tomhle kole už svůj vlastní vystřílel.
function dorothyAsIf(state, commandedIdx) {
    const players = (state.players || []).slice();
    const p = players[commandedIdx];
    if (p) {
        players[commandedIdx] = Object.assign({}, p,
            { _handcuffsSuit: null, _lawCardId: null, bangsPlayedThisTurn: 0 });
    }
    return Object.assign({}, state, { players, currentPlayerIndex: commandedIdx, phase: 'PLAY' });
}

// Jakou akci poručená karta spustí (z pohledu poručeného) a potřebuje-li cíl.
// Údolí stínů: Chřestýš, Odměna a Duch se vykládají před cíl stejně jako Vězení.
// Ozbrojení a nebezpeční: Šíp (jeden cíl bez vzdálenosti, bez vylepšení), Squaw (karta ve hře
// kohokoli, i poručeného) a Bomba (před kohokoli, i poručeného).
const DOROTHY_AIMED = ['SHOOT', 'Panika!', 'Cat Balou', 'Duel', 'Vězení', 'Chřestýš', 'Odměna', 'Duch',
                       'Šíp', 'Squaw', 'Bomba', 'Vlaková loupež'];
// Akce, jejichž cílem smí být i sám poručený (jeho vlastní stůl / on sám).
const DOROTHY_SELF_OK = ['Squaw', 'Bomba'];

// `sim` (volitelný, i u dorothyTargets a dorothyPlayerOk) = hotový dorothyAsIf(state,
// commandedIdx). Kopie celého stavu je drahá a nabídka se ptá na každý druh karty × hráče,
// takže si ji dorothyOffer postaví jednou za hráče. Jen ke čtení.
function dorothyAction(state, commandedIdx, card, sim = null) {
    const p = state.players[commandedIdx];
    if (!p || !card) return null;
    return turnActionForCard(sim || dorothyAsIf(state, commandedIdx), p, commandedIdx, card);
}

function dorothyNeedsTarget(state, commandedIdx, card) {
    return DOROTHY_AIMED.includes(dorothyAction(state, commandedIdx, card));
}

// Legální cíle poručené karty – měřené OD PORUČENÉHO (FAQ Q05). Vybírá z nich
// poroučející (R5), ale seznam počítá server a posílá ho v `pendingDorothy.targets`,
// aby se klient s pravidly nemohl rozejít. Prázdné pole u necílené karty znamená
// „cíl není potřeba", u cílené „takhle to poručit nejde".
function dorothyTargets(state, commandedIdx, card, sim = null) {
    sim = sim || dorothyAsIf(state, commandedIdx);
    const action = dorothyAction(state, commandedIdx, card, sim);
    if (!DOROTHY_AIMED.includes(action)) return [];
    const hasCards = (q) => (q.hand || []).length > 0 ||
        (q.weapon && q.weapon.id !== -1) || (q.board || []).length > 0;
    const out = [];
    (state.players || []).forEach((q, i) => {
        if (!q || (i === commandedIdx && !DOROTHY_SELF_OK.includes(action))) return;
        // Údolí stínů – Duch: cílem je naopak vyřazený hráč (mimo hru).
        if (action === 'Duch') { if (vosPlaceTargetOk(sim, i, card)) out.push(i); return; }
        if (!isInPlay(q)) return;
        switch (action) {
            case 'SHOOT':
                if (computeCanHit(sim, commandedIdx, i, bangEffectReach(card))) out.push(i);
                break;
            case 'Panika!':
                if (hasCards(q) && computeDistance(sim, commandedIdx, i) <= 1) out.push(i);
                break;
            case 'Cat Balou':
                if (hasCards(q)) out.push(i);
                break;
            case 'Duel':
                if (!isVosGhost(q)) out.push(i);   // Duch život ztratit nemůže
                break;
            case 'Vězení':
                if (q.role !== 'Sheriff' && !(q.board || []).some(c => c.type === 'Vězení')) out.push(i);
                break;
            case 'Chřestýš':
            case 'Odměna':
                if (vosPlaceTargetOk(sim, i, card)) out.push(i);
                break;
            // Ozbrojení a nebezpeční – tytéž dotazy, kterými se ptá vlastní zahrání (playSpecialCard).
            case 'Šíp':
                if (adArrowTargets(sim, commandedIdx).includes(i)) out.push(i);
                break;
            case 'Squaw':
                if (adBoardTargets(sim, commandedIdx).includes(i)) out.push(i);
                break;
            case 'Bomba':
                if (adBombTargets(sim, commandedIdx).includes(i)) out.push(i);
                break;
            // Velká vlaková loupež – kdokoli jiný ve hře (bez vzdálenosti).
            case 'Vlaková loupež':
                if (gtrRobberyTargetOk(sim, commandedIdx, i)) out.push(i);
                break;
            default:
                break;
        }
    });
    return out;
}

// Smí se TENHLE druh karty poručit TOMUHLE hráči? (FAQ Q04: akce musí být pro něj
// proveditelná – nejde poručit výstřel mimo jeho dostřel.)
function dorothyPlayerOk(state, myIndex, card, commandedIdx, sim = null) {
    if (commandedIdx === myIndex) return false;   // „vybrat hráče" = jiného než sebe
    const p = state.players && state.players[commandedIdx];
    if (!p || !isInPlay(p)) return false;
    if (!dorothyCommandable(card)) return false;
    if (dorothyDone(state, card.name, commandedIdx)) return false;
    sim = sim || dorothyAsIf(state, commandedIdx);
    if (cardPlayability(sim, sim.players[commandedIdx], commandedIdx, card) !== true) return false;
    if (DOROTHY_AIMED.includes(dorothyAction(state, commandedIdx, card, sim)) &&
        dorothyTargets(state, commandedIdx, card, sim).length === 0) return false;
    return true;
}

// Celá nabídka poručení: [{ card, players: [seat…] }, …], nebo null když teď nejde nic.
// `kinds` = katalog DRUHŮ karet (distinctCardKinds, logic/entities.js) – server ho staví
// z dat balíčku, klient z Phaser cache, bot z GameState.
function dorothyOffer(state, myIndex, kinds) {
    if (!dorothyReady(state, myIndex)) return null;
    const out = [];
    const sims = (state.players || []).map((p, j) => j === myIndex ? null : dorothyAsIf(state, j));
    (kinds || []).forEach(card => {
        if (!dorothyCommandable(card)) return;
        const players = [];
        (state.players || []).forEach((p, j) => {
            if (dorothyPlayerOk(state, myIndex, card, j, sims[j])) players.push(j);
        });
        if (players.length) out.push({ card, players });
    });
    return out.length ? out : null;
}

// Je opakování právě teď k dispozici? (Je co opakovat, je čím zaplatit a – potřebuje-li
// efekt cíl – je i na koho.) Podle toho se kreslí tlačítko a rozhoduje bot.
function lvkOffer(state, me, myIndex) {
    const lb = lvkRepeat(state, me, myIndex);
    if (!lb) return null;
    if (!(me.hand || []).some(c => lvkPayOk(state, me, myIndex, c))) return null;
    if (lb.aim && !state.players.some((p, i) => lvkTargetOk(state, me, myIndex, i))) return null;
    return lb;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { cardPlayability, nativePlayInTurn, lawForcedCard, lawSelfShootOnly, lawLocksOther,
                       lawProtectedCard, lawHandcuffsSuit, willPayOk, willOffer,
                       rouletteDiscardable, rouletteHasCard, rouletteBarrelChecks,
                       playsAsBang, playsAsMissed, showdownBangOk, preacherBlocks, bigSpencerBlocked,
                       lematBangOk, altBangOk, isBangCardPlay, isMissedCard,
                       aimOk, aimCardFor, aimPartnerOk, aimPartners, fanningOk,
                       turnActionForCard,
                       bangCardFromHand, bangLimitFree, bangAtPlayerOk,
                       adBandWith, adBandCards, adBandArmOk,
                       ricochetOffer, ricochetTargetOk, ricochetAvailable, sniperOffer, sniperTargetOk,
                       lvkRepeat, lvkPayOk, lvkReach, lvkTargetOk, lvkOffer, repeatAimOk, gtrBagOk, gtrBagTargetOk,
                       roseRightNeighbor, roseSwapOffer,
                       dorothyCommandable, dorothyBudget, dorothyDone, dorothyReady,
                       dorothyAsIf, dorothyAction, dorothyNeedsTarget, dorothyTargets,
                       dorothyPlayerOk, dorothyOffer, DOROTHY_AIMED };
}
