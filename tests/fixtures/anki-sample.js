// The synthetic Anki collection behind tests/fixtures/sample.colpkg and
// sample-legacy.apkg. Invented content only: this repo is public, so a real
// deck is never committed. make-anki-fixture.cjs builds both files from this
// spec; tests/anki.test.js reads the files and checks them against it.
'use strict';

const CRT = 1778313600; // collection creation, epoch seconds: day 0 for review due dates
const FILLER = 320;     // enough rows to push `notes` and `cards` onto interior b-tree pages
const TAGS = 700;       // enough rows to push a WITHOUT ROWID table onto interior index pages

const DECKS = [[1, ['Default']], [10, ['Pharma']], [11, ['Pharma', 'Kinetics']], [20, ['Capitals']], [30, ['Cram']]];

const NOTETYPES = [
  { id: 100, name: 'Basic+Extra', cloze: false, fields: ['Front', 'Back', 'Extra'],
    templates: [{ name: 'Card 1', q: '<div class="q">{{Front}}</div>', a: '{{FrontSide}}\n\n<hr id=answer>\n\n<div class="a">{{Back}}</div>{{#Extra}}<div class="extra">{{Extra}}</div>{{/Extra}}{{^Extra}}<i>no extra</i>{{/Extra}}' }] },
  { id: 101, name: 'Reversible', cloze: false, fields: ['Front', 'Back', 'Reverse'],
    templates: [
      { name: 'Forward', q: '{{Front}}', a: '{{FrontSide}}<hr id="answer">{{Back}}' },
      { name: 'Reverse', q: '{{#Reverse}}{{Back}} ({{Deck}}){{/Reverse}}', a: '{{FrontSide}}<hr>{{text:Front}}' },
    ] },
  { id: 102, name: 'Cloze', cloze: true, fields: ['Text', 'Extra'],
    templates: [{ name: 'Cloze', q: '{{cloze:Text}}', a: '{{cloze:Text}}<br>{{Extra}}' }] },
];

const LONG = 'Pharmacokinetics is what the body does to a drug. '.repeat(140); // ~7,000 chars: spills onto overflow pages

// id, notetype, tags, fields
const NOTES = [
  [1001, 100, ' pk kinetics ', ['Half-life of <b>drug X</b>?', '6 hours<script>alert(1)</script>', '']],
  [1002, 100, '', ['Name this structure <img src="mol.png" onerror="steal()">', 'Caffeine', 'A <span style="color:red" onclick="x()">xanthine</span>']],
  [1003, 101, 'geo', ['France', 'Paris', 'y']],
  [1004, 101, 'geo', ['Chad', "N'Djamena", '']],
  [1005, 102, '', ['The {{c1::liver}} clears it; the {{c2::kidney::organ}} excretes it.', 'First-pass &amp; renal']],
  [1006, 100, '', ['In a filtered deck?', 'Its home deck is used', '']],
  [1007, 100, '', ['Define pharmacokinetics', LONG, '']],
];

// id, note, deck, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid
const CARDS = [
  [5001, 1001, 11, 0, 2, 2, 10, 30, 2500, 5, 1, 0, 0],            // review, due on day 10
  [5002, 1002, 10, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0],                 // new, position 3
  [5003, 1003, 20, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],                 // new, position 1
  [5004, 1003, 20, 1, 2, -1, 40, 90, 1300, 9, 4, 0, 0],           // review, suspended, low ease
  [5005, 1004, 20, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0],                 // new
  [5006, 1004, 20, 1, 0, 0, 2, 0, 0, 0, 0, 0, 0],                 // Reverse field empty: renders nothing, must be skipped
  [5007, 1005, 11, 0, 1, 1, 1790000000, 0, 2500, 2, 0, 0, 0],     // learning, clock-time due
  [5008, 1005, 11, 1, 0, 0, 5, 0, 0, 0, 0, 0, 0],                 // new (cloze 2)
  [5009, 1006, 30, 0, 2, 2, -100500, 12, 2300, 3, 0, 12, 10],     // in a filtered deck: real deck 10, real due day 12
  [5010, 1007, 10, 0, 3, 1, 1790000100, 4, 2100, 6, 2, 0, 0],     // relearning
];

const fillerNote = i => [2000 + i, 100, 'filler', [`Capital of country ${i}?`, `City ${i}`, i % 7 ? '' : `Note ${i}`]];
// Every third filler card has been studied and is overdue by 29 Nov 2026 (day 204): a backlog of 107.
const fillerCard = i => [6000 + i, 2000 + i, 20, 0, i % 3 ? 0 : 2, i % 3 ? 0 : 2, i % 3 ? 100 + i : 20 + (i % 170), i % 3 ? 0 : 10 + (i % 50), 2500, i % 3 ? 0 : 3, 0, 0, 0];
const tagRow = i => [`tag::${String(i).padStart(4, '0')}::${'x'.repeat(i % 40)}`, i - 350, i % 2, i % 5 ? null : Buffer.from([i & 255, 1, 2])];

const MEDIA = [['mol.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])], ['unused.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9])]];

module.exports = { CRT, FILLER, TAGS, DECKS, NOTETYPES, NOTES, CARDS, LONG, MEDIA, fillerNote, fillerCard, tagRow };
