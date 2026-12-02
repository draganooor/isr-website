// Audio checks shared by the upload forms: reads the MP3 header to see if a file is already MP3 at 192 kbps.
export async function mp3Info(f) {
  const head = new Uint8Array(await f.slice(0, 10).arrayBuffer());
  let start = 0;
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) // "ID3" tag in front of the audio
    start = 10 + ((head[6] & 127) << 21 | (head[7] & 127) << 14 | (head[8] & 127) << 7 | (head[9] & 127)) + (head[5] & 16 ? 10 : 0);
  const b = new Uint8Array(await f.slice(start, start + 262144).arrayBuffer());
  const V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const RATE = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  const frame = i => {
    if (i + 4 > b.length || b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) return null;
    const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, bi = b[i + 2] >> 4, si = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1;
    if (ver === 1 || layer !== 1 || bi === 0 || bi === 15 || si === 3) return null; // layer bits 01 = Layer III
    const kbps = (ver === 3 ? V1 : V2)[bi], rate = RATE[ver][si];
    return { ver, kbps, mono: (b[i + 3] >> 6) === 3, len: Math.floor((ver === 3 ? 144 : 72) * kbps * 1000 / rate) + pad };
  };
  for (let i = 0; i < b.length - 4; i++) {
    const h = frame(i);
    if (!h || !frame(i + h.len)) continue; // the next frame must follow, otherwise it was a false match
    const side = h.ver === 3 ? (h.mono ? 17 : 32) : (h.mono ? 9 : 17);
    const tag = String.fromCharCode(...b.slice(i + 4 + side, i + 8 + side));
    const vbr = tag === "Xing" || String.fromCharCode(...b.slice(i + 36, i + 40)) === "VBRI";
    return { kbps: h.kbps, vbr };
  }
  return null;
}
// "" = ready MP3 192 kbps, "convert" = will be turned into one in the browser, otherwise an error text
export async function checkAudio(f) {
  if (f.size > 1.6e9) return "This file is bigger than 1.5 GB. Please upload a mix of about 60 minutes.";
  const info = /\.mp3$/i.test(f.name) ? await mp3Info(f).catch(() => null) : null;
  if (info && !info.vbr && info.kbps === 192) return f.size > 3e8 ? "This mix is too long. Please upload about 60 minutes." : "";
  if (info || /\.(wav|aiff?|flac|m4a|aac|ogg|alac)$/i.test(f.name) || /^audio\//.test(f.type)) return "convert";
  return "Please choose an audio file (MP3, WAV, AIFF, FLAC or M4A).";
}
