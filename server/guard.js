// server/guard.js — autorizace herních akcí NA HRÁČE (ne globálně).
//
// Proč: herní handlery čtou aktéra ze STAVU (`gs.currentPlayerIndex`,
// `gs.storePickerIndex`, `pendingXY.playerIdx`), ne z odesílatele. Každý příchozí
// event tedy posunul hru bez ohledu na to, kdo ho poslal. Na pomalé lince proto:
//   • dvojklik na „Ukončit tah" (klient ještě nemá nový stav, tlačítko pořád svítí)
//     poslal end_turn 2–3×  →  přeskočilo se několik hráčů,
//   • opožděný klik doručený až po změně stavu odehrál akci za někoho jiného
//     (výběr v hokynářství, odhoz, reakce…).
//
// Guard proto před spuštěním handleru ověří, že hra čeká právě na místo (seat)
// tohoto socketu – autorita je `pendingActor` z core/pending.js (stejný zdroj
// pravdy, jaký používá klient i bot). Když ne, akci zahodí a pošle odesílateli
// 'action_rejected' (klient si tím odemkne UI – nový stav už nepřijde).
//
// Factory installActionGuard(ctx) vystaví `ctx.guardedOn(socket)` = náhrada za
// `socket.on` pro herní handlery (handlers.game.js / handlers.characters.js).
const { pendingActor, pendingActors } = require('../core/pending.js');

module.exports = function installActionGuard(ctx) {

    // Akce, které posouvají hru za „toho, na koho se čeká". Od jiného hráče jde
    // vždy o opožděný/duplicitní klik → zahodit.
    const TURN_ACTIONS = new Set([
        'draw_card', 'play_card', 'play_bang', 'play_special', 'select_target_card',
        'respond_to_card', 'end_turn', 'discard_card', 'store_pick',
        'kit_carlson_pick', 'kit_carlson_select', 'lucky_duke_pick', 'lucky_duke_choose',
        'trigger_barrel_draw', 'draw_from_barrel', 'take_dynamite_hit',
        'respond_with_beer', 'beer_dynamite_save',
        'take_noon_hit', 'beer_noon_save',
        'handcuffs_suit', 'new_identity_choose', 'greygory_choice',
        'peyote_guess', 'ranch_exchange', 'blood_brothers', 'roulette_discard',
        'grinner_give', 'valentine_discard',
        // Údolí stínů – výběr karet z ruky (Brokovnice, Tornádo, Poker, Divoká banda),
        // výběr z vyložených karet Pokeru a nabídka Limonádového Jima.
        'vos_pick', 'vos_poker_take', 'vos_lemonade',
        // Údolí stínů (F6) – okno úniku: Útěk / Mick Defender (cíl karty, mimo tah).
        'vos_evade',
        // Údolí stínů (F8) – okno záchrany a odměna (Obětavý skok, zachránce mimo tah).
        // Hraje se jen ve vlastní fázi, takže aktér je vždy pendingActor – výjimka
        // „mimo pořadí" jako u Sida Ketchuma potřeba není.
        'vos_save', 'vos_save_reward',
        // Údolí stínů (F3) – Roztříštěná kulka (BANG! na dva cíle) hraje hráč na tahu.
        'play_fanning',
        'sniper_choose', 'play_ricochet',
        'claus_give', 'uncle_will', 'flint_westwood', 'lee_van_kliff', 'lady_rose',
        'dorothy_command', 'dorothy_target', 'dorothy_cancel',
        'gear_buy', 'gear_target', 'gear_force_discard', 'beer_for_nugget',
        // Batoh jde i mimo tah (poslední život), ale i tehdy je jeho majitel ten, na
        // koho hra čeká (obránce / oběť zásahu) – guard na pendingActor proto sedí.
        'gear_pan', 'gear_rucksack',
        // Zlatá horečka – postavy (fáze 6). Dutch Will i Madam Yto mají vlastní fázi,
        // zbytek jsou akce hráče na tahu, takže guard na pendingActor sedí u všech.
        'gear_mode', 'dutch_discard', 'madam_yto_draw',
        'jacky_murieta', 'josh_mccloud', 'raddie_snake',
        'discard_extra_choose', 'discard_another_card', 'cancel_discard_another',
        'activate_green_card',
        'bart_cassidy_draw', 'boots_draw', 'uhyb_draw', 'el_gringo_steal', 'suzy_draw',
        'trigger_check_draw', 'resolve_check', 'resolve_black_jack',
        'chuck_wengam', 'jose_delgado', 'doc_holyday', 'vera_copy',
        // Ozbrojení a nebezpeční – rozmístění žetonů (fáze AD_PLACE, hráč z pendingAdPlace)
        // a použití Nebezpečné karty (hráč na tahu, fáze PLAY).
        'ad_place', 'ad_place_done', 'ad_use',
        // Fáze A2: Bedna (obránce v RESPOND / BARREL_DRAW) a Mexicali Kid (hráč na tahu).
        'ad_crate', 'ad_mexicali',
        // Fáze A3: schopnosti Bass Greeves, Frankie Canton a Red Ringo (hráč na tahu).
        'ad_bass', 'ad_frankie', 'ad_ringo',
        // Fáze A4: předání Bomby (majitel po červeném sejmutí, fáze AD_BOMB_PASS).
        'ad_bomb_pass',
        // Fáze A5: okno Stepního běžce (majitel karty, i mimo svůj tah – je pendingActor).
        'ad_redraw',
        // Fáze A6: okno Al Preachera (i mimo tah) a Ms. Abigail (okno úniku / obrana).
        'ad_al', 'ad_abigail',
        // Velká vlaková loupež (V1) – braní vagonu (hráč na tahu, fáze PLAY, i šance na
        // konečné ve fázi GTR_EOTL_TAKE); V2 – vzdát se šance na konečné.
        'gtr_take', 'gtr_eotl_pass',
        // V3 – fáze vagonů (aktér = pendingGtrCattle / pendingGtrMail / pendingGtrLounge).
        'gtr_cattle', 'gtr_mail', 'gtr_lounge', 'gtr_robbery', 'gtr_map', 'gtr_switch',
        // V4 – šerif vykládá získaný Vagon duchů před jiného hráče (aktér = pendingGtrGhost).
        'gtr_ghost_give',
        // V6 – Zippy Roy posouvá vlak (hráč na tahu, fáze PLAY).
        'gtr_zippy',
        // V6b – Shade O'Connor po posunu vlaku (aktér = pendingGtrShade, i mimo tah).
        'gtr_shade',
        // V6c – Evan Babbit odklání BANG! (aktér = cíl výstřelu ve fázi RESPOND).
        'gtr_evan',
        // V6d – Sgt. Blaze na konečné vybírá, koho vyjme (hráč na tahu, fáze GTR_BLAZE).
        'gtr_blaze',
    ]);

    // Akce mimo pořadí (Sid Ketchum léčí kdykoli, i v cizím tahu) – tady nelze
    // porovnávat s pendingActor, ale pořád musí platit, že hráč hraje SÁM ZA SEBE.
    const SELF_ACTIONS = new Set([
        'sid_ketchum_discard_both', 'sid_ketchum_cancel', 'sid_save_discard',
    ]);

    // Akce, které stav nemění (dotazy), takže je guard nekontroluje vůbec.
    const FREE_ACTIONS = new Set(['get_taken_names']);

    // Místa (seaty), která tento socket ovládá. Normálně právě jedno; v debug hře
    // sdílí jeden socket všechna místa (ta se guardem neřeší, viz níže).
    function seatsOf(room, socketId) {
        return room.players.filter(p => p.socketId === socketId).map(p => p.playerIdx);
    }

    // Vrátí důvod odmítnutí, nebo null když je akce v pořádku.
    function rejectReason(gs, seats, event, payload) {
        if (SELF_ACTIONS.has(event)) {
            const idx = payload && payload.playerIdx;
            return (idx != null && !seats.includes(idx)) ? `hraje za cizí místo #${idx}` : null;
        }
        if (!TURN_ACTIONS.has(event)) return null;
        if (gs.winner) return 'hra už skončila';
        // Opožděný klik do UŽ VYŘÍZENÉHO výběru karty. Aktér zůstává stejný (Rvačka i
        // dělení karet mezi Vulture Samy vybírá pořád tentýž hráč, jen u dalšího cíle),
        // takže pendingActor to nechytí – klient proto posílá, PRO KOHO kartu vybírá.
        // Když se stav mezitím posunul na další cíl, je to klik do starého snímku.
        if (event === 'select_target_card' && payload && payload.targetIdx != null &&
            gs.pendingSelection && gs.pendingSelection.targetIdx !== payload.targetIdx) {
            return `výběr už běží u #${gs.pendingSelection.targetIdx}, klik mířil na #${payload.targetIdx}`;
        }
        // Údolí stínů – vos_pick nese, ZA KOHO se vybírá (`playerIdx`): u kolečka voleb
        // (Tornádo, Poker…) by opožděný klik jinak vybral karty dalšímu v pořadí.
        // Kolečko voleb vybírají všichni NARÁZ (pendingActors): projde výběr kohokoli, na
        // koho se ještě čeká – ale jen za vlastní místo (`playerIdx` musí patřit socketu).
        const many = pendingActors(gs);
        if (event === 'vos_pick' && many.length > 1) {
            const idx = payload && payload.playerIdx;
            if (idx == null || !seats.includes(idx)) return `výběr za cizí místo #${idx}`;
            if (!many.some(a => a.idx === idx)) return `na #${idx} se už nečeká`;
            return null;
        }
        if ((event === 'vos_pick' || event === 'vos_poker_take' || event === 'vos_lemonade' || event === 'vos_evade' ||
             event === 'vos_save' || event === 'vos_save_reward') &&
            payload && payload.playerIdx != null) {
            const cur = pendingActor(gs);
            if (cur && cur.idx !== payload.playerIdx) {
                return `výběr už čeká na #${cur.idx}, klik mířil za #${payload.playerIdx}`;
            }
        }
        const pa = pendingActor(gs);
        // pendingActor === null = přechodný/neznámý stav (např. SID_SAVE): nic
        // nepřidáváme, ať guard nikdy nezablokuje víc než dosavadní chování.
        if (pa && !seats.includes(pa.idx)) return `čeká se na #${pa.idx} (${pa.kind})`;
        return null;
    }

    // Náhrada za socket.on pro herní handlery: stejná signatura, jen akci nejdřív
    // prožene guardem. FAIL-CLOSED: handler akce, která není zařazená v TURN_ACTIONS,
    // SELF_ACTIONS ani FREE_ACTIONS, se vůbec nezaregistruje – registrace vyhodí chybu
    // (spadne každý test, který handlery instaluje, ne až hráč na pomalé lince).
    // Dřív taková akce prošla bez kontroly.
    // Pauza (bug 76, server/handlers.menu.js): dokud ji game leader neodblokuje, hru
    // neposune nikdo – ani hráč na tahu, ani Sid Ketchum mimo pořadí, ani debug hra.
    // Propouští se jen dotaz, který stav nemění.
    const PAUSE_OK = new Set(['get_taken_names']);

    function guardedOn(socket) {
        return function on(event, cb) {
            if (!TURN_ACTIONS.has(event) && !SELF_ACTIONS.has(event) && !FREE_ACTIONS.has(event)) {
                throw new Error(`guard: akce '${event}' není zařazená (TURN_ACTIONS / SELF_ACTIONS / FREE_ACTIONS v server/guard.js)`);
            }
            socket.on(event, (payload) => {
                const room = ctx.findRoomBySocket(socket.id);
                const gs = room && room.gameState;
                if (room && gs && room.paused && !PAUSE_OK.has(event)) {
                    const seat = room.players.find(p => p.socketId === socket.id)?.playerIdx;
                    ctx.glog.reject(room, ctx.glog.actorLabel(gs, seat), event, 'hra je pozastavená');
                    socket.emit('action_rejected', { event, reason: 'hra je pozastavená', paused: true });
                    return;
                }
                // Mimo místnost/hru guard neřeší nic (handler stejně skončí ve withRoom).
                // Debug hra: jeden socket legitimně ovládá všechna místa → přeskoč.
                if (room && gs && !gs.isDebug) {
                    const seats = seatsOf(room, socket.id);
                    const why = seats.length ? rejectReason(gs, seats, event, payload) : null;
                    if (why) {
                        ctx.glog.reject(room, ctx.glog.actorLabel(gs, seats[0]), event, why);
                        socket.emit('action_rejected', { event, reason: why });
                        return;
                    }
                }
                cb(payload);
            });
        };
    }

    Object.assign(ctx, { guardedOn });
    return ctx;
};
