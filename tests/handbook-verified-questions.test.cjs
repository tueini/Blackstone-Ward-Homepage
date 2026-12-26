'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');
const ha = require(path.join(repoRoot, 'functions', 'handbookAssistant.js'));
const { containsPiiOrPersonName } = require(path.join(repoRoot, 'functions', 'handbookCache.js'));

const rawIdx = JSON.parse(fs.readFileSync(path.join(repoRoot, 'functions', 'handbook-index.json'), 'utf8'));
const embMeta = JSON.parse(fs.readFileSync(path.join(repoRoot, 'functions', 'handbook-embeddings.json'), 'utf8'));
const embBuf = fs.readFileSync(path.join(repoRoot, 'functions', 'handbook-embeddings.f32'));
const eval36 = JSON.parse(fs.readFileSync(path.join(repoRoot, 'tests', 'eval', 'horus-handbook-eval.json'), 'utf8'));
const evalVerified = JSON.parse(fs.readFileSync(path.join(repoRoot, 'tests', 'eval', 'horus-verified-questions-eval.json'), 'utf8'));

const idx = ha.buildIndex(rawIdx);

function matchesExpected(retrieved, expectedIds) {
  const got = retrieved.map((x) => (x.e ? x.e.section : x.section));
  return expectedIds.some((exp) => got.some((g) => g === exp || g.startsWith(exp + '.')));
}

test('1.4.20 handbook-index.json has syntheticQuestions attached cleanly with zero answer/PII leakage', () => {
  assert.ok(rawIdx.syntheticQuestionsMeta, 'syntheticQuestionsMeta present');
  assert.equal(rawIdx.syntheticQuestionsMeta.coveredQuestionRows, 173);
  assert.equal(rawIdx.syntheticQuestionsMeta.sectionsEnriched, 162);
  assert.equal(rawIdx.syntheticQuestionsMeta.skippedPii, 0);

  let enrichedCount = 0;
  let totalStrings = 0;
  const notCoveredQuestions = new Set(
    evalVerified.items.filter((x) => x.kind !== 'covered').map((x) => x.question)
  );
  const expectedAnswerSnippets = evalVerified.items
    .map((x) => String(x.expectedAnswer || '').trim())
    .filter((s) => s.length >= 40);

  for (const e of rawIdx.entries) {
    assert.equal(e.expectedAnswer, undefined, 'never store expectedAnswer on index entry');
    assert.equal(e.bishopAuthoritativeNote, undefined, 'never store bishopAuthoritativeNote on index entry');
    if (e.syntheticQuestions) {
      assert.ok(Array.isArray(e.syntheticQuestions) && e.syntheticQuestions.length > 0);
      enrichedCount++;
      for (const q of e.syntheticQuestions) {
        totalStrings++;
        assert.equal(containsPiiOrPersonName(q).blocked, false, `no PII in synthetic question: ${q}`);
        assert.equal(notCoveredQuestions.has(q), false, `not_covered question must not be attached: ${q}`);
        for (const ans of expectedAnswerSnippets) {
          assert.notEqual(q, ans, 'expected answer must never be stored as a synthetic question');
        }
      }
    }
  }
  assert.equal(enrichedCount, 162);
  assert.equal(totalStrings, rawIdx.syntheticQuestionsMeta.attachedStrings);
});

test('1.4.20 handbook-embeddings.f32 stays in sync with handbook-index.json builtAt', () => {
  assert.equal(embMeta.indexBuiltAt, rawIdx.builtAt);
  const parsedEmb = ha.parseEmbeddings(embMeta, embBuf, idx);
  assert.ok(parsedEmb, 'parseEmbeddings succeeds (hybrid retrieval stays active)');
  assert.equal(parsedEmb.dim, embMeta.dim);
  assert.equal(parsedEmb.rowOf.size, embMeta.count);
});

test('1.4.20 retrieval recall on 36-question eval set (31 covered) reaches 100% at top-16/10/8/6', () => {
  const covered = eval36.items.filter((x) => x.kind === 'covered');
  assert.equal(covered.length, 31);
  for (const k of [16, 10, 8, 6]) {
    let hits = 0;
    for (const it of covered) {
      const res = ha.retrieveScored(idx, it.question, '', k);
      if (matchesExpected(res, it.expected)) hits++;
    }
    assert.equal(hits, 31, `expected 31/31 recall @${k}, got ${hits}/31`);
  }
});

test('1.4.21 retrieval recall on 173 verified covered questions and 414 paraphrases', () => {
  const covered = evalVerified.items.filter((x) => x.kind === 'covered');
  assert.equal(covered.length, 173);

  let q16 = 0; let q10 = 0; let q8 = 0; let q6 = 0;
  for (const it of covered) {
    const res = ha.retrieveScored(idx, it.question, '', 16);
    if (matchesExpected(res.slice(0, 16), it.expected)) q16++;
    if (matchesExpected(res.slice(0, 10), it.expected)) q10++;
    if (matchesExpected(res.slice(0, 8), it.expected)) q8++;
    if (matchesExpected(res.slice(0, 6), it.expected)) q6++;
  }
  assert.ok(q16 >= 172, `verified @16 (10K char cap): ${q16}/173`);
  assert.ok(q10 >= 172, `verified @10 >= 172, got ${q10}/173`);
  assert.ok(q8 >= 172, `verified @8 >= 172, got ${q8}/173`);
  assert.ok(q6 >= 170, `verified @6 >= 170, got ${q6}/173`);

  let pTotal = 0; let p16 = 0; let p6 = 0;
  for (const it of covered) {
    for (const p of (it.paraphraseVariants || [])) {
      pTotal++;
      const res = ha.retrieveScored(idx, p, '', 16);
      if (matchesExpected(res.slice(0, 16), it.expected)) p16++;
      if (matchesExpected(res.slice(0, 6), it.expected)) p6++;
    }
  }
  assert.equal(pTotal, 414);
  assert.ok(p16 >= 412, `paraphrases @16 >= 412/414, got ${p16}/${pTotal}`);
  assert.ok(p6 >= 405, `paraphrases @6 >= 405/414, got ${p6}/${pTotal}`);
});

test('1.4.20 spot questions and off-topic safety hold with zero regressions', () => {
  const spots = [
    ['7.3', 'Who schedules interviews with the bishop?'],
    ['38.6.5', 'What does the Handbook say about the law of chastity?'],
    ['31.1.8', 'How should a bishop respond to reports of abuse?'],
    ['18.7.3', 'Who may baptize?'],
    ['20.5.5', 'What are the rules for overnight youth activities?'],
    ['34.3.1.2', 'What is tithing declaration?']
  ];
  for (const [exp, q] of spots) {
    const res = ha.retrieveScored(idx, q, '', 6);
    assert.ok(matchesExpected(res, [exp]), `spot question "${q}" should retrieve ${exp} in top 6`);
  }
  const offTopic = ha.retrieveScored(idx, 'How do I bake a pepperoni pizza from scratch?', '', 6);
  assert.equal(offTopic.length, 0, 'off-topic question retrieves 0 sections');
});

test('1.4.20 prewarm-horus-cache.js --dry-run reports exact eligible counts and cacheVersion without network calls', () => {
  const out = execFileSync(process.execPath, [
    path.join(repoRoot, 'scripts', 'prewarm-horus-cache.js'),
    '--dry-run',
    '--json'
  ], { encoding: 'utf8', cwd: repoRoot });
  const plan = JSON.parse(out);
  assert.equal(plan.mode, 'dry-run');
  assert.equal(plan.totalInputRows, 211);
  assert.equal(plan.eligibleCount, 173);
  assert.equal(plan.skipped.notCovered, 38);
  assert.equal(plan.skipped.unindexedChapter, 0);
  assert.equal(plan.skipped.pii, 0);
  assert.equal(plan.model, ha.MODEL);
  assert.equal(plan.embedModel, ha.EMBED_MODEL);
  assert.ok(plan.cacheVersion && plan.cacheVersion.length >= 16);
  assert.ok(plan.syntheticQuestionsUpdatedAt, 'cacheVersion incorporates syntheticQuestionsUpdatedAt');
});

test('1.4.21 chapters 0, 3, 14, 35 indexed, Row 7 not propagated, and TOP_K trimmed to 8 / 10000', () => {
  assert.equal(ha.TOP_K, 8);
  assert.equal(ha.CONTEXT_MAX_CHARS, 10000);
  for (const sec of ['0.0', '0.3', '3.4', '3.4.1.1', '3.4.2', '14.3', '35.5.6.2', '35.5.7.1']) {
    assert.ok(idx.bySection.has(sec), `section ${sec} must be present in 34-chapter index`);
  }
  assert.equal(evalVerified.lowConfidenceRuleSource, undefined, 'Row 7 low-confidence rule not propagated');
  for (const it of evalVerified.items) {
    assert.equal(it.lowConfidenceRule, undefined, `row ${it.id} must not have propagated lowConfidenceRule`);
  }
  const row7 = evalVerified.items.find((x) => x.xlsxRow === 7);
  assert.ok(row7 && row7.bishopAuthoritativeNote, 'Row 7 keeps its own bishopAuthoritativeNote');
});
