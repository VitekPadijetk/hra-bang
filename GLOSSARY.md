# Slovník

Doménové pojmy, které pojmenovávají místa v kódu. Když kód nebo dokumentace mluví
o něčem z tohoto seznamu, používá tohle jméno.

## Tok hry

**Fáze** – co hra právě dělá a na jaké rozhodnutí čeká; string ve `state.phase`
(`PLAY`, `RESPOND`, `AD_PLACE`…). Fázi zakládá logika (`logic.js`, `logic/*`), nikdo jiný.
_Nezaměňovat_ s fází tahu z pravidel (1. lízání, 2. hraní, 3. odhoz) – ty jsou `DRAW`,
`PLAY`, `DISCARD`.

**Registr fází** – `core/phases.js`. Jediné místo, kde se o fázi říká, co znamená pro
zbytek hry. Fáze základní hry a Divokého západu registruje sám, rozšíření s vlastním
zrcadlem v `core/` registrují svoje fáze tam.

**Descriptor fáze** – záznam v registru fází (`registerPhase(name, desc)`): aktér, štítek,
případně víc aktérů naráz. Nová fáze = nový descriptor.

**Aktér** – hráč, na kterého hra čeká, a druh rozhodnutí (`kind`): `pendingActor(state)
→ { idx, kind }`. `kind` je skoro vždy název fáze (výjimka: `KEEP_CHOICE` ve výběru
postav). `null` = přechodný stav, na nikoho se nečeká. Ptá se jím guard, bot, klient i log.

**Čekací štítek** – krátký text „co aktér právě řeší" (`waitingStatus`), svítí u hráče
na stole.

**Fronta odložených akcí** – `specialActionQueue`; schopnosti a líznutí, která musí
počkat, až doběhne efekt zahrané karty (viz CLAUDE.md, „nejdřív doběhne efekt").

**Pokračování po frontě** – kam se hra vrátí, až se dobere fronta odložených akcí
(`_afterQueue`: `NEXT_TURN`, `BEGIN_TURN`, `CHECKS`…; tabulka `AFTER_QUEUE` v
logic/characters.js). Nejvýš jedno naráz. Bez něj `_resumeAfterSpecial` obnoví
přerušenou fázi (`interruptedPhase`).
