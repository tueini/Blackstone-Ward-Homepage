// Bish 1.3.63 (Duane 2026-12-12 [pt947u]): Sacrament Program.
// Pure helpers shared by the hub's "Create Sacrament Program" dialog, the public /program page (Home) and the poster PDF.
// No DOM writes, no Firestore. The layout copies Duane's sample program (Letter, 612 x 792 pt): header, Order of Meeting on
// the left, Announcements / FamilySearch Center Hours / Full-Time Missionaries / Ward Contacts panels on the right, and the
// closing scripture in a navy band at the bottom. The PDF uses jsPDF's built-in Times and Helvetica, the same fonts as the sample.

// Public page on the main ward site (Duane 2026-12-12 [pt948u]). The door poster's QR code is this address plus a secret
// code: https://blackstoneward.org/program?k=<code>. The code is made and kept by the General Bishopric (see below) and
// never appears in this file, in the repo or in any document.
export const PROGRAM_PUBLIC_URL = "https://blackstoneward.org/program";
// The published program is stored at sacrament_program_public/<code>: anyone holding the code can get that one document,
// nobody can list the collection, and only the General Bishopric can write it (firestore.rules).
export const PROGRAM_COLLECTION = "sacrament_program_public";
// 1.3.65 / Home 1.2.102: the Portuguese lines for the same code, sacrament_program_pt/<code> (written only by the Mac translator).
export const PROGRAM_PT_COLLECTION = "sacrament_program_pt";
// General Bishopric only: bish_program_settings/current = { schemaVersion, token, rotatedAt, standing }.
export const PROGRAM_SETTINGS_COLLECTION = "bish_program_settings";
export const PROGRAM_SETTINGS_ID = "current";
export const PROGRAM_SCHEMA_VERSION = 1;
export const PROGRAM_TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
export const isValidProgramToken = t => typeof t === "string" && PROGRAM_TOKEN_RE.test(t);
// 24 random bytes (192 bits), URL-safe base64 without padding = 32 characters.
export function newProgramToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let bin = "";
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export const programLink = token => (isValidProgramToken(token) ? PROGRAM_PUBLIC_URL + "?k=" + token : "");
export const PROGRAM_HEADER_IMG = "/img/program/come-unto-christ.jpg"; // 1250 x 439 (about 360 ppi at the 250 x 87.8 pt slot)

// Starting values for the first program: the public Family Search Center hours and address and the scripture, plus the
// missionary and contact labels. Phone numbers and contact names are NOT kept in this publicly served file (Duane 2026-12-12
// [pt948u]: phones stay behind the QR code); they carry over from the last published program or the General Bishopric's
// settings doc (bish_program_settings/current.standing), and from this browser's last-used values.
export const PROGRAM_DEFAULTS = Object.freeze({
  fsHours: [
    { day: "Tuesday", hours: "2:00–4:00 PM" },
    { day: "Wednesday", hours: "6:30–8:30 PM" },
    { day: "Thursday", hours: "10:00 AM–1:00 PM" },
    { day: "Saturday", hours: "10:00 AM–1:00 PM" }
  ],
  fsAddress: "91 Jordan Rd., Franklin, MA 02038",
  missionaries: [
    { label: "English", phone: "774-559-4526" },
    { label: "Portuguese", phone: "508-649-0809" }
  ],
  contacts: [
    { role: "Ward Executive Secretary", name: "Brian E. McDonald", phone: "727-408-1612" },
    { role: "Ward Clerk", name: "Cole Houston", phone: "203-543-5117" },
    { role: "Elders Quorum", name: "Joseph Phillips", phone: "224-217-1110" },
    { role: "Relief Society", name: "Jenny Gannaway", phone: "541-968-2313" }
  ],
  scriptureText: "When ye are in the service of your fellow beings ye are only in the service of your God.",
  scriptureRef: "Mosiah 2:17"
});
// Fields that carry over from week to week (the rest come from the Sunday card each time).
export const PROGRAM_STANDING_KEYS = ["fsHours", "fsAddress", "missionaries", "contacts", "scriptureText", "scriptureRef", "scriptureTextPt", "scriptureRefPt"]; // 1.3.65: + Portuguese scripture

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const str = v => String(v ?? "").trim();
const cap = (v, n) => str(v).slice(0, n);

export function escapeHtml(v) {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// "SUNDAY, DECEMBER 6, 2026 • 12:00 PM"
export function programDateLine(p) {
  const iso = str(p?.date);
  const t = str(p?.time);
  let d = iso;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    d = `${DAYS[dt.getDay()]}, ${MONTHS[dt.getMonth()]} ${dt.getDate()}, ${dt.getFullYear()}`;
  }
  return (t && t !== "TBD" ? `${d} • ${t}` : d).toUpperCase();
}
export function programFileName(p) {
  return `${(str(p?.date) || "program").replace(/[^0-9]/g, "") || "program"}_sacrament_program.pdf`;
}

// ---------- Text formats used by the dialog's text boxes ----------
const splitBar = line => line.split("|").map(s => s.trim());
const lines = raw => String(raw || "").replace(/\r\n/g, "\n").split("\n");
// Announcements: blocks separated by a blank line; the first line of a block is its title.
export function parseAnnouncementsText(raw) {
  const out = [];
  let cur = null;
  lines(raw).forEach(l => {
    const t = l.trim();
    if (!t) { cur = null; return; }
    if (!cur) { cur = { title: t, lines: [] }; out.push(cur); } else cur.lines.push(t);
  });
  return out.slice(0, 20);
}
export function formatAnnouncementsText(items) {
  return (items || []).map(a => [a.title, ...(a.lines || [])].filter(x => str(x)).join("\n")).filter(Boolean).join("\n\n");
}
// Sunday card announcements box ("• item" lines; lines without a bullet continue the item above) -> program items.
export function announcementsFromSundayBox(raw) {
  const rows = lines(raw);
  const bulletRe = /^\s*(?:[•\-*–]|\d+[.)])\s+/;
  const usesBullets = rows.some(r => bulletRe.test(r));
  const items = [];
  rows.forEach(r => {
    const t = r.trim();
    if (!t) return;
    if (!usesBullets || bulletRe.test(r) || !items.length) items.push({ title: t.replace(bulletRe, "").trim(), lines: [] });
    else items[items.length - 1].lines.push(t);
  });
  return items.filter(a => a.title);
}
export function parseHoursText(raw) {
  return lines(raw).map(l => l.trim()).filter(Boolean).map(l => { const [day, ...rest] = splitBar(l); return { day, hours: rest.join(" | ") }; }).slice(0, 10);
}
export const formatHoursText = rows => (rows || []).map(r => [r.day, r.hours].filter(x => str(x)).join(" | ")).join("\n");
export function parseMissionariesText(raw) {
  return lines(raw).map(l => l.trim()).filter(Boolean).map(l => { const [label, ...rest] = splitBar(l); return { label, phone: rest.join(" | ") }; }).slice(0, 8);
}
export const formatMissionariesText = rows => (rows || []).map(r => [r.label, r.phone].filter(x => str(x)).join(" | ")).join("\n");
export function parseContactsText(raw) {
  return lines(raw).map(l => l.trim()).filter(Boolean).map(l => { const [role, name, ...rest] = splitBar(l); return { role: role || "", name: name || "", phone: rest.join(" | ") }; }).slice(0, 10);
}
export const formatContactsText = rows => (rows || []).map(r => [r.role, r.name, r.phone].map(str).join(" | ").replace(/( \| )+$/, "")).join("\n");
// Middle of the meeting (speakers / testimonies / program): one item per line, "KIND | value".
//   SPEAKER | Name      HYMN | E-98 "Title" | P-60 "Título"      MUSICAL NUMBER | text      TEXT | Bearing of testimonies
// Any other "LABEL | value" line prints as a labelled row; a line without "|" prints as plain text.
export function parseMiddleText(raw) {
  return lines(raw).map(l => l.trim()).filter(Boolean).map(l => {
    if (!l.includes("|")) return { kind: "text", value: l };
    const [k, ...rest] = splitBar(l);
    const K = k.toUpperCase();
    if (K === "TEXT") return { kind: "text", value: rest.join(" | ") };
    if (K === "HYMN" || K === "HYMNS") return { kind: "hymn", label: "Hymn", e: rest[0] || "", p: rest[1] || "" };
    return { kind: "row", label: K, value: rest.join(" | ") };
  }).slice(0, 16);
}
export function formatMiddleText(items) {
  return (items || []).map(it => {
    if (it.kind === "text") return `TEXT | ${it.value || ""}`;
    if (it.kind === "hymn") return ["HYMN", it.e || "", it.p || ""].join(" | ").replace(/( \| )+$/, "");
    return `${(it.label || "").toUpperCase()} | ${it.value || ""}`;
  }).join("\n");
}

// Keeps only known fields, as strings of bounded length. Used before rendering and before publishing.
// 1.3.68 (Duane t993u): an announcement image is an inline data URL (PNG / JPEG / WebP), at most ~150 KB of image data. Anything else is dropped.
export const ANNOUNCEMENT_IMAGE_MAX_CHARS = 205000;
export function announcementImage(v) {
  const s = typeof v === "string" ? v : "";
  return s.length <= ANNOUNCEMENT_IMAGE_MAX_CHARS && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(s) ? s : "";
}

export function normalizeProgram(p) {
  p = p || {};
  const arr = (a, n, f) => (Array.isArray(a) ? a : []).slice(0, n).map(f);
  return {
    date: cap(p.date, 10),
    time: cap(p.time, 20),
    meetingLabel: cap(p.meetingLabel, 60),
    presiding: cap(p.presiding, 80),
    conducting: cap(p.conducting, 80),
    chorister: cap(p.chorister, 80),
    accompanist: cap(p.accompanist, 80),
    openingLabel: cap(p.openingLabel || "Hymns", 30),
    openingE: cap(p.openingE, 120),
    openingP: cap(p.openingP, 120),
    invocation: cap(p.invocation, 80),
    showBusiness: p.showBusiness !== false,
    businessTitle: cap(p.businessTitle || "Ward / Stake Business", 60),
    sacramentLabel: cap(p.sacramentLabel || "Hymns", 30),
    sacramentE: cap(p.sacramentE, 120),
    sacramentP: cap(p.sacramentP, 120),
    middleTitle: cap(p.middleTitle, 60),
    middle: arr(p.middle, 16, it => ({
      kind: ["text", "hymn", "row"].includes(it?.kind) ? it.kind : "row",
      label: cap(it?.label, 40), value: cap(it?.value, 200), e: cap(it?.e, 120), p: cap(it?.p, 120)
    })),
    closingLabel: cap(p.closingLabel || "Hymns", 30),
    closingE: cap(p.closingE, 120),
    closingP: cap(p.closingP, 120),
    benediction: cap(p.benediction, 80),
    announcements: arr(p.announcements, 20, a => { const o = { title: cap(a?.title, 160), lines: arr(a?.lines, 12, l => cap(l, 200)) }; const im = announcementImage(a?.image); if (im) o.image = im; return o; }), // 1.3.68: optional image (data URL) on the program record only
    announcementQrUrl: /^https:\/\/\S{3,500}$/.test(str(p.announcementQrUrl)) ? str(p.announcementQrUrl) : "",
    fsHours: arr(p.fsHours, 10, r => ({ day: cap(r?.day, 30), hours: cap(r?.hours, 40) })),
    fsAddress: cap(p.fsAddress, 120),
    missionaries: arr(p.missionaries, 8, r => ({ label: cap(r?.label, 40), phone: cap(r?.phone, 40) })),
    contacts: arr(p.contacts, 10, r => ({ role: cap(r?.role, 60), name: cap(r?.name, 80), phone: cap(r?.phone, 40) })),
    scriptureText: cap(p.scriptureText, 400),
    scriptureRef: cap(p.scriptureRef, 60),
    // 1.3.65: Portuguese scripture from the picker (exact Church text), shown by the Portuguese view of the public page
    scriptureTextPt: cap(p.scriptureTextPt, 480),
    scriptureRefPt: cap(p.scriptureRefPt, 60)
  };
}
export function standingValues(p) {
  const out = {};
  PROGRAM_STANDING_KEYS.forEach(k => { out[k] = p?.[k]; });
  return out;
}

// ---------- QR (needs window.qrcode from /js/vendor/qrcode-generator-1.4.4.js) ----------
export function qrMatrix(text, qrLib) {
  const lib = qrLib || (typeof window !== "undefined" ? window.qrcode : null);
  if (!lib || !str(text)) return null;
  const q = lib(0, "M");
  q.addData(String(text));
  q.make();
  const n = q.getModuleCount();
  const rows = [];
  for (let r = 0; r < n; r += 1) { const row = []; for (let c = 0; c < n; c += 1) row.push(q.isDark(r, c)); rows.push(row); }
  return rows;
}
// Crisp SVG (one path), with a 4-module quiet zone.
export function qrSvg(text, opts = {}) {
  const m = qrMatrix(text, opts.qrLib);
  if (!m) return "";
  const n = m.length, q = 4, size = n + q * 2;
  let d = "";
  m.forEach((row, r) => row.forEach((on, c) => { if (on) d += `M${c + q} ${r + q}h1v1h-1z`; }));
  const label = escapeHtml(opts.label || "QR code");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="${label}"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// ---------- HTML (hub preview and public page) ----------
// Splits "E-212 “Far, Far Away”" into number and title so both lines line up like the sample.
export function splitHymnLine(v) {
  const t = str(v);
  const m = t.match(/^([A-Za-z]{1,2}-\S+)\s+(.+)$/);
  return m ? { num: m[1], title: m[2] } : { num: "", title: t };
}
function hymnBlockHtml(label, e, p) {
  const rows = [e, p].filter(x => str(x)).map(splitHymnLine);
  if (!rows.length) return "";
  return `<div class="sp-hymns"><div class="sp-label">${escapeHtml(label)}</div><div class="sp-hymn-lines">${rows.map(h =>
    `<div class="sp-hymn"><span class="sp-hymn-num">${escapeHtml(h.num)}</span><span class="sp-hymn-title">${escapeHtml(h.title)}</span></div>`).join("")}</div></div>`;
}
const rowHtml = (label, value) => (str(value) ? `<div class="sp-row"><div class="sp-label">${escapeHtml(label)}</div><div class="sp-value">${escapeHtml(value)}</div></div>` : "");
const barHtml = (title, dark) => `<div class="sp-bar${dark ? " sp-bar-dark" : ""}">${escapeHtml(title)}</div>`;
// Phone numbers become tap-to-call links on phones.
function phoneHtml(phone) {
  const digits = str(phone).replace(/[^0-9]/g, "");
  if (digits.length === 10 || (digits.length === 11 && digits[0] === "1")) {
    return `<a class="sp-tel" href="tel:+${digits.length === 10 ? "1" + digits : digits}">${escapeHtml(phone)}</a>`;
  }
  return escapeHtml(phone);
}

export function renderProgramHtml(raw, opts = {}) {
  const p = normalizeProgram(raw);
  // 1.3.65: opts.label (fixed-label translator), opts.dateLine, opts.enText (free text left in English, marked EN), opts.footerNote, opts.lang.
  const L = typeof opts.label === "function" ? opts.label : (s => s);
  const enMark = v => (opts.enText && opts.enText.has(str(v)) ? ' <span class="sp-en" lang="en" title="Shown in English">EN</span>' : "");
  const headerImg = opts.headerImg === undefined ? PROGRAM_HEADER_IMG : opts.headerImg;
  const left = [];
  left.push(barHtml(L("Order of Meeting"), true));
  left.push(`<div class="sp-rows">${rowHtml(L("Presiding"), p.presiding)}${rowHtml(L("Conducting"), p.conducting)}${rowHtml(L("Chorister"), p.chorister)}${rowHtml(L("Accompanist"), p.accompanist)}</div>`);
  left.push(barHtml(L("Announcements")));
  left.push(barHtml(L("Opening")));
  left.push(hymnBlockHtml(p.openingLabel, p.openingE, p.openingP) + `<div class="sp-rows">${rowHtml(L("Invocation"), p.invocation)}</div>`);
  if (p.showBusiness) left.push(barHtml(p.businessTitle));
  left.push(barHtml(L("Sacrament")));
  left.push(hymnBlockHtml(p.sacramentLabel, p.sacramentE, p.sacramentP));
  if (p.middleTitle || p.middle.length) {
    if (p.middleTitle) left.push(barHtml(p.middleTitle));
    left.push(`<div class="sp-middle">${p.middle.map(it => {
      if (it.kind === "text") return `<div class="sp-text">${escapeHtml(it.value)}${enMark(it.value)}</div>`;
      if (it.kind === "hymn") return hymnBlockHtml(it.label || "Hymn", it.e, it.p);
      return `<div class="sp-rows">${rowHtml(it.label, it.value)}</div>`;
    }).join("")}</div>`);
  }
  left.push(barHtml(L("Closing")));
  left.push(hymnBlockHtml(p.closingLabel, p.closingE, p.closingP) + `<div class="sp-rows">${rowHtml(L("Benediction"), p.benediction)}</div>`);

  const right = [];
  const qr = p.announcementQrUrl ? qrSvg(p.announcementQrUrl, { label: "Announcement QR code", qrLib: opts.qrLib }) : "";
  const annHtml = p.announcements.length
    ? p.announcements.map(a => { // 1.3.68: optional image, right-aligned beside the announcement text
      const inner = a.lines.length
      ? `<div class="sp-ann-title">${escapeHtml(a.title)}${enMark(a.title)}</div>${a.lines.map(l => `<div class="sp-ann-line">${escapeHtml(l)}${enMark(l)}</div>`).join("")}`
      : `<div class="sp-ann-line">${escapeHtml(a.title)}${enMark(a.title)}</div>`;
      return a.image
        ? `<div class="sp-ann sp-ann-withimg"><div class="sp-ann-txt">${inner}</div><img class="sp-ann-img" src="${a.image}" alt=""></div>`
        : `<div class="sp-ann">${inner}</div>`;
    }).join("")
    : `<div class="sp-ann"><div class="sp-ann-line sp-muted">${escapeHtml(L("No announcements this week."))}</div></div>`;
  right.push(`<section class="sp-panel sp-panel-ann"><h3 class="sp-panel-title">${escapeHtml(L("Announcements"))}</h3>${annHtml}${qr ? `<div class="sp-ann-qr">${qr}</div>` : ""}</section>`);
  if (p.fsHours.length || p.fsAddress) {
    right.push(`<section class="sp-panel"><h3 class="sp-panel-title">${escapeHtml(L("Family Search Center Hours"))}</h3><div class="sp-hours">${p.fsHours.map(h =>
      `<div class="sp-hours-row"><span class="sp-hours-day">${escapeHtml(h.day)}</span><span class="sp-hours-time">${escapeHtml(h.hours)}</span></div>`).join("")}</div>${p.fsAddress ? `<div class="sp-address">${escapeHtml(p.fsAddress)}</div>` : ""}</section>`);
  }
  if (p.missionaries.length) {
    right.push(`<section class="sp-panel"><h3 class="sp-panel-title">${escapeHtml(L("Full-Time Missionaries"))}</h3>${p.missionaries.map(m =>
      `<div class="sp-line">${escapeHtml(m.label)}${m.phone ? ` <span class="sp-dot">•</span> ${phoneHtml(m.phone)}` : ""}</div>`).join("")}</section>`);
  }
  if (p.contacts.length) {
    right.push(`<section class="sp-panel"><h3 class="sp-panel-title sp-panel-title-sm">${escapeHtml(L("Ward Contacts"))}</h3>${p.contacts.map(c =>
      `<div class="sp-contact"><div class="sp-contact-role">${escapeHtml(c.role)}</div><div class="sp-line">${escapeHtml(c.name)}${c.phone ? ` <span class="sp-dot">•</span> ${phoneHtml(c.phone)}` : ""}</div></div>`).join("")}</section>`);
  }
  const scripture = p.scriptureText
    ? `<footer class="sp-footer"><p>“${escapeHtml(p.scriptureText)}”${p.scriptureRef ? ` <span class="sp-ref">— ${escapeHtml(p.scriptureRef.toUpperCase())}</span>` : ""}</p></footer>`
    : `<footer class="sp-footer"></footer>`;
  return `<article class="sp-page"${opts.lang ? ` lang="${escapeHtml(opts.lang)}"` : ""} aria-label="${escapeHtml(L("Sacrament meeting program"))}">
  <header class="sp-header">
    <div class="sp-title-block">
      <h1 class="sp-ward">BLACKSTONE WARD</h1>
      <div class="sp-church">${escapeHtml(L("THE CHURCH OF JESUS CHRIST OF LATTER-DAY SAINTS"))}</div>
      <div class="sp-meeting">${escapeHtml(L("SACRAMENT MEETING"))}</div>
      <div class="sp-date">${escapeHtml(opts.dateLine || programDateLine(p))}</div>
      ${p.meetingLabel ? `<div class="sp-kind">${escapeHtml(p.meetingLabel.toUpperCase())}</div>` : ""}
    </div>
    ${headerImg ? `<img class="sp-header-img" src="${escapeHtml(headerImg)}" alt="The Church of Jesus Christ of Latter-day Saints. Come unto Christ.">` : ""}
  </header>
  <div class="sp-body">
    <div class="sp-left">${left.join("")}</div>
    <div class="sp-right">${right.join("")}</div>
  </div>
  ${scripture}${opts.footerNote ? `<p class="sp-mt-note">${escapeHtml(opts.footerNote)}</p>` : ""}
</article>`;
}

// ---------- PDF (jsPDF, Letter, points; origin top-left) ----------
const NAVY = [21, 60, 89];
const PANEL = [225, 237, 243];
const PANEL_ANN = [222, 235, 241];
const RULE = [166, 197, 217];
const PAGE_W = 612, PAGE_H = 792;
const L_X = 20, L_W = 335, R_X = 365, R_W = 226;
const BODY_TOP = 128, FOOTER_TOP = 737, BODY_BOTTOM = 727;

// 1.3.65: fixed-label translator for the PDF, set by buildProgramPdf for one synchronous build (identity = English).
let PL = s => s;
// Measures (draw = false) or draws (draw = true) the left column; k scales the vertical spacing (1 = the sample's spacing).
function layoutLeft(doc, p, k, draw) {
  let y = BODY_TOP;
  const bar = (title, dark) => {
    if (draw) {
      doc.setFillColor(...(dark ? NAVY : PANEL));
      doc.roundedRect(L_X, y, L_W, 22.5, 4, 4, "F");
      doc.setFont("times", "bold"); doc.setFontSize(10.5);
      doc.setTextColor(...(dark ? [255, 255, 255] : NAVY));
      doc.text(String(title).toUpperCase(), L_X + 11, y + 15);
    }
    y += 22.5;
  };
  const gap = n => { y += n * k; };
  const rows = list => {
    list.filter(([, v]) => str(v)).forEach(([label, value]) => {
      doc.setFont("helvetica", "normal"); doc.setFontSize(9.5);
      const wrapped = doc.splitTextToSize(str(value), 177);
      const h = (wrapped.length - 1) * 11.5 + 24 * k;
      if (draw) {
        doc.setTextColor(...NAVY);
        doc.setFont("helvetica", "bold"); doc.setFontSize(8);
        doc.text(String(label).toUpperCase(), 34, y + 16.5 * k);
        doc.setFont("helvetica", "normal"); doc.setFontSize(9.5);
        wrapped.forEach((w, i) => doc.text(w, 165, y + 16.5 * k + i * 11.5));
        doc.setDrawColor(...RULE); doc.setLineWidth(0.75);
        doc.line(34, y + h - k, 342, y + h - k);
      }
      y += h;
    });
  };
  const hymns = (label, e, pt) => {
    const hs = [e, pt].filter(x => str(x)).map(splitHymnLine);
    if (!hs.length) return false;
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5);
    const numW = Math.max(...hs.map(h => (h.num ? doc.getTextWidth(h.num) : 0)));
    let base = y + 19 * k;
    // 1.3.76 / Home 1.2.105 (Duane 2026-12-20): long hymn lines (e.g. English + Portuguese titles) wrap onto more lines instead of being cut off.
    const textX = 91 + (numW ? numW + 5.5 : 0);
    const maxW = 342 - textX;
    hs.forEach((h, i) => {
      const wrapped = doc.splitTextToSize(h.title, maxW);
      if (draw) {
        doc.setTextColor(...NAVY);
        if (i === 0) { doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.text(String(label), 34, base); }
        doc.setFont("helvetica", "normal"); doc.setFontSize(9.5);
        if (h.num) doc.text(h.num, 91, base);
        wrapped.forEach((line, j) => doc.text(line, textX, base + j * 11.5));
      }
      base += (wrapped.length - 1) * 11.5;
      if (i < hs.length - 1) base += 22 * k;
    });
    y = base + 9 * k;
    return true;
  };
  const text = v => {
    doc.setFont("times", "normal"); doc.setFontSize(10.5);
    const wrapped = doc.splitTextToSize(str(v), 300);
    const base = y + 19 * k;
    if (draw) { doc.setTextColor(...NAVY); wrapped.forEach((w, i) => doc.text(w, 34, base + i * 13)); }
    y = base + (wrapped.length - 1) * 13 + 9 * k;
  };

  bar(PL("Order of Meeting"), true); gap(1.5);
  rows([[PL("Presiding"), p.presiding], [PL("Conducting"), p.conducting], [PL("Chorister"), p.chorister], [PL("Accompanist"), p.accompanist]]);
  gap(9);
  bar(PL("Announcements")); gap(11.5);
  bar(PL("Opening"));
  hymns(p.openingLabel, p.openingE, p.openingP);
  rows([[PL("Invocation"), p.invocation]]);
  gap(10);
  if (p.showBusiness) { bar(p.businessTitle); gap(11.5); }
  bar(PL("Sacrament"));
  if (hymns(p.sacramentLabel, p.sacramentE, p.sacramentP)) gap(13); else gap(10);
  if (p.middleTitle || p.middle.length) {
    if (p.middleTitle) bar(p.middleTitle);
    p.middle.forEach(it => {
      if (it.kind === "text") text(it.value);
      else if (it.kind === "hymn") hymns(it.label || "Hymn", it.e, it.p);
      else rows([[it.label, it.value]]);
    });
    gap(18);
  }
  bar(PL("Closing"));
  hymns(p.closingLabel, p.closingE, p.closingP);
  rows([[PL("Benediction"), p.benediction]]);
  return y;
}

function layoutRight(doc, p, k, draw, qr) {
  let y = BODY_TOP;
  const IN = R_X + 12;
  const W = R_W - 24;
  const panel = (title, color, titleSize, body) => {
    const top = y;
    // 1.3.76 / Home 1.2.105 (Duane 2026-12-20): long panel titles (e.g. Portuguese "Horário do Centro de História da Família") wrap inside the panel.
    doc.setFont("times", "bold"); doc.setFontSize(titleSize);
    const titleLines = doc.splitTextToSize(String(title).toUpperCase(), W);
    const titleLH = titleSize + 2.5;
    const titleExtra = (titleLines.length - 1) * titleLH;
    const startY = top + 41 * k + titleExtra;
    const bottom = body(startY, false);
    if (draw) {
      doc.setFillColor(...color);
      doc.roundedRect(R_X, top, R_W, bottom - top, 6, 6, "F");
      doc.setFont("times", "bold"); doc.setFontSize(titleSize); doc.setTextColor(...NAVY);
      titleLines.forEach((line, i) => doc.text(line, IN, top + 18 + i * titleLH));
      doc.setDrawColor(...RULE); doc.setLineWidth(0.75);
      doc.line(IN, top + 24 + titleExtra, R_X + R_W - 12, top + 24 + titleExtra);
      body(startY, true);
    }
    y = bottom + 12.5;
  };
  const bodyFont = () => { doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...NAVY); };

  panel(PL("Announcements"), PANEL_ANN, 10.5, (y0, d) => {
    let b = y0;
    const qrSize = qr ? 52 : 0;
    const items = p.announcements.length ? p.announcements : [{ title: PL("No announcements this week."), lines: [] }];
    items.forEach((a, idx) => {
      if (idx) b += 17 * k;
      // 1.3.68: optional announcement image, right-aligned beside the text (the text wraps to its left).
      let img = null;
      if (a.image) {
        try {
          const pr = doc.getImageProperties(a.image);
          let iw = 62, ih = 62 * pr.height / pr.width;
          if (ih > 78) { ih = 78; iw = 78 * pr.width / pr.height; }
          img = { iw, ih, type: pr.fileType || "PNG" };
        } catch (_) { img = null; }
      }
      const top0 = b;
      const reserve = (qr ? qrSize + 6 : 0) + (img ? img.iw + 8 : 0);
      if (a.lines.length) {
        doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
        const t = doc.splitTextToSize(a.title, W - (img ? img.iw + 8 : 0));
        if (d) { doc.setTextColor(...NAVY); t.forEach((w, i) => doc.text(w, IN, b + i * 12)); }
        b += (t.length - 1) * 12 + 15.5 * k;
        bodyFont();
        a.lines.forEach((l, li) => {
          const w2 = doc.splitTextToSize(l, W - reserve);
          if (li) b += 12 * k;
          if (d) w2.forEach((w, i) => doc.text(w, IN, b + i * 12));
          b += (w2.length - 1) * 12;
        });
      } else {
        bodyFont();
        const w2 = doc.splitTextToSize(a.title, W - reserve);
        if (d) w2.forEach((w, i) => doc.text(w, IN, b + i * 12));
        b += (w2.length - 1) * 12;
      }
      if (img) {
        const iy = top0 - 8;
        if (d) { try { doc.addImage(a.image, img.type, IN + W - (qr ? qrSize + 6 : 0) - img.iw, iy, img.iw, img.ih); } catch (_) { /* unreadable image: text only */ } }
        b = Math.max(b, iy + img.ih - 2);
      }
    });
    let end = b + 14 * k;
    if (qr) {
      const qTop = Math.max(y0 - 6, end - qrSize - 2);
      if (d) drawQr(doc, qr, R_X + R_W - 8 - qrSize, qTop, qrSize, true);
      end = Math.max(end, qTop + qrSize + 6);
    }
    return end;
  });
  if (p.fsHours.length || p.fsAddress) {
    panel(PL("Family Search Center Hours"), PANEL, 10.5, (y0, d) => {
      let b = y0;
      bodyFont();
      p.fsHours.forEach((h, i) => { if (i) b += 16 * k; if (d) { doc.text(h.day, IN, b); doc.text(h.hours, IN + 77, b); } });
      if (p.fsAddress) { b += (p.fsHours.length ? 24 : 0) * k; if (d) doc.text(doc.splitTextToSize(p.fsAddress, W)[0] || "", IN, b); }
      return b + 17 * k;
    });
  }
  if (p.missionaries.length) {
    panel(PL("Full-Time Missionaries"), PANEL, 10.5, (y0, d) => {
      let b = y0;
      bodyFont();
      p.missionaries.forEach((m, i) => { if (i) b += 17 * k; if (d) doc.text(`${m.label}${m.phone ? "  •  " + m.phone : ""}`, IN, b); });
      return b + 17 * k;
    });
  }
  if (p.contacts.length) {
    panel(PL("Ward Contacts"), PANEL, 9.5, (y0, d) => {
      let b = y0 - 8 * k;
      p.contacts.forEach((c, i) => {
        if (i) b += 26.5 * k;
        if (d) { doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...NAVY); doc.text(c.role, IN, b); }
        bodyFont();
        if (d) doc.text(`${c.name}${c.phone ? "  •  " + c.phone : ""}`, IN, b + 13);
        b += 13;
      });
      return b + 24 * k;
    });
  }
  return y - 12.5;
}

function drawQr(doc, m, x, y, size, framed) {
  const n = m.length, q = framed ? 2 : 0, cell = size / (n + q * 2);
  doc.setFillColor(255, 255, 255);
  doc.rect(x, y, size, size, "F");
  if (framed) { doc.setDrawColor(0, 0, 0); doc.setLineWidth(1.2); doc.rect(x, y, size, size, "S"); }
  doc.setFillColor(0, 0, 0);
  m.forEach((row, r) => {
    let c = 0;
    while (c < n) {
      if (!row[c]) { c += 1; continue; }
      let e = c;
      while (e + 1 < n && row[e + 1]) e += 1;
      doc.rect(x + (q + c) * cell, y + (q + r) * cell, (e - c + 1) * cell + 0.05, cell + 0.05, "F");
      c = e + 1;
    }
  });
}

// Returns { doc, fit }. fit is false when the content would not fit on one page even at the tightest spacing.
export function buildProgramPdf(jsPDFCtor, raw, opts = {}) {
  const p = normalizeProgram(raw);
  PL = typeof opts.label === "function" ? opts.label : (s => s);
  const doc = new jsPDFCtor({ orientation: "portrait", unit: "pt", format: "letter" });
  const qr = p.announcementQrUrl ? qrMatrix(p.announcementQrUrl, opts.qrLib) : null;
  // Tighten vertical spacing (down to 70%) until each column ends above the footer.
  let kL = 1, kR = 1;
  while (kL > 0.7 && layoutLeft(doc, p, kL, false) > BODY_BOTTOM) kL -= 0.05;
  while (kR > 0.7 && layoutRight(doc, p, kR, false, qr) > BODY_BOTTOM) kR -= 0.05;
  const fit = layoutLeft(doc, p, kL, false) <= BODY_BOTTOM && layoutRight(doc, p, kR, false, qr) <= BODY_BOTTOM;

  doc.setTextColor(...NAVY);
  doc.setFont("times", "normal"); doc.setFontSize(24);
  doc.text("BLACKSTONE WARD", 180, 40, { align: "center" });
  doc.setFontSize(7);
  doc.text(PL("THE CHURCH OF JESUS CHRIST OF LATTER-DAY SAINTS"), 180, 59.5, { align: "center" });
  doc.setFontSize(10);
  const sm = PL("SACRAMENT MEETING"), cs = 3.6;
  const smW = doc.getTextWidth(sm) + cs * (sm.length - 1);
  doc.text(sm, 180 - smW / 2, 81, { charSpace: cs });
  doc.setFontSize(9);
  doc.text(opts.dateLine || programDateLine(p), 180, 100, { align: "center" });
  if (p.meetingLabel) { doc.setFont("times", "bold"); doc.setFontSize(8); doc.text(p.meetingLabel.toUpperCase(), 180, 114, { align: "center" }); }
  if (opts.headerImgData) {
    try { doc.addImage(opts.headerImgData, "JPEG", 362, 0, 250, 87.8); } catch (_) { /* image unavailable: the header text still prints */ }
  }
  layoutLeft(doc, p, kL, true);
  layoutRight(doc, p, kR, true, qr);

  doc.setFillColor(...NAVY);
  doc.rect(0, FOOTER_TOP, PAGE_W, PAGE_H - FOOTER_TOP, "F");
  if (p.scriptureText) {
    doc.setTextColor(255, 255, 255);
    doc.setFont("times", "italic"); doc.setFontSize(9.5);
    const ref = p.scriptureRef ? `  — ${p.scriptureRef.toUpperCase()}` : "";
    const full = `“${p.scriptureText}”`;
    let out;
    if (doc.getTextWidth(full + ref) <= 330) out = [full + ref];
    else {
      // Two balanced lines, the reference on the second (as in the sample).
      const words = full.split(" ");
      let best = null;
      for (let i = 1; i < words.length; i += 1) {
        const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ") + ref;
        const aw = doc.getTextWidth(a), bw = doc.getTextWidth(words.slice(i).join(" "));
        const diff = aw >= bw ? aw - bw : (bw - aw) * 3; // prefer a longer first line, as in the sample
        if (!best || diff < best.diff) best = { a, b, diff };
      }
      out = doc.splitTextToSize(best.a, 560).concat(doc.splitTextToSize(best.b, 560)).slice(0, 3);
    }
    const startY = out.length === 1 ? 767 : out.length === 2 ? 758 : 752;
    out.forEach((l, i) => doc.text(l, PAGE_W / 2, startY + i * 16, { align: "center" }));
  }
  if (opts.footerNote) {
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "normal"); doc.setFontSize(5.5);
    doc.text(String(opts.footerNote), PAGE_W / 2, 789.5, { align: "center" });
  }
  doc.setProperties({ title: `Blackstone Ward Sacrament Meeting — ${opts.dateLine || programDateLine(p)}`, subject: "Sacrament meeting program", creator: "Blackstone Ward Bishopric Hub" });
  PL = s => s;
  return { doc, fit };
}

// Loads a same-origin image as a data URL for jsPDF.
export async function loadImageDataUrl(url) {
  const res = await fetch(url, { cache: "force-cache" });
  if (!res.ok) throw new Error(`image ${res.status}`);
  const blob = await res.blob();
  return await new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

// Letter-size door poster: a big QR code to the public page plus its secret code (opts.url = programLink(token), required).
// The address is deliberately not printed as text: the link only works with the code, so people scan it.
// "December 13, 2026 Sacrament Meeting" from a YYYY-MM-DD date; "" when there is no valid date.
export function posterDateTitle(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  return MONTHS[Number(m[2]) - 1] + " " + Number(m[3]) + ", " + m[1] + " Sacrament Meeting";
}
export const POSTER_CAPTION = "Scan for today's Sacrament Program";
export function buildPosterPdf(jsPDFCtor, opts = {}) {
  const url = String(opts.url || "");
  if (!url.startsWith(PROGRAM_PUBLIC_URL + "?k=")) return null;
  const m = qrMatrix(url, opts.qrLib);
  const doc = new jsPDFCtor({ orientation: "portrait", unit: "pt", format: "letter" });
  // 1.3.64 (Duane 6:13 PM [pt955u]): "<Month D, YYYY> Sacrament Meeting" at the top of the Letter poster.
  const pt = opts.lang === "pt"; // 1.3.65: Portuguese poster (same code; the link adds &lang=pt)
  const posterTitle = pt ? posterDateTitlePt(opts.date) : posterDateTitle(opts.date);
  doc.setTextColor(...NAVY);
  if (posterTitle) {
    doc.setFont("times", "bold"); doc.setFontSize(26);
    doc.text(posterTitle, PAGE_W / 2, 62, { align: "center" });
  }
  doc.setFont("times", "normal"); doc.setFontSize(24);
  doc.text("BLACKSTONE WARD", PAGE_W / 2, posterTitle ? 96 : 84, { align: "center" });
  doc.setFontSize(9);
  doc.text(pt ? PT_LABELS["THE CHURCH OF JESUS CHRIST OF LATTER-DAY SAINTS"] : "THE CHURCH OF JESUS CHRIST OF LATTER-DAY SAINTS", PAGE_W / 2, posterTitle ? 112 : 104, { align: "center" });
  if (m) {
    const size = 400; // the page is white, so the quiet zone needs no fill (a fill here covered the title)
    drawQr(doc, m, (PAGE_W - size) / 2, posterTitle ? 140 : 140, size, false);
  }
  doc.setFont("helvetica", "bold"); doc.setFontSize(28);
  const caption = opts.caption || (pt ? POSTER_CAPTION_PT : POSTER_CAPTION);
  for (let fs = 28; fs > 18 && doc.getTextWidth(caption) > 560; fs -= 1) doc.setFontSize(fs - 1);
  doc.text(caption, PAGE_W / 2, 600, { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(13);
  doc.text(pt ? "Abra a câmera do celular e aponte para o código." : "Open your phone's camera and point it at the code.", PAGE_W / 2, 634, { align: "center" });
  doc.setFillColor(...NAVY);
  doc.rect(0, 742, PAGE_W, 50, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("times", "italic"); doc.setFontSize(12);
  doc.text(pt ? "Vinde a Cristo" : "Come unto Christ", PAGE_W / 2, 771, { align: "center" });
  doc.setProperties({ title: pt ? "Blackstone Ward — Cartaz QR do programa (português)" : "Blackstone Ward — Sacrament Program QR poster", creator: "Blackstone Ward Bishopric Hub" });
  return doc;
}

// ---------- Portuguese version (Bish 1.3.65 / Home 1.2.102, Duane 2026-12-12 [pt973u] [pt974u]) ----------
// The Portuguese lines live in sacrament_program_pt/<code> (same secret code as the English record). They are written only by
// the ward's Mac translator (local Gemma + guard checks + the approved-sentence list + the official scripture library); browsers
// only read them. A Portuguese line is shown only while its stored English text still equals the published English text, so an
// edited English program never shows stale Portuguese: that line simply stays in English (marked "EN") until the translator runs.
// Fixed labels below are code, not Gemma (glossary pt-labels_v2.json; Church Portuguese Handbook terms).
export const PT_LABELS = Object.freeze({
  "Order of Meeting": "Programa da reunião",
  "Presiding": "Presidindo",
  "Conducting": "Dirigindo",
  "Chorister": "Líder de música",
  "Accompanist": "Organista ou pianista",
  "Announcements": "Anúncios",
  "Opening": "Abertura",
  "Invocation": "Oração de abertura",
  "Sacrament": "Sacramento",
  "Closing": "Encerramento",
  "Benediction": "Oração de encerramento",
  "No announcements this week.": "Nenhum anúncio nesta semana.",
  "Family Search Center Hours": "Horário do Centro de História da Família",
  "Full-Time Missionaries": "Missionários de tempo integral",
  "Ward Contacts": "Contatos da ala",
  "THE CHURCH OF JESUS CHRIST OF LATTER-DAY SAINTS": "A IGREJA DE JESUS CRISTO DOS SANTOS DOS ÚLTIMOS DIAS",
  "SACRAMENT MEETING": "REUNIÃO SACRAMENTAL",
  "Sacrament meeting program": "Programa da reunião sacramental",
  // content labels the Sunday card and the dialog produce (used by the Mac translator)
  "Hymns": "Hinos",
  "Hymn": "Hino",
  "Ward / Stake Business": "Assuntos da ala e da estaca",
  "Speakers": "Oradores",
  "Speaker": "Orador",
  "Youth Speaker": "Orador jovem",
  "Musical Number": "Apresentação musical",
  "Closing Musical Number": "Apresentação musical de encerramento",
  "Intermediate Hymn": "Hino intermediário",
  "Fast Sunday": "Domingo de jejum",
  "Fast and Testimony Meeting": "Reunião de jejum e testemunhos",
  "Bearing of testimonies": "Prestação de testemunhos",
  "Special Meeting": "Reunião especial",
  "Primary Program": "Apresentação da Primária",
  "Ward Conference": "Conferência da ala",
  "English": "Inglês",
  "Portuguese": "Português",
  "Spanish": "Espanhol",
  "Ward Executive Secretary": "Secretário executivo da ala",
  "Executive Secretary": "Secretário executivo",
  "Ward Clerk": "Secretário da ala",
  "Elders Quorum": "Quórum de élderes",
  "Relief Society": "Sociedade de Socorro",
  "Sunday School": "Escola Dominical",
  "Primary": "Primária",
  "Young Women": "Moças",
  "Bishop": "Bispo",
  "Sunday": "Domingo",
  "Monday": "Segunda-feira",
  "Tuesday": "Terça-feira",
  "Wednesday": "Quarta-feira",
  "Thursday": "Quinta-feira",
  "Friday": "Sexta-feira",
  "Saturday": "Sábado"
});
const PT_LABELS_LC = new Map(Object.entries(PT_LABELS).map(([k, v]) => [k.toLowerCase(), v]));
// Fixed label in Portuguese, keeping the English casing style (ALL CAPS stays all caps). Unknown labels come back unchanged.
export function ptLabel(s) {
  const t = str(s);
  if (!t) return t;
  const v = PT_LABELS[t] ?? PT_LABELS_LC.get(t.toLowerCase());
  if (v === undefined) return t;
  return t === t.toUpperCase() && /[A-Z]/.test(t) ? v.toUpperCase() : v;
}
export const hasPtLabel = s => PT_LABELS_LC.has(str(s).toLowerCase());
export const PT_FOOTER_NOTE = "Tradução preparada com ajuda de computador. Em caso de dúvida, vale o texto em inglês.";
const PT_MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const PT_DAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
// "12:00 PM" -> "12h", "6:30 PM" -> "18h30" (Brazilian style, as the guard writes times). Anything else comes back unchanged.
export function ptClock(t) {
  const m = str(t).match(/^(\d{1,2}):(\d{2})\s*([AaPp])\.?\s*[Mm]\.?$/);
  if (!m) return str(t);
  let h = Number(m[1]) % 12;
  if (/p/i.test(m[3])) h += 12;
  return m[2] === "00" ? h + "h" : h + "h" + m[2];
}
// "2:00–4:00 PM" / "10:00 AM–1:00 PM" -> "14h–16h" / "10h–13h"; null when the text is not a plain time range.
export function ptHours(t) {
  const m = str(t).match(/^(\d{1,2}:\d{2})\s*([AaPp][Mm])?\s*[–-]\s*(\d{1,2}:\d{2})\s*([AaPp][Mm])$/);
  if (!m) return null;
  return ptClock(m[1] + " " + (m[2] || m[4])) + "–" + ptClock(m[3] + " " + m[4]);
}
// "DOMINGO, 13 DE DEZEMBRO DE 2026 • 12h"
export function programDateLinePt(p) {
  const iso = str(p?.date);
  const t = str(p?.time);
  let d = iso;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    d = (PT_DAYS[dt.getDay()] + ", " + dt.getDate() + " de " + PT_MONTHS[dt.getMonth()] + " de " + dt.getFullYear()).toUpperCase();
  }
  return t && t !== "TBD" ? d + " • " + ptClock(t) : d;
}
// "Reunião sacramental — 13 de dezembro de 2026" for the Portuguese door poster.
export function posterDateTitlePt(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  return "Reunião sacramental — " + Number(m[3]) + " de " + PT_MONTHS[Number(m[2]) - 1] + " de " + m[1];
}
export const POSTER_CAPTION_PT = "Escaneie para ver o programa de hoje";

// Every translatable text in a program, as { path, kind, value }. kind: "label" (fixed label table), "text" (free text: Gemma
// through the guard, or the approved-sentence list), "hours" (time range, converted by code), "scripture" / "scriptureRef"
// (official library only). Names, phone numbers, addresses, hymn lines and links are never listed: they are shown as published.
export const PT_PATH_SEP = ":";
export function programTextPaths(raw) {
  const p = normalizeProgram(raw);
  const out = [];
  const add = (path, kind, value) => { if (str(value)) out.push({ path: path.join(PT_PATH_SEP), kind, value: str(value) }); };
  add(["meetingLabel"], hasPtLabel(p.meetingLabel) ? "label" : "text", p.meetingLabel);
  add(["openingLabel"], "label", p.openingLabel);
  if (p.showBusiness) add(["businessTitle"], hasPtLabel(p.businessTitle) ? "label" : "text", p.businessTitle);
  add(["sacramentLabel"], "label", p.sacramentLabel);
  add(["middleTitle"], hasPtLabel(p.middleTitle) ? "label" : "text", p.middleTitle);
  p.middle.forEach((it, i) => {
    if (it.kind === "text") add(["middle", i, "value"], "text", it.value);
    else add(["middle", i, "label"], hasPtLabel(it.label) ? "label" : "text", it.label || (it.kind === "hymn" ? "Hymn" : ""));
  });
  add(["closingLabel"], "label", p.closingLabel);
  p.announcements.forEach((a, i) => {
    add(["announcements", i, "title"], "text", a.title);
    a.lines.forEach((l, j) => add(["announcements", i, "lines", j], "text", l));
  });
  p.fsHours.forEach((h, i) => { add(["fsHours", i, "day"], "label", h.day); add(["fsHours", i, "hours"], "hours", h.hours); });
  p.missionaries.forEach((m, i) => add(["missionaries", i, "label"], "label", m.label));
  p.contacts.forEach((c, i) => add(["contacts", i, "role"], "label", c.role));
  add(["scriptureText"], "scripture", p.scriptureText);
  add(["scriptureRef"], "scriptureRef", p.scriptureRef);
  return out;
}
function setAtPath(obj, path, value) {
  const keys = path.split(PT_PATH_SEP);
  let o = obj;
  for (let i = 0; i < keys.length - 1; i += 1) { o = o?.[keys[i]]; if (o == null) return false; }
  const last = keys[keys.length - 1];
  if (!(last in o)) return false;
  o[last] = value;
  return true;
}
// English program + Portuguese record -> { program (Portuguese where safe), enText (English free text left as is), translated, total }.
export function mergePortuguese(raw, ptDoc) {
  const p = normalizeProgram(raw);
  const lines = ptDoc && typeof ptDoc.lines === "object" && ptDoc.lines ? ptDoc.lines : {};
  const out = JSON.parse(JSON.stringify(p));
  const enText = new Set();
  let translated = 0, total = 0;
  programTextPaths(p).forEach(({ path, kind, value }) => {
    total += 1;
    // 1.3.65: the picker's Portuguese scripture (exact Church text) wins over the translator's line.
    if (path === "scriptureText" && p.scriptureTextPt && setAtPath(out, path, p.scriptureTextPt)) { translated += 1; return; }
    if (path === "scriptureRef" && p.scriptureRefPt && setAtPath(out, path, p.scriptureRefPt)) { translated += 1; return; }
    const ln = lines[path];
    if (ln && typeof ln.pt === "string" && str(ln.pt) && str(ln.en) === value && setAtPath(out, path, str(ln.pt))) { translated += 1; return; }
    if (kind === "label") { const v = ptLabel(value); if (v !== value && setAtPath(out, path, v)) { translated += 1; return; } }
    if (kind === "text" || kind === "scripture") enText.add(value);
  });
  return { program: out, enText, translated, total };
}
// For the Bishopric dialog: "ready" (Portuguese made from the published English), "stale" (made from an older publish), or "none".
export function ptStatus(published, ptDoc) {
  if (!published?.program || !ptDoc?.lines) return { state: "none", translated: 0, total: 0 };
  const pubMs = published.publishedAt?.toMillis ? published.publishedAt.toMillis() : 0;
  const srcMs = ptDoc.sourcePublishedAt?.toMillis ? ptDoc.sourcePublishedAt.toMillis() : 0;
  const m = mergePortuguese(published.program, ptDoc);
  return { state: pubMs && srcMs && srcMs < pubMs ? "stale" : "ready", translated: m.translated, total: m.total };
}


// ---------- Scripture picker (Bish 1.3.65, Duane 2026-12-12 10:24 PM) ----------
// Book / Chapter / Verse(s) dropdowns fill the English and Portuguese reference and the exact Church verse text. Book names and
// verse counts come from /data/scripture-books.json (no scripture text). The text itself is in Firestore scripture_chapters/<id>
// (one document per language and chapter, signed-in leaders only, no client writes), loaded on demand. The chosen text is stored in
// the published program record (scriptureText / scriptureRef and scriptureTextPt / scriptureRefPt), so the public page needs no access.
export const SCRIPTURE_COLLECTION = "scripture_chapters";
export const SCRIPTURE_BOOKS_URL = "/data/scripture-books.json";
export const SCRIPTURE_MAX_VERSES = 10;
export const SCRIPTURE_MAX_EN = 400;
export const SCRIPTURE_MAX_PT = 480;
// "eng_bofm_mosiah_2" / "por_nt_2-cor_13"
export const scriptureChapterId = (lang, key, chapter) => (lang === "pt" || lang === "por" ? "por" : "eng") + "_" + String(key).replace("/", "_") + "_" + Number(chapter);
// Portuguese verse numbers for an English verse range. Three known differences between the editions:
// 1 Samuel 20 (English 42 = Portuguese 42-43), 2 Corinthians 13 (English 12-13 = Portuguese 12; English 14 = Portuguese 13),
// 3 John 1 (English 14 = Portuguese 14-15).
export function ptVerseRange(key, chapter, from, to) {
  const k = key + "/" + Number(chapter);
  let a = Number(from), b = Number(to);
  if (k === "ot/1-sam/20" && b === 42) b = 43;
  if (k === "nt/3-jn/1" && b === 14) b = 15;
  if (k === "nt/2-cor/13") { const m = v => (v <= 12 ? v : v - 1); a = m(a); b = m(b); }
  return [a, b];
}
// "Mosiah 2:17" / "Mosias 2:17–18"
export function scriptureRefLabel(book, lang, chapter, from, to) {
  const name = (lang === "pt" ? book?.pt : book?.en) || book?.en || "";
  return name + " " + Number(chapter) + ":" + (Number(from) === Number(to) ? Number(from) : Number(from) + "\u2013" + Number(to));
}
// "Mosiah 2:17", "D&C 4:2-4", "Alma 32:21–23" -> { book, chapter, from, to } using the picker's book list; null if not understood.
export function parseScriptureRef(ref, books) {
  const m = str(ref).replace(/\s+/g, " ").match(/^(.+?)\s+(\d{1,3}):(\d{1,3})(?:\s*[\u2013\u2014-]\s*(\d{1,3}))?$/);
  if (!m || !Array.isArray(books)) return null;
  const nm = m[1].toLowerCase().replace(/\.$/, "");
  const book = books.find(b => [b.en, b.pt].concat(b.aliases || []).some(a => String(a).toLowerCase() === nm));
  if (!book) return null;
  const chapter = Number(m[2]), from = Number(m[3]), to = Number(m[4] || m[3]);
  if (chapter < 1 || chapter > book.chapters || from < 1 || to < from || to > (book.versesEn?.[chapter - 1] || 0)) return null;
  return { book, chapter, from, to };
}
// Joined verse text from a scripture_chapters document ({ verses: { "1": "...", ... } }); null if a verse is missing.
export function scriptureVersesText(chapterDoc, from, to) {
  const v = chapterDoc?.verses;
  if (!v || typeof v !== "object") return null;
  const out = [];
  for (let n = Number(from); n <= Number(to); n += 1) { const t = v[String(n)]; if (typeof t !== "string" || !t) return null; out.push(t); }
  return out.join(" ");
}

