// core/roles.js — čisté pravidlo přiřazení rolí a startovních životů.
// Bez stavu, izomorfní (globál v prohlížeči, require v Node). Testováno.

function rolesForPlayerCount(playerCount) {
    if (playerCount === 2) return ["Sheriff", "Outlaw"];
    // Rozšíření Město duchů – zvláštní pravidla pro 3 hráče: ŽÁDNÝ šerif, jen pomocník,
    // bandita a odpadlík, a všechny tři role leží lícem nahoru. Každý má jednoho určeného
    // nepřítele (TARGET_3P) a vyhrává, když ho osobně vyřadí.
    if (playerCount === 3) return ["Deputy", "Outlaw", "Renegade"];
    if (playerCount === 4) return ["Sheriff", "Outlaw", "Outlaw", "Renegade"];
    if (playerCount === 5) return ["Sheriff", "Outlaw", "Outlaw", "Renegade", "Deputy"];
    if (playerCount === 6) return ["Sheriff", "Outlaw", "Outlaw", "Outlaw", "Renegade", "Deputy"];
    if (playerCount === 7) return ["Sheriff", "Outlaw", "Outlaw", "Outlaw", "Renegade", "Deputy", "Deputy"];
    // Rozšíření Město duchů: 8 karet rolí nahrazuje původní sadu – 1 šerif, 2 pomocníci,
    // 3 bandité, 2 odpadlíci. Je to JEDINÝ počet se dvěma odpadlíky: každý hraje sám za
    // sebe a vyhrává, jen když zůstane ve hře poslední (viz core/winCondition.js).
    if (playerCount === 8) return ["Sheriff", "Deputy", "Deputy",
                                   "Outlaw", "Outlaw", "Outlaw", "Renegade", "Renegade"];
    return [];
}

// Role se v kódu (i v síťovém stavu) jmenují anglicky – hráči je ale musí vidět česky.
// Jediný zdroj pravdy pro překlad; UI se na název role nikde neptá napřímo.
const ROLE_CZ = {
    Sheriff: "Šerif",
    Deputy: "Pomocník",
    Outlaw: "Bandita",
    Renegade: "Odpadlík",
};
function roleNameCz(role) {
    return ROLE_CZ[role] || role || '';
}

// ── Hra pro 3 hráče (Město duchů) ────────────────────────────────────────────
// Cíle jsou v kruhu: pomocník loví odpadlíka, odpadlík banditu, bandita pomocníka.
// Vyhrává ten, kdo svého určeného nepřítele vyřadí OSOBNĚ; když ho zabije někdo jiný,
// novým cílem obou zbylých je zůstat naživu jako poslední (core/winCondition.js).
const TARGET_3P = { Deputy: 'Renegade', Renegade: 'Outlaw', Outlaw: 'Deputy' };

// Platí u tohohle stolu pravidla pro 3 hráče? Poznávacím znakem je, že ve hře NENÍ šerif –
// debug hra pro 3 si role losuje ze všech čtyř, takže tam šerif být může a jede klasika.
function isThreePlayerMode(players) {
    return !!players && players.length === 3 && !players.some(p => p && p.role === 'Sheriff');
}

// „Šerifova pozice": kdo začíná hru, od koho jdou po směru efekty karet (Daltonové),
// v jakém pořadí se rozdává v intru a na čí tah se odkrývá karta High Noon. Ve hře pro 3
// (Město duchů) šerif není a začíná pomocník. Čistá funkce, ať se na ni může zeptat
// i server nad prostým stavem – GameState._firstPlayerIndex() ji jen deleguje.
function firstPlayerIndex(players) {
    const list = players || [];
    const s = list.findIndex(p => p && p.role === 'Sheriff');
    if (s !== -1) return s;
    const d = list.findIndex(p => p && p.role === 'Deputy');
    return d !== -1 ? d : 0;
}

// Za kterou stranu hráč právě hraje. Skoro vždy = role; JEDINOU výjimkou je stínový
// odpadlík (Zlatá horečka – Stínoví pistolníci), který se na začátku každého svého
// stínového tahu přidá k jedné ze stran (`_shadowSide`, logic/shadow.js) a vyhrává s ní.
// Ptá se tím bot (za koho střílí) i konec hry (kdo vyhrál, core/menuModel.js).
function teamRole(player) {
    if (!player) return undefined;
    return player._shadowSide || player.role;
}

const LOW_HEALTH_CHARS = ["Paul Regret", "El Gringo",
    // Dodge City – postavy se 3 životy (Apache Kid a Vera Custer přibudou ve fázi 7).
    "Elena Fuente", "Pixie Pete", "Sean Mallory", "Apache Kid", "Vera Custer",
    // A Fistful of Cards
    "Claus the Saint",
    // Divoký západ
    "Teren Kill",
    // Velká vlaková loupež
    "Sancho"];

// Divoký západ přinesl PRVNÍ postavy nad 4 životy. Big Spencer je důvod, proč má karta
// životů dvojče: dráha nad 5 životů se skládá ze dvou karet (core/layout.js livesTrack).
// Jako šerif má Big Spencer 10 a Gary Looter 6. Ozbrojení a nebezpeční: Red Ringo 5.
// Velká vlaková loupež: Sgt. Blaze a Zippy Roy 5.
const HIGH_HEALTH_CHARS = { "Big Spencer": 9, "Gary Looter": 5, "Red Ringo": 5,
                            "Sgt. Blaze": 5, "Zippy Roy": 5 };

// Základní počet životů postavy (bez šerifova bonusu).
function baseHealthForCharacter(charName) {
    if (HIGH_HEALTH_CHARS[charName]) return HIGH_HEALTH_CHARS[charName];
    return LOW_HEALTH_CHARS.includes(charName) ? 3 : 4;
}

// { base, max } — base = bez bonusu (startovní karty), max = +1 pro šerifa.
function healthForCharacter(charName, role) {
    const base = baseHealthForCharacter(charName);
    return { base, max: role === "Sheriff" ? base + 1 : base };
}

// Šerif má život navíc, ale kartu navíc NE. Pravidla Dynamite Boxu (Albi) výslovně: „I když
// Šerif hraje s jedním nábojem navíc, na začátku hry dostane pouze tolik karet, kolik nábojů
// je na jeho postavě."
//
// Kolik karet dostane postava na začátku hry. Pravidlo zní „tolik, kolik má životů",
// takže se to skoro vždy rovná `base` – JEDINOU výjimkou je Big Spencer (Divoký západ),
// který má 9 životů, ale začíná s 5 kartami. Ptá se tím logic/setup.js (skutečné
// rozdání) i server/intro.js (animace rozdávání) – rozejít se nesmí, jinak by intro
// rozdalo jiný počet karet, než jaký pak ukáže stav.
const START_CARDS_CHARS = { "Big Spencer": 5 };
function startCardsForCharacter(charName, base) {
    if (START_CARDS_CHARS[charName]) return START_CARDS_CHARS[charName];
    return base;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { rolesForPlayerCount, baseHealthForCharacter, healthForCharacter,
                       startCardsForCharacter, START_CARDS_CHARS,
                       LOW_HEALTH_CHARS, HIGH_HEALTH_CHARS, ROLE_CZ, roleNameCz,
                       TARGET_3P, isThreePlayerMode, firstPlayerIndex, teamRole };
}
