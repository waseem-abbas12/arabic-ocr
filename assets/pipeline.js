/* Arabic OCR pipeline: image clean-up + line segmentation + per-line OCR + confidence ensemble.
   Everything runs in the browser. Pure functions on {data:Uint8Array,w,h} grayscale images. */
(function (root) {
  'use strict';

  // ---------- canvas helpers ----------
  function imageToGray(source, maxSide) {
    var sw = source.naturalWidth || source.width, sh = source.naturalHeight || source.height;
    var f = Math.min(1, maxSide / Math.max(sw, sh));
    var w = Math.max(1, Math.round(sw * f)), h = Math.max(1, Math.round(sh * f));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, w, h);
    return canvasToGray(c);
  }
  function canvasToGray(c) {
    var w = c.width, h = c.height;
    var d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    var g = new Uint8Array(w * h);
    for (var i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 299 + d[j + 1] * 587 + d[j + 2] * 114 + 500) / 1000 | 0;
    return { data: g, w: w, h: h };
  }
  function grayToCanvas(img) {
    var c = document.createElement('canvas'); c.width = img.w; c.height = img.h;
    var ctx = c.getContext('2d'); var id = ctx.createImageData(img.w, img.h); var d = id.data, g = img.data;
    for (var i = 0, j = 0; i < g.length; i++, j += 4) { d[j] = d[j + 1] = d[j + 2] = g[i]; d[j + 3] = 255; }
    ctx.putImageData(id, 0, 0); return c;
  }
  function rescale(img, f) {
    if (Math.abs(f - 1) < 1e-3) return img;
    var src = grayToCanvas(img);
    var w = Math.max(1, Math.round(img.w * f)), h = Math.max(1, Math.round(img.h * f));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d', { willReadFrequently: true }); ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h); return canvasToGray(c);
  }
  function padCanvas(img, n) {
    var c = document.createElement('canvas'); c.width = img.w + 2 * n; c.height = img.h + 2 * n;
    var ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(grayToCanvas(img), n, n); return c;
  }

  // ---------- filters ----------
  function slide(a, n, r, isMax, out, dq) {
    var head = 0, tail = 0, next = 0;
    for (var i = 0; i < n; i++) {
      var hi = Math.min(n - 1, i + r);
      while (next <= hi) {
        var v = a[next];
        while (tail > head && (isMax ? a[dq[tail - 1]] <= v : a[dq[tail - 1]] >= v)) tail--;
        dq[tail++] = next; next++;
      }
      while (dq[head] < i - r) head++;
      out[i] = a[dq[head]];
    }
  }
  function morph(img, k, isMax) {
    var w = img.w, h = img.h, r = (k - 1) >> 1, src = img.data;
    var tmp = new Uint8Array(w * h), out = new Uint8Array(w * h), dq = new Int32Array(Math.max(w, h) + 2);
    var row = new Uint8Array(w), rowo = new Uint8Array(w);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) row[x] = src[y * w + x];
      slide(row, w, r, isMax, rowo, dq);
      for (x = 0; x < w; x++) tmp[y * w + x] = rowo[x];
    }
    var col = new Uint8Array(h), colo = new Uint8Array(h);
    for (x = 0; x < w; x++) {
      for (y = 0; y < h; y++) col[y] = tmp[y * w + x];
      slide(col, h, r, isMax, colo, dq);
      for (y = 0; y < h; y++) out[y * w + x] = colo[y];
    }
    return { data: out, w: w, h: h };
  }
  function boxBlur(img, k) {
    var w = img.w, h = img.h, r = (k - 1) >> 1, a = img.data;
    var tmp = new Float32Array(w * h), out = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) {
      var s = 0, base = y * w;
      for (var x = -r; x <= r; x++) s += a[base + Math.min(w - 1, Math.max(0, x))];
      for (x = 0; x < w; x++) {
        tmp[base + x] = s / k;
        s += a[base + Math.min(w - 1, x + r + 1)] - a[base + Math.max(0, x - r)];
      }
    }
    for (var x2 = 0; x2 < w; x2++) {
      var s2 = 0;
      for (var y2 = -r; y2 <= r; y2++) s2 += tmp[Math.min(h - 1, Math.max(0, y2)) * w + x2];
      for (y2 = 0; y2 < h; y2++) {
        out[y2 * w + x2] = Math.round(s2 / k);
        s2 += tmp[Math.min(h - 1, y2 + r + 1) * w + x2] - tmp[Math.max(0, y2 - r) * w + x2];
      }
    }
    return { data: out, w: w, h: h };
  }
  function gaussian(img, sigma) {
    var r = Math.max(1, Math.ceil(sigma * 3)), ker = [], sum = 0, i;
    for (i = -r; i <= r; i++) { var v = Math.exp(-(i * i) / (2 * sigma * sigma)); ker.push(v); sum += v; }
    for (i = 0; i < ker.length; i++) ker[i] /= sum;
    var w = img.w, h = img.h, a = img.data, tmp = new Float32Array(w * h), out = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var s = 0; for (i = -r; i <= r; i++) s += ker[i + r] * a[y * w + Math.min(w - 1, Math.max(0, x + i))];
      tmp[y * w + x] = s;
    }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var s2 = 0; for (i = -r; i <= r; i++) s2 += ker[i + r] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x];
      out[y * w + x] = Math.round(s2);
    }
    return { data: out, w: w, h: h };
  }
  function flattenBackground(img, k) {
    var closed = morph(morph(img, k, true), k, false);          // grey closing
    var bg = boxBlur(closed, 21);
    var out = new Uint8Array(img.data.length);
    for (var i = 0; i < out.length; i++) out[i] = Math.min(255, Math.round(img.data[i] * 255 / Math.max(1, bg.data[i])));
    return { data: out, w: img.w, h: img.h };
  }
  function percentile(hist, total, p) {
    var t = total * p / 100, c = 0;
    for (var i = 0; i < 256; i++) { c += hist[i]; if (c >= t) return i; }
    return 255;
  }
  function stretch(img) {
    var hist = new Int32Array(256); for (var i = 0; i < img.data.length; i++) hist[img.data[i]]++;
    var a = percentile(hist, img.data.length, 2), b = percentile(hist, img.data.length, 98);
    if (b - a < 5) return img;
    var out = new Uint8Array(img.data.length), s = 255 / (b - a);
    for (i = 0; i < out.length; i++) { var v = (img.data[i] - a) * s; out[i] = v < 0 ? 0 : v > 255 ? 255 : v; }
    return { data: out, w: img.w, h: img.h };
  }

  // ---------- deskew ----------
  // Backward-mapped projection variance on a half-size ink map (stable, no binning artefacts).
  function deskew(img) {
    var w = img.w, h = img.h, a = img.data, mean = 0, i, x, y;
    for (i = 0; i < a.length; i++) mean += a[i]; mean /= a.length;
    var thr = mean - 20, sw = Math.floor(w / 2), sh = Math.floor(h / 2);
    if (sw < 20 || sh < 20) return img;
    var small = new Float32Array(sw * sh), ink = 0;
    for (y = 0; y < sh; y++) for (x = 0; x < sw; x++) {
      var p = 2 * y * w + 2 * x, cnt = (a[p] < thr) + (a[p + 1] < thr) + (a[p + w] < thr) + (a[p + w + 1] < thr);
      small[y * sw + x] = cnt * 63.75; ink += cnt;
    }
    deskew.vars = [];
    if (ink < 200) return img;
    var cx = sw / 2, cy = sh / 2, best = 0, bs = -1;
    for (var ang = -6; ang <= 6.001; ang += 0.5) {
      var rad = ang * Math.PI / 180, s = Math.sin(rad), c = Math.cos(rad), prof = new Float64Array(sh);
      for (y = 0; y < sh; y++) {
        var dy = y - cy, row = 0;
        for (x = 0; x < sw; x++) {
          var dx = x - cx, sx = Math.round(cx + c * dx - s * dy), sy = Math.round(cy + s * dx + c * dy);
          if (sx >= 0 && sx < sw && sy >= 0 && sy < sh) row += small[sy * sw + sx];
        }
        prof[y] = row;
      }
      var m = 0, m2 = 0; for (i = 0; i < sh; i++) { m += prof[i]; m2 += prof[i] * prof[i]; }
      var vr = m2 / sh - (m / sh) * (m / sh);
      deskew.vars.push([ang, vr]);
      if (vr > bs) { bs = vr; best = ang; }
    }
    deskew.last = best;
    if (Math.abs(best) < 0.01) return img;
    var cxf = w / 2, cyf = h / 2;
    var src = grayToCanvas(img), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var ctx = cv.getContext('2d', { willReadFrequently: true }); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.translate(cxf, cyf); ctx.rotate(-best * Math.PI / 180); ctx.translate(-cxf, -cyf);
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(src, 0, 0);
    return canvasToGray(cv);
  }

  // ---------- binarise (Sauvola) + line segmentation ----------
  function sauvola(img, win, k) {
    var w = img.w, h = img.h, W = w + 1, I = new Float64Array(W * (h + 1)), I2 = new Float64Array(W * (h + 1));
    for (var y = 0; y < h; y++) {
      var rs = 0, rs2 = 0;
      for (var x = 0; x < w; x++) {
        var v = img.data[y * w + x]; rs += v; rs2 += v * v;
        I[(y + 1) * W + x + 1] = I[y * W + x + 1] + rs; I2[(y + 1) * W + x + 1] = I2[y * W + x + 1] + rs2;
      }
    }
    var r = win >> 1, out = new Uint8Array(w * h);
    for (y = 0; y < h; y++) {
      var y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (x = 0; x < w; x++) {
        var x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), n = (y1 - y0) * (x1 - x0);
        var s = I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0];
        var s2 = I2[y1 * W + x1] - I2[y0 * W + x1] - I2[y1 * W + x0] + I2[y0 * W + x0];
        var m = s / n, sd = Math.sqrt(Math.max(0, s2 / n - m * m));
        out[y * w + x] = img.data[y * w + x] > m * (1 + k * (sd / 128 - 1)) ? 255 : 0;
      }
    }
    return { data: out, w: w, h: h };
  }
  function segmentLines(bin) {
    var w = bin.w, h = bin.h, prof = new Float32Array(h), mx = 0, y, x;
    for (y = 0; y < h; y++) { var c = 0; for (x = 0; x < w; x++) if (bin.data[y * w + x] < 128) c++; prof[y] = c; }
    var k = Math.max(3, Math.floor(h / 150)), sm = new Float32Array(h), half = k >> 1;
    for (y = 0; y < h; y++) { var s = 0; for (var j = -half; j <= k - 1 - half; j++) { var yy = y + j; if (yy >= 0 && yy < h) s += prof[yy]; } sm[y] = s / k; if (sm[y] > mx) mx = sm[y]; }
    if (mx < 3) return [];
    var thr = Math.max(1.5, mx * 0.035), bands = [], st = -1;
    for (y = 0; y < h; y++) {
      var on = sm[y] > thr;
      if (on && st < 0) st = y;
      if (!on && st >= 0) { bands.push([st, y]); st = -1; }
    }
    if (st >= 0) bands.push([st, h]);
    if (!bands.length) return [];
    var hs = bands.map(function (b) { return b[1] - b[0]; }).sort(function (a, b) { return a - b; });
    var med = Math.max(hs[hs.length >> 1], 8), merged = [bands[0].slice()];
    for (var i = 1; i < bands.length; i++) {
      var last = merged[merged.length - 1];
      // merge only small fragments (dots / diacritics) into their body, never two comparable lines
      var h1 = last[1] - last[0], h2 = bands[i][1] - bands[i][0];
      if (bands[i][0] - last[1] < 0.30 * med && Math.min(h1, h2) < 0.5 * Math.max(h1, h2)) last[1] = bands[i][1];
      else merged.push(bands[i].slice());
    }
    var mh = merged.map(function (b) { return b[1] - b[0]; }).sort(function (a, b) { return a - b; })[merged.length >> 1];
    return merged.filter(function (b) { return (b[1] - b[0]) >= Math.max(8, 0.35 * mh); });
  }

  // ---------- full variants ----------
  function prepare(gray, f) {
    var x = rescale(gray, f);
    x = flattenBackground(x, 31);
    x = gaussian(x, 0.8);
    x = stretch(x);
    return deskew(x);
  }
  function fixText(t) {
    // hyphen-separated numbers come out of the bidi step in reverse order (2026-03-18 -> 18-03-2026)
    return t.replace(/\b\d+(?:-\d+)+\b/g, function (m) { return m.split('-').reverse().join('-'); });
  }
  function sliceRows(img, a, z) {
    return { data: img.data.subarray(a * img.w, z * img.w), w: img.w, h: z - a };
  }

  /* Run OCR on one prepared image with one worker; returns {text, conf}. */
  async function ocrPrepared(prep, worker, onLine) {
    var bands = segmentLines(sauvola(prep, 41, 0.2)), T = [], num = 0, den = 0;
    for (var i = 0; i < bands.length; i++) {
      var a = bands[i][0], z = bands[i][1], m = Math.max(4, Math.floor((z - a) * 0.35));
      var crop = sliceRows(prep, Math.max(0, a - m), Math.min(prep.h, z + m));
      var res = await worker.recognize(padCanvas(crop, 16), {}, { text: true });
      var t = (res.data.text || '').split(/\s+/).filter(Boolean).join(' ');
      if (t) { T.push(t); num += res.data.confidence * Math.max(1, t.length); den += Math.max(1, t.length); }
      if (onLine) onLine(i + 1, bands.length);
    }
    return { text: fixText(T.join('\n')), conf: den ? num / den : 0, lines: bands.length };
  }

  root.ArabicOCRPipeline = { deskew: deskew, stretch: stretch, flattenBackground: flattenBackground, gaussian: gaussian, imageToGray: imageToGray, prepare: prepare, ocrPrepared: ocrPrepared, segmentLines: segmentLines, sauvola: sauvola, rescale: rescale, fixText: fixText };
})(typeof window !== 'undefined' ? window : globalThis);
