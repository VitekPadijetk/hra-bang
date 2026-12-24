// Popis pod zvětšenou kartou (core/cardInfo.js): každá karta, postava, událost, stanice
// i lokomotiva ho musí mít – jinak by se pod zvětšenou kartou neukázalo nic.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zoomCardInfo, CHARACTER_INFO } = require('../core/cardInfo.js');

const FILES = {
    cards_data: 'cards', cards_dodge_city_data: 'cards.dodge_city', cards_high_noon_data: 'cards.high_noon',
    cards_fistful_data: 'cards.fistful', cards_divoky_zapad_data: 'cards.divoky_zapad',
    cards_zlata_horecka_data: 'cards.zlata_horecka', cards_udoli_stinu_data: 'cards.udoli_stinu',
    cards_ozbrojeni_data: 'cards.ozbrojeni', cards_vlakova_loupez_data: 'cards.vlakova_loupez',
    characters_data: 'characters',
};
const data = (k) => require('../' + FILES[k] + '.json');
const ok = (key, name) => {
    const i = zoomCardInfo(key, data);
    assert.ok(i && i.text, key + ' nemá popis');
    assert.equal(i.name, name, key);
    return i;
};

test('každá hrací karta a vagon má popis účinku i použití', () => {
    const gtr = data('cards_vlakova_loupez_data');
    for (const list of [data('cards_data'), data('cards_dodge_city_data'), data('cards_udoli_stinu_data'),
                        data('cards_ozbrojeni_data'), gtr.cards, gtr.railcars]) {
        for (const c of list) assert.ok(ok('card_' + c.id, c.name).use, c.name + ' nemá použití');
    }
    assert.equal(zoomCardInfo('card_0_printed', data).name, data('cards_data')[0].name, 'Peyote – vytištěná barva');
});

test('každá postava má popis a žádný nepřebývá', () => {
    const chars = data('characters_data');
    for (const c of chars) ok('char_' + c.id, c.name);
    assert.equal(Object.keys(CHARACTER_INFO).length, chars.length);
});

test('události, vybavení, stanice, lokomotiva a role mají popis', () => {
    for (const c of data('cards_high_noon_data')) ok('hn_' + c.art, c.name);
    for (const c of data('cards_fistful_data')) ok('ff_' + c.art, c.name);
    for (const c of data('cards_divoky_zapad_data')) ok('wws_' + c.art, c.name);
    for (const c of data('cards_zlata_horecka_data')) ok('zh_' + c.effect, c.name);
    const gtr = data('cards_vlakova_loupez_data');
    for (const s of gtr.stations) ok('gtr_st_' + s.key, s.name);
    for (const [k, s] of Object.entries(gtr.locomotive.sides)) ok('gtr_loco_' + k, s.name);
    ok('role_000', 'Šerif');
    assert.match(zoomCardInfo('role_003', data, { three: true }).text, /odpadlíka/);
});

test('rub ani neznámá textura popis nemají (nic se neprozradí)', () => {
    for (const k of ['card_back', 'placeholder', 'zh_back', 'role_card_back', null]) {
        assert.equal(zoomCardInfo(k, data), null, String(k));
    }
});
