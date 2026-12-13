(function () {
  'use strict';
  var P = window.ArabicOCRPipeline;
  var CFG = window.OCR_CONFIG || { FREE_PER_DAY: 5, PRO_URL: '#pro', MAX_SIDE: 2200 };
  var base = new URL('.', location.href).href;
  var $ = function (s) { return document.querySelector(s); };
  var els = { drop: $('#drop'), file: $('#file'), mode: $('#mode'), status: $('#status'), results: $('#results'), quota: $('#quota'), bar: $('#bar'), all: $('#dlAll') };
  var workers = {}, busy = false, collected = [];

  // ---------- free daily quota (client-side; a real limit needs a server) ----------
  function today() { return new Date().toISOString().slice(0, 10); }
  function getQuota() { try { var q = JSON.parse(localStorage.getItem('aocr_q') || '{}'); return q.d === today() ? q.n : 0; } catch (e) { return 0; } }
  function addQuota() { try { localStorage.setItem('aocr_q', JSON.stringify({ d: today(), n: getQuota() + 1 })); } catch (e) {} showQuota(); }
  function showQuota() { els.quota.textContent = Math.max(0, CFG.FREE_PER_DAY - getQuota()) + ' of ' + CFG.FREE_PER_DAY + ' free images left today'; }

  function setStatus(t, pct) { els.status.textContent = t; if (pct != null) els.bar.style.width = Math.round(pct) + '%'; }

  // ---------- workers ----------
  async function getWorker(key) {
    if (workers[key]) return workers[key];
    var langs = key === 'ae' ? ['ara', 'eng'] : ['ara'];
    var w = await Tesseract.createWorker(langs, 1, {
      workerPath: base + 'vendor/worker.min.js', corePath: base + 'core/', langPath: base + 'lang/', gzip: true,
      logger: function (m) { if (m.status === 'loading language traineddata') setStatus('Loading Arabic language data…', 5 + 20 * (m.progress || 0)); }
    });
    await w.setParameters({ tessedit_pageseg_mode: '7', preserve_interword_spaces: '0' });
    workers[key] = w; return w;
  }

  // ---------- OCR one image ----------
  function loadImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () { res({ im: im, url: url }); }; im.onerror = function () { rej(new Error('Could not read this image')); }; im.src = url;
    });
  }
  async function recognize(file, mode, tick) {
    var li = await loadImage(file), gray = P.imageToGray(li.im, CFG.MAX_SIDE);
    var variants = mode === 'fast' ? [{ f: 0.8, w: 'ae' }] : [{ f: 0.8, w: 'ae' }, { f: 1.0, w: 'a' }, { f: 0.8, w: 'a' }];
    var cache = {}, best = null;
    for (var i = 0; i < variants.length; i++) {
      var v = variants[i];
      if (!cache[v.f]) cache[v.f] = P.prepare(gray, v.f);
      var wk = await getWorker(v.w);
      var r = await P.ocrPrepared(cache[v.f], wk, function (n, total) { tick(i, variants.length, n, total); });
      if (!best || r.conf > best.conf) best = r;
    }
    return { text: best.text, conf: best.conf, url: li.url };
  }

  // ---------- UI ----------
  function addResult(name, r) {
    var card = document.createElement('article'); card.className = 'result';
    var head = document.createElement('div'); head.className = 'rhead';
    var h = document.createElement('strong'); h.textContent = name;
    var conf = document.createElement('span'); conf.className = 'conf'; conf.textContent = 'confidence ' + Math.round(r.conf) + '%';
    head.appendChild(h); head.appendChild(conf);
    var body = document.createElement('div'); body.className = 'rbody';
    var img = document.createElement('img'); img.src = r.url; img.alt = 'Uploaded image: ' + name;
    var ta = document.createElement('textarea'); ta.className = 'out'; ta.dir = 'auto'; ta.value = r.text; ta.rows = 8; ta.setAttribute('aria-label', 'Extracted Arabic text');
    body.appendChild(img); body.appendChild(ta);
    var act = document.createElement('div'); act.className = 'ract';
    var cp = document.createElement('button'); cp.textContent = 'Copy text';
    cp.onclick = function () { navigator.clipboard.writeText(ta.value).then(function () { cp.textContent = 'Copied'; setTimeout(function () { cp.textContent = 'Copy text'; }, 1500); }); };
    var dl = document.createElement('button'); dl.textContent = 'Download .txt';
    dl.onclick = function () { download(name.replace(/\.[^.]+$/, '') + '.txt', ta.value); };
    act.appendChild(cp); act.appendChild(dl);
    card.appendChild(head); card.appendChild(body); card.appendChild(act);
    els.results.prepend(card);
  }
  function download(name, text) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/plain;charset=utf-8' })); a.download = name; a.click();
  }

  async function handleFiles(files) {
    if (busy) return; files = Array.prototype.filter.call(files, function (f) { return /^image\//.test(f.type); });
    if (!files.length) { setStatus('Please choose an image (PNG, JPG, WebP).', 0); return; }
    busy = true; els.drop.classList.add('busy');
    try {
      for (var i = 0; i < files.length; i++) {
        if (getQuota() >= CFG.FREE_PER_DAY) { setStatus('Daily free limit reached. Join the Pro waitlist for unlimited images.', 0); document.getElementById('pro').scrollIntoView({ behavior: 'smooth' }); break; }
        var f = files[i], prefix = files.length > 1 ? '(' + (i + 1) + '/' + files.length + ') ' : '';
        setStatus(prefix + 'Preparing ' + f.name + '…', 3);
        var r = await recognize(f, els.mode.value, function (vi, vn, n, t) { setStatus(prefix + 'Reading text, pass ' + (vi + 1) + '/' + vn + ', line ' + n + '/' + t, 25 + 70 * ((vi + n / Math.max(1, t)) / vn)); });
        addQuota(); collected.push({ name: f.name, text: r.text }); addResult(f.name, r);
        els.all.hidden = collected.length < 2;
        setStatus(r.text ? 'Done. Check the text and copy it.' : 'No text found. Try a sharper image or a closer crop.', 100);
      }
    } catch (e) { console.error(e); setStatus('Something went wrong: ' + e.message, 0); }
    busy = false; els.drop.classList.remove('busy'); els.file.value = '';
  }

  els.file.addEventListener('change', function () { handleFiles(els.file.files); });
  ['dragenter', 'dragover'].forEach(function (ev) { els.drop.addEventListener(ev, function (e) { e.preventDefault(); els.drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { els.drop.addEventListener(ev, function (e) { e.preventDefault(); els.drop.classList.remove('over'); }); });
  els.drop.addEventListener('drop', function (e) { handleFiles(e.dataTransfer.files); });
  document.addEventListener('paste', function (e) { var fs = e.clipboardData && e.clipboardData.files; if (fs && fs.length) handleFiles(fs); });
  els.all.addEventListener('click', function () { download('arabic-ocr-all.txt', collected.map(function (c) { return '=== ' + c.name + ' ===\n' + c.text; }).join('\n\n')); });
  document.querySelectorAll('[data-pro]').forEach(function (a) { a.href = CFG.PRO_URL; });
  showQuota();
  window.__aocr = { recognize: recognize, handleFiles: handleFiles };
})();
