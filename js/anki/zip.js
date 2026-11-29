// @ts-check
// ── ZIP READER ──
// Just enough of the format to open an Anki package (.apkg / .colpkg): find
// the central directory, list the entries, hand back one entry's bytes.
// Entries are either stored (how Anki writes its already-compressed files)
// or deflated (how older exports and re-zipped files come), which the
// browser inflates natively. No Zip64, no encryption: neither occurs here.

/** @typedef {{ name: string, method: number, compressedSize: number, size: number, offset: number }} ZipEntry */

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** @param {Uint8Array} bytes @returns {ZipEntry[]} */
export function zipEntries(bytes) {
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 65535; i--) {
    if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip file: no end-of-directory record');
  const count = u16(bytes, eocd + 10);
  let p = u32(bytes, eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new Error('Zip64 archives are not supported');
  const dec = new TextDecoder();
  /** @type {ZipEntry[]} */
  const out = [];
  for (let n = 0; n < count; n++) {
    if (u32(bytes, p) !== 0x02014b50) throw new Error('Corrupt zip directory');
    const nameLen = u16(bytes, p + 28), extraLen = u16(bytes, p + 30), commentLen = u16(bytes, p + 32);
    out.push({
      name: dec.decode(bytes.subarray(p + 46, p + 46 + nameLen)),
      method: u16(bytes, p + 10), compressedSize: u32(bytes, p + 20), size: u32(bytes, p + 24), offset: u32(bytes, p + 42),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** @param {Uint8Array} bytes @param {ZipEntry} entry @returns {Promise<Uint8Array>} */
export async function zipRead(bytes, entry) {
  const o = entry.offset;
  if (u32(bytes, o) !== 0x04034b50) throw new Error(`Corrupt zip entry: ${entry.name}`);
  const start = o + 30 + u16(bytes, o + 26) + u16(bytes, o + 28);
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return data;
  if (entry.method !== 8) throw new Error(`Unsupported zip compression (${entry.method}) in ${entry.name}`);
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot inflate zip entries');
  const stream = new Blob([/** @type {any} */ (data)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
