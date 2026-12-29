// Is a mix complete? Walks through all MP3 frames of the finished file (Dragan 29.12.2026: a show of 4 KB, an export that
// Logic had not finished, was only noticed days later). Same rules as scripts/audio_check.py, which checks again on the server.
const V1 = { 3: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], 2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] };
const V2 = { 3: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
V2[1] = V2[2];
const RATE = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
const PIECE = 8 * 1024 * 1024, TAIL = 4096; // no frame is longer than TAIL

function head(b, i) {
  if (i + 4 > b.length || b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) return null;
  const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, bi = b[i + 2] >> 4, si = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1;
  if (ver === 1 || layer === 0 || bi === 0 || bi === 15 || si === 3) return null; // layer bits: 3 = I, 2 = II, 1 = III
  const bps = (ver === 3 ? V1 : V2)[layer][bi] * 1000, rate = RATE[ver][si], short = layer === 1 && ver !== 3;
  return { kind: ver * 100 + layer * 10 + si, rate, samples: layer === 3 ? 384 : short ? 576 : 1152, v1: ver === 3, mono: (b[i + 3] >> 6) === 3,
    len: layer === 3 ? (Math.floor(12 * bps / rate) + pad) * 4 : Math.floor((short ? 72 : 144) * bps / rate) + pad };
}
// frames the file says it has (Xing/Info or VBRI header in the first frame), 0 = says nothing
function claimed(b, i, h) {
  const u32 = p => p + 4 <= b.length ? b[p] * 2 ** 24 + (b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]) : 0, name = p => String.fromCharCode(...b.slice(p, p + 4));
  const x = i + 4 + (h.v1 ? (h.mono ? 17 : 32) : (h.mono ? 9 : 17));
  if (/^(Xing|Info)$/.test(name(x))) return u32(x + 4) & 1 ? u32(x + 8) : 0;
  return name(i + 36) === "VBRI" ? u32(i + 50) : 0;
}
// { min: minutes of sound really in the file, claim: minutes its header promises (0 = unknown) }
export async function mp3Scan(f) {
  const t = new Uint8Array(await f.slice(0, 10).arrayBuffer());
  let pos = t[0] === 0x49 && t[1] === 0x44 && t[2] === 0x33 // "ID3" tag in front of the audio
    ? 10 + ((t[6] & 127) << 21 | (t[7] & 127) << 14 | (t[8] & 127) << 7 | (t[9] & 127)) + (t[5] & 16 ? 10 : 0) : 0;
  let kind = 0, secs = 0, claim = 0, first = true;
  while (pos < f.size) {
    const b = new Uint8Array(await f.slice(pos, pos + PIECE + TAIL).arrayBuffer()), end = pos + b.length >= f.size;
    const stop = end ? b.length : PIECE;
    let i = 0;
    while (i < stop) {
      const h = head(b, i);
      if (h && h.kind !== kind) { // start, or sync lost: the next frame must fit, otherwise it was a false match
        const n = head(b, i + h.len);
        if (!n || n.kind !== h.kind) { i++; kind = 0; continue; }
      }
      if (!h) { i++; kind = 0; continue; }
      if (i + h.len > b.length) { i = b.length; break; } // last frame cut off
      if (first) { first = false; claim = claimed(b, i, h) * h.samples / h.rate; }
      kind = h.kind; secs += h.samples / h.rate; i += h.len;
    }
    pos += i;
  }
  return { min: secs / 60, claim: claim / 60 };
}
// WAV and AIFF: how much of the sound its header promises is really there (1 = all, or unknown). The converter doesn't say so itself.
export async function present(f) {
  const v = new DataView(await f.slice(0, 1 << 20).arrayBuffer()), name = p => p + 4 <= v.byteLength ? String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3)) : "";
  const wav = name(0) === "RIFF" && name(8) === "WAVE";
  if (!wav && !(name(0) === "FORM" && /^AIF[FC]$/.test(name(8)))) return 1;
  for (let p = 12; p + 8 <= v.byteLength;) {
    const size = v.getUint32(p + 4, wav);
    if (name(p) === (wav ? "data" : "SSND")) return size && size < 0x7FFFF000 ? Math.min(1, (f.size - p - 8) / size) : 1; // 0 or the maximum: recorders that never fill it in
    p += 8 + size + size % 2;
  }
  return 1;
}
// A mix under 10 minutes is no show. One that ends early (its header promises clearly more) is only refused under 50 minutes,
// so a wrong header never stops a full show.
export const damaged = ({ min, claim }) => min < 10 || (claim > 0 && min < claim * 0.9 && min < 50);
export const DAMAGED = "This audio file is damaged or incomplete (only {min} min of music). Please export your mix again and choose the new file.";
