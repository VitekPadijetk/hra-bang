// server/chronicle.js — sběr a přenos Kroniky (veřejný herní log ve hře), fáze K3.
// Plán docs/kronika-plan.md §3. Čistá logika (mapování, redakce, výsledky výstřelů)
// je v core/chronicle.js; tady je jen to, co patří místnosti:
//
//   attachRuleSink(room, gs)      – JEDINÉ místo, kde se nastavuje `gs._onEvent`: událost
//                                   jde do serverového logu (ctx.glog.rule) i do kroniky.
//                                   Volá se ze startGame / startNextGame / debug startu.
//   chronicleFrame(room)          – při broadcastu: přírůstek od posledního odeslání.
//                                   Vrací { delta, forSocket(sid) } (socket bez základu
//                                   dostane celou kroniku).
//   chronicleFull(room, sid?)     – celá (už odeslaná) kronika: nový divák, chronicle_sync.
//   swapChronicleSeats(room,i,j)  – Lady Růže: přemapuje sedadlo → pid.
//   registerChronicleSocket(s)    – handler `chronicle_sync` (klient ztratil návaznost).
//
// Kronika žije na `room.chronicle`, MIMO gameState (rozhodnutí K5) – redactState se jí
// netýká a do stavu nepřibývá žádné pole. Záznamy jsou veřejné už z core/chronicle.js,
// takže všichni (hráči i divák) dostávají totéž (K2).
//
// Pořadí vůči animacím (K6): přírůstek jede JEN uvnitř `room_update`, který klient
// aplikuje frontou animací. Celá kronika proto taky nese jen záznamy, které už odešly
// broadcastem (`sent`) – nový divák nesmí vidět „Cyril vyřazen" dřív než hráči.
//
// Identita (K4): `pid` = sedadlo při startu hry. `seatToPid` začíná jako identita
// a mění ho jen výměna míst (Lady Růže). Klient dostává `seats` (pid → aktuální sedadlo)
// a `names` (pid → jméno), aby uměl obarvit a pojmenovat hráče i po přesednutí.
const { toPublicEntry, appendEntry, attachOutcome } = require('../core/chronicle.js');
const { firstPlayerIndex } = require('../core/roles.js');

// Strop záznamů na hru (K9). Po něm se už nic nepřipisuje, jen se doplňují výsledky
// výstřelů, které v kronice jsou. `seq` = index v poli, proto se nic nemaže.
const CHRONICLE_MAX = 1500;

module.exports = function installChronicle(ctx) {
    let gidCounter = 0;

    function openChronicle(room, gs) {
        if (!room) return null;
        room.chronicle = {
            gid: ++gidCounter,     // identita hry – klient podle změny pozná novou kroniku
            gs,                    // události jiného (starého) stavu se ignorují
            entries: [],
            seatToPid: [],
            sent: 0,               // kolik záznamů už odešlo broadcastem
            dirty: new Set(),      // seq odeslaných výstřelů, kterým se změnil výsledek
            peers: new Map(),      // socketId → `sent`, které má (kvůli přírůstku vs. celé)
            round: 0,
            owner: null,
            truncated: false,
        };
        return room.chronicle;
    }

    function _pidOfSeat(c, seat) {
        if (seat == null || seat < 0) return null;
        const v = c.seatToPid[seat];
        return v == null ? seat : v;
    }

    function _pidOf(c, seat, name) {
        if (seat != null) return _pidOfSeat(c, seat);
        if (name == null || !c.gs || !Array.isArray(c.gs.players)) return null;
        const hits = [];
        c.gs.players.forEach((p, i) => { if (p && p.name === name) hits.push(i); });
        return hits.length === 1 ? _pidOfSeat(c, hits[0]) : null;
    }

    function chronicleRecord(room, gs, evt) {
        const c = room && room.chronicle;
        if (!c || c.gs !== gs || !evt) return;
        const pidOf = (seat, name) => _pidOf(c, seat, name);
        if (evt.ev === 'turn') {
            const seat = evt.wi != null ? evt.wi : null;
            let first = null;
            try { first = firstPlayerIndex(gs.players || []); } catch (_) { first = null; }
            if (c.round === 0 || (seat != null && seat === first)) c.round++;
            c.owner = pidOf(seat, evt.who);
        }
        const entry = toPublicEntry(evt, { pidOf, round: c.round, owner: c.owner });
        if (!entry) return;
        let patched;
        if (c.entries.length >= CHRONICLE_MAX) {
            c.truncated = true;
            patched = attachOutcome(c.entries, entry);
        } else {
            entry.seq = c.entries.length;
            patched = appendEntry(c.entries, entry).patched;
        }
        if (patched && patched.seq < c.sent) c.dirty.add(patched.seq);
    }

    // Jeden sink pro všechna tři místa startu hry – ať se nerozjedou (plán §3.1).
    // `ctx.glog` se čte až při události: gamelog ho přepisuje po instalaci rooms.
    function attachRuleSink(room, gs) {
        openChronicle(room, gs);
        gs._onEvent = (evt) => {
            ctx.glog.rule(room, evt);
            ctx.ledgerFromRuleEvent?.(room, evt);   // ledger chování (Sgt. Blaze)
            try { chronicleRecord(room, gs, evt); } catch (e) { ctx.glog.error?.('chronicle', e, room); }
        };
    }

    function _meta(c) {
        const gs = c.gs;
        const seats = [], names = [];
        (gs && gs.players || []).forEach((p, s) => {
            const pid = _pidOfSeat(c, s);
            seats[pid] = s;
            names[pid] = p ? p.name : null;
        });
        return { seats, names };
    }

    function _copy(list) { return list.map(e => Object.assign({}, e)); }

    function _full(c) {
        return Object.assign({ gid: c.gid, full: true, seq: c.sent,
                               entries: _copy(c.entries.slice(0, c.sent)) }, _meta(c));
    }

    function chronicleFull(room, socketId) {
        const c = room && room.chronicle;
        if (!c) return null;
        if (socketId) c.peers.set(socketId, c.sent);
        return _full(c);
    }

    // Volá broadcastRoom JEDNOU za broadcast: posune `sent` a vrátí přírůstek. Socket,
    // jehož poslední známé `sent` nesedí (nový hráč, rejoin s novým socketem), dostane
    // celou kroniku. Stejný socket víckrát v jednom broadcastu (debug hra = jeden socket
    // za všechna místa) dostává pořád tentýž přírůstek – klient duplikát pozná podle `seq`.
    function chronicleFrame(room) {
        const c = room && room.chronicle;
        if (!c) return null;
        const from = c.sent, to = c.entries.length;
        const patches = [...c.dirty].filter(s => s < from).sort((a, b) => a - b)
            .map(s => Object.assign({}, c.entries[s]));
        c.dirty.clear();
        c.sent = to;
        const delta = Object.assign({ gid: c.gid, from, seq: to,
                                      entries: _copy(c.entries.slice(from, to)), patches }, _meta(c));
        let full = null;
        return {
            delta,
            forSocket(sid) {
                const had = c.peers.get(sid);
                c.peers.set(sid, to);
                if (had === from || had === to) return delta;
                return full || (full = _full(c));
            },
        };
    }

    function swapChronicleSeats(room, i, j) {
        const c = room && room.chronicle;
        if (!c || i === j) return;
        const a = _pidOfSeat(c, i), b = _pidOfSeat(c, j);
        c.seatToPid[i] = b;
        c.seatToPid[j] = a;
    }

    // Klient zjistil díru (delta.from ≠ délka jeho kroniky, jiné gid) → pošli celou.
    // Hráč místnosti i divák (kanál `<roomId>_spectators`).
    function registerChronicleSocket(socket) {
        socket.on('chronicle_sync', () => {
            let room = ctx.findRoomBySocket ? ctx.findRoomBySocket(socket.id) : null;
            if (!room && socket.rooms instanceof Set && ctx.rooms) {
                for (const ch of socket.rooms) {
                    if (typeof ch === 'string' && ch.endsWith('_spectators')) {
                        room = ctx.rooms.get(ch.slice(0, -'_spectators'.length)) || null;
                        if (room) break;
                    }
                }
            }
            const full = room ? chronicleFull(room, socket.id) : null;
            if (full) socket.emit('chronicle_full', full);
        });
    }

    Object.assign(ctx, { openChronicle, attachRuleSink, chronicleRecord, chronicleFrame,
                         chronicleFull, swapChronicleSeats, registerChronicleSocket });
    return ctx;
};

module.exports.CHRONICLE_MAX = CHRONICLE_MAX;
