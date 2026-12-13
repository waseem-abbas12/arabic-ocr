# Free Arabic OCR (browser-only, zero server cost)

Yeh ek static website hai: Arabic image se text nikalta hai, sab kuch user ke browser mein. Koi server, database ya API nahi, is liye running cost lagbhag zero (sirf hosting, jo Cloudflare Pages/Vercel par free hai).

## Chalane / deploy karne ka tareeqa
- Local test: `cd site && python3 -m http.server 8123` phir http://localhost:8123 kholein.
- Deploy: `site/` folder ko Cloudflare Pages (Direct Upload) ya Vercel par upload karein. Build step nahi hai.
- Sab files same domain se load hoti hain (OCR engine aur language data bhi), koi third-party CDN nahi.

## Config (`site/assets/config.js`)
- `FREE_PER_DAY`: free images rozana (abhi 5). Yeh limit browser mein hai, yaani koi chahe to localStorage saaf kar ke bypass kar sakta hai. Asli limit ke liye server/login chahiye.
- `PRO_URL`: abhi `mailto:waseem@waseemabbas.online` waitlist. Pro features (unlimited, PDF, batch) abhi bane nahi, is liye page par sirf "waitlist" likha hai, bechne ka wada nahi.

## Pipeline (kya kuch banaya)
1. Image ko gray karna, roshni/saaye barabar karna (background flatten), halka denoise, contrast stretch.
2. Tirchi image seedhi karna (deskew, har skew test image par -2 degree sahi pakda).
3. Sauvola binarisation se lines alag karna (Tesseract ki apni line-detection Amiri jaise fonts mein lines tor deti thi).
4. Har line par OCR (Tesseract LSTM, Arabic + English models, PSM 7).
5. Accurate mode mein 3 variants chala kar jis ka confidence zyada ho woh chunna.
6. Hyphen wali tareekhon ka ulta order theek karna (2026-03-18).

## Accuracy (CER = character error rate, kam behtar)
Sab numbers synthetic test images par hain (fonts se render ki hui, saaf, shor wali, tirchi, photo-jaisi, kam contrast). Asli phone photos par farq ho sakta hai.

| Test | Kya | CER |
|---|---|---|
| Baseline | Tesseract seedha (raw image) | 16.5% |
| Tuning set, final app (browser) | 54 images, bina Arabic-Indic digits | 2.0% |
| Tuning set, final app (browser) | 60 images, Arabic-Indic digits wala text shamil | 4.9% |
| Western digits wala set | 16 images | 5.0% |
| Holdout (naye alfaz/fonts, tuning mein kabhi nahi aaye) | 30 images, Accurate mode | 1.9% (median 0%) |
| Holdout | Fast mode | 5.4% |

Speed: Accurate ~0.6 sec/image, Fast ~0.3 sec/image (headless Chrome, chhoti images; badi page ya phone par zyada lag sakta hai).

## Jo abhi kamzor hai (sach)
- **Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩)**: model unhein theek pehchanta hi nahi (whitelist laga kar bhi nahi). Western digits (0-9) theek hain. Is par ek chhota digit-classifier alag se banana agla kaam hai.
- Bohat chhota text (18px) calligraphic font (Amiri) mein photo condition par ghalti zyada.
- Handwriting aur Urdu Nastaliq supported nahi.
- Testing sirf synthetic images par hui: asli phones ki perspective/curvature wali photos par check nahi hua.

## Paisa (recurring) ke liye agla kaam
1. Domain lagayen, `canonical`, `sitemap.xml`, Google Search Console submit karein.
2. Isi design par alag landing pages: "image to Arabic text", "Arabic PDF OCR", "Arabic OCR for invoices" (har page par asli kaam karne wala tool aur alag content, copy-paste nahi).
3. Pro features banayein (unlimited, PDF, batch) aur payment (Paddle/Gumroad; Pakistan par availability sign-up par verify karein) aur license check ke liye chhota backend.
4. Urdu/InPage tools ka alag section.

## Licenses
Tesseract, tesseract.js aur language data Apache-2.0 hain.

## Benchmark scripts
`bench/` mein test images banane aur accuracy naapne ke scripts hain (Python 3, OpenCV, Playwright). Model/test images shamil nahi, scripts se dobara ban jate hain.
