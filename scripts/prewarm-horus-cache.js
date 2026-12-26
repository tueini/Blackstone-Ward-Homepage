#!/usr/bin/env node
// Home functions 1.4.20 (2026-12-25, Duane [pt1054u]): LLM-agnostic Horus semantic Q&A cache pre-warmer.
// Reads verified Handbook questions (default: tests/eval/horus-verified-questions-eval.json), filters out
// not_covered, unindexed chapters, and any question failing containsPiiOrPersonName(), and—only when
// --execute is explicitly passed with a valid leader session token—calls the deployed handbookAssistant
// endpoint so Gemma generates answers from live Handbook text into horus_qa_cache.
//
// Default mode is --dry-run (zero network calls, zero Firestore writes).
// Parameters (LLM-agnostic):
//   --input <path>           Verified questions JSON (default: tests/eval/horus-verified-questions-eval.json)
//   --index <path>           Handbook index JSON (default: functions/handbook-index.json)
//   --endpoint <url>         Deployed handbookAssistant URL (or HORUS_ENDPOINT env)
//   --model <name>           Chat model name for cache version key (default: handbookAssistant.MODEL)
//   --embed-model <name>     Embedding model name (default: handbookAssistant.EMBED_MODEL)
//   --delay-ms <ms>          Delay between live calls in --execute mode (default: 2000)
//   --limit <n>              Max questions to process (0 = all, default: 0)
//   --include-paraphrases    Also include clean paraphrase variants (default: false)
//   --dry-run                Print eligible count, skipped breakdown, and cacheVersion (default)
//   --execute                Actually call --endpoint (requires HORUS_SESSION_TOKEN env or --token)
//   --json                   Print machine-readable JSON summary

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const ha = require(path.join(repoRoot, 'functions', 'handbookAssistant.js'));
const { containsPiiOrPersonName, computeCacheVersion, normalizeCacheKey } = require(path.join(repoRoot, 'functions', 'handbookCache.js'));

function argVal(argv, name, dflt) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : dflt;
}

export function planPrewarm(opts = {}) {
  const inputPath = path.resolve(opts.input || path.join(repoRoot, 'tests', 'eval', 'horus-verified-questions-eval.json'));
  const indexPath = path.resolve(opts.index || path.join(repoRoot, 'functions', 'handbook-index.json'));
  const model = opts.model || ha.MODEL;
  const embedModel = opts.embedModel || ha.EMBED_MODEL;
  const endpoint = opts.endpoint || process.env.HORUS_ENDPOINT || 'https://us-central1-blackstoneward-b861c.cloudfunctions.net/handbookAssistant';
  const includeParaphrases = Boolean(opts.includeParaphrases);
  const limit = Math.max(0, Number(opts.limit) || 0);

  const evalData = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const idxRaw = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  const idx = ha.buildIndex(idxRaw);
  const cacheIndexKey = idx.syntheticQuestionsUpdatedAt ? `${idx.builtAt}|${idx.syntheticQuestionsUpdatedAt}` : idx.builtAt;
  const cacheVersion = computeCacheVersion(model, cacheIndexKey, ha.SYSTEM_PROMPT);

  const skipped = { notCovered: 0, unindexedChapter: 0, pii: 0, duplicateNormalized: 0 };
  const seenKeys = new Set();
  const eligible = [];

  for (const item of (Array.isArray(evalData.items) ? evalData.items : [])) {
    if (!item) continue;
    if (item.kind === 'not_covered') { skipped.notCovered++; continue; }
    if (item.kind !== 'covered') { skipped.unindexedChapter++; continue; }
    const candidates = [item.question, ...(includeParaphrases && Array.isArray(item.paraphraseVariants) ? item.paraphraseVariants : [])]
      .map((q) => String(q || '').trim())
      .filter(Boolean);
    for (const q of candidates) {
      if (containsPiiOrPersonName(q).blocked) { skipped.pii++; continue; }
      const nk = normalizeCacheKey('handbook', q);
      if (seenKeys.has(nk)) { skipped.duplicateNormalized++; continue; }
      seenKeys.add(nk);
      eligible.push({ id: item.id, xlsxRow: item.xlsxRow, question: q, expected: item.expected || [] });
    }
  }

  const selected = limit > 0 ? eligible.slice(0, limit) : eligible;
  return {
    mode: opts.execute ? 'execute' : 'dry-run',
    endpoint,
    model,
    embedModel,
    indexBuiltAt: idx.builtAt,
    syntheticQuestionsUpdatedAt: idx.syntheticQuestionsUpdatedAt || null,
    cacheVersion,
    inputPath,
    totalInputRows: Array.isArray(evalData.items) ? evalData.items.length : 0,
    includeParaphrases,
    eligibleCount: eligible.length,
    selectedCount: selected.length,
    skipped,
    selected
  };
}

async function main() {
  const argv = process.argv.slice(2);
  const execute = argv.includes('--execute');
  const jsonOut = argv.includes('--json');
  const delayMs = Math.max(200, Number(argVal(argv, '--delay-ms', '2000')) || 2000);
  const plan = planPrewarm({
    input: argVal(argv, '--input', undefined),
    index: argVal(argv, '--index', undefined),
    endpoint: argVal(argv, '--endpoint', undefined),
    model: argVal(argv, '--model', undefined),
    embedModel: argVal(argv, '--embed-model', undefined),
    limit: argVal(argv, '--limit', '0'),
    includeParaphrases: argv.includes('--include-paraphrases'),
    execute
  });

  if (!execute) {
    const summary = {
      ...plan,
      selected: undefined,
      sampleQuestions: plan.selected.slice(0, 5).map((x) => ({ id: x.id, question: x.question, expected: x.expected }))
    };
    if (jsonOut) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log('=== Horus Semantic Cache Pre-Warm (DRY RUN — no network or Firestore writes) ===');
      console.log(`Endpoint:       ${plan.endpoint}`);
      console.log(`Chat model:     ${plan.model}`);
      console.log(`Embed model:    ${plan.embedModel}`);
      console.log(`Index builtAt:  ${plan.indexBuiltAt}`);
      console.log(`Synth updated:  ${plan.syntheticQuestionsUpdatedAt || '(none)'}`);
      console.log(`Cache version:  ${plan.cacheVersion}`);
      console.log(`Input rows:     ${plan.totalInputRows} (includeParaphrases=${plan.includeParaphrases})`);
      console.log(`Eligible:       ${plan.eligibleCount} (selected: ${plan.selectedCount})`);
      console.log(`Skipped:        not_covered=${plan.skipped.notCovered}, unindexed_chapter=${plan.skipped.unindexedChapter}, pii=${plan.skipped.pii}, dup=${plan.skipped.duplicateNormalized}`);
      console.log('Sample eligible questions:');
      for (const s of summary.sampleQuestions) console.log(`  - [${s.id}] ${s.question} (expected: ${s.expected.join(', ')})`);
      console.log('\nPass --execute with HORUS_SESSION_TOKEN set to run live pre-warming after deployment approval.');
    }
    return;
  }

  const token = argVal(argv, '--token', process.env.HORUS_SESSION_TOKEN || '');
  if (!token) {
    console.error('ERROR: --execute requires HORUS_SESSION_TOKEN env var or --token <leader-session-token>.');
    process.exit(1);
  }

  let ok = 0; let cached = 0; let failed = 0;
  for (let i = 0; i < plan.selected.length; i++) {
    const item = plan.selected[i];
    const t0 = Date.now();
    try {
      const r = await fetch(plan.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ question: item.question, scope: 'handbook', stream: false })
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        ok++;
        if (j.cached) cached++;
        console.log(`[${i + 1}/${plan.selected.length}] OK ${item.id} (${Date.now() - t0}ms, cached=${j.cached || false})`);
      } else {
        failed++;
        console.error(`[${i + 1}/${plan.selected.length}] FAIL ${item.id} HTTP ${r.status}: ${j.code || j.message || 'unknown'}`);
      }
    } catch (e) {
      failed++;
      console.error(`[${i + 1}/${plan.selected.length}] ERR ${item.id}: ${e.message}`);
    }
    if (i + 1 < plan.selected.length) await new Promise((res) => setTimeout(res, delayMs));
  }
  console.log(`Done: ok=${ok} (alreadyCached=${cached}), failed=${failed}, cacheVersion=${plan.cacheVersion}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
