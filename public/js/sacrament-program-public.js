// Home 1.2.101 (Duane 2026-12-12 [pt948u]): Sacrament Program page (/program?k=<code>).
// Home 1.2.102 (Duane 2026-12-12 [pt973u] [pt974u]): Portuguese version. English | Português switch when a Portuguese record exists
// (sacrament_program_pt/<code>, written only by the ward's Mac translator). Opens in English unless "&lang=pt" is in the link, the
// visitor chose Português before on this phone, or the phone's language is Portuguese. Lines the translator could not translate
// safely stay in English and carry a small "EN" mark; a computer-assisted translation note is shown under the program.
// The QR code on the chapel doors opens this page with a secret code. No valid code, no Firestore, nothing loaded.
// The record is sacrament_program_public/<code>: get-only (the collection cannot be listed), written only by the General Bishopric.
import * as SP from "./sacrament-program-core.js?v=1.2.105";

// Same web config and project (blackstoneward-b861c) as the rest of the ward site (js/home.js).
const firebaseConfig = {
      apiKey: 'AIzaSyDrWB07WNqObtjiZb_NntJQZ0dhHyLRBas',
      authDomain: 'blackstoneward-b861c.firebaseapp.com',
      projectId: 'blackstoneward-b861c',
      storageBucket: 'blackstoneward-b861c.firebasestorage.app'
    };

const NEUTRAL = "Scan the QR code in the chapel to open the sacrament program.";
const LANG_KEY = "bwProgramLang_v1";
const UI = {
  en: { sub: "Sacrament Meeting Program", view: "View PDF", download: "Download PDF", pending: "", doc: "Sacrament Program" },
  pt: { sub: "Programa da reunião sacramental", view: "Ver PDF", download: "Baixar PDF", pending: "A versão em português ainda não está pronta. Mostrando o programa em inglês.", doc: "Programa da reunião sacramental" }
};
const $ = id => document.getElementById(id);
let current = null;   // English program (normalized)
let ptDoc = null;     // Portuguese record, or null
let lang = "en";
let headerImg = null;
function status(msg) { const el = $("pp-status"); if (el) { el.textContent = msg || ""; el.classList.toggle("hidden", !msg); } }

function fitDesktop() {
  const wrap = $("pp-program");
  const page = wrap?.querySelector(".sp-page");
  if (!wrap || !page) return;
  if (window.innerWidth <= 660) { page.style.transform = ""; wrap.style.height = ""; return; }
  const scale = Math.min(1.35, (wrap.clientWidth - 8) / 612);
  page.style.transform = `scale(${scale})`;
  page.style.transformOrigin = "top center";
  wrap.style.height = `${Math.ceil(page.offsetHeight * scale) + 8}px`;
}

// jsPDF is fetched only after a valid program has loaded.
function loadJsPdf() {
  if (window.jspdf?.jsPDF) return Promise.resolve(true);
  return new Promise(resolve => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
    s.referrerPolicy = "no-referrer";
    s.onload = () => resolve(!!window.jspdf?.jsPDF);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}

const hasPt = () => !!(ptDoc && ptDoc.lines && Object.keys(ptDoc.lines).length);
// What to render for the chosen language: { program, opts }.
function view() {
  if (lang !== "pt" || !hasPt()) return { program: current, opts: {} };
  const m = SP.mergePortuguese(current, ptDoc);
  return { program: m.program, opts: { label: SP.ptLabel, dateLine: SP.programDateLinePt(m.program), enText: m.enText, footerNote: SP.PT_FOOTER_NOTE, lang: "pt" } };
}

async function pdf() {
  if (!current || !(await loadJsPdf())) return null;
  if (headerImg === null) { try { headerImg = await SP.loadImageDataUrl(SP.PROGRAM_HEADER_IMG); } catch (_) { headerImg = ""; } }
  const v = view();
  return SP.buildProgramPdf(window.jspdf.jsPDF, v.program, { ...v.opts, enText: undefined, headerImgData: headerImg || undefined }).doc;
}

function render() {
  if (!current) return;
  const v = view();
  const shownLang = v.opts.lang || "en";
  $("pp-program").innerHTML = SP.renderProgramHtml(v.program, v.opts);
  $("pp-program").querySelector(".sp-page")?.classList.add("sp-responsive");
  document.documentElement.lang = shownLang === "pt" ? "pt-BR" : "en";
  const t = UI[shownLang];
  const sub = $("pp-sub"); if (sub) sub.textContent = t.sub;
  const bv = $("pp-open-pdf"); if (bv) bv.textContent = t.view;
  const bd = $("pp-download"); if (bd) bd.textContent = t.download;
  document.title = shownLang === "pt"
    ? `${t.doc} — ${SP.programDateLinePt({ date: current.date })} — Blackstone Ward`
    : `Sacrament Program — ${SP.programDateLine({ date: current.date })} — Blackstone Ward`;
  const sw = $("pp-lang");
  if (sw) {
    sw.classList.toggle("hidden", !hasPt());
    sw.querySelectorAll("button[data-lang]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lang === shownLang)));
  }
  status(lang === "pt" && !hasPt() ? UI.pt.pending : "");
  fitDesktop();
}

function initialLang() {
  const q = (new URLSearchParams(window.location.search).get("lang") || "").toLowerCase();
  if (q === "pt" || q === "en") return q;
  try { const s = localStorage.getItem(LANG_KEY); if (s === "pt" || s === "en") return s; } catch (_) { /* storage unavailable */ }
  const langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ""]).map(x => String(x).toLowerCase());
  return langs[0] && langs[0].startsWith("pt") ? "pt" : "en";
}

async function load() {
  const k = new URLSearchParams(window.location.search).get("k") || "";
  if (!SP.isValidProgramToken(k)) { status(NEUTRAL); return; }
  status("Loading the program…");
  try {
    const { initializeApp } = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js");
    const { getFirestore, doc, getDoc } = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js");
    const db = getFirestore(initializeApp(firebaseConfig, "sacrament-program"));
    const snap = await getDoc(doc(db, SP.PROGRAM_COLLECTION, k));
    if (!snap.exists() || !snap.data()?.program) { status(NEUTRAL); return; }
    current = SP.normalizeProgram(snap.data().program);
    // Portuguese lines (optional): missing, unreadable or empty simply means English only.
    try { const ps = await getDoc(doc(db, SP.PROGRAM_PT_COLLECTION, k)); ptDoc = ps.exists() ? ps.data() : null; } catch (_) { ptDoc = null; }
    lang = initialLang();
    $("pp-actions")?.classList.remove("hidden");
    status("");
    render();
  } catch (e) {
    status("The program could not be loaded. Check your connection and refresh the page.");
  }
}

$("pp-lang")?.addEventListener("click", e => {
  const b = e.target.closest("button[data-lang]");
  if (!b) return;
  lang = b.dataset.lang === "pt" ? "pt" : "en";
  try { localStorage.setItem(LANG_KEY, lang); } catch (_) { /* storage unavailable */ }
  render();
});
$("pp-download")?.addEventListener("click", async () => {
  const d = await pdf();
  if (d) d.save(SP.programFileName(current).replace(/\.pdf$/, view().opts.lang === "pt" ? "_pt.pdf" : ".pdf"));
});
$("pp-open-pdf")?.addEventListener("click", async () => {
  const w = window.open("", "_blank");
  const d = await pdf();
  if (!d) { if (w) w.close(); return; }
  const url = d.output("bloburl");
  if (w) w.location.href = url; else window.location.href = url;
});
window.addEventListener("resize", fitDesktop);
load();
