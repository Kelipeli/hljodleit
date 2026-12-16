'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Content = require('../game/content.js');
const { createGameEnv, SYNTH_MP3_B64 } = require('./dom_harness');

const ROOT = path.resolve(__dirname, '..');
const FREYJA_PATH = path.join(ROOT, 'creatures', 'examples', 'freyja.creature.json');

function seededShuffle(arr, seed) {
  let s = seed >>> 0;
  const nextRand = () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

describe('Creature Framework — Compatibility, Ordering Resilience, and 8th-Creature Expansion', () => {
  it('A. Existing 7-creature production catalog preserves permanent IDs, names, facts, riddles, and collection/story compatibility', () => {
    const expectedIds = ['cricket', 'frog', 'chime', 'owl', 'puffin', 'fox', 'bee'];
    assert.deepEqual(Content.CREATURES.map((c) => c.id), expectedIds);
    assert.equal(Content.getEligibleCreatures().length, 7);
    assert.equal(Content.getCreatureById('cricket').id, 'cricket');
    assert.equal(Content.getCreatureById('nonexistent'), null);

    for (const c of Content.CREATURES) {
      for (const lang of ['is', 'en', 'da']) {
        assert.ok(c.names[lang] && c.names[lang].trim().length > 0, `Missing ${lang} name for ${c.id}`);
        assert.ok(Content.CREATURE_FACTS[c.id] && Content.CREATURE_FACTS[c.id][lang], `Missing ${lang} fact for ${c.id}`);
      }
    }

    // Verify 210 riddle refs and 189 distinct audio keys per language remain intact
    for (const lang of ['is', 'en', 'da']) {
      let totalRefs = 0;
      const distinct = new Set();
      for (const c of Content.CREATURES) {
        for (const tier of ['easy', 'medium', 'hard']) {
          for (const r of c.riddles[lang][tier]) {
            totalRefs++;
            distinct.add(`${c.id}|${r.key}`);
          }
        }
      }
      assert.equal(totalRefs, 210);
      assert.equal(distinct.size, 189);
    }
  });

  it('B. Reversing or reproducibly shuffling CREATURES preserves Pip as tutorial cricket, sounds, collection, and story references', () => {
    const orderConfigs = [
      { label: 'reversed', mutate: (arr) => arr.reverse() },
      { label: 'seed-42', mutate: (arr) => seededShuffle(arr, 42) },
      { label: 'seed-1337', mutate: (arr) => seededShuffle(arr, 1337) },
      { label: 'seed-9001', mutate: (arr) => seededShuffle(arr, 9001) }
    ];

    for (const cfg of orderConfigs) {
      const env = createGameEnv({ devSim: true, search: '?devsim=1' });
      const doc = env.document;
      try {
        const liveCreatures = env.window.HljodleitContent.CREATURES;
        cfg.mutate(liveCreatures);
        // Ensure cricket is not accidentally at index 0 in the reversed check
        if (cfg.label === 'reversed') {
          assert.equal(liveCreatures[0].id, 'bee');
          assert.equal(liveCreatures[liveCreatures.length - 1].id, 'cricket');
        }

        doc.getElementById('langSelect').value = 'en';
        doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
        doc.getElementById('btnWelcomeTutorial').click();

        const st = env.dev.getState();
        assert.equal(st.tutorialStep, 1, `${cfg.label}: tutorial must start at step 1`);
        assert.equal(st.targets.length, 1);
        assert.equal(st.targets[0].id, 'cricket', `${cfg.label}: tutorial creature MUST remain Pip the cricket regardless of array order`);

        // Collection renders all 7 creatures cleanly regardless of order
        doc.getElementById('tabCollection').click();
        assert.ok(doc.getElementById('collectionGrid').innerHTML.includes(Content.getCreatureById('cricket').names.en));
        assert.ok(doc.getElementById('collectionGrid').innerHTML.includes(Content.getCreatureById('bee').names.en));
      } finally {
        env.cleanup();
      }
    }
  });

  it('C. Disposable 8th creature (Freyja draft) loads, spawns, captures, triggers riddles, delivers via Portal, updates totals (8), and preserves saved progress if later disabled', async () => {
    const freyja = JSON.parse(fs.readFileSync(FREYJA_PATH, 'utf8'));
    assert.equal(freyja.id, 'freyja_arctic_fox');
    assert.equal(freyja.status, 'draft');

    // Verify Freyja is NOT in the production catalog
    assert.equal(Content.getCreatureById('freyja_arctic_fox'), null, 'Freyja must NOT be in production game/content.js');

    const env = createGameEnv({ devSim: true, search: '?devsim=1' });
    const doc = env.document;
    try {
      // Inject Freyja ONLY into this disposable test environment
      const liveContent = env.window.HljodleitContent;
      liveContent.CREATURES.push(freyja);
      liveContent.CREATURE_FACTS[freyja.id] = freyja.facts;

      // Test collection eligibility filtering helper
      const eligibleDefault = liveContent.getEligibleCreatures(liveContent.CREATURES);
      assert.equal(eligibleDefault.length, 7, 'Draft creature excluded from default eligible catalog');
      const eligibleWithDraft = liveContent.getEligibleCreatures(liveContent.CREATURES, { includeDrafts: true });
      assert.equal(eligibleWithDraft.length, 8, 'Draft creature included when explicitly opted in');
      const eligibleWildlife = liveContent.getEligibleCreatures(liveContent.CREATURES, {
        includeDrafts: true,
        enabledCollections: ['icelandic_wildlife']
      });
      assert.deepEqual(Array.from(eligibleWildlife, (c) => c.id), ['freyja_arctic_fox']);

      doc.getElementById('langSelect').value = 'en';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      if (doc.getElementById('chkMovementChallenges').checked) doc.getElementById('chkMovementChallenges').click();
      doc.getElementById('btnWelcomeDone').click();

      // Enable riddles so Freyja's riddle bank is exercised on capture
      const chkRiddles = doc.getElementById('chkRiddlesEnabled');
      if (!chkRiddles.checked) chkRiddles.click();

      env.dev.actions.start();
      env.dev.setPlayer({ x: 0, y: 0, heading: 0 });
      env.dev.spawnEncounter({ creatureId: 'freyja_arctic_fox', distM: 0.4, bearingRelDeg: 0 });
      const spawned = env.dev.getState().targets[0];
      assert.equal(spawned.id, 'freyja_arctic_fox');

      // Capture Freyja -> opens riddle from Freyja's riddle bank -> answer correctly -> carries to Portal
      env.dev.actions.interact();
      const riddleState = env.dev.getState();
      assert.ok(riddleState.activeRiddle, 'Capturing Freyja with riddles ON must present one of Freyja riddles');
      const correctIdx = riddleState.activeRiddle.correct;
      const choiceButtons = doc.getElementById('riddleChoices').childNodes.filter((n) => n && n.tagName === 'BUTTON');
      assert.ok(choiceButtons[correctIdx], 'Riddle choice button must render');
      choiceButtons[correctIdx].click();

      // Walk home (already at 0,0) and deliver through Fairytale Portal
      const afterRiddle = env.dev.getState();
      assert.equal(afterRiddle.carriedCreatures.length, 1);
      assert.equal(afterRiddle.carriedCreatures[0].id, 'freyja_arctic_fox');
      env.dev.actions.interact();

      // Verify Collection reflects 8 total creatures and Freyja's localized name & educational fact
      doc.getElementById('tabCollection').click();
      const statsText = doc.getElementById('collectionStats').textContent;
      assert.ok(statsText.includes('1 / 8'), `Expected dynamic total "1 / 8", got "${statsText}"`);
      const gridHtml = doc.getElementById('collectionGrid').innerHTML;
      assert.ok(gridHtml.includes('Freyja the Arctic Fox'));
      assert.ok(gridHtml.includes('only native land mammal'));

      // Check Icelandic & Danish localized rendering too
      doc.getElementById('langSelect').value = 'is';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      assert.ok(doc.getElementById('collectionGrid').innerHTML.includes('Freyja heimskautarefur'));
      doc.getElementById('langSelect').value = 'da';
      doc.getElementById('langSelect').dispatchEvent({ type: 'change', target: doc.getElementById('langSelect') });
      assert.ok(doc.getElementById('collectionGrid').innerHTML.includes('Freyja polarræven'));

      // Verify saved progress survives cleanly if the optional 8th creature is absent in a future 7-creature session
      const savedStorage = Object.fromEntries(env.storage._map.entries());
      const env7 = createGameEnv({ devSim: true, search: '?devsim=1', initialStorage: savedStorage });
      try {
        env7.document.getElementById('tabCollection').click();
        const savedCol = JSON.parse(env7.storage.getItem('soundseekers_collection_v1'));
        assert.equal(savedCol.counts.freyja_arctic_fox, 1, 'Saved progress for disabled optional creature must never be destroyed');
        assert.equal(savedCol.total, 1);
      } finally {
        env7.cleanup();
      }
    } finally {
      env.cleanup();
    }
  });
});
