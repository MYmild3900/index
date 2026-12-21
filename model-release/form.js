/* Draws the standard Model Release form (A4) onto a canvas and builds a PDF from it.
   Layout units are pixels of a 1240 x 1754 page (A4 at 150 dpi); the canvas is drawn at SCALE x. */
(function () {
  'use strict';
  const W = 1240, H = 1754, SCALE = 2;
  const FONT = 'Roboto, "Helvetica Neue", Arial, "Noto Sans Thai", sans-serif';
  const VFONT = 'Arial, Roboto, "Noto Sans Thai", sans-serif';
  const TXT = '#1f1f1f', LINE = '#3a3a3a', GREY = '#e5e6e7', MUTED = '#8c8c8c', VAL = '#111', INK = '#1d2f8c';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const LEGAL = [
    [{ t: 'For Consideration herein acknowledged as received, and by signing this release I hereby give the Photographer / Filmmaker and Assigns my permission to license the Content and to use the Content in any Media for any purpose (except pornographic or defamatory) which may include, among others, advertising, promotion, marketing and packaging for any product or service. I agree that the Content may be combined with other images, text, graphics, film, audio, audio-visual works; and may be cropped, altered or modified. I acknowledge and agree that I have consented to publication of my ethnicity(ies) as indicated below, but understand that other ethnicities may be associated with me by the Photographer / Filmmaker and / or Assigns for descriptive purposes.' }],
    [{ t: 'I agree that I have no rights to the Content, and all rights to the Content belong to the Photographer / Filmmaker and Assigns. I acknowledge and agree that I have no further right to additional consideration or accounting, and that I will make no further claim for any reason to Photographer / Filmmaker and / or Assigns. I acknowledge and agree that this release is binding upon my heirs and assigns. I agree that this release is irrevocable, worldwide and perpetual, and will be governed by the laws (excluding the law of conflicts) of the country/state from the following list that is nearest to the address of the Model (or Parent*) given opposite: New York, Alberta, England, Australia and New Zealand.' }],
    [{ t: 'It is agreed that my personal information will not be made publicly available but may only be used directly in relation to the licensing of the Content where necessary (e.g. to defend claims, protect rights or notify trade unions) and may be retained as long as necessary to fulfill this purpose, including by being shared with sub-licensees / assignees of the Photographer / Filmmaker and transferred to countries with differing data protection and privacy laws where it may be stored, accessed and used. I represent and warrant that I am at least 18 years of age and have the full legal capacity to execute this release.' }],
    [{ t: 'Definitions:', b: true }, { t: ' \u201CASSIGNS\u201D means a person or any company to whom Photographer/Filmmaker has assigned or licensed rights under this release as well as the licensees of any such person or company. \u201CCONSIDERATION\u201D means $1 or something else of value I have received in exchange for the rights granted by me in this release. \u201CCONTENT\u201D means all photographs, film, audio, or other recording, still or moving, taken of me as part of the Shoot. \u201CMEDIA\u201D means all media including digital, electronic, print, television, film, radio and other media now known or to be invented. \u201CMODEL\u201D means me and includes my appearance, likeness and voice. \u201CPARENT\u201D means the parent and/or legal guardian of the Model. Parent and Model are referred to together as \u201CI\u201D and \u201Cme\u201D in this release, as the context dictates. \u201CPHOTOGRAPHER / FILMMAKER\u201D means photographer, illustrator, filmmaker or cinematographer, or any other person or entity photographing or recording me. \u201CSHOOT\u201D means the photographic, film or recording session described in this form.' }]
  ];
  const PARENT_NOTE = '*If Model is a minor or lacks capacity in the jurisdiction of residence, Parent warrants and represents that Parent is the legal guardian of Model, and has the full legal capacity to consent to the Shoot and to execute this release OF ALL RIGHTS IN MODEL\u2019S CONTENT. If you are signing in this capacity, please enter your details above and your name below.';
  const ETH_NOTE = 'Ethnicity information is requested for descriptive purposes only, and serves as a means of providing more accuracy in assigning search words.';

  function fmtDate(iso) {
    if (!iso) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    return (+m[3]) + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1];
  }

  function loadImg(src) {
    return new Promise((res) => {
      if (!src) return res(null);
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = src;
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* Word-wrap a list of runs ({t, b}) into width maxW. Returns array of lines (each an array of {t,b}). */
  function wrapRuns(ctx, runs, maxW, size) {
    const toks = [];
    runs.forEach((r) => r.t.split(/(\s+)/).forEach((t) => { if (t) toks.push({ t, b: !!r.b }); }));
    const lines = [];
    let cur = [], w = 0;
    const meas = (tk) => { ctx.font = (tk.b ? '600 ' : '') + size + 'px ' + FONT; return ctx.measureText(tk.t).width; };
    toks.forEach((tk) => {
      const isSp = /^\s+$/.test(tk.t);
      if (isSp && !cur.length) return;
      const tw = meas(tk);
      if (!isSp && w + tw > maxW && cur.length) {
        while (cur.length && /^\s+$/.test(cur[cur.length - 1].t)) cur.pop();
        lines.push(cur); cur = []; w = 0;
      }
      cur.push(tk); w += tw;
    });
    if (cur.length) lines.push(cur);
    return lines;
  }

  function drawLines(ctx, lines, x, y, lh, size, color) {
    lines.forEach((ln, i) => {
      let cx = x;
      ln.forEach((tk) => {
        ctx.font = (tk.b ? '600 ' : '') + size + 'px ' + FONT;
        ctx.fillStyle = color || TXT;
        ctx.fillText(tk.t, cx, y + i * lh);
        cx += ctx.measureText(tk.t).width;
      });
    });
    return y + lines.length * lh;
  }

  function text(ctx, s, x, y, size, opt) {
    opt = opt || {};
    ctx.font = (opt.b ? '600 ' : '') + size + 'px ' + FONT;
    ctx.fillStyle = opt.c || TXT;
    ctx.fillText(s, x, y);
    return x + ctx.measureText(s).width;
  }

  function hline(ctx, x0, x1, y) {
    ctx.strokeStyle = LINE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x0, y + 0.5); ctx.lineTo(x1, y + 0.5); ctx.stroke();
  }

  function value(ctx, s, x, y, maxW) {
    if (!s) return;
    let size = 18.5;
    const setF = () => { ctx.font = size + 'px ' + VFONT; };
    setF();
    try { ctx.letterSpacing = '1px'; } catch (e) { /* older WebView */ }
    while (ctx.measureText(s).width > maxW && size > 10) { size -= 0.5; setF(); }
    ctx.fillStyle = VAL;
    ctx.fillText(s, x, y);
    try { ctx.letterSpacing = '0px'; } catch (e) { /* ignore */ }
  }

  /* label + underline + value. Returns x where the line starts. */
  function field(ctx, label, x, xEnd, y, val, small) {
    let lx = text(ctx, label, x, y, 17.5);
    if (small) lx = text(ctx, ' ' + small, lx, y, 11.5, { c: MUTED });
    lx += 5;
    hline(ctx, lx, xEnd, y + 4);
    value(ctx, val, lx + 22, y - 2, xEnd - lx - 26);
    return lx;
  }

  function sigImg(ctx, im, x, yLine, maxW, maxH) {
    if (!im) return;
    const k = Math.min(maxW / im.width, maxH / im.height);
    const w = im.width * k, h = im.height * k;
    ctx.drawImage(im, x, yLine + 12 - h, w, h);
  }

  function check(ctx, x, y, on) {
    // box 13x13 with top-left (x, y-12)
    ctx.strokeStyle = LINE; ctx.lineWidth = 1.2;
    ctx.strokeRect(x + 0.5, y - 12.5, 13, 13);
    if (on) {
      ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(x + 2, y - 6); ctx.lineTo(x + 6, y - 1); ctx.lineTo(x + 15, y - 16); ctx.stroke();
    }
  }

  /* "___Label" blank used in the ethnicity box */
  function blank(ctx, x, y, label, on) {
    hline(ctx, x, x + 22, y + 3);
    if (on) {
      ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(x + 4, y - 5); ctx.lineTo(x + 9, y + 1); ctx.lineTo(x + 19, y - 14); ctx.stroke();
    }
    return text(ctx, label, x + 23, y, 17.5);
  }

  async function render(r) {
    r = r || {};
    const cv = document.createElement('canvas');
    cv.width = W * SCALE; cv.height = H * SCALE;
    const ctx = cv.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic';

    const sig = r.sig || {};
    const [imModel, imPhoto, imWit, ...photos] = await Promise.all([
      loadImg(sig.model), loadImg(sig.photographer), loadImg(sig.witness), ...(r.photos || []).slice(0, 3).map(loadImg)
    ]);

    /* ---------- LEFT COLUMN ---------- */
    const LX = 47, LW = 533;
    text(ctx, 'Model Release', LX, 145, 37);

    const LEGAL_BOTTOM = 1300;
    let size = 17.2, lh, paras, total;
    for (; size >= 13; size -= 0.2) {
      lh = size * 1.355;
      paras = LEGAL.map((p) => wrapRuns(ctx, p, LW, size));
      total = paras.reduce((a, p) => a + p.length * lh, 0) + (paras.length - 1) * lh * 0.62;
      if (212 + total <= LEGAL_BOTTOM) break;
    }
    let y = 212;
    paras.forEach((p) => { y = drawLines(ctx, p, LX, y, lh, size) + lh * 0.62; });

    const LE = 578;
    text(ctx, 'Photographer/Filmmaker Information', LX, 1333, 17.5, { b: true });
    let sx = field(ctx, 'Name (print)', LX, LE, 1366, r.photoName);
    sx = field(ctx, 'Signature', LX, LE, 1400, '');
    sigImg(ctx, imPhoto, sx + 30, 1400, 260, 54);
    field(ctx, 'Date signed', LX, LE, 1433, fmtDate(r.photoDate), '(DD/MM/YEAR)');
    field(ctx, 'Shoot Date', LX, LE, 1466, fmtDate(r.shootDate));
    field(ctx, 'Shoot Country & Region/State', LX, LE, 1499, r.shootPlace);
    field(ctx, 'Shoot Description/Ref.', LX, LE, 1532, r.shootDesc, '(if applicable)');

    /* ---------- RIGHT COLUMN ---------- */
    const RX = 623, RE = 1188, IX = 640;
    ctx.fillStyle = GREY; roundRect(ctx, RX, 122, RE - RX + 2, 325, 24); ctx.fill();
    text(ctx, 'Attach Visual reference of Model here:', IX, 154, 16.5, { b: true });
    text(ctx, '(Aligned to top right-hand corner if larger than box.)', IX, 178, 14.5);
    const pics = photos.filter(Boolean);
    if (!pics.length) {
      text(ctx, 'For example, Polaroid, drivers license, print, photocopy, etc.', IX, 222, 14.5);
    } else {
      const top = 196, bottom = 432, gap = 14, areaW = RE - 16 - IX;
      const slotW = (areaW - gap * (pics.length - 1)) / pics.length, slotH = bottom - top;
      pics.forEach((im, i) => {
        const k = Math.min(slotW / im.width, slotH / im.height);
        const w = im.width * k, h = im.height * k;
        const x = IX + i * (slotW + gap) + (slotW - w) / 2;
        ctx.drawImage(im, x, top, w, h);
      });
    }

    text(ctx, 'Model Information', RX, 505, 17.5, { b: true });
    field(ctx, 'Name (print)', RX, RE, 534, r.modelName);
    field(ctx, 'Date of Birth', RX, RE, 569, fmtDate(r.dob), '(DD/MM/YEAR)');
    let gx = text(ctx, 'Gender:', RX, 604, 17.5) + 14;
    gx = text(ctx, 'male', gx, 604, 17.5) + 8; check(ctx, gx, 604, r.gender === 'male');
    gx = text(ctx, 'female', gx + 34, 604, 17.5) + 8; check(ctx, gx, 604, r.gender === 'female');

    text(ctx, 'Model (or Parent*) Information', RX, 650, 17.5, { b: true });
    field(ctx, 'Residence Address', RX, RE, 683, r.addr1);
    hline(ctx, RX, RE, 722); value(ctx, r.addr2, RX + 40, 716, RE - RX - 60);
    const MID = 952;
    field(ctx, 'City', RX, MID, 754, r.city);
    field(ctx, 'State/Province', MID + 8, RE, 754, r.state);
    field(ctx, 'Country', RX, MID - 10, 786, r.country);
    field(ctx, 'Zip/Postal Code', MID - 2, RE, 786, r.zip);
    field(ctx, 'Phone', RX, 875, 818, r.phone);
    field(ctx, 'Email', 882, RE, 818, r.email);
    sx = field(ctx, 'Signature', RX, RE, 852, '');
    sigImg(ctx, imModel, sx + 70, 852, 280, 56);
    field(ctx, 'Date signed', RX, RE, 886, fmtDate(r.modelDate), '(DD/MM/YEAR)');

    let ny = drawLines(ctx, wrapRuns(ctx, [{ t: PARENT_NOTE }], RE - RX, 16.2), RX, 928, 21.5, 16.2);
    field(ctx, 'Parent Name:', RX, RE - 10, ny + 22, r.parentName);
    text(ctx, 'if applicable.', RX, ny + 44, 17.5);

    // ethnicity box
    const BY = ny + 72;
    const noteL = wrapRuns(ctx, [{ t: ETH_NOTE }], RE - IX - 10, 15.2);
    const BH = 222 + noteL.length * 20.5;
    ctx.fillStyle = GREY; roundRect(ctx, RX, BY, RE - RX + 2, BH, 24); ctx.fill();
    text(ctx, 'Additional information to be completed by Model: (Optional)', IX, BY + 32, 16.5, { b: true });
    const e = r.eth || {};
    let ey = drawLines(ctx, noteL, IX, BY + 55, 20.5, 15.2) + 22;
    blank(ctx, IX, ey, 'Asian', e.asian);
    text(ctx, '- circle all that applies to you:', IX + 23 + ctx.measureText('Asian ').width + 2, ey, 17.5);
    const subY = ey + 23, subX = IX + 84;
    const subs = ['Chinese', 'Japanese', 'Korean', 'Indian', 'other'];
    let cx = text(ctx, '(', subX, subY, 17.5);
    subs.forEach((s, i) => {
      const x0 = cx;
      cx = text(ctx, s, cx, subY, 17.5);
      if ((r.asianSub || []).includes(s)) {
        ctx.strokeStyle = INK; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse((x0 + cx) / 2, subY - 6, (cx - x0) / 2 + 7, 14, 0, 0, Math.PI * 2); ctx.stroke();
      }
      cx = text(ctx, i < subs.length - 1 ? ', ' : ')', cx, subY, 17.5);
    });
    const C1 = IX, C2 = IX + 172, C3 = IX + 375;
    ey += 50;
    blank(ctx, C1, ey, 'Caucasian, White', e.caucasian); blank(ctx, C2, ey, 'Hispanic, Latin', e.hispanic);
    ey += 23;
    blank(ctx, C1, ey, 'Middle Eastern', e.middleEastern); blank(ctx, C2, ey, 'Native American', e.nativeAmerican); blank(ctx, C3, ey, 'Pacific Islander', e.pacificIslander);
    ey += 23;
    blank(ctx, C1, ey, 'Black', e.black); blank(ctx, C2, ey, 'Mixed Race', e.mixedRace); blank(ctx, C3, ey, 'African American', e.africanAmerican);
    ey += 27;
    field(ctx, 'Other:', IX + 26, RE - 30, ey, r.ethOther);

    // witness
    const WY = BY + BH + 40;
    const wl = wrapRuns(ctx, [{ t: 'Witness', b: true }, { t: ' (NOTE: All persons signing and witnessing must be of legal age and capacity in the area in which this Release is signed. A person cannot witness their own release)' }], RE - RX, 16);
    ny = drawLines(ctx, wl, RX, WY, 21.5, 16);
    field(ctx, 'Name (print)', RX, RE, ny + 18, r.witnessName);
    sx = field(ctx, 'Signature', RX, RE, ny + 53, '');
    sigImg(ctx, imWit, sx + 70, ny + 53, 260, 54);
    field(ctx, 'Date', RX, RE, ny + 88, fmtDate(r.witnessDate));

    return cv;
  }

  function b64ToBytes(b64) {
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function bytesToB64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /* One-page A4 PDF with a full-page JPEG. */
  function makePdf(jpg, wpx, hpx) {
    const enc = new TextEncoder();
    const parts = [], offs = [];
    let len = 0;
    const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const PW = 595.28, PH = 841.89;
    const content = 'q ' + PW + ' 0 0 ' + PH + ' 0 0 cm /Im0 Do Q';
    const obj = (n, s) => { offs[n] = len; push(n + ' 0 obj\n' + s + '\nendobj\n'); };
    push('%PDF-1.4\n');
    push(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
    offs[4] = len;
    push('4 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + wpx + ' /Height ' + hpx + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpg.length + ' >>\nstream\n');
    push(jpg);
    push('\nendstream\nendobj\n');
    obj(5, '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream');
    const xref = len;
    let x = 'xref\n0 6\n0000000000 65535 f \n';
    for (let i = 1; i <= 5; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    push(x + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    const out = new Uint8Array(len);
    let o = 0;
    parts.forEach((p) => { out.set(p, o); o += p.length; });
    return out;
  }

  window.MRForm = { render, makePdf, fmtDate, b64ToBytes, bytesToB64 };
})();
