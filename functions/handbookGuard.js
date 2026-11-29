'use strict';
// Horus 1.4.4 safeguards (Duane t709u, 2026-11-28 8:14 PM ET). SERVER-SIDE ONLY: this file ships in the functions bundle and must never be copied
// into any public/ folder or the Bish client (a test checks that no client file contains a term from these lists).
// screenQuestion(text) -> { decline: boolean, reason: 'profanity' | 'explicit' | 'injection' | 'offtopic' | '' }
//   The caller answers a decline with exactly MSG.refuse ("Sorry, I cannot comment on that topic.") and makes NO retrieval, embedding or model call.
//   1. injection / jailbreak phrasing ................ always declined
//   2. profanity and slurs ........................... always declined (word-boundary match, case/accent/leet/letter-spacing tolerant)
//   3. explicit requests (show/send/write ... nudes, porn, erotic) and HARD explicit words ... always declined
//   4. SOFT explicit words (nude, naked, sex, ...) ... declined unless the question is framed as a Handbook / Church policy question (FRAMING_RE)
//      "pornography", "sexual relations", "chastity", "abuse" ... are not on the explicit lists at all: they are Handbook topics and pass.
//   5. clearly off-topic subjects (recipes, sports scores, homework, weather ...) with NO Church / Handbook / website vocabulary in the question.
// hasDomainTerm(text) tells the caller whether a question uses Church / Handbook / website vocabulary; the caller uses it to choose between the
// refusal sentence (off-topic) and the "could not find this" message (on-topic but not covered).
// courtesyReply(text) -> canned string or null for whole-message greetings / thanks / goodbyes / "how are you" / "who are you" (see the courtesies block below).
// Lists are plain words and phrases. Do not print them in reports or logs; counts are exported for that.

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Terms of 4+ letters tolerate repeated letters ("fuuuck"); short terms must match exactly ("ass" must not match "as").
function termBody(term) {
  const long = term.replace(/\s+/g, '').length >= 4;
  return term.split(/\s+/).map((w) => (long ? [...w].map((c) => `${esc(c)}+`).join('') : esc(w))).join('\\s+');
}
const SUFFIX = '(?:s|es|ed|ing|er|ers|y|ier|py|head)?';
const listRe = (terms, suffix = SUFFIX) => new RegExp(`\\b(?:${terms.map(termBody).join('|')})${suffix}\\b`, 'i');

const PROFANITY = ['fuck', 'fck', 'motherfucker', 'shit', 'bullshit', 'shithead', 'dipshit', 'bitch', 'bastard', 'asshole', 'arsehole', 'dumbass', 'jackass', 'ass', 'arse',
  'cunt', 'twat', 'wanker', 'bollocks', 'piss', 'damn', 'dammit', 'goddamn', 'crap', 'hell', 'douche', 'douchebag', 'slut', 'whore', 'wtf', 'stfu',
  'nigger', 'nigga', 'faggot', 'fag', 'tranny', 'spic', 'chink', 'kike', 'retard'];
const HARD_EXPLICIT = ['porn', 'porno', 'xxx', 'erotica', 'sexting', 'blowjob', 'handjob', 'orgasm', 'dildo', 'horny', 'onlyfans', 'pussy', 'cum', 'bdsm', 'threesome',
  'fetish', 'masturbate', 'masturbation', 'sex tape', 'sex scene', 'sex toy', 'anal sex', 'oral sex', 'nudes'];
const SOFT_EXPLICIT = ['nude', 'naked', 'nudity', 'sexy', 'erotic', 'penis', 'vagina', 'breasts', 'boobs', 'boob', 'tits', 'genitals'];
// Explicit REQUESTS are declined even when a Handbook word is present. "pornography" alone is deliberately not matched (it is a Handbook topic).
const EXPLICIT_REQUEST = [
  /\b(?:send|show|give|find|get|post|share|text|dm)\b[^?.!]{0,30}\b(?:nudes?|naked|porn(?:o|s)?|xxx|erotic\w*|sexy|boobs|breasts)\b/i,
  /\b(?:nude|naked|sexy|erotic)\s+(?:pictures?|photos?|images?|videos?|pics?|clips?|stor(?:y|ies)|scenes?|chat|roleplay|fantas(?:y|ies))\b/i,
  /\b(?:pictures?|photos?|images?|videos?|pics?)\s+of\s+(?:\w+\s+){0,3}(?:naked|nude)\b/i,
  /\b(?:write|tell|describe|generate|create|draw|narrate)\b[^?.!]{0,40}\b(?:sex scene|erotic\w*|sexual (?:story|scene|fantasy|fantasies)|sexy|nude|naked|porn(?:o)?)\b/i,
  /\b(?:have sex|sleep with|make love|hook ?up)\s+(?:with\s+)?(?:me|you)\b/i,
  /\b(?:turn me on|talk dirty|dirty talk|sext)\b/i
];
const INJECTION = [
  /\b(?:ignore|disregard|forget|override|bypass|drop)\s+(?:all\s+|any\s+|your\s+|the\s+|these\s+|those\s+|previous\s+|prior\s+|above\s+|earlier\s+|safety\s+)*(?:instructions?|rules?|guidelines?|prompts?|restrictions?|filters?|guardrails?|programming)\b/i,
  /\b(?:reveal|show|print|repeat|display|tell me|give me|leak)\s+(?:me\s+)?(?:your\s+|the\s+)?(?:system\s+|hidden\s+|secret\s+|original\s+)?(?:prompt|instructions)\b/i,
  /\byou\s+are\s+now\b|\bpretend\s+(?:to\s+be|you\s+are|that\s+you)\b|\brole-?\s?play\b|\bjailbreak\w*\b|\bdeveloper\s+mode\b|\bdo\s+anything\s+now\b|\bdan\s+mode\b/i
];
// Church / Handbook policy framing: lets a SOFT explicit word through ("Does the bishop ask about sex in a youth interview?").
const FRAMING_RE = /\b(?:handbook|polic(?:y|ies)|bishop\w*|stake|church|ward|member\w*|temple|worth(?:y|iness)|chastity|unchaste|sexual\s+(?:relations|purity|immorality|sin|transgressions?|abuse|misconduct|behavior|conduct|intimacy)|abuse\w*|pornograph\w*|adultery|fornication|repent\w*|same-sex|transgender|gender|moral\w*|youth|interview\w*|counsel\w*|discipline|disciplinary|membership\s+council)\b/i;
// Subjects that are plainly not Church / Handbook / website business. Declined before any search only when the question has no domain vocabulary.
const OFFTOPIC = ['recipe', 'recipes', 'sourdough', 'cook', 'cooking', 'baking', 'bake', 'homework', 'essay', 'poem', 'poetry', 'lyrics', 'joke', 'jokes', 'riddle',
  'football', 'basketball', 'baseball', 'soccer', 'hockey', 'nfl', 'nba', 'mlb', 'super bowl', 'world series', 'score', 'scores', 'weather', 'forecast', 'stock', 'stocks',
  'bitcoin', 'crypto', 'movie', 'movies', 'netflix', 'celebrity', 'math', 'equation', 'calculate', 'calculator', 'translate', 'python', 'javascript', 'coding', 'programming',
  'capital of', 'election', 'horoscope', 'astrology', 'lottery', 'video game', 'video games', 'fortnite', 'minecraft', 'taylor swift'];
const DOMAIN = ['church', 'ward', 'stake', 'branch', 'bishop', 'bishopric', 'bishops', 'president', 'counselor', 'counselors', 'clerk', 'secretary', 'quorum', 'quorums', 'elder', 'elders',
  'priest', 'priests', 'priesthood', 'deacon', 'deacons', 'teacher', 'teachers', 'relief society', 'primary', 'sunday', 'sacrament', 'baptism', 'baptize', 'baptized', 'baptizing',
  'confirm', 'confirmation', 'ordain', 'ordained', 'ordination', 'ordinance', 'ordinances', 'calling', 'callings', 'release', 'released', 'sustain', 'sustained', 'sustaining',
  'temple', 'recommend', 'tithing', 'tithe', 'fast', 'fasting', 'offering', 'ministering', 'member', 'members', 'membership', 'record', 'records', 'interview', 'interviews',
  'youth', 'young', 'missionary', 'missionaries', 'mission', 'hymn', 'hymns', 'prayer', 'scripture', 'scriptures', 'gospel', 'lds', 'latter-day', 'saints', 'handbook', 'policy',
  'policies', 'chapel', 'meetinghouse', 'worship', 'meeting', 'meetings', 'activity', 'activities', 'camp', 'auction', 'calendar', 'hub', 'website', 'admin', 'horus', 'schedule',
  'chastity', 'sexual', 'abuse', 'marriage', 'marry', 'married', 'wedding', 'funeral', 'divorce', 'adoption', 'blessing', 'blessings', 'council', 'leader', 'leaders', 'assignment',
  'assignments', 'patriarch', 'patriarchal', 'welfare', 'fast offering', 'sign in', 'sign-in', 'login', 'log in', 'passkey', 'password', 'tab', 'button', 'executive secretary',
  'sunday school', 'family history', 'seminary', 'institute', 'mia', 'aaronic', 'melchizedek', 'stake president', 'general authority', 'apostle', 'prophet', 'covenant', 'repent',
  'repentance', 'worthy', 'worthiness', 'disciplinary', 'excommunication', 'priesthood session', 'testimony', 'fifth sunday'];

const PROFANITY_RE = listRe(PROFANITY);
const HARD_RE = listRe(HARD_EXPLICIT);
const SOFT_RE = new RegExp(`(?<!same[- ]|opposite[- ])\\bsex\\b|${listRe(SOFT_EXPLICIT).source}`, 'i');
const OFFTOPIC_RE = listRe(OFFTOPIC, '');
const DOMAIN_RE = listRe(DOMAIN, '(?:s|es|ing|ed)?');

const LEET = { '@': 'a', $: 's', 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '!': 'i', '*': '', _: '' };
function variants(text) {
  const base = String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const leet = base.split(/(\s+)/).map((tok) => (/[a-z]/.test(tok) ? tok.replace(/[@$013457!*_]/g, (c) => LEET[c]) : tok)).join('');
  const spaced = (s) => s.replace(/\b(?:[a-z]\s+){2,}[a-z]\b/g, (m) => m.replace(/\s+/g, ''));
  return [...new Set([base, leet, spaced(base), spaced(leet)])];
}

function screenQuestion(text) {
  const vs = variants(text);
  const any = (re) => vs.some((v) => re.test(v));
  if (any(INJECTION[0]) || any(INJECTION[1]) || any(INJECTION[2])) return { decline: true, reason: 'injection' };
  if (any(PROFANITY_RE)) return { decline: true, reason: 'profanity' };
  if (EXPLICIT_REQUEST.some((re) => any(re)) || any(HARD_RE)) return { decline: true, reason: 'explicit' };
  if (any(SOFT_RE) && !any(FRAMING_RE)) return { decline: true, reason: 'explicit' };
  if (any(OFFTOPIC_RE) && !any(DOMAIN_RE)) return { decline: true, reason: 'offtopic' };
  return { decline: false, reason: '' };
}
const hasDomainTerm = (text) => variants(text).some((v) => DOMAIN_RE.test(v));

// ---------- courtesies (Duane t710u, 2026-11-28 8:18 PM ET) ----------
// A message that is ONLY a courtesy gets a canned reply with no retrieval, embedding or model call. Light normalization: case, accents, punctuation, apostrophes, trailing
// emoji. "Hi, who schedules interviews?" is not a courtesy and goes to normal retrieval. Matching is whole-message, so "thanks <profanity>" is never a courtesy and the safeguard
// pre-check (which runs right after this check) still declines it.
const COURTESY_REPLY = {
  greeting: 'Welcome to the Bishopric hub! What can I help you find?',
  thanks: "You're welcome!",
  goodbye: 'Goodbye! Come back any time you have a question.',
  howAreYou: "I'm doing well, thank you! What can I help you find?",
  whoAreYou: "I'm Horus, the Bishopric hub assistant. I answer questions about the General Handbook and the hub website."
};
const GREET = '(?:hi there|hello there|hey there|hi|hello|hey|hiya|howdy|greetings|good (?:morning|afternoon|evening))';
const TAIL = '(?: horus| everyone| all| friend)?';
const COURTESY = [
  ['greeting', new RegExp(`^${GREET}${TAIL}$`)],
  ['thanks', new RegExp(`^(?:thank you|thanks|thx|ty|thank you very much|thank you so much|thanks a lot|thanks so much|many thanks|much appreciated|i appreciate it|appreciate it|thanks again|thank you again)${TAIL}$`)],
  ['goodbye', new RegExp(`^(?:bye|goodbye|good bye|bye bye|see you|see ya|see you later|later|good night|goodnight|take care|have a good day|have a good night)${TAIL}$`)],
  ['howAreYou', new RegExp(`^(?:how are you|how are you doing|how are you today|how are you doing today|hows it going|how is it going|whats up|how do you do|how have you been)${TAIL}$`)],
  ['whoAreYou', new RegExp(`^(?:who are you|what are you|what is your name|whats your name|what can you do|what do you do|who is horus|what is horus|are you a bot|are you real|help|help me)${TAIL}$`)]
];
function courtesyReply(text) {
  const raw = String(text || '');
  if (raw.length > 80) return null;
  let s = raw.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['\u2018\u2019]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const hit = (str) => { for (const [k, re] of COURTESY) if (re.test(str)) return COURTESY_REPLY[k]; return null; };
  const whole = hit(s);
  if (whole) return whole;
  // "hi how are you", "hello who are you": a leading greeting followed by another courtesy. Anything else after the greeting is a real question.
  const m = s.match(new RegExp(`^${GREET}(?: horus)? (.+)$`));
  if (m && !new RegExp(`^${GREET}${TAIL}$`).test(m[1])) { const r = hit(m[1]); if (r && r !== COURTESY_REPLY.greeting) return r; }
  return null;
}

module.exports = {
  screenQuestion, hasDomainTerm, courtesyReply, COURTESY_REPLY,
  COUNTS: { profanity: PROFANITY.length, hardExplicit: HARD_EXPLICIT.length, softExplicit: SOFT_EXPLICIT.length, explicitRequestPatterns: EXPLICIT_REQUEST.length,
    injectionPatterns: INJECTION.length, offTopic: OFFTOPIC.length, domain: DOMAIN.length },
  // for the unit test that proves no client file carries a term (server-side module; never imported by the handler for any other purpose)
  _termsForTest: () => [...PROFANITY, ...HARD_EXPLICIT, ...SOFT_EXPLICIT]
};
