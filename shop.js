// The merch shop link, used on the website (nav + footer) and in Mission Control (ISR Merch tab).
// Change this ONE line when the new shop (Fourthwall) is live.
window.ISR_SHOP_URL = "https://ibizastardustradio.myspreadshop.net/";
document.querySelectorAll("a[data-shop]").forEach(a => { a.href = window.ISR_SHOP_URL; });
