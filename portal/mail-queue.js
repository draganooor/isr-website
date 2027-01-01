// Admin page: put a mail to a DJ into the queue ("Trigger Email" extension), in the language the DJ picked in Mission Control
// (access/{uid}.lang), else English, together with its web version (portal/mails.js).
import { makeMail } from "./mails.js?v=16";
const KEEP_DAYS = 365;

export async function queueMail(db, fsM, kind, args, { to, ...head }) {
  let lang = "en";
  try {
    const q = await fsM.getDocs(fsM.query(fsM.collection(db, "access"), fsM.where("email", "==", String(to).trim().toLowerCase())));
    lang = q.docs.map(d => d.data().lang).find(Boolean) || "en";
  } catch (e) {}
  const { web, ...message } = await makeMail(kind, { ...args, lang });
  await fsM.setDoc(fsM.doc(db, "mailweb", web.id), { kind: web.kind, args: web.args, until: new Date(Date.now() + KEEP_DAYS * 864e5) });
  await fsM.addDoc(fsM.collection(db, "mail"), { ...head, to, message, t: fsM.serverTimestamp() });
}
