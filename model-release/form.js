/* Draws release documents (A4) onto a canvas and builds a PDF from it.
   Two layouts:
     - 'standard': the standard two-column model release form (Model only, EN or TH)
     - 'doc':      a one-column agreement document (Model or Property, EN or TH)
   Layout units are pixels of a 1240 x 1754 page (A4 at 150 dpi); the canvas is drawn at SCALE x. */
(function () {
  'use strict';
  const W = 1240, H = 1754, SCALE = 2;
  const FONT = 'Roboto, "Helvetica Neue", Arial, "Noto Sans Thai", Thonburi, Sarabun, sans-serif';
  const VFONT = 'Arial, Roboto, "Noto Sans Thai", Thonburi, sans-serif';
  const TXT = '#1f1f1f', LINE = '#3a3a3a', GREY = '#e5e6e7', MUTED = '#8c8c8c', VAL = '#111', INK = '#1d2f8c', ACC = '#5b59c9';
  const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MONTHS_TH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const MONTHS_TH_S = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

  /* ---------------- helpers ---------------- */
  function fmtDate(iso, lang, short) {
    if (!iso) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    const d = +m[3], mo = +m[2] - 1, y = +m[1];
    if (lang === 'th') return d + ' ' + (short ? MONTHS_TH_S : MONTHS_TH)[mo] + ' ' + (y + 543);
    return d + ' ' + MONTHS_EN[mo] + ' ' + y;
  }
  function ageOf(iso) {
    if (!iso) return null;
    const b = new Date(iso + 'T00:00:00'), n = new Date();
    if (isNaN(b)) return null;
    let a = n.getFullYear() - b.getFullYear();
    if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
    return a;
  }
  const isMinor = (r) => r.type !== 'property' && (() => { const a = ageOf(r.dob); return a !== null && a < 18; })();
  /* signed = every required signature is there */
  function isSigned(r) {
    const s = r.sig || {};
    if (!s.model || !s.photographer) return false;
    if (isMinor(r) && !s.guardian) return false;
    return true;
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

  /* Thai has no spaces between words: split with Intl.Segmenter when available. */
  const SEG = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter('th', { granularity: 'word' }) : null;
  function tokens(t) {
    if (SEG) return Array.from(SEG.segment(t), (s) => s.segment);
    return t.split(/(\s+)/).filter(Boolean);
  }
  const fontOf = (b, size) => (b ? '600 ' : '') + size + 'px ' + FONT;

  /* Word-wrap runs ({t, b}) into width maxW. Returns lines (arrays of {t,b}). */
  function wrapRuns(ctx, runs, maxW, size) {
    const toks = [];
    runs.forEach((r) => tokens(r.t).forEach((t) => toks.push({ t, b: !!r.b })));
    const lines = [];
    let cur = [], w = 0;
    const meas = (tk) => { ctx.font = fontOf(tk.b, size); return ctx.measureText(tk.t).width; };
    const push = () => { while (cur.length && /^\s+$/.test(cur[cur.length - 1].t)) cur.pop(); if (cur.length) lines.push(cur); cur = []; w = 0; };
    toks.forEach((tk) => {
      const isSp = /^\s+$/.test(tk.t);
      if (isSp && !cur.length) return;
      let tw = meas(tk);
      const glue = /^[\u201D"')\]},.:;!?ๆฯ]+$/.test(tk.t); // never start a line with closing punctuation
      if (!isSp && !glue && w + tw > maxW && cur.length) push();
      if (!isSp && tw > maxW) { // a single over-long token: break by characters
        let part = '';
        for (const ch of Array.from(tk.t)) {
          ctx.font = fontOf(tk.b, size);
          if (ctx.measureText(part + ch).width > maxW && part) { cur.push({ t: part, b: tk.b }); push(); part = ''; }
          part += ch;
        }
        tk = { t: part, b: tk.b }; tw = meas(tk);
      }
      cur.push(tk); w += tw;
    });
    push();
    return lines;
  }
  function drawLines(ctx, lines, x, y, lh, size, color, justifyW) {
    lines.forEach((ln, i) => {
      let cx = x;
      // optional justification (not on the last line)
      let extra = 0;
      if (justifyW && i < lines.length - 1) {
        const spaces = ln.filter((tk) => /^\s+$/.test(tk.t)).length;
        let tot = 0; ln.forEach((tk) => { ctx.font = fontOf(tk.b, size); tot += ctx.measureText(tk.t).width; });
        if (spaces) extra = Math.min(12, (justifyW - tot) / spaces);
      }
      ln.forEach((tk) => {
        ctx.font = fontOf(tk.b, size);
        ctx.fillStyle = color || TXT;
        ctx.fillText(tk.t, cx, y + i * lh);
        cx += ctx.measureText(tk.t).width + (extra && /^\s+$/.test(tk.t) ? extra : 0);
      });
    });
    return y + lines.length * lh;
  }
  function text(ctx, s, x, y, size, opt) {
    opt = opt || {};
    ctx.font = fontOf(opt.b, size);
    ctx.fillStyle = opt.c || TXT;
    if (opt.center) { ctx.textAlign = 'center'; ctx.fillText(s, x, y); ctx.textAlign = 'left'; return x; }
    ctx.fillText(s, x, y);
    return x + ctx.measureText(s).width;
  }
  function hline(ctx, x0, x1, y, color) {
    ctx.strokeStyle = color || LINE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x0, y + 0.5); ctx.lineTo(x1, y + 0.5); ctx.stroke();
  }
  function value(ctx, s, x, y, maxW) {
    if (!s) return;
    let size = 18.5;
    const setF = () => { ctx.font = size + 'px ' + VFONT; };
    setF();
    try { ctx.letterSpacing = '1px'; } catch (e) { /* older engines */ }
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
    ctx.strokeStyle = LINE; ctx.lineWidth = 1.2;
    ctx.strokeRect(x + 0.5, y - 12.5, 13, 13);
    if (on) {
      ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(x + 2, y - 6); ctx.lineTo(x + 6, y - 1); ctx.lineTo(x + 15, y - 16); ctx.stroke();
    }
  }
  function blank(ctx, x, y, label, on) {
    hline(ctx, x, x + 22, y + 3);
    if (on) {
      ctx.strokeStyle = INK; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(x + 4, y - 5); ctx.lineTo(x + 9, y + 1); ctx.lineTo(x + 19, y - 14); ctx.stroke();
    }
    return text(ctx, label, x + 23, y, 17.5);
  }
  function newCanvas() {
    const cv = document.createElement('canvas');
    cv.width = W * SCALE; cv.height = H * SCALE;
    const ctx = cv.getContext('2d');
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic';
    return { cv, ctx };
  }

  /* ---------------- texts of the standard form ---------------- */
  const STD = {
    en: {
      title: 'Model Release',
      legal: [
        [{ t: 'For Consideration herein acknowledged as received, and by signing this release I hereby give the Photographer / Filmmaker and Assigns my permission to license the Content and to use the Content in any Media for any purpose (except pornographic or defamatory) which may include, among others, advertising, promotion, marketing and packaging for any product or service. I agree that the Content may be combined with other images, text, graphics, film, audio, audio-visual works; and may be cropped, altered or modified. I acknowledge and agree that I have consented to publication of my ethnicity(ies) as indicated below, but understand that other ethnicities may be associated with me by the Photographer / Filmmaker and / or Assigns for descriptive purposes.' }],
        [{ t: 'I agree that I have no rights to the Content, and all rights to the Content belong to the Photographer / Filmmaker and Assigns. I acknowledge and agree that I have no further right to additional consideration or accounting, and that I will make no further claim for any reason to Photographer / Filmmaker and / or Assigns. I acknowledge and agree that this release is binding upon my heirs and assigns. I agree that this release is irrevocable, worldwide and perpetual, and will be governed by the laws (excluding the law of conflicts) of the country/state from the following list that is nearest to the address of the Model (or Parent*) given opposite: New York, Alberta, England, Australia and New Zealand.' }],
        [{ t: 'It is agreed that my personal information will not be made publicly available but may only be used directly in relation to the licensing of the Content where necessary (e.g. to defend claims, protect rights or notify trade unions) and may be retained as long as necessary to fulfill this purpose, including by being shared with sub-licensees / assignees of the Photographer / Filmmaker and transferred to countries with differing data protection and privacy laws where it may be stored, accessed and used. I represent and warrant that I am at least 18 years of age and have the full legal capacity to execute this release.' }],
        [{ t: 'Definitions:', b: true }, { t: ' \u201CASSIGNS\u201D means a person or any company to whom Photographer/Filmmaker has assigned or licensed rights under this release as well as the licensees of any such person or company. \u201CCONSIDERATION\u201D means $1 or something else of value I have received in exchange for the rights granted by me in this release. \u201CCONTENT\u201D means all photographs, film, audio, or other recording, still or moving, taken of me as part of the Shoot. \u201CMEDIA\u201D means all media including digital, electronic, print, television, film, radio and other media now known or to be invented. \u201CMODEL\u201D means me and includes my appearance, likeness and voice. \u201CPARENT\u201D means the parent and/or legal guardian of the Model. Parent and Model are referred to together as \u201CI\u201D and \u201Cme\u201D in this release, as the context dictates. \u201CPHOTOGRAPHER / FILMMAKER\u201D means photographer, illustrator, filmmaker or cinematographer, or any other person or entity photographing or recording me. \u201CSHOOT\u201D means the photographic, film or recording session described in this form.' }]
      ],
      parentNote: '*If Model is a minor or lacks capacity in the jurisdiction of residence, Parent warrants and represents that Parent is the legal guardian of Model, and has the full legal capacity to consent to the Shoot and to execute this release OF ALL RIGHTS IN MODEL\u2019S CONTENT. If you are signing in this capacity, please enter your details above and your name below.',
      ethNote: 'Ethnicity information is requested for descriptive purposes only, and serves as a means of providing more accuracy in assigning search words.',
      witness: [{ t: 'Witness', b: true }, { t: ' (NOTE: All persons signing and witnessing must be of legal age and capacity in the area in which this Release is signed. A person cannot witness their own release)' }],
      L: {
        attach: 'Attach Visual reference of Model here:', attach2: '(Aligned to top right-hand corner if larger than box.)', example: 'For example, Polaroid, drivers license, print, photocopy, etc.',
        modelInfo: 'Model Information', name: 'Name (print)', dob: 'Date of Birth', dmy: '(DD/MM/YEAR)', gender: 'Gender:', male: 'male', female: 'female',
        parentInfo: 'Model (or Parent*) Information', address: 'Residence Address', city: 'City', state: 'State/Province', country: 'Country', zip: 'Zip/Postal Code',
        phone: 'Phone', email: 'Email', signature: 'Signature', dateSigned: 'Date signed', parentName: 'Parent Name:', ifApp: 'if applicable.', parentSig: 'Parent Signature',
        addInfo: 'Additional information to be completed by Model: (Optional)', asian: 'Asian', circle: '- circle all that applies to you:',
        subs: ['Chinese', 'Japanese', 'Korean', 'Indian', 'other'],
        eth: { caucasian: 'Caucasian, White', hispanic: 'Hispanic, Latin', middleEastern: 'Middle Eastern', nativeAmerican: 'Native American', pacificIslander: 'Pacific Islander', black: 'Black', mixedRace: 'Mixed Race', africanAmerican: 'African American' },
        other: 'Other:', photographer: 'Photographer/Filmmaker Information', shootDate: 'Shoot Date', shootPlace: 'Shoot Country & Region/State',
        shootDesc: 'Shoot Description/Ref.', ifAppS: '(if applicable)', date: 'Date'
      }
    },
    th: {
      title: 'หนังสือยินยอมของนางแบบ (Model Release)',
      legal: [
        [{ t: 'เพื่อเป็นการตอบแทนซึ่งข้าพเจ้าได้รับแล้ว และโดยการลงนามในหนังสือยินยอมฉบับนี้ ข้าพเจ้าอนุญาตให้ช่างภาพ/ผู้สร้างภาพยนตร์ และผู้รับโอนสิทธิ์ อนุญาตให้ผู้อื่นใช้สิทธิ์ในผลงาน และใช้ผลงานในสื่อใดก็ได้ เพื่อวัตถุประสงค์ใดก็ได้ (ยกเว้นลามกอนาจารหรือหมิ่นประมาท) ซึ่งรวมถึงการโฆษณา การส่งเสริมการขาย การตลาด และบรรจุภัณฑ์ของสินค้าหรือบริการใด ๆ ข้าพเจ้าตกลงว่าผลงานอาจถูกนำไปรวมกับภาพ ข้อความ กราฟิก ภาพยนตร์ เสียง หรืองานโสตทัศน์อื่น และอาจถูกครอบตัด แก้ไข หรือดัดแปลงได้ ข้าพเจ้ายินยอมให้เผยแพร่เชื้อชาติของข้าพเจ้าตามที่ระบุไว้ด้านล่าง และเข้าใจว่าช่างภาพ/ผู้สร้างภาพยนตร์ และ/หรือผู้รับโอนสิทธิ์ อาจระบุเชื้อชาติอื่นเกี่ยวกับข้าพเจ้าเพื่อการบรรยายลักษณะ' }],
        [{ t: 'ข้าพเจ้าตกลงว่าข้าพเจ้าไม่มีสิทธิ์ใด ๆ ในผลงาน และสิทธิ์ทั้งหมดในผลงานเป็นของช่างภาพ/ผู้สร้างภาพยนตร์ และผู้รับโอนสิทธิ์ ข้าพเจ้าไม่มีสิทธิ์ได้รับค่าตอบแทนหรือการชี้แจงบัญชีเพิ่มเติม และจะไม่เรียกร้องใด ๆ ต่อช่างภาพ/ผู้สร้างภาพยนตร์ และ/หรือผู้รับโอนสิทธิ์ ไม่ว่าด้วยเหตุผลใด หนังสือยินยอมนี้มีผลผูกพันถึงทายาทและผู้รับโอนสิทธิ์ของข้าพเจ้า เพิกถอนไม่ได้ มีผลทั่วโลกและตลอดไป และอยู่ภายใต้กฎหมาย (ไม่รวมหลักการขัดกันแห่งกฎหมาย) ของประเทศ/รัฐในรายการต่อไปนี้ที่ใกล้กับที่อยู่ของนางแบบ (หรือผู้ปกครอง*) ที่ระบุไว้มากที่สุด ได้แก่ นิวยอร์ก อัลเบอร์ตา อังกฤษ ออสเตรเลีย และนิวซีแลนด์' }],
        [{ t: 'ข้อมูลส่วนบุคคลของข้าพเจ้าจะไม่ถูกเปิดเผยต่อสาธารณะ แต่อาจใช้เฉพาะที่เกี่ยวข้องโดยตรงกับการอนุญาตใช้สิทธิ์ในผลงานเมื่อจำเป็น (เช่น เพื่อต่อสู้ข้อเรียกร้อง ปกป้องสิทธิ์ หรือแจ้งสหภาพแรงงาน) และอาจเก็บรักษาไว้นานเท่าที่จำเป็น รวมถึงการแบ่งปันกับผู้รับอนุญาตช่วง/ผู้รับโอนสิทธิ์ของช่างภาพ/ผู้สร้างภาพยนตร์ และการโอนไปยังประเทศที่มีกฎหมายคุ้มครองข้อมูลส่วนบุคคลแตกต่างกัน ซึ่งอาจมีการจัดเก็บ เข้าถึง และใช้ข้อมูลนั้น ข้าพเจ้ารับรองว่ามีอายุอย่างน้อย 18 ปี และมีความสามารถตามกฎหมายโดยสมบูรณ์ในการลงนามในหนังสือยินยอมนี้' }],
        [{ t: 'คำนิยาม:', b: true }, { t: ' \u201Cผู้รับโอนสิทธิ์\u201D หมายถึง บุคคลหรือบริษัทที่ช่างภาพ/ผู้สร้างภาพยนตร์ได้โอนหรืออนุญาตให้ใช้สิทธิ์ตามหนังสือนี้ รวมถึงผู้รับอนุญาตของบุคคลหรือบริษัทดังกล่าว \u201Cค่าตอบแทน\u201D หมายถึง เงิน 1 ดอลลาร์สหรัฐ หรือสิ่งอื่นที่มีมูลค่าซึ่งข้าพเจ้าได้รับเพื่อแลกกับสิทธิ์ตามหนังสือนี้ \u201Cผลงาน\u201D หมายถึง ภาพถ่าย ภาพยนตร์ เสียง หรือการบันทึกอื่นใด ทั้งภาพนิ่งและภาพเคลื่อนไหว ที่บันทึกข้าพเจ้าในการถ่ายทำ \u201Cสื่อ\u201D หมายถึง สื่อทุกประเภท รวมถึงดิจิทัล อิเล็กทรอนิกส์ สิ่งพิมพ์ โทรทัศน์ ภาพยนตร์ วิทยุ และสื่ออื่นที่มีอยู่แล้วหรือจะเกิดขึ้นในอนาคต \u201Cนางแบบ\u201D หมายถึง ข้าพเจ้า รวมถึงรูปลักษณ์ ภาพลักษณ์ และเสียงของข้าพเจ้า \u201Cผู้ปกครอง\u201D หมายถึง บิดามารดาและ/หรือผู้ปกครองตามกฎหมายของนางแบบ ผู้ปกครองและนางแบบรวมเรียกว่า \u201Cข้าพเจ้า\u201D ตามบริบท \u201Cช่างภาพ/ผู้สร้างภาพยนตร์\u201D หมายถึง ช่างภาพ นักวาดภาพประกอบ ผู้สร้างภาพยนตร์ ผู้กำกับภาพ หรือบุคคลหรือนิติบุคคลอื่นที่ถ่ายภาพหรือบันทึกข้าพเจ้า \u201Cการถ่ายทำ\u201D หมายถึง การถ่ายภาพ ถ่ายภาพยนตร์ หรือบันทึกเสียงตามที่ระบุในแบบฟอร์มนี้' }]
      ],
      parentNote: '*หากนางแบบเป็นผู้เยาว์หรือไร้ความสามารถตามกฎหมายของถิ่นที่อยู่ ผู้ปกครองรับรองว่าเป็นผู้ปกครองโดยชอบด้วยกฎหมายของนางแบบ และมีความสามารถโดยสมบูรณ์ในการยินยอมให้ถ่ายทำและลงนามในหนังสือนี้แทนสิทธิ์ทั้งหมดในผลงานของนางแบบ หากท่านลงนามในฐานะนี้ โปรดกรอกข้อมูลด้านบนและชื่อของท่านด้านล่าง',
      ethNote: 'ข้อมูลเชื้อชาติใช้เพื่อการบรรยายลักษณะเท่านั้น และช่วยให้การกำหนดคำค้นหาแม่นยำยิ่งขึ้น',
      witness: [{ t: 'พยาน', b: true }, { t: ' (หมายเหตุ: ผู้ลงนามและพยานทุกคนต้องบรรลุนิติภาวะและมีความสามารถตามกฎหมายในพื้นที่ที่ลงนาม บุคคลไม่สามารถเป็นพยานให้กับหนังสือยินยอมของตนเองได้)' }],
      L: {
        attach: 'แนบภาพอ้างอิงของนางแบบ:', attach2: '(ชิดมุมขวาบนหากใหญ่กว่ากรอบ)', example: 'เช่น ภาพโพลารอยด์ ใบขับขี่ ภาพพิมพ์ สำเนา ฯลฯ',
        modelInfo: 'ข้อมูลนางแบบ', name: 'ชื่อ (ตัวบรรจง)', dob: 'วันเกิด', dmy: '', gender: 'เพศ:', male: 'ชาย', female: 'หญิง',
        parentInfo: 'ข้อมูลนางแบบ (หรือผู้ปกครอง*)', address: 'ที่อยู่', city: 'อำเภอ/เขต', state: 'จังหวัด', country: 'ประเทศ', zip: 'รหัสไปรษณีย์',
        phone: 'โทรศัพท์', email: 'อีเมล', signature: 'ลายมือชื่อ', dateSigned: 'วันที่ลงนาม', parentName: 'ชื่อผู้ปกครอง:', ifApp: '(ถ้ามี)', parentSig: 'ลายมือชื่อผู้ปกครอง',
        addInfo: 'ข้อมูลเพิ่มเติมสำหรับนางแบบ (ไม่บังคับ)', asian: 'เอเชีย', circle: '- วงกลมข้อที่ตรงกับท่าน:',
        subs: ['จีน', 'ญี่ปุ่น', 'เกาหลี', 'อินเดีย', 'อื่นๆ'],
        eth: { caucasian: 'ผิวขาว/คอเคเซียน', hispanic: 'ฮิสแปนิก/ลาติน', middleEastern: 'ตะวันออกกลาง', nativeAmerican: 'ชนพื้นเมืองอเมริกัน', pacificIslander: 'ชาวเกาะแปซิฟิก', black: 'ผิวดำ', mixedRace: 'ลูกผสม', africanAmerican: 'แอฟริกันอเมริกัน' },
        other: 'อื่นๆ:', photographer: 'ข้อมูลช่างภาพ/ผู้สร้างภาพยนตร์', shootDate: 'วันที่ถ่าย', shootPlace: 'สถานที่ถ่าย (ประเทศ/จังหวัด)',
        shootDesc: 'รายละเอียดงาน', ifAppS: '(ถ้ามี)', date: 'วันที่'
      }
    }
  };
  const SUB_KEYS = ['Chinese', 'Japanese', 'Korean', 'Indian', 'other'];

  /* ---------------- standard form (Model only) ---------------- */
  async function renderStandard(r) {
    const lang = r.lang === 'th' ? 'th' : 'en';
    const T = STD[lang], L = T.L;
    const fd = (iso) => fmtDate(iso, lang);
    const { cv, ctx } = newCanvas();
    const sig = r.sig || {};
    const [imModel, imPhoto, imWit, imGuard, ...photos] = await Promise.all([
      loadImg(sig.model), loadImg(sig.photographer), loadImg(sig.witness), loadImg(sig.guardian), ...(r.photos || []).slice(0, 3).map(loadImg)
    ]);
    const minor = isMinor(r);

    /* left column */
    const LX = 47, LW = 533;
    let ts = 37;
    ctx.font = fontOf(false, ts);
    while (ctx.measureText(T.title).width > LW && ts > 22) { ts -= 1; ctx.font = fontOf(false, ts); }
    text(ctx, T.title, LX, 145, ts);

    const LEGAL_BOTTOM = 1300;
    let size = 17.2, lh, paras, total;
    for (; size >= 12; size -= 0.2) {
      lh = size * (lang === 'th' ? 1.42 : 1.355);
      paras = T.legal.map((p) => wrapRuns(ctx, p, LW, size));
      total = paras.reduce((a, p) => a + p.length * lh, 0) + (paras.length - 1) * lh * 0.62;
      if (212 + total <= LEGAL_BOTTOM) break;
    }
    let y = 212;
    paras.forEach((p) => { y = drawLines(ctx, p, LX, y, lh, size) + lh * 0.62; });

    const LE = 578;
    text(ctx, L.photographer, LX, 1333, 17.5, { b: true });
    let sx = field(ctx, L.name, LX, LE, 1366, r.photoName);
    sx = field(ctx, L.signature, LX, LE, 1400, '');
    sigImg(ctx, imPhoto, sx + 30, 1400, 260, 54);
    field(ctx, L.dateSigned, LX, LE, 1433, fd(r.photoDate), L.dmy);
    field(ctx, L.shootDate, LX, LE, 1466, fd(r.shootDate));
    field(ctx, L.shootPlace, LX, LE, 1499, r.shootPlace);
    field(ctx, L.shootDesc, LX, LE, 1532, r.shootDesc || r.project, L.ifAppS);

    /* right column */
    const RX = 623, RE = 1188, IX = 640;
    ctx.fillStyle = GREY; roundRect(ctx, RX, 122, RE - RX + 2, 325, 24); ctx.fill();
    text(ctx, L.attach, IX, 154, 16.5, { b: true });
    text(ctx, L.attach2, IX, 178, 14.5);
    const pics = photos.filter(Boolean);
    if (!pics.length) {
      text(ctx, L.example, IX, 222, 14.5);
    } else {
      const top = 196, bottom = 432, gap = 14, areaW = RE - 16 - IX;
      const slotW = (areaW - gap * (pics.length - 1)) / pics.length, slotH = bottom - top;
      pics.forEach((im, i) => {
        const k = Math.min(slotW / im.width, slotH / im.height);
        const w = im.width * k, h = im.height * k;
        ctx.drawImage(im, IX + i * (slotW + gap) + (slotW - w) / 2, top, w, h);
      });
    }

    text(ctx, L.modelInfo, RX, 505, 17.5, { b: true });
    field(ctx, L.name, RX, RE, 534, r.modelName);
    field(ctx, L.dob, RX, RE, 569, fd(r.dob), L.dmy);
    let gx = text(ctx, L.gender, RX, 604, 17.5) + 14;
    gx = text(ctx, L.male, gx, 604, 17.5) + 8; check(ctx, gx, 604, r.gender === 'male');
    gx = text(ctx, L.female, gx + 34, 604, 17.5) + 8; check(ctx, gx, 604, r.gender === 'female');

    text(ctx, L.parentInfo, RX, 650, 17.5, { b: true });
    field(ctx, L.address, RX, RE, 683, r.addr1);
    hline(ctx, RX, RE, 722); value(ctx, r.addr2, RX + 40, 716, RE - RX - 60);
    const MID = 952;
    field(ctx, L.city, RX, MID, 754, r.city);
    field(ctx, L.state, MID + 8, RE, 754, r.state);
    field(ctx, L.country, RX, MID - 10, 786, r.country);
    field(ctx, L.zip, MID - 2, RE, 786, r.zip);
    field(ctx, L.phone, RX, 875, 818, r.phone);
    field(ctx, L.email, 882, RE, 818, r.email);
    sx = field(ctx, L.signature, RX, RE, 852, '');
    sigImg(ctx, imModel, sx + 70, 852, 280, 56);
    field(ctx, L.dateSigned, RX, RE, 886, fd(r.modelDate), L.dmy);

    let ny = drawLines(ctx, wrapRuns(ctx, [{ t: T.parentNote }], RE - RX, 16.2), RX, 928, 21.5, 16.2);
    const pName = r.parentName ? r.parentName + (r.guardianRelation ? ' (' + r.guardianRelation + ')' : '') : '';
    field(ctx, L.parentName, RX, RE - 10, ny + 22, pName);
    text(ctx, L.ifApp, RX, ny + 44, 17.5);
    let BY = ny + 72;
    if (minor || sig.guardian || r.parentName) {
      sx = field(ctx, L.parentSig, RX, RE - 10, ny + 82, '');
      sigImg(ctx, imGuard, sx + 40, ny + 82, 260, 50);
      BY = ny + 112;
    }

    // ethnicity box
    const noteL = wrapRuns(ctx, [{ t: T.ethNote }], RE - IX - 10, 15.2);
    const BH = 222 + noteL.length * 20.5;
    ctx.fillStyle = GREY; roundRect(ctx, RX, BY, RE - RX + 2, BH, 24); ctx.fill();
    text(ctx, L.addInfo, IX, BY + 32, 16.5, { b: true });
    const e = r.eth || {};
    let ey = drawLines(ctx, noteL, IX, BY + 55, 20.5, 15.2) + 22;
    const ax = blank(ctx, IX, ey, L.asian, e.asian);
    text(ctx, ' ' + L.circle, ax + 2, ey, 17.5);
    const subY = ey + 23, subX = IX + 84;
    let cx = text(ctx, '(', subX, subY, 17.5);
    L.subs.forEach((s, i) => {
      const x0 = cx;
      cx = text(ctx, s, cx, subY, 17.5);
      if ((r.asianSub || []).includes(SUB_KEYS[i])) {
        ctx.strokeStyle = INK; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse((x0 + cx) / 2, subY - 6, (cx - x0) / 2 + 7, 14, 0, 0, Math.PI * 2); ctx.stroke();
      }
      cx = text(ctx, i < L.subs.length - 1 ? ', ' : ')', cx, subY, 17.5);
    });
    const C1 = IX, C2 = IX + 172, C3 = IX + 375, E = L.eth;
    ey += 50;
    blank(ctx, C1, ey, E.caucasian, e.caucasian); blank(ctx, C2, ey, E.hispanic, e.hispanic);
    ey += 23;
    blank(ctx, C1, ey, E.middleEastern, e.middleEastern); blank(ctx, C2, ey, E.nativeAmerican, e.nativeAmerican); blank(ctx, C3, ey, E.pacificIslander, e.pacificIslander);
    ey += 23;
    blank(ctx, C1, ey, E.black, e.black); blank(ctx, C2, ey, E.mixedRace, e.mixedRace); blank(ctx, C3, ey, E.africanAmerican, e.africanAmerican);
    ey += 27;
    field(ctx, L.other, IX + 26, RE - 30, ey, r.ethOther);

    // witness
    const WY = BY + BH + 40;
    ny = drawLines(ctx, wrapRuns(ctx, T.witness, RE - RX, 16), RX, WY, 21.5, 16);
    field(ctx, L.name, RX, RE, ny + 18, r.witnessName);
    sx = field(ctx, L.signature, RX, RE, ny + 53, '');
    sigImg(ctx, imWit, sx + 70, ny + 53, 260, 54);
    field(ctx, L.date, RX, RE, ny + 88, fd(r.witnessDate));
    return cv;
  }

  /* ---------------- agreement document (Model or Property) ---------------- */
  const DOC = {
    en: {
      kicker: 'DIGITAL RELEASE AGREEMENT',
      titleM: 'MODEL RELEASE AGREEMENT', titleP: 'PROPERTY RELEASE AGREEMENT',
      project: 'Project', shootDate: 'Shoot date', place: 'Location', details: 'Details',
      consentM: (r) => [{ t: 'I, ' }, { t: r.modelName || '__________', b: true }, { t: ', hereby grant permission to the Photographer (' }, { t: r.photoName || '__________', b: true },
        { t: ') and assigns to use, reproduce, modify and publish photographs, video or audio recordings of me made for ' }, { t: '"' + (r.project || r.shootDesc || '__________') + '"', b: true },
        { t: (r.shootPlace ? ' at ' + r.shootPlace : '') + ' on ' + (fmtDate(r.shootDate, 'en') || '__________') + ', in any media, for any lawful commercial, editorial or promotional purpose (except pornographic or defamatory use), worldwide and without time limit. I waive any right to further payment or to inspect or approve the finished material, and I understand that my personal information will not be made public except where needed in relation to licensing of the content.' }],
      minorM: (r) => [{ t: 'As the Model is under 18, I, ' }, { t: r.parentName || '__________', b: true }, { t: ', ' + (r.guardianRelation ? 'the ' + r.guardianRelation + ' and ' : '') + 'legal guardian of the Model, give this consent on the Model\u2019s behalf and confirm that I have full legal capacity to do so.' }],
      consentP: (r) => [{ t: 'I, ' }, { t: r.modelName || '__________', b: true }, { t: ', as the owner of, or the person authorised to manage, the property/location ' }, { t: '"' + (r.propName || '__________') + '"', b: true },
        { t: (r.propAddr ? ' (' + r.propAddr + ')' : '') + ', hereby grant permission to the Photographer (' }, { t: r.photoName || '__________', b: true },
        { t: ') and assigns to photograph and record the property for ' }, { t: '"' + (r.project || r.shootDesc || '__________') + '"', b: true },
        { t: ' on ' + (fmtDate(r.shootDate, 'en') || '__________') + ', and to use, reproduce, modify and publish the resulting photographs and video in any media for commercial, editorial and promotional purposes worldwide and without time limit. I confirm that I have the right to give this permission and waive any claim to further payment.' }],
      model: 'Model', owner: 'Property owner', property: 'Property', guardian: 'Guardian', photographer: 'Photographer', witness: 'Witness',
      born: 'Date of birth', age: (a) => a + ' yrs', phone: 'Phone', email: 'Email', address: 'Address', notSigned: 'Not signed yet', date: 'Date'
    },
    th: {
      kicker: 'DIGITAL RELEASE AGREEMENT',
      titleM: 'หนังสือยินยอมให้เผยแพร่ภาพบุคคล (Model Release)', titleP: 'หนังสือยินยอมให้เผยแพร่ภาพทรัพย์สิน/สถานที่ (Property Release)',
      project: 'โปรเจกต์', shootDate: 'วันที่ถ่าย', place: 'สถานที่', details: 'รายละเอียด',
      consentM: (r) => [{ t: 'ข้าพเจ้า ' }, { t: r.modelName || '__________', b: true }, { t: ' ขอให้ความยินยอมแก่ช่างภาพ (' }, { t: r.photoName || '__________', b: true },
        { t: ') และผู้รับโอนสิทธิ์ ในการนำภาพถ่าย ภาพเคลื่อนไหว หรือเสียงของข้าพเจ้าที่บันทึกในงาน ' }, { t: '"' + (r.project || r.shootDesc || '__________') + '"', b: true },
        { t: (r.shootPlace ? ' ณ ' + r.shootPlace : '') + ' วันที่ ' + (fmtDate(r.shootDate, 'th') || '__________') + ' ไปใช้ เผยแพร่ ทำซ้ำ และดัดแปลง ในสื่อทุกประเภท เพื่อวัตถุประสงค์ทางการค้า โฆษณา และประชาสัมพันธ์ ได้ทั่วโลกโดยไม่มีกำหนดเวลา ยกเว้นการใช้ในทางลามกอนาจารหรือหมิ่นประมาท ข้าพเจ้าจะไม่เรียกร้องค่าตอบแทนเพิ่มเติม และเข้าใจว่าข้อมูลส่วนบุคคลของข้าพเจ้าจะไม่ถูกเปิดเผยต่อสาธารณะ เว้นแต่จำเป็นต่อการอนุญาตใช้สิทธิ์ในผลงาน' }],
      minorM: (r) => [{ t: 'เนื่องจากผู้ถูกถ่ายภาพมีอายุต่ำกว่า 18 ปี ข้าพเจ้า ' }, { t: r.parentName || '__________', b: true }, { t: ' ในฐานะ' + (r.guardianRelation ? r.guardianRelation + 'และ' : '') + 'ผู้แทนโดยชอบธรรม ขอให้ความยินยอมแทน และรับรองว่ามีอำนาจตามกฎหมายในการให้ความยินยอมนี้' }],
      consentP: (r) => [{ t: 'ข้าพเจ้า ' }, { t: r.modelName || '__________', b: true }, { t: ' ในฐานะเจ้าของหรือผู้มีอำนาจจัดการทรัพย์สิน/สถานที่ ' }, { t: '"' + (r.propName || '__________') + '"', b: true },
        { t: (r.propAddr ? ' (' + r.propAddr + ')' : '') + ' ขอให้ความยินยอมแก่ช่างภาพ (' }, { t: r.photoName || '__________', b: true },
        { t: ') และผู้รับโอนสิทธิ์ ในการถ่ายภาพหรือวิดีโอของสถานที่ดังกล่าวในงาน ' }, { t: '"' + (r.project || r.shootDesc || '__________') + '"', b: true },
        { t: ' วันที่ ' + (fmtDate(r.shootDate, 'th') || '__________') + ' และนำไปใช้ เผยแพร่ ทำซ้ำ และดัดแปลง เพื่อวัตถุประสงค์ทางการค้า โฆษณา และประชาสัมพันธ์ได้ทั่วโลกโดยไม่มีกำหนดเวลา ข้าพเจ้ารับรองว่ามีสิทธิ์โดยชอบในการให้ความยินยอมนี้ และจะไม่เรียกร้องค่าตอบแทนเพิ่มเติม' }],
      model: 'ผู้รับรอง (นางแบบ)', owner: 'เจ้าของสถานที่', property: 'สถานที่', guardian: 'ผู้ปกครอง', photographer: 'ช่างภาพ', witness: 'พยาน',
      born: 'วันเกิด', age: (a) => a + ' ปี', phone: 'โทร', email: 'อีเมล', address: 'ที่อยู่', notSigned: 'ยังไม่ได้ลงลายมือชื่อ', date: 'วันที่'
    }
  };

  async function renderDoc(r) {
    const lang = r.lang === 'th' ? 'th' : 'en';
    const D = DOC[lang];
    const prop = r.type === 'property';
    const minor = isMinor(r);
    const { cv, ctx } = newCanvas();
    const sig = r.sig || {};
    const [imMain, imPhoto, imWit, imGuard, ...photos] = await Promise.all([
      loadImg(sig.model), loadImg(sig.photographer), loadImg(sig.witness), loadImg(sig.guardian), ...(r.photos || []).slice(0, 3).map(loadImg)
    ]);
    const X = 100, R = W - 100, CW = R - X, MIDX = W / 2;

    // header
    text(ctx, D.kicker, MIDX, 128, 17, { b: true, c: ACC, center: true });
    let ts = 34;
    const title = prop ? D.titleP : D.titleM;
    ctx.font = fontOf(true, ts);
    while (ctx.measureText(title).width > CW && ts > 22) { ts -= 1; ctx.font = fontOf(true, ts); }
    text(ctx, title, MIDX, 180, ts, { b: true, center: true });
    hline(ctx, X, R, 214, '#d9dbe3');

    // project box
    let y = 244;
    const boxPad = 26, colW = (CW - boxPad * 2) / 2;
    const pj = wrapRuns(ctx, [{ t: r.project || '-', b: true }], colW - 20, 19);
    const lines = [];
    const place = prop ? [r.propName, r.propAddr].filter(Boolean).join(' · ') || r.shootPlace : r.shootPlace;
    if (place) lines.push([D.place, place]);
    if (r.shootDesc) lines.push([D.details, r.shootDesc]);
    const detL = lines.map(([k, v]) => wrapRuns(ctx, [{ t: k + ': ' }, { t: v }], CW - boxPad * 2, 17));
    const boxH = boxPad + 24 + pj.length * 27 + 10 + detL.reduce((a, l) => a + l.length * 25 + 10, 0) + boxPad - 10;
    ctx.fillStyle = '#f3f4f8'; roundRect(ctx, X, y, CW, boxH, 20); ctx.fill();
    let by = y + boxPad + 16;
    text(ctx, D.project + ':', X + boxPad, by, 15.5, { c: MUTED });
    text(ctx, D.shootDate + ':', X + boxPad + colW, by, 15.5, { c: MUTED });
    by += 28;
    drawLines(ctx, pj, X + boxPad, by, 27, 19);
    text(ctx, fmtDate(r.shootDate, lang) || '-', X + boxPad + colW, by, 19, { b: true });
    by += pj.length * 27 + 12;
    detL.forEach((l) => { by = drawLines(ctx, l, X + boxPad, by, 25, 17, '#444') + 10; });
    y += boxH + 44;

    // consent text
    const paras = [prop ? D.consentP(r) : D.consentM(r)];
    if (minor) paras.push(D.minorM(r));
    paras.forEach((p) => {
      const l = wrapRuns(ctx, p, CW, 19);
      y = drawLines(ctx, l, X, y, 31, 19, TXT, lang === 'en' ? CW : 0) + 14;
    });
    y += 6;
    hline(ctx, X, R, y, '#e3e4ea');
    y += 40;

    // party details
    const who = prop ? D.owner : D.model;
    text(ctx, who + ': ', X, y, 19, { b: true });
    ctx.font = fontOf(true, 19);
    text(ctx, r.modelName || '-', X + ctx.measureText(who + ': ').width, y, 19);
    y += 32;
    const info = [];
    if (r.dob) { const a = ageOf(r.dob); info.push(D.born + ': ' + fmtDate(r.dob, lang) + (a !== null ? ' (' + D.age(a) + ')' : '')); }
    const contact = [r.phone && D.phone + ': ' + r.phone, r.email && D.email + ': ' + r.email].filter(Boolean).join('  |  ');
    if (contact) info.push(contact);
    const addr = [r.addr1, r.addr2, r.city, r.state, r.zip, r.country].filter(Boolean).join(' ');
    if (addr) info.push(D.address + ': ' + addr);
    if (minor || r.parentName) info.push(D.guardian + ': ' + (r.parentName || '-') + (r.guardianRelation ? ' (' + r.guardianRelation + ')' : ''));
    info.forEach((s) => { y = drawLines(ctx, wrapRuns(ctx, [{ t: s }], CW, 17), X, y, 27, 17, '#555'); });

    // signature boxes
    const boxes = [
      { role: prop ? D.owner : (lang === 'th' ? 'นางแบบ' : 'Model / Subject'), name: r.modelName, im: imMain, date: r.modelDate },
      { role: D.photographer, name: r.photoName, im: imPhoto, date: r.photoDate }
    ];
    if (minor || sig.guardian) boxes.push({ role: D.guardian + (r.guardianRelation ? ' (' + r.guardianRelation + ')' : ''), name: r.parentName, im: imGuard, date: r.modelDate });
    if (r.witnessName || sig.witness) boxes.push({ role: D.witness, name: r.witnessName, im: imWit, date: r.witnessDate });
    const gap = 30, bw = (CW - gap) / 2, bh = 214;
    const rows = Math.ceil(boxes.length / 2);
    const sigTop = H - 90 - rows * bh - (rows - 1) * 24;

    // photos fill the space between details and signatures
    const pics = photos.filter(Boolean);
    const avail = sigTop - 40 - (y + 30);
    if (pics.length && avail > 110) {
      const ph = Math.min(320, avail), pg = 18;
      const slot = (CW - pg * (pics.length - 1)) / pics.length;
      const py = y + 30;
      pics.forEach((im, i) => {
        const k = Math.min(slot / im.width, ph / im.height);
        const w = im.width * k, h = im.height * k;
        const px = X + i * (slot + pg) + (slot - w) / 2;
        ctx.save(); roundRect(ctx, px, py, w, h, 12); ctx.clip(); ctx.drawImage(im, px, py, w, h); ctx.restore();
      });
    }

    boxes.forEach((b, i) => {
      const bx = X + (i % 2) * (bw + gap), byy = sigTop + Math.floor(i / 2) * (bh + 24);
      ctx.strokeStyle = '#dfe1e8'; ctx.lineWidth = 1.5; roundRect(ctx, bx, byy, bw, bh, 20); ctx.stroke();
      ctx.fillStyle = '#f7f8fb'; roundRect(ctx, bx + 16, byy + 16, bw - 32, 112, 14); ctx.fill();
      if (b.im) {
        const k = Math.min((bw - 60) / b.im.width, 96 / b.im.height);
        const w = b.im.width * k, h = b.im.height * k;
        ctx.drawImage(b.im, bx + (bw - w) / 2, byy + 16 + (112 - h) / 2, w, h);
      } else {
        text(ctx, D.notSigned, bx + bw / 2, byy + 78, 15, { c: '#b9bcc8', center: true });
      }
      text(ctx, b.role, bx + 22, byy + 158, 17, { b: true });
      const nm = (b.name || '-') + (b.date ? '   ·   ' + fmtDate(b.date, lang) : '');
      ctx.font = fontOf(false, 15.5);
      let s = nm;
      while (ctx.measureText(s).width > bw - 44 && s.length > 4) s = s.slice(0, -2);
      text(ctx, s === nm ? s : s + '…', bx + 22, byy + 188, 15.5, { c: '#555' });
    });
    return cv;
  }

  function render(r, layout) {
    r = r || {};
    if (r.type !== 'property' && layout !== 'doc') return renderStandard(r);
    return renderDoc(r);
  }

  /* ---------------- bytes & PDF ---------------- */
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

  window.MRForm = { render, makePdf, fmtDate, ageOf, isMinor, isSigned, b64ToBytes, bytesToB64, WIDTH: W * SCALE, HEIGHT: H * SCALE };
})();
