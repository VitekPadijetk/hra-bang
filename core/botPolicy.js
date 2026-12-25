// core/botPolicy.js — „mozek" počítačového hráče. ČISTÁ logika bez Phaseru/DOM/socketu
// a bez závislosti na instanci GameState: pracuje nad prostým stavem (stejný tvar jako
// `room.gameState` / payload klienta). Izomorfní (globál v prohlížeči, require v Node/testech).
//
// Dvě veřejné funkce:
//   pendingActor(state)                 -> { idx, kind } | null   — na koho a na jaké rozhodnutí hra čeká
//   decideBotAction(state, i, beliefs)  -> { event, payload } | null — JEDNA akce bota (jako socket událost)
//
// Driver (server/bots.js) volá pendingActor, aby zjistil, zda je „na tahu" bot; pokud ano,
// spočítá `beliefs` (core/beliefs.js) a zavolá decideBotAction; výsledek vystřelí přes stejný
// handler jako člověk. Každý tick = jedna atomická akce; po broadcastu se vyhodnotí znovu.
//
// SKRYTÉ ROLE: bot NEČTE `p.role` ostatních. Cílení jede přes `beliefs` (odhad rolí z
// veřejných informací + chování), takže bot nestřílí na pravděpodobné spojence a míří na
// pravděpodobné nepřátele – aniž by „viděl", kdo je kdo. Jediné legální čtení cizí `role`
// je veřejný šerif (hvězda), a to jen tam, kde ho zná i člověk (Vězení nesmí na šerifa).
//
// INVARIANT „bot se nikdy nezasekne": pro každý `kind` musí decideBotAction vrátit legální
// terminální akci (PLAY -> end_turn, RESPOND -> schytat zásah, atd.), jinak by hra jen botů zamrzla.

// Znovupoužití čistých helperů, které už vynucuje klient (stejná pravidla pro bota i člověka).
if (typeof require === 'function') {
    if (typeof computeDistance === 'undefined') {
        const __d = require('./distance.js');
        globalThis.computeDistance = __d.computeDistance;
        globalThis.computeCanHit = __d.computeCanHit;
        globalThis.bangEffectReach = __d.bangEffectReach;
        globalThis.effectiveCharacter = __d.effectiveCharacter;
    }
    // Samostatný guard – viz stejná poznámka u suitBlockedFor níž.
    if (typeof hasAbility === 'undefined') {
        const __ab = require('./distance.js');
        globalThis.hasAbility = __ab.hasAbility;
        globalThis.abilitiesOf = __ab.abilitiesOf;
    }
    if (typeof isInPlay === 'undefined') {
        globalThis.isInPlay = require('./distance.js').isInPlay;
    }
    // Stínoví pistolníci: „smí se léčit?" (stín ne) – samostatný guard, přibyl později.
    if (typeof canHeal === 'undefined') {
        globalThis.canHeal = require('./distance.js').canHeal;
    }
    // Stínový odpadlík (Stínoví pistolníci) střílí za stranu, ke které se přidal.
    if (typeof teamRole === 'undefined') {
        globalThis.teamRole = require('./roles.js').teamRole;
    }
    if (typeof actingIdx === 'undefined') {
        globalThis.actingIdx = require('./distance.js').actingIdx;
    }
    if (typeof inPlayCount === 'undefined') {
        globalThis.inPlayCount = require('./distance.js').inPlayCount;
    }
    if (typeof cardPlayability === 'undefined') {
        globalThis.cardPlayability = require('./playability.js').cardPlayability;
    }
    // Právo západu (Fistful) – samostatný guard: kdo načte playability.js dřív, doplnil
    // by si jen cardPlayability.
    if (typeof lawForcedCard === 'undefined') {
        globalThis.lawForcedCard = require('./playability.js').lawForcedCard;
    }
    if (typeof lawProtectedCard === 'undefined') {
        globalThis.lawProtectedCard = require('./playability.js').lawProtectedCard;
    }
    if (typeof lawLocksOther === 'undefined') {
        globalThis.lawLocksOther = require('./playability.js').lawLocksOther;
    }
    if (typeof lawHandcuffsSuit === 'undefined') {
        globalThis.lawHandcuffsSuit = require('./playability.js').lawHandcuffsSuit;
    }
    // Uncle Will (Fistful) – samostatný guard ze stejného důvodu.
    if (typeof willOffer === 'undefined') {
        globalThis.willOffer = require('./playability.js').willOffer;
        globalThis.willPayOk = require('./playability.js').willPayOk;
    }
    // Ruská ruleta (Fistful) – samostatný guard ze stejného důvodu.
    if (typeof rouletteDiscardable === 'undefined') {
        globalThis.rouletteDiscardable = require('./playability.js').rouletteDiscardable;
    }
    // Cíl Odstřelovače (i se Soukromým vozem) – vlastní guard: sniperOffer už mohl
    // nastavit logic.js a blok níž by se pak přeskočil.
    if (typeof sniperTargetOk === 'undefined') {
        globalThis.sniperTargetOk = require('./playability.js').sniperTargetOk;
    }
    // Odstřelovač a Odražená střela (Fistful) – tytéž helpery jako server i klient.
    if (typeof sniperOffer === 'undefined') {
        const __pl2 = require('./playability.js');
        globalThis.sniperOffer = __pl2.sniperOffer;
        globalThis.ricochetOffer = __pl2.ricochetOffer;
        globalThis.ricochetTargetOk = __pl2.ricochetTargetOk;
        globalThis.ricochetAvailable = __pl2.ricochetAvailable;
        globalThis.bangCardFromHand = __pl2.bangCardFromHand;
        globalThis.bangLimitFree = __pl2.bangLimitFree;
        globalThis.bangAtPlayerOk = __pl2.bangAtPlayerOk;
    }
    // Ozbrojení a nebezpeční – Bandalír (bug V). Vlastní guard: logic.js si bere jen část.
    if (typeof adBandArmOk === 'undefined') {
        const __plB = require('./playability.js');
        globalThis.adBandArmOk = __plB.adBandArmOk;
        globalThis.adBandWith = __plB.adBandWith;
        globalThis.adBandCards = __plB.adBandCards;
    }
    // Divoký západ – Zúčtování: „co se počítá za kartu Bang! / Vedle!" a „smí se karta
    // zahrát ve své VLASTNÍ roli". Samostatný guard ze stejného důvodu jako výš.
    // Každý svůj guard: logic.js si z playability.js bere jen playsAsBang/playsAsMissed,
    // takže společná podmínka by zbytek tiše přeskočila.
    if (typeof playsAsBang === 'undefined') {
        globalThis.playsAsBang = require('./playability.js').playsAsBang;
    }
    if (typeof playsAsMissed === 'undefined') {
        globalThis.playsAsMissed = require('./playability.js').playsAsMissed;
    }
    if (typeof preacherBlocks === 'undefined') {
        globalThis.preacherBlocks = require('./playability.js').preacherBlocks;
    }
    if (typeof showdownBangOk === 'undefined') {
        globalThis.showdownBangOk = require('./playability.js').showdownBangOk;
    }
    // Údolí stínů – Lemat (libovolná karta jako BANG!) a karty vykládané před hráče.
    if (typeof altBangOk === 'undefined') {
        globalThis.altBangOk = require('./playability.js').altBangOk;
    }
    if (typeof lematActive === 'undefined') {
        const __vos = require('./valley.js');
        globalThis.lematActive = __vos.lematActive;
        globalThis.vosPlaceTargetOk = __vos.vosPlaceTargetOk;
    }
    // Údolí stínů (F5) – karta Duch.
    if (typeof isVosGhost === 'undefined') {
        const __vg = require('./distance.js');
        globalThis.isVosGhost = __vg.isVosGhost;
        globalThis.staysInPlay = __vg.staysInPlay;
        globalThis.hasDuchCard = __vg.hasDuchCard;
    }
    // Údolí stínů (F2) – Colorado Bill: pikový BANG! nejde zrušit.
    if (typeof vosUnavoidable === 'undefined') {
        globalThis.vosUnavoidable = require('./valley.js').vosUnavoidable;
    }
    // Údolí stínů (F3) – Roztříštěná kulka, Evelyn Shebang a Dvojitá rána.
    if (typeof fanningTargets === 'undefined') {
        globalThis.fanningTargets = require('./valley.js').fanningTargets;
    }
    if (typeof evelynOffer === 'undefined') {
        const __vos3 = require('./valley.js');
        globalThis.evelynOffer = __vos3.evelynOffer;
        globalThis.evelynTargets = __vos3.evelynTargets;
    }
    // Údolí stínů (F6) – okno úniku: Útěk a Mick Defender.
    if (typeof evadeOptions === 'undefined') {
        const __vos6 = require('./valley.js');
        globalThis.evadeOptions = __vos6.evadeOptions;
        globalThis.escapeRespondOk = __vos6.escapeRespondOk;
    }
    // Údolí stínů (F8) – okno záchrany: Obětavý skok.
    if (typeof saveRewardHandCount === 'undefined') {
        globalThis.saveRewardHandCount = require('./valley.js').saveRewardHandCount;
    }
    // Údolí stínů (F9) – Henry Block: kdo mu vezme kartu, je cílem jeho BANG!.
    if (typeof henryFires === 'undefined') {
        globalThis.henryFires = require('./valley.js').henryFires;
    }
    if (typeof aimCardFor === 'undefined') {
        globalThis.aimCardFor = require('./playability.js').aimCardFor;
    }
    // Divoký západ – Lee Van Kliff: „je co opakovat, čím zaplatit a na koho".
    if (typeof lvkOffer === 'undefined') {
        const __pl3 = require('./playability.js');
        globalThis.lvkOffer = __pl3.lvkOffer;
        globalThis.lvkPayOk = __pl3.lvkPayOk;
        globalThis.lvkTargetOk = __pl3.lvkTargetOk;
    }
    // Divoký západ – Lady Růže z Texasu: „smí se teď měnit místo a s kým".
    if (typeof roseSwapOffer === 'undefined') {
        globalThis.roseSwapOffer = require('./playability.js').roseSwapOffer;
    }
    // Divoký západ – Zuřivá Doroty: „co jde poručit, komu a s jakým cílem".
    if (typeof dorothyOffer === 'undefined') {
        const __pl4 = require('./playability.js');
        globalThis.dorothyOffer = __pl4.dorothyOffer;
        globalThis.dorothyTargets = __pl4.dorothyTargets;
    }
    if (typeof nativePlayInTurn === 'undefined') {
        globalThis.nativePlayInTurn = require('./playability.js').nativePlayInTurn;
    }
    if (typeof turnActionForCard === 'undefined') {
        globalThis.turnActionForCard = require('./playability.js').turnActionForCard;
    }
    if (typeof getActionForCard === 'undefined') {
        globalThis.getActionForCard = require('./cardRules.js').getActionForCard;
    }
    if (typeof isBlueCard === 'undefined') {
        globalThis.isBlueCard = require('./cardRules.js').isBlueCard;
    }
    if (typeof daltonsCardOk === 'undefined') {
        globalThis.daltonsCardOk = require('./cardRules.js').daltonsCardOk;
    }
    if (typeof pendingActor === 'undefined') {
        globalThis.pendingActor = require('./pending.js').pendingActor;
    }
    // Údolí stínů – kolečko voleb: na víc hráčů se čeká naráz (samostatný guard).
    if (typeof pendingActors === 'undefined') {
        globalThis.pendingActors = require('./pending.js').pendingActors;
    }
    if (typeof effSuit === 'undefined') {
        const __hn = require('./highNoon.js');
        globalThis.eventActive = __hn.eventActive;
        globalThis.bangLimitFor = __hn.bangLimitFor;
        globalThis.bangBlockedFor = __hn.bangBlockedFor;
        globalThis.beerBlockedFor = __hn.beerBlockedFor;
        globalThis.effSuit = __hn.effSuit;
    }
    // Samostatný guard – viz stejná poznámka v playability.js.
    if (typeof suitBlockedFor === 'undefined') {
        globalThis.suitBlockedFor = require('./highNoon.js').suitBlockedFor;
    }
    if (typeof boardDeadFor === 'undefined') {
        globalThis.boardDeadFor = require('./highNoon.js').boardDeadFor;
    }
    // Ozbrojení a nebezpeční – žetony nabití: kam dát, čím platit, co použít. Tytéž
    // predikáty jako server a klient (core/armed.js). Vlastní guard – logic.js i
    // playability.js si z armed.js berou jen část.
    if (typeof adUseOk === 'undefined' || typeof adSources === 'undefined') {
        const __ad = require('./armed.js');
        globalThis.adPlaceTargets = __ad.adPlaceTargets;
        globalThis.adSources = __ad.adSources;
        globalThis.adUpgradeMax = __ad.adUpgradeMax;
        globalThis.adUpgradeCost = __ad.adUpgradeCost;
        globalThis.adUseOk = __ad.adUseOk;
        globalThis.adCardsInPlay = __ad.adCardsInPlay;
        globalThis.adArmOk = __ad.adArmOk;
    }
    if (typeof adCrateOk === 'undefined') {
        const __ad = require('./armed.js');
        globalThis.adCrateOk = __ad.adCrateOk;
        globalThis.adMuted = __ad.adMuted;
        globalThis.adWeaponOf = __ad.adWeaponOf;
        globalThis.adWeaponSpecialOk = __ad.adWeaponSpecialOk;
        globalThis.adQuickTargets = __ad.adQuickTargets;
        globalThis.adMexicaliOk = __ad.adMexicaliOk;
        globalThis.adSources = __ad.adSources;
        globalThis.AD_MEXICALI_COST = __ad.AD_MEXICALI_COST;
    }
    if (typeof adFrankieSources === 'undefined') {
        const __ad3 = require('./armed.js');
        globalThis.adArrowTargets = __ad3.adArrowTargets;
        globalThis.adBoardTargets = __ad3.adBoardTargets;
        globalThis.adLockPickTargets = __ad3.adLockPickTargets;
        globalThis.adUseTargets = __ad3.adUseTargets;
        globalThis.adRustOk = __ad3.adRustOk;
        globalThis.adBassOk = __ad3.adBassOk;
        globalThis.adBassCardOk = __ad3.adBassCardOk;
        globalThis.adFrankieOk = __ad3.adFrankieOk;
        globalThis.adFrankieSources = __ad3.adFrankieSources;
        globalThis.adRingoOk = __ad3.adRingoOk;
        globalThis.adPlaceTargetsFrom = __ad3.adPlaceTargetsFrom;
    }
    if (typeof adBombTargets === 'undefined' || typeof adBombPassTargets === 'undefined') {
        const __ad4 = require('./armed.js');
        globalThis.adBombCard = __ad4.adBombCard;
        globalThis.adBombTargets = __ad4.adBombTargets;
        globalThis.adBombPassTargets = __ad4.adBombPassTargets;
    }
    if (typeof adCheckVerdict === 'undefined') {
        globalThis.adCheckVerdict = require('./armed.js').adCheckVerdict;
    }
    if (typeof adAbigailRespondOk === 'undefined') {
        const __ad6 = require('./armed.js');
        globalThis.adAbigailRespondOk = __ad6.adAbigailRespondOk;
        globalThis.AD_AL_COST = __ad6.AD_AL_COST;
    }
    // Zlatá horečka – obchod: „smí se koupit / donutit odhodit / vyměnit Pivo za valoun".
    // Stejné predikáty, jaké vynucuje server i klient (core/goldRush.js).
    if (typeof gearBuyOk === 'undefined') {
        const __gr = require('./goldRush.js');
        globalThis.goldRushOn = __gr.goldRushOn;
        globalThis.gearBuyOk = __gr.gearBuyOk;
        globalThis.gearCostFor = __gr.gearCostFor;
        globalThis.gearForceOk = __gr.gearForceOk;
        globalThis.gearForceCost = __gr.gearForceCost;
        globalThis.beerNuggetOk = __gr.beerNuggetOk;
        globalThis.hasGearFor = __gr.hasGearFor;
        globalThis.gearPanOk = __gr.gearPanOk;
        globalThis.gearRucksackOk = __gr.gearRucksackOk;
        globalThis.gearRucksackSaveOk = __gr.gearRucksackSaveOk;
    }
    // Samostatný guard: logic.js si z goldRush.js bere jen část (režimy Láhve/Komplice),
    // takže by blok výš hlídaný gearBuyOk mohl zbytek přeskočit – a naopak.
    if (typeof gearModesOf === 'undefined' || typeof gearModeTargets === 'undefined') {
        const __gr2 = require('./goldRush.js');
        globalThis.gearModesOf = __gr2.gearModesOf;
        globalThis.gearModeTargets = __gr2.gearModeTargets;
    }
    // …a Wanted (fáze 5) si logic.js bere taky jen napůl – vlastní guard ze stejného důvodu.
    if (typeof gearAimedBlack === 'undefined') {
        const __gr3 = require('./goldRush.js');
        globalThis.gearAimedBlack = __gr3.gearAimedBlack;
        globalThis.gearBlackTargets = __gr3.gearBlackTargets;
    }
    // Šetření na lepší kartu (fáze 8) potřebuje DŮVOD odmítnutí nákupu – vlastní guard
    // ze stejného důvodu jako u bloků výš.
    if (typeof gearBuyReason === 'undefined') {
        globalThis.gearBuyReason = require('./goldRush.js').gearBuyReason;
    }
    // Postavy rozšíření (fáze 6) – vlastní guard ze stejného důvodu jako u tří bloků výš.
    if (typeof joshUsesThisTurn === 'undefined') {
        const __gr4 = require('./goldRush.js');
        globalThis.jackyMurietaOk = __gr4.jackyMurietaOk;
        globalThis.jackyTargets = __gr4.jackyTargets;
        globalThis.joshMcCloudOk = __gr4.joshMcCloudOk;
        globalThis.joshUsesThisTurn = __gr4.joshUsesThisTurn;
        globalThis.raddieSnakeOk = __gr4.raddieSnakeOk;
        globalThis.JACKY_COST = __gr4.JACKY_COST;
        globalThis.JOSH_COST = __gr4.JOSH_COST;
    }
    // Velká vlaková loupež – braní vagonů a ochranné vagony (core/trainRobbery.js).
    if (typeof gtrTakeOptions === 'undefined') {
        const __gtr = require('./trainRobbery.js');
        Object.keys(__gtr).forEach(k => { if (typeof globalThis[k] === 'undefined') globalThis[k] = __gtr[k]; });
    }
    // …a Pytel peněz (kopie vrchní hnědé karty odhozu, core/playability.js).
    if (typeof gtrBagTargetOk === 'undefined') {
        const __plG = require('./playability.js');
        globalThis.gtrBagOk = __plG.gtrBagOk;
        globalThis.gtrBagTargetOk = __plG.gtrBagTargetOk;
    }
    if (typeof computeBeliefs === 'undefined') {
        const __b = require('./beliefs.js');
        globalThis.ROLES = __b.ROLES;
        globalThis.computeBeliefs = __b.computeBeliefs;
        globalThis.expectedHostility = __b.expectedHostility;
        globalThis.enemyProbability = __b.enemyProbability;
        globalThis.roleHostility = __b.roleHostility;
        globalThis.estimateOutlawsAlive = __b.estimateOutlawsAlive;
        globalThis.estimateDeputiesAlive = __b.estimateDeputiesAlive;
        globalThis.estimateOtherRenegadesAlive = __b.estimateOtherRenegadesAlive;
    }
}

// ── Konstanty typů karet (řetězce shodné s logic/entities.js) ────────────────
const T = {
    BANG: 'Bang!', MISSED: 'Vedle!', BEER: 'Pivo', SALOON: 'Salon',
    STAGECOACH: 'Dostavník', WELLS_FARGO: 'Wells Fargo', STORE: 'Hokynářství',
    WEAPON: 'Zbraň', EQUIPMENT: 'Vybavení', BARREL: 'Barel', DYNAMITE: 'Dynamit',
    JAIL: 'Vězení', PANIC: 'Panika!', CAT_BALOU: 'Cat Balou', DUEL: 'Duel',
    GATLING: 'Kulomet', INDIANS: 'Indiáni!', UHYB: 'Úhyb',
    // Údolí stínů
    LAST_CALL: 'Poslední pivo', RATTLESNAKE: 'Chřestýš', BOUNTY: 'Odměna',
    BACKFIRE: 'Opětovná palba', FANNING: 'Roztříštěná kulka', AIM: 'Dvojitá rána',
    BANDIDOS: 'Divoká banda', TORNADO: 'Tornádo', POKER: 'Poker', DUCH: 'Duch',
    ESCAPE: 'Útěk', SAVED: 'Obětavý skok',
};

// ── Velká vlaková loupež – ceník vagonů a platba (plán §6) ───────────────────
// Kolik vagon hráči `idx` přinese (0 = nebrat). „Odhoď" a reakční vagony zatím efekt
// nemají (V3), takže jen leží – dají se ukrást nebo jimi platit modrou kartou.
// Vrací { value, placeOn } (placeOn = před koho vyložit; null = nevykládat).
function gtrCarValue(state, idx, car, beliefs) {
    const me = state.players[idx];
    if (!car || !me) return { value: 0, placeOn: null };
    switch (car.effect) {
        case 'GTR_OBSERVATION': return { value: 7, placeOn: idx };
        case 'GTR_DINING': return { value: me.health < me.maxHealth ? 6 : 4, placeOn: idx };
        case 'GTR_PRISONER': return { value: 4, placeOn: idx };
        case 'GTR_PRIVATE': return { value: me.hand.length <= 3 ? 4 : 2, placeOn: idx };
        case 'GTR_LUMBER': {
            // „Na kohokoli": nepříteli, kterému to nejvíc vadí (nejvíc nepřátelský).
            const ok = gtrPlaceTargets(state, idx, car);
            const e = rankEnemies(state, idx, beliefs, false).find(x => ok.includes(x.idx));
            return e ? { value: 5, placeOn: e.idx } : { value: 0, placeOn: null };
        }
        case 'GTR_GHOST_CAR': {
            // Vagon duchů: sobě (pojistka proti vyřazení), šerif ho mít nesmí – ten ho dá
            // spojenci, kterému hrozí smrt nejvíc (gtrGhostTarget).
            const to = gtrGhostTarget(state, idx, car, beliefs);
            if (to === idx) return { value: me.health <= 2 ? 7 : 5, placeOn: idx };
            return to != null ? { value: 3, placeOn: to } : { value: 0, placeOn: null };
        }
        default: return { value: 2, placeOn: idx };
    }
}

// Cena karty, kterou bot platí: z ruky keepScore, ze stolu podle užitku pro majitele
// (vlastní Vězení / Dynamit = zbavit se ho je zisk). Poslední Vedle! v ohrožení a Pivo
// na posledním životě nedává nikdy (null).
function gtrPayCost(state, idx, card, beliefs) {
    const me = state.players[idx];
    const inHand = (me.hand || []).includes(card);
    if (inHand) {
        if (card.type === T.MISSED && me.health <= 2 &&
            me.hand.filter(c => c && c.type === T.MISSED).length <= 1) return null;
        if (card.type === T.BEER && me.health <= 1) return null;
        return keepScore(card);
    }
    // Vlastní vagon, který hráči slouží, stojí při platbě aspoň tolik, kolik by měl ve
    // vlaku (gtrCarValue × 2 jako v gtrBotTake). Jinak bot „vydělal" na výměně vagonu za
    // stejně cenný vagon a Benny Brawler (bez limitu) je točil dokola celý tah (soak V7b).
    const base = 3 * boardCardValue(card);   // i vagon (boardCardValue: Plošinový vůz škodí)
    if (card.railcar) {
        const cv = gtrCarValue(state, idx, card, beliefs);
        if (cv.placeOn === idx) return Math.max(base, cv.value * 2);
    }
    return base;
}

// Nejlevnější platba ceny stanice: { ids, cost } nebo null.
function gtrBotPay(state, idx, cost, beliefs) {
    const me = state.players[idx];
    if (cost === 'LIFE') return gtrLifePayOk(state, idx) && me.health >= 3 ? { ids: [], cost: 8 } : null;
    const priced = gtrPayCandidates(state, idx, cost)
        .map(c => ({ c, v: gtrPayCost(state, idx, c, beliefs) }))
        .filter(x => x.v != null)
        .sort((a, b) => a.v - b.v);
    const need = gtrPayCount(cost);
    if (priced.length < need) return null;
    const pick = priced.slice(0, need);
    const ids = pick.map(x => x.c.id);
    if (!gtrPayOk(state, idx, cost, ids)) return null;
    return { ids, cost: pick.reduce((s, x) => s + x.v, 0) };
}

// Vyplatí se teď hráči `idx` konečná s Ironhorse? Střílí na každého (i na něj), takže
// jen když je u stolu víc nepřátel než spojenců (aspoň jeden) a sám vydrží (≥ 3 životy).
// Jediná odpověď pro všechno, co vlak dotlačí na konečnou: Příští stanice, Plnou parou
// vpřed, Zippy Roy i posun zdarma při braní vagonu.
function gtrIronGood(state, idx, beliefs) {
    const me = state.players[idx];
    if (!me || !state.gtrTrain || state.gtrTrain.loco !== 'IRONHORSE' || me.health < 3) return false;
    let pos = 0, neg = 0;
    state.players.forEach((p, i) => {
        if (i === idx || !isInPlay(p)) return;
        const h = hostilityOf(state, idx, i, beliefs);
        if (h > ENEMY_EPS) pos++; else if (h < -ENEMY_EPS) neg++;
    });
    return pos >= 1 && pos > neg;
}

// Nejlepší vagon, který jde teď vzít (ptá se gtrTakeOptions – tentýž dotaz jako server
// a klient, jinak by server akci mlčky odmítl a hra botů se zasekla). Vrací
// { score, payload } nebo null. Skóre je nízké: vagon se bere, až když není nic lepšího.
function gtrBotTake(state, idx, beliefs) {
    let best = null;
    if (!state.gtrTrain) return null;
    // Posun zdarma z předposlední stanice dotlačí vlak na konečnou (po vzetí vagonu):
    // s Ironhorse, který se nevyplatí, by bot střelil sám na sebe i na spojence – takový
    // posun nedělá vůbec (jako Příští stanice a Zippy); Leland rozdá kartu i nepřátelům.
    // Jinak je posun jen drobná cena za lepší dvojici.
    const endsLine = state.gtrTrain.pos + 1 >= (state.gtrStationCount || 0);
    const iron = state.gtrTrain.loco === 'IRONHORSE';
    const advBlocked = endsLine && iron && !gtrIronGood(state, idx, beliefs);
    const advCost = !endsLine ? 0.5 : iron ? -2 : 1.5;
    gtrTakeOptions(state, idx).forEach(o => {
        if (o.advance && advBlocked) return;
        const car = state.gtrTrain.cars[o.carIdx];
        const st = state.gtrStations[o.station];
        const cv = gtrCarValue(state, idx, car, beliefs);
        if (!cv.value || cv.placeOn == null) return;
        if (!gtrPlaceTargets(state, idx, car).includes(cv.placeOn)) return;
        const pay = gtrBotPay(state, idx, st.cost, beliefs);
        if (!pay) return;
        // Bonus za výhodný Ironhorse jen přidává k braní, které se vyplatí samo – jinak by
        // Benny Brawler měnil vagon za stejně cenný jen kvůli posunu.
        const base = cv.value * 2 - pay.cost;
        const gain = base - (o.advance ? advCost : 0);
        if (base <= 0 || gain <= 0) return;
        const score = 10 + Math.min(gain, 14);
        if (best && best.score >= score) return;
        best = { score, payload: { carIdx: o.carIdx, advance: o.advance, pay: pay.ids,
                                   ...(car.placeAny ? { placeOn: cv.placeOn } : {}) } };
    });
    // Sancho: libovolný vagon zdarma (gtrSanchoOptions – tentýž dotaz jako server). Bez
    // platby vychází vždycky líp než placené braní, posun zdarma jen tehdy, když nic jiného
    // nedá (posun bez důvodu by jen popohnal hodiny).
    gtrSanchoOptions(state, idx).forEach(o => {
        if (o.advance && advBlocked) return;
        const car = state.gtrTrain.cars[o.carIdx];
        const cv = gtrCarValue(state, idx, car, beliefs);
        if (!cv.value || cv.placeOn == null) return;
        if (!gtrPlaceTargets(state, idx, car).includes(cv.placeOn)) return;
        const gain = cv.value * 2 - (o.advance ? advCost : 0);
        if (gain <= 0) return;
        const score = 10 + Math.min(gain, 14);
        if (best && best.score >= score) return;
        best = { score, payload: { carIdx: o.carIdx, advance: o.advance, mode: 'sancho', pay: [],
                                   ...(car.placeAny ? { placeOn: cv.placeOn } : {}) } };
    });
    return best;
}

// ── Velká vlaková loupež – Sgt. Blaze (V6d) ─────────────────────────────────────
// Koho vyjmout z hromadného efektu: ze škodlivého (`bad`) spojence s nejmíň životy (nebo
// sebe), z prospěšného (`good` – Saloon, Hokynářství, Leland) nejnebezpečnějšího
// nepřítele. Vrací sedadlo, nebo null.
function gtrBotBlazeExempt(state, idx, beliefs, kind) {
    const ok = (i) => gtrBlazePickOk(state, idx, i);
    if (kind === 'good') {
        const e = rankEnemies(state, idx, beliefs, false).find(x => ok(x.idx));
        return e ? e.idx : null;
    }
    let best = ok(idx) ? idx : null;
    state.players.forEach((p, i) => {
        if (i === idx || !ok(i) || hostilityOf(state, idx, i, beliefs) >= -ENEMY_EPS) return;
        if (best == null || p.health < state.players[best].health) best = i;
    });
    return best;
}

// Zahrání karty / aktivace s hromadným efektem → přidá volbu Sgt. Blaze (`exempt`).
// Karta se pozná z payloadu (ruka / stůl), druh efektu říká gtrBlazeKind (core/trainRobbery.js).
function gtrBotBlazeWrap(state, idx, beliefs, act) {
    if (!act || !act.payload || !gtrBlazePickOk(state, idx, idx)) return act;
    const me = state.players[idx];
    const pl = act.payload;
    let card = null;
    if (act.event === 'play_card') card = me.hand[typeof pl === 'object' ? pl.index : pl];
    else if (act.event === 'play_special' || act.event === 'discard_extra_choose') card = me.hand[pl.cardIdx];
    else if (act.event === 'activate_green_card') card = (me.board || []).find(c => c && c.id === pl.cardId);
    if (!card || typeof pl !== 'object') return act;
    const kind = gtrBlazeKind(state, card);
    if (!kind) return act;
    const ex = gtrBotBlazeExempt(state, idx, beliefs, kind);
    return ex == null ? act : { ...act, payload: { ...pl, exempt: ex } };
}

// ── Velká vlaková loupež – Evan Babbit (V6c) ────────────────────────────────────
// Odklonit BANG! na nepřítele ve vzdálenosti 1 (gtrEvanTargets – tentýž dotaz jako
// server). Platí nejlevnější kartou barvy BANG!; Vedle! obětuje, jen když jinou nemá
// (Vedle! by výstřel zrušilo taky – odklon ho ale navíc pošle nepříteli).
function gtrBotEvan(state, idx, beliefs) {
    if (!gtrEvanOk(state, idx, null)) return null;
    const tg = gtrEvanTargets(state, idx);
    const e = rankEnemies(state, idx, beliefs, false).find(x => tg.includes(x.idx));
    if (!e) return null;
    const card = gtrEvanCards(state, idx).slice().sort((a, b) => keepScore(a) - keepScore(b))[0];
    if (!card) return null;
    return { cardId: card.id, toIdx: e.idx };
}

// ── Velká vlaková loupež – Pytel peněz (V5) ─────────────────────────────────────
// Co kopie vrchní hnědé karty odhozu dá: { score, aim, targetIdx } nebo null. Útoky na
// nepřítele (rankEnemies), léčení jen zraněného, plošné efekty jen s převahou nepřátel,
// líznutí vždycky. `any` = vynucené zahrání (Právo západu) – vezme první platný cíl.
function gtrBotBag(state, idx, beliefs, any) {
    const me = state.players[idx];
    if (!gtrBagOk(state, me, idx)) return null;
    const spec = gtrBagSpec(state);
    const ok = (i) => gtrBagTargetOk(state, me, idx, i);
    if (spec.aim) {
        if (spec.aim === 'heal') {
            const t = canHeal(me) && me.health < me.maxHealth ? idx : -1;
            if (t !== -1 && ok(t)) return { score: 24, aim: true, targetIdx: t };
        } else {
            const e = rankEnemies(state, idx, beliefs, false).find(x => ok(x.idx));
            if (e) return { score: spec.aim === 'shoot' || spec.aim === 'knife' ? 40 : 28, aim: true, targetIdx: e.idx };
        }
        if (!any) return null;
        const t = (state.players || []).findIndex((p, i) => ok(i));
        return t === -1 ? null : { score: 1, aim: true, targetIdx: t };
    }
    const DRAW = ['STAGECOACH', 'WELLS_FARGO', 'AD_CARAVAN', 'GTR_NEXT_STOP', 'STORE'];
    const HEAL = ['BEER', 'LAST_CALL', 'SALOON', 'heal_self_2', 'AD_NIP'];
    const AOE = ['INDIANS', 'GATLING', 'BANDIDOS', 'TORNADO', 'POKER', 'GTR_WANTED', 'brawl'];
    // Kopie karet, které hýbou vlakem / stoly: volba jako u originálu, jen indexem Pytle.
    const bi = me.hand.findIndex(c => c && c.type === 'Pytel peněz');
    if (spec.effect === 'GTR_WATER') {
        let best = null;
        ((state.gtrTrain && state.gtrTrain.cars) || []).forEach((car, ci) => {
            if (!gtrWaterOk(state, idx, ci)) return;
            const tg = gtrPlaceTargets(state, idx, car);
            const cv = gtrCarValue(state, idx, car, beliefs);
            const good = !!cv.value && cv.placeOn != null && tg.includes(cv.placeOn);
            if (!good && !any) return;
            const v = good ? cv.value : 0;
            const on = good ? cv.placeOn : tg.includes(idx) ? idx : tg[0];
            if (on == null || (best && best.v >= v)) return;
            best = { v, payload: { index: bi, gtrCar: ci, ...(car.placeAny ? { placeOn: on } : {}) } };
        });
        return best ? { score: 14 + best.v, aim: false, act: { event: 'play_card', payload: best.payload } } : null;
    }
    if (spec.effect === 'GTR_SWITCH') {
        const sw = gtrBotSwitch(state, idx, beliefs, any);
        return sw ? { score: 12 + sw.gain, aim: false, act: { event: 'gtr_switch',
            payload: { cardIdx: bi, mineId: sw.mineId, targetIdx: sw.ti, theirsId: sw.theirsId } } } : null;
    }
    if (spec.effect === 'GTR_FULL_STEAM') {
        const good = gtrIronGood(state, idx, beliefs);
        return { score: good ? 24 : 5, aim: false,
                 act: { event: 'play_card', payload: { index: bi, fullSteam: good ? 'double' : 'cancel' } } };
    }
    if (DRAW.includes(spec.effect)) return { score: 30, aim: false };
    if (HEAL.includes(spec.effect) && canHeal(me) && me.health < me.maxHealth) return { score: 26, aim: false };
    if (AOE.includes(spec.effect)) {
        let pos = 0, neg = 0;
        state.players.forEach((p, i) => {
            if (i === idx || !isInPlay(p)) return;
            const h = hostilityOf(state, idx, i, beliefs);
            if (h > ENEMY_EPS) pos++; else if (h < -ENEMY_EPS) neg++;
        });
        if (pos >= 1 && pos > neg) return { score: 27, aim: false };
    }
    return any ? { score: 1, aim: false } : null;
}

// ── Velká vlaková loupež – Výhybka (V5) ─────────────────────────────────────────
// Zisk výměny: co dostanu minus co dám, a navíc co tím udělám cíli (nepříteli dát
// špatnou kartu / vzít dobrou je plus, spojenci naopak). `any` = vynucené zahrání –
// vrátí i ztrátovou výměnu.
function gtrBotSwitch(state, idx, beliefs, any) {
    let best = null;
    gtrSwitchPairs(state, idx).forEach(pr => {
        const me = state.players[idx], t = state.players[pr.ti];
        const mine = gtrSwitchCards(me).find(c => c.id === pr.mineId);
        const theirs = gtrSwitchCards(t).find(c => c.id === pr.theirsId);
        const h = hostilityOf(state, idx, pr.ti, beliefs);
        const swing = boardCardValue(theirs) - boardCardValue(mine);
        const gain = swing + (h > ENEMY_EPS ? swing : h < -ENEMY_EPS ? -swing : 0);
        if (!best || gain > best.gain) best = { ...pr, gain };
    });
    return best && (any || best.gain > 0) ? best : null;
}

// ── Velká vlaková loupež – použití vagonů ve vlastním tahu (V3) ──────────────
// Návrhy pro decidePlay: [{ score, intent }]. Každý cíl se ověřuje gtrUseOk – tentýž
// dotaz má server (gtrUseCar), takže bot nepošle akci, kterou by server mlčky odmítl.
// Zavazadlový a Služební/Spací vůz drží bot hlavně na obranu.
function gtrBotUses(state, idx, beliefs) {
    const out = [];
    const me = state.players[idx];
    if (!me || !gtrPlayTurnOk(state, idx) || lawForcedCard(state, me, idx)) return out;
    const act = (car, target) => ({ event: 'activate_green_card', payload: { playerIdx: idx, cardId: car.id, target } });
    const hostile = (i) => hostilityOf(state, idx, i, beliefs) > ENEMY_EPS;
    const friendly = (i) => i === idx || hostilityOf(state, idx, i, beliefs) < -ENEMY_EPS;
    (me.board || []).forEach(car => {
        if (!car || !car.railcar || !gtrUseOk(state, idx, car)) return;
        switch (car.effect) {
            case 'GTR_BAGGAGE': {
                // Jako BANG! navíc, když má bot čím se bránit i bez něj (Vedle! v ruce).
                const misses = (me.hand || []).filter(c => c && c.type === T.MISSED).length;
                if (!misses) return;
                const tgt = shootTargets(state, idx, beliefs)
                    .find(e => gtrUseOk(state, idx, car, { targetIdx: e.idx, gtr: 'bang' }));
                if (tgt) out.push({ score: 26, intent: act(car, { targetIdx: tgt.idx, gtr: 'bang' }) });
                return;
            }
            case 'GTR_SLEEPER': {
                // BANG! navíc za nejméně cennou modrou kartu (vlastní Vězení / Dynamit = zisk).
                const pay = gtrBlueSources(state, idx, car.id)
                    .map(c => ({ c, v: gtrBlueCost(me, c) })).sort((a, b) => a.v - b.v)[0];
                if (!pay || pay.v > 1) return;
                const tgt = shootTargets(state, idx, beliefs)
                    .find(e => gtrUseOk(state, idx, car, { targetIdx: e.idx, gtrPay: pay.c.id }));
                if (tgt) out.push({ score: 36 - pay.v * 4, intent: act(car, { targetIdx: tgt.idx, gtrPay: pay.c.id }) });
                return;
            }
            case 'GTR_PASSENGER': {
                const tgt = henryAwarePick(state, idx, rankEnemies(state, idx, beliefs, false),
                    e => _hasWorthTaking(state.players[e.idx]));
                if (!tgt) return;
                const a = chooseTargetCardArea(state.players[tgt.idx], T.PANIC);
                const target = { targetIdx: tgt.idx, area: a.area, boardIdx: a.cardIdx ?? 0 };
                if (gtrUseOk(state, idx, car, target)) out.push({ score: 24, intent: act(car, target) });
                return;
            }
            case 'GTR_COAL': {
                // Odhodit se MUSÍ, je-li co: vybere se vagon, jehož ztráta bota nejmíň bolí
                // (nepřítelův dobrý, vlastní Plošinový vůz…). Když by bolelo, nepoužije ho.
                const tg = gtrCoalTargets(state, car.id);
                if (!tg.length) { out.push({ score: 18, intent: act(car, null) }); return; }
                let best = null;
                tg.forEach(t => {
                    const c = state.players[t.targetIdx].board[t.boardIdx];
                    const v = boardCardValue(c);
                    const harm = friendly(t.targetIdx) ? v : hostile(t.targetIdx) ? -v : 0;
                    if (!best || harm < best.harm) best = { harm, t };
                });
                if (best && best.harm <= 0) out.push({ score: 22 - best.harm * 3, intent: act(car, best.t) });
                return;
            }
            case 'GTR_CATTLE': out.push({ score: 20, intent: act(car, null) }); return;
            case 'GTR_LOUNGE': out.push({ score: 22, intent: act(car, null) }); return;
            case 'GTR_MAIL': out.push({ score: 50, intent: act(car, null) }); return;
            case 'GTR_CIRCUS': {
                let pos = 0, neg = 0;
                state.players.forEach((p, i) => {
                    if (i === idx || !isInPlay(p)) return;
                    if (!((p.weapon && p.weapon.id !== -1) || (p.board || []).length)) return;
                    if (hostile(i)) pos++; else if (friendly(i)) neg++;
                });
                if (pos >= 1 && pos > neg) out.push({ score: 24, intent: act(car, null) });
                return;
            }
            case 'GTR_EXPRESS':
                // Tah navíc za ruku: jen s prázdnou (nebo jednou kartou v) rukou – až když už
                // není nic lepšího (nízké skóre, decidePlay vezme maximum).
                if ((me.hand || []).length <= 1) out.push({ score: 6, intent: act(car, null) });
                return;
            default: return;
        }
    });
    return out;
}

// Kolik bota stojí modrá karta, kterou platí Služební / Spací vůz. Z ruky je levnější než
// ze stolu (tam už slouží) – a kopie toho, co už leží na stole, nestojí nic.
function gtrBlueCost(me, c) {
    if (!(me.hand || []).includes(c)) return boardCardValue(c);
    if ((me.board || []).some(b => b && b.name === c.name)) return 0;
    return Math.max(0, boardCardValue(c)) * 0.75;
}

// Obrana vagonem (RESPOND): nejlevnější platba z gtrReactOptions, nebo null.
function gtrBotReact(state, idx) {
    const me = state.players[idx];
    const opts = gtrReactOptions(state, idx);
    if (!opts.length) return null;
    const card = (id) => (me.weapon && me.weapon.id === id) ? me.weapon
        : (me.board || []).find(c => c && c.id === id) || (me.hand || []).find(c => c && c.id === id);
    const best = opts.map(o => ({ o, v: gtrBlueCost(me, card(o.payId)) })).sort((a, b) => a.v - b.v)[0];
    return { event: 'respond_to_card', payload: { playerIdx: idx, cardIndex: null, boardCardId: best.o.payId,
                                                  ...(best.o.via !== best.o.payId ? { gtrVia: best.o.via } : {}) } };
}

// Komu bot vyloží Vagon duchů: sobě (není-li šerif), jinak spojenci – živému s nejmíň
// životy, pak vyřazenému (vrátí se do hry). Nepříteli nikdy; null = nikomu.
function gtrGhostTarget(state, idx, car, beliefs) {
    const ok = gtrPlaceTargets(state, idx, car);
    if (ok.includes(idx)) return idx;
    const allies = ok.filter(i => i !== idx && hostilityOf(state, idx, i, beliefs) < -ENEMY_EPS);
    allies.sort((a, b) => {
        const pa = state.players[a], pb = state.players[b];
        const la = staysInPlay(pa) ? pa.health : 99, lb = staysInPlay(pb) ? pb.health : 99;
        return la - lb;
    });
    return allies.length ? allies[0] : null;
}

// Bot ve fázích vagonů (Dobytčák, Poštovní, Salonní vůz, předání Vagonu duchů šerifem).
function gtrBotPhase(state, idx, kind, beliefs) {
    const me = state.players[idx];
    if (kind === 'GTR_GHOST_GIVE') {
        // Musí ho dát někomu: spojenci (gtrGhostTarget), jinak tomu nejméně nepřátelskému.
        const card = state.pendingGtrGhost.card;
        let to = gtrGhostTarget(state, idx, card, beliefs);
        if (to == null) {
            const ok = state.players.map((p, i) => i).filter(i => gtrGhostGiveOk(state, idx, i));
            ok.sort((a, b) => hostilityOf(state, idx, a, beliefs) - hostilityOf(state, idx, b, beliefs));
            to = ok.length ? ok[0] : null;
        }
        return { event: 'gtr_ghost_give', payload: { toIdx: to } };
    }
    if (kind === 'GTR_SHADE') {
        // Shade O'Connor: nejhorší kartu z ruky vymění, když za moc nestojí.
        const worst = (me.hand || []).filter(Boolean).slice().sort((a, b) => keepScore(a) - keepScore(b))[0];
        return { event: 'gtr_shade', payload: { cardId: worst && keepScore(worst) < 3 ? worst.id : null } };
    }
    if (kind === 'GTR_MAP') {
        // Mapa: horší z vrchních karet odhodí, když za moc nestojí (jinak nechá obě).
        const cards = (state.pendingGtrMap.cards || []).filter(Boolean);
        const worst = cards.slice().sort((a, b) => keepScore(a) - keepScore(b))[0];
        return { event: 'gtr_map', payload: { discardId: worst && keepScore(worst) < 3 ? worst.id : null } };
    }
    if (kind === 'GTR_ROBBERY') {
        // Vlaková loupež: za každou kartu ve hře odhodit, nebo schytat BANG!. Bot nastaví
        // kůži jen za cennou kartu (vagon, zbraň, Barel…), když má čím uhnout a život
        // navíc; špatné karty (Vězení, Dynamit) odhodí vždycky rád.
        const r = state.pendingGtrRobbery;
        const cards = gtrRobberyCards(me, r.done || []);
        const card = cards.slice().sort((a, b) => boardCardValue(b) - boardCardValue(a))[0];
        if (!card) return { event: 'gtr_robbery', payload: { cardId: null, bang: false } };
        const dodge = (me.hand || []).some(c => c && !c._placeholder && playsAsMissed(state, me, c));
        const bang = boardCardValue(card) >= 2 && me.health >= 3 && dodge;
        return { event: 'gtr_robbery', payload: { cardId: card.id, bang } };
    }
    if (kind === 'GTR_CATTLE') {
        const ids = state.pendingGtrCattle.cards;
        const pile = state.deck.discardPile || [];
        const best = ids.map(id => pile.find(c => c && c.id === id)).filter(Boolean)
            .sort((a, b) => keepScore(b) - keepScore(a))[0];
        return { event: 'gtr_cattle', payload: { cardId: best ? best.id : ids[0] } };
    }
    if (kind === 'GTR_MAIL') {
        const m = state.pendingGtrMail;
        const cards = m.cards.map(id => me.hand.find(c => c && c.id === id)).filter(Boolean);
        const worst = cards.sort((a, b) => keepScore(a) - keepScore(b))[0];
        // Spojenci (nejvíc přátelský); když žádný není, komukoli ve hře.
        const others = state.players.map((p, i) => i).filter(i => i !== idx && isInPlay(state.players[i]));
        others.sort((a, b) => hostilityOf(state, idx, a, beliefs) - hostilityOf(state, idx, b, beliefs));
        return { event: 'gtr_mail', payload: { cardId: worst ? worst.id : m.cards[0], toIdx: others[0] } };
    }
    if (kind === 'GTR_LOUNGE') {
        const l = state.pendingGtrLounge;
        const others = state.players.map((p, i) => i).filter(i => i !== idx && staysInPlay(state.players[i]));
        let best = null;
        const tryPick = (keepId, to) => {
            if (!gtrLoungeOk(state, idx, keepId, to)) return;
            const keep = l.cars.find(c => c.id === keepId);
            const give = l.cars.find(c => c.id !== keepId);
            let v = keep ? gtrCarValue(state, idx, keep, beliefs).value : 0;
            if (give && to != null) {
                // Plošinový vůz nepříteli, dobrý vagon spojenci.
                const h = hostilityOf(state, idx, to, beliefs);
                const gv = give.effect === 'GTR_LUMBER' ? -2 : 3;
                v += h > ENEMY_EPS ? -gv : h < -ENEMY_EPS ? gv : 0;
            }
            if (!best || v > best.v) best = { v, keepId, to };
        };
        l.cars.concat([null]).forEach(k => {
            others.forEach(to => tryPick(k ? k.id : null, to));
            if (k) tryPick(k.id, null);
        });
        return best ? { event: 'gtr_lounge', payload: { keepId: best.keepId, toIdx: best.to } } : null;
    }
    return null;
}

// Údolí stínů – má aspoň jeden jiný hráč ve hře kartu v ruce? (Divoká banda a Poker
// bez toho nic neudělají.)
function _vosOthersHoldCards(state, myIndex) {
    return state.players.some((p, i) => i !== myIndex && isInPlay(p) && (p.hand || []).length > 0);
}
// ── Zlatá horečka: co pro bota znamená koupené vybavení ──────────────────────
// Ocenění musí být PO MAJITELI (stejná past jako u boardCardValue): karta má cenu jen
// tehdy, když z ní bot něco má. Tabulka roste s fázemi plánu, stejně jako GEAR_READY
// (logic/goldRush.js) – druh, který ještě není hotový, se do obchodu vůbec nedostane.
const GEAR_VALUE = {
    ZH_PANAK: 12,          // +1 život komukoli (jen se zraněním, viz decidePlay)
    ZH_UNION_PACIFIC: 32,  // 4 karty za 4 valouny – skoro Wells Fargo
    // Pasivní černé vybavení (fáze 2). Leží před hráčem, takže se platí JEDNOU a hraje
    // do konce hry – proto je oceněné výš než jednorázová hnědá karta stejné ceny.
    ZH_BOTY: 30,           // karta za každý ztracený život – nejlepší obrana proti sérii
    ZH_KRUMPAC: 26,        // +1 karta v každé fázi 1 (ta se opakuje každý tah)
    ZH_PODKOVA: 22,        // výběr ze dvou karet u každého sejmutí (dynamit, vězení, barel)
    ZH_KALUMET: 18,        // imunita vůči károvým kartám ostatních
    ZH_TALISMAN: 16,       // valoun za každý ztracený život – měna na další nákupy
    ZH_NABOJOVY_PAS: 12,   // limit 8 karet v ruce
    // Placené černé vybavení (fáze 3) – další valouny se za ně platí až při použití.
    ZH_RYZOVACI_MISA: 20,  // až 2 karty za tah, každá za 1 valoun
    ZH_BATOH: 16,          // život za 2 valouny, i jako záchrana posledního života mimo tah
    // Hnědé karty fáze 4. Láhev a Komplic se oceňují až podle režimu a cíle
    // (gearModePick), Rum podle toho, kolik životů chybí (decidePlay).
    // Zlatá horečka UKONČÍ tah – proto ta nejnižší hodnota: koupí se, až bot v tahu
    // nemá nic lepšího na práci (a pak dostane plné životy i celý další tah).
    ZH_ZLATA_HORECKA: 5,
    // Wanted se vykládá na CIZÍHO hráče, takže se neoceňuje jako vlastní vybavení: hodnota
    // se počítá až podle toho, jestli je na koho ho pověsit (gearWantedPick).
    ZH_WANTED: 0,
};

// ── Ozbrojení a nebezpeční: žetony nabití (plán §6) ──────────────────────────
// Kam dá bot žeton ze zásoby (fáze AD_PLACE). Nejdřív karta, které chybí do ceny
// použití (ať jde vůbec použít), pak Bandalír, Eso, Bečka (při zranění), postava
// (univerzální – platí vylepšení) a nakonec ostatní. null = nikam (nechat v zásobě).
function adBotPlaceTarget(state, myIndex) {
    const me = state.players[myIndex];
    const targets = adPlaceTargets(state, myIndex);
    if (!me || !targets.length) return null;
    const cards = adCardsInPlay(me);
    let best = null, bestScore = -Infinity;
    targets.forEach(t => {
        let s;
        if (t.cardId == null) s = 3;
        else {
            const c = cards.find(x => x.id === t.cardId);
            const cost = (c && c.dangerous && c.dangerous.cost) || 0;
            s = { 'Bandalír': 6, 'Eso v rukávu': 5, 'Bečka piva': canHeal(me) ? 5 : 2, 'Zvonice': 2,
                  'Stepní běžec': 2 }[c && c.type] || 1;
            if (c && (c.adLoads || 0) < cost) s += 2;
            // Bomba přede mnou: žeton jí oddálí výbuch – na 2 a méně žetonech hned (R5).
            if (c && c.type === 'Bomba') s = (c.adLoads || 0) <= 2 ? 8 : 0;
        }
        if (s > bestScore) { bestScore = s; best = t; }
    });
    return best;
}

// Zahrání vylepšitelné karty: vylepšení platí bot jen z přebytku – ze žetonů na
// postavě (Nebezpečné karty si šetří na jejich vlastní použití) a nejvýš `cap` kusů.
function adBotUpgrade(state, myIndex, card, cardIdx, cap) {
    const me = state.players[myIndex];
    const cost = adUpgradeCost(card);
    const up = cost ? Math.min(cap, adUpgradeMax(state, myIndex, card), Math.floor((me.adLoads || 0) / cost)) : 0;
    if (up <= 0) return { event: 'play_card', payload: cardIdx };
    const pay = [];
    for (let k = 0; k < up * cost; k++) pay.push({ seat: myIndex, cardId: null });
    return { event: 'play_card', payload: { index: cardIdx, up, pay } };
}

// ── Fáze A2: zbraně a výstřely (plán §6) ──────────────────────────────────────
// Zaplatí bot k výstřelu na `tgtIdx` efekt své Nebezpečné zbraně? Dvouhlavňovka
// a Thunderer vždy, Buntline jen na cíl s kartami v ruce, Big Fifty jen na cíl,
// kterému by jeho karty nebo schopnost pomohly (Barel, Bedna, zelené Vedle!, …).
function adBotWeapon(state, myIndex, card, tgtIdx) {
    if (!adWeaponSpecialOk(state, myIndex, card)) return false;
    const w = adWeaponOf(state.players[myIndex]);
    const t = state.players[tgtIdx];
    if (!w || !t || tgtIdx === myIndex) return false;
    if (w.effect === 'AD_BUNTLINE') return (t.hand || []).length > 0;
    if (w.effect === 'AD_BIG_FIFTY') {
        return (t.board || []).some(c => c && (c.type === T.BARREL || c.type === 'Bedna' || (c.green && c.activate === 'miss'))) ||
            ['Jourdonnais', 'Apache Kid', 'Elena Fuente', 'Calamity Janet', 'Bart Cassidy', 'El Gringo']
                .some(n => hasAbility(t, n));
    }
    return true;
}

// Odkud bot platí `n` žetonů: nejdřív postava, pak karty s nejvíc žetony. null = nemá.
function adBotPay(state, myIndex, n) {
    const src = adSources(state, myIndex)
        .sort((a, b) => (a.cardId == null ? -1 : 0) - (b.cardId == null ? -1 : 0) || b.loads - a.loads);
    const pay = [];
    for (const s of src) {
        for (let k = 0; k < s.loads && pay.length < n; k++) pay.push({ seat: myIndex, cardId: s.cardId });
    }
    return pay.length === n ? pay : null;
}

// ── Fáze A3: ruce a stoly (plán §6) ───────────────────────────────────────────
// Žetony na postavě, které bot smí utratit za vylepšení: jen přebytek ze SVÉ postavy
// (Nebezpečné karty si šetří na vlastní použití). Platba = adresy postavy.
function adBotCharPay(myIndex, n) {
    return Array.from({ length: n }, () => ({ seat: myIndex, cardId: null }));
}

// Smí bot cíli `idx` něco odhodit / vzít Bičem či Squaw a co (oblast + slot)? Cizímu
// nepříteli nejcennější kartu, sobě (a spojenci) jen škodící kartu (Vězení, Dynamit…).
// null = nic, co by stálo za to.
function adBotBoardPick(state, myIndex, idx, friendly) {
    const p = state.players[idx];
    if (!p) return null;
    const board = p.board || [];
    if (friendly) {
        const bad = board.findIndex(c => boardCardValue(c) < 0);
        return bad !== -1 ? { area: 'board', cardIdx: bad, value: -boardCardValue(board[bad]) } : null;
    }
    let best = null;
    if (p.weapon && p.weapon.id !== -1) best = { area: 'weapon', cardIdx: null, value: weaponValue(p.weapon) };
    board.forEach((c, i) => {
        const v = boardCardValue(c);
        if (v > 0 && (!best || v > best.value)) best = { area: 'board', cardIdx: i, value: v };
    });
    return best && best.value > 1 ? best : null;
}

// Komu bot Bičem/Squaw sáhne na stůl: nejdřív sobě pro vlastní Vězení/Dynamit, pak
// nepříteli na cennou kartu (bez ohledu na vzdálenost). Vrací { idx, pick } nebo null.
function adBotBoardTarget(state, myIndex, beliefs) {
    const ok = adBoardTargets(state, myIndex);
    if (ok.includes(myIndex)) {
        const own = adBotBoardPick(state, myIndex, myIndex, true);
        if (own) return { idx: myIndex, pick: own };
    }
    const e = henryAwarePick(state, myIndex, rankEnemies(state, myIndex, beliefs, false),
        x => ok.includes(x.idx) && !!adBotBoardPick(state, myIndex, x.idx, false));
    return e ? { idx: e.idx, pick: adBotBoardPick(state, myIndex, e.idx, false) } : null;
}

// Šíp: nepřátelé, na které má smysl mířit (ne Apache Kid – Šíp je kárový).
function adBotArrowTargets(state, myIndex, beliefs) {
    const ok = adArrowTargets(state, myIndex);
    return shootTargets(state, myIndex, beliefs).filter(e => ok.includes(e.idx) &&
        !hasAbility(state.players[e.idx], 'Apache Kid'));
}

// Frankie Canton: odkud vzít žeton. Nejlépe z nepřítelovy karty na 1 žetonu (vybije
// ji), pak z nepřítelovy karty / postavy s nejvíc žetony. Ze své karty ani od spojence ne.
function adBotFrankiePick(state, myIndex, beliefs) {
    let best = null;
    adFrankieSources(state, myIndex).forEach(s => {
        if (s.seat === myIndex) return;
        if (hostilityOf(state, myIndex, s.seat, beliefs) <= ENEMY_EPS) return;
        const p = state.players[s.seat];
        const holder = s.cardId == null ? p : (adCardsInPlay(p).find(c => c.id === s.cardId) || null);
        const n = (holder && holder.adLoads) || 0;
        const score = s.cardId != null && n === 1 ? 10 : n;
        if (!best || score > best.score) best = { seat: s.seat, cardId: s.cardId, score };
    });
    return best;
}

// Bass Greeves: kterou kartu odhodí (nejnižší keepScore, ne vynucenou Právem západu).
function adBotBassCard(state, myIndex) {
    const me = state.players[myIndex];
    let best = null;
    (me.hand || []).forEach(c => {
        if (!adBassCardOk(state, myIndex, c)) return;
        if (!best || keepScore(c) < keepScore(best)) best = c;
    });
    return best && keepScore(best) <= 4 ? best : null;
}

// Kolik má vybavení cenu pro KONKRÉTNÍHO hráče (fáze 8). Tabulka výš je cena „pro
// kohokoli"; tady se od ní odečte to, co by majiteli nepřineslo nic – stejná past jako
// u boardCardValue (Vězení nepříteli bot nesundá, protože by mu pomohl). Ptá se jím
// nákup i vynucené odhození cizího vybavení (to má cenu jen tehdy, když ho cíl využije).
// Láhev/Komplic (gearModePick) a Wanted (gearWantedPick) se oceňují jinde, podle cíle.
function gearValueFor(state, idx, card) {
    const p = state.players[idx];
    if (!p || !card) return 0;
    // Duch (Město duchů) i stín (Stínoví pistolníci) na konci tahu odcházejí a vybavení
    // před sebou ztratí – černá karta by se jim zaplatila za jediný tah, kdy nic nedělá.
    if (card.border === 'black' && (p._ghost || p._shadow)) return 0;
    const base = GEAR_VALUE[card.effect] || 0;
    switch (card.effect) {
        // Panák léčí – bez zranění by se za něj zaplatilo a efekt by vyšuměl.
        case 'ZH_PANAK': return canHeal(p) ? base : 0;
        // Union Pacific líže – bez karet v balíčku i odhozu by se platilo za nic.
        case 'ZH_UNION_PACIFIC': return drawCardWorth(state, p, 4) ? base : 0;
        // Rum léčí podle barev (ze 4 karet padnou v průměru skoro 3) – vyplatí se tím
        // víc, čím víc životů chybí. Na plný život ho pravidla koupit nepustí.
        case 'ZH_RUM': {
            const miss = canHeal(p) ? p.maxHealth - p.health : 0;   // stín se neléčí
            return miss >= 2 ? (p.health <= 2 ? 30 : 22) : (miss === 1 ? 8 : 0);
        }
        // Apache Kid je vůči kárům imunní sám – Kalumet by mu nepřidal nic.
        case 'ZH_KALUMET': return hasAbility(p, 'Apache Kid') ? 0 : base;
        // Limit je max(životy, 8): kdo má 8 a víc životů (Big Spencer), tomu pás pomůže
        // až po pořádném zranění.
        case 'ZH_NABOJOVY_PAS': return p.maxHealth >= 8 ? Math.round(base / 3) : base;
        // Lucky Duke už vybírá ze dvou – třetí karta je menší zlepšení než druhá.
        case 'ZH_PODKOVA': return hasAbility(p, 'Lucky Duke') ? Math.round(base / 2) : base;
        default: return base;
    }
}

// Šetření: bez něj bot utratí každý valoun za první levnou kartu a na drahé vybavení
// (Boty, Krumpáč) nenašetří nikdy. Když v obchodě leží karta, která je o poznání lepší
// (aspoň o SAVE_MARGIN) a chybí na ni nejvýš SAVE_GAP valounů, horší nákupy i drobné
// výdaje (mísa, Raddie Snake, Josh McCloud) počkají. Šetří se jen na to, čemu chybí
// VÝHRADNĚ valouny – kartu, kterou pravidla nepustí z jiného důvodu, by bot nekoupil
// nikdy a valouny by mu jen ležely.
const SAVE_GAP = 2;
const SAVE_MARGIN = 8;
function gearSaveFor(state, myIndex) {
    const me = state.players[myIndex];
    const nug = me.nuggets || 0;
    let best = 0;
    (state.gearRow || []).forEach((card, rowIdx) => {
        if (!card || gearModesOf(card) || gearAimedBlack(card)) return;
        if (gearBuyReason(state, myIndex, rowIdx) !== 'málo valounů') return;
        if (gearCostFor(state, myIndex, card) - nug > SAVE_GAP) return;
        best = Math.max(best, gearValueFor(state, myIndex, card));
    });
    return best;
}

const HEARTS = '♥️';
const DIAMONDS = '♦️';
const SPADES = '♠️';

// Cíl je „nepřítel", až když očekávaná nepřátelskost překročí tenhle práh. Malé kladné ε →
// bot se vyhne střelbě na pravděpodobné spojence i na nejednoznačné hráče (host ≈ 0), ale
// klidně útočí na prokázané/pravděpodobné nepřátele. rankEnemies řadí od nejjistějšího.
const ENEMY_EPS = 0.1;

// Nouzové cílení: když práh nepřekročí NIKDO, hra by se zasekla – nikdo by nikoho
// nenapadl, boti by jen lízali a odhazovali. Typicky konec hry, kde straně šerifa zbývají
// jen nerozlišitelní pomocníci a odpadlík (šerif+2 pomocníci+odpadlík → nepřítelem je
// každý jen z 1/3, takže očekávaná nepřátelskost vyjde záporně u všech). Tehdy se útočí na
// NEJPRAVDĚPODOBNĚJŠÍHO nepřítele – ale jen na toho, u kterého má „nepřítel" aspoň takovou
// šanci. Jistý spojenec (šance 0) tak zůstává nedotknutelný vždycky.
const DESPERATE_ENEMY_P = 0.25;

// Údolí stínů – Obětavý skok: komu bot ztrátu života zachrání. Jen hráči, který je
// nepřítelem nanejvýš s touhle šancí (stejný práh jako brzda proti přátelské palbě).
const SAVE_ALLY_P = 0.2;

// Cíle, jejichž očekávaná nepřátelskost se liší jen o tohle, jsou pro bota NEROZLIŠITELNÉ –
// mezi nimi se nesmí rozhodovat podle „kdo má nejmíň životů". Postavy, které mají od přírody
// jen 3 životy (Paul Regret, Claus the Saint…), by jinak schytaly všechno hned na začátku
// hry, kdy o nikom nikdo nic neví. Rozhoduje proto (1) kdo je nejvíc ZRANĚNÝ (toho jde
// dobít) a (2) rotace, díky které jde každý další výstřel na jiného hráče.
const HOSTILITY_TIE = 0.35;

// Nad tenhle podíl už bot na cíl radši nevystřelí vůbec. „Nevím, kdo to je" totiž není
// důvod vypálit do souseda celý zásobník: šerif s Willym the Kid poslal tři Bang! do
// neznámého souseda, ukázalo se, že to byl jeho pomocník, a šerif přišel o všechny karty.
// Krádeže a odhozy (Panika, Cat Balou) brzdu nemají – ty se dají přežít, zásah ne.
const FRIENDLY_FIRE_MAX = 0.2;

// pendingActor je vytažen do core/pending.js (sdílí ho klient přes <script>). V prohlížeči
// je globál z pending.js, v Node ho výše require-ujeme na globalThis. Re-export níže drží
// kompatibilitu pro server/bots.js a testy (require('./botPolicy').pendingActor).

// Kontext pro roleHostility (renegade timing) odvozený z beliefů. Odpadlík smí na šerifa
// teprve, když nežije NIKDO další – ani bandita, ani pomocník (jinak by zabitím šerifa
// vyhráli bandité, ne on). Viz roleHostility v core/beliefs.js.
function hostOpts(state, beliefs, myIndex) {
    return {
        outlawsAlive: estimateOutlawsAlive(state, beliefs) > 0.5,
        deputiesAlive: estimateDeputiesAlive(state, beliefs) > 0.5,
        // Při 8 hráčích jsou odpadlíci dva – druhý je rival, kvůli kterému se na šerifa
        // ještě nesahá (stejný důvod jako u banditů a pomocníků).
        renegadesAlive: estimateOtherRenegadesAlive(state, beliefs, myIndex) > 0.5,
        // Hra pro 3 (Město duchů): nepřátelskost je cyklická, ne po stranách.
        mode3p: !!state.mode3p,
        // Divoký západ (karta vespod): vyhrává poslední živý, takže je nepřítelem každý.
        lastManStanding: eventActive(state, 'DIVOKY_ZAPAD'),
    };
}

// Očekávaná nepřátelskost bota (myIndex) vůči cíli podle beliefů.
function hostilityOf(state, myIndex, targetIdx, beliefs) {
    const me = state.players[myIndex];
    return expectedHostility(teamRole(me), beliefs[targetIdx], hostOpts(state, beliefs, myIndex));
}

// Jaká je šance, že je cíl někdo, na koho se STŘÍLET NEMÁ (pomocník pro šerifa, spoluodpadlík
// pro banditu, šerif pro odpadlíka, dokud žije někdo další). Očekávaná nepřátelskost tuhle
// otázku nezodpoví – ta se v součtu rozmělní a vyjde kladná i u hráče, který je z třetiny
// vlastní. Bere se neváženě, stejně jako enemyProbability, jen z opačné strany.
function allyRisk(state, myIndex, targetIdx, beliefs) {
    const dist = beliefs[targetIdx];
    if (!dist) return 0;
    const me = state.players[myIndex];
    const opts = hostOpts(state, beliefs, myIndex);
    let p = 0;
    for (const r of ROLES) if ((dist[r] || 0) > 0 && roleHostility(teamRole(me), r, opts) < 0) p += dist[r];
    return p;
}

// Rotace cílů v rámci jednoho pásma nepřátelskosti: pokaždé se začíná o kus dál, takže tři
// Bang! v jednom tahu (Willy the Kid) neskončí všechny v jednom hráči. Je to deterministické
// (žádný Math.random), aby testy i log zůstaly čitelné – posouvá to tah a počet výstřelů.
function spreadOrder(state, myIndex) {
    const me = state.players[myIndex];
    const n = state.players.length;
    const rot = ((state.turnId || 0) + (me.bangsPlayedThisTurn || 0) + myIndex) % n;
    return (idx) => (idx - rot + n) % n;
}

// Seřazení nepřátel podle beliefů: nejvíc nepřátelský → nejvíc zraněný → na řadě v rotaci.
// Kdo je nepřátelský jen o vlásek víc, je NEROZLIŠITELNÝ (HOSTILITY_TIE), takže se v tom
// pásmu nerozhoduje podle síly postavy, ale podle zranění a rotace – tím se palba rozloží.
// Když práh nepřekročí nikdo, nastupuje nouzové cílení (viz DESPERATE_ENEMY_P): pořadí
// zůstává stejné (od nejpravděpodobnějšího nepřítele), jen se propustí i záporná
// nepřátelskost – kromě hráčů, kteří nepřítelem prakticky být nemůžou. Výsledek nese
// příznak `desperate` – podle něj se vypíná brzda proti přátelské palbě (viz shootTargets).
function rankEnemies(state, myIndex, beliefs, requireReach) {
    const me = state.players[myIndex];
    const opts = hostOpts(state, beliefs, myIndex);
    const all = [];
    state.players.forEach((p, idx) => {
        if (idx === myIndex || p.health <= 0) return;
        if (requireReach && !computeCanHit(state, myIndex, idx)) return;
        all.push({ idx, h: expectedHostility(teamRole(me), beliefs[idx], opts),
                   ep: enemyProbability(teamRole(me), beliefs[idx], opts),
                   health: p.health, hand: p.hand.length,
                   hurt: Math.max(0, (p.maxHealth || p.health) - p.health) });
    });
    let list = all.filter(e => e.h > ENEMY_EPS);
    let desperate = false;
    if (list.length === 0) { list = all.filter(e => e.ep >= DESPERATE_ENEMY_P); desperate = true; }
    const order = spreadOrder(state, myIndex);
    const band = (e) => Math.floor(e.h / HOSTILITY_TIE);
    // Rotace je úplné uspořádání (každý index padne jinam), takže za ní už žádné další
    // kritérium nemá co rozhodovat – počet karet v ruce se proto řeší až filtrem u karty.
    list.sort((a, b) => band(b) - band(a) || b.hurt - a.hurt || order(a.idx) - order(b.idx));
    list.desperate = desperate;
    return list;
}

// Nepřátelé, na které se smí STŘÍLET. Proti obyčejnému rankEnemies navíc vyhazuje cíle,
// u kterých je moc velká šance, že jsou vlastní (FRIENDLY_FIRE_MAX) – bez informace se
// prostě nestřílí. V nouzi (nikdo nepřekročil práh nepřátelskosti) brzda neplatí: tam už
// jiná možnost není a koncovka „šerif + pomocníci + odpadlík" by nikdy neskončila.
function shootTargets(state, myIndex, beliefs) {
    const list = rankEnemies(state, myIndex, beliefs, false);
    if (list.desperate) return list;
    const out = list.filter(e => allyRisk(state, myIndex, e.idx, beliefs) <= FRIENDLY_FIRE_MAX);
    out.desperate = false;
    return out;
}

function weaponRange(w) { return (w && (w.range || w.props?.range)) || 1; }

// Dostřel, který zbraň PRÁVĚ dává. Laso (Fistful) ruší karty na stole, takže se střílí
// na 1 jako s Coltem – bez tohohle by bot mířil dál, server by výstřel odmítl a bot by
// stejnou akci posílal donekonečna (= zaseknutá hra).
function weaponReach(state, w) { return boardDeadFor(state) ? 1 : weaponRange(w); }

// Dostane zbraň z ruky do dostřelu LEPŠÍ cíl, než na koho se dá střílet teď? Pak se musí
// vyložit DŘÍV než střelba: dokud ji bot držel v ruce, vystřílel náboje na jediného
// soupeře v dosahu Coltu (často na toho, na kterého útočit vůbec nechtěl) a zbraň, která
// mu odemykala skutečný cíl, vyložil až po něm.
function weaponUnlocksTarget(state, myIndex, beliefs, weapon) {
    const reach = weaponReach(state, weapon);
    // Laso (Fistful) ruší karty na stole – tam zbraň nic neodemkne (obojí vyjde na 1).
    if (reach <= weaponReach(state, state.players[myIndex].weapon)) return false;
    const targets = shootTargets(state, myIndex, beliefs);
    const now = targets.findIndex(e => computeCanHit(state, myIndex, e.idx));
    const after = targets.findIndex(e => computeCanHit(state, myIndex, e.idx, reach));
    return after !== -1 && (now === -1 || after < now);
}

// Hodnota zbraně pro bota. Volcanic má dostřel 1, zato dovolí neomezené Bang! za tah –
// v praxi je silnější než Schofield (2), takže se nesmí porovnávat jen podle dostřelu
// (jinak by ho bot nikdy nevyložil na Colt .45 a hned by ho vyměnil za cokoli delšího).
function weaponValue(w) {
    if (!w) return 0;
    if ((w.name || '').includes('Volcanic')) return 2.5;
    // Údolí stínů: obě zbraně mají dostřel 1 jako Colt, ale umí víc – Lemat dělá
    // z každé karty BANG!, Brokovnice bere zasaženému kartu. Bez příplatku by je bot
    // nikdy nevyložil (nebyly by „lepší" než Colt).
    if (w.effect === 'VOS_LEMAT') return 1.8;
    if (w.effect === 'VOS_SHOTGUN') return 1.6;
    // Ozbrojení a nebezpeční: Nebezpečné zbraně umí za žeton víc – stejný příplatek,
    // jinak by bot Dvouhlavňovku (dostřel 1) nikdy nevyložil.
    if (w.effect === 'AD_DOUBLE_BARREL') return 1.5;
    // Velká vlaková loupež – Dragoon: dostřel 2 a k tomu BANG! navíc za tah.
    if (w.effect === 'GTR_DRAGOON') return 2.4;
    if (w.effect && String(w.effect).startsWith('AD_')) return weaponRange(w) + 0.4;
    return weaponRange(w);
}

// Jak moc karta na STOLE prospívá svému majiteli (kladné = pomáhá, záporné = škodí).
// Podle toho se pozná, co má smysl nepříteli zničit/ukrást (Vězení a Dynamit mu naopak
// sundat NEchceme – tím bychom mu pomohli) a co spojenci, když ho Rvačka nutí odhodit.
function boardCardValue(card) {
    if (!card) return 0;
    if (card.type === T.DYNAMITE) return -3;
    if (card.type === T.JAIL) return -2;
    // Údolí stínů: Chřestýš kouše majitele, Odměna láká střelce – obojí mu škodí.
    if (card.type === T.RATTLESNAKE) return -2;
    if (card.type === T.BOUNTY) return -1;
    // Ozbrojení a nebezpeční – Bomba: polovinu sejmutí posílá dál, jinak doutná k výbuchu
    // za 2 životy. Majiteli škodí skoro jako Dynamit.
    if (card.type === 'Bomba') return -2;
    // Duch drží vyřazeného hráče ve hře – bez něj vypadne. Nejcennější karta vůbec:
    // nepříteli ji bot sebere první, spojenci ji nesundá (ani Daltony, ani Rvačkou).
    if (card.type === T.DUCH) return 10;
    // Velká vlaková loupež: Plošinový vůz držiteli škodí (všechny vidí o 1 dál).
    if (card.railcar) return card.effect === 'GTR_LUMBER' ? -1
        : (card.effect === 'GTR_OBSERVATION' || card.effect === 'GTR_DINING') ? 2 : 1;
    if (card.type === T.BARREL) return 3;
    if (card.type === T.WEAPON) return weaponValue(card);
    if (card.green) return 2;
    if (card.type === T.EQUIPMENT) return 2;
    return 1;
}

// Má cíl vůbec něco, co stojí za zničení/ukradení? Pouhé „něco má" nestačí: hráč,
// kterému na stole leží jen Vězení, sice kartu má, ale odhodit mu ji znamená pustit ho
// z vězení. Takový cíl pro Cat Balou/Paniku/Kankán/Ragtime nechceme vybírat vůbec.
function _hasWorthTaking(p) {
    return p.hand.length > 0 || (p.weapon && p.weapon.id !== -1)
        || (p.board || []).some(c => boardCardValue(c) > 0);
}

// ── Údolí stínů – Henry Block ────────────────────────────────────────────────
// „Kdo mu vezme nebo odhodí kartu, je cílem jeho BANG!" Krádež od Henryho stojí bota
// výstřel (kartu Vedle!, nebo život), takže na něj sáhne až jako na POSLEDNÍ možnost –
// a když by ho výstřel mohl vyřadit, vůbec. Kdo vystřelí, říká `henryFires`
// (core/valley.js), tentýž predikát, jakým se ptá server. Ptá se toho každá cesta, kudy
// bot cizí kartu bere nebo odhazuje: Panika, Cat Balou, Ragtime, Krytý vůz, Kankán, Lee
// Van Kliff, Komplic / Láhev, vynucené odhození vybavení, Jesse Jones, Pat Brennan
// i Rvačka. Odměnu Obětavého skoku hlídá větev SAVE_REWARD zvlášť.

// Vyřadil by mě výstřel? Poslední život a nic, čím se ubránit.
function henryShotDeadly(state, myIndex) {
    const me = state.players[myIndex];
    if (!me || me.health > 1) return false;
    return !(me.hand || []).some(c => c && !c._placeholder && playsAsMissed(state, me, c));
}

// Z kandidátů v pořadí od nejlepšího (`list` z rankEnemies) vyber prvního, který projde
// `ok` – přednostně takového, který na mě nevystřelí. Henry přijde na řadu, jen když
// jiný cíl není a výstřel přežiju.
function henryAwarePick(state, myIndex, list, ok) {
    const deadly = henryShotDeadly(state, myIndex);
    let fallback = null;
    for (const e of list) {
        if (!ok(e)) continue;
        if (!henryFires(state, e.idx, myIndex)) return e;
        if (!fallback && !deadly) fallback = e;
    }
    return fallback;
}

// Rvačka bere kartu KAŽDÉMU ostatnímu, takže se Henrymu vyhnout nedá: s výstřelem, který
// by mě vyřadil, ji bot nehraje vůbec.
function henryBrawlDeadly(state, myIndex) {
    if (!henryShotDeadly(state, myIndex)) return false;
    return state.players.some((p, i) => henryFires(state, i, myIndex) &&
        ((p.hand || []).length > 0 || (p.board || []).length > 0 || (p.weapon && p.weapon.id !== -1)));
}

// Zlatá horečka – Láhev a Komplic „jako" jiná karta: kolik stojí režim za to a na koho.
// Jediné místo, kde se to rozhoduje – ptá se ho nákup (decidePlay) i výběr cíle ve fázi
// GEAR_TARGET, takže bot nekoupí kartu na cíl, který by pak nevybral. `targets` = legální
// cíle od pravidel (gearModeTargets / pendingGearTarget.targets). Vrací { score, targetIdx }
// nebo null (nestojí za to). Skóre je pod skutečnou kartou z ruky: platí se valouny.
function gearModePick(state, myIndex, beliefs, mode, targets) {
    const me = state.players[myIndex];
    const inTargets = (e) => (targets || []).includes(e.idx);
    switch (mode) {
        case 'BANG': {
            // Do limitu 1× BANG!/tah se nepočítá – je to výstřel NAVÍC k těm z ruky.
            const t = shootTargets(state, myIndex, beliefs).find(inTargets);
            return t ? { score: 20, targetIdx: t.idx } : null;
        }
        case 'DUEL': {
            // Duel vyhraje ten, komu vydrží karty Bang! – bez jediné by si bot koupil prohru.
            if (!(me.hand || []).some(c => c && !c._placeholder && playsAsBang(state, me, c))) return null;
            const t = shootTargets(state, myIndex, beliefs).find(inTargets);
            return t ? { score: 14, targetIdx: t.idx } : null;
        }
        case 'PANIC':
        case 'CAT_BALOU': {
            const t = henryAwarePick(state, myIndex, rankEnemies(state, myIndex, beliefs, false),
                e => inTargets(e) && _hasWorthTaking(state.players[e.idx]));
            return t ? { score: 14, targetIdx: t.idx } : null;
        }
        case 'BEER':
            if (!canHeal(me)) return null;
            return { score: me.health <= 2 ? 26 : 7, targetIdx: null };
        default:
            // Hokynářství: rozdá kartu i každému soupeři – za valouny se to botovi nevyplatí.
            return null;
    }
}

// Zlatá horečka – Wanted: „Zahraj na libovolného hráče. Kdo toho hráče vyřadí, lízne si
// 2 karty a vezme si 1 valoun." Je to odměna vypsaná na CIZÍ hlavu, takže dává smysl jen
// na NEPŘÍTELI: na spojenci by platila celému stolu a bota by to stálo 2 valouny za to,
// že jeho vlastní straně někdo pomůže. Stejně jako gearModePick je to jediné místo, kde se
// to rozhoduje – ptá se ho nákup (decidePlay) i výběr cíle ve fázi GEAR_TARGET, takže bot
// nekoupí kartu na cíl, který by pak nevybral. `targets` = legální cíle od pravidel.
// Vrací { score, targetIdx } nebo null (není na koho).
function gearWantedPick(state, myIndex, beliefs, targets) {
    const list = targets || [];
    // Nejnepřátelštější cíl v nabídce; sám na sebe si odměnu bot nevypíše nikdy.
    const t = rankEnemies(state, myIndex, beliefs, false)
        .find(e => e.idx !== myIndex && list.includes(e.idx));
    if (!t) return null;
    // Pod hodnotou trvalého vlastního vybavení (Boty 30, Krumpáč 26): odměna se vyplatí
    // jen tomu, kdo cíl doopravdy dorazí, a to nemusí být bot sám.
    return { score: 14, targetIdx: t.idx };
}

// ── Karty, které jen „točí" balíček, když karty dojdou ───────────────────────
// Když karty skoro došly – drží je hráči v rukou –, líže si karta „lízni N" po zahrání
// zpátky SAMA SEBE a to, co bot právě odhodil (Pivo za valoun, druhý Dostavník; odhoz si
// navíc při míchání nechává vrchní kartu). Bot by pak tyhle karty hrál pořád dokola
// a tah by nikdy neskončil: nekonečná smyčka, kterou stall guard nechytí, protože se
// stav pořád mění. Odkryla ji Zlatá horečka (Rýžovací mísa a Union Pacific vysají
// balíček do rukou), ale hrozila vždycky. Brzdy jsou dvě:
//   • drawableCount – kolik karet hromádky vůbec dají (dobírací + odhoz, který se při
//     docházení zamíchá); karta „lízni N" se hraje, jen když jich je aspoň N,
//   • RECYCLE_CAP – kolik karet už hráč v tahu zahrál (`_playedThisTurn`, počítadlo
//     pravidel kvůli Madam Zuzaně). Běžný tah se vejde do pár karet, takže za stropem
//     bot přestane hrát to, co karty jen točí. Tohle je ta pojistka, která ukončení
//     tahu ZARUČUJE – první brzda jen odřízne běžný případ dřív.
const RECYCLE_CAP = 15;

// Zlatá horečka – Josh McCloud: kolikrát si bot za tah lízne vybavení. Pravidlo strop
// nemá (platí se valouny), tohle je čistě politika bota proti nekonečnému tahu – hnědé
// vybavení se vrací pod balíček, takže by se líznutím nikdy nevyčerpal.
const JOSH_BOT_CAP = 2;

function drawableCount(state) {
    const d = state?.deck;
    return ((d?._drawPile || d?.cards || []).length) + ((d?._discardPile || d?.discardPile || []).length);
}

function recycleOk(me) {
    return (me?._playedThisTurn || 0) < RECYCLE_CAP;
}

// Vyplatí se teď karta/akce, která slibuje `gain` karet z balíčku?
function drawCardWorth(state, me, gain) {
    return gain > 0 && recycleOk(me) && drawableCount(state) >= gain;
}

// Kolik karet hráči karta přinese (0 = nic navíc). Jediný zdroj pravdy pro preferenci
// „tohle není jedna karta, ale tři" – rozhoduje se podle EFEKTU, ne podle jmen, takže se
// do ní sám trefí i Pony express z Dodge City (a karty budoucích rozšíření).
function cardDrawGain(card) {
    if (!card) return 0;
    if (card.type === T.WELLS_FARGO) return 3;
    if (card.type === T.STAGECOACH) return 2;
    if (card.type === 'Kolona') return 2;      // Ozbrojení a nebezpeční – lízni 2 (+ vylepšení)
    if (card.activate === 'draw_3') return 3;   // Pony express – líže se ze stolu, ne z ruky
    return 0;
}

// ── Hodnota karty pro DISCARD (nižší = odhodit dřív) ─────────────────────────
function keepScore(card) {
    if (card.type === T.DYNAMITE) return 0;   // dynamit pryč jako první (ale radši ho zahrajeme)
    if (card.type === T.JAIL) return 2;
    // Karta za víc karet je to nejcennější, co může bot v ruce držet – jedna se v ní mění
    // na dvě až tři. Dřív měl Dostavník i Wells Fargo jen 3 body, takže jimi bot platil za
    // Rvačku a v hokynářství si před nimi vybral obyčejný Bang!.
    const gain = cardDrawGain(card);
    if (gain >= 2) return 6 + gain;
    if (card.discardExtra) return 4;          // Springfield/Tequila/Whisky/Ragtime/Rvačka
    if (card.green) return card.activate === 'miss' ? 6 : 5;  // zelené DC karty na stůl
    if (card.bangEffect) return 6;            // Úder a spol.
    switch (card.type) {
        case T.STAGECOACH: case T.WELLS_FARGO: case T.STORE: case T.SALOON: return 3;
        case T.PANIC: case T.CAT_BALOU: case T.DUEL: case T.GATLING: case T.INDIANS: return 4;
        case T.WEAPON: case T.BARREL: case T.EQUIPMENT: return 5;
        case T.BANG: case T.MISSED: case T.UHYB: return 6;
        case T.BEER: return 7;
        case T.LAST_CALL: return 6;               // léčí jen ve vlastním tahu, ne záchrana
        case T.RATTLESNAKE: return 3;
        case T.BOUNTY: return 2;
        case T.BACKFIRE: return 7;                // Vedle! a k tomu výstřel zpět
        case T.FANNING: return 6;                 // BANG! na dva cíle
        case T.AIM: return 4;                     // sama nic, jen k BANG!u
        case T.BANDIDOS: return 4;                // jako hromadný útok
        case T.POKER: return 4;                   // až 2 karty navíc
        case T.TORNADO: return 2;                 // výměna 2 za 2
        case T.ESCAPE: return 5;                  // uhne i Vězení a Panice, ne však BANG!u
        case T.SAVED: return 5;                   // život spojenci + 2 karty mně
        case T.DUCH: return 3;                    // vrátí vyřazeného spojence – jen až nějaký bude
        // Ozbrojení a nebezpeční (A1)
        case 'Eso v rukávu': return 5;            // karta za 2 žetony
        case 'Bandalír': return 4;
        case 'Bečka piva': return 4;
        case 'Zvonice': return 3;
        case 'Nabíjení': return 3;
        case 'Malý doušek': return 6;             // léčí jako Poslední pivo
        // Ozbrojení a nebezpeční (A2)
        case 'Bedna': return 5;                   // dvakrát Vedle! za žetony
        case 'Skrč se!': return 6;                // účinkuje jako Vedle!
        // Ozbrojení a nebezpeční (A4)
        case 'Bomba': return 3;                   // útok jako Chřestýš
        // Ozbrojení a nebezpeční (A5)
        case 'Stepní běžec': return 3;            // až 3× zopakované sejmutí
        // Velká vlaková loupež (V5)
        case 'Kaktus': return 7;                  // Vedle! a k tomu šance na život
        case 'K zemi!': return 7;                 // Vedle! a k tomu karta útočníka
        case 'Revolver s nožem': return 6;        // výstřel, který se může vrátit
        case 'Pokladna': return 5;                // karta navíc každý tah
        case 'Vlaková loupež': return 4;
        case 'Mapa': return 3;
        case 'Výhybka': return 3;
        case 'Pytel peněz': return 3;
        case 'Odškodnění': return 3;
        case 'Nejhledanější': return 2;
        default: return 1;
    }
}

// ── Priorita postav při výběru (vyšší = lepší) ───────────────────────────────
const CHAR_RANK = {
    'Willy the Kid': 10, 'Slab the Killer': 10, 'Calamity Janet': 9,
    'Bart Cassidy': 8, 'Jesse Jones': 8, 'Rose Doolan': 8, 'Paul Regret': 7,
    'Suzy Lafayette': 7, 'Kit Carlson': 7, 'Lucky Duke': 7, 'Jourdonnais': 6,
    'El Gringo': 6, 'Pedro Ramirez': 6, 'Black Jack': 5, 'Sid Ketchum': 5,
    'Vulture Sam': 4,
    // Dodge City (aktivní schopnosti Chuck/José/Doc už bot proaktivně používá)
    'Elena Fuente': 9, 'Molly Stark': 8, 'Pixie Pete': 8, 'Bill Noface': 7,
    'Doc Holyday': 8, 'Chuck Wengam': 7, 'José Delgado': 7, 'Pat Brennan': 6,
    'Tequila Joe': 6, 'Greg Digger': 5, 'Herb Hunter': 5, 'Sean Mallory': 5,
    'Apache Kid': 8, 'Belle Star': 7, 'Vera Custer': 6,
    // A Fistful of Cards. Bez nich měly rank 0 (CHAR_RANK[x] || 0), takže je pickCharacter
    // vždycky poslal na konec pořadí a bot si je NIKDY nevybral - ani proti slabé postavě.
    'Claus the Saint': 7, 'Johnny Kisch': 6, 'Uncle Will': 7,
    // Divoký západ. Schopnosti přibývají po fázích, rank ale musí existovat od začátku –
    // bez něj spadne postava na 0 a bot si ji nikdy nevybere (hlídá test).
    'Big Spencer': 7, 'Flint Westwood': 7, 'Gary Looter': 7, 'Greygory Deck': 8,
    'John Pain': 8, 'Lee Van Kliff': 8, 'Teren Kill': 6, 'Youl Grinner': 7,
    // Zlatá horečka. Hodnota postavy stojí a padá s valouny, a ty bez zapnutého
    // rozšíření nejsou – do výběru se ale dostanou jen s ním (_characterPool).
    'Don Bell': 7, 'Dutch Will': 6, 'Jacky Murieta': 7, 'Josh McCloud': 6,
    'Madam Yto': 6, 'Pretty Luzena': 6, 'Raddie Snake': 6, 'Simeon Picos': 7,
    // Údolí stínů. Schopnosti přibývají po fázích (VOS_READY), rank musí být od začátku.
    'Colorado Bill': 8, 'Evelyn Shebang': 6, 'Henry Block': 6, 'Limonádový Jim': 6,
    'Mick Defender': 7,
    // Ozbrojení a nebezpeční (plán §5): Ms. Abigail a Mexicali Kid vysoko, Julie Cutter
    // a Bloody Mary střed, Al Preacher, Bass Greeves, Red Ringo nízko, Frankie nejníž.
    // Schopnosti přibývají po fázích (AD_READY), rank musí být od začátku.
    'Ms. Abigail': 8, 'Mexicali Kid': 8, 'Julie Cutter': 7, 'Bloody Mary': 7,
    'Al Preacher': 6, 'Bass Greeves': 6, 'Red Ringo': 6, 'Frankie Canton': 5,
};
// Průměrný rank postavy základní hry (těch 16, ze kterých líže Greygory Deck).
// Je to očekávaná hodnota náhodného líznutí, takže i práh, pod kterým se vyplatí měnit.
const GREYGORY_AVG = 7;

function pickCharacter(choices) {
    return [...choices].sort((a, b) => (CHAR_RANK[b] || 0) - (CHAR_RANK[a] || 0))[0];
}

// Výběr postavy na začátku hry NENÍ „vždycky ta nejlepší": u stolu pak seděly pořád tytéž
// tváře a hra byla předvídatelná. Bot vezme lepší postavu s pravděpodobností BETTER_CHAR_P,
// jinak posune pořadí o jednu níž – u dvou nabídek (klasické rozdání) tedy vyjde 60 / 40.
// pickCharacter zůstává deterministický: Vera Custer kopíruje na JEDEN tah to nejlepší, co
// je na stole, a tam nejde o pestrost u stolu, ale o sílu schopnosti.
const BETTER_CHAR_P = 0.6;
function chooseCharacter(choices, rnd = Math.random) {
    const order = [...choices].sort((a, b) => (CHAR_RANK[b] || 0) - (CHAR_RANK[a] || 0));
    for (let i = 0; i < order.length - 1; i++) if (rnd() < BETTER_CHAR_P) return order[i];
    return order[order.length - 1];
}

// Navazující hra: nechá si přeživší bot svou postavu? Dřív bral vždycky, takže u stolu
// seděly pořád tytéž postavy. Teď se rozhoduje náhodně a šance roste s kvalitou postavy:
// silná ~80 %, průměrná ~50 %, slabá ~20 %.
function keepCharacterChance(charName) {
    const rank = CHAR_RANK[charName] || 5;
    return Math.min(0.8, Math.max(0.2, (rank - 2) / 10));
}
function decideKeepCharacter(charName, rnd = Math.random) {
    return rnd() < keepCharacterChance(charName);
}

// ── Výběr cílové karty pro Panika!/Cat Balou (kind SELECTING_TARGET_CARD) ─────
// `friendly` = cíl je (pravděpodobný) spojenec. Nastane u Rvačky, která nutí odhodit
// kartu i kamarádovi: tomu sundáme něco, co mu spíš škodí (Vězení/Dynamit), a jinak
// sáhneme do ruky – zničit mu zbraň nebo barel by byla vlastní branka.
function chooseTargetCardArea(target, sourceType, friendly = false) {
    const hasWeapon = target.weapon && target.weapon.id !== -1;
    const board = target.board || [];
    // Nejcennější / nejméně cenná karta na stole (podle boardCardValue).
    const pickBoard = (cmp) => {
        let bi = -1;
        board.forEach((c, i) => { if (bi === -1 || cmp(boardCardValue(c), boardCardValue(board[bi]))) bi = i; });
        return bi;
    };
    const bestIdx = pickBoard((a, b) => a > b);
    const worstIdx = pickBoard((a, b) => a < b);

    if (friendly) {
        const bad = board.findIndex(c => boardCardValue(c) < 0);
        if (bad !== -1) return { area: 'board', cardIdx: bad };   // Vězení/Dynamit pryč = pomoc
        if (target.hand.length > 0) return { area: 'hand', cardIdx: null };
        if (worstIdx !== -1) return { area: 'board', cardIdx: worstIdx };
        return hasWeapon ? { area: 'weapon', cardIdx: null } : { area: 'hand', cardIdx: null };
    }

    // Údolí stínů – Duch nepříteli: vzít/odhodit kartu Duch ho vyřadí ze hry. Nic
    // cennějšího se z něj vzít nedá.
    const duchIdx = board.findIndex(c => c && c.type === T.DUCH);
    if (duchIdx !== -1) return { area: 'board', cardIdx: duchIdx };

    if (sourceType === T.PANIC) {
        // Panika/krádež → líznout z ruky je nejlepší (získám neznámou kartu).
        if (target.hand.length > 0) return { area: 'hand', cardIdx: null };
        if (hasWeapon) return { area: 'weapon', cardIdx: null };
        if (bestIdx !== -1 && boardCardValue(board[bestIdx]) > 0) return { area: 'board', cardIdx: bestIdx };
        if (board.length) return { area: 'board', cardIdx: 0 };   // zbylo jen Vězení/Dynamit
        return { area: 'hand', cardIdx: null };
    }

    // Cat Balou/odhoz → znič nejcennější trvalou hodnotu; Vězení a Dynamit nech ležet
    // (odhodit je nepříteli by mu jen pomohlo) a sáhni radši do ruky.
    const bestBoard = bestIdx !== -1 ? boardCardValue(board[bestIdx]) : -Infinity;
    if (hasWeapon && weaponValue(target.weapon) >= bestBoard) return { area: 'weapon', cardIdx: null };
    if (bestBoard > 0) return { area: 'board', cardIdx: bestIdx };
    if (target.hand.length > 0) return { area: 'hand', cardIdx: null };
    if (board.length) return { area: 'board', cardIdx: bestIdx !== -1 ? bestIdx : 0 };
    return { area: 'hand', cardIdx: null };
}

// Nouzový cíl Odražené střely: KTERÁKOLI vyložená karta u stolu. Používá se jen tam,
// kde pravidlo bota do výstřelu nutí (Právo západu) a bestRicochetShot nic nevrátil,
// protože žádná karta nestojí za sestřelení – ale odmítnout se nedá.
function anyRicochetShot(state, myIndex) {
    const from = (i) => {
        const p = state.players[i];
        if (!ricochetTargetOk(state, myIndex, i)) return null;
        if (p.weapon && p.weapon.id !== -1) return { idx: i, area: 'weapon', cardId: p.weapon.id };
        const c = (p.board || [])[0];
        return c ? { idx: i, area: 'board', cardId: c.id } : null;
    };
    for (let i = 0; i < state.players.length; i++) { const r = from(i); if (r) return r; }
    return null;
}

// ── A Fistful of Cards – Odražená střela ────────────────────────────────────
// Kterou vyloženou kartu sestřelit? Bere se ta nejcennější PRO MAJITELE (boardCardValue),
// a jen když mu opravdu pomáhá: Vězení ani Dynamit se nestřílí, tím bychom nepříteli
// jen posloužili (stejná úvaha jako u Cat Balou v chooseTargetCardArea).
function bestRicochetShot(state, myIndex, beliefs) {
    let best = null;
    rankEnemies(state, myIndex, beliefs, false).forEach(e => {
        if (!ricochetTargetOk(state, myIndex, e.idx)) return;
        const p = state.players[e.idx];
        const take = (area, card) => {
            if (!card) return;
            const v = boardCardValue(card);
            if (v <= 1) return;   // Colt/Vězení/Dynamit a jiné drobnosti nestojí za kartu
            if (!best || v > best.value) best = { idx: e.idx, area, cardId: card.id, value: v };
        };
        if (p.weapon && p.weapon.id !== -1) take('weapon', p.weapon);
        (p.board || []).forEach(c => take('board', c));
    });
    return best;
}

// Stojí ohrožená karta za to, aby se za ni obětovalo Vedle!? Vězení a Dynamit záměrně
// ne – ty ať klidně odletí (majiteli tím prospějí). Zrcadlí bestRicochetShot.
function ricochetWorthDefending(state, ric) {
    const p = state.players[ric.targetIdx];
    if (!p) return false;
    const card = ric.area === 'weapon'
        ? (p.weapon && p.weapon.id !== -1 ? p.weapon : null)
        : (p.board || []).find(c => c && c.id === ric.cardId);
    return !!card && boardCardValue(card) >= 2;
}

// Daltonové (High Noon): kterou ze SVÝCH modrých karet bot odhodí (co se počítá,
// říká daltonsCardOk); jde ta s nejnižší hodnotou pro majitele, takže Dynamit
// (−3) a Vězení (−2) odletí jako první – což je i takticky správně.
function daltonsDiscard(p) {
    let best = null, bestVal = Infinity;
    (p.board || []).forEach((c, i) => {
        if (!daltonsCardOk(c)) return;
        const v = boardCardValue(c);
        if (v < bestVal) { bestVal = v; best = { area: 'board', cardIdx: i }; }
    });
    if (daltonsCardOk(p.weapon) && weaponValue(p.weapon) < bestVal) {
        best = { area: 'weapon', cardIdx: null };
    }
    return best || { area: 'board', cardIdx: 0 };
}

// ── Hlavní rozhodování pro fázi PLAY: vrať akci pro jednu nejlepší kartu, nebo end_turn ──
// Jedna KONKRÉTNÍ karta z ruky → akce, kterou server přijme. Používá se jen na kartu
// vynucenou Právem západu, takže smí sáhnout i po cíli, který by si bot dobrovolně nevybral:
// pravidlo ho k tomu nutí. Cíl proto hledá „nejdřív nejpravděpodobnější nepřítel, jinak
// kdokoli platný", ne přes práh nepřátelskosti – jinak by se hra zasekla ve chvíli, kdy
// bot u stolu žádného nepřítele nevidí. Vrací null, když cíl neexistuje (lawForcedCard
// takovou kartu zároveň nevynucuje, takže se to nemá stát).
// Údolí stínů – Roztříštěná kulka: nejlepší dvojice cílů (první, druhý | null). Počítá
// se nepřátelskost obou; mimo vynucené zahrání (Právo západu) se dvojice s pravděpodobným
// spojencem nebere vůbec – druhý výstřel je POVINNÝ, takže by bot střílel do vlastních.
function fanningPick(state, myIndex, beliefs, forced) {
    let best = null;
    for (const t of fanningTargets(state, myIndex)) {
        const seconds = t.seconds.length ? t.seconds : [null];
        for (const s of seconds) {
            const h1 = hostilityOf(state, myIndex, t.first, beliefs);
            const h2 = s == null ? 0 : hostilityOf(state, myIndex, s, beliefs);
            const risk = Math.max(allyRisk(state, myIndex, t.first, beliefs),
                                  s == null ? 0 : allyRisk(state, myIndex, s, beliefs));
            if (!forced && (h1 <= ENEMY_EPS || risk > FRIENDLY_FIRE_MAX)) continue;
            const sc = h1 + h2;
            if (!best || sc > best.sc) best = { first: t.first, second: s, sc };
        }
    }
    return best;
}

function forcedLawIntent(state, myIndex, beliefs, card, cardIdx) {
    const me = state.players[myIndex];
    // alive = smí přijít o život (Duel, výstřel), inPlay = sedí ve hře (i Duch, Údolí stínů).
    const alive = (i) => i !== myIndex && state.players[i].health > 0;
    const inPlay = (i) => i !== myIndex && isInPlay(state.players[i]);
    const hasCards = (p) => p.hand.length > 0 || (p.weapon && p.weapon.id !== -1) || (p.board || []).length > 0;
    const pick = (ok) => {
        const ranked = rankEnemies(state, myIndex, beliefs, false).find(e => ok(e.idx));
        if (ranked) return ranked.idx;
        for (let i = 0; i < state.players.length; i++) if (ok(i)) return i;
        return -1;
    };
    const special = (targetIdx) => ({ event: 'play_special', payload: { attackerIdx: myIndex, targetIdx, cardIdx } });

    switch (turnActionForCard(state, me, myIndex, card)) {
        // Údolí stínů – Roztříštěná kulka: vynucená → zahrát na kohokoli platného.
        case 'FANNING': {
            const fp = fanningPick(state, myIndex, beliefs, true);
            return fp ? { event: 'play_fanning', payload: { cardIdx, firstIdx: fp.first, secondIdx: fp.second } } : null;
        }
        case 'SHOOT': {
            // Vyčerpaný limit 1× Bang!/tah: na POSTAVU se střílet nedá (playBang by akci
            // mlčky zahodil), karta je ale pořád vynucená. Zbývají Odstřelovač a Odražená
            // střela – ani jedno se do limitu nepočítá (FAQ Q07/Q09), a právě kvůli nim
            // ji cardPlayability vůbec pustila. Bez téhle větve by bot posílal odmítaný
            // play_bang donekonečna a hra by se zasekla.
            // Pojistka do budoucna: Právo západu je ze stejného balíčku jako obě karty,
            // takže dnes naráz aktivní být nemůžou a tahle větev je nedosažitelná.
            if (!bangAtPlayerOk(state, me, myIndex, card)) {
                if (sniperOffer(state, me, myIndex, card)) {
                    const st = pick(i => alive(i) && sniperTargetOk(state, myIndex, i));
                    if (st !== -1) return { event: 'sniper_choose', payload: { cardIdx, targetIdx: st } };
                }
                if (ricochetOffer(state, me, myIndex, card)) {
                    const shot = bestRicochetShot(state, myIndex, beliefs) || anyRicochetShot(state, myIndex);
                    if (shot) return { event: 'play_ricochet', payload: { attackerIdx: myIndex,
                        targetIdx: shot.idx, area: shot.area, cardId: shot.cardId, cardIdx } };
                }
                return null;
            }
            const reach = bangEffectReach(card);
            // Soukromý vůz (Velká vlaková loupež) chrání před kartou BANG! – zrcadlo
            // lawSelfShootOnly; bez toho bot posílal odmítaný play_bang donekonečna.
            const t = pick(i => alive(i) && computeCanHit(state, myIndex, i, reach) &&
                (card.bangEffect || card.effect === 'GTR_KNIFE_REVOLVER' || !gtrPrivateShield(state, myIndex, i)));
            // Právo západu: když nedosáhne na NIKOHO jiného, musí střelit sám na sebe
            // (zrcadlo lawSelfShootOnly v core/playability.js). Bez toho by se hra
            // zasekla: end_turn server odmítne a jinou kartu zahrát nesmí.
            const tgt = t === -1 ? myIndex : t;
            return { event: 'play_bang', payload: { attackerIdx: myIndex, targetIdx: tgt, cardIdx } };
        }
        case T.JAIL: {
            const sheriffIdx = state.players.findIndex(p => p.role === 'Sheriff');
            const t = pick(i => inPlay(i) && i !== sheriffIdx && !(state.players[i].board || []).some(c => c.type === T.JAIL));
            return t === -1 ? null : special(t);
        }
        // Údolí stínů – Chřestýš / Odměna: „před libovolného hráče", takže nouzově i před
        // sebe (když jinde místo není, karta je přesto zahratelná – nativePlayInTurn).
        case T.RATTLESNAKE:
        case T.BOUNTY: {
            const t = pick(i => i !== myIndex && vosPlaceTargetOk(state, i, card));
            const tgt = t !== -1 ? t : (vosPlaceTargetOk(state, myIndex, card) ? myIndex : -1);
            return tgt === -1 ? null : special(tgt);
        }
        // Duch: před vyřazeného – vynucený, takže před kohokoli platného (přednost spojenec).
        case T.DUCH: {
            const ok = (i) => vosPlaceTargetOk(state, i, card);
            let t = state.players.findIndex((p, i) => ok(i) && hostilityOf(state, myIndex, i, beliefs) < -ENEMY_EPS);
            if (t === -1) t = state.players.findIndex((p, i) => ok(i));
            return t === -1 ? null : special(t);
        }
        case T.DUEL: {
            const t = pick(i => alive(i) && !gtrPrisonerShield(state, i, myIndex));   // Vězeňský vůz
            return t === -1 ? null : special(t);
        }
        case T.PANIC:
        case T.CAT_BALOU: {
            const maxDist = card.type === T.PANIC ? 1 : Infinity;
            const t = pick(i => inPlay(i) && hasCards(state.players[i]) && computeDistance(state, myIndex, i) <= maxDist);
            return t === -1 ? null : special(t);
        }
        // Ozbrojení a nebezpeční – Šíp a Squaw (bez vzdálenosti, bez vylepšení).
        // Velká vlaková loupež – Vodojem: libovolný vagon (vlastní volba jde se zahráním).
        case 'GTR_WATER': {
            const cars = (state.gtrTrain && state.gtrTrain.cars) || [];
            const ci = cars.findIndex((c, k) => gtrWaterOk(state, myIndex, k));
            if (ci < 0) return null;
            const tg = gtrPlaceTargets(state, myIndex, cars[ci]);
            return { event: 'play_card', payload: { index: cardIdx, gtrCar: ci,
                ...(cars[ci].placeAny ? { placeOn: tg.includes(myIndex) ? myIndex : tg[0] } : {}) } };
        }
        // Velká vlaková loupež – Pytel peněz: vynucený → na kohokoli platného.
        case 'GTR_BAG': {
            const pk = gtrBotBag(state, myIndex, beliefs, true);
            if (!pk) return null;
            if (pk.act) return pk.act;
            return pk.aim ? special(pk.targetIdx) : { event: 'play_card', payload: cardIdx };
        }
        // Velká vlaková loupež – Výhybka: vynucená → nejlepší dostupná výměna (i ztrátová).
        case 'GTR_SWITCH': {
            const best = gtrBotSwitch(state, myIndex, beliefs, true);
            return best ? { event: 'gtr_switch', payload: { cardIdx, mineId: best.mineId, targetIdx: best.ti, theirsId: best.theirsId } } : null;
        }
        // Velká vlaková loupež – Vlaková loupež: kdokoli jiný ve hře (radši s kartami ve hře).
        case 'Vlaková loupež': {
            let t = pick(i => gtrRobberyTargetOk(state, myIndex, i) && gtrRobberyCards(state.players[i]).length > 0);
            if (t === -1) t = pick(i => gtrRobberyTargetOk(state, myIndex, i));
            return t === -1 ? null : special(t);
        }
        case 'Šíp': {
            const ok = adArrowTargets(state, myIndex);
            const t = pick(i => ok.includes(i));
            return t === -1 ? null : special(t);
        }
        case 'Squaw': {
            const ok = adBoardTargets(state, myIndex);
            const t = pick(i => ok.includes(i));
            const tgt = t !== -1 ? t : (ok.includes(myIndex) ? myIndex : -1);
            return tgt === -1 ? null : special(tgt);
        }
        // Bomba: „na libovolného hráče" – nouzově i před sebe (vynucené zahrání).
        case 'Bomba': {
            const ok = adBombTargets(state, myIndex);
            const t = pick(i => i !== myIndex && ok.includes(i));
            const tgt = t !== -1 ? t : (ok.includes(myIndex) ? myIndex : -1);
            return tgt === -1 ? null : special(tgt);
        }
        case 'DE_BANG': {
            const t = pick(alive);
            return t === -1 ? null : { event: 'discard_extra_choose', payload: { cardIdx, targetIdx: t } };
        }
        case 'DE_STEAL': {
            const t = pick(i => inPlay(i) && hasCards(state.players[i]));
            if (t === -1) return null;
            const a = chooseTargetCardArea(state.players[t], T.PANIC);
            return { event: 'discard_extra_choose', payload: { cardIdx, targetIdx: t, area: a.area, boardIdx: a.cardIdx ?? 0 } };
        }
        case 'DE_HEAL': {
            const t = canHeal(me) ? myIndex
                : state.players.findIndex((p, i) => i !== myIndex && canHeal(p));
            return t === -1 ? null : { event: 'discard_extra_choose', payload: { cardIdx, targetIdx: t } };
        }
        case 'DE_DECK':
            return { event: 'discard_extra_choose', payload: { cardIdx } };
        default:
            // Netargetované karty i modré/zelené na stůl – play_card(index) stačí.
            return { event: 'play_card', payload: cardIdx };
    }
}

function decidePlay(state, myIndex, beliefs) {
    const me = state.players[myIndex];
    const n = state.players.length;
    const sheriffIdx = state.players.findIndex(p => p.role === 'Sheriff'); // veřejná info (hvězda)

    // A Fistful of Cards – Právo západu: odkrytou druhou lízanou kartu MUSÍ hráč zahrát,
    // dokud to jde – server jinak tah neukončí (tryEndTurn). Ptáme se stejným helperem,
    // takže se bot nemůže zaseknout na tiše odmítnutém end_turn.
    const forced = lawForcedCard(state, me, myIndex);
    if (forced) {
        const intent = forcedLawIntent(state, myIndex, beliefs, forced.card, forced.idx);
        if (intent) return intent;
    }
    let best = { score: 0, intent: { event: 'end_turn' } };
    const consider = (score, intent) => { if (score > best.score) best = { score, intent }; };

    // Počet ostatních živých hráčů, které bot považuje za nepřátele vs. spojence (pro AoE).
    const aoeBalance = () => {
        let pos = 0, neg = 0;
        state.players.forEach((p, idx) => {
            if (idx === myIndex || p.health <= 0) return;
            const h = hostilityOf(state, myIndex, idx, beliefs);
            if (h > ENEMY_EPS) pos++; else if (h < -ENEMY_EPS) neg++;
        });
        return { pos, neg };
    };

    // ── Divoký západ – Zúčtování: vystřelit se dá KAŽDOU kartou ───────────────
    // Je to náhrada za chybějící kartu Bang!, ne přednostní tah: skóre je nižší než
    // u čehokoli, co bot s kartou umí udělat jinak (`consider` bere maximum), a sáhne
    // jen po postradatelné kartě – zbraně, Piva ani karty za víc karet nevystřílí.
    // Údolí stínů – Lemat dělá totéž (libovolná karta kromě Vedle! jako BANG!), jen se
    // na rozdíl od Zúčtování počítá do limitu – altBangOk to hlídá.
    const _showdownShot = () => {
        if (!eventActive(state, 'ZUCTOVANI') && !lematActive(state, me)) return;
        let cheap = -1;
        me.hand.forEach((c, i) => {
            if (cardPlayability(state, me, myIndex, c) !== true) return;
            if (!altBangOk(state, me, myIndex, c)) return;
            if (!bangAtPlayerOk(state, me, myIndex, c)) return;   // vyčerpaný limit 1× Bang!/tah
            if (keepScore(c) > 4) return;
            if (cheap === -1 || keepScore(c) < keepScore(me.hand[cheap])) cheap = i;
        });
        if (cheap === -1) return;
        const tgt = shootTargets(state, myIndex, beliefs).find(e => computeCanHit(state, myIndex, e.idx) &&
            !gtrPrivateShield(state, myIndex, e.idx));   // Soukromý vagon (Velká vlaková loupež)
        // Ploché nízké skóre = poslední možnost před „ukončit tah" (0). Cokoli, co bot
        // s kartou umí udělat jinak, má víc – i vypití Saloonu při zranění (8).
        if (tgt) consider(6, { event: 'play_bang',
            payload: { attackerIdx: myIndex, targetIdx: tgt.idx, cardIdx: cheap } });
    };

    // ── Karty v ruce ──────────────────────────────────────────────────────────
    me.hand.forEach((card, i) => {
        if (cardPlayability(state, me, myIndex, card) !== true) return;
        // Divoký západ – Zúčtování: karta může být hratelná JEN jako Bang! (Vedle! ve
        // vlastním tahu, druhá zelená téhož jména). Vlastní akci by server odmítl,
        // takže se tady přeskočí – výstřel jí nabídne větev pod tímhle cyklem.
        if (!nativePlayInTurn(state, me, myIndex, card)) return;
        const action = getActionForCard(card, abilitiesOf(me));

        if (action === 'SHOOT') {
            // Fistful – Odstřelovač: dvě karty Bang! naráz, ubránit se lze JEN dvěma
            // Vedle!. Vyplatí se na nepřítele s chudou rukou – tam je šance, že dvě
            // Vedle! nemá. Přebíjí obyčejný výstřel (vyšší skóre).
            if (sniperOffer(state, me, myIndex, card)) {
                const st = shootTargets(state, myIndex, beliefs)
                    .find(e => e.hand <= 2 && sniperTargetOk(state, myIndex, e.idx));
                if (st) consider(56 + (5 - Math.min(st.health, 5)),
                    { event: 'sniper_choose', payload: { cardIdx: i, targetIdx: st.idx } });
            }
            // Fistful – Odražená střela: sestřel nepříteli barel/zbraň/vybavení. Do limitu
            // 1× Bang!/tah se to nepočítá (R2), takže je to samostatná možnost – a jediná,
            // která zbývá, když už limit padl (proto je karta hratelná, viz cardPlayability).
            if (ricochetOffer(state, me, myIndex, card)) {
                const shot = bestRicochetShot(state, myIndex, beliefs);
                if (shot) consider(28 + shot.value, { event: 'play_ricochet',
                    payload: { attackerIdx: myIndex, targetIdx: shot.idx, area: shot.area,
                               cardId: shot.cardId, cardIdx: i } });
            }
            // Výstřel na POSTAVU jen s volným limitem – cardPlayability kartu pouští i bez
            // něj (kvůli Odražené střele), server by ale play_bang mlčky zahodil.
            if (!bangAtPlayerOk(state, me, myIndex, card)) return;
            const reach = bangEffectReach(card);
            // Velká vlaková loupež – Soukromý vagon: na hráče s prázdnou rukou nejde KARTA
            // BANG! (bang-efekty ano) – server by výstřel mlčky zahodil.
            const tgt = shootTargets(state, myIndex, beliefs)
                .find(e => computeCanHit(state, myIndex, e.idx, reach) &&
                           (card.bangEffect || card.effect === 'GTR_KNIFE_REVOLVER' || !gtrPrivateShield(state, myIndex, e.idx)) &&
                           (card.effect !== 'GTR_KNIFE_REVOLVER' || gtrKnifeTargetOk(state, myIndex, e.idx)));
            // Údolí stínů – Dvojitá rána: k výstřelu na nepřítele ji bot přidá vždycky
            // (zásah za 2 životy), bez ní by ležela v ruce – sama se zahrát nedá.
            const aim = tgt ? aimCardFor(state, me, myIndex, card) : null;
            // Ozbrojení a nebezpeční: efekt zbraně a další cíle Rychlopalby (platí z postavy).
            const adW = tgt ? adBotWeapon(state, myIndex, card, tgt.idx) : false;
            let adQ = null;
            if (tgt && card.type === 'Rychlopalba') {
                const can = Math.min(adUpgradeMax(state, myIndex, card), me.adLoads || 0);
                const extra = shootTargets(state, myIndex, beliefs)
                    .filter(e => e.idx !== tgt.idx && adQuickTargets(state, myIndex).includes(e.idx))
                    .slice(0, can).map(e => e.idx);
                if (extra.length) adQ = { up: extra.length, extra,
                    pay: extra.map(() => ({ seat: myIndex, cardId: null })) };
            }
            if (tgt) consider(50 + (5 - Math.min(tgt.health, 5)) + (aim ? 2 : 0) + (adW ? 1 : 0) + (adQ ? adQ.up : 0),
                { event: 'play_bang', payload: { attackerIdx: myIndex, targetIdx: tgt.idx, cardIdx: i,
                                                 ...(aim ? { aimCardId: aim.id } : {}),
                                                 ...(adW ? { adWeapon: true } : {}),
                                                 ...(adQ || {}) } });
            return;
        }

        // Údolí stínů – Roztříštěná kulka: dva výstřely jednou kartou (čerpá limit BANG!).
        // O kousek víc než obyčejný výstřel, když trefí dva nepřátele.
        if (action === 'FANNING') {
            const fp = fanningPick(state, myIndex, beliefs, false);
            if (fp) consider(fp.second != null ? 53 : 49,
                { event: 'play_fanning', payload: { cardIdx: i, firstIdx: fp.first, secondIdx: fp.second } });
            return;
        }

        if (action === T.JAIL) {
            const tgt = rankEnemies(state, myIndex, beliefs, false)
                .find(e => e.idx !== sheriffIdx      // Vězení nesmí na (veřejného) šerifa
                    && !(state.players[e.idx].board || []).some(c => c.type === T.JAIL));
            if (tgt) consider(30,
                { event: 'play_special', payload: { attackerIdx: myIndex, targetIdx: tgt.idx, cardIdx: i } });
            return;
        }

        // Údolí stínů – Chřestýš: snímá se na každém začátku tahu majitele, takže čím
        // dřív leží před nepřítelem, tím víc kousne. Odměna je slabší (líže jen ten, kdo
        // cíl kartou BANG! trefí), takže až za ním a jen na nepřítele, na kterého bot
        // sám dostřelí.
        // Ozbrojení a nebezpeční – Bomba: na nepřítele (nikdy na sebe). Výbuch bere 2 životy,
        // ale nejdřív se musí třikrát černě sejmout – proto o kousek níž než Chřestýš.
        if (action === 'Bomba') {
            const ok = adBombTargets(state, myIndex);
            const tgt = rankEnemies(state, myIndex, beliefs, false).find(e => ok.includes(e.idx));
            if (tgt) consider(25,
                { event: 'play_special', payload: { attackerIdx: myIndex, targetIdx: tgt.idx, cardIdx: i } });
            return;
        }

        if (action === T.RATTLESNAKE || action === T.BOUNTY) {
            const tgt = rankEnemies(state, myIndex, beliefs, false).find(e =>
                vosPlaceTargetOk(state, e.idx, card) &&
                (action === T.RATTLESNAKE || computeCanHit(state, myIndex, e.idx)));
            if (tgt) consider(action === T.RATTLESNAKE ? 27 : 14,
                { event: 'play_special', payload: { attackerIdx: myIndex, targetIdx: tgt.idx, cardIdx: i } });
            return;
        }

        // Velká vlaková loupež – Pytel peněz: kopie vrchní hnědé karty odhozu.
        if (action === 'GTR_BAG') {
            const pick = gtrBotBag(state, myIndex, beliefs, false);
            if (pick) consider(pick.score, pick.act ? pick.act : pick.aim
                ? { event: 'play_special', payload: { attackerIdx: myIndex, targetIdx: pick.targetIdx, cardIdx: i } }
                : { event: 'play_card', payload: i });
            return;
        }
        // Velká vlaková loupež – Výhybka: nejhorší vlastní kartu ve hře (Vězení, Dynamit)
        // za nejlepší kartu nepřítele. Hraje se jen se znatelným ziskem.
        if (action === 'GTR_SWITCH') {
            const best = gtrBotSwitch(state, myIndex, beliefs, false);
            if (best && best.gain >= 3) consider(18 + Math.min(best.gain, 10),
                { event: 'gtr_switch', payload: { cardIdx: i, mineId: best.mineId, targetIdx: best.ti, theirsId: best.theirsId } });
            return;
        }
        // Velká vlaková loupež – Vlaková loupež: nepříteli s kartami ve hře (bez dostřelu).
        if (action === 'Vlaková loupež') {
            const tgt = rankEnemies(state, myIndex, beliefs, false).find(e =>
                gtrRobberyTargetOk(state, myIndex, e.idx) && gtrRobberyCards(state.players[e.idx]).length > 0);
            if (tgt) consider(30,
                { event: 'play_special', payload: { attackerIdx: myIndex, targetIdx: tgt.idx, cardIdx: i } });
            return;
        }

        if (action === T.DUEL) {
            // Velká vlaková loupež – Vězeňský vagon: na jeho držitele Duel nejde.
            const tgt = shootTargets(state, myIndex, beliefs)
                .find(e => !gtrPrisonerShield(state, e.idx, myIndex));   // duel bere život, platí brzda
            if (tgt) consider(26,
                { event: 'play_special', payload: { attackerIdx: myIndex, targetIdx: tgt.idx, cardIdx: i } });
            return;
        }

        // Údolí stínů – Duch: vrátí do hry vyřazeného SPOJENCE (jeho role je odhalená,
        // takže je to jisté). Nepříteli ani nejistému se nevrací – radši kartu držet.
        if (action === T.DUCH) {
            let best = -1, bestH = -ENEMY_EPS;
            state.players.forEach((p, idx) => {
                if (!vosPlaceTargetOk(state, idx, card)) return;
                const h = hostilityOf(state, myIndex, idx, beliefs);
                if (h < bestH) { bestH = h; best = idx; }
            });
            if (best !== -1) consider(24,
                { event: 'play_special', payload: { attackerIdx: myIndex, targetIdx: best, cardIdx: i } });
            return;
        }

        // Údolí stínů – Duch nepřítele: sebrat / odhodit mu kartu Duch ho vyřadí ze hry
        // (chooseTargetCardArea pak sáhne přímo po ní). rankEnemies Ducha nevrací – na
        // Ducha se nestřílí –, takže se hledá zvlášť a před obyčejnou krádeží.
        if (action === T.PANIC || action === T.CAT_BALOU) {
            const maxDist = action === T.PANIC ? 1 : Infinity;
            // Vyřadit nepřítele stojí i za výstřel Henryho – jen ne za ten, který by vyřadil mě.
            const ghost = state.players.findIndex((p, idx) => idx !== myIndex && isVosGhost(p) &&
                hostilityOf(state, myIndex, idx, beliefs) > ENEMY_EPS &&
                computeDistance(state, myIndex, idx) <= maxDist &&
                !(henryFires(state, idx, myIndex) && henryShotDeadly(state, myIndex)));
            if (ghost !== -1) {
                consider(31, { event: 'play_special', payload: { attackerIdx: myIndex, targetIdx: ghost, cardIdx: i } });
                return;
            }
        }
        if (action === T.PANIC || action === T.CAT_BALOU) {
            const maxDist = action === T.PANIC ? 1 : Infinity;
            const tgt = henryAwarePick(state, myIndex, rankEnemies(state, myIndex, beliefs, false), e =>
                _hasWorthTaking(state.players[e.idx]) && computeDistance(state, myIndex, e.idx) <= maxDist);
            if (tgt) consider(action === T.CAT_BALOU ? 22 : 18,
                { event: 'play_special', payload: { attackerIdx: myIndex, targetIdx: tgt.idx, cardIdx: i } });
            return;
        }

        // ── Ozbrojení a nebezpeční (fáze A3) ─────────────────────────────────
        // Šíp: nepřítel bez ohledu na vzdálenost; za každý žeton na postavě navíc další
        // nepřítel (vylepšení 1 ⛁ = další, jiný cíl).
        if (action === 'Šíp') {
            const ts = adBotArrowTargets(state, myIndex, beliefs);
            if (!ts.length) return;
            const up = Math.min(ts.length - 1, adUpgradeMax(state, myIndex, card), me.adLoads || 0);
            const extra = ts.slice(1, 1 + Math.max(0, up)).map(e => e.idx);
            consider(27 + 3 * extra.length, { event: 'play_special', payload: {
                attackerIdx: myIndex, targetIdx: ts[0].idx, cardIdx: i,
                ...(extra.length ? { up: extra.length, extra, pay: adBotCharPay(myIndex, extra.length) } : {}) } });
            return;
        }
        // Squaw: jako Cat Balou bez vzdálenosti (i vlastní Vězení); s vylepšením si cennou
        // kartu nepřítele vezme do ruky, když má 2 žetony na postavě.
        if (action === 'Squaw') {
            const bt = adBotBoardTarget(state, myIndex, beliefs);
            if (!bt) return;
            const take = bt.idx !== myIndex && bt.pick.value >= 3 &&
                adUpgradeMax(state, myIndex, card) >= 1 && (me.adLoads || 0) >= adUpgradeCost(card);
            consider(bt.idx === myIndex ? 30 : 21 + bt.pick.value, { event: 'play_special', payload: {
                attackerIdx: myIndex, targetIdx: bt.idx, cardIdx: i,
                ...(take ? { up: 1, pay: adBotCharPay(myIndex, adUpgradeCost(card)) } : {}) } });
            return;
        }

        // ── Dodge City „odhoď další kartu" (cena = jedna postradatelná karta navíc) ──
        if (action === 'DE_BANG') { // Springfield: bang-efekt na libovolného nepřítele
            const tgt = shootTargets(state, myIndex, beliefs)[0];
            if (tgt) consider(30, { event: 'discard_extra_choose', payload: { cardIdx: i, targetIdx: tgt.idx } });
            return;
        }
        if (action === 'DE_STEAL') { // Ragtime: ukradni kartu libovolnému nepříteli
            const tgt = henryAwarePick(state, myIndex, rankEnemies(state, myIndex, beliefs, false),
                e => _hasWorthTaking(state.players[e.idx]));
            if (tgt) {
                const a = chooseTargetCardArea(state.players[tgt.idx], T.PANIC);
                consider(24, { event: 'discard_extra_choose', payload: { cardIdx: i, targetIdx: tgt.idx, area: a.area, boardIdx: a.cardIdx ?? 0 } });
            }
            return;
        }
        if (action === 'DE_HEAL') { // Tequila: +1 sobě nebo zraněnému spojenci
            let tIdx = null;
            if (canHeal(me)) tIdx = myIndex;   // duch se léčit smí
            else {
                const ally = state.players.findIndex((p, idx) => idx !== myIndex && p.health > 0
                    && p.health < p.maxHealth && hostilityOf(state, myIndex, idx, beliefs) < -ENEMY_EPS);
                if (ally !== -1) tIdx = ally;
            }
            if (tIdx !== null) consider(me.health <= 2 ? 26 : 10, { event: 'discard_extra_choose', payload: { cardIdx: i, targetIdx: tIdx } });
            return;
        }
        if (action === 'DE_DECK') { // Whisky (heal_self_2) / Rvačka (brawl) – cíl implicitní
            if (card.discardExtra === 'heal_self_2') {
                if (canHeal(me)) consider(me.health <= 2 ? 28 : 10, { event: 'discard_extra_choose', payload: { cardIdx: i } });
            } else if (card.discardExtra === 'brawl') {
                const { pos, neg } = aoeBalance();
                if (pos >= 1 && pos > neg && !henryBrawlDeadly(state, myIndex)) {
                    consider(20, { event: 'discard_extra_choose', payload: { cardIdx: i } });
                }
            }
            return;
        }

        // ── Zelené karty (DC): z ruky se jen VYLOŽÍ na stůl (aktivují se pak ze stolu) ──
        if (card.green) {
            // Pony express má přednost před ostatními zelenými: od příštího tahu z něj
            // padají tři karty za tah, takže čím dřív leží, tím líp.
            const green = card.activate === 'draw_3' ? 20 : (card.activate === 'miss' ? 16 : 12);
            consider(green, { event: 'play_card', payload: i });
            return;
        }

        // ── Dynamit: pošli ho „po proudu", jen když jsou tam spíš nepřátelé (neohrožuj spojence) ──
        if (card.type === T.DYNAMITE) {
            let lean = 0, w = 1;
            for (let k = 1; k < n; k++) {
                const idx = (myIndex + k) % n;
                if (state.players[idx].health <= 0) continue;
                lean += w * Math.sign(hostilityOf(state, myIndex, idx, beliefs));
                w *= 0.6;
            }
            if (lean > 0) consider(15, { event: 'play_card', payload: i });
            return;
        }

        // PLAY_CARD (netargetované) i zbylé PLAY_BLUE (Zbraň/Barel/Vybavení) řeší play_card(index).
        const intent = { event: 'play_card', payload: i };

        if (card.type === T.BEER) {
            if (canHeal(me)) consider(me.health <= 1 ? 100 : (me.health <= 2 ? 30 : 6), intent);
            return;
        }
        // Údolí stínů – Poslední pivo: léčí jako Pivo, jen jako záchrana mimo tah nejde –
        // proto se vypije dřív (nemá smysl ho šetřit na poslední život).
        if (card.type === T.LAST_CALL) {
            if (canHeal(me)) consider(me.health <= 2 ? 32 : 9, intent);
            return;
        }
        if (card.type === T.SALOON) { if (canHeal(me)) consider(8, intent); return; }
        if (card.type === T.WEAPON) {
            // Jednu zbraň za tah stačí – další si nech „v zásobě" na příští tah. Bez
            // tohohle bot v jednom tahu vyložil Schofield a hned na něj Remington
            // (zahodí tím kartu, kterou mohl vyložit později).
            if (me.weapon?._playedTurn === state.turnId) return;
            const newV = weaponValue(card), curV = weaponValue(me.weapon);
            // Skóre roste s hodnotou zbraně, aby si bot z ruky vybral tu NEJLEPŠÍ
            // (dřív měly všechny stejné skóre a vyhrála první v ruce). Zbraň, která teprve
            // odemyká lepší cíl, jde PŘED střelbu (50–55), pořád ale až za karty za víc
            // karet (66+) – i ty se ještě stihnou proměnit v náboje.
            if (newV > curV) {
                consider((weaponUnlocksTarget(state, myIndex, beliefs, card) ? 58 : 35) + newV, intent);
            }
            return;
        }
        if (card.type === T.BARREL) { consider(25, intent); return; }
        // Velká vlaková loupež – Pokladna: karta navíc na konci každého tahu.
        if (card.type === 'Pokladna') { consider(24, intent); return; }
        // Mapa a Odškodnění: modré karty, které se vyplatí mít vyložené co nejdřív.
        if (card.type === 'Mapa' || card.type === 'Odškodnění') { consider(21, intent); return; }
        // Nejhledanější: každý sejme (♠ = −1 život, i já) – jen s převahou nepřátel.
        if (card.effect === 'GTR_MOST_WANTED') {
            const { pos, neg } = aoeBalance();
            if (pos >= 2 && pos > neg + 1 && me.health >= 2) consider(28, intent);
            return;
        }
        if (card.type === T.EQUIPMENT) { consider(20, intent); return; }
        // Karty za víc karet se hrají PRVNÍ v tahu: co si líznu, můžu ještě ten tah zahrát
        // (klidně další Bang!). Proto přebíjejí i střelbu (50–55) a vyložení zbraně.
        // Hokynářství zůstává nízko – kartu dá i každému soupeři, takže tak výhodné není.
        if (card.type === T.STAGECOACH || card.type === T.WELLS_FARGO) {
            // Bez karet v hromádkách by se do ruky vrátila jen tahle karta (drawableCount).
            if (drawCardWorth(state, me, cardDrawGain(card))) consider(64 + cardDrawGain(card), intent);
            return;
        }
        // Hokynářství jde do odhozu až PO rozdání, takže s jedinou kartou v hromádkách by
        // si hráč na tahu vzal zpátky předchozí Hokynářství a dvě by se točila donekonečna.
        // Od dvou karet výš se hromádky každým zahráním zmenšují (rozdává se i ostatním).
        if (card.type === T.STORE) { if (drawCardWorth(state, me, 2)) consider(22, intent); return; }
        if (card.type === T.GATLING || card.type === T.INDIANS) {
            const { pos, neg } = aoeBalance();
            if (pos >= 1 && pos > neg) consider(35, intent);
            return;
        }
        // Údolí stínů – Divoká banda: ostatní přijdou o kartu BANG! nebo o 2 karty, takže
        // se hraje jako hromadný útok – jen s převahou nepřátel.
        if (card.type === T.BANDIDOS) {
            const { pos, neg } = aoeBalance();
            if (pos >= 1 && pos > neg && _vosOthersHoldCards(state, myIndex)) consider(30, intent);
            return;
        }
        // Údolí stínů – Poker: až 2 karty navíc, pokud nikdo nevyloží Eso.
        if (card.type === T.POKER) {
            if (_vosOthersHoldCards(state, myIndex)) consider(26, intent);
            return;
        }
        // Údolí stínů – Tornádo: výměna 2 karet za 2 karty – zhruba nula. Hraje se až
        // nakonec (nejhorší karty pak putují k sousedovi), ale zahraje se.
        if (card.type === T.TORNADO) { consider(8, intent); return; }

        // ── Ozbrojení a nebezpeční (fáze A1) ─────────────────────────────────
        // Nebezpečné objekty se vykládají jako modré (3 žetony ze zásoby). Druhy, jejichž
        // použití ještě není hotové (jen v debug hře), bot nevykládá – nic by nedělaly.
        if (card.dangerous && card.type !== T.WEAPON) {
            const hasBang = me.hand.some(c => c && c.id !== card.id && bangCardFromHand(state, me, myIndex, c));
            const v = { 'Eso v rukávu': 24, 'Bečka piva': 18, 'Zvonice': 12, 'Bandalír': hasBang ? 22 : 14,
                        'Bedna': 26, 'Paklíč': 16, 'Bič': 16, 'Stepní běžec': 14 }[card.type];
            if (v) consider(v, intent);
            return;
        }
        // Nabíjení: 3 žetony – na postavu nebo karty, ať je čím platit.
        if (card.type === 'Nabíjení') { consider(15, intent); return; }
        // Kolona: jako Dostavník, vylepšení z přebytečných žetonů (adBotUpgrade).
        if (card.type === 'Kolona') {
            if (drawCardWorth(state, me, 2)) consider(66, adBotUpgrade(state, myIndex, card, i, 2));
            return;
        }
        // Malý doušek: jako Poslední pivo (léčí jen ve svém tahu), s vylepšením.
        if (card.type === 'Malý doušek') {
            if (canHeal(me)) consider(me.health <= 2 ? 32 : 9, adBotUpgrade(state, myIndex, card, i, 2));
            return;
        }
        // Rez: vyplatí se, když od nepřátel přiteče aspoň 2 žetony víc než od spojenců.
        if (card.type === 'Rez') {
            let gain = 0;
            state.players.forEach((p, j) => {
                if (j === myIndex || !isInPlay(p)) return;
                const n = (p.adLoads ? 1 : 0) + adCardsInPlay(p).filter(c => (c.adLoads || 0) > 0).length;
                gain += hostilityOf(state, myIndex, j, beliefs) > ENEMY_EPS ? n : -n;
            });
            if (gain >= 2 && (me.adLoads || 0) < 4) consider(14 + gain, intent);
            return;
        }

        // ── Velká vlaková loupež (V2): karty, které hýbou vlakem ──────────────
        // Konečná s Ironhorse střílí na každého (i na mě) – vyplatí se, když je u stolu
        // víc nepřátel než spojenců a sám vydržím. Leland (Hokynářství) je pro mě ztráta
        // karty, takže na něj se vlak netlačí.
        if (state.gtrTrain && (card.type === 'Příští stanice' || card.type === 'Plnou parou vpřed')) {
            const ironGood = gtrIronGood(state, myIndex, beliefs);
            const atEnd = state.gtrTrain.pos + 1 >= (state.gtrStationCount || 0);
            if (card.type === 'Příští stanice') {
                // Lízne si a posune vlak; na konečnou ho dotlačí, jen když se to hodí.
                if (atEnd && !ironGood) return;
                if (drawCardWorth(state, me, 1)) consider(40, intent);
                return;
            }
            // Plnou parou vpřed: Ironhorse se vyplatí → dvakrát; jinak efekt zruší (trať
            // se zamíchá a lokomotiva otočí – nikomu nic).
            if (ironGood) consider(24, { event: 'play_card', payload: { index: i, fullSteam: 'double' } });
            else consider(5, { event: 'play_card', payload: { index: i, fullSteam: 'cancel' } });
            return;
        }
        // Vodojem: nejcennější vagon z celého vlaku zdarma (gtrWaterOk – tentýž dotaz jako
        // server, jinak by karta mlčky zůstala v ruce).
        if (card.type === 'Vodojem') {
            let best = null;
            ((state.gtrTrain && state.gtrTrain.cars) || []).forEach((car, ci) => {
                if (!gtrWaterOk(state, myIndex, ci)) return;
                const cv = gtrCarValue(state, myIndex, car, beliefs);
                if (!cv.value || cv.placeOn == null || !gtrPlaceTargets(state, myIndex, car).includes(cv.placeOn)) return;
                if (best && best.value >= cv.value) return;
                best = { value: cv.value, payload: { index: i, gtrCar: ci, ...(car.placeAny ? { placeOn: cv.placeOn } : {}) } };
            });
            if (best) consider(14 + best.value, { event: 'play_card', payload: best.payload });
            return;
        }
    });

    // ── Ozbrojení a nebezpeční – Mexicali Kid: výstřel za 2 žetony ──────────
    if (adMexicaliOk(state, myIndex)) {
        const tg = shootTargets(state, myIndex, beliefs).find(e => adQuickTargets(state, myIndex, true).includes(e.idx));
        const pay = tg ? adBotPay(state, myIndex, AD_MEXICALI_COST) : null;
        if (tg && pay) consider(45 + (5 - Math.min(tg.health, 5)),
            { event: 'ad_mexicali', payload: { targetIdx: tg.idx, pay } });
    }

    // ── Ozbrojení a nebezpeční: použití vlastních Nebezpečných karet ─────────
    // Ptá se adUseOk – tentýž dotaz jako server a klient, jinak by se hra botů zasekla.
    adCardsInPlay(me).forEach(card => {
        if (!adUseOk(state, myIndex, card)) return;
        const use = { event: 'ad_use', payload: { cardId: card.id } };
        if (card.type === 'Eso v rukávu') { if (drawCardWorth(state, me, 1)) consider(62, use); return; }
        if (card.type === 'Bečka piva') { consider(me.health <= 2 ? 30 : 8, use); return; }
        // Zvonice: jen když odemkne cíl – mám kartu BANG!, volný limit a nepřítele,
        // na kterého teď nedostřelím.
        if (card.type === 'Zvonice') {
            const hasBang = bangLimitFree(state, me) && me.hand.some(c => c && !c._placeholder &&
                bangCardFromHand(state, me, myIndex, c) && !preacherBlocks(state, me, myIndex, c));
            if (!hasBang) return;
            const tg = shootTargets(state, myIndex, beliefs);
            if (tg.length && !tg.some(e => computeCanHit(state, myIndex, e.idx))) consider(48, use);
            return;
        }
        // Paklíč: nepříteli s nejvíc kartami v ruce (bez vzdálenosti).
        if (card.type === 'Paklíč') {
            const ok = adUseTargets(state, myIndex, card);
            const e = henryAwarePick(state, myIndex,
                rankEnemies(state, myIndex, beliefs, false).slice().sort((a, b) => b.hand - a.hand),
                x => ok.includes(x.idx));
            if (e) consider(20 + Math.min(e.hand, 5), { event: 'ad_use', payload: { cardId: card.id, targetIdx: e.idx } });
            return;
        }
        // Bič: jako Squaw bez vylepšení (vlastní Vězení/Dynamit, nebo cenná karta nepřítele).
        if (card.type === 'Bič') {
            const bt = adBotBoardTarget(state, myIndex, beliefs);
            if (bt) consider(bt.idx === myIndex ? 30 : 21 + bt.pick.value,
                { event: 'ad_use', payload: { cardId: card.id, targetIdx: bt.idx } });
        }
    });

    // ── Ozbrojení a nebezpeční – schopnosti postav A3 (1× za tah) ───────────
    if (adFrankieOk(state, myIndex)) {
        const fp = adBotFrankiePick(state, myIndex, beliefs);
        if (fp) consider(40 + fp.score, { event: 'ad_frankie', payload: { seat: fp.seat, cardId: fp.cardId } });
    }
    if (adRingoOk(state, myIndex)) consider(38, { event: 'ad_ringo', payload: {} });
    if (adBassOk(state, myIndex)) {
        const bc = adBotBassCard(state, myIndex);
        if (bc) consider(12, { event: 'ad_bass', payload: { cardId: bc.id } });
    }

    _showdownShot();   // Divoký západ – Zúčtování (viz výš)

    // ── Velká vlaková loupež – Zippy Roy (V6): posun vlaku 1× za tah ─────────
    // Jen když tím dojede na konečnou a Ironhorse se vyplatí (víc nepřátel než spojenců,
    // sám vydržím) – jinak by jen popoháněl hodiny. Vzor Příští stanice.
    if (gtrZippyOk(state, myIndex)) {
        const t = state.gtrTrain;
        const atEnd = t.pos + 1 >= (state.gtrStationCount || 0);
        if (atEnd && gtrIronGood(state, myIndex, beliefs)) {
            consider(26, { event: 'gtr_zippy', payload: {} });
        }
    }

    // ── Velká vlaková loupež – braní vagonu (V1) ────────────────────────────
    const _gtrTake = gtrBotTake(state, myIndex, beliefs);
    if (_gtrTake) consider(_gtrTake.score, { event: 'gtr_take', payload: _gtrTake.payload });
    // …a použití vagonů „odhoď" / Spacího vozu (V3).
    gtrBotUses(state, myIndex, beliefs).forEach(u => consider(u.score, u.intent));

    // ── Aktivace zelených karet už ležících na stole (z minulých tahů) ──────────
    // Laso (Fistful): karty na stole nemají efekt → server aktivaci odmítne (stall).
    if (!boardDeadFor(state)) (me.board || []).forEach(card => {
        if (!card.green || card._playedTurn === state.turnId || card.activate === 'miss') return;
        // Želízka (High Noon) aktivaci neomezují – karta už leží ve hře (viz _suitBlocked).
        const cardId = card.id;
        if (card.bangEffect) {
            if (card.range === 'mass') {           // Houfnice = útok na všechny (jako Kulomet)
                const { pos, neg } = aoeBalance();
                if (pos >= 1 && pos > neg) consider(34, { event: 'activate_green_card', payload: { playerIdx: myIndex, cardId } });
                return;
            }
            let reach;
            if (card.range === 'any') reach = Infinity;
            else if (typeof card.range === 'number') reach = card.range;
            else reach = weaponReach(state, me.weapon);   // 'weapon' = dostřel zbraně
            const tgt = shootTargets(state, myIndex, beliefs)
                .find(e => computeDistance(state, myIndex, e.idx) <= reach);
            if (tgt) consider(46, { event: 'activate_green_card', payload: { playerIdx: myIndex, cardId, target: { targetIdx: tgt.idx } } });
            return;
        }
        if (card.activate === 'steal_any' || card.activate === 'discard_any') {
            const tgt = henryAwarePick(state, myIndex, rankEnemies(state, myIndex, beliefs, false),
                e => _hasWorthTaking(state.players[e.idx]));
            if (tgt) {
                const a = chooseTargetCardArea(state.players[tgt.idx], card.activate === 'steal_any' ? T.PANIC : T.CAT_BALOU);
                consider(24, { event: 'activate_green_card', payload: { playerIdx: myIndex, cardId, target: { targetIdx: tgt.idx, area: a.area, boardIdx: a.cardIdx ?? 0 } } });
            }
            return;
        }
        if (card.activate === 'heal_self') {
            // Mimo hru (mrtvý) by server kartu neaktivoval a bot by ji vybíral pořád dokola
            // (stav by se nezměnil = zaseknutá hra). Duch (Město duchů) ve hře je.
            if (canHeal(me)) consider(me.health <= 2 ? 28 : 8, { event: 'activate_green_card', payload: { playerIdx: myIndex, cardId } });
            return;
        }
        if (card.activate === 'draw_3') {   // Pony express – tři karty, stejná priorita jako Wells Fargo
            if (drawCardWorth(state, me, cardDrawGain(card))) consider(64 + cardDrawGain(card), { event: 'activate_green_card', payload: { playerIdx: myIndex, cardId } });
            return;
        }
    });

    // ── Aktivní schopnosti postav (Dodge City) ─────────────────────────────────
    if (hasAbility(me, 'Chuck Wengam') && me.health >= 3 && me.hand.length <= 2) {
        consider(28, { event: 'chuck_wengam' });        // ztrať 1 HP → lízni 2 (když jsi na kartách chudý)
    }
    if (hasAbility(me, 'José Delgado') && (me._joseUses || 0) < 2) {
        let blueIdx = -1, blueScore = Infinity;
        me.hand.forEach((c, i) => {
            if (lawProtectedCard(state, me, myIndex, c)) return;   // Právo západu
            if (isBlueCard(c) && keepScore(c) < blueScore) { blueScore = keepScore(c); blueIdx = i; }
        });
        if (blueIdx !== -1) consider(18, { event: 'jose_delgado', payload: { cardIdx: blueIdx } });
    }
    // Uncle Will (Fistful): 1× za tah zahraje libovolnou kartu jako Hokynářství. Vyplatí
    // se to hlavně z přebytku – karta, kterou by stejně odhodil na konci tahu, se změní
    // v novou z balíčku (a vybírá si první). Podmínky musí sedět se serverem
    // (useUncleWill), jinak by server akci odmítl a bot ji zkoušel donekonečna.
    if (willOffer(state, me, myIndex)) {
        let idx = -1, low = Infinity;
        me.hand.forEach((c, i) => {
            if (!willPayOk(state, me, myIndex, c)) return;   // Želízka, Právo západu
            if (keepScore(c) < low) { low = keepScore(c); idx = i; }
        });
        // Zaplatí se buď z přebytku (karta by stejně padla na konci tahu), nebo kartou,
        // o kterou bot stejně nestojí (dynamit bez rozumného směru, Vězení bez cíle, veteš).
        // Bez té druhé větve schopnost prakticky neexistovala – ruku nad počet životů
        // bot naplnit nestihne, takže přebytek měl jen výjimečně.
        // Zámek Práva západu (jedna karta z ruky ven, jedna z hokynářství zpátky) i výčet
        // toho, čím se smí zaplatit, sedí se serverem přes willOffer/willPayOk – bez toho
        // by server akci mlčky odmítl a bot by ji posílal donekonečna.
        if (idx !== -1 && (me.hand.length > me.health || low <= 2)) {
            consider(16, { event: 'uncle_will', payload: { cardIdx: idx } });
        }
    }
    // Flint Westwood (Divoký západ): 1× za tah vymění 1 kartu z ruky za 2 náhodné
    // z ruky jiného hráče. Je to čistý zisk karty, takže se to vyplatí skoro vždycky –
    // dá se nejlevnější karta a bere se od nejpravděpodobnějšího nepřítele s nejplnější
    // rukou (dostřel neplatí). Podmínky musí sedět se serverem (useFlintWestwood).
    if (hasAbility(me, 'Flint Westwood') && me._flintUsedTurn !== state.turnId && me.hand.length > 0) {
        let idx = -1, low = Infinity;
        me.hand.forEach((c, i) => {
            if (lawProtectedCard(state, me, myIndex, c)) return;   // Právo západu
            if (keepScore(c) < low) { low = keepScore(c); idx = i; }
        });
        const victims = rankEnemies(state, myIndex, beliefs)
            .filter(e => (state.players[e.idx]?.hand || []).length > 0);
        const victim = victims.sort((a, b) =>
            (state.players[b.idx].hand.length - state.players[a.idx].hand.length))[0];
        if (idx !== -1 && victim) {
            consider(30, { event: 'flint_westwood',
                           payload: { targetIdx: victim.idx, cardId: me.hand[idx].id } });
        }
    }
    // Lady Růže z Texasu (Divoký západ): výměna místa se sousedem po pravici, který
    // za to přeskočí svůj nejbližší tah. Přeskočený tah je čistý zisk – ale jen když je
    // soused nepřítel; spojenci by bot tímhle sebral tah zadarmo.
    //
    // Nejvýš jedna výměna za tah je rovnou PRAVIDLO (`_roseUsedThisTurn`, viz
    // roseSwapOffer) – bot žádnou vlastní brzdu navíc nepotřebuje.
    //
    // Až na jednu: pod Městem duchů (High Noon) NEPŘESEDÁ PŘES VYŘAZENÉHO. Soused „po
    // pravici" vyřazené přeskakuje, jenže ten se na svůj tah vrátí jako duch – a tah
    // pokračuje od nového sedadla, tedy právě k němu. Dva duchové vedle sebe se tak
    // přeskakovali dozadu donekonečna: živí (i šerif, takže se neotočila ani událost)
    // už na tah nepřišli. Soak V8, seed 6072 (8 hráčů se vším, ~1 hra z 12 000).
    //
    // Skóre je nízké – přesednutí je pořád jen příprava, ne akce,
    // a nesmí přebít výstřel ani líznutí karet navíc.
    const _roseIdx = roseSwapOffer(state, myIndex);
    let _roseOverGhost = false;
    if (_roseIdx != null && eventActive(state, 'MESTO_DUCHU')) {
        const n = state.players.length;
        for (let k = 1; k < n; k++) {
            const j = ((myIndex - k) % n + n) % n;
            if (j === _roseIdx) break;
            if (!isInPlay(state.players[j])) { _roseOverGhost = true; break; }
        }
    }
    if (_roseIdx != null && !_roseOverGhost) {
        const _roseEp = enemyProbability(teamRole(me), beliefs[_roseIdx], hostOpts(state, beliefs, myIndex));
        if (_roseEp >= 0.5) consider(14, { event: 'lady_rose', payload: {} });
    }
    // Zuřivá Doroty (Divoký západ): „jmenuj kartu a vyber hráče, který ji musí zahrát".
    // Bot poroučí JEN Bang!, a jen tehdy, když ho má kdo vystřelit na nepřítele – cizí
    // rukou se střílí zadarmo (včetně jeho limitu 1× Bang!/tah), zatímco poručit
    // nesmysl („zahraj Pivo") by bylo jen plýtvání stropem. Co jde poručit, říká
    // dorothyOffer (core/playability.js) – tentýž predikát, kterým se ptá server.
    //
    // Katalog druhů karet zná jen GameState (`_dorothyKinds`); nad prostým stavem
    // (testy) se karta jednoduše nenabídne – je to nepovinná akce, nic se tím nezasekne.
    const _dorKinds = typeof state._dorothyKinds === 'function' ? state._dorothyKinds() : null;
    const _dorOffer = _dorKinds ? dorothyOffer(state, myIndex, _dorKinds) : null;
    if (_dorOffer) {
        const _dorBang = _dorOffer.find(o => o.card && o.card.type === 'Bang!');
        const _dorRank = rankEnemies(state, myIndex, beliefs);
        const _dorPos = (i) => {
            const k = _dorRank.findIndex(e => e.idx === i);
            return k === -1 ? Infinity : k;
        };
        // Brzda proti přátelské palbě platí i tady: cíl v rukách někoho jiného je pořád
        // můj výstřel (shootTargets už nejisté spojence vyhazuje sám).
        const _dorShoot = shootTargets(state, myIndex, beliefs).map(e => e.idx);
        let _dorBest = null;
        if (_dorBang && _dorShoot.length) {
            _dorBang.players.forEach(j => {
                if (!(state.players[j].hand || []).length) return;   // prázdná ruka = jen ukáže karty
                if (_dorPos(j) === Infinity) return;                 // spojence nenutím střílet
                if (!dorothyTargets(state, j, _dorBang.card).some(t => _dorShoot.includes(t))) return;
                if (!_dorBest || _dorPos(j) < _dorPos(_dorBest)) _dorBest = j;
            });
        }
        if (_dorBest != null) {
            consider(24, { event: 'dorothy_command',
                           payload: { cardName: _dorBang.card.name, targetIdx: _dorBest } });
        }
    }
    // Lee Van Kliff (Divoký západ): odhodí kartu BANG! a zopakuje efekt hnědé karty,
    // kterou právě zahrál. Co je k opakování a jaký cíl to chce, říká `lvkOffer`
    // (core/playability.js) – tentýž predikát, jakým se ptá server, takže se hra jen
    // botů nemůže zaseknout na tiše odmítnuté akci.
    // Cena je karta BANG!, takže se to nevyplatí vždycky: opakování „za nic" (léčení na
    // plný život, krádež hráči bez karet) se rovnou nenabídne a skóre je nižší než
    // u výstřelu tou samou kartou.
    const _lvk = lvkOffer(state, me, myIndex);
    if (_lvk) {
        // Zaplať tou nejpostradatelnější kartou, kterou to jde (pod Zúčtováním jich
        // může být víc než jen karty Bang!).
        let payId = null, payLow = Infinity;
        me.hand.forEach(c => {
            if (!lvkPayOk(state, me, myIndex, c)) return;
            if (keepScore(c) < payLow) { payLow = keepScore(c); payId = c.id; }
        });
        const okTarget = (i) => lvkTargetOk(state, me, myIndex, i);
        let targetIdx = null, score = 0;
        if (payId != null) {
            switch (_lvk.aim) {
                case 'shoot':
                case 'duel': {
                    const t = shootTargets(state, myIndex, beliefs).find(e => okTarget(e.idx));
                    if (t) { targetIdx = t.idx; score = _lvk.effect === 'sniper' ? 34 : 30; }
                    break;
                }
                case 'panic':
                case 'catbalou':
                case 'steal': {
                    const t = henryAwarePick(state, myIndex, rankEnemies(state, myIndex, beliefs),
                        e => okTarget(e.idx) && _hasWorthTaking(state.players[e.idx]));
                    if (t) { targetIdx = t.idx; score = 26; }
                    break;
                }
                case 'heal': {
                    if (canHeal(me)) { targetIdx = myIndex; score = me.health <= 2 ? 30 : 10; }
                    break;
                }
                // Ozbrojení a nebezpeční – Šíp a Squaw (jeden cíl, bez vylepšení); vybírá se
                // stejně jako při zahrání z ruky.
                case 'arrow': {
                    const t = adBotArrowTargets(state, myIndex, beliefs).find(e => okTarget(e.idx));
                    if (t) { targetIdx = t.idx; score = 24; }
                    break;
                }
                case 'squaw': {
                    const bt = adBotBoardTarget(state, myIndex, beliefs);
                    if (bt && okTarget(bt.idx)) { targetIdx = bt.idx; score = bt.idx === myIndex ? 28 : 18 + bt.pick.value; }
                    break;
                }
                default: {
                    // Efekty bez cíle. Karty za víc karet vrací zaplacený BANG! s úrokem,
                    // léčení má cenu jen se zraněním, hromadný útok jen s převahou nepřátel.
                    // Opakované lízání platí kartou BANG!, která jde do odhozu – s prázdnými
                    // hromádkami by si ji hráč jen lízl zpátky (drawableCount).
                    if (_lvk.effect === 'WELLS_FARGO') score = drawCardWorth(state, me, 3) ? 34 : 0;
                    else if (_lvk.effect === 'STAGECOACH') score = drawCardWorth(state, me, 2) ? 30 : 0;
                    else if (_lvk.effect === 'STORE') score = drawCardWorth(state, me, 2) ? 30 : 0;
                    else if (_lvk.effect === 'brawl') score = henryBrawlDeadly(state, myIndex) ? 0 : 24;
                    else if (_lvk.effect === 'BEER' || _lvk.effect === 'SALOON' || _lvk.effect === 'heal_self_2') {
                        if (canHeal(me)) score = me.health <= 2 ? 30 : 8;
                    } else if (_lvk.effect === 'INDIANS' || _lvk.effect === 'GATLING') {
                        const bal = aoeBalance();
                        if (bal.pos > bal.neg) score = 26;
                    } else if (_lvk.effect === 'BANDIDOS') {
                        // Údolí stínů – Divoká banda: ostatní odhazují, tedy jako hromadný útok.
                        const bal = aoeBalance();
                        if (bal.pos > bal.neg) score = 22;
                    } else if (_lvk.effect === 'POKER') {
                        if (_vosOthersHoldCards(state, myIndex)) score = 20;
                    }
                    // Tornádo se neopakuje – výměna karet za placený BANG! se nevyplatí.
                    break;
                }
            }
        }
        if (payId != null && score > 0 && (!_lvk.aim || targetIdx != null)) {
            consider(score, { event: 'lee_van_kliff', payload: { cardId: payId, targetIdx } });
        }
    }
    // ── Zlatá horečka: obchod ───────────────────────────────────────────────
    // Nakupuje se ve fázi PLAY jako každá jiná akce, takže stačí přihodit nabídky do
    // téhož `consider`. Ptáme se STEJNÝM predikátem jako server i klient (gearBuyOk),
    // jinak by bot posílal akci, kterou pravidla mlčky odmítnou – a hra jen botů by
    // se zasekla na tahu, který nic nemění.
    if (goldRushOn(state)) {
        // Na co se šetří (0 = na nic): výdaj, který má menší cenu, počká.
        const _saveFor = gearSaveFor(state, myIndex);
        const spendOk = (val) => !_saveFor || val + SAVE_MARGIN > _saveFor;
        (state.gearRow || []).forEach((card, rowIdx) => {
            if (!card) return;
            // Láhev a Komplic: každý režim je samostatná nabídka se svým skóre. Server
            // nákup bez režimu odmítne, takže se ptá STEJNÝM predikátem i s režimem.
            const modes = gearModesOf(card);
            if (modes) {
                modes.forEach(mode => {
                    if (!gearBuyOk(state, myIndex, rowIdx, mode)) return;
                    const pick = gearModePick(state, myIndex, beliefs, mode,
                                              gearModeTargets(state, myIndex, mode));
                    if (pick && spendOk(pick.score)) consider(pick.score, { event: 'gear_buy', payload: { rowIdx, mode } });
                });
                return;
            }
            if (!gearBuyOk(state, myIndex, rowIdx)) return;
            // Wanted se vykládá na cizího hráče – koupí se jen tehdy, když je v nabídce
            // nepřítel. Cíl vybere ve fázi GEAR_TARGET tentýž gearWantedPick.
            if (gearAimedBlack(card)) {
                const pick = gearWantedPick(state, myIndex, beliefs,
                                            gearBlackTargets(state, myIndex, card));
                if (pick && spendOk(pick.score)) consider(pick.score, { event: 'gear_buy', payload: { rowIdx } });
                return;
            }
            const val = gearValueFor(state, myIndex, card);
            if (val > 0 && spendOk(val)) consider(val, { event: 'gear_buy', payload: { rowIdx } });
        });
        // Pivo za valoun jen s PLNÝM životem: jinak je vyléčení cennější než zlato
        // (a Pivo na plný život stejně nejde zahrát, takže by v ruce jen leželo).
        if (!canHeal(me)) {
            const bi = me.hand.findIndex(c => c && !c._placeholder && beerNuggetOk(state, myIndex, c));
            if (bi !== -1 && recycleOk(me)) consider(6, { event: 'beer_for_nugget', payload: { cardIdx: bi } });
        }
        // Donutit odhodit vybavení jen PRAVDĚPODOBNÉHO nepřítele – spojenci by tím bot
        // jen ubližoval a přišel by o valouny.
        state.players.forEach((t, i) => {
            if (i === myIndex || !isInPlay(t)) return;
            if (hostilityOf(state, myIndex, i, beliefs) <= ENEMY_EPS) return;
            // Údolí stínů – Henry Block za odhozené vybavení vystřelí: s výstřelem, který
            // by bota vyřadil, vůbec, jinak jen za poloviční cenu.
            const henry = henryFires(state, i, myIndex);
            if (henry && henryShotDeadly(state, myIndex)) return;
            (t.gear || []).forEach((g, gearIdx) => {
                if (!gearForceOk(state, myIndex, i, gearIdx)) return;
                // Cena po MAJITELI: Kalumet Apache Kida nebo vybavení ducha nestojí
                // za valouny – cíl z nich nic nemá, nebo o ně na konci tahu přijde sám.
                const val = gearValueFor(state, i, g) / (henry ? 4 : 2);
                if (val > 0 && spendOk(val)) consider(val, { event: 'gear_force_discard', payload: { targetIdx: i, gearIdx } });
            });
        });
        // Placené vybavení (fáze 3). Obojí je laciná vata na konec tahu – nákupy nového
        // vybavení mají přednost, protože se platí jednou a hrají do konce hry.
        // Rýžovací mísa: karta za valoun. S Batohem si bot drží 2 valouny na záchranu
        // posledního života – jinak by je prorýžoval a pak umřel s Batohem před sebou.
        const _keep = hasGearFor(state, myIndex, 'ZH_BATOH') ? 2 : 0;
        if (gearPanOk(state, myIndex) && (me.nuggets || 0) - 1 >= _keep && drawCardWorth(state, me, 1)
            && spendOk(11)) {
            consider(11, { event: 'gear_pan', payload: {} });
        }
        // Batoh ve svém tahu jen s málo životy (léčení jako každé jiné). Jinak si bot
        // valouny nechá – na nákup, nebo na záchranu posledního života mimo tah.
        if (gearRucksackOk(state, myIndex) && me.health <= 2) {
            consider(28, { event: 'gear_rucksack', payload: {} });
        }
        // ── Postavy rozšíření (fáze 6) ──────────────────────────────────────
        // Tři z nich jsou akce ve fázi PLAY, takže se ptají stejnými predikáty jako
        // server a klient (core/goldRush.js) – jinak by bot posílal akci, kterou
        // pravidla mlčky odmítnou, a hra jen botů by se zasekla na tahu bez změny.
        // S Batohem si bot drží 2 valouny na záchranu posledního života (jako u mísy).
        const _nug = me.nuggets || 0;
        const _save = hasGearFor(state, myIndex, 'ZH_BATOH') ? 2 : 0;
        // Raddie Snake: valoun za kartu, až 2× za tah. Stejná cena i hodnota jako
        // Rýžovací mísa, takže i stejné skóre.
        if (raddieSnakeOk(state, myIndex) && _nug - 1 >= _save && drawCardWorth(state, me, 1) && spendOk(11)) {
            consider(11, { event: 'raddie_snake', payload: {} });
        }
        // Josh McCloud: 2 valouny za vrchní kartu balíčku vybavení. Je to nákup naslepo,
        // takže menší skóre než cílená koupě z obchodu – zato vždycky něco přinese.
        // Pravidla počet líznutí neomezují, ale bot s plnou kapsou by jinak točil
        // balíček vybavení donekonečna a tah by nikdy neskončil (hnědé karty se vracejí
        // pod balíček, takže se nevyčerpá) – stejná past jako u RECYCLE_CAP.
        if (joshMcCloudOk(state, myIndex) && _nug - JOSH_COST >= _save &&
            joshUsesThisTurn(state, myIndex) < JOSH_BOT_CAP && spendOk(12)) {
            consider(12, { event: 'josh_mccloud', payload: {} });
        }
        // Jacky Murieta: 2 valouny za výstřel bez karty. Valoun se zásahem vrátí, takže
        // na nepřítele v dostřelu se vyplatí skoro vždycky.
        if (jackyMurietaOk(state, myIndex) && _nug - JACKY_COST >= _save) {
            const _reach = jackyTargets(state, myIndex);
            const _tgt = shootTargets(state, myIndex, beliefs).find(e => _reach.includes(e.idx));
            if (_tgt) consider(19, { event: 'jacky_murieta', payload: { targetIdx: _tgt.idx } });
        }
    }

    if (hasAbility(me, 'Doc Holyday') && !me._docUsed && me.hand.length >= 3) {
        const reach = weaponReach(state, me.weapon);
        const tgt = shootTargets(state, myIndex, beliefs).find(e => computeDistance(state, myIndex, e.idx, { noBell: true }) <= reach);
        if (tgt) {
            // Zaplať dvěma nejméně cennými kartami.
            // Právo západu: vynucenou kartu zaplatit nelze – ze seznamu vypadne.
            const order = me.hand.map((c, i) => i)
                .filter(i => !lawProtectedCard(state, me, myIndex, me.hand[i]))
                .sort((a, b) => keepScore(me.hand[a]) - keepScore(me.hand[b]));
            if (order.length >= 2)
                consider(28, { event: 'doc_holyday', payload: { cardIndices: [order[0], order[1]], targetIdx: tgt.idx } });
        }
    }

    return best.intent;
}

// ── Hlavní vstup ─────────────────────────────────────────────────────────────
// Ozbrojení a nebezpeční – Bandalír se zapíná vědomě (bug V): když ho bot zapnout smí,
// rozhoduje se se zapnutým (limit BANG! +1) a zvolený BANG! nese `band: true` – cenu
// server zaplatí jen za BANG! opravdu nad limit. Příznak na hráči jen po dobu dotazu.
function decideBotAction(state, myIndex, beliefs) {
    const me = state.players?.[myIndex];
    if (!me || !adBandArmOk(state, myIndex)) return _decideBotActionRun(state, myIndex, beliefs);
    const intent = adBandWith(state, myIndex, true, () => _decideBotActionRun(state, myIndex, beliefs));
    // Bandalír pouští nad limit JEN kartu BANG! (_adBandCardOk, výčet adBandCards). Cokoli
    // jiného, co čerpá limit, by server se zapnutým Bandalírem odmítl a bot by to posílal
    // pořád dokola: Roztříštěná kulka (Údolí stínů) jde jinou akcí, Revolver s nožem
    // (Velká vlaková loupež) sice přes play_bang, ale kartou BANG! není (R13) – proto se
    // ptá výčtu karet, ne jen druhu akce. Zbytek se rozhoduje s vypnutým Bandalírem.
    const bandCard = intent && intent.event === 'play_bang' && me.hand[intent.payload?.cardIdx];
    if (bandCard && adBandCards(state, myIndex).some(c => c.id === bandCard.id)) {
        intent.payload = { ...intent.payload, band: true };
        return intent;
    }
    return _decideBotActionRun(state, myIndex, beliefs);
}

function _decideBotActionRun(state, myIndex, beliefs) {
    const me = state.players[myIndex];
    if (!me) return null;

    // Výběr postavy / ponechání přeživší postavy řešíme podle konkrétního hráče.
    if (state.phase === 'CHARACTER_SELECT') {
        if (me._awaitingKeepChoice) {
            return { event: 'keep_character', payload: decideKeepCharacter(me._survivorChar) };
        }
        if (!me.character && me.charChoices?.length) {
            return { event: 'select_character', payload: chooseCharacter(me.charChoices) };
        }
        return null;
    }

    // Na víc hráčů se čeká naráz jen u kolečka voleb Údolí stínů (pendingActors) –
    // tam smí bot vybrat, i když není první v pořadí.
    const pa = pendingActors(state).find(a => a.idx === myIndex);
    if (!pa) return null;

    // Beliefy si v testech/serveru předá volající; kdyby chyběly, spočítej z prázdného ledgeru.
    if (!beliefs) beliefs = computeBeliefs(state, state.behaviorLedger || { pairs: {} }, myIndex);

    switch (pa.kind) {
        case 'PLAY':
            return gtrBotBlazeWrap(state, myIndex, beliefs, decidePlay(state, myIndex, beliefs));

        case 'DISCARD': {
            let worst = 0;
            me.hand.forEach((c, i) => { if (keepScore(c) < keepScore(me.hand[worst])) worst = i; });
            return { event: 'discard_card', payload: worst };
        }

        case 'RESPOND': {
            const req = state.pendingResponse.requiredCard;
            // Fistful – Odražená střela: v sázce není život, ale konkrétní vyložená karta.
            // Vedle! je cennější než většina z nich, takže se brání jen to, co za to stojí
            // (Vězení/Dynamit ať klidně odletí). Pivo ani Sid tady zachránit nemůžou –
            // server je odmítne (viz beerLastLifeSave), takže se o ně ani nepokoušej.
            const _rico = state.pendingResponse.ricochet;
            if (_rico && !ricochetWorthDefending(state, _rico)) {
                return { event: 'respond_to_card', payload: { playerIdx: myIndex, cardIndex: null } };
            }
            // Ozbrojení a nebezpeční – Ms. Abigail: výstřel kartou J–A ignoruje zadarmo
            // (žádná karta z ruky, žádný žeton) – lepší obrana neexistuje.
            if (adAbigailRespondOk(state, myIndex)) return { event: 'ad_abigail', payload: {} };
            // Velká vlaková loupež – Evan Babbit: odkloní BANG! na nepřítele ve vzdálenosti 1.
            const _evan = gtrBotEvan(state, myIndex, beliefs);
            if (_evan) return { event: 'gtr_evan', payload: _evan };
            // Kazatel (High Noon): ve svém tahu nesmí hráč zahrát Bang! ani jako odpověď
            // v duelu (FAQ H2) – server by kartu odmítl a bot by to zkoušel donekonečna.
            // Želízka (High Noon): ve vlastním tahu (duel) projde jen zvolená barva.
            // Údolí stínů – Colorado Bill sejmul piky: BANG! nejde zrušit ničím – server by
            // každé Vedle! (i zelené ze stolu) mlčky odmítl a bot by ho posílal dokola.
            const _unavoidable = vosUnavoidable(state);
            const isDodge = (c) => !suitBlockedFor(state, myIndex, c) && (req === T.MISSED
                ? (playsAsMissed(state, me, c) && !_unavoidable)
                : (!preacherBlocks(state, me, myIndex, c) && playsAsBang(state, me, c)));
            // Ozbrojení a nebezpeční – Bedna: zaplať z ní a karty v ruce si nech.
            if (adCrateOk(state, myIndex)) return { event: 'ad_crate', payload: {} };
            let dodgeIdx = me.hand.findIndex(isDodge);
            // Údolí stínů – Opětovná palba: uhne A vystřelí zpět. Proti nepříteli ji bot
            // hraje přednostně, proti spojenci (nebo útoku bez střelce) až jako poslední.
            if (dodgeIdx !== -1 && req === T.MISSED) {
                const orig = state.pendingResponse.originatorIdx;
                const backAtEnemy = orig != null && orig !== myIndex &&
                    hostilityOf(state, myIndex, orig, beliefs) > ENEMY_EPS;
                const isBack = (c) => c && c.type === 'Opětovná palba';
                const pref = me.hand.findIndex(c => isDodge(c) && (backAtEnemy ? isBack(c) : !isBack(c)));
                if (pref !== -1) dodgeIdx = pref;
            }
            if (dodgeIdx !== -1) return { event: 'respond_to_card', payload: { playerIdx: myIndex, cardIndex: dodgeIdx } };

            // Nelze uhnout z ruky – zkus zelenou Vedle!-kartu ze stolu (Železný plát/Bible/…).
            // Belle Star na svém tahu ruší cizí karty na stole → tehdy zelenou obranu nelze použít
            // (jinak by handleResponse kartu nespotřeboval a bot by ji zkoušel donekonečna = stall).
            const attacker = state.players[state.pendingResponse.originatorIdx];
            const belleIgnores = state.pendingResponse.originatorIdx === actingIdx(state)
                && hasAbility(attacker, 'Belle Star');
            // Laso (Fistful) ruší karty na stole úplně stejně – a ze stejného důvodu.
            if (req === T.MISSED && !belleIgnores && !boardDeadFor(state) && !_unavoidable && !adMuted(me)) {
                const greenMiss = (me.board || []).find(c => c.green && c.activate === 'miss'
                    && c._playedTurn !== state.turnId);
                if (greenMiss) return { event: 'respond_to_card', payload: { playerIdx: myIndex, cardIndex: null, boardCardId: greenMiss.id } };
            }
            // Velká vlaková loupež – vagon jako Vedle! / BANG! (Zavazadlový, Služební, Spací vůz).
            const _gtrReact = gtrBotReact(state, myIndex);
            if (_gtrReact) return _gtrReact;
            // Údolí stínů – Útěk proti bang-efektu na jediný cíl (až po obyčejném Vedle!:
            // Útěk je jediná karta, která uhne i Vězení nebo Panice).
            const escIdx = me.hand.findIndex(c => escapeRespondOk(state, myIndex, c));
            if (escIdx !== -1) return { event: 'respond_to_card', payload: { playerIdx: myIndex, cardIndex: escIdx } };

            // Pořád nelze uhnout — záchrana při posledním životě (Pivo / Sid Ketchum).
            const aliveCount = inPlayCount(state.players);   // duch se počítá (Město duchů)
            if (me.health === 1 && !_rico) {
                // Limit „ve dvou hráčích" platí jen na kartu Pivo, na Sida Ketchuma ne.
                const beerIdx = (beerBlockedFor(state) || aliveCount <= 2) ? -1
                    : me.hand.findIndex(c => c.type === T.BEER && !suitBlockedFor(state, myIndex, c));
                if (beerIdx !== -1) return { event: 'respond_with_beer', payload: { playerIdx: myIndex, cardIdx: beerIdx } };
                if (gearRucksackSaveOk(state, myIndex)) return { event: 'gear_rucksack', payload: {} };
                if (hasAbility(me, 'Sid Ketchum') && me.hand.length >= 2) {
                    const order = me.hand.map((c, i) => i).sort((a, b) => keepScore(me.hand[a]) - keepScore(me.hand[b]));
                    return { event: 'sid_ketchum_discard_both', payload: { playerIdx: myIndex, cardIdx1: order[0], cardIdx2: order[1] } };
                }
            }
            // Zlatá horečka – Batoh není Pivo, takže ho limit „ve dvou hráčích" nebrzdí
            // (a Odraženou střelu vylučuje sám predikát).
            if (gearRucksackSaveOk(state, myIndex)) return { event: 'gear_rucksack', payload: {} };
            return { event: 'respond_to_card', payload: { playerIdx: myIndex, cardIndex: null } };
        }

        case 'DRAW': {
            const ds = state.drawPhaseState;
            const opts = ds.options || ['deck'];
            // Údolí stínů – Evelyn Shebang: o kartu méně → BANG! na vzdálenost 1. Jen na
            // nepřítele, na kterého smí střílet (stejná brzda jako u výstřelu kartou).
            if (evelynOffer(state, myIndex)) {
                const ev = evelynTargets(state, myIndex);
                const tgt = shootTargets(state, myIndex, beliefs).find(e => ev.includes(e.idx));
                if (tgt) return { event: 'draw_card', payload: { source: 'evelyn', sourceIdx: tgt.idx } };
            }
            // Pálenka (Fistful): vynechat celou fázi lízání za 1 život. Vyplatí se to jen
            // zraněnému, který už má co hrát – jinak jsou karty cennější. Duch (Město duchů)
            // o naléčený život na konci tahu zase přijde, takže si radši líže.
            if (ds.cardsDrawn === 0 && opts.includes('liquor') && !me._ghost &&
                canHeal(me) && me.hand.length >= 3) {
                return { event: 'draw_card', payload: { source: 'liquor', sourceIdx: null } };
            }
            // Jesse Jones a Pat Brennan od Henryho Blocka nelížou nikdy: balíček je vždycky
            // po ruce zadarmo, kdežto karta od Henryho stojí výstřel.
            if (ds.cardsDrawn === 0 && opts.includes('opponent_hand')) {
                const tgt = rankEnemies(state, myIndex, beliefs, false).find(e =>
                    state.players[e.idx].hand.length > 0 && !henryFires(state, e.idx, myIndex));
                if (tgt) return { event: 'draw_card', payload: { source: 'opponent_hand', sourceIdx: tgt.idx } };
            }
            // Pat Brennan: místo lízání vezmi hodnotnou kartu ze STOLU nepřítele (zbraň/modrou).
            // Jen s kartou Bang! v ruce: bez ní mu zbraň ani modrá karta nepomůže a karty
            // potřebuje z balíčku. Jinak se dva Patové (nebo Pat a Vera Custer, která ho
            // kopíruje) ve dvou zacyklí: berou si Rev. Carabine pořád dokola, nikdo nelíže
            // a hra nikdy neskončí (zátěž Dodge City, ~1 hra z 800).
            if (ds.cardsDrawn === 0 && opts.includes('board') &&
                me.hand.some(c => playsAsBang(state, me, c))) {
                const tgt = rankEnemies(state, myIndex, beliefs, false).find(e => {
                    const p = state.players[e.idx];
                    if (henryFires(state, e.idx, myIndex)) return false;
                    return (p.weapon && p.weapon.id !== -1) || (p.board || []).length > 0;
                });
                if (tgt) {
                    const p = state.players[tgt.idx];
                    if (p.weapon && p.weapon.id !== -1 && weaponRange(p.weapon) > 1) {
                        return { event: 'draw_card', payload: { source: 'board', sourceIdx: tgt.idx, area: 'weapon', cardIdx: null } };
                    }
                    if ((p.board || []).length > 0) {
                        return { event: 'draw_card', payload: { source: 'board', sourceIdx: tgt.idx, area: 'board', cardIdx: 0 } };
                    }
                    if (p.weapon && p.weapon.id !== -1) {
                        return { event: 'draw_card', payload: { source: 'board', sourceIdx: tgt.idx, area: 'weapon', cardIdx: null } };
                    }
                }
            }
            if (ds.cardsDrawn === 0 && opts.includes('discard')) {
                const top = state.deck?.discardPile?.[state.deck.discardPile.length - 1];
                if (top && [T.BANG, T.BEER, T.MISSED].includes(top.type)) {
                    return { event: 'draw_card', payload: { source: 'discard', sourceIdx: null } };
                }
            }
            return { event: 'draw_card', payload: { source: 'deck', sourceIdx: null } };
        }

        case 'KIT_CARLSON': {
            const kc = state.kitCarlsonState;
            const picked = kc.pickedIds || [];
            let bestIdx = -1, bestVal = -1;
            kc.revealed.forEach((c, i) => {
                if (picked.includes(c.id)) return;
                const v = keepScore(c);
                if (v > bestVal) { bestVal = v; bestIdx = i; }
            });
            return { event: 'kit_carlson_pick', payload: bestIdx };
        }

        case 'BLACK_JACK_CHECK':
            return { event: 'resolve_black_jack', payload: true };

        // Fistful – Claus "The Saint": z odkryté řady si nejdřív bere karty pro sebe,
        // pak dává po jedné ostatním. Komu, to je dané pořadím (cs.toIdx) – vybírá se
        // jen KTEROU kartu: sobě tu nejcennější, ostatním tu nejméně cennou.
        case 'CLAUS_GIVE': {
            const cs = state.clausState;
            const mine = cs.toIdx === state.currentPlayerIndex;
            let bestIdx = -1, bestVal = 0;
            (cs.revealed || []).forEach((c, i) => {
                if (!c || cs.picked.includes(i)) return;
                const v = keepScore(c);
                if (bestIdx === -1 || (mine ? v > bestVal : v < bestVal)) { bestIdx = i; bestVal = v; }
            });
            return { event: 'claus_give', payload: { cardIdx: bestIdx } };
        }

        case 'STORE': {
            let bestIdx = -1, bestVal = -1;
            (state.storeCards || []).forEach((c, i) => {
                if (!c) return;
                const v = keepScore(c);
                if (v > bestVal) { bestVal = v; bestIdx = i; }
            });
            return { event: 'store_pick', payload: { cardIdx: bestIdx } };
        }

        case 'BARREL_DRAW':  return { event: 'trigger_barrel_draw' };
        case 'CHECK_DRAW':   return { event: 'trigger_check_draw' };
        case 'CHECKING':     return { event: 'resolve_check' };

        case 'LUCKY_DUKE': {
            const cards = state.luckyDukeState.cards;
            const reason = state.luckyDukeState.checkContext.reason;
            const num = (v) => ({ J: 11, Q: 12, K: 13, A: 14 }[v] ?? parseInt(v));
            // Barva podle toho, co PLATÍ (Požehnání/Prokletí přebíjí vytištěnou).
            const favorable = (c) => reason === 'DYNAMITE'
                ? !(effSuit(state, c) === SPADES && num(c.value) >= 2 && num(c.value) <= 9) // chci NE „spades 2–9"
                : effSuit(state, c) === HEARTS;                                             // barel/vězení: chci srdce
            const idx = cards.findIndex(favorable);
            return { event: 'lucky_duke_pick', payload: idx !== -1 ? idx : 0 };
        }

        case 'DYNAMITE_DAMAGE': {
            const aliveCount = inPlayCount(state.players);   // duch se počítá (Město duchů)
            if (me.health === 1 && aliveCount > 2 && !beerBlockedFor(state)) {
                // Želízka (High Noon) platí i na záchranné Pivo – klikané zásahy padají
                // ve VLASTNÍM tahu (Dynamit, Ruská ruleta, Madam Zuzana), takže barva
                // sedí. Bez téhle podmínky nabídne bot Pivo, které server odmítne
                // (beerLastLifeSave, logic/response.js), stav se nezmění a další tick
                // pošle totéž → hra jen botů se zasekne na stall guardu.
                const beerIdx = me.hand.findIndex(c => c.type === T.BEER && !suitBlockedFor(state, myIndex, c));
                if (beerIdx !== -1) return { event: 'beer_dynamite_save', payload: { playerIdx: myIndex, cardIdx: beerIdx } };
            }
            // Zlatá horečka – Batoh (bez omezení Piva: dva hráči, Kazatel, Želízka).
            if (gearRucksackSaveOk(state, myIndex)) return { event: 'gear_rucksack', payload: {} };
            return { event: 'take_dynamite_hit' };
        }

        // High Noon – Pravé poledne: ztráta života na začátku tahu. Na posledním životě
        // se zachraň Pivem (pokud ho Reverend zrovna nezakazuje), jinak schytej zásah.
        case 'NOON_DAMAGE': {
            const aliveCount = inPlayCount(state.players);   // duch se počítá (Město duchů)
            if (me.health === 1 && aliveCount > 2 && !beerBlockedFor(state)) {
                // Želízka (viz DYNAMITE_DAMAGE výš) – Pravé poledne bere život taky
                // na začátku VLASTNÍHO tahu, takže se barva zvolená pro tenhle tah
                // vztahuje i na záchranné Pivo.
                const beerIdx = me.hand.findIndex(c => c.type === T.BEER && !suitBlockedFor(state, myIndex, c));
                if (beerIdx !== -1) return { event: 'beer_noon_save', payload: { playerIdx: myIndex, cardIdx: beerIdx } };
            }
            if (gearRucksackSaveOk(state, myIndex)) return { event: 'gear_rucksack', payload: {} };   // Zlatá horečka – Batoh
            return { event: 'take_noon_hit' };
        }

        // High Noon (přibalené) – Želízka: vyber barvu, se kterou toho v tomhle tahu
        // zahraju nejvíc (sčítá se hodnota karet, ne jejich počet – jedna zbraň je víc
        // než dvě karty na vyhození).
        case 'HANDCUFFS_SUIT': {
            // Fistful – Právo západu: drží-li bot vynucenou kartu, která by ve své barvě
            // šla zahrát, je volba jediná (server jinou odmítne a tick by se zacyklil).
            const mustSuit = lawHandcuffsSuit(state, me, myIndex);
            if (mustSuit) return { event: 'handcuffs_suit', payload: { suit: mustSuit } };
            const score = {};
            me.hand.forEach(c => {
                const s = effSuit(state, c);
                if (!s) return;
                score[s] = (score[s] || 0) + 1 + keepScore(c) / 10;
            });
            let best = null, bestVal = -1;
            Object.keys(score).forEach(s => { if (score[s] > bestVal) { bestVal = score[s]; best = s; } });
            return { event: 'handcuffs_suit', payload: { suit: best || HEARTS } };
        }

        // Fistful – Peyote: tipni barvu, které je vidět MÍŇ (v balíčku jí tedy zbývá víc).
        // Přestat nejde, hádá se, dokud se hráč netrefí. Počítá se z VYTIŠTĚNÉ barvy, ne
        // z effSuit – je to zrcadlo výjimky, kterou má samo pravidlo (viz peyoteGuess
        // v logic/fistful.js): s Požehnáním/Prokletím by jinak bot tipoval na jistotu.
        case 'PEYOTE': {
            let red = 0, black = 0;
            const count = (c) => {
                if (!c || c._placeholder || !c.suit) return;
                if (c.suit === HEARTS || c.suit === DIAMONDS) red++; else black++;
            };
            (state.deck?.discardPile || []).forEach(count);
            me.hand.forEach(count);
            // Čím víc karet dané barvy už leží mimo balíček, tím míně jí v něm zbývá →
            // tipuje se ta, které je vidět MÍŇ. Při shodě je to jedno, bere se červená.
            return { event: 'peyote_guess', payload: { red: red <= black } };
        }

        // Fistful – Ranč: vyměň jen karty, které bys stejně odhodil (nízké keepScore),
        // nejvýš tři – větší výměna už je hazard s rukou, se kterou se dá hrát teď.
        case 'RANCH': {
            const ids = me.hand.filter(c => c && !c._placeholder && keepScore(c) <= 2 &&
                    !lawProtectedCard(state, me, myIndex, c))   // Právo západu: vynucená karta zůstává
                .sort((a, b) => keepScore(a) - keepScore(b))
                .slice(0, 3)
                .map(c => c.id);
            return { event: 'ranch_exchange', payload: { cardIds: ids } };
        }

        // Fistful – Pokrevní bratři: 1 život zraněnému SPOJENCI. Dává se jen z přebytku
        // (zůstanou mi aspoň 3 životy) a jen tomu, kdo je jistý spojenec – nepřítele bych
        // tím posílil. Pořadí spojenců: kdo je zraněný nejvíc. Jinak „Ne, děkuji".
        case 'BLOOD_BROTHERS': {
            const targets = state.pendingBlood?.targets || [];
            let best = null, bestH = Infinity;
            if (me.health >= 3) {
                targets.forEach(i => {
                    const p = state.players[i];
                    if (!p || hostilityOf(state, myIndex, i, beliefs) > -ENEMY_EPS) return;
                    if (p.health < bestH) { bestH = p.health; best = i; }
                });
            }
            return { event: 'blood_brothers', payload: { targetIdx: best } };
        }

        // Fistful – Ruská ruleta: odhod je povinný, jde jen o to, co bolí nejmíň.
        // Nejdřív nejhorší karta z ruky (keepScore), zelenou Vedle!-kartu ze stolu až
        // jako poslední možnost – ta je dlouhodobě cennější než jedno Vedle! z ruky.
        // Kdo nemá nic, se sem vůbec nedostane (server ho rovnou posílá na 2 zásahy).
        case 'ROULETTE_DISCARD': {
            const opts = me.hand.filter(c => rouletteDiscardable(state, me, c, false));
            if (opts.length) {
                const worst = opts.reduce((a, b) => keepScore(b) < keepScore(a) ? b : a);
                return { event: 'roulette_discard', payload: { cardId: worst.id, fromBoard: false } };
            }
            // Bedna (Ozbrojení): 2 žetony místo zelené karty.
            if (adCrateOk(state, myIndex)) return { event: 'ad_crate', payload: {} };
            const green = (me.board || []).find(c => rouletteDiscardable(state, me, c, true));
            if (green) return { event: 'roulette_discard', payload: { cardId: green.id, fromBoard: true } };
            // Služební / Zavazadlový vůz (Velká vlaková loupež) – poslední možnost.
            const car = gtrBotReact(state, myIndex);
            // (`fromBoard` platí i pro modrou z ruky – server kartu najde podle ID.)
            if (car) return { event: 'roulette_discard', payload: { cardId: car.payload.boardCardId, fromBoard: true,
                ...(car.payload.gtrVia != null ? { gtrVia: car.payload.gtrVia } : {}) } };
            return null;
        }

        // Divoký západ – Miláček Valentýn: odhazuje se celá ruka, takže je jedno, čím
        // se začne – ale hrát se to musí kartu po kartě (klikací fáze, bug 35).
        case 'VALENTINE_DISCARD': {
            const c = me.hand[0];
            return c ? { event: 'valentine_discard', payload: { cardId: c.id } } : null;
        }

        // Divoký západ – Youl Grinner: dát kartu je povinné, jen se vybírá, co bolí
        // nejmíň (keepScore, stejně jako u Ruské rulety). Prázdnou ruku sem server
        // neposílá (kolečko takové hráče přeskakuje).
        case 'GRINNER_GIVE': {
            if (!me.hand.length) return null;
            const worst = me.hand.reduce((a, b) => keepScore(b) < keepScore(a) ? b : a);
            return { event: 'grinner_give', payload: { cardId: worst.id } };
        }

        // Údolí stínů – Brokovnice: odhoz je povinný, jen se vybírá, co bolí nejmíň.
        // Prázdnou ruku sem fronta neposílá (_pruneSuzyQueue takový krok zahodí).
        case 'SHOTGUN_DISCARD': {
            if (!me.hand.length) return null;
            const worst = me.hand.reduce((a, b) => keepScore(b) < keepScore(a) ? b : a);
            return { event: 'vos_pick', payload: { cardIds: [worst.id], playerIdx: myIndex } };
        }

        // Údolí stínů – kolečko voleb (Divoká banda, Tornádo, Poker). Vždy se posílá volba,
        // kterou pustí vosRoundPickOk – kdyby ne, server ji mlčky odmítne a hra se zasekne.
        //   Divoká banda – radši jedna karta BANG! (nejlacinější) než dvě karty,
        //   Tornádo      – sousedovi putují nejhorší karty,
        //   Poker        – hraje-li Poker nepřítel a bot drží Eso, vyloží Eso (zablokuje
        //                  mu výběr); jinak tu nejhorší.
        case 'BANDIDOS_DISCARD':
        case 'TORNADO_PICK':
        case 'POKER_PICK': {
            const hand = me.hand.filter(c => c && !c._placeholder);
            if (!hand.length) return null;
            const pick = (cards) => ({ event: 'vos_pick', payload: { cardIds: cards.map(c => c.id), playerIdx: myIndex } });
            const sorted = hand.slice().sort((a, b) => keepScore(a) - keepScore(b));
            const r = state.pendingVosRound || {};
            if (pa.kind === 'BANDIDOS_DISCARD' && hand.length > 1) {
                const bang = sorted.find(c => playsAsBang(state, me, c));
                if (bang) return pick([bang]);
            }
            if (pa.kind === 'POKER_PICK' && r.byIdx != null &&
                hostilityOf(state, myIndex, r.byIdx, beliefs) > ENEMY_EPS) {
                const ace = sorted.find(c => c.value === 'A');
                if (ace) return pick([ace]);
            }
            const need = pa.kind === 'POKER_PICK' ? 1 : Math.min(2, hand.length);
            return pick(sorted.slice(0, need));
        }
        // Poker: z vyložených karet si bot vezme 2 nejcennější (Dynamit radši nechá ležet).
        case 'POKER_TAKE': {
            const pool = (state.pendingVosRound?.pool || []).map(e => e.card)
                .filter(c => c && keepScore(c) > 0)
                .sort((a, b) => keepScore(b) - keepScore(a));
            return { event: 'vos_poker_take', payload: { cardIds: pool.slice(0, 2).map(c => c.id), playerIdx: myIndex } };
        }

        // Ozbrojení a nebezpeční – rozmístění žetonů ze zásoby: žeton je vždycky k užitku,
        // takže bot rozmístí všechny (adBotPlaceTarget); když není kam, nechá je v zásobě.
        // Bomba po červeném sejmutí: nejpravděpodobnějšímu nepříteli, radši zraněnému
        // (rankEnemies řadí podle nepřátelskosti a zranění). Když nikdo nepřítelem není,
        // komukoli – předat ji musí.
        // Velká vlaková loupež – šance vzít vagon na konečné: stejný výběr jako ve fázi 2
        // (gtrBotTake, posun zdarma tu nejde), jinak se šance vzdá.
        // Velká vlaková loupež – fáze vagonů (V3).
        case 'GTR_CATTLE':
        case 'GTR_MAIL':
        case 'GTR_LOUNGE':
        case 'GTR_GHOST_GIVE':
        case 'GTR_ROBBERY':
        case 'GTR_MAP':
        case 'GTR_SHADE':
            return gtrBotPhase(state, myIndex, pa.kind, beliefs);

        case 'GTR_BLAZE':
            return { event: 'gtr_blaze', payload: { exempt: gtrBotBlazeExempt(state, myIndex, beliefs,
                state.gtrTrain && state.gtrTrain.loco === 'LELAND' ? 'good' : 'bad') } };

        case 'GTR_EOTL_TAKE': {
            const tk = gtrBotTake(state, myIndex, beliefs);
            return tk ? { event: 'gtr_take', payload: tk.payload } : { event: 'gtr_eotl_pass', payload: {} };
        }

        case 'AD_BOMB_PASS': {
            const ok = adBombPassTargets(state, myIndex);
            const e = rankEnemies(state, myIndex, beliefs, false).find(x => ok.includes(x.idx));
            const t = e ? e.idx : ok[0];
            return t == null ? null : { event: 'ad_bomb_pass', payload: { targetIdx: t } };
        }

        // Stepní běžec: zopakovat sejmutí, které dopadlo špatně pro mou stranu (moje
        // neúspěšné Vězení, spojencův výbuch) nebo dobře pro nepřítele (jeho úspěšný
        // Barel). U hráče, o kterém nic nevím, žeton nepálí. Nechat jde vždycky a žetony
        // dojdou, takže se okno nezacyklí.
        case 'AD_REDRAW_OFFER': {
            const pr = state.pendingAdRedraw;
            const v = pr ? adCheckVerdict(state, state.currentCheck) : null;
            if (!v) return { event: 'ad_redraw', payload: { redo: false } };
            const ci = pr.checkerIdx;
            let side = 0;   // +1 = moje strana, −1 = nepřítel, 0 = nevím
            if (ci === myIndex) side = 1;
            else if (beliefs && state.players[ci]) {
                if (hostilityOf(state, myIndex, ci, beliefs) > ENEMY_EPS) side = -1;
                else if (allyRisk(state, myIndex, ci, beliefs) >= 0.7) side = 1;
            }
            const redo = (side === 1 && !v.good) || (side === -1 && v.good);
            return { event: 'ad_redraw', payload: { redo } };
        }

        // Al Preacher: karta za 2 ⛁ se vyplatí, dokud ji nebude muset na konci tahu
        // odhodit (ruka pod limitem). Platí jako vždycky: nejdřív postava, pak karty.
        case 'AD_AL_OFFER': {
            const pay = adBotPay(state, myIndex, AD_AL_COST);
            const want = !!pay && me.hand.length < Math.max(1, me.health);
            return { event: 'ad_al', payload: { pay: want ? pay : null } };
        }

        case 'AD_PLACE': {
            const t = adBotPlaceTarget(state, myIndex);
            return t ? { event: 'ad_place', payload: { seat: t.seat, cardId: t.cardId } }
                     : { event: 'ad_place_done' };
        }

        // Údolí stínů – Limonádový Jim: za cizí Pivo „odhoď kartu, doplň 1 život". Karta za
        // život se vyplatí, když je karta málo cenná (keepScore ≤ 4: Vězení, Hokynářství,
        // Panika…), nebo když jde do tuhého (≤ 2 životy) – tehdy padne cokoli kromě Piva,
        // které by si léčení stejně dalo samo. Odmítnout jde vždycky, takže se nezasekne.
        case 'LEMONADE_OFFER': {
            const decline = { event: 'vos_lemonade', payload: { cardId: null, playerIdx: myIndex } };
            const pool = me.hand.filter(c => c && !lawProtectedCard(state, me, myIndex, c));
            if (!pool.length || !canHeal(me)) return decline;
            const worst = pool.reduce((a, b) => keepScore(b) < keepScore(a) ? b : a);
            const v = keepScore(worst);
            if (v <= 4 || (me.health <= 2 && worst.type !== T.BEER)) {
                return { event: 'vos_lemonade', payload: { cardId: worst.id, playerIdx: myIndex } };
            }
            return decline;
        }

        // Údolí stínů – okno úniku (Útěk / Mick Defender). Uhnout se vyplatí, když efekt
        // škodí: Vězení a Chřestýš vždycky, Odměna jen levným Útěkem, Panika/Cat Balou
        // nepřítele vždycky – spojenec mi jimi nejspíš sundává Vězení/Dynamit (pak
        // nechat), a Duel, když nemám aspoň dvě karty BANG!. Mick si kartu Vedle! šetří
        // na BANG! – utratí ji jen na Vězení/Chřestýše, nebo když jich má víc. Odmítnout
        // jde vždycky, takže se nezasekne.
        case 'EVADE_OFFER': {
            const pe = state.pendingEvade;
            const decline = { event: 'vos_evade', payload: { cardId: null, playerIdx: myIndex } };
            // Ozbrojení a nebezpeční – Ms. Abigail: ignoruje zadarmo. Nechá proběhnout jen
            // výběr karty od jistého spojence, když má na stole něco, co jí škodí (Vězení,
            // Dynamit, Bomba) – spojenec jí to nejspíš bere.
            if (pe && pe.abigail) {
                const r0 = pe.resume || {};
                const friendly = r0.kind === 'SELECTION' && beliefs &&
                    allyRisk(state, myIndex, pe.attackerIdx, beliefs) >= 0.7 &&
                    (me.board || []).some(c => boardCardValue(c) < 0);
                if (!friendly) return { event: 'ad_abigail', payload: {} };
            }
            const opts = pe ? evadeOptions(state, myIndex) : [];
            if (!opts.length) return decline;
            const escapes = opts.filter(c => c.type === 'Útěk');
            const misses = opts.filter(c => c.type !== 'Útěk');
            const r = pe.resume || {};
            const placed = r.kind === 'PLACE'
                ? (me.board || []).find(c => c && c.id === r.cardId) : null;
            const hostile = hostilityOf(state, myIndex, pe.attackerIdx, beliefs) > ENEMY_EPS;
            let want = false, severe = false;
            if (placed) {
                severe = placed.type === T.JAIL || placed.type === T.RATTLESNAKE;
                want = severe || (placed.type === T.BOUNTY && escapes.length > 0);
            } else if (r.kind === 'DUEL') {
                want = me.hand.filter(c => playsAsBang(state, me, c)).length < 2;
            } else {
                const helpful = (me.board || []).some(c => boardCardValue(c) < 0);
                want = hostile || !helpful;
            }
            if (!want) return decline;
            const pool = escapes.length ? escapes
                       : ((severe || misses.length >= 2 || r.kind === 'DUEL') ? misses : []);
            if (!pool.length) return decline;
            const pick = pool.reduce((a, b) => keepScore(b) < keepScore(a) ? b : a);
            return { event: 'vos_evade', payload: { cardId: pick.id, playerIdx: myIndex } };
        }

        // Údolí stínů – okno záchrany (Obětavý skok). Zachraňuje se jen pravděpodobný
        // spojenec: za jednu kartu mu zůstane život a já si vezmu dvě. Na posledním životě
        // stačí, když je spíš spojenec než nepřítel – jinak by zbytečně umřel. Nepříteli
        // nikdy. Odmítnout jde vždycky, takže se nezasekne.
        case 'SAVE_OFFER': {
            const ps = state.pendingSave;
            const decline = { event: 'vos_save', payload: { use: false, playerIdx: myIndex } };
            const v = ps && state.players[ps.victimIdx];
            if (!v || !me.hand.some(c => c && c.type === T.SAVED)) return decline;
            const ep = enemyProbability(teamRole(me), beliefs[ps.victimIdx], hostOpts(state, beliefs, myIndex));
            const save = ep <= SAVE_ALLY_P || (v.health <= 1 && ep < 0.5);
            return save ? { event: 'vos_save', payload: { use: true, playerIdx: myIndex } } : decline;
        }

        // …a odměna: spojence neokrádám (2 z balíčku), nepříteli beru z ruky, má-li dvě
        // karty. Henry Block by na mě za kartu z ruky vystřelil – od něj radši z balíčku.
        case 'SAVE_REWARD': {
            const r = state.pendingSaveReward;
            const deck = { event: 'vos_save_reward', payload: { from: 'deck', playerIdx: myIndex } };
            const v = r && state.players[r.victimIdx];
            if (!v || saveRewardHandCount(state) < 2 || hasAbility(v, 'Henry Block')) return deck;
            const ep = enemyProbability(teamRole(me), beliefs[r.victimIdx], hostOpts(state, beliefs, myIndex));
            return ep >= 0.5 ? { event: 'vos_save_reward', payload: { from: 'hand', playerIdx: myIndex } } : deck;
        }

        // High Noon (přibalené) – Nová identita: vyměň postavu jen tehdy, když jsem na tom
        // se životy hůř, než kolik jich výměnou dostanu (jinak by to byl čistý propad).
        case 'NEW_IDENTITY': {
            const take = me.health < 2 || (me.health === 2 && CHAR_RANK[state.pendingNewIdentity?.character] > CHAR_RANK[me.character]);
            return { event: 'new_identity_choose', payload: { take: !!take } };
        }

        // Divoký západ – Greygory Deck: nechat si dvojici postav, nebo líznout novou?
        // Nová je NÁHODNÁ, takže se výměna vyplatí jen tehdy, když je ta současná pod
        // průměrem balíčku postav (GREYGORY_AVG) – nebo když v ní karta chybí úplně
        // (na začátku hry nezbyla volná).
        // Zlatá horečka – Panák: „hráč dle tvé volby (i ty) si doplní 1 život."
        // Sobě, pokud je v nabídce (bot si Panáka kupuje jen zraněný); jinak
        // nejzraněnějšímu SPOJENCI. Volba je POVINNÁ – nabídka obsahuje jen hráče,
        // kterým je co léčit, takže se vždycky vrací legální cíl.
        case 'GEAR_TARGET': {
            const targets = state.pendingGearTarget?.targets || [];
            // Láhev / Komplic „jako" cílená karta: cíl vybírá tentýž gearModePick, podle
            // kterého se kupovalo. Volba je povinná (zaplaceno je), takže když by mezitím
            // nikdo neprošel (nemělo by nastat), vezme se první legální cíl.
            const mode = state.pendingGearTarget?.mode;
            if (mode) {
                const pick = gearModePick(state, myIndex, beliefs, mode, targets);
                const t = pick && pick.targetIdx != null ? pick.targetIdx : targets[0];
                return { event: 'gear_target', payload: { targetIdx: t } };
            }
            // Wanted: odměna na hlavu nepřítele (nikdy na vlastní – proto ne větev Panáka
            // pod tím). Volba je povinná, takže bez nepřítele padne na první legální cíl.
            if (state.pendingGearTarget?.card) {
                const pick = gearWantedPick(state, myIndex, beliefs, targets);
                return { event: 'gear_target',
                         payload: { targetIdx: pick ? pick.targetIdx : targets[0] } };
            }
            if (targets.includes(myIndex)) return { event: 'gear_target', payload: { targetIdx: myIndex } };
            let pick = targets[0], pickH = Infinity;
            targets.forEach(i => {
                if (hostilityOf(state, myIndex, i, beliefs) > -ENEMY_EPS) return;
                const p = state.players[i];
                if (p && p.health < pickH) { pickH = p.health; pick = i; }
            });
            return { event: 'gear_target', payload: { targetIdx: pick } };
        }

        // Zlatá horečka – Josh McCloud si lízl Láhev / Komplice a teď volí způsob.
        // Rozhoduje tentýž gearModePick jako u nákupu; volba je POVINNÁ (karta je
        // zaplacená a nabídnuté režimy pravidla prověřila), takže se vždy něco vrátí.
        case 'GEAR_MODE': {
            const modes = state.pendingGearMode?.modes || [];
            let best = modes[0], bestScore = -Infinity;
            modes.forEach(m => {
                const pick = gearModePick(state, myIndex, beliefs, m, gearModeTargets(state, myIndex, m));
                const sc = pick ? pick.score : 0;
                if (sc > bestScore) { bestScore = sc; best = m; }
            });
            return { event: 'gear_mode', payload: { mode: best } };
        }

        // Zlatá horečka – Dutch Will: „lízne si 2 karty, 1 odhodí a vezme si 1 valoun."
        // Odhazuje se ta nejméně užitečná z právě líznutých – stejné měřítko jako
        // u odhozu nad limit (keepScore).
        case 'DUTCH_DISCARD': {
            const ids = state.pendingDutchDiscard?.cardIds || [];
            const me = state.players[myIndex];
            const hand = me?.hand || [];
            let pick = null, worst = Infinity;
            ids.forEach(id => {
                const c = hand.find(h => h && h.id === id);
                // Fistful – Právo západu: vynucenou kartu odhodit nejde, server by akci
                // mlčky odmítl a stav by se nezměnil (= zaseknutá hra jen botů). Ptáme se
                // proto TÝMŽ predikátem jako klient (cardPlayability → lawProtectedCard).
                if (!c || cardPlayability(state, me, myIndex, c) !== true) return;
                const s = keepScore(c);
                if (s < worst) { worst = s; pick = id; }
            });
            // Vynucená karta je vždycky nejvýš JEDNA, takže při dvou a víc líznutých
            // zbyde co odhodit. `ids[0]` je jen pojistka: vrátit null by znamenalo, že
            // driver nepošle NIC a hra zamrzne (ani stall guard se pak nemá čeho chytit).
            return { event: 'dutch_discard', payload: { cardId: pick == null ? ids[0] : pick } };
        }

        case 'GREYGORY_OFFER': {
            const cur = state.pendingGreygory?.current || [];
            const free = state.pendingGreygory?.free || 0;
            const score = cur.reduce((a, c) => a + (CHAR_RANK[c] || 0), 0);
            const swap = cur.length < Math.min(2, free) || score < GREYGORY_AVG * cur.length;
            return { event: 'greygory_choice', payload: { swap: !!swap } };
        }

        // Divoký západ – Zuřivá Doroty: kartu i poručeného už jsem jmenoval, teď vybírám
        // CÍL (R5). Seznam legálních cílů počítá server z pozice PORUČENÉHO (FAQ Q05)
        // a posílá ho v `pendingDorothy.targets` – vybírám z něj toho nejnepřátelskějšího.
        // Prázdný seznam nemůže nastat (server by fázi nezaložil), ale i tak se z něj
        // musí dát vycouvat – jinak by hra jen botů zamrzla.
        case 'DOROTHY_TARGET': {
            const _dt = state.pendingDorothy?.targets || [];
            if (!_dt.length) return { event: 'dorothy_cancel', payload: {} };
            const ranked = rankEnemies(state, myIndex, beliefs)
                .map(e => e.idx).filter(i => _dt.includes(i));
            return { event: 'dorothy_target', payload: { targetIdx: ranked.length ? ranked[0] : _dt[0] } };
        }

        case 'SELECTING_TARGET_CARD': {
            const sel = state.pendingSelection;
            const target = state.players[sel.targetIdx];
            // High Noon – Daltonové: nevybírám soupeřovu kartu, ale odhazuju svou modrou.
            // Velká vlaková loupež – Cirkusácký vagon: odhazuju vlastní kartu ve hře
            // (jakoukoli, i zelenou), tu nejméně cennou.
            if (sel.isGtrCircus) {
                let pk = null, bv = Infinity;
                (target.board || []).forEach((c, i) => { const v = boardCardValue(c); if (v < bv) { bv = v; pk = { area: 'board', cardIdx: i }; } });
                if (target.weapon && target.weapon.id !== -1 && weaponValue(target.weapon) < bv) pk = { area: 'weapon', cardIdx: null };
                pk = pk || { area: 'weapon', cardIdx: null };
                return { event: 'select_target_card', payload: { attackerIdx: myIndex, targetIdx: sel.targetIdx, ...pk } };
            }
            if (sel.isDaltons) {
                const pick = daltonsDiscard(target);
                return { event: 'select_target_card', payload: { attackerIdx: myIndex, targetIdx: sel.targetIdx, ...pick } };
            }
            // Rvačka nutí odhodit kartu KAŽDÉMU, tedy i pravděpodobnému spojenci – tomu
            // vybíráme jinak (viz chooseTargetCardArea). Dělení karet po mrtvém (Vulture
            // Sam) je vždy „ber to nejlepší", tam se na nepřátelskost neohlížíme.
            const friendly = !sel.isVultureSplit && isInPlay(target)   // i Duch (Údolí stínů)
                && hostilityOf(state, myIndex, sel.targetIdx, beliefs) < -ENEMY_EPS;
            // Ozbrojení a nebezpeční – Bič a Squaw: jen karty ve hře, ruka ne (adNoHand).
            // Sobě (vlastní Vězení, Dynamit) bot vybírá jako spojenci.
            if (sel.adNoHand) {
                const fr = friendly || sel.targetIdx === myIndex;
                const pk = adBotBoardPick(state, myIndex, sel.targetIdx, fr)
                    || adBotBoardPick(state, myIndex, sel.targetIdx, !fr)
                    || ((target.weapon && target.weapon.id !== -1) ? { area: 'weapon', cardIdx: null }
                        : { area: 'board', cardIdx: 0 });
                return { event: 'select_target_card', payload: { attackerIdx: myIndex, targetIdx: sel.targetIdx,
                                                                 area: pk.area, cardIdx: pk.cardIdx } };
            }
            const { area, cardIdx } = chooseTargetCardArea(target, sel.sourceCardType, friendly);
            // targetIdx = pro koho se vybírá (guard tím pozná klik do starého stavu).
            return { event: 'select_target_card', payload: { attackerIdx: myIndex, targetIdx: sel.targetIdx, area, cardIdx } };
        }

        case 'BART_DRAW':       return { event: 'bart_cassidy_draw' };
        // Zlatá horečka – Boty: líznutí za ztracený život (klik na balíček, jako Bart).
        case 'BOOTS_DRAW':      return { event: 'boots_draw' };
        // Zlatá horečka – Madam Yto: líznutí za zahrané Pivo (totéž).
        case 'YTO_DRAW':        return { event: 'madam_yto_draw' };
        case 'EL_GRINGO_STEAL': return { event: 'el_gringo_steal' };
        case 'SUZY_DRAW':       return { event: 'suzy_draw' };
        case 'UHYB_DRAW':       return { event: 'uhyb_draw' };

        // Dodge City „odhoď další kartu" – dokončení výběru ceny (bota tam přivede DE_* akce).
        case 'DISCARD_ANOTHER': {
            const mainId = state.pendingDiscardAnother?.mainCardId;
            // Fistful – Odstřelovač: cenou smí být JEN druhá karta Bang! (server jinou
            // ignoruje). Kdyby v ruce mezitím žádná nezbyla, akci radši zruš – jinak by
            // bot posílal odmítaný klik donekonečna a hra by se zasekla.
            const _snPay = state.pendingDiscardAnother?.effect === 'sniper';
            let worst = -1, worstScore = Infinity;
            me.hand.forEach((c, i) => {
                if (c.id === mainId) return;
                // Fistful – Právo západu: vynucenou kartou zaplatit nelze (server ji odmítne).
                if (lawProtectedCard(state, me, myIndex, c)) return;
                if (_snPay && !bangCardFromHand(state, me, myIndex, c)) return;
                const s = keepScore(c);
                if (s < worstScore) { worstScore = s; worst = i; }
            });
            if (worst === -1 && !_snPay) worst = me.hand.findIndex(c =>
                c.id !== mainId && !lawProtectedCard(state, me, myIndex, c));
            if (worst === -1) return { event: 'cancel_discard_another' };
            return { event: 'discard_another_card', payload: { playerIdx: myIndex, extraCardIdx: worst } };
        }

        // Dodge City – Vera Custer: zkopíruj nejlepší dostupnou postavu (dle CHAR_RANK).
        case 'VERA_COPY': {
            const choices = state.pendingVeraCopy?.choices || [];
            if (!choices.length) return null;
            return { event: 'vera_copy', payload: { charName: pickCharacter(choices) } };
        }

        default: return null;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { pendingActor, decideBotAction, roleHostility, rankEnemies, pickCharacter,
                       CHAR_RANK, chooseCharacter, cardDrawGain, shootTargets, allyRisk,
                       keepScore, computeBeliefs, chooseTargetCardArea, boardCardValue,
                       weaponValue, keepCharacterChance, decideKeepCharacter,
                       gearValueFor, gearSaveFor,
                       henryShotDeadly, henryAwarePick, henryBrawlDeadly };
}
