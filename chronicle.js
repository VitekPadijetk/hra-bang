// chronicle.js — panel Kroniky (veřejný herní log ve hře), fáze K4. Plán: docs/kronika-plan.md.
//
// Data a formátování jsou čisté v core/chronicle.js (filterChronicle, cardsSeen, formatEntry,
// CHRONICLE_CHIPS); tady je jen DOM panel, který vypadá a chová se jako chat (chat.js):
// vyjíždí zprava, na mobilu spodní list. Kronika a chat se vzájemně vylučují (oba zabírají
// pravý okraj) – otevření jednoho zavře druhý.
//
// Příjem (server/chronicle.js, tvar v plánu „Poznámky z K3"):
//   room_update.chronicle  – přírůstek { gid, from, seq, entries, patches, seats, names }
//                            nebo celá { gid, full: true, seq, entries, seats, names }.
//   Volá ho _applyRoomUpdate (net/handlers.js), tedy AŽ ZA frontou animací – záznam se
//   objeví, až dojede animace, kterou popisuje.
//   Díra v návaznosti → `chronicle_sync`, odpověď `chronicle_full` jde taky frontou.
//   Duplikát (debug hra = jeden socket za všechna místa dostane tentýž přírůstek víckrát)
//   se pozná podle `seq <= délka` a zahodí.
//
// Záznamy nesou `pid` (sedadlo při startu hry); `seats[pid]` = aktuální sedadlo (Lady Růže),
// `names[pid]` = jméno. Moje pid se proto hledá přes `seats`, ne rovností s myIndex.
// Načítá se za chat.js (escHtml, toggleChat) a za net/handlers.js (socket, _animQ, App).

const CHRON_PALETTE = ['#e0b23c', '#6fb3e0', '#e07a6f', '#8fd17a', '#c48ae0', '#e0a26f', '#6fe0c8', '#e06fb0'];
const CHRON_LS_KEY = 'bang.chronicle.chips';

App.chron = {
    gid: null, entries: [], seats: [], names: [],
    open: false, dot: false, syncing: false,
    filter: { actor: null, target: null, card: null },
    chips: _chronLoadChips(),
};

function _chronLoadChips() {
    const all = CHRONICLE_CHIPS.map(c => c.key);
    try {
        const raw = localStorage.getItem(CHRON_LS_KEY);
        const arr = raw ? JSON.parse(raw) : null;
        if (Array.isArray(arr)) return new Set(arr.filter(k => all.includes(k)));
    } catch (_) { /* soukromé okno / zablokované úložiště – jen pohodlí */ }
    return new Set(all);
}
function _chronSaveChips() {
    try { localStorage.setItem(CHRON_LS_KEY, JSON.stringify([...App.chron.chips])); } catch (_) { }
}

// ── Příjem ──────────────────────────────────────────────────────────────────
socket.on('chronicle_full', (full) => {
    if (!full) return;
    // Frontou jako room_update: přírůstky, které ve frontě stojí před ní, se zahodí jako
    // duplikáty (`seq <= délka`) a celá kronika se aplikuje ve správném pořadí.
    _animQ.pushState(() => applyChronicle(Object.assign({}, full, { full: true })));
});

function applyChronicle(ch) {
    if (!ch || typeof ch !== 'object') return;
    const C = App.chron;
    let fresh = [];
    if (ch.full) {
        if (ch.gid !== C.gid) C.filter = { actor: null, target: null, card: null };
        C.gid = ch.gid;
        C.entries = Array.isArray(ch.entries) ? ch.entries.slice() : [];
        C.syncing = false;
    } else {
        const len = C.entries.length;
        if (ch.gid !== C.gid || ch.from !== len) {
            if (ch.gid === C.gid && ch.seq <= len) return;        // duplikát / už máme
            if (!C.syncing) { C.syncing = true; socket.emit('chronicle_sync'); }
            return;
        }
        fresh = Array.isArray(ch.entries) ? ch.entries : [];
        for (const e of fresh) C.entries.push(e);
        for (const p of (ch.patches || [])) if (p && p.seq >= 0 && p.seq < C.entries.length) C.entries[p.seq] = p;
    }
    if (Array.isArray(ch.seats)) C.seats = ch.seats;
    if (Array.isArray(ch.names)) C.names = ch.names;

    // Tečka (K8): na MĚ někdo vystřelil / zahrál kartu, dokud kroniku neotevřu.
    if (!C.open && fresh.length) {
        const me = chronMyPid();
        if (me != null && fresh.some(e => e.target === me && e.actor !== me
                && (e.kind === 'shot' || e.kind === 'steal' || e.kind === 'play'))) {
            C.dot = true;
            _chronUpdateDot();
        }
    }
    if (C.open) _chronScheduleRender();
}

function chronMyPid() {
    if (typeof myIndex === 'undefined' || myIndex == null) return null;
    const i = App.chron.seats.indexOf(myIndex);
    return i >= 0 ? i : null;
}

// ── DOM ─────────────────────────────────────────────────────────────────────
function initChronicle() {
    if (document.getElementById('chron-root')) return;

    const style = document.createElement('style');
    style.textContent = `
    #chron-root { position:fixed; bottom:0; right:0; width:420px; height:100vh;
        display:flex; flex-direction:column; z-index:3000;
        transform:translateX(100%); transition:transform 0.35s cubic-bezier(.4,0,.2,1);
        background:rgba(20,17,24,0.98); border-left:2px solid #8a6d1f;
        font-family:'Oswald','Trebuchet MS',sans-serif; box-sizing:border-box; color:#f2ede4; }
    #chron-root.open { transform:translateX(0); }
    #chron-header { padding:12px 16px; background:#141118; border-bottom:1px solid #3a3242;
        font-size:18px; color:#e0b23c; font-weight:600; letter-spacing:0.5px;
        flex-shrink:0; display:flex; align-items:center; }
    #chron-close { margin-left:auto; cursor:pointer; font-size:20px; color:#9a9088; padding:0 4px; transition:color 0.15s; }
    #chron-close:hover { color:#d64545; }
    #chron-filters { flex-shrink:0; padding:8px 12px; border-bottom:1px solid #3a3242; background:#18151d;
        display:flex; flex-direction:column; gap:6px; }
    .chron-frow { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
    .chron-frow label { font-size:12px; color:#9a9088; display:flex; align-items:center; gap:4px; flex:1 1 120px; min-width:0; }
    .chron-frow select { flex:1; min-width:0; background:#0f0d12; color:#f2ede4; border:1px solid #3a3242;
        border-radius:6px; font-family:'Oswald',sans-serif; font-size:14px; padding:3px 4px; outline:none; }
    .chron-frow select:focus { border-color:#e0b23c; }
    .chron-chip { font-size:12px; padding:3px 9px; border-radius:12px; cursor:pointer; user-select:none;
        border:1px solid #3a3242; background:#0f0d12; color:#6b6560; transition:all 0.15s; }
    .chron-chip.on { background:#33291a; border-color:#8a6d1f; color:#e0b23c; }
    #chron-clear { margin-left:auto; font-size:12px; color:#9a9088; cursor:pointer; padding:3px 4px; white-space:nowrap; }
    #chron-clear:hover { color:#d64545; }
    #chron-list { flex:1; overflow-y:auto; padding:6px 10px 12px; display:flex; flex-direction:column; gap:2px; }
    #chron-list::-webkit-scrollbar { width:5px; }
    #chron-list::-webkit-scrollbar-thumb { background:#3a3242; border-radius:3px; }
    .chron-sep { font-size:12px; color:#8a6d1f; text-align:center; margin:8px 0 3px; letter-spacing:0.5px; }
    .chron-row { display:flex; gap:7px; align-items:baseline; padding:3px 6px; border-radius:6px;
        font-size:14px; line-height:1.35; border:1px solid transparent; }
    .chron-row.mine { background:#2a2219; border-color:#4a3a12; }
    .chron-ico { flex-shrink:0; width:18px; text-align:center; }
    .chron-txt { flex:1; min-width:0; word-break:break-word; }
    .chron-txt b { color:#f2ede4; }
    .chron-out { flex-shrink:0; font-size:12px; white-space:nowrap; }
    .chron-out.good { color:#8fd17a; } .chron-out.bad { color:#e07a6f; }
    .chron-row.bad .chron-txt { color:#f0c8c0; }
    .chron-nm { cursor:pointer; font-weight:600; }
    .chron-nm:hover { text-decoration:underline; }
    .chron-empty { color:#6b6560; font-size:14px; text-align:center; margin-top:24px; }
    #chron-toggle-btn { position:fixed; bottom:146px; right:20px; width:54px; height:54px;
        background:rgba(30,26,36,0.95); border-radius:50%; z-index:3001; cursor:pointer;
        display:none; align-items:center; justify-content:center; font-size:24px;
        border:2px solid #8a6d1f; transition:transform 0.2s; box-shadow:0 2px 14px rgba(0,0,0,0.6); }
    #chron-toggle-btn:hover { transform:scale(1.12); border-color:#e0b23c; }
    #chron-dot { position:absolute; top:-2px; right:-2px; width:14px; height:14px; border-radius:50%;
        background:#d64545; border:2px solid #141118; display:none; pointer-events:none; }

    /* Mobil: spodní list přes celou šířku jako chat (chat.js). Selecty aspoň 16px,
       jinak iOS Safari při zaměření zoomuje stránku. Bublina nad chatovou (64 + 12). */
    @media (max-width:900px), (pointer:coarse) {
        #chron-root { width:100%; left:0; right:0; height:60vh; height:60dvh;
            border-left:none; border-top:2px solid #8a6d1f; transform:translateY(100%); }
        #chron-root.open { transform:translateY(0); }
        #chron-header { font-size:20px; padding:12px 16px; }
        #chron-close { font-size:26px; padding:0 10px; }
        .chron-frow select { font-size:16px; }
        .chron-chip { font-size:14px; padding:4px 11px; }
        .chron-row { font-size:15px; }
        #chron-list { padding-bottom:calc(12px + env(safe-area-inset-bottom)); }
        #chron-toggle-btn { width:64px; height:64px; font-size:30px;
            bottom:calc(92px + env(safe-area-inset-bottom));
            right:calc(16px + env(safe-area-inset-right)); }
        #chron-dot { width:16px; height:16px; }
    }
    `;
    document.head.appendChild(style);

    const panel = document.createElement('div');
    panel.id = 'chron-root';
    panel.innerHTML = `
        <div id="chron-header">📜 Kronika
            <span id="chron-close">✕</span>
        </div>
        <div id="chron-filters">
            <div class="chron-frow">
                <label>Kdo <select id="chron-f-actor"></select></label>
                <label>Na koho <select id="chron-f-target"></select></label>
            </div>
            <div class="chron-frow">
                <label>Karta <select id="chron-f-card"></select></label>
                <span id="chron-clear">✕ zrušit filtry</span>
            </div>
            <div class="chron-frow" id="chron-chips"></div>
        </div>
        <div id="chron-list"></div>`;
    document.body.appendChild(panel);

    const btn = document.createElement('div');
    btn.id = 'chron-toggle-btn';
    btn.title = 'Kronika – kdo na koho střílel';
    btn.innerHTML = `<span id="chron-icon">📜</span><span id="chron-dot"></span>`;
    document.body.appendChild(btn);

    btn.addEventListener('click', toggleChronicle);
    panel.querySelector('#chron-close').addEventListener('click', toggleChronicle);
    // Klávesy ve filtrech nesmí propadnout do hry (Phaser poslouchá na dokumentu).
    panel.addEventListener('keydown', e => e.stopPropagation());

    const num = (v) => (v === '' ? null : Number(v));
    panel.querySelector('#chron-f-actor').addEventListener('change', e => { App.chron.filter.actor = num(e.target.value); renderChronicle(); });
    panel.querySelector('#chron-f-target').addEventListener('change', e => { App.chron.filter.target = num(e.target.value); renderChronicle(); });
    panel.querySelector('#chron-f-card').addEventListener('change', e => { App.chron.filter.card = e.target.value || null; renderChronicle(); });
    panel.querySelector('#chron-clear').addEventListener('click', () => {
        App.chron.filter = { actor: null, target: null, card: null };
        App.chron.chips = new Set(CHRONICLE_CHIPS.map(c => c.key));
        _chronSaveChips();
        renderChronicle();
    });
    panel.querySelector('#chron-chips').addEventListener('click', e => {
        const key = e.target && e.target.dataset ? e.target.dataset.chip : null;
        if (!key) return;
        const s = App.chron.chips;
        if (s.has(key)) s.delete(key); else s.add(key);
        _chronSaveChips();
        renderChronicle();
    });
    // Klik na jméno v řádku: jméno střelce → filtr „Kdo", jméno cíle → „Na koho".
    panel.querySelector('#chron-list').addEventListener('click', e => {
        const el = e.target && e.target.closest ? e.target.closest('.chron-nm') : null;
        if (!el) return;
        const pid = Number(el.dataset.pid);
        if (el.dataset.role === 'target') App.chron.filter.target = pid;
        else App.chron.filter.actor = pid;
        renderChronicle();
    });
}

function toggleChronicle() {
    const panel = document.getElementById('chron-root');
    if (!panel) return;
    const C = App.chron;
    C.open = !C.open;
    if (C.open) {
        if (App.chatOpen && typeof toggleChat === 'function') toggleChat();   // K7: vylučují se
        panel.classList.add('open');
        document.getElementById('chron-icon').textContent = '✕';
        C.dot = false;
        _chronUpdateDot();
        renderChronicle(true);
    } else {
        panel.classList.remove('open');
        document.getElementById('chron-icon').textContent = '📜';
    }
}

function closeChronicle() {
    if (App.chron.open) toggleChronicle();
}

function showOrHideChronicle(inGame) {
    const btn = document.getElementById('chron-toggle-btn');
    if (inGame) {
        if (!btn) initChronicle();
        document.getElementById('chron-toggle-btn').style.display = 'flex';
    } else if (btn) {
        btn.style.display = 'none';
        const panel = document.getElementById('chron-root');
        if (panel) panel.classList.remove('open');
        App.chron.open = false;
        const ico = document.getElementById('chron-icon');
        if (ico) ico.textContent = '📜';
    }
}

function _chronUpdateDot() {
    const d = document.getElementById('chron-dot');
    if (d) d.style.display = App.chron.dot ? 'block' : 'none';
}

let _chronRaf = 0;
function _chronScheduleRender() {
    if (_chronRaf) return;
    const raf = window.requestAnimationFrame || (fn => setTimeout(fn, 16));
    _chronRaf = raf(() => { _chronRaf = 0; renderChronicle(); });
}

function _chronName(pid) {
    const n = App.chron.names[pid];
    return n != null ? String(n) : `#${pid}`;
}

function _chronNameHtml(pid, role) {
    const col = CHRON_PALETTE[pid % CHRON_PALETTE.length];
    return `<span class="chron-nm" data-pid="${pid}" data-role="${role}" style="color:${col}">${escHtml(_chronName(pid))}</span>`;
}

// Text z formatEntry je čistý řetězec se jmény – jména v něm obarvíme a uděláme klikací.
// Nahrazuje se jen první výskyt jména střelce a cíle (v tomhle pořadí, jak je formatEntry
// skládá), zbytek se escapuje.
function _chronRowText(e, text) {
    const parts = [];
    let rest = text;
    const take = (pid, role) => {
        if (pid == null) return;
        const nm = _chronName(pid);
        const at = rest.indexOf(nm);
        if (at < 0) return;
        parts.push(escHtml(rest.slice(0, at)), _chronNameHtml(pid, role));
        rest = rest.slice(at + nm.length);
    };
    // damage/heal/death začínají cílem, ostatní střelcem.
    if (e.kind === 'damage' || e.kind === 'heal' || e.kind === 'death') {
        take(e.target != null ? e.target : e.actor, e.target != null ? 'target' : 'actor');
        if (e.target != null && e.actor !== e.target) take(e.actor, 'actor');
    } else {
        take(e.actor, 'actor');
        if (e.target !== e.actor) take(e.target, 'target');
    }
    parts.push(escHtml(rest));
    let html = parts.join('');
    if (e.card) {
        const c = escHtml(e.card);
        const i = html.lastIndexOf(c);
        if (i >= 0) html = html.slice(0, i) + `<b>${c}</b>` + html.slice(i + c.length);
    }
    return html;
}

function _chronOptions(sel, items, value, allLabel) {
    const want = value == null ? '' : String(value);
    const html = [`<option value="">${allLabel}</option>`]
        .concat(items.map(([v, label]) => `<option value="${escHtml(v).replace(/"/g, '&quot;')}">${escHtml(label)}</option>`)).join('');
    if (sel._chronHtml !== html) { sel.innerHTML = html; sel._chronHtml = html; }
    sel.value = want;
    if (sel.value !== want) sel.value = '';
}

function renderChronicle(forceBottom) {
    const C = App.chron;
    const list = document.getElementById('chron-list');
    if (!list || !C.open) return;

    // Hráči do výběru (i vyřazení, se ☠ podle záznamů smrti – ne podle životů: Duch
    // a Město duchů hrají s nulou).
    const dead = new Set(C.entries.filter(e => e.kind === 'death' && e.target != null).map(e => e.target));
    const players = [];
    C.names.forEach((n, pid) => { if (n != null) players.push([String(pid), (dead.has(pid) ? '☠ ' : '') + n]); });
    _chronOptions(document.getElementById('chron-f-actor'), players, C.filter.actor, 'všichni');
    _chronOptions(document.getElementById('chron-f-target'), players, C.filter.target, 'kohokoli');
    const cards = cardsSeen(C.entries).map(c => [c, c]);
    _chronOptions(document.getElementById('chron-f-card'), cards, C.filter.card, 'jakákoli');

    document.getElementById('chron-chips').innerHTML = CHRONICLE_CHIPS.map(ch =>
        `<span class="chron-chip${C.chips.has(ch.key) ? ' on' : ''}" data-chip="${ch.key}">${escHtml(ch.label)}</span>`).join('');

    const kinds = [];
    CHRONICLE_CHIPS.forEach(ch => { if (C.chips.has(ch.key)) kinds.push(...ch.kinds); });
    const rows = filterChronicle(C.entries, {
        actor: C.filter.actor, target: C.filter.target, card: C.filter.card, kinds,
    });

    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    const me = chronMyPid();
    const out = [];
    let group = null;
    for (const e of rows) {
        if (e.kind === 'turn') continue;   // oddělovač kreslíme sami podle kola a majitele tahu
        const g = `${e.round}|${e.owner}`;
        if (g !== group) {
            group = g;
            const who = e.owner != null ? ` · tah ${escHtml(_chronName(e.owner))}` : '';
            out.push(`<div class="chron-sep">── Kolo ${e.round || 1}${who} ──</div>`);
        }
        const f = formatEntry(e, C.names);
        const mine = me != null && (e.actor === me || e.target === me);
        const outc = f.outcomeText ? `<span class="chron-out ${f.tone}">${escHtml(f.outcomeText)}</span>` : '';
        out.push(`<div class="chron-row${mine ? ' mine' : ''}${f.tone === 'bad' && !f.outcomeText ? ' bad' : ''}">`
            + `<span class="chron-ico">${f.icon}</span><span class="chron-txt">${_chronRowText(e, f.text)}</span>${outc}</div>`);
    }
    if (!out.length) out.push(`<div class="chron-empty">${C.entries.length ? 'Filtru nic neodpovídá.' : 'Zatím se nic nestalo.'}</div>`);
    list.innerHTML = out.join('');
    if (forceBottom || atBottom) list.scrollTop = list.scrollHeight;
}
