// Upload of big files (guest mixes) to Firebase Storage without the SDK's uploader, which crawled in Safari.
// Google's resumable protocol with fixed 8 MB pieces: each piece is read into memory first (Safari is slow
// when it has to stream a big File from disk), sent with live progress, and retried if it stalls or fails.
const CHUNK = 8 * 1024 * 1024, STALL = 45000, TRIES = 6;

function req(method, url, headers, body, onProgress, signal) {
  return new Promise((ok, fail) => {
    const x = new XMLHttpRequest();
    let last = Date.now(), timer;
    const done = () => { clearInterval(timer); signal?.removeEventListener("abort", stop); };
    const stop = () => x.abort();
    signal?.addEventListener("abort", stop);
    x.open(method, url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = e => { last = Date.now(); onProgress?.(e.loaded); };
    timer = setInterval(() => { if (Date.now() - last > STALL) { x.abort(); x.stalled = true; } }, 2000);
    x.onload = () => { done(); ok(x); };
    x.onerror = () => { done(); fail(Object.assign(new Error("network"), { code: "auth/network-request-failed", retry: true })); };
    x.onabort = () => { done(); fail(x.stalled ? Object.assign(new Error("stalled"), { code: "auth/network-request-failed", retry: true }) : Object.assign(new Error("cancelled"), { code: "storage/canceled" })); };
    x.send(body);
  });
}
const httpErr = x => Object.assign(new Error(`upload ${x.status}`), {
  code: x.status === 401 || x.status === 403 ? "storage/unauthorized" : "storage/unknown", retry: x.status >= 500 || x.status === 408 || x.status === 429
});
const wait = ms => new Promise(r => setTimeout(r, ms));

// bucket, path, file, getToken() → Promise; onProgress(bytesSent, total); signal: AbortSignal
export async function bigUpload({ bucket, path, file, type, getToken, onProgress, signal }) {
  const total = file.size;
  const base = `https://firebasestorage.googleapis.com/v0/b/${bucket}/o?name=${encodeURIComponent(path)}`;
  const auth = async () => ({ Authorization: "Bearer " + await getToken() });
  const start = await req("POST", base, {
    ...await auth(), "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start",
    "X-Goog-Upload-Header-Content-Length": String(total), "X-Goog-Upload-Header-Content-Type": type, "Content-Type": "application/json; charset=utf-8"
  }, JSON.stringify({ name: path, contentType: type }), null, signal);
  if (start.status !== 200) throw httpErr(start);
  const url = start.getResponseHeader("X-Goog-Upload-URL");
  if (!url) throw new Error("no upload url");
  let offset = 0, tries = 0;
  while (true) {
    const end = Math.min(offset + CHUNK, total), last = end === total;
    try {
      const body = await file.slice(offset, end).arrayBuffer();
      const x = await req("POST", url, {
        ...await auth(), "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": last ? "upload, finalize" : "upload",
        "X-Goog-Upload-Offset": String(offset)
      }, body, n => onProgress?.(offset + n, total), signal);
      if (x.status !== 200) throw httpErr(x);
      offset = end; tries = 0; onProgress?.(offset, total);
      if (last) return;
    } catch (err) {
      if (!err.retry || ++tries > TRIES) throw err;
      await wait(Math.min(2000 * 2 ** tries, 30000));
      // ask the server how much really arrived, then carry on from there
      const q = await req("POST", url, { ...await auth(), "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "query" }, null, null, signal).catch(() => null);
      if (q?.status === 200) {
        if (q.getResponseHeader("X-Goog-Upload-Status") === "final") return;
        const got = +q.getResponseHeader("X-Goog-Upload-Size-Received");
        if (Number.isFinite(got)) offset = got;
      }
    }
  }
}
