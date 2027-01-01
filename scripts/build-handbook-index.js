#!/usr/bin/env node
'use strict';
// Home functions 1.4.20 (2026-12-25, Duane [pt1054u]): verified General Handbook synthetic questions. `attachVerifiedQuestions()` attaches covered, non-PII
// verified questions (and paraphrase variants) from tests/eval/horus-verified-questions-eval.json onto matching section entries as `syntheticQuestions`
// (NEVER expected answers or Bishop notes; NEVER not_covered rows). `--verified-only` attaches them to the existing index without re-crawling or changing `builtAt`.
// Options: --verified-questions <path>, --verified-only.
// Home functions 1.4.17 (2026-12-08, Duane [pt905u] [pt906u]): supplementary Church documents. scripts/handbook-supplements.json holds the entries of a Church PDF that a
// Handbook section links to (first one: "Guiding Principles for Local Leaders", linked from 38.6.23). Every build appends them to the index (a rebuild never drops them), and
// `--supplements-only` re-merges them into the EXISTING index without crawling the Handbook again. Options: --supplements <path>, --supplements-only.
// Home functions 1.4.6 (2026-11-29, Duane t742u): heading parser also accepts id="p_XXXX" and <p class="title">
// (chart/table titles); DEFAULT_CHAPTERS adds the 14 chapters the October 2026 update changed that were not in the
// first set (5, 6, 8, 9, 13, 17, 19, 23, 24, 25, 27, 28, 36, 37).
// Home functions 1.4.1 (2026-11-27, Duane t631u 11:44 PM ET: list-aware, fuller excerpts so a section such as 38.3 keeps every
// list item; 1.4.0 cut it after the first). First built 1.4.0 (Duane go-ahead 10:20 PM ET, Q2 "YES"): builds the PRIVATE Handbook index used by
// functions/handbookAssistant.js. Output: functions/handbook-index.json (functions bundle only; never under public/).
// Reads the PUBLIC General Handbook (https://www.churchofjesuschrist.org/study/manual/general-handbook?lang=eng).
// Each entry: section number, title, chapter, canonical URL (with the #title_numberN or #p_XXXX anchor) and a SHORT excerpt.
// No secrets, no member data, no Firestore. Network: plain GETs of the public chapter pages, one at a time, ~1 s apart.
//
// Refresh (when the Church updates the Handbook, or monthly):
//   cd ~/Documents/0Church/Blackstone_Ward/zzWeb/BW_Home && node scripts/build-handbook-index.js
//   then review the summary it prints, bump the Home functions version, update CHANGELOG/PROJECT_STATE, run the tests,
//   and redeploy ONLY the function (separate approval): firebase deploy --only functions:handbookAssistant --project blackstoneward-b861c
// Options: --chapters 7,10,11  (override the chapter list)   --out <path>   --max-excerpt 1400 (soft cap; an open list may run to 1.6x)
// The second index (site help for blackstoneward.org and all hubs) is functions/site-help-index.json, edited by hand.
// How to refresh both: scripts/HORUS_INDEXES.md
// General Handbook tree data (2026-12-26, Duane [t1120u] [t1122u]): DEFAULT_CHAPTERS now covers ALL 39 chapters (0-38); the 5 chapters never in the
// allow-list (1, 2, 15, 16, 21) are added. Chapter 16 has no numbered subsections, so a chapter with no parsed sections gets ONE chapter-level entry
// (section = chapter number, excerpt = the chapter's own body text). The same run also writes the General Handbook tree structure JSON
// (scripts/gh-tree/gh-tree-structure.json; --tree-out <path>, --no-tree to skip): official groupings, every chapter + section heading (including parent
// headings that have no body text), parent links, short lead snippets, official URLs with anchors, per-node and overall SHA-256 hashes, builtAt and the
// updates-page date, with a safety count check. Private build data; never copy into public/.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BASE = 'https://www.churchofjesuschrist.org/study/manual/general-handbook';
// First set (Duane Q2): bishopric, youth, callings, interviews, meetings, records, finances, policies.
// 1.4.6 adds the October 2026 update chapters that were left out of that first set.
const DEFAULT_CHAPTERS = [
  '0-introductory-overview',
  '1-work-of-salvation-and-exaltation',      // added 2026-12-26 (all 39 chapters)
  '2-supporting-individuals-and-families',   // added 2026-12-26 (all 39 chapters)
  '3-priesthood-principles',
  '4-leadership-in-the-church-of-jesus-christ',
  '5-general-and-area-leadership',
  '6-stake-leadership',
  '7',                                   // Bishopric
  '8-elders-quorum',
  '9-relief-society',
  '10-aaronic-priesthood',
  '11-young-women',
  '12-primary',
  '13-sunday-school',
  '14-single-members',
  '15-seminaries-and-institutes',            // added 2026-12-26 (all 39 chapters)
  '16-living-the-gospel',                    // added 2026-12-26 (all 39 chapters; no numbered subsections)
  '17-teaching-the-gospel',
  '18-priesthood-ordinances-and-blessings',
  '19-music',
  '20-activities',
  '21-ministering',                          // added 2026-12-26 (all 39 chapters)
  '22-providing-for-temporal-needs',
  '23',                                  // Sharing the Gospel
  '24',                                  // Missionary Recommendations and Service
  '25-temple-and-family-history-work',
  '26-temple-recommends',
  '27-temple-ordinances-for-the-living',
  '28',                                  // Temple Ordinances for the Deceased
  '29-meetings-in-the-church',
  '30-callings-in-the-church',
  '31',                                  // Interviews
  '32-repentance-and-membership-councils',
  '33-records-and-reports',
  '34-finances-and-audits',
  '35',                                  // Care and Use of Meetinghouses
  '36-creating-changing-and-naming-new-units',
  '37-specialized-stakes-wards-and-branches',
  '38-church-policies-and-guidelines'
];

function arg(name, dflt) {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}
const CHAPTERS = String(arg('--chapters', '')).trim() ? arg('--chapters').split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_CHAPTERS;
const OUT = path.resolve(arg('--out', path.join(__dirname, '..', 'functions', 'handbook-index.json')));
const SUPPLEMENTS = path.resolve(arg('--supplements', path.join(__dirname, 'handbook-supplements.json')));
const SUPPLEMENTS_ONLY = process.argv.includes('--supplements-only');
const VERIFIED_QUESTIONS = path.resolve(arg('--verified-questions', path.join(__dirname, '..', 'tests', 'eval', 'horus-verified-questions-eval.json')));
const VERIFIED_ONLY = process.argv.includes('--verified-only');
// GH tree structure output (2026-12-26). Written by the same crawl as the index unless --no-tree.
const TREE_OUT = path.resolve(arg('--tree-out', path.join(__dirname, 'gh-tree', 'gh-tree-structure.json')));
const NO_TREE = process.argv.includes('--no-tree');
const TREE_MIN_NODES = 1400;          // 39 chapters + ~1,400 section headings (1,439 on 2026-12-26); a big drop means a parser failure
const TREE_MAX_DROP_RATIO = 0.02;     // fail if headings drop more than 2% versus the previous tree file
const INDEX_MAX_DROP_RATIO = 0.02;    // fail if index sections drop more than 2% versus the existing index
const SUMMARY_MAX = 240;             // short lead snippet for drill-down
// Soft cap per excerpt. Whole paragraphs / list items are kept (never cut mid-item); a list that is open at the cap is finished
// up to HARD_EXCERPT (1.6x) so a section like 38.3 keeps every circumstance. Only a single paragraph longer than the cap is cut.
const MAX_EXCERPT = Math.max(200, Math.min(2000, Number(arg('--max-excerpt', 1400)) || 1400));
const HARD_EXCERPT = Math.round(MAX_EXCERPT * 1.6);

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…' };
function decode(s) {
  return String(s)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENT[n.toLowerCase()] !== undefined ? ENT[n.toLowerCase()] : m));
}
const text = (html) => decode(String(html).replace(/<sup[^>]*>.*?<\/sup>/gs, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function shorten(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const dot = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  return (dot > max * 0.5 ? cut.slice(0, dot + 1) : cut.replace(/\s+\S*$/, '') + ' …').trim();
}

// List-aware excerpt: a section that fits the hard cap is kept whole; otherwise whole paragraphs and list items up to the soft cap; if the cap falls inside a list (its intro ends with
// ":" or the previous part is a list item) the remaining items are kept up to the hard cap. Never cuts mid-item, except a lone
// first paragraph longer than the cap (cut at a sentence). A dropped tail is marked with " …".
function assemble(parts, max, hard) {
  const list = (parts || []).filter((p) => p && p.t);
  if (!list.length) return '';
  const whole = list.reduce((n, p, i) => n + (i ? 1 : 0) + p.t.length, 0);
  if (whole <= hard) return list.map((p) => p.t).join(' '); // a section that fits the hard cap is kept whole (38.3, 38.3.1)
  const out = [];
  let len = 0;
  for (const p of list) {
    const add = (out.length ? 1 : 0) + p.t.length;
    const prev = out[out.length - 1];
    const inList = Boolean(prev) && p.li && (prev.li || /:$/.test(prev.t));
    if (len + add <= max || (inList && len + add <= hard)) { out.push(p); len += add; continue; }
    break;
  }
  if (!out.length) return shorten(list[0].t, max);
  const text = out.map((p) => p.t).join(' ');
  return out.length < list.length ? `${text} …` : text;
}

function parseChapter(html, slug) {
  const url = `${BASE}/${slug}?lang=eng`;
  const h1 = /<h1[^>]*>(.*?)<\/h1>/s.exec(html);
  const chapterNum = (/<p[^>]*class="title-number"[^>]*>(.*?)<\/p>\s*<h1/s.exec(html) || [])[1];
  const chapterTitle = text(h1 ? h1[1] : slug);
  const body = html.slice(h1 ? h1.index : 0);
  // 1.4.6: id may be title_numberN or p_XXXX (attribute order is not required). Title may be h2–h6 or <p class="title">.
  const re = /<p(?=[^>]*class="[^"]*\btitle-number\b[^"]*")(?=[^>]*\bid="([^"]+)")[^>]*>(.*?)<\/p>\s*(?:<h([2-6])[^>]*>(.*?)<\/h\3>|<p(?=[^>]*class="title(?:\s[^"]*)?")[^>]*>(.*?)<\/p>)/gs;
  const heads = [];
  let m;
  while ((m = re.exec(body))) heads.push({ anchor: m[1], section: text(m[2]).replace(/\.$/, ''), title: text(m[4] !== undefined ? m[4] : m[5]), start: m.index, end: re.lastIndex });
  const out = [];
  for (let i = 0; i < heads.length; i++) {
    const h = heads[i];
    if (!/^\d{1,2}(\.\d+){1,5}$/.test(h.section)) continue;
    const chunk = body.slice(h.end, i + 1 < heads.length ? heads[i + 1].start : body.length);
    const parts = [];
    const pre = /<(p|li)\b[^>]*>(.*?)<\/\1>/gs;
    let pm;
    while ((pm = pre.exec(chunk))) {
      if (/class="title-number"/.test(pm[0])) continue;
      const t = text(pm[2]);
      if (t) parts.push({ t, li: pm[1] === 'li' });
      if (parts.reduce((a, x) => a + x.t.length + 1, 0) > HARD_EXCERPT * 1.5) break;
    }
    const excerpt = assemble(parts, MAX_EXCERPT, HARD_EXCERPT);
    if (!excerpt) continue;
    out.push({ section: h.section, title: h.title, chapter: `${chapterNum ? text(chapterNum).replace(/\.$/, '') + '. ' : ''}${chapterTitle}`, url: `${url}#${h.anchor}`, excerpt });
  }
  return out;
}

// ---- General Handbook tree structure (2026-12-26) ----
const sha256 = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');

// Official General Handbook groupings, as listed on the Handbook contents page.
const OFFICIAL_GROUPS = [
  { id: 'group-0', label: '0. Introductory Overview', chapters: [0] },
  { id: 'group-doctrinal-foundation', label: 'Doctrinal Foundation', chapters: [1, 2, 3, 4] },
  { id: 'group-church-organization', label: 'Church Organization', chapters: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] },
  { id: 'group-work-of-salvation', label: 'God\u2019s Work of Salvation and Exaltation', subgroups: [
    { id: 'subgroup-living-the-gospel', label: 'Living the Gospel of Jesus Christ', chapters: [16, 17, 18, 19, 20] },
    { id: 'subgroup-caring-for-those-in-need', label: 'Caring for Those in Need', chapters: [21, 22] },
    { id: 'subgroup-inviting-all', label: 'Inviting All to Receive the Gospel', chapters: [23, 24] },
    { id: 'subgroup-uniting-families', label: 'Uniting Families for Eternity', chapters: [25, 26, 27, 28] }
  ] },
  { id: 'group-church-administration', label: 'Church Administration', chapters: [29, 30, 31, 32, 33, 34, 35, 36, 37, 38] }
];

function chapterHeader(html, slug) {
  const url = BASE + '/' + slug + '?lang=eng';
  const h1 = /<h1[^>]*>(.*?)<\/h1>/s.exec(html);
  const numRaw = (/<p[^>]*class="title-number"[^>]*>(.*?)<\/p>\s*<h1/s.exec(html) || [])[1];
  const anchor = (/<p[^>]*class="[^"]*\btitle-number\b[^"]*"[^>]*\bid="([^"]+)"[^>]*>\s*\d{1,2}\.\s*<\/p>\s*<h1/s.exec(html) || [])[1] || '';
  const number = numRaw ? text(numRaw).replace(/\.$/, '') : ((/^(\d{1,2})/.exec(slug) || [])[1] || '');
  return { url, h1, number, title: text(h1 ? h1[1] : slug), anchor, bodyStart: h1 ? h1.index + h1[0].length : 0 };
}

function leadParts(chunk) {
  const parts = [];
  const pre = /<(p|li)\b[^>]*>(.*?)<\/\1>/gs;
  let pm;
  while ((pm = pre.exec(chunk))) {
    if (/class="title-number"/.test(pm[0])) continue;
    const t = text(pm[2]);
    if (t) parts.push({ t, li: pm[1] === 'li' });
    if (parts.reduce((a, x) => a + x.t.length + 1, 0) > SUMMARY_MAX * 2) break;
  }
  return parts;
}

// Chapter with no numbered subsections (chapter 16): one chapter-level index entry from the chapter's own body text.
function chapterLevelEntry(html, slug) {
  const c = chapterHeader(html, slug);
  const body = html.slice(c.bodyStart);
  const stop = body.search(/<footer\b/);
  const parts = leadParts(stop > 0 ? body.slice(0, stop) : body);
  const excerpt = assemble(parts, MAX_EXCERPT, HARD_EXCERPT);
  if (!excerpt || !/^\d{1,2}$/.test(c.number)) return null;
  return { section: c.number + '.0', title: c.title, chapter: /* dotted id like every other index section, e.g. 16.0 */ c.number + '. ' + c.title, url: c.anchor ? c.url + '#' + c.anchor : c.url, excerpt };
}

// All headings of one chapter for the tree: the chapter itself plus every numbered section heading, including parent headings with no body text.
function parseChapterTree(html, slug) {
  const c = chapterHeader(html, slug);
  const h1Index = c.h1 ? c.h1.index : 0;
  const body = html.slice(h1Index);
  const re = /<p(?=[^>]*class="[^"]*\btitle-number\b[^"]*")(?=[^>]*\bid="([^"]+)")[^>]*>(.*?)<\/p>\s*(?:<h([2-6])[^>]*>(.*?)<\/h\3>|<p(?=[^>]*class="title(?:\s[^"]*)?")[^>]*>(.*?)<\/p>)/gs;
  const heads = [];
  let m;
  while ((m = re.exec(body))) heads.push({ anchor: m[1], section: text(m[2]).replace(/\.$/, ''), title: text(m[4] !== undefined ? m[4] : m[5]), start: m.index, end: re.lastIndex });
  const numbered = heads.filter((h) => /^\d{1,2}(\.\d+){1,5}$/.test(h.section));
  const chapterIntroEnd = numbered.length ? numbered[0].start : body.length;
  let introChunk = body.slice(Math.max(0, c.bodyStart - h1Index), chapterIntroEnd);
  const footerAt = introChunk.search(/<footer\b/);
  if (footerAt > 0) introChunk = introChunk.slice(0, footerAt);
  const chapterLead = leadParts(introChunk);
  const nodes = [{
    section: c.number, title: c.title, kind: 'chapter', chapter: Number(c.number), level: 0,
    parent: null, anchor: c.anchor, url: c.url, summary: shorten(chapterLead.map((p) => p.t).join(' '), SUMMARY_MAX)
  }];
  for (let i = 0; i < numbered.length; i++) {
    const h = numbered[i];
    let chunk = body.slice(h.end, i + 1 < numbered.length ? numbered[i + 1].start : body.length);
    const f = chunk.search(/<footer\b/);
    if (f > 0) chunk = chunk.slice(0, f);
    const own = leadParts(chunk);
    const parent = h.section.includes('.') ? h.section.slice(0, h.section.lastIndexOf('.')) : c.number;
    nodes.push({
      section: h.section, title: h.title, kind: 'section', chapter: Number(c.number), level: h.section.split('.').length - 1,
      parent, anchor: h.anchor, url: c.url + '#' + h.anchor,
      summary: own.length ? shorten(own.map((p) => p.t).join(' '), SUMMARY_MAX) : '', borrowed: !own.length
    });
  }
  // Parent headings with no body text of their own: borrow the first descendant's lead snippet.
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n.borrowed) { delete n.borrowed; continue; }
    delete n.borrowed;
    for (let j = i + 1; j < nodes.length && nodes[j].section.startsWith(n.section + '.'); j++) {
      if (nodes[j].summary) { n.summary = nodes[j].summary; n.summaryFrom = nodes[j].section; break; }
    }
  }
  const chap = nodes[0];
  if (!chap.summary) { // chapter with no intro text of its own: borrow the first section's lead snippet
    const d = nodes.slice(1).find((n) => n.summary);
    if (d) { chap.summary = d.summary; chap.summaryFrom = d.section; }
  }
  return { number: Number(c.number), slug, title: c.title, url: c.url, nodes };
}

function updatesPageDate(html) {
  const re = /<h2\b[^>]*>(.*?)<\/h2>/gs;
  let m;
  while ((m = re.exec(html))) {
    const t = text(m[1]);
    if (/^(January|February|March|April|May|June|July|August|September|October|November|December) \d{4}$/.test(t)) return t;
  }
  return '';
}

function buildTreeDoc(chapters, updatesDate, builtAt) {
  const byNum = new Map(chapters.map((c) => [c.number, c]));
  const flat = [];
  const chapterNode = (num, parentId) => {
    const c = byNum.get(num);
    if (!c) throw new Error('tree: chapter ' + num + ' was not fetched');
    const kids = new Map();
    const root = { ...c.nodes[0], id: c.nodes[0].section, parent: parentId, slug: c.slug, children: [] };
    kids.set(root.section, root);
    for (const n of c.nodes.slice(1)) {
      const node = { ...n, id: n.section, children: [] };
      const p = kids.get(n.parent) || root;
      if (!kids.has(n.parent)) node.parent = root.section;
      p.children.push(node);
      kids.set(n.section, node);
    }
    const walk = (node) => {
      node.hash = sha256([node.section, node.title, node.url, node.summary].join('\u0000'));
      flat.push(node);
      node.children.forEach(walk);
    };
    walk(root);
    return root;
  };
  const groupNode = (g, kind, parentId) => {
    const node = { id: g.id, kind, label: g.label, title: g.label, parent: parentId, children: [] };
    if (g.subgroups) node.children = g.subgroups.map((s) => groupNode(s, 'subgroup', g.id));
    else node.children = g.chapters.map((n) => chapterNode(n, g.id));
    node.hash = sha256([node.id, node.label].concat(node.children.map((x) => x.hash)).join('\u0000'));
    flat.push(node);
    return node;
  };
  const groups = OFFICIAL_GROUPS.map((g) => groupNode(g, 'group', null));
  const headingNodes = flat.filter((n) => n.kind === 'chapter' || n.kind === 'section');
  const counts = {
    groups: flat.filter((n) => n.kind === 'group').length,
    subgroups: flat.filter((n) => n.kind === 'subgroup').length,
    chapters: flat.filter((n) => n.kind === 'chapter').length,
    sectionHeadings: flat.filter((n) => n.kind === 'section').length,
    headings: headingNodes.length,
    nodes: flat.length
  };
  const contentHash = sha256(headingNodes.map((n) => n.section + '\u0000' + n.hash).sort().join('\n'));
  const strip = (n) => { const { children, ...rest } = n; return { ...rest, children: children.map(strip) }; };
  return {
    doc: {
      builtAt,
      source: BASE + '?lang=eng',
      updatesPage: BASE + '/summary-of-recent-updates?lang=eng',
      updatesPageDate: updatesDate,
      note: 'Structure of the public General Handbook for the private GH Tree Viewer (headings, official groupings, short lead snippets, official links). Private build data; never host publicly.',
      grouping: 'official',
      summaryMax: SUMMARY_MAX,
      counts,
      contentHash,
      groups: groups.map(strip)
    },
    counts
  };
}

function checkTreeCounts(counts, previous) {
  if (counts.chapters !== 39) throw new Error('tree safety check: ' + counts.chapters + ' chapters, expected 39');
  if (counts.headings < TREE_MIN_NODES) throw new Error('tree safety check: ' + counts.headings + ' headings, below the minimum ' + TREE_MIN_NODES);
  const prev = previous && previous.counts && previous.counts.headings;
  if (prev && counts.headings < prev * (1 - TREE_MAX_DROP_RATIO)) throw new Error('tree safety check: headings dropped from ' + prev + ' to ' + counts.headings);
}

// 1.4.17: supplement entries (a Church PDF that a Handbook section links to). Each is a normal index entry (section = "<parent>-<CODE>-<n>", e.g. 38.6.23-GP-1) with url = the document's own link,
// plus supplement: true, parent (the Handbook section it supplements), parentUrl (that section's Handbook link, taken from the index being built) and doc (the document title).
const SUPPLEMENT_ID_RE = /^\d{1,2}(\.\d+){1,5}-[A-Z]{2,4}-\d{1,2}$/;
const SUPPLEMENT_URL_RE = /^https:\/\/assets\.churchofjesuschrist\.org\/[A-Za-z0-9\/_.-]+\.pdf$/;
function loadSupplements(file, entries, hard) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const bySection = new Map(entries.map((e) => [e.section, e]));
  const out = [];
  for (const d of (Array.isArray(raw.supplements) ? raw.supplements : [])) {
    const parent = bySection.get(d.parent);
    if (!parent) throw new Error(`supplement parent ${d.parent} is not in the index`);
    if (!SUPPLEMENT_URL_RE.test(String(d.docUrl || ''))) throw new Error(`supplement docUrl for ${d.parent} must be an assets.churchofjesuschrist.org PDF`);
    for (const e of (Array.isArray(d.entries) ? d.entries : [])) {
      if (!SUPPLEMENT_ID_RE.test(String(e.id || '')) || !String(e.id).startsWith(`${d.parent}-`)) throw new Error(`bad supplement id ${e.id} (expected ${d.parent}-<CODE>-<n>)`);
      if (!e.title || !e.excerpt) throw new Error(`supplement ${e.id} needs a title and an excerpt`);
      if (e.excerpt.length > hard) throw new Error(`supplement ${e.id} excerpt is ${e.excerpt.length} characters (cap ${hard})`);
      if (bySection.has(e.id) || out.some((x) => x.section === e.id)) throw new Error(`duplicate section ${e.id}`);
      out.push({ section: e.id, title: e.title, chapter: d.chapter, url: d.docUrl, excerpt: e.excerpt, supplement: true, parent: d.parent, parentUrl: parent.url, doc: d.doc });
    }
  }
  return out;
}


// 1.4.20: attach verified public Handbook questions (and non-PII paraphrase variants) as `syntheticQuestions` on matching
// section entries to improve retrieval. Expected answers and Bishop notes are test-key only and are NEVER stored in the index.
function attachVerifiedQuestions(file, entries) {
  const cacheModPath = fs.existsSync(path.join(__dirname, '..', 'functions', 'handbookCache.js')) ? path.join(__dirname, '..', 'functions', 'handbookCache.js') : path.join(process.cwd(), 'functions', 'handbookCache.js');
  const { containsPiiOrPersonName } = require(cacheModPath);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const items = Array.isArray(raw.items) ? raw.items : [];
  const bySection = new Map(entries.map((e) => [e.section, e]));
  for (const e of entries) delete e.syntheticQuestions;
  const perSection = new Map();
  let coveredQuestionRows = 0;
  let skippedPii = 0;
  for (const item of items) {
    if (!item || item.kind !== 'covered') continue;
    const secs = (Array.isArray(item.expected) ? item.expected : []).filter((s) => bySection.has(s));
    if (!secs.length) continue;
    const candidates = [item.question, ...(Array.isArray(item.paraphraseVariants) ? item.paraphraseVariants : [])]
      .map((q) => String(q || '').trim())
      .filter(Boolean);
    const clean = [];
    for (const q of candidates) {
      if (containsPiiOrPersonName(q).blocked) { skippedPii++; continue; }
      clean.push(q);
    }
    if (!clean.length) continue;
    coveredQuestionRows++;
    for (const sec of secs) {
      let set = perSection.get(sec);
      if (!set) { set = new Set(); perSection.set(sec, set); }
      for (const q of clean) set.add(q);
    }
  }
  let attachedStrings = 0;
  for (const [sec, set] of perSection) {
    const arr = [...set];
    bySection.get(sec).syntheticQuestions = arr;
    attachedStrings += arr.length;
  }
  return {
    source: path.basename(file),
    updatedAt: new Date().toISOString(),
    coveredQuestionRows,
    attachedStrings,
    sectionsEnriched: perSection.size,
    skippedPii
  };
}

async function main() {
  if (VERIFIED_ONLY) {
    const cur = JSON.parse(fs.readFileSync(OUT, 'utf8'));
    const curEntries = Array.isArray(cur.entries) ? cur.entries : [];
    const meta = attachVerifiedQuestions(VERIFIED_QUESTIONS, curEntries);
    // Keep cur.builtAt unchanged so handbook-embeddings.f32 remains in sync (no excerpt text changed).
    fs.writeFileSync(OUT, JSON.stringify({ ...cur, syntheticQuestionsMeta: meta, entries: curEntries }) + '\n');
    console.log(`verified questions only: ${meta.coveredQuestionRows} covered rows (${meta.attachedStrings} unique strings) attached to ${meta.sectionsEnriched} sections (skipped PII: ${meta.skippedPii}) -> ${OUT}`);
    return;
  }
  if (SUPPLEMENTS_ONLY) {
    const cur = JSON.parse(fs.readFileSync(OUT, 'utf8'));
    const base = (cur.entries || []).filter((e) => !e.supplement);
    const sup = loadSupplements(SUPPLEMENTS, base, cur.maxExcerptHard || HARD_EXCERPT);
    fs.writeFileSync(OUT, JSON.stringify({ ...cur, builtAt: new Date().toISOString(), entries: [...base, ...sup] }) + '\n');
    console.log(`supplements only: ${base.length} Handbook sections kept as-is + ${sup.length} supplement entries -> ${OUT} (rebuild the embeddings next)`);
    return;
  }
  const entries = [];
  const summary = [];
  const treeChapters = [];
  for (const slug of CHAPTERS) {
    const url = `${BASE}/${slug}?lang=eng`;
    const r = await fetch(url, { headers: { 'User-Agent': 'BlackstoneWard-HandbookIndex/1.0 (ward website; manual refresh)' } });
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    const html = await r.text();
    let got = parseChapter(html, slug);
    if (!got.length) {
      const whole = chapterLevelEntry(html, slug); // chapter with no numbered subsections (chapter 16)
      if (whole) got = [whole];
    }
    if (!got.length) throw new Error(`No sections parsed from ${url} (page layout changed? check parseChapter).`);
    entries.push(...got);
    if (!NO_TREE) treeChapters.push(parseChapterTree(html, slug));
    summary.push(`${slug}: ${got.length} sections`);
    await new Promise((res) => setTimeout(res, 1000));
  }
  const seen = new Set();
  const unique = entries.filter((e) => (seen.has(e.section) ? false : seen.add(e.section)));
  const sup = loadSupplements(SUPPLEMENTS, unique, HARD_EXCERPT); // 1.4.17: kept through every rebuild
  const allEntries = [...unique, ...sup];
  const syntheticQuestionsMeta = fs.existsSync(VERIFIED_QUESTIONS) ? attachVerifiedQuestions(VERIFIED_QUESTIONS, allEntries) : undefined;
  const doc = {
    builtAt: new Date().toISOString(),
    source: `${BASE}?lang=eng`,
    note: 'Short excerpts of the public General Handbook for the private Handbook assistant index. Functions bundle only; never host publicly.',
    maxExcerpt: MAX_EXCERPT,
    maxExcerptHard: HARD_EXCERPT,
    chapters: CHAPTERS,
    ...(syntheticQuestionsMeta ? { syntheticQuestionsMeta } : {}),
    entries: allEntries
  };
  if (fs.existsSync(OUT)) {
    const prevIdx = JSON.parse(fs.readFileSync(OUT, 'utf8'));
    const prevSecs = new Set((prevIdx.entries || []).filter((e) => !e.supplement).map((e) => e.section));
    const newSecs = new Set(unique.map((e) => e.section));
    const dropped = [...prevSecs].filter((s) => !newSecs.has(s));
    if (unique.length < prevSecs.size * (1 - INDEX_MAX_DROP_RATIO)) throw new Error('index safety check: sections dropped from ' + prevSecs.size + ' to ' + unique.length + '; nothing written');
    if (dropped.length) console.log('note: ' + dropped.length + ' section(s) in the previous index are not in this build: ' + dropped.slice(0, 20).join(', ') + (dropped.length > 20 ? ' …' : ''));
  }
  let tree = null;
  if (!NO_TREE) {
    const ur = await fetch(BASE + '/summary-of-recent-updates?lang=eng', { headers: { 'User-Agent': 'BlackstoneWard-HandbookIndex/1.0 (ward website; manual refresh)' } });
    if (!ur.ok) throw new Error('HTTP ' + ur.status + ' for the updates page');
    const updatesDate = updatesPageDate(await ur.text());
    if (!updatesDate) throw new Error('Could not read the dated heading on the updates page');
    tree = buildTreeDoc(treeChapters, updatesDate, doc.builtAt);
    const previous = fs.existsSync(TREE_OUT) ? JSON.parse(fs.readFileSync(TREE_OUT, 'utf8')) : null;
    checkTreeCounts(tree.counts, previous);
  }
  fs.writeFileSync(OUT, JSON.stringify(doc) + '\n');
  if (tree) {
    fs.mkdirSync(path.dirname(TREE_OUT), { recursive: true });
    fs.writeFileSync(TREE_OUT, JSON.stringify(tree.doc, null, 1) + '\n');
  }
  console.log(summary.join('\n'));
  if (tree) console.log('tree: ' + tree.counts.chapters + ' chapters, ' + tree.counts.sectionHeadings + ' section headings, ' + tree.counts.headings + ' headings total, ' + tree.counts.nodes + ' nodes incl. ' + tree.counts.groups + ' groups + ' + tree.counts.subgroups + ' subgroups; updates page ' + tree.doc.updatesPageDate + '; hash ' + tree.doc.contentHash.slice(0, 12) + ' -> ' + TREE_OUT);
  console.log(`${unique.length} sections + ${sup.length} supplement entries, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB -> ${OUT}`);
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
module.exports = { parseChapter, shorten, assemble, decode, DEFAULT_CHAPTERS, loadSupplements, attachVerifiedQuestions, parseChapterTree, chapterLevelEntry, buildTreeDoc, checkTreeCounts, updatesPageDate, OFFICIAL_GROUPS };
