// Store-only ZIP writer with its own CRC-32. Legacy `crcT`, `crc`, `zip` (returns bytes instead of a Blob).

const crcT = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export const crc = (u: Uint8Array): number => {
  let c = -1;
  for (let i = 0; i < u.length; i++) c = crcT[(c ^ u[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
};

export type ZipEntry = [name: string, data: string | Uint8Array];

export function zip(files: ZipEntry[]): Uint8Array {
  const E = new TextEncoder(),
    ch: Uint8Array[] = [],
    cd: Uint8Array[] = [];
  let off = 0;
  const w32 = (a: number[], v: number) => a.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255),
    w16 = (a: number[], v: number) => a.push(v & 255, (v >>> 8) & 255);
  files.forEach(([n, t]) => {
    const nb = E.encode(n),
      d = typeof t === 'string' ? E.encode(t) : t,
      cr = crc(d),
      h: number[] = [];
    w32(h, 0x04034b50);
    [20, 0, 0, 0, 33].forEach((v) => w16(h, v));
    w32(h, cr);
    w32(h, d.length);
    w32(h, d.length);
    w16(h, nb.length);
    w16(h, 0);
    ch.push(new Uint8Array(h), nb, d);
    const c: number[] = [];
    w32(c, 0x02014b50);
    [20, 20, 0, 0, 0, 33].forEach((v) => w16(c, v));
    w32(c, cr);
    w32(c, d.length);
    w32(c, d.length);
    w16(c, nb.length);
    [0, 0, 0, 0].forEach((v) => w16(c, v));
    w32(c, 0);
    w32(c, off);
    cd.push(new Uint8Array(c), nb);
    off += h.length + nb.length + d.length;
  });
  const cs = cd.reduce((a, b) => a + b.length, 0),
    e: number[] = [];
  w32(e, 0x06054b50);
  w16(e, 0);
  w16(e, 0);
  w16(e, files.length);
  w16(e, files.length);
  w32(e, cs);
  w32(e, off);
  w16(e, 0);
  const parts = [...ch, ...cd, new Uint8Array(e)],
    out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
