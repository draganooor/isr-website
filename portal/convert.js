// Converts any audio file to MP3, constant 192 kbps, inside the browser (ffmpeg.wasm).
// The wrapper lives in ./ffmpeg (MIT, @ffmpeg/ffmpeg 0.12.15); the 31 MB core comes from jsDelivr once and is then cached.
const CORE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm/";

export async function toMp3(file, { onStage = () => {}, onProgress = () => {}, signal } = {}) {
  const { FFmpeg } = await import("./ffmpeg/index.js");
  const ff = new FFmpeg();
  signal?.addEventListener("abort", () => ff.terminate());
  try {
    onStage("load");
    await ff.load({ coreURL: CORE + "ffmpeg-core.js", wasmURL: CORE + "ffmpeg-core.wasm" });
    ff.on("progress", ({ progress }) => onProgress(Math.min(1, Math.max(0, progress || 0))));
    onStage("convert");
    await ff.createDir("/in");
    await ff.mount("WORKERFS", { files: [file] }, "/in"); // reads the file in pieces instead of copying it into memory
    const code = await ff.exec(["-i", "/in/" + file.name, "-vn", "-map_metadata", "-1", "-ar", "44100", "-ac", "2",
      "-c:a", "libmp3lame", "-b:a", "192k", "out.mp3"]);
    if (code !== 0) throw new Error("convert-failed");
    const data = await ff.readFile("out.mp3");
    return new File([data], file.name.replace(/\.[^.]+$/, "") + ".mp3", { type: "audio/mpeg" });
  } finally {
    ff.terminate();
  }
}
