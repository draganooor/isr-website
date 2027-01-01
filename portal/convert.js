// Converts any audio file to MP3, constant 192 kbps, inside the browser (ffmpeg.wasm).
// The wrapper lives in ./ffmpeg (MIT, @ffmpeg/ffmpeg 0.12.15); the 31 MB core comes from jsDelivr once and is then cached.
const CORE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm/";

// guest.ibizastardustradio.com loads this module from the main site, and browsers start workers only from the page's own
// address: there the worker comes from a small blob that imports the real one (same idea as the HEIC worker in photojpeg.js)
function workerAt() {
  const url = new URL("./ffmpeg/worker.js", import.meta.url);
  if (url.origin === location.origin) return {};
  return { classWorkerURL: URL.createObjectURL(new Blob([`import ${JSON.stringify(url.href)};`], { type: "text/javascript" })) };
}

export async function toMp3(file, { onStage = () => {}, onProgress = () => {}, signal } = {}) {
  const { FFmpeg } = await import("./ffmpeg/index.js");
  const ff = new FFmpeg();
  signal?.addEventListener("abort", () => ff.terminate());
  try {
    onStage("load");
    await ff.load({ coreURL: CORE + "ffmpeg-core.js", wasmURL: CORE + "ffmpeg-core.wasm", ...workerAt() });
    ff.on("progress", ({ progress }) => onProgress(Math.min(1, Math.max(0, progress || 0))));
    let claim = 0; // minutes the original says it has: when much less comes out, it was cut off (mp3scan.js)
    ff.on("log", ({ message }) => { const d = !claim && /Duration: (\d+):(\d+):([\d.]+)/.exec(message || ""); if (d) claim = d[1] * 60 + +d[2] + d[3] / 60; });
    onStage("convert");
    await ff.createDir("/in");
    await ff.mount("WORKERFS", { files: [file] }, "/in"); // reads the file in pieces instead of copying it into memory
    const code = await ff.exec(["-i", "/in/" + file.name, "-vn", "-map_metadata", "-1", "-ar", "44100", "-ac", "2",
      "-c:a", "libmp3lame", "-b:a", "192k", "out.mp3"]);
    if (code !== 0) throw new Error("convert-failed");
    const data = await ff.readFile("out.mp3");
    return Object.assign(new File([data], file.name.replace(/\.[^.]+$/, "") + ".mp3", { type: "audio/mpeg" }), { claim });
  } finally {
    ff.terminate();
  }
}

// Release tracks for the daily rotation: MP3, constant 192 kbps (the station's format), with title, artist and the
// square cover written into the file (ID3), so Radio King shows them as soon as the file is uploaded there.
// copy: the file is already MP3 192 kbps constant, so the sound is kept as it is and only the tags are added.
export async function toTrack(file, { title, artist, cover, copy = false, onProgress = () => {}, signal } = {}) {
  const { FFmpeg } = await import("./ffmpeg/index.js");
  const ff = new FFmpeg();
  signal?.addEventListener("abort", () => ff.terminate());
  try {
    await ff.load({ coreURL: CORE + "ffmpeg-core.js", wasmURL: CORE + "ffmpeg-core.wasm" });
    ff.on("progress", ({ progress }) => onProgress(Math.min(1, Math.max(0, progress || 0))));
    await ff.createDir("/in");
    await ff.mount("WORKERFS", { files: [file] }, "/in");
    const args = ["-i", "/in/" + file.name];
    if (cover) { await ff.writeFile("cover.jpg", new Uint8Array(await cover.arrayBuffer())); args.push("-i", "cover.jpg"); }
    args.push("-map", "0:a:0", ...(cover ? ["-map", "1:0", "-c:v", "copy", "-disposition:v", "attached_pic", "-metadata:s:v", "title=Album cover", "-metadata:s:v", "comment=Cover (front)"] : []),
      "-map_metadata", "-1", ...(copy ? ["-c:a", "copy"] : ["-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "192k"]),
      "-id3v2_version", "3", "-metadata", "title=" + title, "-metadata", "artist=" + artist, "-metadata", "album=Ibiza Stardust Radio", "out.mp3");
    const code = await ff.exec(args);
    if (code !== 0) throw new Error("convert-failed");
    const data = await ff.readFile("out.mp3");
    const base = `${artist} - ${title}`.normalize("NFKD").replace(/[^\w .()&-]+/g, "").replace(/\s+/g, " ").trim().slice(0, 100) || "track";
    return new File([data], base + ".mp3", { type: "audio/mpeg" });
  } finally {
    ff.terminate();
  }
}
