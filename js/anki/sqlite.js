// @ts-check
// ── SQLITE READER (read-only, tables only) ──
// An Anki collection is one SQLite file. Reading it in the browser with the
// real engine would mean shipping about a megabyte of WebAssembly; all the
// importer needs is "give me every row of this table", which is a few
// hundred lines over the documented file format
// (https://www.sqlite.org/fileformat2.html):
//   - ordinary tables (a table b-tree keyed by rowid),
//   - WITHOUT ROWID tables (an index b-tree whose record is the row),
//   - records with every serial type, and payloads that spill onto
//     overflow pages.
// No queries, no indexes, no writes. tests/anki.test.js checks it against
// node:sqlite on a database built for the purpose.

const ZERO_COLS = /^(primary\s+key|unique|check|foreign\s+key|constraint)\b/i;

/** Read a big-endian varint (1-9 bytes). @returns {[number, number]} value, next offset */
function varint(b, o) {
  let v = 0;
  for (let i = 0; i < 8; i++) {
    const c = b[o + i];
    v = v * 128 + (c & 0x7f);
    if (!(c & 0x80)) return [v, o + i + 1];
  }
  return [v * 256 + b[o + 8], o + 9];
}

/** Signed big-endian integer of n bytes (n up to 8; exact below 2^53). */
function intBE(b, o, n) {
  let v = b[o] & 0x80 ? -1 : 0;
  for (let i = 0; i < n; i++) v = v * 256 + b[o + i];
  return v;
}

/**
 * Column names, the rowid-alias column and the primary key, from CREATE TABLE.
 * @param {string} sql
 */
export function parseCreateTable(sql) {
  const src = String(sql).replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
  const open = src.indexOf('(');
  let depth = 0, close = -1;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')' && --depth === 0) { close = i; break; }
  }
  const body = src.slice(open + 1, close);
  const withoutRowid = /without\s+rowid/i.test(src.slice(close + 1));
  const parts = [];
  depth = 0;
  let cur = '';
  for (const ch of body) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  const name = s => s.replace(/^["'`[]|["'`\]]$/g, '');
  /** @type {string[]} */ const columns = [];
  /** @type {string[]} */ let pk = [];
  let rowidAlias = -1;
  for (const part of parts) {
    if (ZERO_COLS.test(part)) {
      const m = /^primary\s+key\s*\(([^)]*)\)/i.exec(part);
      if (m) pk = m[1].split(',').map(s => name(s.trim().split(/\s+/)[0]));
      continue;
    }
    const col = name(part.split(/\s+/)[0]);
    columns.push(col);
    if (/\bprimary\s+key\b/i.test(part)) {
      pk = [col];
      if (!withoutRowid && /^\S+\s+integer\b/i.test(part)) rowidAlias = columns.length - 1;
    }
  }
  return { columns, pk, rowidAlias, withoutRowid };
}

/**
 * @param {Uint8Array} bytes the whole database file
 * @returns {{ tables: string[], has: (name: string) => boolean, rows: (name: string) => Record<string, any>[] }}
 */
export function openSqlite(bytes) {
  const head = new TextDecoder().decode(bytes.subarray(0, 15));
  if (head !== 'SQLite format 3') throw new Error('Not a SQLite database');
  let pageSize = (bytes[16] << 8) | bytes[17];
  if (pageSize === 1) pageSize = 65536;
  const usable = pageSize - bytes[20];
  const enc = (bytes[56] << 24) | (bytes[57] << 16) | (bytes[58] << 8) | bytes[59];
  if (enc !== 1) throw new Error('Only UTF-8 databases are supported');
  const text = new TextDecoder('utf-8');
  const u32 = o => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  const pageStart = n => (n - 1) * pageSize;

  /** The full payload of a cell: the local part plus any overflow chain. */
  function payload(o, size, isIndex) {
    const X = isIndex ? Math.floor((usable - 12) * 64 / 255) - 23 : usable - 35;
    if (size <= X) return bytes.subarray(o, o + size);
    const M = Math.floor((usable - 12) * 32 / 255) - 23;
    const K = M + ((size - M) % (usable - 4));
    const local = K <= X ? K : M;
    const out = new Uint8Array(size);
    out.set(bytes.subarray(o, o + local));
    let got = local, next = u32(o + local), guard = 0;
    while (next && got < size && guard++ < 1e6) {
      const p = pageStart(next);
      const n = Math.min(usable - 4, size - got);
      out.set(bytes.subarray(p + 4, p + 4 + n), got);
      got += n;
      next = u32(p);
    }
    return out;
  }

  /** Decode one record into its values. */
  function record(buf) {
    let [hdr, p] = varint(buf, 0);
    const types = [];
    while (p < hdr) { const [t, n] = varint(buf, p); types.push(t); p = n; }
    let o = hdr;
    return types.map(t => {
      if (t === 0) return null;
      if (t >= 1 && t <= 6) { const n = [0, 1, 2, 3, 4, 6, 8][t]; const v = intBE(buf, o, n); o += n; return v; }
      if (t === 7) { const v = new DataView(buf.buffer, buf.byteOffset + o, 8).getFloat64(0); o += 8; return v; }
      if (t === 8) return 0;
      if (t === 9) return 1;
      const n = (t - (t & 1 ? 13 : 12)) / 2;
      const slice = buf.subarray(o, o + n);
      o += n;
      return t & 1 ? text.decode(slice) : slice.slice();
    });
  }

  /** Walk a b-tree from its root page; calls back with (rowid|null, values). */
  function walk(root, isIndex, visit) {
    const stack = [root];
    let guard = 0;
    while (stack.length && guard++ < 1e6) {
      const page = /** @type {number} */ (stack.pop());
      const base = pageStart(page);
      const h = base + (page === 1 ? 100 : 0);
      const type = bytes[h];
      const cells = (bytes[h + 3] << 8) | bytes[h + 4];
      const interior = type === 5 || type === 2;
      const ptrs = h + (interior ? 12 : 8);
      /** @type {number[]} */ const children = [];
      for (let i = 0; i < cells; i++) {
        let c = base + ((bytes[ptrs + i * 2] << 8) | bytes[ptrs + i * 2 + 1]);
        if (type === 13) {            // table leaf: payload size, rowid, payload
          const [size, a] = varint(bytes, c);
          const [rowid, b] = varint(bytes, a);
          visit(rowid, record(payload(b, size, false)));
        } else if (type === 5) {      // table interior: left child, key
          children.push(u32(c));
        } else if (type === 10) {     // index leaf: payload size, payload
          const [size, a] = varint(bytes, c);
          visit(null, record(payload(a, size, true)));
        } else if (type === 2) {      // index interior: left child, payload size, payload (a row too)
          children.push(u32(c));
          const [size, a] = varint(bytes, c + 4);
          visit(null, record(payload(a, size, true)));
        } else throw new Error(`Unexpected b-tree page type ${type} on page ${page}`);
      }
      if (interior) children.push(u32(h + 8));
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
  }

  // sqlite_master: type, name, tbl_name, rootpage, sql
  /** @type {Map<string, { root: number, sql: string }>} */
  const master = new Map();
  walk(1, false, (_rowid, v) => { if (v[0] === 'table' && typeof v[1] === 'string') master.set(v[1], { root: v[3], sql: v[4] || '' }); });

  return {
    tables: [...master.keys()],
    has: name => master.has(name),
    rows(name) {
      const t = master.get(name);
      if (!t) return [];
      const def = parseCreateTable(t.sql);
      /** @type {Record<string, any>[]} */
      const out = [];
      // WITHOUT ROWID: the record holds the primary-key columns first, then the rest in declared order.
      const order = def.withoutRowid ? [...def.pk, ...def.columns.filter(c => !def.pk.includes(c))] : def.columns;
      walk(t.root, def.withoutRowid, (rowid, values) => {
        /** @type {Record<string, any>} */
        const row = {};
        order.forEach((col, i) => { row[col] = i < values.length ? values[i] : null; });
        if (def.rowidAlias >= 0) row[def.columns[def.rowidAlias]] = rowid;
        out.push(row);
      });
      return out;
    },
  };
}
