'use strict';
// v1.4.19 (2026-12-25, Duane [pt1050u]): PII-guarded two-layer Q&A cache (in-memory LRU + server-only Firestore).
// Privacy rule: skip cache (neither read nor write) whenever a specific person's name or PII appears in the question or answer.
// Otherwise reuse exact and high-similarity semantic Q&As to speed up Horus responses.

const crypto = require('node:crypto');

const CACHE_COLLECTION = 'horus_qa_cache';
const SEMANTIC_CACHE_THRESHOLD = 0.95;
// 1.4.24: a paraphrase below 0.95 still hits when it scores >= 0.83 and leads the runner-up by >= 0.10 (needs at least 2 candidates).
const SEMANTIC_MARGIN_THRESHOLD = 0.83;
const SEMANTIC_MIN_MARGIN = 0.10;
const CACHE_MAX_ENTRIES = 500;
const CACHE_REFRESH_MS = 5 * 60 * 1000;

const sha256 = (s) => crypto.createHash('sha256').update(String(s || '')).digest('hex');

// Known capitalized Church / Handbook / Ward / calendar words that are NOT specific person names.
const ALLOWED_CAP_WORDS = new Set([
  // Church & deity
  'the', 'of', 'and', 'for', 'to', 'in', 'on', 'at', 'by', 'or', 'a', 'an',
  'church', 'jesus', 'christ', 'latter', 'day', 'latter-day', 'saints', 'saint', 'lds',
  'god', 'lord', 'savior', 'redeemer', 'heavenly', 'father', 'holy', 'ghost', 'spirit',
  'gospel', 'restoration', 'zion',
  // Scriptures & manuals
  'general', 'handbook', 'book', 'mormon', 'doctrine', 'covenants', 'pearl', 'great', 'price',
  'old', 'new', 'testament', 'bible', 'scripture', 'scriptures', 'section', 'sections', 'chapter', 'chapters',
  'come', 'follow', 'me', 'preach', 'my', 'strength', 'youth', 'fsy', 'efy',
  // Organizations, callings & priesthood
  'aaronic', 'melchizedek', 'priesthood', 'relief', 'society', 'elders', 'elder', 'quorum',
  'young', 'men', 'women', 'primary', 'sunday', 'school', 'seminary', 'institute',
  'first', 'presidency', 'twelve', 'apostles', 'apostle', 'seventy', 'presiding', 'bishopric',
  'bishop', 'stake', 'president', 'ward', 'branch', 'district', 'mission', 'area', 'high', 'council',
  'authority', 'authorities', 'patriarch', 'patriarchal', 'deacon', 'deacons', 'teacher', 'teachers',
  'priest', 'priests', 'executive', 'secretary', 'clerk', 'counselor', 'counselors', 'committee',
  'missionary', 'missionaries', 'full-time', 'service', 'senior', 'sister', 'sisters', 'brother', 'brothers',
  'member', 'members', 'non-member', 'non-members', 'ysa', 'sa', 'eq', 'rs', 'ym', 'yw', 'ss', 'mtc', 'byu', 'ces',
  // Ordinances, policies & meetings
  'baptism', 'confirmation', 'sacrament', 'meeting', 'meetings', 'testimony', 'fast', 'offering', 'offerings',
  'tithing', 'declaration', 'settlement', 'temple', 'recommend', 'endowment', 'sealing', 'blessing', 'blessings',
  'word', 'wisdom', 'law', 'chastity', 'ministering', 'conference', 'session', 'welfare', 'self-reliance',
  'family', 'history', 'familysearch', 'indexing', 'audit', 'membership', 'record', 'records',
  'leader', 'resources', 'lcr', 'missionary', 'training', 'center', 'cub', 'boy', 'girl', 'scouts', 'scout', 'scouting',
  // Local hubs & tech
  'blackstone', 'franklin', 'massachusetts', 'utah', 'salt', 'lake', 'city', 'united', 'states', 'america',
  'horus', 'hub', 'website', 'gen', 'org', 'portal', 'admin', 'planner', 'calendar', 'auction',
  'touch', 'face', 'id', 'passkey', 'zoom', 'google', 'drive', 'pdf', 'iphone', 'ipad', 'android', 'safari', 'chrome',
  // Days, months, holidays
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
  'christmas', 'easter', 'thanksgiving', 'halloween', 'memorial', 'independence', 'labor', 'year', 'eve'
]);

// Words commonly capitalized ONLY because they start a sentence or question.
const SENTENCE_STARTERS = new Set([
  'can', 'do', 'does', 'did', 'is', 'are', 'was', 'were', 'will', 'would', 'should', 'could', 'may', 'might', 'must',
  'what', 'when', 'where', 'who', 'whom', 'whose', 'which', 'why', 'how',
  'if', 'in', 'on', 'at', 'for', 'from', 'with', 'about', 'under', 'after', 'before', 'during', 'since', 'while',
  'please', 'tell', 'explain', 'describe', 'list', 'give', 'show', 'help', 'check', 'find',
  'my', 'our', 'your', 'their', 'his', 'her', 'its', 'the', 'a', 'an', 'this', 'that', 'these', 'those',
  'some', 'any', 'all', 'no', 'not', 'we', 'i', 'you', 'they', 'he', 'she', 'it', 'there', 'here', 'yes', 'no',
  'according', 'suppose', 'assuming', 'regarding',
  'be' // v1.4.23: list items such as "* Be Church members of record ..."
]);

// Non-name words that can legitimately follow a Church title (e.g. "Sister Missionaries", "President of the Church", "Brother of Jared").
const TITLE_NON_NAMES = new Set([
  'missionary', 'missionaries', 'quorum', 'church', 'ward', 'stake', 'branch', 'district', 'mission', 'area',
  'relief', 'primary', 'sunday', 'young', 'aaronic', 'melchizedek', 'general', 'temple', 'presidency', 'bishopric',
  'council', 'committee', 'counselor', 'counselors', 'jared', 'christ', 'god', 'jesus', 'lord', 'spirit',
  'and', 'or', 'of', 'in', 'to', 'for', 'at', 'on', 'is', 'are', 'was', 'were', 'can', 'may', 'must', 'should',
  'does', 'did', 'has', 'have', 'had', 'will', 'would', 'could', 'who', 'what', 'when', 'where', 'why', 'how'
]);

// v1.4.23 (2026-12-25, Duane [pt1060u]): exact multi-word Church / Handbook institutional phrases (departments, programs,
// forms, records, reports, apps, ordinance terms, and capitalized bold list labels) that are NOT person names.
// Matched only when the whole consecutive capitalized sequence equals the phrase, so a real name beside one
// (e.g. "Missionary Department Smith", "John Quarterly Report") is still caught by the unknown-word check.
const ALLOWED_CAP_PHRASES = new Set([
  // Departments, offices & apps
  'missionary department', 'member tools', 'church auditing department', 'temple department',
  'global services department', 'meetinghouse facilities department', 'gospel library', 'family services',
  // Records, forms, certificates & reports
  'child record form', 'blessing certificate', 'confirmation certificate', 'original certificate',
  'aaronic priesthood ordination record', 'melchizedek priesthood ordination record', 'individual ordinance summary',
  'quarterly report', 'ward directory', 'family tree',
  // Groups, callings & ordinance terms
  'young single adults', 'young single adult', 'single adults', 'single adult', 'general officers', 'area seventies',
  'priesthood ordination', 'priesthood ordinations', 'temple ordinances', 'eternal father',
  // Record annotations
  'move restrictions', 'move restriction', 'formal restrictions',
  // Capitalized bold list labels seen in Handbook answers
  'temporary attendance', 'temporary absence', 'care facilities', 'other assignments', 'other exceptions',
  'general exceptions', 'other options', 'witness testimony', 'formal church'
]);

// v1.4.23 (2026-12-25, Duane [pt1061u], scope [pt1062u]): published Church leaders and historical names that Horus answers
// may cite. Leaders are limited to Presidents of the Church, First Presidency counselors, and the Quorum of the Twelve
// Apostles (historical and current). Seventies, Area Seventies, the Presiding Bishopric, and General Officers are NOT included.
// Stored as written; a middle initial matches with or without its period.
const PUBLISHED_CHURCH_NAMES = [
  // Presidents of the Church
  'Joseph Smith', 'Brigham Young', 'John Taylor', 'Wilford Woodruff', 'Lorenzo Snow', 'Joseph F. Smith',
  'Heber J. Grant', 'George Albert Smith', 'David O. McKay', 'Joseph Fielding Smith', 'Harold B. Lee',
  'Spencer W. Kimball', 'Ezra Taft Benson', 'Howard W. Hunter', 'Gordon B. Hinckley', 'Thomas S. Monson',
  'Russell M. Nelson', 'Dallin H. Oaks',
  // First Presidency counselors and Quorum of the Twelve Apostles (historical and current)
  'Sidney Rigdon', 'Frederick G. Williams', 'Hyrum Smith', 'George A. Smith', 'Jedediah M. Grant',
  'Daniel H. Wells', 'George Q. Cannon', 'Anthon H. Lund', 'John Henry Smith',
  'Charles W. Penrose', 'Anthony W. Ivins', 'J. Reuben Clark', 'Stephen L. Richards', 'Henry D. Moyle',
  'Hugh B. Brown', 'N. Eldon Tanner', 'Marion G. Romney', 'James E. Faust', 'Henry B. Eyring',
  'Dieter F. Uchtdorf', 'D. Todd Christofferson',
  'Oliver Cowdery', 'David Whitmer', 'Parley P. Pratt', 'Orson Pratt', 'Orson Hyde', 'William E. McLellin',
  'Luke S. Johnson', 'Lyman E. Johnson', 'William Smith', 'John E. Page', 'John F. Boynton', 'Lyman Wight',
  'Amasa M. Lyman', 'Ezra T. Benson', 'Charles C. Rich', 'Franklin D. Richards', 'George Teasdale',
  'Heber C. Kimball', 'Orson F. Whitney', 'Abraham O. Woodruff', 'Rudger Clawson', 'Reed Smoot',
  'Hyrum M. Smith', 'George F. Richards', 'James E. Talmage',
  'Richard R. Lyman', 'Melvin J. Ballard', 'John A. Widtsoe', 'Joseph F. Merrill',
  'Charles A. Callis', 'Albert E. Bowen', 'Sylvester Q. Cannon',
  'Mark E. Petersen', 'Matthew Cowley', 'Delbert L. Stapley',
  'LeGrand Richards', 'Adam S. Bennion', 'Richard L. Evans', 'George Q. Morris',
  'Boyd K. Packer', 'Marvin J. Ashton', 'Bruce R. McConkie', 'L. Tom Perry', 'David B. Haight',
  'Neal A. Maxwell', 'M. Russell Ballard', 'Joseph B. Wirthlin', 'Richard G. Scott',
  'Robert D. Hales', 'Jeffrey R. Holland', 'David A. Bednar',
  'Quentin L. Cook', 'Neil L. Andersen', 'Ronald A. Rasband', 'Gary E. Stevenson',
  'Dale G. Renlund', 'Gerrit W. Gong', 'Ulisses Soares', 'Patrick Kearon'
];

// Restoration and scriptural historical names (Duane [pt1061u]).
const HISTORICAL_CHURCH_NAMES = [
  'Joseph Smith Jr', 'Joseph Smith Sr', 'Hyrum Smith', 'Emma Smith', 'Lucy Mack Smith', 'Samuel Smith',
  'Oliver Cowdery', 'Sidney Rigdon', 'Martin Harris', 'David Whitmer', 'John Whitmer', 'Mary Whitmer',
  'Parley P. Pratt', 'Orson Pratt', 'Eliza R. Snow', 'Newel K. Whitney', 'Edward Partridge',
  'John the Baptist', 'King Benjamin', 'Alma the Younger', 'Captain Moroni', 'Mormon', 'Moroni', 'Nephi',
  'Lehi', 'Samuel the Lamanite'
  // Single given names (John, Peter, Paul, James, Moses, Adam, ...) are deliberately NOT masked: alone they
  // are rarely flagged, and masking them would hide a member's first name (e.g. "John Quarterly Report").
];

// Surnames that identify exactly one published President / First Presidency counselor / Apostle AND are distinctive.
// Used only for "President <Surname>" / "Prophet <Surname>". Ambiguous or common surnames (Smith, Taylor, Young,
// Lee, Cook, Scott, Brown, Clark, Snow, Pratt, Richards, Perry, Grant, Benson, Kimball, Romney, Maxwell) are excluded,
// so "President Smith" stays blocked. Elder/Bishop/Brother/Sister + surname alone is never allowed by this list.
const PUBLISHED_LEADER_SURNAMES = new Set([
  'oaks', 'nelson', 'hinckley', 'monson', 'eyring', 'uchtdorf', 'christofferson', 'holland', 'bednar',
  'andersen', 'rasband', 'stevenson', 'renlund', 'gong', 'soares', 'kearon', 'packer', 'mckay', 'woodruff',
  'hunter', 'kimball', 'benson', 'faust', 'wirthlin', 'mcconkie', 'ballard', 'hales', 'ashton',
  'petersen', 'tanner', 'whitmer', 'cowdery', 'rigdon'
]);

function nameToPattern(name) {
  return name.split(/\s+/).map((tok) => {
    const esc = tok.replace(/\./g, '\\.');
    return /^[A-Z]\.$/.test(tok) ? esc.replace(/\\.$/, '\\.?') : esc;
  }).join('\\s+');
}

const PUBLISHED_NAME_ALT = [...new Set([...PUBLISHED_CHURCH_NAMES, ...HISTORICAL_CHURCH_NAMES])]
  .sort((a, b) => b.length - a.length)
  .map(nameToPattern)
  .join('|');
// Full published name, optional ", Jr."/" Jr.", optional possessive. Not part of a longer name.
const PUBLISHED_FULL_NAME_RE = new RegExp(
  '(?<![A-Za-z])(?:' + PUBLISHED_NAME_ALT + ')(?:\\s*,?\\s+(?:Jr|Sr)\\.?)?(?:[\'\\u2019]s)?(?![A-Za-z])',
  'g'
);
// Titles that may precede a published leader's full name.
const PUBLISHED_TITLE_BEFORE_RE = /\b(?:President|Pres\.|Elder|Prophet)\s+$/;
// Local/member titles: a published name right after one of these stays blocked (e.g. "Brother John Taylor").
const LOCAL_TITLE_BEFORE_RE = /\b(?:Brother|Bro\.|Sister|Sis\.|Bishop|Bp\.|Counselor|Patriarch|Mr\.?|Mrs\.?|Ms\.?|Miss|Dr\.?)\s+$/;
const PRESIDENT_SURNAME_RE = /\b(President|Pres\.|Prophet)\s+([A-Z][a-z-]{1,24})(?:['\u2019]s)?(?![A-Za-z])/g;

/**
 * v1.4.23: replace published leader / historical names with a neutral allowed word before the person-name checks.
 * - Full published names are masked unless immediately preceded by a local/member title (Brother, Sister, Bishop, ...).
 * - A preceding President/Elder/Prophet is masked together with a full published name.
 * - "President <Surname>" / "Prophet <Surname>" is masked only for distinctive surnames of published leaders.
 */
function maskPublishedChurchNames(text) {
  let s = String(text || '');
  PUBLISHED_FULL_NAME_RE.lastIndex = 0;
  let out = '';
  let last = 0;
  let m;
  while ((m = PUBLISHED_FULL_NAME_RE.exec(s)) !== null) {
    const start = m.index;
    const prev = s.slice(Math.max(0, start - 16), start);
    if (LOCAL_TITLE_BEFORE_RE.test(prev)) continue;
    let from = start;
    const tm = PUBLISHED_TITLE_BEFORE_RE.exec(prev);
    if (tm) from = start - tm[0].length;
    if (from < last) continue;
    out += s.slice(last, from) + 'church';
    last = start + m[0].length;
  }
  out += s.slice(last);
  s = out;
  s = s.replace(PRESIDENT_SURNAME_RE, (all, title, surname, offset, whole) => {
    if (!PUBLISHED_LEADER_SURNAMES.has(surname.toLowerCase())) return all;
    const prev = whole.slice(Math.max(0, offset - 16), offset);
    if (LOCAL_TITLE_BEFORE_RE.test(prev)) return all;
    return 'church';
  });
  return s;
}

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const PHONE_RE = /(?<!\d)(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]\d{3}[-.\s]\d{4}(?!\d)/;
const SSN_OR_MRN_RE = /\b(?:\d{3}-\d{2}-\d{4}|\d{3}-\d{4}-\d{4})\b/;
const LONG_DIGITS_RE = /(?<![\d.])\d{7,}(?![\d.])/;
const NUMERIC_DATE_RE = /\b(?:(?:0?[1-9]|1[0-2])[/-](?:0?[1-9]|[12]\d|3[01])[/-](?:19|20)?\d{2}|(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01]))\b/;
const DOB_PHRASE_RE = /\b(?:dob|date of birth|birth\s?date|born(?:\s+on)?|birthday)\b[^?.!]{0,30}(?:\b(?:19|20)\d{2}\b|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}\b)/i;
const ADDRESS_RE = /\b\d{1,6}\s+(?:[NSEW]\.?\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}\s+(?:St(?:reet)?|Ave(?:nue)?|Rd|Road|Dr(?:ive)?|Ln|Lane|Ct|Court|Way|Blvd|Boulevard|Pl(?:ace)?|Cir(?:cle)?|Pkwy|Parkway|Trl|Trail|Ter(?:race)?)\b/i;
const TITLED_NAME_RE = /\b(?:Brother|Bro\.|Sister|Sis\.|Elder|Bishop|Bp\.|President|Pres\.|Counselor|Patriarch|Mr\.?|Mrs\.?|Ms\.?|Miss|Dr\.?)\s+([A-Z][a-z'\u2019-]{1,24})(?:\s+([A-Z][a-z'\u2019-]{1,24}))?/g;
const ACTION_NAME_RE = /\b(?:for|about|baptize|baptizing|confirm|confirming|ordain|ordaining|interview|interviewing|bless|blessing|marry|sealing|seal|set apart|call|calling|release|releasing)\s+([A-Z][a-z'\u2019-]{2,24})\b/g;
const POSSESSIVE_NAME_RE = /(?<=\s)([A-Z][a-z'\u2019-]{2,24})['\u2019]s\b/g;
const CAP_SEQ_RE = /\b([A-Z][a-z'\u2019-]{1,24}(?:\s+[A-Z][a-z'\u2019-]{1,24})+)\b/g;

function cleanWord(w) {
  return String(w || '').replace(/['\u2019]s$/i, '').toLowerCase();
}

function isAllowedCapWord(w) {
  const c = cleanWord(w);
  if (!c) return true;
  if (ALLOWED_CAP_WORDS.has(c)) return true;
  // Hyphenated parts all allowed (e.g. "Full-Time", "Latter-day", "Non-Member")
  if (c.includes('-') && c.split('-').every((p) => !p || ALLOWED_CAP_WORDS.has(p))) return true;
  return false;
}

/**
 * Returns { blocked: boolean, reason: string | null }.
 * blocked === true means the text contains PII or a specific person's name and must NOT read from or write to cache.
 */
function containsPiiOrPersonName(text) {
  let s = String(text || ''); // v1.4.23: let, so published names can be masked below
  if (!s.trim()) return { blocked: false, reason: null };

  // v1.4.23: published Church leaders and historical names are not member PII (see maskPublishedChurchNames).
  s = maskPublishedChurchNames(s);

  if (EMAIL_RE.test(s)) return { blocked: true, reason: 'email' };
  if (PHONE_RE.test(s)) return { blocked: true, reason: 'phone' };
  if (SSN_OR_MRN_RE.test(s) || LONG_DIGITS_RE.test(s)) return { blocked: true, reason: 'id-number' };
  if (NUMERIC_DATE_RE.test(s) || DOB_PHRASE_RE.test(s)) return { blocked: true, reason: 'date-pii' };
  if (ADDRESS_RE.test(s)) return { blocked: true, reason: 'address' };

  // Titled person names: "Brother Smith", "Bishop Harris", "Sister Sarah Johnson", "Mr. Jones"
  TITLED_NAME_RE.lastIndex = 0;
  let m;
  while ((m = TITLED_NAME_RE.exec(s)) !== null) {
    const w1 = cleanWord(m[1]);
    if (!TITLE_NON_NAMES.has(w1) && !ALLOWED_CAP_WORDS.has(w1)) {
      return { blocked: true, reason: 'titled-name' };
    }
    if (m[2]) {
      const w2 = cleanWord(m[2]);
      if (!TITLE_NON_NAMES.has(w2) && !ALLOWED_CAP_WORDS.has(w2)) {
        return { blocked: true, reason: 'titled-name' };
      }
    }
  }

  // Mid-sentence possessive proper names: "... Sarah's baptism ..."
  POSSESSIVE_NAME_RE.lastIndex = 0;
  while ((m = POSSESSIVE_NAME_RE.exec(s)) !== null) {
    const w = cleanWord(m[1]);
    if (!isAllowedCapWord(w) && !SENTENCE_STARTERS.has(w)) {
      return { blocked: true, reason: 'person-name' };
    }
  }

  // Action/preposition + capitalized non-Church proper name: "for Sarah", "baptize Michael"
  ACTION_NAME_RE.lastIndex = 0;
  while ((m = ACTION_NAME_RE.exec(s)) !== null) {
    const w = cleanWord(m[1]);
    if (!isAllowedCapWord(w) && !SENTENCE_STARTERS.has(w)) {
      return { blocked: true, reason: 'person-name' };
    }
  }

  // Two+ consecutive capitalized words not in the Church/Handbook allowlist (stripping sentence-initial words).
  CAP_SEQ_RE.lastIndex = 0;
  while ((m = CAP_SEQ_RE.exec(s)) !== null) {
    const idx = m.index;
    // v1.4.23: a list item ("* Are Church members ..."), optionally bold, or a colon/semicolon clause starts a sentence too.
    const before = s.slice(Math.max(0, idx - 24), idx);
    const atSentenceStart = idx === 0
      || /[.!?\n]\s*$/.test(before)
      || /(?:^|[\n.!?:;])\s*(?:[-*+•]|\d{1,2}[.)])\s+(?:\*\*|__)?\s*$/.test(before)
      || /[:;]\s*(?:\*\*|__)?\s*$/.test(before);
    const words = m[1].split(/\s+/);
    const effective = (atSentenceStart && SENTENCE_STARTERS.has(cleanWord(words[0]))) ? words.slice(1) : words;
    if (effective.length >= 2 && ALLOWED_CAP_PHRASES.has(effective.map(cleanWord).join(' '))) {
      continue; // v1.4.23: exact institutional Handbook phrase, not a person name
    }
    if (effective.length >= 2) {
      const unknownCount = effective.filter((w) => !isAllowedCapWord(w)).length;
      if (unknownCount >= 1) {
        return { blocked: true, reason: 'person-name' };
      }
    } else if (effective.length === 1 && !atSentenceStart && !isAllowedCapWord(effective[0])) {
      return { blocked: true, reason: 'person-name' };
    }
  }

  return { blocked: false, reason: null };
}

function hasPiiOrPersonName(text) {
  return containsPiiOrPersonName(text).blocked;
}

function normalizeCacheKey(scope, question) {
  const normQ = String(question || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[?!.,;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return `${scope || 'mixed'}::${normQ}`;
}

function cacheKeyHash(scope, question) {
  return sha256(normalizeCacheKey(scope, question));
}

function computeCacheVersion(model, indexBuiltAt, promptText) {
  return `${model}|${indexBuiltAt || ''}|${sha256(promptText).slice(0, 12)}`;
}

function dotNormalized(a, b) {
  if (!a || !b || a.length !== b.length) return -1;
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

/**
 * Two-layer Q&A cache:
 * - Layer A: in-memory LRU Map (exact keyHash lookup + linear cosine scan for semantic hits)
 * - Layer B: server-only Firestore collection `horus_qa_cache` via Admin SDK (warm-loaded into Layer A)
 */
function createQaCache({
  db = null,
  maxEntries = CACHE_MAX_ENTRIES,
  refreshMs = CACHE_REFRESH_MS,
  semanticThreshold = SEMANTIC_CACHE_THRESHOLD,
  now = () => new Date(),
  log = () => {}
} = {}) {
  const entries = new Map(); // key: version + '|' + keyHash -> entry
  const loadedAtByVersion = new Map(); // version -> ms timestamp
  const inflightLoad = new Map(); // version -> Promise

  function evictIfNeeded() {
    while (entries.size > maxEntries) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) break;
      entries.delete(oldestKey);
    }
  }

  function touch(mapKey, entry) {
    entries.delete(mapKey);
    entries.set(mapKey, entry);
  }

  async function ensureLoaded(version) {
    if (!db || typeof db.collection !== 'function') return;
    const nowMs = now().getTime();
    const last = loadedAtByVersion.get(version) || 0;
    if (last && (nowMs - last) < refreshMs) return;
    if (inflightLoad.has(version)) return inflightLoad.get(version);

    const p = (async () => {
      try {
        const snap = await db.collection(CACHE_COLLECTION)
          .where('version', '==', version)
          .limit(maxEntries)
          .get();
        if (snap && Array.isArray(snap.docs)) {
          for (const doc of snap.docs) {
            const d = doc.data ? doc.data() : null;
            if (!d || d.version !== version || !d.keyHash || typeof d.answer !== 'string' || !d.answer) continue;
            const mapKey = `${version}|${d.keyHash}`;
            if (entries.has(mapKey)) continue;
            let vec = null;
            if (Array.isArray(d.vec) && d.vec.length > 0 && d.vec.every(Number.isFinite)) {
              vec = Float32Array.from(d.vec);
            }
            entries.set(mapKey, {
              version: d.version,
              scope: d.scope || 'mixed',
              keyHash: d.keyHash,
              answer: d.answer,
              sources: Array.isArray(d.sources) ? d.sources : [],
              truncated: Boolean(d.truncated),
              partial: Boolean(d.partial),
              covered: d.covered !== false,
              vec,
              updatedAt: Number(d.updatedAt) || nowMs
            });
          }
          evictIfNeeded();
        }
        loadedAtByVersion.set(version, now().getTime());
      } catch (e) {
        // Never fail a user request if Firestore cache load fails; retry after refreshMs.
        loadedAtByVersion.set(version, now().getTime());
        log('warn', { outcome: 'cache-load-err', err: e && e.code ? String(e.code).slice(0, 40) : 'error' });
      } finally {
        inflightLoad.delete(version);
      }
    })();

    inflightLoad.set(version, p);
    return p;
  }

  async function lookupExact(scope, question, version) {
    await ensureLoaded(version);
    const keyHash = cacheKeyHash(scope, question);
    const mapKey = `${version}|${keyHash}`;
    const entry = entries.get(mapKey);
    if (!entry || entry.version !== version) return null;
    touch(mapKey, entry);
    return { hit: 'exact', entry };
  }

  async function lookupSemantic(scope, qvec, version, threshold = semanticThreshold) {
    if (!qvec || !qvec.length) return null;
    await ensureLoaded(version);
    const sc = scope || 'mixed';
    let best = null;
    let bestKey = null;
    let bestCos = -1;
    let secondCos = -1;
    let candidateCount = 0;
    for (const [mapKey, entry] of entries.entries()) {
      if (entry.version !== version || entry.scope !== sc || !entry.vec) continue;
      candidateCount++;
      const cos = dotNormalized(entry.vec, qvec);
      if (cos > bestCos) {
        secondCos = bestCos;
        bestCos = cos;
        best = entry;
        bestKey = mapKey;
      } else if (cos > secondCos) {
        secondCos = cos;
      }
    }
    if (!best) return null;
    // 1.4.24: high-confidence direct hit (>= threshold, even with a single cached entry), or a clear
    // paraphrase (>= 0.83) that leads the runner-up by >= 0.10 when at least 2 candidates exist.
    const margin = bestCos - secondCos;
    const directHit = bestCos >= threshold;
    const marginHit = candidateCount >= 2 && bestCos >= SEMANTIC_MARGIN_THRESHOLD && margin >= SEMANTIC_MIN_MARGIN;
    if (!directHit && !marginHit) return null;
    touch(bestKey, best);
    return { hit: 'semantic', similarity: bestCos, margin: candidateCount >= 2 ? margin : null, entry: best };
  }

  function put({ scope, question, version, answer, sources, truncated = false, partial = false, covered = true, qvec = null }) {
    if (!version || !answer || !covered) return Promise.resolve(false);
    const sc = scope || 'mixed';
    const keyHash = cacheKeyHash(sc, question);
    const mapKey = `${version}|${keyHash}`;
    const updatedAt = now().getTime();
    const vecCopy = qvec && qvec.length ? Float32Array.from(qvec) : null;
    const entry = {
      version,
      scope: sc,
      keyHash,
      answer,
      sources: Array.isArray(sources) ? sources : [],
      truncated: Boolean(truncated),
      partial: Boolean(partial),
      covered: true,
      vec: vecCopy,
      updatedAt
    };
    touch(mapKey, entry);
    evictIfNeeded();

    if (!db || typeof db.collection !== 'function') return Promise.resolve(true);
    const docId = sha256(mapKey).slice(0, 40);
    return db.collection(CACHE_COLLECTION).doc(docId).set({
      version,
      scope: sc,
      keyHash,
      answer,
      sources: entry.sources,
      truncated: entry.truncated,
      partial: entry.partial,
      covered: true,
      vec: vecCopy ? Array.from(vecCopy) : null,
      updatedAt
    }).then(() => true).catch((e) => {
      log('warn', { outcome: 'cache-write-err', err: e && e.code ? String(e.code).slice(0, 40) : 'error' });
      return false;
    });
  }

  return {
    lookupExact,
    lookupSemantic,
    put,
    size: () => entries.size,
    clear: () => { entries.clear(); loadedAtByVersion.clear(); }
  };
}

module.exports = {
  CACHE_COLLECTION,
  SEMANTIC_CACHE_THRESHOLD,
  SEMANTIC_MARGIN_THRESHOLD,
  SEMANTIC_MIN_MARGIN,
  CACHE_MAX_ENTRIES,
  CACHE_REFRESH_MS,
  containsPiiOrPersonName,
  hasPiiOrPersonName,
  normalizeCacheKey,
  cacheKeyHash,
  computeCacheVersion,
  dotNormalized,
  createQaCache
};
