// Popis pod zvětšenou kartou: co karta dělá (`text`) a jak se používá (`use`).
// Čistá data a funkce bez Phaseru/DOM – izomorfní (globály v prohlížeči, require v Node).
//
// Karty rozšíření nesou text v datech (cards.*.json → `text`); základní hra a Dodge City
// mají na kartě jen symboly, takže jejich popis je tady. Postavy: znění podle portrétů.
// Každá nová karta / postava musí popis mít – hlídá test/cardInfo.test.js.

const CARD_INFO_TEXT = {
    'Bang!': 'Vystřel na hráče, na kterého dostřelíš svou zbraní. Neuhne-li, ztratí 1 život.',
    'Vedle!': 'Zruší výstřel (efekt BANG!), který na tebe míří.',
    'Pivo': 'Doplň si 1 život. Neúčinkuje, když jsou ve hře už jen dva hráči.',
    'Duel': 'Vyzvi libovolného hráče. Střídavě odhazujete karty BANG!, začíná vyzvaný; kdo první neodhodí, ztratí 1 život.',
    'Panika!': 'Vezmi si 1 kartu (z ruky nebo ze stolu) hráče ve vzdálenosti 1.',
    'Cat Balou': 'Libovolný hráč odhodí 1 kartu, kterou mu vybereš (z ruky náhodně, nebo ze stolu).',
    'Hokynářství': 'Odkryje se tolik karet, kolik je hráčů. Počínaje tebou si každý vybere jednu.',
    'Dostavník': 'Lízni si 2 karty.',
    'Wells Fargo': 'Lízni si 3 karty.',
    'Indiáni!': 'Každý jiný hráč odhodí kartu BANG!, nebo ztratí 1 život.',
    'Kulomet': 'Vystřel (efekt BANG!) na všechny ostatní hráče bez ohledu na vzdálenost.',
    'Saloon': 'Všichni hráči ve hře si doplní 1 život.',
    'Volcanic': 'Zbraň s dostřelem 1. Smíš zahrát libovolný počet karet BANG! za tah.',
    'Schofield': 'Zbraň s dostřelem 2.',
    'Remington': 'Zbraň s dostřelem 3.',
    'Rev. Carabine': 'Zbraň s dostřelem 4.',
    'Winchester': 'Zbraň s dostřelem 5.',
    'Barel': 'Když na tebe někdo vystřelí, smíš „sejmout“: ♥ = výstřel tě minul.',
    'Mustang': 'Ostatní hráči tě vidí ve vzdálenosti o 1 větší.',
    'Hledí': 'Všechny ostatní hráče vidíš ve vzdálenosti o 1 menší.',
    'Vězení': 'Uvězněný na začátku svého tahu „sejme“: ♥ = hraje normálně, jinak tah vynechá. Vězení se pak odhodí.',
    'Dynamit': 'Na začátku tahu „sejmi“: ♠ 2–9 = Dynamit vybuchne a ztrácíš 3 životy. Jinak ho předej hráči po levici.',
    // Dodge City
    'Úhyb': 'Účinkuje jako Vedle! a navíc si lízni 1 kartu.',
    'Úder': 'Efekt BANG! na hráče ve vzdálenosti 1.',
    'Springfield': 'Efekt BANG! na libovolného hráče.',
    'Tequila': 'Libovolný hráč (i ty) si doplní 1 život.',
    'Whisky': 'Doplň si 2 životy.',
    'Ragtime': 'Vezmi si 1 kartu (z ruky nebo ze stolu) libovolného hráče.',
    'Rvačka': 'Každý jiný hráč odhodí 1 kartu, kterou mu vybereš (z ruky náhodně, nebo ze stolu).',
    'Skrýš': 'Ostatní hráči tě vidí ve vzdálenosti o 1 větší.',
    'Dalekohled': 'Všechny ostatní hráče vidíš ve vzdálenosti o 1 menší.',
    'Železný plát': 'Účinkuje jako Vedle!.',
    'Stetson': 'Účinkuje jako Vedle!.',
    'Sombrero': 'Účinkuje jako Vedle!.',
    'Bible': 'Účinkuje jako Vedle! a navíc si lízni 1 kartu.',
    'Pepperbox': 'Efekt BANG! na hráče, na kterého dostřelíš svou zbraní.',
    'Puška na bizony': 'Efekt BANG! na libovolného hráče.',
    'Nůž': 'Efekt BANG! na hráče ve vzdálenosti 1.',
    'Derringer': 'Efekt BANG! na hráče ve vzdálenosti 1 a navíc si lízni 1 kartu.',
    'Čutora': 'Doplň si 1 život.',
    'Krytý vůz': 'Vezmi si 1 kartu (z ruky nebo ze stolu) libovolného hráče.',
    'Kankán': 'Libovolný hráč odhodí 1 kartu, kterou mu vybereš (z ruky náhodně, nebo ze stolu).',
    'Pony express': 'Lízni si 3 karty.',
    'Houfnice': 'Efekt BANG! na všechny ostatní hráče.',
};

// Jak se karta používá, když nestačí obecná věta podle barvy okraje (cardUseText).
const CARD_INFO_USE = {
    'Bang!': 'Ve svém tahu, jen 1 karta BANG! za tah.',
    'Vedle!': 'Zahraj z ruky, když na tebe někdo střílí.',
    'Pivo': 'Ve svém tahu, nebo i mimo něj, když bys přišel o poslední život.',
    'Vězení': 'Modrá karta – vylož ji před jiného hráče, jen ne před šerifa.',
    'Úhyb': 'Zahraj z ruky, když na tebe někdo střílí.',
    'Skrč se!': 'Zahraj z ruky, když na tebe někdo střílí.',
    'Kaktus': 'Zahraj z ruky, když na tebe někdo střílí.',
    'K zemi!': 'Zahraj z ruky, když na tebe někdo střílí.',
    'Opětovná palba': 'Zahraj z ruky, když na tebe někdo střílí.',
    'Útěk': 'Zahraj z ruky ve chvíli, kdy jsi cílem karty.',
    'Obětavý skok': 'Zahraj z ruky ve chvíli, kdy má jiný hráč ztratit život.',
    'Odměna': 'Modrá karta – vykládá se před zvoleného hráče.',
    'Chřestýš': 'Modrá karta – vykládá se před zvoleného hráče.',
    'Duch': 'Modrá karta – vykládá se před vyřazeného hráče.',
    'Bomba': 'Oranžová karta – vykládá se před zvoleného hráče a dostane žetony ⛁.',
};
const CARD_INFO_GREEN_MISS = 'Zelená karta – vylož ji před sebe; od příštího tahu ji smíš odhodit, když na tebe někdo střílí.';

const CHARACTER_INFO = {
    'Bart Cassidy': 'Kdykoli ztratí život zásahem, lízne si 1 kartu.',
    'Black Jack': 'Druhou líznutou kartu ukáže. Je-li ♥ nebo ♦, lízne si ještě jednu.',
    'Calamity Janet': 'Může hrát kartu BANG! místo karty Vedle! a obráceně.',
    'El Gringo': 'Pokaždé, když ho zasáhne jiný hráč, vezme si 1 kartu z ruky tohoto hráče.',
    'Jesse Jones': 'První kartu si může vzít z ruky některého hráče.',
    'Jourdonnais': 'Kdykoli na něj někdo vystřelí, může „sejmout“: ♥ = výstřel ho minul.',
    'Kit Carlson': 'Podívá se na vrchní 3 karty z balíčku a 2 z nich si vybere.',
    'Lucky Duke': 'Pokaždé, když „snímá“, otočí 2 karty a jednu z nich si vybere.',
    'Paul Regret': 'Ostatní hráči ho vidí ve vzdálenosti o 1 větší.',
    'Pedro Ramirez': 'První kartu si může vzít z odhazovací hromádky.',
    'Rose Doolan': 'Všechny ostatní hráče vidí ve vzdálenosti o 1 menší.',
    'Sid Ketchum': 'Za 2 odhozené karty si může doplnit 1 život.',
    'Slab the Killer': 'Proti jeho kartě BANG! jsou potřeba 2 karty Vedle!.',
    'Suzy Lafayette': 'Jakmile nemá v ruce žádnou kartu, lízne si 1 kartu.',
    'Vulture Sam': 'Kdykoli je některý hráč vyřazen, vezme si do ruky všechny jeho karty.',
    'Willy the Kid': 'Může zahrát libovolný počet karet BANG! za tah.',
    'Apache Kid': 'Nemají na něj vliv kárové ♦ karty zahrané jinými hráči.',
    'Belle Star': 'V jejím tahu nemají žádný efekt karty, které mají ostatní hráči před sebou na stole.',
    'Bill Noface': 'Ve fázi 1 si lízne 1 kartu a k tomu 1 kartu za každý život, který mu chybí.',
    'Chuck Wengam': 'Ve svém tahu může ztratit 1 život a líznout si 2 karty.',
    'Doc Holyday': 'Jednou za svůj tah může odhodit 2 karty z ruky a tím vystřelit BANG!.',
    'Elena Fuente': 'Může použít jakoukoli kartu z ruky jako Vedle!.',
    'Greg Digger': 'Vždy, když je jiná postava vyřazena, doplní si 2 životy.',
    'Herb Hunter': 'Vždy, když je jiná postava vyřazena, lízne si 2 karty.',
    'José Delgado': 'Ve svém tahu může odhodit z ruky modrou kartu a líznout si 2 karty, nejvýš dvakrát za tah.',
    'Molly Stark': 'Vždy, když zahraje kartu z ruky mimo svůj tah, lízne si 1 kartu.',
    'Pat Brennan': 'Místo 2 karet z balíčku si může vzít do ruky 1 kartu vyloženou na stole.',
    'Pixie Pete': 'Ve fázi 1 si lízne 3 karty místo 2.',
    'Sean Mallory': 'Na konci tahu může mít v ruce až 10 karet.',
    'Tequila Joe': 'Kdykoli zahraje kartu Pivo, doplní si 2 životy místo 1.',
    'Vera Custer': 'Na začátku tahu si vybere jinou postavu ve hře a na celé kolo získá její schopnost.',
    'Claus the Saint': 'Lízne si o 1 kartu víc, než je hráčů; 2 si nechá a každému jinému hráči dá po jedné.',
    'Johnny Kisch': 'Pokaždé, když vyloží kartu, odhodí se všechny ostatní karty ve hře se stejným jménem.',
    'Uncle Will': 'Jednou za svůj tah může zahrát jakoukoli kartu z ruky jako Hokynářství.',
    'Big Spencer': 'Začíná s 5 kartami. Nemůže hrát kartu Vedle!.',
    'Flint Westwood': 'Ve svém tahu může vyměnit 1 kartu z ruky za 2 náhodné karty z ruky jiného hráče.',
    'Gary Looter': 'Bere si všechny přebytečné karty, které ostatní hráči odhodí na konci svého tahu.',
    'Greygory Deck': 'Na začátku tahu si může náhodně vzít 2 postavy ze základní hry, které nejsou ve hře. Má schopnosti obou.',
    'John Pain': 'Pokaždé, když někdo „sejme“ kartu, vezme si ji do ruky – jen má-li v ruce méně než 6 karet.',
    'Lee Van Kliff': 'Ve svém tahu může odhodit kartu BANG! a zopakovat efekt hnědé karty, kterou právě zahrál.',
    'Teren Kill': 'Když by měl být vyřazen, „sejme“: není-li to ♠, zůstane na 1 životě a lízne si 1 kartu.',
    'Youl Grinner': 'Než si lízne, dá mu každý hráč, který má v ruce víc karet než on, 1 kartu podle svého výběru.',
    'Don Bell': 'Na konci svého tahu „sejme“: ♥ nebo ♦ = odehraje ještě jeden tah.',
    'Dutch Will': 'Ve fázi 1 si lízne 2 karty, 1 odhodí a vezme si 1 valoun.',
    'Jacky Murieta': 'Ve svém tahu může zaplatit 2 valouny a vystřelit BANG! navíc, bez karty (na dostřel zbraně). I vícekrát.',
    'Josh McCloud': 'Za 2 valouny si může vzít vrchní kartu z balíčku vybavení.',
    'Madam Yto': 'Vždy, když někdo zahraje Pivo, lízne si 1 kartu.',
    'Pretty Luzena': 'Jednou za tah může koupit jedno vybavení se slevou 1 valoun.',
    'Raddie Snake': 'Ve svém tahu může zaplatit 1 valoun a líznout si 1 kartu, nejvýš dvakrát za tah.',
    'Simeon Picos': 'Vždy, když ztratí život, vezme si 1 valoun.',
    'Colorado Bill': 'Když někdo zahraje Vedle! proti jeho kartě BANG!, může „sejmout“: ♠ = Vedle! neplatí a napadený ztrácí 1 život.',
    'Evelyn Shebang': 'Ve fázi 1 si smí líznout o kartu méně; za každou takovou vystřelí BANG! na hráče ve vzdálenosti 1.',
    'Henry Block': 'Hráč, který mu vezme nebo odhodí kartu z ruky či ze stolu, se stane cílem efektu BANG!.',
    'Limonádový Jim': 'Vždy, když jiný hráč zahraje Pivo, může odhodit libovolnou kartu a doplnit si 1 život.',
    'Mick Defender': 'Je-li jediným cílem karty, může se jejímu efektu vyhnout kartou Vedle!.',
    'Al Preacher': 'Když jiný hráč zahraje modrou nebo oranžovou kartu, může zaplatit 2 ⛁ a líznout si 1 kartu.',
    'Bass Greeves': 'Jednou za svůj tah může odhodit 1 kartu z ruky a přidat 2 ⛁ na jednu ze svých karet.',
    'Bloody Mary': 'Kdykoli je její karta BANG! zrušena, lízne si 1 kartu.',
    'Frankie Canton': 'Jednou za svůj tah si může vzít 1 ⛁ z libovolné karty a přesunout ho na sebe.',
    'Julie Cutter': 'Kdykoli jí hráč způsobí ztrátu života, „sejme“: ♥ nebo ♦ = tento hráč je cílem efektu BANG!.',
    'Mexicali Kid': 'Jednou za svůj tah může zaplatit 2 ⛁ a vystřelit BANG! navíc, bez karty.',
    'Ms. Abigail': 'Je-li jediným cílem, může ignorovat efekty hnědých karet s hodnotou J, Q, K a A.',
    'Red Ringo': 'Začíná se 4 ⛁. Jednou za svůj tah může přesunout až 2 ⛁ ze sebe na své karty.',
    'Benny Brawler': 'Ve svém tahu může získat libovolný počet vagonů.',
    'Evan Babbit': 'Je-li cílem karty BANG!, může odhodit z ruky kartu stejné barvy; novým cílem se stane jiný hráč ve vzdálenosti 1 od něj.',
    'Jimmy Texas': 'Na konci svého tahu si lízne 1 kartu.',
    'Manuelita': 'Kdykoli vlak dorazí na konečnou, lízne si 2 karty.',
    'Sancho': 'Jednou za svůj tah může získat 1 libovolný vagon z vlaku zdarma.',
    'Sgt. Blaze': 'Zahraje-li kartu nebo použije efekt, který míří na více hráčů, může 1 hráče vyjmout.',
    "Shade O'Connor": 'Kdykoli se vlak posune mimo jeho tah, může odhodit 1 kartu z ruky a líznout si 1 kartu.',
    'Zippy Roy': 'Jednou za svůj tah může posunout vlak o 1 stanici vpřed.',
};

// Role podle čísla textury (`role_000`…); `three` = cíl ve hře pro tři hráče.
const ROLE_INFO = {
    '000': { name: 'Šerif', text: 'Vyřaď všechny bandity a odpadlíka.' },
    '001': { name: 'Bandita', text: 'Vyřaďte šerifa.', three: 'Vyřaď osobně pomocníka. Vyřadí-li ho někdo jiný, zůstaň ve hře jako poslední.' },
    '002': { name: 'Odpadlík', text: 'Zůstaň ve hře jako poslední; šerif musí padnout až nakonec.', three: 'Vyřaď osobně banditu. Vyřadí-li ho někdo jiný, zůstaň ve hře jako poslední.' },
    '003': { name: 'Pomocník', text: 'Chraň šerifa a pomoz mu vyřadit bandity a odpadlíka.', three: 'Vyřaď osobně odpadlíka. Vyřadí-li ho někdo jiný, zůstaň ve hře jako poslední.' },
};

function cardInfoText(card) {
    if (!card) return '';
    return card.text || CARD_INFO_TEXT[card.name] || '';
}

// Jak se karta používá. `card` je záznam z cards*.json (má `border`, `props`).
function cardUseText(card) {
    if (!card) return '';
    if (card.type === 'GTR_RAILCAR') return 'Vagon – získáš ho z vlaku zaplacením ceny stanice, u které stojí.';
    if (CARD_INFO_USE[card.name]) return CARD_INFO_USE[card.name];
    const p = card.props || {};
    if (p.green) {
        return p.activate === 'miss' ? CARD_INFO_GREEN_MISS
            : 'Zelená karta – vylož ji před sebe; použít (odhodit) ji smíš nejdřív ve svém příštím tahu.';
    }
    if (p.discardExtra) return 'Ve svém tahu; spolu s ní odhoď z ruky ještě 1 kartu.';
    if (card.border === 'orange') return 'Oranžová karta – vylož ji před sebe; efekt platíš žetony ⛁, bez žetonů se odhodí.';
    if (card.type === 'WEAPON') return 'Modrá karta – vylož ji před sebe; mít smíš jen jednu zbraň.';
    if (card.border === 'blue' || ['BARREL', 'EQUIPMENT', 'DYNAMITE'].includes(card.type)) {
        return 'Modrá karta – vylož ji před sebe; platí, dokud ji máš ve hře.';
    }
    return 'Zahraj ve svém tahu z ruky a odhoď.';
}

// Popis podle klíče TEXTURY zvětšené karty → { name, text, use } | null. Textura je
// společná všem místům, která zvětšují (ruka, stůl, odhoz, okna, divák), kdežto klíče
// zoomu se liší. `data(klíč)` vrací načtený JSON z cache, `opts.three` = hra pro tři.
const CARD_INFO_SOURCES = ['cards_data', 'cards_dodge_city_data', 'cards_udoli_stinu_data', 'cards_ozbrojeni_data'];
const EVENT_INFO_SOURCES = { hn_: 'cards_high_noon_data', ff_: 'cards_fistful_data', wws_: 'cards_divoky_zapad_data' };
function zoomCardInfo(texKey, data, opts) {
    const key = String(texKey || '');
    const get = (k) => (data && data(k)) || null;
    let m;
    if ((m = /^card_(\d+)(_|$)/.exec(key))) {
        const id = Number(m[1]);
        const gtr = get('cards_vlakova_loupez_data') || {};
        const lists = CARD_INFO_SOURCES.map(get).concat([gtr.cards, gtr.railcars]);
        for (const list of lists) {
            const c = (list || []).find(x => x.id === id);
            if (c) return { name: c.name, text: cardInfoText(c), use: cardUseText(c) };
        }
        return null;
    }
    if ((m = /^char_(\d+)$/.exec(key))) {
        const c = (get('characters_data') || []).find(x => x.id === Number(m[1]));
        return c && CHARACTER_INFO[c.name] ? { name: c.name, text: CHARACTER_INFO[c.name], use: '' } : null;
    }
    if ((m = /^role_(\d{3})$/.exec(key))) {
        const r = ROLE_INFO[m[1]];
        return r ? { name: r.name, text: (opts && opts.three && r.three) || r.text, use: '' } : null;
    }
    if (key.startsWith('zh_')) {
        const g = (get('cards_zlata_horecka_data') || []).find(x => 'zh_' + x.effect === key);
        return g ? { name: g.name, text: g.text, use: g.border === 'black'
            ? `Vybavení za ${g.cost} 💰 – po koupi zůstává ve hře.`
            : `Vybavení za ${g.cost} 💰 – účinkuje hned po koupi a odhodí se.` } : null;
    }
    const gtr = get('cards_vlakova_loupez_data') || {};
    if (key.startsWith('gtr_st_')) {
        const s = (gtr.stations || []).find(x => 'gtr_st_' + x.key === key);
        return s ? { name: s.name, text: s.text, use: 'Cena za vagon, který stojí u této stanice.' } : null;
    }
    if (key.startsWith('gtr_loco_')) {
        const s = ((gtr.locomotive || {}).sides || {})[key.slice('gtr_loco_'.length)];
        return s ? { name: s.name, text: s.text, use: 'Lokomotiva – efekt nastane, když vlak dojede na konečnou.' } : null;
    }
    for (const pre of Object.keys(EVENT_INFO_SOURCES)) {
        if (!key.startsWith(pre)) continue;
        const e = (get(EVENT_INFO_SOURCES[pre]) || []).find(x => pre + x.art === key);
        if (e) return { name: e.name, text: e.text, use: 'Událost – platí pro všechny, dokud ji nenahradí další.' };
    }
    return null;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { zoomCardInfo, cardInfoText, cardUseText, CHARACTER_INFO, ROLE_INFO };
}
