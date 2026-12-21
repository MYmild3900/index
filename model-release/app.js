(function () {
  'use strict';
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const NATIVE = typeof window.Android !== 'undefined';
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const MAX_PHOTOS = 3;
  const F = window.MRForm;

  const ETH = [
    ['asian', 'เอเชีย'], ['caucasian', 'ผิวขาว'], ['hispanic', 'ฮิสแปนิก/ลาติน'],
    ['middleEastern', 'ตะวันออกกลาง'], ['nativeAmerican', 'ชนพื้นเมืองอเมริกัน'], ['pacificIslander', 'ชาวเกาะแปซิฟิก'],
    ['black', 'ผิวดำ'], ['mixedRace', 'ลูกผสม'], ['africanAmerican', 'แอฟริกันอเมริกัน']
  ];
  const ASIAN_SUB = [['Chinese', 'จีน'], ['Japanese', 'ญี่ปุ่น'], ['Korean', 'เกาหลี'], ['Indian', 'อินเดีย'], ['other', 'อื่นๆ']];

  /* ---------------- storage (IndexedDB) ---------------- */
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const rq = indexedDB.open('model-release', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('releases', { keyPath: 'id' });
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('releases', mode);
      const rq = fn(t.objectStore('releases'));
      t.oncomplete = () => res(rq && rq.result);
      t.onerror = () => rej(t.error);
    });
  }
  const norm = (r) => {
    r.type = r.type === 'property' ? 'property' : 'model';
    r.lang = r.lang === 'th' ? 'th' : 'en'; // records made before v1.4 are English
    r.sig = r.sig || {};
    r.photos = r.photos || [];
    return r;
  };
  const dbAll = async () => ((await tx('readonly', (s) => s.getAll())) || []).map(norm);
  const dbPut = (r) => tx('readwrite', (s) => s.put(r));
  const dbDel = (id) => tx('readwrite', (s) => s.delete(id));

  const SKEY = 'mr-settings';
  let settings;
  try { settings = JSON.parse(localStorage.getItem(SKEY) || '{}'); } catch (e) { settings = {}; }
  settings = Object.assign({ country: 'THAILAND', lang: 'th', layout: 'standard' }, settings);
  const saveSettings = () => { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } };

  /* ---------------- helpers ---------------- */
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let toastT;
  function toast(msg, ms) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms || 2600);
  }
  const busy = (on) => $('#busy').classList.toggle('on', !!on);
  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const thDate = (iso) => F.fmtDate(iso, 'th', true);

  function fileToDataUrl(file, maxSide) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); res(drawScaled(im, im.naturalWidth, im.naturalHeight, maxSide)); };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('อ่านรูปไม่ได้')); };
      im.src = url;
    });
  }
  function drawScaled(src, w, h, maxSide) {
    const k = Math.min(1, maxSide / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.86);
  }

  /* segmented controls: <div class="seg" data-seg="key"><button data-v="..."> */
  function setSeg(el, v) { $$('button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === v)); }
  const segVal = (el) => { const b = $('button.on', el); return b ? b.dataset.v : ''; };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.seg button'); if (!b) return;
    setSeg(b.parentElement, b.dataset.v);
    b.parentElement.dispatchEvent(new CustomEvent('segchange', { bubbles: true, detail: b.dataset.v }));
  });

  /* ---------------- navigation ---------------- */
  const stack = [];
  let current = null;
  let dirty = false;
  function show(view, title) {
    $$('.view').forEach((v) => v.classList.toggle('on', v.id === view));
    $('#title').textContent = title;
    $('#backBtn').style.visibility = view === 'vHome' ? 'hidden' : 'visible';
    $('#setBtn').style.visibility = view === 'vHome' ? 'visible' : 'hidden';
    $('#editBar').classList.toggle('on', view === 'vEdit');
    window.scrollTo(0, 0);
  }
  function go(view, title) { stack.push([view, title]); show(view, title); }
  async function back() {
    if ($('#sigModal').classList.contains('on')) { closeSig(); return true; }
    if ($('#camModal').classList.contains('on')) { closeCam(); return true; }
    if ($('#newModal').classList.contains('on')) { $('#newModal').classList.remove('on'); return true; }
    if (stack.length <= 1) return false;
    const top = stack[stack.length - 1][0];
    if (top === 'vEdit' && dirty) {
      if (confirm('บันทึกการแก้ไขก่อนออกไหม?')) await saveCurrent(true);
      dirty = false;
    }
    stack.pop();
    const [v, t] = stack[stack.length - 1];
    show(v, t);
    if (v === 'vHome') renderList();
    return true;
  }
  window.handleBack = function () {
    if (stack.length <= 1 && !$('.modal.on')) return false;
    back();
    return true;
  };
  $('#backBtn').onclick = back;

  /* ---------------- home list ---------------- */
  let filter = 'all';
  $('#filters').onclick = (e) => {
    const c = e.target.closest('[data-f]'); if (!c) return;
    filter = c.dataset.f;
    $$('#filters .chip').forEach((x) => x.classList.toggle('on', x === c));
    renderList();
  };
  async function renderList() {
    const q = $('#q').value.trim().toLowerCase();
    let rows = await dbAll();
    rows.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    const signed = rows.filter(F.isSigned).length;
    $('#stAll').textContent = rows.length;
    $('#stSigned').textContent = signed;
    $('#stDraft').textContent = rows.length - signed;
    rows = rows.filter((r) => filter === 'all' || filter === r.type || (filter === 'signed' && F.isSigned(r)) || (filter === 'draft' && !F.isSigned(r)));
    if (q) rows = rows.filter((r) => [r.project, r.modelName, r.propName, r.shootDesc, r.shootPlace, r.photoName, thDate(r.shootDate), F.fmtDate(r.shootDate, 'en')].join(' ').toLowerCase().includes(q));
    const el = $('#list');
    if (!rows.length) {
      el.innerHTML = q || filter !== 'all' ? '<div class="empty">ไม่พบรายการ</div>'
        : '<div class="empty"><div class="big">📝</div>ยังไม่มีเอกสาร<br>กด <b>＋ ใบใหม่</b> เพื่อเริ่ม<br><br><small>แนะนำ: ตั้งชื่อ/ลายเซ็นช่างภาพไว้ก่อนที่ ⚙︎</small></div>';
      return;
    }
    el.innerHTML = rows.map((r) => {
      const ok = F.isSigned(r), prop = r.type === 'property';
      const th = r.photos[0] ? ' style="background-image:url(' + r.photos[0] + ')">' : '>' + (prop ? '🏠' : '👤');
      const title = r.project || (prop ? r.propName : r.modelName) || '(ยังไม่ใส่ชื่อ)';
      const who = prop ? '🏠 ' + (r.propName || '-') + (r.modelName ? ' · ' + r.modelName : '') : '👤 ' + (r.modelName || '-');
      return '<div class="sw" data-id="' + r.id + '"><button class="del l" data-del>🗑<span>ลบ</span></button><button class="del r" data-del>🗑<span>ลบ</span></button>' +
        '<div class="item"><div class="top"><span class="tag' + (prop ? ' p' : '') + '">' + (prop ? 'Property' : 'Model') + '</span><span class="tag l">' + r.lang.toUpperCase() + '</span>' +
        '<span class="badge' + (ok ? '' : ' no') + '">' + (ok ? '✓ เซ็นแล้ว' : '✎ ร่าง') + '</span></div>' +
        '<div class="row2"><div class="th"' + th + '</div><div class="tx"><b>' + esc(title) + '</b>' +
        '<span class="meta">' + esc(who) + '</span><span class="meta">📅 ' + esc(thDate(r.shootDate) || '-') + '</span></div></div>' +
        '<div class="acts"><button data-act="view">👁 ดูเอกสาร</button><button data-act="edit">✏️ แก้ไข</button><button class="dl" data-del>🗑 ลบ</button></div></div></div>';
    }).join('');
  }
  $('#q').oninput = renderList;

  /* swipe a card left or right to reveal its delete button */
  const OPEN = 96;
  let sw = null, openSw = null, justSwiped = false;
  function setX(el, x, anim) {
    const it = $('.item', el);
    it.style.transition = anim ? 'transform .22s ease' : 'none';
    it.style.transform = x ? 'translateX(' + x + 'px)' : '';
    el.dataset.dir = x < 0 ? 'r' : x > 0 ? 'l' : '';
    if (!x) delete el.dataset.dir;
  }
  function closeOpen() { if (openSw) { setX(openSw, 0, true); openSw = null; } }
  $('#list').addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.sw'); if (!el || e.target.closest('[data-del],[data-act]')) return;
    if (openSw && openSw !== el) closeOpen();
    const base = openSw === el ? (el.dataset.dir === 'r' ? -OPEN : OPEN) : 0;
    sw = { el, x0: e.clientX, y0: e.clientY, base, dx: 0, on: false };
  });
  $('#list').addEventListener('pointermove', (e) => {
    if (!sw) return;
    const dx = e.clientX - sw.x0, dy = e.clientY - sw.y0;
    if (!sw.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; }
      if (Math.abs(dx) < 10) return;
      sw.on = true;
    }
    let x = sw.base + dx;
    if (Math.abs(x) > OPEN) x = Math.sign(x) * (OPEN + (Math.abs(x) - OPEN) * 0.3);
    sw.dx = dx; setX(sw.el, x, false);
  });
  const endSwipe = () => {
    if (!sw) return;
    if (sw.on) {
      justSwiped = true; setTimeout(() => { justSwiped = false; }, 50);
      const x = sw.base + sw.dx;
      if (Math.abs(x) > OPEN / 2) { setX(sw.el, Math.sign(x) * OPEN, true); openSw = sw.el; }
      else { setX(sw.el, 0, true); if (openSw === sw.el) openSw = null; }
    }
    sw = null;
  };
  $('#list').addEventListener('pointerup', endSwipe);
  $('#list').addEventListener('pointercancel', endSwipe);
  $('#list').onclick = async (e) => {
    if (justSwiped) return;
    const el = e.target.closest('.sw'); if (!el) return;
    const r = (await dbAll()).find((x) => x.id === el.dataset.id);
    if (!r) return;
    if (e.target.closest('[data-del]')) {
      const name = r.project || r.modelName || r.propName || 'ไม่มีชื่อ';
      if (confirm('ลบเอกสาร "' + name + '" ถาวร?')) {
        el.style.transition = 'opacity .2s'; el.style.opacity = '0';
        await dbDel(r.id); openSw = null; toast('ลบแล้ว'); renderList();
      } else closeOpen();
      return;
    }
    if (openSw) { closeOpen(); return; }
    const act = e.target.closest('[data-act]');
    if (act && act.dataset.act === 'view') { current = JSON.parse(JSON.stringify(r)); openPreview(); return; }
    openEditor(r);
  };

  /* ---------------- new document ---------------- */
  $('#newBtn').onclick = () => {
    setSeg($('#nType'), 'model'); setSeg($('#nLang'), settings.lang);
    $('#newModal').classList.add('on');
  };
  $('#nType').onclick = (e) => { const b = e.target.closest('button'); if (b) setSeg($('#nType'), b.dataset.v); };
  $('#nCancel').onclick = () => $('#newModal').classList.remove('on');
  $('#newModal').onclick = (e) => { if (e.target.id === 'newModal') $('#newModal').classList.remove('on'); };
  $('#nGo').onclick = () => {
    $('#newModal').classList.remove('on');
    openEditor(blankRelease(segVal($('#nType')) || 'model', segVal($('#nLang')) || 'th'), true);
  };
  function blankRelease(type, lang) {
    const t = today();
    return {
      id: uid(), created: Date.now(), updated: Date.now(), type, lang, project: '',
      propName: '', propAddr: '',
      modelName: '', dob: '', gender: '', addr1: '', addr2: '', city: '', state: '', country: settings.country || '',
      zip: '', phone: '', email: '', parentName: '', guardianRelation: '', eth: {}, asianSub: [], ethOther: '',
      modelDate: t, photoName: settings.photoName || '', photoDate: t, shootDate: t,
      shootPlace: settings.shootPlace || '', shootDesc: settings.shootDesc || '',
      witnessName: settings.witnessName || '', witnessDate: t,
      photos: [], sig: { model: '', photographer: settings.photoSig || '', witness: settings.witnessSig || '', guardian: '' }
    };
  }

  /* ---------------- editor ---------------- */
  $('#ethChips').innerHTML = ETH.map(([k, l]) => '<label class="chip"><input type="checkbox" data-eth="' + k + '"> ' + l + '</label>').join('');
  $('#asianSub').innerHTML = ASIAN_SUB.map(([k, l]) => '<label class="chip"><input type="checkbox" data-sub="' + k + '"> ' + l + '</label>').join('');

  function setType(t) { document.body.dataset.type = t; }
  function openEditor(r, isNew) {
    current = JSON.parse(JSON.stringify(norm(r)));
    $$('#vEdit [data-k]').forEach((i) => { i.value = current[i.dataset.k] || ''; });
    $$('#vEdit input[name=gender]').forEach((i) => { i.checked = current.gender === i.value; });
    $$('#vEdit [data-eth]').forEach((i) => { i.checked = !!(current.eth || {})[i.dataset.eth]; });
    $$('#vEdit [data-sub]').forEach((i) => { i.checked = (current.asianSub || []).includes(i.dataset.sub); });
    $('#asianSub').classList.toggle('on', !!(current.eth || {}).asian);
    setSeg($('#vEdit [data-seg=type]'), current.type);
    setSeg($('#vEdit [data-seg=lang]'), current.lang);
    setType(current.type);
    $('#delBtn').style.display = isNew ? 'none' : '';
    renderPhotos(); renderSigs(); checkMinor();
    dirty = !!isNew;
    current._new = !!isNew;
    go('vEdit', isNew ? 'ใบใหม่' : (current.project || current.modelName || 'แก้ไข'));
  }
  $('#vEdit').addEventListener('segchange', (e) => {
    const k = e.target.dataset.seg;
    current[k] = e.detail; dirty = true;
    if (k === 'type') { setType(e.detail); checkMinor(); }
  });
  function readForm() {
    $$('#vEdit [data-k]').forEach((i) => { current[i.dataset.k] = i.value.trim(); });
    const g = $('#vEdit input[name=gender]:checked'); current.gender = g ? g.value : '';
    current.eth = {}; $$('#vEdit [data-eth]').forEach((i) => { if (i.checked) current.eth[i.dataset.eth] = true; });
    current.asianSub = current.eth.asian ? $$('#vEdit [data-sub]').filter((i) => i.checked).map((i) => i.dataset.sub) : [];
  }
  $('#vEdit').addEventListener('input', (e) => {
    dirty = true;
    if (e.target.dataset.k === 'dob') checkMinor();
    if (e.target.dataset.eth === 'asian') $('#asianSub').classList.toggle('on', e.target.checked);
  });
  function checkMinor() {
    const a = F.ageOf($('#vEdit [data-k=dob]').value);
    const minor = a !== null && a < 18 && current && current.type === 'model';
    $('#minorWarn').style.display = minor ? '' : 'none';
    $('#guardCard').style.outline = minor ? '2px solid #f0b37a' : '';
  }
  async function saveCurrent(quiet) {
    readForm();
    current.updated = Date.now();
    const r = Object.assign({}, current); delete r._new;
    await dbPut(r);
    current._new = false; dirty = false;
    $('#delBtn').style.display = '';
    if (!quiet) toast('บันทึกแล้ว ✓');
  }
  $('#saveBtn').onclick = () => saveCurrent();
  $('#delBtn').onclick = async () => {
    if (!confirm('ลบเอกสาร "' + (current.project || current.modelName || 'ไม่มีชื่อ') + '" ถาวร?')) return;
    await dbDel(current.id); dirty = false;
    toast('ลบแล้ว'); back();
  };

  /* photos */
  function renderPhotos() {
    $('#photos').innerHTML = current.photos.map((p, i) => '<div class="ph" style="background-image:url(' + p + ')"><button data-rm="' + i + '">✕</button></div>').join('') +
      (current.photos.length < MAX_PHOTOS ? '<div class="ph add" id="addCam"><span>📷</span>ถ่ายรูป</div><div class="ph add" id="addGal"><span>🖼</span>เลือกจากคลัง</div>' : '');
  }
  $('#photos').onclick = (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { if (confirm('ลบรูปนี้?')) { current.photos.splice(+rm.dataset.rm, 1); dirty = true; renderPhotos(); } return; }
    if (e.target.closest('#addCam')) openCam();
    else if (e.target.closest('#addGal')) $('#pickImg').click();
  };
  $('#pickImg').onchange = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    for (const f of files) {
      if (current.photos.length >= MAX_PHOTOS) { toast('ใส่ได้สูงสุด ' + MAX_PHOTOS + ' รูป'); break; }
      try { current.photos.push(await fileToDataUrl(f, 1400)); dirty = true; } catch (err) { toast(err.message); }
    }
    renderPhotos();
  };

  /* camera */
  let camStream = null, facing = 'environment';
  async function openCam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $('#pickImg').click(); return; }
    $('#camModal').classList.add('on');
    await startCam();
  }
  async function startCam() {
    stopCam();
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
      $('#camVid').srcObject = camStream;
    } catch (err) {
      closeCam();
      toast('เปิดกล้องไม่ได้ — กรุณาอนุญาตการใช้กล้อง หรือเลือกรูปจากคลังแทน', 4000);
    }
  }
  function stopCam() { if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; } }
  function closeCam() { stopCam(); $('#camVid').srcObject = null; $('#camModal').classList.remove('on'); }
  $('#camClose').onclick = closeCam;
  $('#camFlip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; startCam(); };
  $('#camShot').onclick = () => {
    const v = $('#camVid');
    if (!v.videoWidth) return;
    current.photos.push(drawScaled(v, v.videoWidth, v.videoHeight, 1400));
    dirty = true; renderPhotos();
    if (current.photos.length >= MAX_PHOTOS) closeCam(); else toast('ถ่ายแล้ว ' + current.photos.length + ' รูป', 1200);
  };

  /* signatures */
  function setSigBox(el, data) {
    el.classList.toggle('has', !!data);
    el.style.backgroundImage = data ? 'url(' + data + ')' : '';
  }
  function renderSigs() { $$('#vEdit [data-sig]').forEach((el) => setSigBox(el, current.sig[el.dataset.sig])); }
  const SIG_TITLES = {
    model: () => current && current.type === 'property' ? 'ลายเซ็นเจ้าของสถานที่' : 'ลายเซ็นนางแบบ',
    guardian: () => 'ลายเซ็นผู้ปกครอง', photographer: () => 'ลายเซ็นช่างภาพ', witness: () => 'ลายเซ็นพยาน',
    photoSig: () => 'ลายเซ็นช่างภาพ (ค่าเริ่มต้น)', witnessSig: () => 'ลายเซ็นพยาน (ค่าเริ่มต้น)'
  };
  $('#vEdit').addEventListener('click', (e) => {
    const el = e.target.closest('[data-sig]'); if (!el) return;
    const k = el.dataset.sig;
    openSig(SIG_TITLES[k](), (d) => { current.sig[k] = d; dirty = true; setSigBox(el, d); });
  });

  let sigCb = null, strokes = 0;
  const cv = $('#sigCv'), sctx = cv.getContext('2d');
  function sizeSig() {
    const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx.lineCap = 'round'; sctx.lineJoin = 'round'; sctx.strokeStyle = '#1d2f8c'; sctx.lineWidth = 3.2;
    strokes = 0;
  }
  function openSig(title, cb) {
    sigCb = cb; $('#sigTitle').textContent = title;
    $('#sigModal').classList.add('on');
    requestAnimationFrame(sizeSig);
  }
  function closeSig() { $('#sigModal').classList.remove('on'); sigCb = null; }
  window.addEventListener('resize', () => { if ($('#sigModal').classList.contains('on')) sizeSig(); });
  let pts = null;
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); pts = [[e.offsetX, e.offsetY]]; sctx.beginPath(); sctx.arc(e.offsetX, e.offsetY, 1.4, 0, 7); sctx.fillStyle = '#1d2f8c'; sctx.fill(); strokes++; });
  cv.addEventListener('pointermove', (e) => {
    if (!pts) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    evs.forEach((ev) => {
      pts.push([ev.offsetX, ev.offsetY]);
      const n = pts.length;
      if (n < 3) return;
      const [x0, y0] = pts[n - 3], [x1, y1] = pts[n - 2], [x2, y2] = pts[n - 1];
      sctx.beginPath();
      sctx.moveTo((x0 + x1) / 2, (y0 + y1) / 2);
      sctx.quadraticCurveTo(x1, y1, (x1 + x2) / 2, (y1 + y2) / 2);
      sctx.stroke();
    });
  });
  const endStroke = () => { pts = null; };
  cv.addEventListener('pointerup', endStroke); cv.addEventListener('pointercancel', endStroke);
  $('#sigClear').onclick = sizeSig;
  $('#sigCancel').onclick = closeSig;
  $('#sigOk').onclick = () => {
    const cb = sigCb;
    const d = strokes ? trimSig() : '';
    closeSig();
    if (cb) cb(d);
  };
  function trimSig() {
    const w = cv.width, h = cv.height, data = sctx.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x < w; x++) {
        if (data[row + x * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
    }
    if (x1 < 0) return '';
    const p = 6; x0 = Math.max(0, x0 - p); y0 = Math.max(0, y0 - p); x1 = Math.min(w - 1, x1 + p); y1 = Math.min(h - 1, y1 + p);
    const o = document.createElement('canvas');
    const k = Math.min(1, 900 / (x1 - x0 + 1));
    o.width = Math.round((x1 - x0 + 1) * k); o.height = Math.round((y1 - y0 + 1) * k);
    o.getContext('2d').drawImage(cv, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, o.width, o.height);
    return o.toDataURL('image/png');
  }

  /* ---------------- preview & export ---------------- */
  let outJpgB64 = '', outName = '';
  $('#exportBtn').onclick = async () => {
    readForm();
    const prop = current.type === 'property';
    const miss = [];
    if (!current.modelName) miss.push(prop ? 'ชื่อเจ้าของสถานที่' : 'ชื่อนางแบบ');
    if (prop && !current.propName) miss.push('ชื่อสถานที่');
    if (!current.sig.model) miss.push(prop ? 'ลายเซ็นเจ้าของสถานที่' : 'ลายเซ็นนางแบบ');
    if (!current.photoName) miss.push('ชื่อช่างภาพ');
    if (!current.sig.photographer) miss.push('ลายเซ็นช่างภาพ');
    if (F.isMinor(current)) {
      if (!current.parentName) miss.push('ชื่อผู้ปกครอง');
      if (!current.sig.guardian) miss.push('ลายเซ็นผู้ปกครอง');
    }
    if (miss.length && !confirm('ยังไม่ได้กรอก: ' + miss.join(', ') + '\n\nเอกสารจะเป็นสถานะ "ร่าง" — ดูใบต่อเลยไหม?')) return;
    await saveCurrent(true);
    openPreview();
  };
  function openPreview() {
    const prop = current.type === 'property';
    $('#layoutBox').style.display = prop ? 'none' : '';
    setSeg($('#vPreview [data-seg=layout]'), current.layout || settings.layout);
    $('#pvEdit').style.display = stack[stack.length - 1][0] === 'vHome' ? '' : 'none';
    go('vPreview', prop ? 'Property Release' : 'Model Release');
    renderPreview();
  }
  async function renderPreview() {
    busy(true);
    try {
      const layout = segVal($('#vPreview [data-seg=layout]')) || 'standard';
      const c = await F.render(current, layout);
      const url = c.toDataURL('image/jpeg', 0.9);
      outJpgB64 = url.slice(url.indexOf(',') + 1);
      const who = (current.type === 'property' ? current.propName || current.modelName : current.modelName) || 'doc';
      outName = (current.type === 'property' ? 'PR_' : 'MR_') + who.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') + '_' + (current.shootDate || today());
      $('#pvImg').src = url;
    } catch (err) {
      alert('สร้างไฟล์ไม่สำเร็จ: ' + err.message);
    } finally { busy(false); }
  }
  $('#vPreview').addEventListener('segchange', async (e) => {
    current.layout = e.detail;
    try { await dbPut(Object.assign({}, current)); } catch (err) { /* ignore */ }
    renderPreview();
  });
  $('#pvEdit').onclick = () => { stack.pop(); openEditor(current); };
  function pdfB64() {
    return F.bytesToB64(F.makePdf(F.b64ToBytes(outJpgB64), F.WIDTH, F.HEIGHT));
  }
  function out(kind, share) {
    const isPdf = kind === 'pdf';
    saveOrShare(outName + (isPdf ? '.pdf' : '.jpg'), isPdf ? 'application/pdf' : 'image/jpeg', isPdf ? pdfB64() : outJpgB64, share);
  }
  function saveOrShare(name, mime, b64, share) {
    if (NATIVE) {
      if (share) { window.Android.shareFile(name, mime, b64); return; }
      const res = window.Android.saveFile(name, mime, b64);
      if (res === 'PERMISSION') toast('กรุณาอนุญาตการเข้าถึงไฟล์ แล้วกดบันทึกอีกครั้ง', 4000);
      else if (res && res.indexOf('ERROR') === 0) alert('บันทึกไม่สำเร็จ: ' + res);
      else toast('บันทึกแล้ว: ' + res, 4000);
      return;
    }
    // web version (iPhone / browser): the share sheet has "Save to Files" / "Save Image"
    const blob = new Blob([F.b64ToBytes(b64)], { type: mime });
    const file = typeof File !== 'undefined' ? new File([blob], name, { type: mime }) : null;
    if ((share || IOS) && file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file] }).catch(() => {});
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  $('#savePdf').onclick = () => out('pdf', false);
  $('#saveJpg').onclick = () => out('jpg', false);
  $('#sharePdf').onclick = () => out('pdf', true);
  $('#shareJpg').onclick = () => out('jpg', true);

  /* ---------------- settings ---------------- */
  $('#setBtn').onclick = () => {
    $$('#vSettings [data-s]').forEach((i) => { i.value = settings[i.dataset.s] || ''; });
    $$('#vSettings [data-ssig]').forEach((el) => setSigBox(el, settings[el.dataset.ssig]));
    $$('#vSettings [data-sset]').forEach((el) => setSeg(el, settings[el.dataset.sset]));
    go('vSettings', 'ตั้งค่า');
  };
  $('#vSettings').addEventListener('segchange', (e) => { settings[e.target.dataset.sset] = e.detail; saveSettings(); });
  $('#vSettings').addEventListener('input', (e) => {
    const k = e.target.dataset.s; if (!k) return;
    settings[k] = e.target.value.trim(); saveSettings();
  });
  $('#vSettings').addEventListener('click', (e) => {
    const el = e.target.closest('[data-ssig]'); if (!el) return;
    const k = el.dataset.ssig;
    openSig(SIG_TITLES[k](), (d) => { settings[k] = d; saveSettings(); setSigBox(el, d); });
  });
  $('#backupBtn').onclick = async () => {
    const rows = await dbAll();
    const json = JSON.stringify({ app: 'model-release', version: 2, exported: new Date().toISOString(), settings, releases: rows });
    saveOrShare('ModelRelease_backup_' + today() + '.json', 'application/json', F.bytesToB64(new TextEncoder().encode(json)), false);
  };
  $('#restoreBtn').onclick = () => $('#pickJson').click();
  $('#pickJson').onchange = async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || data.app !== 'model-release' || !Array.isArray(data.releases)) throw new Error('ไม่ใช่ไฟล์สำรองของแอปนี้');
      const have = new Set((await dbAll()).map((r) => r.id));
      let n = 0;
      for (const r of data.releases) { if (r && r.id && !have.has(r.id)) { await dbPut(r); n++; } }
      if (data.settings) {
        Object.keys(data.settings).forEach((k) => { if (!settings[k]) settings[k] = data.settings[k]; });
        saveSettings();
      }
      toast('นำเข้า ' + n + ' รายการ (ข้ามรายการที่มีอยู่แล้ว)', 3500);
      $$('#vSettings [data-s]').forEach((i) => { i.value = settings[i.dataset.s] || ''; });
      $$('#vSettings [data-ssig]').forEach((el) => setSigBox(el, settings[el.dataset.ssig]));
    } catch (err) { alert('นำเข้าไม่สำเร็จ: ' + err.message); }
  };

  /* ---------------- start ---------------- */
  if (!NATIVE) {
    $('#pvHint').textContent = IOS
      ? 'กด บันทึก/แชร์ แล้วเลือก "บันทึกไปยังแอปไฟล์" หรือ "บันทึกภาพ" หรือส่งเข้า LINE ได้เลย'
      : 'ไฟล์ที่บันทึกจะอยู่ในโฟลเดอร์ดาวน์โหลดของเครื่อง';
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  stack.push(['vHome', 'Model Release']);
  renderList();
})();
