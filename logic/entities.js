// logic/entities.js — datové/hodnotové třídy a konstanty Bang!.
// Izomorfní: v prohlížeči globály (načteno PŘED logic.js), v Node přes require z logic.js.

const CardType = {
    BANG: 'Bang!',
    MISSED: 'Vedle!',
    BEER: 'Pivo',
    STAGECOACH: 'Dostavník',
    WELLS_FARGO: 'Wells Fargo',
    STORE: 'Hokynářství',
    WEAPON: 'Zbraň',
    EQUIPMENT: 'Vybavení',
    INDIANS: 'Indiáni!',
    GATLING: 'Kulomet',
    JAIL: 'Vězení',
    DYNAMITE: 'Dynamit',
    BARREL: 'Barel',
    PANIC: 'Panika!',
    CAT_BALOU: 'Cat Balou',
    SALOON: 'Salon',
    DUEL: 'Duel',
    // ── Rozšíření Dodge City ──────────────────────────────────────────────
    UHYB: 'Úhyb',
    PUNCH: 'Úder',
    SPRINGFIELD: 'Springfield',
    TEQUILA: 'Tequila',
    WHISKY: 'Whisky',
    RAGTIME: 'Ragtime',
    BRAWL: 'Rvačka',
    IRON_PLATE: 'Železný plát',
    STETSON: 'Stetson',
    SOMBRERO: 'Sombrero',
    BIBLE: 'Bible',
    PEPPERBOX: 'Pepperbox',
    BUFFALO_RIFLE: 'Puška na bizony',
    KNIFE: 'Nůž',
    DERRINGER: 'Derringer',
    CANTEEN: 'Čutora',
    COVERED_WAGON: 'Krytý vůz',
    CAN_CAN: 'Kankán',
    PONY_EXPRESS: 'Pony express',
    HOWITZER: 'Houfnice',
    // ── Rozšíření Údolí stínů (docs/udoli-stinu-plan.md, R3) ──────────────
    // Identita karty je typ s českým jménem (žádné nekoliduje s ostatními). Zbraně
    // Lemat a Brokovnice jsou WEAPON a poznávají se podle `effect` (VOS_LEMAT/VOS_SHOTGUN).
    FANNING: 'Roztříštěná kulka',
    TOMAHAWK: 'Tomahawk',
    AIM: 'Dvojitá rána',
    BACKFIRE: 'Opětovná palba',
    ESCAPE: 'Útěk',
    SAVED: 'Obětavý skok',
    LAST_CALL: 'Poslední pivo',
    POKER: 'Poker',
    TORNADO: 'Tornádo',
    BANDIDOS: 'Divoká banda',
    BOUNTY: 'Odměna',
    RATTLESNAKE: 'Chřestýš',
    DUCH: 'Duch',
    // ── Rozšíření Ozbrojení a nebezpeční (docs/ozbrojeni-a-nebezpecni-plan.md §2.1) ──
    // Prefix AD_ (Armed & Dangerous). Čtyři Nebezpečné zbraně jsou WEAPON a poznávají se
    // podle `effect` (AD_BIG_FIFTY, AD_BUNTLINE, AD_DOUBLE_BARREL, AD_THUNDERER).
    // Nebezpečné objekty (oranžový okraj, `card.dangerous`):
    AD_ACE: 'Eso v rukávu',
    AD_BANDOLIER: 'Bandalír',
    AD_BEER_KEG: 'Bečka piva',
    AD_BELL_TOWER: 'Zvonice',
    AD_BOMB: 'Bomba',
    AD_CRATE: 'Bedna',
    AD_LOCK_PICK: 'Paklíč',
    AD_TUMBLEWEED: 'Stepní běžec',
    AD_WHIP: 'Bič',
    // Hnědé karty (vylepšitelné mají `card.upgrade`):
    AD_NIP: 'Malý doušek',
    AD_ARROW: 'Šíp',
    AD_CARAVAN: 'Kolona',
    AD_DUCK: 'Skrč se!',
    AD_FLINTLOCK: 'Křesadlovka',
    AD_QUICK_SHOT: 'Rychlopalba',
    AD_RELOAD: 'Nabíjení',
    AD_RUST: 'Rez',
    AD_SQUAW: 'Squaw',
    // ── Rozšíření Velká vlaková loupež (docs/vlakova-loupez-plan.md §2.1) ──
    // Prefix GTR_ (Great Train Robbery). Dragoon je WEAPON (effect GTR_DRAGOON).
    // Hrací karta Nejhledanější se jmenuje stejně jako mini-rozšíření Nejhledanější –
    // pravidla se proto ptají jen na `effect` (GTR_MOST_WANTED), nikdy na jméno.
    GTR_STRONGBOX: 'Pokladna',
    GTR_MAP: 'Mapa',
    GTR_REFUND: 'Odškodnění',
    GTR_SWITCH: 'Výhybka',
    GTR_WATER_TOWER: 'Vodojem',
    GTR_TRAIN_ROBBERY: 'Vlaková loupež',
    GTR_CACTUS: 'Kaktus',
    GTR_EVADED: 'K zemi!',
    GTR_MOST_WANTED: 'Nejhledanější',
    GTR_KNIFE_REVOLVER: 'Revolver s nožem',
    GTR_MONEY_BAG: 'Pytel peněz',
    GTR_FULL_STEAM: 'Plnou parou vpřed',
    GTR_NEXT_STOP: 'Příští stanice',
    // Vagony mají společný typ, identitu nese `effect` (GTR_BAGGAGE…). Do ruky nejdou
    // nikdy a z hry odcházejí pod balíček vagonů (Deck.discard, §2.5).
    GTR_RAILCAR: 'Vagon'
};

const Suits = { HEARTS: '♥️', DIAMONDS: '♦️', SPADES: '♠️', CLUBS: '♣️' };

const ALL_CHARACTERS = [
    "Bart Cassidy", "Black Jack", "Calamity Janet", "El Gringo",
    "Jesse Jones", "Jourdonnais", "Kit Carlson", "Lucky Duke",
    "Paul Regret", "Pedro Ramirez", "Rose Doolan", "Sid Ketchum",
    "Slab the Killer", "Suzy Lafayette", "Vulture Sam", "Willy the Kid"
];

// Postavy rozšíření Dodge City zařazené do výběru. Fáze 7 přidává globální/kopírovací
// schopnosti: Apache Kid (imunita vůči ♦), Belle Star (ruší cizí karty na stole ve svém
// tahu), Vera Custer (kopíruje cizí schopnost).
const DODGE_CITY_CHARACTERS = [
    "Apache Kid", "Belle Star", "Bill Noface", "Chuck Wengam", "Doc Holyday",
    "Elena Fuente", "Greg Digger", "Herb Hunter", "José Delgado", "Molly Stark",
    "Pat Brennan", "Pixie Pete", "Sean Mallory", "Tequila Joe", "Vera Custer"
];

// Postavy rozšíření A Fistful of Cards (všechny 4 životy). Do výběru se přidají
// jen se zapnutým rozšířením (options.expansions.fistful → _characterPool).
const FISTFUL_CHARACTERS = [
    "Claus the Saint", "Johnny Kisch", "Uncle Will"
];

// Postavy rozšíření Divoký západ (Wild West Show). Portréty 034–041, data
// (characters.json) i životy (core/roles.js: Big Spencer 9, Gary Looter 5, Teren Kill 3)
// jsou hotové pro všech osm; v DEBUG hře se zapnutým rozšířením jdou vybrat všechny
// (`_characterPool` + options.debugPool), ať se dá vyzkoušet i to, co ještě nemá pravidla.
const WILD_WEST_CHARACTERS = [
    "Big Spencer", "Flint Westwood", "Gary Looter", "Greygory Deck",
    "John Pain", "Lee Van Kliff", "Teren Kill", "Youl Grinner"
];

// …a podmnožina, která už MÁ schopnost, tedy ta, která smí do OSTRÉ hry. Od fáze 10 to
// je celý seznam – zůstává jako pojistka pro budoucí rozšíření, ne kvůli rozdílu.
const WILD_WEST_READY = [...WILD_WEST_CHARACTERS];

// Postavy rozšíření Zlatá horečka (Gold Rush). Portréty 042–049, VŠECHNY mají 4 životy,
// takže `healthForCharacter` (core/roles.js) nepotřebuje ani řádek – 4 je default. Do
// výběru se přidají jen se zapnutým rozšířením (options.expansions.zlata_horecka →
// `_characterPool`, logic/setup.js): bez valounů by polovina z nich neuměla nic.
const GOLD_RUSH_CHARACTERS = [
    "Don Bell", "Dutch Will", "Jacky Murieta", "Josh McCloud",
    "Madam Yto", "Pretty Luzena", "Raddie Snake", "Simeon Picos"
];

// …a podmnožina, která už MÁ schopnost (vzor WILD_WEST_READY). Od fáze 6 je to celý
// seznam a zůstává jen jako pojistka pro další rozšíření.
const GOLD_RUSH_READY = [...GOLD_RUSH_CHARACTERS];

// Postavy rozšíření Údolí stínů – jen pět z původního českého vydání (rozhodnutí
// uživatele; tři bonusové z Dynamite Boxu patří do mini-rozšíření Nejhledanější).
// Portréty 050–054, všechny 4 životy. Česká jména z Albi jsou identita v kódu (R15).
const VALLEY_CHARACTERS = [
    "Colorado Bill", "Evelyn Shebang", "Henry Block", "Limonádový Jim", "Mick Defender"
];

// …a podmnožina, která už MÁ schopnost (vzor WILD_WEST_READY). Od fáze F7 je to celý
// seznam a zůstává jen jako pojistka pro další rozšíření.
const VOS_READY = [
    "Colorado Bill", "Limonádový Jim",   // F2
    "Evelyn Shebang",                    // F3
    "Mick Defender",                     // F6
    "Henry Block",                       // F7
];

// Postavy rozšíření Ozbrojení a nebezpeční – portréty 055–062 (abecedně, jako
// v characters.json). Všichni 4 životy, Red Ringo 5 (HIGH_HEALTH_CHARS, core/roles.js).
const ARMED_CHARACTERS = [
    "Al Preacher", "Bass Greeves", "Bloody Mary", "Frankie Canton",
    "Julie Cutter", "Mexicali Kid", "Ms. Abigail", "Red Ringo"
];

// …a podmnožina, která už MÁ schopnost (vzor VOS_READY). Roste po fázích A2–A6;
// zbytek se do té doby dá vybrat jen v debug hře.
const AD_READY = [
    "Bloody Mary", "Mexicali Kid",       // A2
    "Bass Greeves", "Frankie Canton", "Red Ringo",   // A3
    "Julie Cutter",                      // A5
    "Al Preacher", "Ms. Abigail",        // A6
];

// Postavy rozšíření Velká vlaková loupež – portréty 063–070 (abecedně, jako
// v characters.json). Sancho 3 životy (LOW_HEALTH_CHARS), Sgt. Blaze a Zippy Roy 5
// (HIGH_HEALTH_CHARS, core/roles.js), ostatní 4.
const TRAIN_CHARACTERS = [
    "Benny Brawler", "Evan Babbit", "Jimmy Texas", "Manuelita",
    "Sancho", "Sgt. Blaze", "Shade O'Connor", "Zippy Roy"
];

// …a podmnožina, která už MÁ schopnost (vzor AD_READY). Od fáze V6d jsou to všechny;
// seznam zůstává jako pojistka (postava bez schopnosti by šla vybrat jen v debug hře).
const GTR_READY = [
    "Benny Brawler", "Jimmy Texas", "Manuelita", "Sancho", "Zippy Roy",   // V6a
    "Shade O'Connor",                                                      // V6b
    "Evan Babbit",                                                         // V6c
    "Sgt. Blaze",                                                          // V6d
];

class Card {
    constructor(id, name, type, suit, value, props = {}) {
        this.id = id;
        this.name = name;
        this.type = type;
        this.suit = suit;
        this.value = value;
        this.range = props.range || null;
        this.effect = props.effect || null;
        // Metadata rozšíření (Dodge City) přenášená z props na kartu – ať se karta
        // chová stejně bez ohledu na cestu vzniku (balíček / debug / testy).
        if (props.green) this.green = true;
        if (props.bangEffect) this.bangEffect = true;
        if (props.draw) this.draw = props.draw;
        if (props.discardExtra) this.discardExtra = props.discardExtra;
        // Efekt zelené karty po aktivaci ze stolu: 'miss' | 'heal_self' | 'steal_any' |
        // 'discard_any' | 'draw_3' (bang-efekt zelené řeší bangEffect+range, ne activate).
        if (props.activate) this.activate = props.activate;
        // Ozbrojení a nebezpeční: Nebezpečná karta (oranžový okraj) – `cost` = kolik žetonů
        // nabití stojí její použití (Bomba null) – a vylepšitelná hnědá karta (`cost` =
        // cena jednoho vylepšení). Kopie, ať si karty téhož druhu nesdílí objekt z dat.
        if (props.dangerous) this.dangerous = { ...props.dangerous };
        if (props.upgrade) this.upgrade = { ...props.upgrade };
        // Velká vlaková loupež: vagon (`railcar`) – druh použití ('permanent' | 'discard'
        // | 'react'), „na kohokoli" (`placeAny`) a „kromě šerifa" (`notSheriff`).
        if (props.railcar) {
            this.railcar = true;
            this.use = props.use || 'permanent';
            if (props.placeAny) this.placeAny = true;
            if (props.notSheriff) this.notSheriff = true;
        }
    }
}

class Player {
    constructor(name, role, character, maxHealth) {
        this.name = name;
        this.role = role;
        this.character = character;
        this.maxHealth = maxHealth;
        this.health = maxHealth;
        this.hand = [];
        this.board = [];
        this.weapon = { id: -1, name: "Colt .45", type: CardType.WEAPON, props: { range: 1 } };
        // Zlatá horečka (Gold Rush): koupené vybavení a zlaté valouny. Vybavení má
        // ZÁMĚRNĚ vlastní pole vedle `board` – pravidla říkají, že nemůže být cílem
        // Paniky, Cat Balou ani schopností (Pat Brennan) a že ho Vulture Sam nedostane,
        // takže to strukturálně zaručí to, že ho výběr karet ze stolu vůbec nevidí
        // (rozhodnutí R3 plánu). Valouny jsou jen číslo – zásoba se nemodeluje (R4).
        // Obojí je VEŘEJNÉ („pokládejte viditelně před sebe"), redakce je neskrývá.
        this.gear = [];
        this.nuggets = 0;
        this.bangsPlayedThisTurn = 0;
        this.stats = {
            cardsUsed: {},
            bangsFired: 0,
            bangsHit: 0,
            damageDealt: 0,
            damageTaken: 0,
            weaponsCycled: 0,
            cardsDrawn: 0,
            cardsPlayed: 0,
            cardsDiscarded: 0,
        };
    }

    hasEquipment(effectName) {
        return this.board.some(card => card.effect === effectName);
    }

    getReach() {
        let reach = 1;
        const weapon = this.board.find(c => c.type === CardType.WEAPON);
        if (weapon && weapon.props && weapon.props.range) {
            reach = weapon.props.range;
        }
        return reach;
    }
}

class Deck {
    // `railcars` = balíček vagonů (Velká vlaková loupež), lícem dolů; pořadí je tajné
    // (redakce). Bez rozšíření zůstane prázdný.
    constructor() { this.cards = []; this.discardPile = []; this.railcars = []; }

    // Kanonické názvy hromádek. Zůstávají jako getery, protože se na ně ptá spousta
    // míst; obě role jsou pevné (dřív je Opuštěný důl prohazoval, viz níž).
    get _drawPile()    { return this.cards; }
    get _discardPile() { return this.discardPile; }

    // ── Opuštěný důl (A Fistful of Cards) ─────────────────────────────────────
    // „Ve fázi lízání si hráč líže z odhazovacího balíčku; odhazované karty se pokládají
    // lícem dolů na dobírací balíček." Podle FAQ (Q03/Q04) to NENÍ prosté prohození
    // hromádek – platí to jen na dvě přesná místa v tahu HRÁČE NA TAHU:
    //   • fáze 1 (lízání)            → drawFromDiscard(),
    //   • fáze 3 (odhoz nad limit)   → discardToDrawPile().
    // Všechno ostatní (zahrané i odhozené karty ve fázi 2, Dostavník/Krytý vůz/
    // hokynářství, kontrolní sejmutí, schopnosti postav, pozůstalost vyřazeného
    // i celé tahy ostatních hráčů) jede úplně normálně přes draw()/discard().
    // Důlní tah drží `GameState._mineTurn` (logic/fistful.js); dojde-li odhoz, zbytek fáze 1
    // se dobere z balíčku.

    // Fáze 1 pod dolem: karta se bere z odhozu (leží tam lícem nahoru, takže je veřejná).
    // Nemíchá se – prázdný odhoz řeší volající (`_mineDrawCard`).
    drawFromDiscard() { return this.discardPile.length ? this.discardPile.pop() : null; }

    // Fáze 3 pod dolem: odhozené karty jdou lícem dolů NAVRCH dobíracího balíčku, takže
    // je někdo hned zase lízne. draw() bere z konce pole → push() je „navrch".
    discardToDrawPile(...cards) { cards.forEach(c => { if (c) this.cards.push(c); }); }

    // Nevybraná karta z odkryté řady (Kit Carlson) zpátky navrch ODHOZU – pod dolem si
    // ji odtud vzal, takže se tam i vrací.
    returnToDiscardTop(card) { if (card) this.discardPile.push(card); }

    // Jediná cesta, kudy karta jde do odhozu. Bere i víc karet naráz (pozůstalost
    // vyřazeného hráče). Prázdné/undefined se ignoruje – volající si pak nemusí
    // hlídat, jestli zbraň nebo karta vůbec existuje.
    //
    // Velká vlaková loupež: vagon do odhozu NEJDE NIKDY – „odhozený vagon jde lícem dolů
    // pod balíček vagonů". Přesměruje se tady, v jediném trychtýři, kudy chodí každý
    // odhoz (Cat Balou, platba stanice, pozůstalost vyřazeného, Daltonové…), takže na to
    // žádná cesta nemůže zapomenout (plán §2.5).
    discard(...cards) {
        const pile = this._discardPile;
        cards.forEach(c => {
            if (!c) return;
            if (c.railcar) this.railcarToBottom(c);
            else pile.push(c);
        });
    }

    // ── Balíček vagonů (Velká vlaková loupež) ─────────────────────────────────
    // Na balíček vagonů se sahá jen těmito třemi metodami. Vrch = konec pole (jako
    // `cards`), takže „pod balíček" = na začátek.
    // Vagon, který odešel ze hry, leží dole LÍCEM NAHORU (`_gtrFaceUp`, rozhodl uživatel –
    // jako vybavení Zlaté horečky; pravidla ho dávají lícem dolů). Jakmile se lícová karta
    // dostane navrch, celý balíček se otočí a zamíchá a líže se z něj teprve potom.
    drawRailcar() {
        if (!this.railcars.length) return null;
        if (this.railcars[this.railcars.length - 1]._gtrFaceUp) this.reshuffleRailcars();
        return this.railcars.pop();
    }
    // Vytáhne vagon zpod balíčku podle ID (K zemi! bere Zavazadlový vůz, proti kterému
    // obránce uhnul). Null, když tam není (mezitím doplnil vlak).
    takeRailcar(id) {
        const i = this.railcars.findIndex(c => c && c.id === id);
        if (i === -1) return null;
        const car = this.railcars.splice(i, 1)[0];
        delete car._gtrFaceUp;
        return car;
    }
    // Vrácený vagon může hned doplnit vlak, který měl méně než 3 vagony (R6). Hák
    // `_onRailcar` připojí GameState (`_gtrAttachDeck`, logic/trainRobbery.js) jako
    // NEVÝČTOVÉ pole – do stavu (JSON) se nedostane.
    railcarToBottom(card) {
        if (!card) return;
        card._gtrFaceUp = true;
        this.railcars.unshift(card);
        if (typeof this._onRailcar === 'function') this._onRailcar(card);
    }
    // Konečná: vagony z vlaku se zamíchají zpátky do balíčku vagonů – i s lícovými, které
    // ležely dole („zamíchejte všechny karty vagonů z vlaku i z balíčku"); všechny
    // pak leží lícem dolů.
    reshuffleRailcars(cards = []) {
        cards.forEach(c => { if (c) this.railcars.push(c); });
        this.railcars.forEach(c => { delete c._gtrFaceUp; });
        this.shuffleArray(this.railcars);
    }

    // Vrchních `n` karet odhozu (vrch první) – jen k nahlédnutí (Dobytčák, Velká vlaková
    // loupež); kartu z nich vezme takeFromDiscard.
    discardTopN(n) {
        const pile = this._discardPile;
        return pile.slice(Math.max(0, pile.length - n)).reverse();
    }

    // Kit Carlson vrací nevybrané karty navrch TÉ hromádky, ze které si je vzal.
    returnToTop(card) { if (card) this._drawPile.push(card); }

    // Vrch odhozu = poslední odhozená karta (Pedro Ramirez, Krytý vůz, animace).
    discardTop() {
        const pile = this._discardPile;
        return pile.length ? pile[pile.length - 1] : null;
    }

    // Vyzvedni z odhozu konkrétní kartu zpátky – vrácené nepoužité Vedle! (Úhyb proti
    // Slabovi) nebo karta, kterou si server po zahrání drží kvůli animaci.
    takeFromDiscard(cardId) {
        const pile = this._discardPile;
        const i = pile.findIndex(c => c && c.id === cardId);
        return i === -1 ? null : pile.splice(i, 1)[0];
    }

    initializeStandardDeck(cardData) {
        this.cards = [];
        cardData.forEach(c => {
            const card = new Card(
                c.id, c.name, CardType[c.type], Suits[c.suit], c.value,
                c.props || {}
            );
            card.effect = c.props?.effect || c.effect || null;
            // Rozšíření (Dodge City): render metadata (symbol býka). Chování (green/
            // bangEffect/draw/discardExtra) přenáší už konstruktor Card z props.
            card.art = c.art || null;
            card.exp = c.exp || null;
            card.border = c.border || null;
            this.cards.push(card);
        });
        this.shuffleArray(this.cards);
    };

    shuffleArray(array) {
        for (let i = array.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [array[i], array[j]] = [array[j], array[i]];
        }
        return array;
    };

    // `keepTop` = nech vrchní kartu odhozu ležet (ať odhoz nezůstane prázdný). Sejmutí
    // (viz draw s `toDiscard`) si ji nechat nepotřebuje – sejmutá karta ji vzápětí
    // nahradí, takže se do balíčku zamíchá celý odhoz.
    _reshuffle(keepTop = true) {
        if (this.discardPile.length === 0) return false;
        const top = (keepTop && this.discardPile.length > 1) ? this.discardPile.pop() : null;
        this.cards = this.discardPile.splice(0);
        if (top) this.discardPile.push(top);
        this.shuffleArray(this.cards);
        this._reshuffleOccurred = true;
        this._reshuffleCount = this.cards.length;
        // default: emergency (volající nastaví true pokud je proaktivní)
        this._reshuffleWasProactive = false;
        if (this._log) this._log('reshuffle', { count: this.cards.length, discard: this.discardPile.length });
        return this.cards.length > 0;
    }

    // `opts.toDiscard` = SEJMUTÍ (Dynamit, Vězení, Barel, Vendeta, Lucky Duke, Teren Kill,
    // Helena Zontero): líznutá karta se hned vrací do odhozu. Míchání si proto nemusí
    // nechávat vrchní kartu odhozu „aby nezůstal prázdný" – sejmutá karta ji vzápětí
    // nahradí. Bez toho zůstaly po sejmutí poslední karty z balíčku v odhozu DVĚ karty:
    // stará vrchní (nezamíchaná) a na ní sejmutá.
    draw(opts = {}) {
        const keepTop = !opts.toDiscard;
        if (this.cards.length === 0) {
            if (!this._reshuffle(keepTop)) {
                if (this._log) this._log('deck_empty', {});
                return null;
            }
            // Emergency reshuffle: _reshuffleWasProactive zůstane false
        }
        const card = this.cards.pop() || null;
        // Proaktivní zamíchání – pokud po líznutí deck = 0 karet, okamžitě se zamíchá pro příště
        if (card && this.cards.length === 0 && this.discardPile.length > (keepTop ? 1 : 0)) {
            this._reshuffle(keepTop);
            this._reshuffleWasProactive = true; // přepíše false z _reshuffle()
        }
        return card;
    }
}

// ── Katalog DRUHŮ karet (Divoký západ – Zuřivá Doroty) ───────────────────────
// „Hráč na tahu může jmenovat kartu…" – jmenuje se DRUH karty, ne konkrétní kus,
// takže se z dat balíčku vezme od každého jména první karta jako zástupce. Jde
// o stejnou konverzi, jakou dělá `Deck.initializeStandardDeck` (typ i barva se
// překládají přes CardType/Suits a metadata rozšíření nese Card z props), aby se
// zástupce choval při dotazech pravidel přesně jako karta v ruce.
//
// Data jsou u serveru v `this.cardData` (viz `_deckDataFor`), u klienta v Phaser
// cache – proto to není metoda GameState, ale čistá funkce nad syrovým seznamem.
function distinctCardKinds(rawCardData) {
    const out = [];
    const seen = new Set();
    (rawCardData || []).forEach(c => {
        if (!c || !c.name || seen.has(c.name)) return;
        seen.add(c.name);
        const card = new Card(c.id, c.name, CardType[c.type], Suits[c.suit], c.value, c.props || {});
        card.effect = c.props?.effect || c.effect || null;
        card.art = c.art || null;
        card.exp = c.exp || null;
        card.border = c.border || null;
        out.push(card);
    });
    return out;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CardType, Suits, ALL_CHARACTERS, DODGE_CITY_CHARACTERS, FISTFUL_CHARACTERS, WILD_WEST_CHARACTERS, WILD_WEST_READY, GOLD_RUSH_CHARACTERS, GOLD_RUSH_READY, VALLEY_CHARACTERS, VOS_READY, ARMED_CHARACTERS, AD_READY, TRAIN_CHARACTERS, GTR_READY, Card, Player, Deck, distinctCardKinds };
}
