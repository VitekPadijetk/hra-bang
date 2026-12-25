// Čistý reducer kliknutí na kartu v ruce: (kontext kliknutí) -> "intent".
// NEPROVÁDÍ žádné vedlejší efekty (žádný socket.emit, mutace stavu ani render) – jen
// rozhodne, CO se má stát. Vedlejší efekty vykonává dispatcher v game.js.
// Díky tomu je celá vstupní logika ruky testovatelná bez Phaseru.
//
// Vrací jeden z intentů:
//   { type: 'NONE' }                                  – nic (blokováno / placeholder / není můj tah)
//   { type: 'RENDER' }                                – jen překreslit
//   { type: 'DESELECT' }                              – zrušit výběr karty
//   { type: 'SID_STAGE', index, cardId }              – Sid Ketchum: připravit 1. kartu
//   { type: 'SID_DISCARD_BOTH', cardIdx1, cardIdx2 }  – Sid Ketchum: odhodit obě → léčení
//   { type: 'BEER_DYNAMITE_SAVE', index }             – Pivo při výbuchu dynamitu (poslední život)
//   { type: 'BEER_NOON_SAVE', index }                 – Pivo při Pravém poledni (poslední život)
//   { type: 'UNPLAYABLE_FLASH' }                      – karta nehratelná (červené bliknutí)
//   { type: 'RESPOND_BEER', index }                   – Pivo jako záchrana při posledním životě
//   { type: 'RESPOND', index }                        – obranná karta (Vedle!/Bang!)
//   { type: 'DISCARD', index }                        – odhození ve fázi DISCARD
//   { type: 'RANCH_TOGGLE', index, cardId }           – Ranč (Fistful): označit/odznačit k výměně
//   { type: 'ROULETTE_DISCARD', index, cardId }       – Ruská ruleta (Fistful): odhoď kartu Vedle!
//   { type: 'GRINNER_GIVE', index, cardId }           – Youl Grinner (Divoký západ): dej mu kartu
//   { type: 'VALENTINE_DISCARD', index, cardId }      – Miláček Valentýn (Divoký západ): odhoď kartu z ruky
//   { type: 'DUTCH_DISCARD', index, cardId }          – Dutch Will (Zlatá horečka): odhoď jednu z líznutých
//   { type: 'VOS_PICK', index, cardId }               – Brokovnice (Údolí stínů): zasažený odhazuje kartu
//   { type: 'VOS_LEMONADE', index, cardId }           – Limonádový Jim (Údolí stínů): odhoz za +1 život
//   { type: 'VOS_EVADE', index, cardId }              – Útěk / Mick Defender (Údolí stínů): vyhnout se kartě
//   { type: 'VOS_SAVE', index, cardId }               – Obětavý skok (Údolí stínů): zachránit cizí život
//   { type: 'VOS_ROUND_TOGGLE', index, cardId }       – Divoká banda/Tornádo/Poker (Údolí stínů): označit kartu
//   { type: 'FLINT_EXCHANGE', index, cardId, targetIdx } – Flint Westwood (Divoký západ): výměna karet
//   { type: 'LVK_PAY', index, cardId }                – Lee Van Kliff (Divoký západ): karta BANG! za opakování
//   { type: 'AIM_ARM', index, cardId }                – Dvojitá rána (Údolí stínů): vybrat ji, čeká na kartu BANG!
//   { type: 'AIM_PICK', index, aimCardId }            – Dvojitá rána: připojit k ní kartu BANG! (`index`) → míří se
//   { type: 'SELECT', index, action }                 – výběr karty k zahrání (action null =
//                                                       jen vybraná, hraje se tlačítkem: Zúčtování,
//                                                       Lemat, Pivo za valoun)

if (typeof require === 'function') {
    // Každý svůj guard: isResponseTurn si z phaseInfo.js bere i playability.js (a přes
    // něj logic.js), takže společná podmínka by canActOnHand tiše přeskočila.
    if (typeof isResponseTurn === 'undefined') {
        globalThis.isResponseTurn = require('./phaseInfo.js').isResponseTurn;
    }
    if (typeof canActOnHand === 'undefined') {
        globalThis.canActOnHand = require('./phaseInfo.js').canActOnHand;
    }
    if (typeof getActionForCard === 'undefined') {
        globalThis.getActionForCard = require('./cardRules.js').getActionForCard;
    }
    if (typeof effectiveCharacter === 'undefined') {
        globalThis.effectiveCharacter = require('./distance.js').effectiveCharacter;
    }
    if (typeof hasAbility === 'undefined') {
        const __ab = require('./distance.js');
        globalThis.hasAbility = __ab.hasAbility;
        globalThis.abilitiesOf = __ab.abilitiesOf;
    }
    if (typeof beerBlockedFor === 'undefined') {
        globalThis.beerBlockedFor = require('./highNoon.js').beerBlockedFor;
    }
    // Divoký západ – Zúčtování: co karta smí ve své VLASTNÍ roli (kartě, která nesmí
    // nic, zbývá jen výstřel – a ten se armuje tlačítkem, ne klikem na kartu).
    if (typeof nativePlayInTurn === 'undefined') {
        globalThis.nativePlayInTurn = require('./playability.js').nativePlayInTurn;
    }
    if (typeof eventActive === 'undefined') {
        globalThis.eventActive = require('./highNoon.js').eventActive;
    }
    // Údolí stínů – Lemat: karta, kterou jde zahrát už jen jako BANG!, čeká na přepínač.
    if (typeof lematActive === 'undefined') {
        globalThis.lematActive = require('./valley.js').lematActive;
    }
    // Velká vlaková loupež – Pytel peněz: co je navrchu odhozu ke zkopírování.
    if (typeof gtrBagSpec === 'undefined') {
        globalThis.gtrBagSpec = require('./trainRobbery.js').gtrBagSpec;
    }
    // Divoký západ – Lee Van Kliff: čím se smí zaplatit opakování efektu.
    if (typeof lvkPayOk === 'undefined') {
        globalThis.lvkPayOk = require('./playability.js').lvkPayOk;
    }
    // Údolí stínů – Dvojitá rána: se kterými kartami BANG! jde (bug U).
    if (typeof aimPartnerOk === 'undefined') {
        const __pl = require('./playability.js');
        globalThis.aimPartnerOk = __pl.aimPartnerOk;
        globalThis.aimPartners = __pl.aimPartners;
    }
    // Zlatá horečka – Pivo za valoun (vybírá se i s plnými životy, viz níž).
    if (typeof beerNuggetOk === 'undefined') {
        globalThis.beerNuggetOk = require('./goldRush.js').beerNuggetOk;
    }
    // Duch (Město duchů) se počítá za hráče ve hře – pravidlo „při dvou hráčích Pivo
    // nefunguje" se ho proto ptá přes inPlayCount, ne přes health > 0.
    if (typeof inPlayCount === 'undefined') {
        globalThis.inPlayCount = require('./distance.js').inPlayCount;
    }
}

function decideCardClick(ctx) {
    const { state, me, myIndex, selectedState, card, index, blockInput, isMySidActive, playable } = ctx;

    if (blockInput) return { type: 'NONE' };
    if (card._placeholder) return { type: 'NONE' };

    // Fistful – Ranč: po fázi lízání se z ruky VYBÍRÁ, co vyměnit. Je to vlastní fáze
    // (RANCH), takže sem musí přijít dřív, než se cokoli ptá na „můj tah ve fázi PLAY".
    if (state.phase === "RANCH" && state.pendingRanch?.playerIdx === myIndex) {
        return { type: 'RANCH_TOGGLE', index, cardId: card.id };
    }

    // Údolí stínů – kolečko voleb (Divoká banda, Tornádo, Poker): karty se jen OZNAČUJÍ
    // (App.vosSel), odesílá je tlačítko – stejný vzor jako Ranč. Druhý klik označení zruší.
    if (['BANDIDOS_DISCARD', 'TORNADO_PICK', 'POKER_PICK'].includes(state.phase) &&
        (state.pendingVosRound?.waiting || []).includes(myIndex)) {
        return { type: 'VOS_ROUND_TOGGLE', index, cardId: card.id };
    }

    // Fistful – Ruská ruleta: odhod karty Vedle! probíhá MIMO tah i mimo obranu (kolečko
    // od šerifa), takže se ptá stejně brzy jako Ranč. Klikatelné jsou jen platné karty –
    // hratelnost hlídá cardPlayability (`playable`), odhod je povinný.
    if (state.phase === "ROULETTE_DISCARD" && state.pendingRoulette?.playerIdx === myIndex) {
        return playable === true ? { type: 'ROULETTE_DISCARD', index, cardId: card.id }
                                 : { type: 'UNPLAYABLE_FLASH' };
    }

    // Divoký západ – Youl Grinner: dát mu kartu je povinné a vybírá si ji dávající,
    // takže klik na kteroukoli kartu v ruce ji rovnou pošle (žádné označování).
    if (state.phase === "GRINNER_GIVE" && state.pendingGrinner?.queue?.[0] === myIndex) {
        return { type: 'GRINNER_GIVE', index, cardId: card.id };
    }

    // Divoký západ – Miláček Valentýn: odhazuje se celá ruka, kartu po kartě. Pořadí si
    // volí hráč (a je jedno), takže klik rovnou odhazuje – stejně jako u Grinnera.
    if (state.phase === "VALENTINE_DISCARD" && state.pendingValentine?.playerIdx === myIndex) {
        return { type: 'VALENTINE_DISCARD', index, cardId: card.id };
    }

    // Zlatá horečka – Dutch Will: odhazuje jednu z PRÁVĚ LÍZNUTÝCH karet, takže klik na
    // zbytek ruky (a na vynucenou kartu Práva západu) jen blikne – hlídá to cardPlayability.
    if (state.phase === "DUTCH_DISCARD" && state.pendingDutchDiscard?.playerIdx === myIndex) {
        return playable === true ? { type: 'DUTCH_DISCARD', index, cardId: card.id }
                                 : { type: 'UNPLAYABLE_FLASH' };
    }

    // Údolí stínů – Brokovnice: zasažený odhazuje kartu dle své volby (celá ruka je
    // klikatelná, odhoz je povinný) – klik rovnou odhazuje, stejně jako u Valentýna.
    if (state.phase === "SHOTGUN_DISCARD" && state.pendingShotgun?.playerIdx === myIndex) {
        return { type: 'VOS_PICK', index, cardId: card.id };
    }

    // Údolí stínů – Limonádový Jim: klik na kartu = odhodit ji za +1 život (odmítnutí je
    // tlačítko). Vynucenou kartu Práva západu odhodit nejde – ta je `playable === false`.
    if (state.phase === "LEMONADE_OFFER" && state.pendingLemonade?.playerIdx === myIndex) {
        return playable === true ? { type: 'VOS_LEMONADE', index, cardId: card.id }
                                 : { type: 'UNPLAYABLE_FLASH' };
    }

    // Údolí stínů – okno úniku: klik na Útěk (nebo Mickovu kartu Vedle!) = vyhnout se
    // efektu. Odmítnutí je tlačítko.
    if (state.phase === "EVADE_OFFER" && state.pendingEvade?.targetIdx === myIndex) {
        return playable === true ? { type: 'VOS_EVADE', index, cardId: card.id }
                                 : { type: 'UNPLAYABLE_FLASH' };
    }

    // Údolí stínů – okno záchrany: klik na Obětavý skok = zabránit ztrátě života
    // (odmítnutí je tlačítko). Kdo je zachránce, ví jen on sám (redactState).
    if (state.phase === "SAVE_OFFER" && state.pendingSave?.saverIdx != null &&
        state.pendingSave.saverIdx === myIndex) {
        return playable === true ? { type: 'VOS_SAVE', index, cardId: card.id }
                                 : { type: 'UNPLAYABLE_FLASH' };
    }

    // Divoký západ – Lee Van Kliff: nabitá schopnost čeká na kartu BANG!, kterou se
    // opakování platí (pod Zúčtováním na libovolnou kartu). Stejně jako u Flinta to
    // musí být dřív než odznačování i Sid režim – karta se nevybírá k zahrání.
    if (selectedState.lvk && selectedState.lvk.cardId == null) {
        return lvkPayOk(state, me, myIndex, card)
            ? { type: 'LVK_PAY', index, cardId: card.id }
            : { type: 'UNPLAYABLE_FLASH' };
    }

    // Divoký západ – Flint Westwood: cíl už je vybraný (klik na postavu), tohle je
    // volba VLASTNÍ karty na výměnu. Musí to být dřív než odznačování i Sid režim –
    // jde o vlastní tok, ve kterém se karta nevybírá k zahrání.
    if (selectedState.flint && selectedState.flint.targetIdx != null) {
        return { type: 'FLINT_EXCHANGE', index, cardId: card.id, targetIdx: selectedState.flint.targetIdx };
    }

    // Údolí stínů – Dvojitá rána (bug U) se hraje JAKO KARTA: vybere se první a k ní se
    // klikne karta BANG!, se kterou poletí. `selectedState.aim` = ID Dvojité rány, akce
    // 'AIM' = ještě se vybírá karta BANG!, 'SHOOT' = je připojená a míří se na postavu.
    // Musí to být před odznačováním: klik na připojenou kartu BANG! ji jen odpojí.
    if (selectedState.aim != null && !isMySidActive &&
        (selectedState.action === 'AIM' || selectedState.action === 'SHOOT') &&
        state.phase === "PLAY" && canActOnHand(state, myIndex)) {
        const aim = (me.hand || []).find(c => c && c.id === selectedState.aim);
        if (aim) {
            // Znovu na Dvojitou ránu = zrušit celé zahrání.
            if (card.id === aim.id) return { type: 'DESELECT' };
            // Na připojenou kartu BANG! = odpojit ji a vybírat znovu.
            if (selectedState.action === 'SHOOT' && selectedState.cardIndex === index) {
                return { type: 'AIM_ARM', index: me.hand.indexOf(aim), cardId: aim.id };
            }
            // Jiná karta BANG! se připojí (nebo vymění tu připojenou).
            if (aimPartnerOk(state, me, myIndex, card, aim)) {
                return { type: 'AIM_PICK', index, aimCardId: aim.id };
            }
            // Dokud se vybírá, jiná karta jen blikne (jako cena u Lee Van Kliffa). S už
            // připojenou kartou BANG! se jde dál – klik vybere jinou kartu běžně.
            if (selectedState.action === 'AIM') return { type: 'UNPLAYABLE_FLASH' };
        }
    }

    // Odznačení už vybrané karty (mimo Sid režim)
    if (selectedState.cardIndex === index && !isMySidActive) {
        return { type: 'DESELECT' };
    }

    // Sid Ketchum: postupné označení dvou karet k odhození
    if (selectedState.sidKetchum !== undefined) {
        if (selectedState.sidKetchum.stagedIdx === undefined) {
            return { type: 'SID_STAGE', index, cardId: card.id };
        }
        const firstIdx = selectedState.sidKetchum.stagedIdx;
        if (firstIdx === index) return { type: 'RENDER' };
        return { type: 'SID_DISCARD_BOTH', cardIdx1: firstIdx, cardIdx2: index };
    }

    // Pivo ve fázi DYNAMITE_DAMAGE při posledním životě (před guardem na tah).
    // Reverend (High Noon) zakazuje Pivo i jako záchranu před vyřazením – server ho
    // odmítne (beerLastLifeSave), takže tady se ani nesmí nabízet.
    if (state.phase === "DYNAMITE_DAMAGE" &&
        state.pendingDynamiteDamage?.playerIdx === myIndex &&
        me.health === 1 && card.type === "Pivo" && !beerBlockedFor(state) &&
        inPlayCount(state.players) > 2) {
        return { type: 'BEER_DYNAMITE_SAVE', index };
    }

    // Totéž pro ztrátu života od Pravého poledne (High Noon).
    if (state.phase === "NOON_DAMAGE" &&
        state.pendingNoonDamage?.playerIdx === myIndex &&
        me.health === 1 && card.type === "Pivo" && !beerBlockedFor(state) &&
        inPlayCount(state.players) > 2) {
        return { type: 'BEER_NOON_SAVE', index };
    }

    const isMyResponseTurn = isResponseTurn(state, myIndex);
    const isMyPlayTurn = canActOnHand(state, myIndex);
    if (!isMyResponseTurn && !isMyPlayTurn) return { type: 'NONE' };

    // Údolí stínů – Dvojitá rána: klik na ni ji vybere a čeká se na kartu BANG! (svítí ty,
    // se kterými jde – aimPartners). Je-li už vybraná karta BANG! k výstřelu, připojí se
    // Dvojitá rána rovnou k ní, takže na pořadí kliknutí nezáleží. Musí to být před
    // `playable === false`: sama o sobě hratelná není (server ji pouští jen s kartou BANG!).
    // Bez karty BANG!, se kterou by šla, se pokračuje dál (blikne / pod Zúčtováním se vybere
    // a čeká na „ZAHRÁT JAKO BANG!").
    if (isMyPlayTurn && state.phase === "PLAY" && card.type === "Dvojitá rána" &&
        aimPartners(state, me, myIndex, card).length > 0) {
        const sel = selectedState.cardIndex != null ? me.hand[selectedState.cardIndex] : null;
        if (sel && selectedState.action === 'SHOOT' && !selectedState.sniper &&
            aimPartnerOk(state, me, myIndex, sel, card)) {
            return { type: 'AIM_PICK', index: selectedState.cardIndex, aimCardId: card.id };
        }
        return { type: 'AIM_ARM', index, cardId: card.id };
    }

    // Zlatá horečka – Pivo za valoun: zahrává se tlačítkem u vybrané karty („ZA VALOUN",
    // view/board.js), ne v obchodě. Pivo, které léčit nemůže (plné životy, dva hráči),
    // se proto vybere BEZ akce – odhoz nesvítí, zbývá jen tlačítko. Musí to být před
    // `playable === false`, protože cardPlayability se ptá jen na léčení.
    if (isMyPlayTurn && state.phase === "PLAY" && card.type === "Pivo" &&
        !nativePlayInTurn(state, me, myIndex, card) && beerNuggetOk(state, myIndex, card)) {
        return { type: 'SELECT', index, action: null };
    }

    if (playable === false) return { type: 'UNPLAYABLE_FLASH' };

    if (isMyResponseTurn) {
        // Pivo jako záchrana při posledním životě
        if (card.type === "Pivo" && me.health === 1 &&
            inPlayCount(state.players) > 2) {
            return { type: 'RESPOND_BEER', index };
        }
        return { type: 'RESPOND', index };
    }

    if (state.phase === "DISCARD") {
        return { type: 'DISCARD', index };
    }

    // Divoký západ – Zúčtování: hratelná může být i karta, jejíž VLASTNÍ akce zrovna
    // nedává smysl (Vedle!/Úhyb ve svém tahu, druhý Barel téhož jména). Zamířit se s ní
    // ale smí AŽ po zmáčknutí tlačítka „ZAHRÁT JAKO BANG!" (view/board.js) – dřív mířila
    // rovnou a klik na vlastní postavu z ní udělal výstřel do sebe (bug 30/34).
    // Vybere se proto BEZ akce: nic není klikatelné a čeká se na přepínač. Mimo Zúčtování
    // se nemění nic – akce je pořád ta vlastní (getActionForCard).
    // Totéž platí pro Lemat (Údolí stínů) – i on dělá z karty BANG! jen přepínačem.
    if ((eventActive(state, 'ZUCTOVANI') || lematActive(state, me)) &&
        !nativePlayInTurn(state, me, myIndex, card)) {
        return { type: 'SELECT', index, action: null };
    }
    // Velká vlaková loupež – Pytel peněz: bez cíle se hraje jako každá karta bez cíle,
    // s cílem se míří (cíl podle kopírované karty – gtrBagTargetOk, view/board.js).
    if (card.type === "Pytel peněz") {
        const spec = gtrBagSpec(state);
        // Kopie Vodojemu a Výhybky se vybírá stejně jako originál (vagon / dvě karty).
        const own = spec && { GTR_WATER: 'GTR_WATER', GTR_SWITCH: 'GTR_SWITCH' }[spec.effect];
        return { type: 'SELECT', index, action: own || (spec && spec.aim ? 'GTR_BAG' : 'PLAY_CARD') };
    }
    return { type: 'SELECT', index, action: getActionForCard(card, abilitiesOf(me)) };
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { decideCardClick };
}
