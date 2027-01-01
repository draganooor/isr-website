// Measurements from Printful's size guides (api.printful.com/products/{id}/sizes, 02.01.2027) for the size chart of the shop (merch.js).
// article: [kind, columns, {size: values in cm, [from, to] for a range}]; flat = the article lying flat, body = the person. Hoodies and
// sweatshirts without sleeves: Printful measures them from the neck there.
export const SIZES = {
  shirt: ["flat", ["Width", "Length"], {"XS": [41.9, 68.6], "S": [45.7, 71.1], "M": [50.8, 73.7], "L": [55.9, 76.2], "XL": [61, 78.7], "2XL": [66, 81.3], "3XL": [71.1, 83.8], "4XL": [76.2, 86.4]}],
  hoodie: ["flat", ["Width", "Length"], {"S": [50.8, 68.6], "M": [55.9, 71.1], "L": [61, 73.7], "XL": [66, 76.2], "2XL": [71.1, 78.7], "3XL": [76.2, 81.3], "4XL": [81.3, 83.8], "5XL": [86.4, 86.4]}],
  sweatshirt: ["flat", ["Width", "Length"], {"S": [50.8, 68.6], "M": [55.9, 71.1], "L": [61, 73.7], "XL": [66, 76.2], "2XL": [71.1, 78.7], "3XL": [76.2, 81.3], "4XL": [81.3, 83.8], "5XL": [86.4, 86.4]}],
  longsleeve: ["flat", ["Width", "Length", "Sleeve length"], {"XS": [41.9, 68.6, 63.5], "S": [45.7, 71.1, 65], "M": [50.8, 73.7, 66.5], "L": [55.9, 76.2, 68.3], "XL": [61, 78.7, 69.8], "2XL": [66, 81.3, 71.4]}],
  oversized: ["flat", ["Width", "Length", "Sleeve length"], {"S": [63, 73, 24], "M": [67, 75, 24.5], "L": [71, 77, 25], "XL": [76, 80, 25.5], "2XL": [81, 82.5, 26]}],
  polo: ["flat", ["Width", "Length", "Sleeve length"], {"S": [50, 70, 20], "M": [53, 72, 20], "L": [56, 74, 20], "XL": [59, 76, 20], "2XL": [62, 79, 20], "3XL": [66, 83, 20], "4XL": [70, 87, 21], "5XL": [74, 91, 22]}],
  tank: ["flat", ["Width", "Length"], {"XS": [40.6, 66], "S": [45.7, 68.6], "M": [50.8, 71.1], "L": [55.9, 73.7], "XL": [61, 76.2], "2XL": [66, 78.7]}],
  womentee: ["flat", ["Width", "Length", "Sleeve length"], {"S": [48, 59.5, 18.5], "M": [51, 61.5, 19], "L": [55, 63.5, 19.5], "XL": [60, 65.5, 20], "2XL": [65, 67.5, 21]}],
  croptop: ["flat", ["Width", "Length"], {"XS": [47.5, 44], "S": [50, 45], "M": [52.5, 46.5], "L": [55, 47.5], "XL": [57.5, 48.5], "2XL": [60, 49.5]}],
  crophoodie: ["flat", ["Width", "Length"], {"S": [55.9, 47.3], "M": [59.7, 49.2], "L": [64.8, 54.3], "XL": [69.8, 56.2]}],
  kidstee: ["flat", ["Width", "Length", "Sleeve length"], {"3–4": [33, 41.9, 11.4], "5–6": [35, 46, 12.4], "7–8": [37.1, 51.6, 14.5], "9–11": [40.9, 57.4, 16.5], "12–13": [43.9, 62.5, 18.5]}],
  kidshoodie: ["flat", ["Width", "Length"], {"XS": [40.6, 50.2], "S": [43.2, 54], "M": [45.7, 57.1], "L": [48.3, 61], "XL": [50.8, 64.8]}],
  baby: ["flat", ["Width", "Length"], {"3–6": [22, 42.5], "6–12": [24, 46], "12–18": [25.5, 50]}],
  trunks: ["body", ["Waist", "Hips"], {"2XS": [72, 90], "XS": [76, 94], "S": [80, 98], "M": [84, 102], "L": [92, 110], "XL": [100, 118], "2XL": [108, 126], "3XL": [116, 134], "4XL": [124, 142], "5XL": [132, 150], "6XL": [140, 158]}],
  beanie: ["body", ["Head size"], {"S": [[53, 56]], "M": [[56, 59]], "L": [[59.3, 62]]}],
  socks: ["shoe", ["EU", "UK", "US ♂", "US ♀"], {"M": ["38–41", "5–7.5", "6–8.5", "7–9.5"], "L": ["42–45", "8–10.5", "9–11.5", "10–12.5"], "XL": ["46–49", "11–13.5", "12–14.5", "13–16"]}],
};
