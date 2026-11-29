# Kronika — veřejný herní log ve hře

Plán a rozhodnutí K1–K9: [../kronika-plan.md](../kronika-plan.md).

## Tok dat

```
gs.logEvent ──► gs._onEvent (attachRuleSink) ──► glog.rule (serverový log, i tajné věci)
                                               └► chronicleRecord → toPublicEntry (whitelist) → room.chronicle
broadcastRoom ──► room_update.chronicle (přírůstek) ──► fronta animací ──► _applyRoomUpdate → applyChronicle
```

- **`core/chronicle.js`** – čisté: `CHRONICLE_TYPES` mapuje KAŽDÝ typ `logEvent` (funkce
  = veřejná pole, `null` = jen serverový log). Nový `logEvent` bez rozhodnutí shodí
  strukturální test. Formát řádku (`formatEntry`), filtr, matice, `cardsSeen`.
- **`server/chronicle.js`** – `room.chronicle` mimo `gameState` (redakce se ho netýká).
  `pid` = sedadlo při startu hry, `swapChronicleSeats` (Lady Růže). Přírůstek posílá jen
  `broadcastRoom` – nikdy samostatný emit (kronika by předběhla animaci).
- **`chronicle.js`** (klient, za `chat.js`) – panel `#chron-root` a bublina `#chron-toggle-btn`
  nad chatovou. `App.chron = { gid, entries, seats, names, open, dot, syncing, filter, chips }`.

## Pasti

- **Moje pid se hledá `seats.indexOf(myIndex)`**, ne `myIndex` – po Lady Růži se liší.
- **Duplikát přírůstku** (debug hra: jeden socket za všechna místa dostane tentýž přírůstek
  víckrát) = `seq <= délka` → zahodit. Jiná díra → jednou `chronicle_sync` (`syncing`)
  a `chronicle_full` jde **taky frontou animací** (`_animQ.pushState`), jinak by celá
  kronika předběhla stav na obrazovce. Díru dělá i `_animQ.reset()` (zahodí stavy).
- **☠ ve výběru hráčů podle záznamů `death`**, ne podle životů (Duch, Město duchů).
- Render jen při otevřeném panelu (přes `requestAnimationFrame`); zavřený panel jen připisuje.
- Tečka (K8): nový `shot`/`steal`/`play`, jehož cílem jsem já a střelcem někdo jiný.
- Kronika a chat se vylučují: `toggleChat` volá `closeChronicle`, `toggleChronicle` zavře chat;
  `showOrHideChat` přepíná i kroniku (`showOrHideChronicle`).
