'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const I18nMod = require('../game/i18n.js');
const ContentMod = require('../game/content.js');

test.describe('Game Layer Unit Tests: game/i18n.js + game/content.js', () => {
  test('maintains 100% trilingual key parity across is, en, da for I18N and HELP_CONTENT', () => {
    const { I18N, HELP_CONTENT } = I18nMod;
    assert.deepEqual(Object.keys(I18N).sort(), ['da', 'en', 'is']);
    const isKeys = Object.keys(I18N.is).sort();
    assert.deepEqual(Object.keys(I18N.en).sort(), isKeys);
    assert.deepEqual(Object.keys(I18N.da).sort(), isKeys);

    assert.deepEqual(Object.keys(HELP_CONTENT).sort(), ['da', 'en', 'is']);
    const helpKeys = Object.keys(HELP_CONTENT.is).sort();
    assert.deepEqual(Object.keys(HELP_CONTENT.en).sort(), helpKeys);
    assert.deepEqual(Object.keys(HELP_CONTENT.da).sort(), helpKeys);
    assert.equal(HELP_CONTENT.is.faq.length, HELP_CONTENT.en.faq.length);
    assert.equal(HELP_CONTENT.is.faq.length, HELP_CONTENT.da.faq.length);
  });

  test('exports all 7 creatures, creature facts, 90 movement challenges, 10 hints, 5 storybook chapters, and OSM presets cleanly', () => {
    const { CREATURES, CREATURE_FACTS, MOVEMENT_HINTS, MOVEMENT_CHALLENGES, STORYBOOK_CHAPTERS, OSM_PRESETS } = ContentMod;
    assert.equal(CREATURES.length, 7);
    for (const c of CREATURES) {
      assert.ok(c.names.is && c.names.en && c.names.da, `Missing names for ${c.id}`);
      assert.ok(CREATURE_FACTS[c.id], `Missing facts for ${c.id}`);
      assert.ok(CREATURE_FACTS[c.id].is && CREATURE_FACTS[c.id].en && CREATURE_FACTS[c.id].da);
    }
    assert.equal(Object.keys(MOVEMENT_HINTS).length, 10);
    assert.equal(MOVEMENT_CHALLENGES.length, 90);
    for (const ch of MOVEMENT_CHALLENGES) {
      assert.ok(ch.langs.is && ch.langs.en && ch.langs.da, `Missing lang in ${ch.id}`);
    }
    assert.equal(STORYBOOK_CHAPTERS.length, 5);
    assert.ok(OSM_PRESETS.klambratun && OSM_PRESETS.klambratun.lat);
  });

  test('verifies every L.<key> and t().<key> referenced in game/*.js exists in is, en, and da', () => {
    const gameDir = path.join(__dirname, '..', 'game');
    const gameFiles = fs.readdirSync(gameDir).filter((f) => f.endsWith('.js')).sort();
    const missing = [];
    for (const fname of gameFiles) {
      const appSrc = fs.readFileSync(path.join(gameDir, fname), 'utf8');
      const lines = appSrc.split('\n');
      for (let i = 0; i < lines.length; i++) {
        for (const m of lines[i].matchAll(/\b(?:L|t\(\))\.([A-Za-z0-9_]+)/g)) {
          const key = m[1];
          for (const lang of ['is', 'en', 'da']) {
            if (!(key in I18nMod.I18N[lang])) {
              missing.push(`${lang}.${key} (game/${fname}:${i + 1})`);
            }
          }
        }
      }
    }
    assert.deepEqual(missing, [], `Missing I18N keys referenced in game/app.js: ${missing.join(', ')}`);
  });
});
