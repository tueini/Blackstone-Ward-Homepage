'use strict';
// Horus 1.4.4: precompute one embedding per Handbook section (offline; the function only embeds the QUESTION at runtime).
// Reads functions/handbook-index.json, asks a LOCAL Ollama (default http://127.0.0.1:11434) for embeddings with `embeddinggemma`,
// and writes functions/handbook-embeddings.f32 (float32, row-major, each row L2-normalised) + functions/handbook-embeddings.json
// (model, dim, count, builtAt, indexBuiltAt, formats, and the section number of each row). Run from BW_Home:
//   node scripts/build-handbook-embeddings.cjs [--model embeddinggemma] [--ollama http://127.0.0.1:11434] [--out functions]
// (BW_Home/package.json is "type": "module", hence the .cjs extension.) Needs `ollama pull embeddinggemma` on THAT machine only.
// No network other than the local Ollama. Re-run after every handbook-index.json rebuild; the function ignores embeddings whose
// indexBuiltAt differs from the index's builtAt (lexical-only fallback).
const fs = require('node:fs');
const path = require('node:path');

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt; };
const MODEL = arg('--model', 'embeddinggemma');
const OLLAMA = arg('--ollama', 'http://127.0.0.1:11434');
const OUT = path.resolve(arg('--out', path.join(__dirname, '..', 'functions')));
const INDEX = path.join(OUT, 'handbook-index.json');
const DOC_FORMAT = 'title: <section> <title> | text: Section <section>. <title>. (<chapter>) <excerpt>';
const QUERY_FORMAT = 'task: question answering | query: <question>';
const docText = (e) => `title: ${e.section} ${e.title} | text: Section ${e.section}. ${e.title}. (${e.chapter}) ${e.excerpt}`;

async function embed(texts) {
  const r = await fetch(`${OLLAMA}/api/embed`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: MODEL, input: texts, truncate: true }) });
  if (!r.ok) throw new Error(`Ollama /api/embed ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  if (!Array.isArray(j.embeddings) || j.embeddings.length !== texts.length) throw new Error('unexpected embed response');
  return j.embeddings;
}

(async () => {
  const raw = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  const entries = (raw.entries || []).filter((e) => e && e.section && e.title && e.url && e.excerpt);
  const t0 = Date.now();
  const rows = [];
  for (let i = 0; i < entries.length; i += 16) rows.push(...await embed(entries.slice(i, i + 16).map(docText)));
  const dim = rows[0].length;
  const buf = Buffer.alloc(rows.length * dim * 4);
  rows.forEach((v, r) => {
    if (v.length !== dim) throw new Error('mixed dimensions');
    const n = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
    v.forEach((x, c) => buf.writeFloatLE(x / n, (r * dim + c) * 4));
  });
  fs.writeFileSync(path.join(OUT, 'handbook-embeddings.f32'), buf);
  const meta = { model: MODEL, dim, count: rows.length, builtAt: new Date().toISOString(), indexBuiltAt: raw.builtAt || '', docFormat: DOC_FORMAT, queryFormat: QUERY_FORMAT,
    sections: entries.map((e) => e.section) };
  fs.writeFileSync(path.join(OUT, 'handbook-embeddings.json'), JSON.stringify(meta));
  console.log(`embedded ${rows.length} sections, dim ${dim}, model ${MODEL}, ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${buf.length} bytes (.f32) + meta`);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
