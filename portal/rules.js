// House rules for what residents publish (Dragan 08.12.2026): no other radio stations or radio residencies, nothing negative
// about ISR, nothing sexual or insulting. Used by the resident page (resident/app.js cleanBio) and the community chat
// (portal/community.js). Returns a short German reason for ISR when the text breaks a rule, "" when it is fine.
// The rules themselves are never shown to the DJs.
export function ruleHit(text) {
  const raw = String(text || "");
  const isr = /(?:ibiza\s*)?stardust\s*(?:ibiza\s*)?radio|\bISR\b/i.test(raw);
  const t = raw.replace(/(?:ibiza\s*)?stardust\s*(?:ibiza\s*)?radio/gi, " ").replace(/\bISR\b/g, " ");
  // a named station ("Select Radio", "Radio Kosmos", "Voice FM", "98.7 FM") always; "radio stations" or "radio networks"
  // only when the sentence isn't about ISR. A plain "radio shows" or "radio audiences" stays.
  const named = t.match(/\b[A-Z][\w'&.-]*\s+(?:Radio|RADIO|FM|Fm)\b|\b(?:Radio|RADIO)\s+[A-Z][\w'&.-]*|\b\w+\.?fm\b|\b\w*radio\w*\.(?:com|net|org|it|de|es|fr|uk|co|fm|nl|be|ch|at)\b|\b\d{2,3}[.,]\d\s?(?:fm|mhz)\b|\bFM\b/);
  const plain = !isr && t.match(/\b(?:webradio|radiostations?|radio\s*stations?|radio\s*networks?)\b/i);
  const radio = named || plain;
  if (radio) return `Anderes Radio erwähnt? („${radio[0].trim()}“)`;
  // something negative about ISR itself (only when the text is about ISR)
  const neg = isr && raw.match(/\b(scam\w*|rip-?off|fake|worst|terrible|awful|horrible|sucks?|useless|waste of (?:money|time)|unprofessional|abzocke|betrug\w*|truffa|estafa|arnaque)\b/i);
  if (neg) return `Negativ über ISR? („${neg[0]}“)`;
  const bad = t.match(/\b(fuck\w*|shit\w*|bitch\w*|cunt\w*|dick|pussy|porn\w*|nude\w*|sex|nigg\w*|fag\w*|whore\w*|slut\w*|retard\w*|scheiss\w*|scheiß\w*|fick\w*|hure\w*|wichs\w*|puta\w*|mierda|cazzo|stronz\w*|merde|putain)\b/i);
  if (bad) return `Anstößiges Wort? („${bad[0]}“)`;
  return "";
}
