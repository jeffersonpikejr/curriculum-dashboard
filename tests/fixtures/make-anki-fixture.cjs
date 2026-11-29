// Builds tests/fixtures/sample.colpkg (current Anki layout: zstd, tables,
// protobuf) and sample-legacy.apkg (old layout: JSON in `col`, deflated zip)
// from anki-sample.js. Run by hand when the spec changes:
//   node tests/fixtures/make-anki-fixture.cjs
// Needs Node 22.15+ (node:sqlite and zlib zstd); the tests themselves only
// read the committed files, so they run on any Node the suite supports.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const { DatabaseSync } = require('node:sqlite');
const S = require('./anki-sample');

const varint = n => { const out = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 0x80; out.push(b); } while (n); return Buffer.from(out); };
const pbBytes = (field, buf) => Buffer.concat([varint(field * 8 + 2), varint(buf.length), buf]);
const pbStr = (field, s) => pbBytes(field, Buffer.from(s, 'utf8'));
const pbInt = (field, n) => Buffer.concat([varint(field * 8), varint(n)]);

function zip(files, deflate) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameBuf = Buffer.from(name), body = deflate ? zlib.deflateRawSync(data) : data;
    const crc = zlib.crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(deflate ? 8 : 0, 8);
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nameBuf.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(deflate ? 8 : 0, 10);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(body.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
    local.push(head, nameBuf, body); central.push(cen, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
}

function build(legacy) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'anki-fixture-')), 'c.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA page_size = 4096;
    CREATE TABLE col (id integer PRIMARY KEY, crt integer NOT NULL, mod integer NOT NULL, scm integer NOT NULL, ver integer NOT NULL, dty integer NOT NULL, usn integer NOT NULL, ls integer NOT NULL, conf text NOT NULL, models text NOT NULL, decks text NOT NULL, dconf text NOT NULL, tags text NOT NULL);
    CREATE TABLE notes (id integer PRIMARY KEY, guid text NOT NULL, mid integer NOT NULL, mod integer NOT NULL, usn integer NOT NULL, tags text NOT NULL, flds text NOT NULL,
      -- a comment inside the schema, as Anki has, with a comma, in it
      sfld integer NOT NULL, csum integer NOT NULL, flags integer NOT NULL, data text NOT NULL);
    CREATE TABLE cards (id integer PRIMARY KEY, nid integer NOT NULL, did integer NOT NULL, ord integer NOT NULL, mod integer NOT NULL, usn integer NOT NULL, type integer NOT NULL, queue integer NOT NULL, due integer NOT NULL, ivl integer NOT NULL, factor integer NOT NULL, reps integer NOT NULL, lapses integer NOT NULL, left integer NOT NULL, odue integer NOT NULL, odid integer NOT NULL, flags integer NOT NULL, data text NOT NULL);`);
  const models = {}, decks = {};
  for (const nt of S.NOTETYPES) models[nt.id] = { id: nt.id, name: nt.name, type: nt.cloze ? 1 : 0, flds: nt.fields.map((name, ord) => ({ name, ord })), tmpls: nt.templates.map((t, ord) => ({ name: t.name, ord, qfmt: t.q, afmt: t.a })) };
  for (const [id, parts] of S.DECKS) decks[id] = { id, name: parts.join('::') };
  db.prepare('INSERT INTO col VALUES (1, ?, 0, 0, 18, 0, 0, 0, ?, ?, ?, ?, ?)').run(S.CRT, '{}', legacy ? JSON.stringify(models) : '{}', legacy ? JSON.stringify(decks) : '{}', '{}', '{}');
  if (!legacy) {
    db.exec(`CREATE TABLE notetypes (id integer NOT NULL PRIMARY KEY, name text NOT NULL, mtime_secs integer NOT NULL, usn integer NOT NULL, config blob NOT NULL);
      CREATE TABLE fields (ntid integer NOT NULL, ord integer NOT NULL, name text NOT NULL, config blob NOT NULL, PRIMARY KEY (ntid, ord)) without rowid;
      CREATE TABLE templates (ntid integer NOT NULL, ord integer NOT NULL, name text NOT NULL, mtime_secs integer NOT NULL, usn integer NOT NULL, config blob NOT NULL, PRIMARY KEY (ntid, ord)) without rowid;
      CREATE TABLE decks (id integer PRIMARY KEY NOT NULL, name text NOT NULL, mtime_secs integer NOT NULL, usn integer NOT NULL, common blob NOT NULL, kind blob NOT NULL);
      CREATE TABLE tags (tag text NOT NULL PRIMARY KEY, usn integer NOT NULL, collapsed boolean NOT NULL, config blob NULL) without rowid;
      CREATE TABLE reals (id integer PRIMARY KEY, x real, y integer, z);`);
    for (const nt of S.NOTETYPES) {
      db.prepare('INSERT INTO notetypes VALUES (?, ?, 0, 0, ?)').run(nt.id, nt.name, Buffer.concat([nt.cloze ? pbInt(1, 1) : Buffer.alloc(0), pbStr(3, '.card{}')]));
      nt.fields.forEach((name, ord) => db.prepare('INSERT INTO fields VALUES (?, ?, ?, ?)').run(nt.id, ord, name, Buffer.from([0])));
      nt.templates.forEach((t, ord) => db.prepare('INSERT INTO templates VALUES (?, ?, ?, 0, 0, ?)').run(nt.id, ord, t.name, Buffer.concat([pbStr(1, t.q), pbStr(2, t.a)])));
    }
    for (const [id, parts] of S.DECKS) db.prepare('INSERT INTO decks VALUES (?, ?, 0, 0, ?, ?)').run(id, parts.join('\x1f'), Buffer.from([1]), Buffer.from([2]));
    for (let i = 0; i < S.TAGS; i++) db.prepare('INSERT INTO tags VALUES (?, ?, ?, ?)').run(...S.tagRow(i));
    const reals = db.prepare('INSERT INTO reals VALUES (?, ?, ?, ?)');
    reals.run(1, 3.25, -1, null); reals.run(2, -0.5, 0, 'text'); reals.run(3, 1e300, 1, Buffer.from([0, 255]));
    reals.run(4, 2.0, 127, 128); reals.run(5, null, -32768, 8388607); reals.run(6, 0.1, 2147483648, -140737488355328); reals.run(7, 0, 1795969671403, 9007199254740991);
  }
  const note = db.prepare('INSERT INTO notes VALUES (?, ?, ?, 0, 0, ?, ?, 0, 0, 0, ?)');
  const card = db.prepare('INSERT INTO cards VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?)');
  const notes = [...S.NOTES, ...Array.from({ length: S.FILLER }, (_, i) => S.fillerNote(i))];
  const cards = [...S.CARDS, ...Array.from({ length: S.FILLER }, (_, i) => S.fillerCard(i))];
  for (const [id, mid, tags, flds] of notes) note.run(id, 'g' + id, mid, tags, flds.join('\x1f'), '');
  for (const c of cards) card.run(c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9], c[10], c[11], c[12], '{}');
  db.close();
  return fs.readFileSync(file);
}

const out = name => path.join(__dirname, name);
// Current layout: zstd collection, protobuf media list, zstd media files, entries stored. A decoy
// collection.anki2 sits beside it, as in a real .colpkg: the reader must prefer the anki21b.
const modern = build(false);
const mediaList = Buffer.concat(S.MEDIA.map(([name, data]) => pbBytes(1, Buffer.concat([pbStr(1, name), pbInt(2, data.length)]))));
fs.writeFileSync(out('sample.colpkg'), zip([
  ['meta', Buffer.from([8, 3])],
  ['collection.anki21b', zlib.zstdCompressSync(modern)],
  ['collection.anki2', Buffer.from('SQLite format 3\0 this is the "please update Anki" stub')],
  ['media', zlib.zstdCompressSync(mediaList)],
  ...S.MEDIA.map(([, data], i) => [String(i), zlib.zstdCompressSync(data)]),
], false));
// Legacy layout: plain collection.anki2 with JSON models/decks, JSON media map, raw media, entries deflated.
const legacy = build(true);
fs.writeFileSync(out('sample-legacy.apkg'), zip([
  ['collection.anki2', legacy],
  ['media', Buffer.from(JSON.stringify(Object.fromEntries(S.MEDIA.map(([name], i) => [String(i), name]))))],
  ...S.MEDIA.map(([, data], i) => [String(i), data]),
], true));
for (const f of ['sample.colpkg', 'sample-legacy.apkg']) console.log(f, fs.statSync(out(f)).size, 'bytes');
