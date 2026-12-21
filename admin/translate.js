// Admin tab "Community": the Claude API key for the chat translations (scripts/community_translate.py, Dragan 19.12.2026).
// Dragan wants no new secrets on GitHub, so the key is entered here and stored in Firestore adminsecrets/anthropic, which
// admins can write but nobody can read (firestore.rules); only the server's service account reads it. adminconfig/anthropic
// keeps only the last 4 characters and the date, so this page can show that a key is set.
import { db, fsM, $, esc, setMsg, niceError } from "../portal/fb.js";

const INFO = fsM.doc(db, "adminconfig", "anthropic");
const KEY = fsM.doc(db, "adminsecrets", "anthropic");

export function startTranslateKey(unsub) {
  unsub.push(fsM.onSnapshot(INFO, d => {
    const x = d.exists() ? d.data() : null;
    $("#trKeySet").open = !x?.last4;
    $("#trKeyState").innerHTML = x?.last4
      ? `Schlüssel gespeichert (endet auf <b>…${esc(x.last4)}</b>${x.t?.toDate ? ", " + esc(x.t.toDate().toLocaleDateString("de-DE", { timeZone: "Europe/Madrid" })) : ""}). Der Chat wird übersetzt.`
      : "Noch kein Schlüssel gespeichert: der Chat wird noch nicht übersetzt.";
  }, err => { $("#trKeyState").textContent = niceError(err); }));
}

$("#trKeyForm").addEventListener("submit", async e => {
  e.preventDefault();
  const key = $("#trKey").value.trim();
  if (!/^sk-ant-[\w-]{20,}$/.test(key)) return setMsg($("#trKeyMsg"), "Das ist kein Claude-API-Schlüssel (beginnt mit sk-ant-…).", "err");
  try {
    await fsM.setDoc(KEY, { key });
    await fsM.setDoc(INFO, { last4: key.slice(-4), t: fsM.serverTimestamp() });
    $("#trKey").value = "";
    setMsg($("#trKeyMsg"), "Gespeichert ✓ Übersetzungen kommen innerhalb von ein paar Minuten.", "ok");
  } catch (err) { setMsg($("#trKeyMsg"), niceError(err), "err"); }
});
