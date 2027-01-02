// Names of the articles, colours and sizes of the mini shop, for the shop (merch.js) and its emails (portal/merch-mail.js).
import { colorOf } from "./merch-art.js?v=14";

export function names(t) {
  const label = k => ({ sticker: t("Stickers (pack of 10)"), mug: t("Mug"), cap: t("Cap"), shirt: t("T-shirt"), hoodie: t("Hoodie"), tote: t("Tote bag"), bucket: t("Bucket hat"), case: t("Phone case"),
    sweatshirt: t("Sweatshirt"), longsleeve: t("Long-sleeve shirt"), oversized: t("Oversized T-shirt"), polo: t("Polo shirt"), tank: t("Tank top"), womentee: t("Women's T-shirt"), croptop: t("Crop top"), crophoodie: t("Cropped hoodie"),
    trunks: t("Swim shorts"), socks: t("Socks"), kidstee: t("Kids' T-shirt"), kidshoodie: t("Kids' hoodie"), baby: t("Baby bodysuit"), trucker: t("Trucker cap"), beanie: t("Beanie"), bandana: t("Bandana"),
    backpack: t("Backpack"), duffle: t("Duffle bag"), drawstring: t("Drawstring bag"), fanny: t("Belt bag"), enamel: t("Enamel mug"), travel: t("Travel mug"), bottle: t("Water bottle"), tumbler: t("Tumbler"),
    wine: t("Wine tumbler"), pint: t("Beer glass"), coaster: t("Coaster"), poster: t("Poster"), framed: t("Framed poster"), canvas: t("Canvas print"), pillow: t("Cushion"), blanket: t("Blanket"), towel: t("Beach towel"),
    flag: t("Flag"), apron: t("Apron"), bowl: t("Pet bowl"), airpods: t("AirPods case"), laptop: t("Laptop sleeve"), mousepad: t("Mouse pad"), notebook: t("Notebook") })[k] || k;
  const colorName = c => ({ black: t("Black"), white: t("White"), navy: t("Navy"), darkgrey: t("Dark grey"), grey: t("Light grey"), red: t("Red"), natural: t("Natural"), oak: t("Oak") })[c] || colorOf(c)[0]; // Printful's own names for all other colours
  const sizeName = (k, s) => k === "kidstee" ? t("{n} years", { n: s }) : k === "baby" ? t("{n} months", { n: s }) : s.replace("Samsung ", "");
  const what = i => [label(i.p), colorName(i.color), i.size && sizeName(i.p, i.size), i.logo && t("Logo only")].filter(Boolean).join(" · ");
  return { label, colorName, sizeName, what };
}
