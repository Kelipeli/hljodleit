'use strict';

// Generates screen-reader-friendly plain-text manuals in Icelandic (is), English (en),
// and Danish (da) directly from game/i18n.js so in-app documentation and .txt handouts
// stay 100% in sync.
const fs = require('node:fs');
const path = require('node:path');
const { I18N, HELP_CONTENT } = require('../game/i18n.js');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs');
fs.mkdirSync(OUT_DIR, { recursive: true });

const LANG_FILES = {
  is: 'HOW_TO_PLAY_IS.txt',
  en: 'HOW_TO_PLAY_EN.txt',
  da: 'HOW_TO_PLAY_DA.txt'
};

function underline(title, char = '=') {
  return `${title}\n${char.repeat(Math.max(8, title.length))}`;
}

function wrapLines(text, width = 76) {
  const words = String(text || '').trim().split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= width) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.join('\n');
}

for (const [lang, filename] of Object.entries(LANG_FILES)) {
  const L = I18N[lang];
  const help = HELP_CONTENT[lang];
  const parts = [];

  parts.push(underline(`${L.title} — ${L.grpUserManual}`, '='));
  parts.push(wrapLines(L.subtitle));
  parts.push('');

  parts.push(underline(L.grpQuickStart, '-'));
  (L.quickStartItems || []).forEach((item, idx) => {
    parts.push(`${idx + 1}. ${wrapLines(item, 73).replace(/\n/g, '\n   ')}`);
  });
  parts.push('');

  const chapters = [
    [L.manSumHowTo, L.manBodyHowTo],
    [L.manSumIndoor, L.manBodyIndoor],
    [L.manSumOutdoor, L.manBodyOutdoor],
    [L.manSumVoice, L.manBodyVoice],
    [L.manSumSettings, L.manBodySettings],
    [L.manSumGame, L.manBodyGame]
  ];

  for (const [heading, body] of chapters) {
    parts.push(underline(heading, '-'));
    parts.push(wrapLines(body));
    parts.push('');
  }

  parts.push(underline(help.title, '='));
  (help.faq || []).forEach(([q, a], idx) => {
    parts.push(`Q${idx + 1}. ${q}`);
    parts.push(`A. ${wrapLines(a, 73).replace(/\n/g, '\n   ')}`);
    parts.push('');
  });

  const outPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(outPath, parts.join('\n').trimEnd() + '\n', 'utf8');
  console.log(`Wrote ${path.relative(ROOT, outPath)}`);
}
