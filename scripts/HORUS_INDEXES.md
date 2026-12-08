# Horus RAG indexes (Home functions 1.4.17, 2026-12-08: supplements; first built 1.4.1, 2026-11-27)

Horus (`functions/handbookAssistant.js`) answers only from two PRIVATE indexes bundled with the function.
Both live in `BW_Home/functions/` (the functions bundle). Never copy them under any `public/` folder.

## 1. General Handbook: `functions/handbook-index.json`
- Built by `scripts/build-handbook-index.js` from the public General Handbook
  (https://www.churchofjesuschrist.org/study/manual/general-handbook?lang=eng). Each entry: section number, title,
  chapter, canonical URL with the `#title_numberN` or `#p_XXXX` anchor, and an excerpt (1.4.1: list-aware, soft cap 1400 characters; a section up to 2240 characters is kept whole, and an open list is finished up to 2240; never cut mid-item).
- 1.4.6 default allow-list is 30 chapters (the original 16 plus October 2026 chapters 5, 6, 8, 9, 13, 17, 19, 23, 24, 25, 27, 28, 36, 37). The heading parser accepts `id="title_numberN"` or `id="p_XXXX"` and a following `h2`–`h6` or `<p class="title">`. Last rebuild: 1170 sections, `builtAt` 2026-11-29T14:39:29.929Z.
- Refresh (when the Church updates the Handbook, or monthly):
  `cd ~/Documents/0Church/Blackstone_Ward/zzWeb/BW_Home && cp scripts/build-handbook-index.js /tmp/build-handbook-index.cjs && node /tmp/build-handbook-index.cjs --out functions/handbook-index.json`
  (BW_Home/package.json is `"type": "module"`, so the CommonJS script runs from a `.cjs` copy.)
  Options: `--chapters 7,10,11`, `--max-excerpt 1400`, `--out <path>`.
- Answers cite `Source: <section> <title>`; the server writes the Handbook link (the model never writes links).
- **Supplements (functions 1.4.17):** `scripts/handbook-supplements.json` holds the entries of a Church PDF that a Handbook section links to (first one: "Guiding Principles for Local Leaders", linked from 38.6.23; ids `38.6.23-GP-1`..`GP-6`, text verbatim from the PDF, split by its headings). `build-handbook-index.js` appends them on every run, so a Handbook rebuild never drops them. To add or change them without re-crawling the Handbook: `cp scripts/build-handbook-index.js /tmp/build-handbook-index.cjs && node /tmp/build-handbook-index.cjs --out functions/handbook-index.json --supplements-only` (the 1170 Handbook entries stay byte-identical), then rebuild the embeddings. Rules the builder enforces: id `<parent>-<CODE>-<n>`, parent present, `docUrl` only an `assets.churchofjesuschrist.org` `.pdf`, excerpt within the hard cap. Each supplement entry has `supplement: true`, `parent`, `parentUrl`, `doc`, and its `url` is the PDF. The server brings a retrieved parent and its supplements into the context together (`withSupplements`), and a source returns `url` = the parent Handbook link plus `docUrl` = the PDF (the Bish UI links only Handbook pages). Keep the PDF out of any `public/` folder.

## 2. Site help: `functions/site-help-index.json`
- How-tos for blackstoneward.org and every hub, written BY HAND from each hub's HTML/JS only. No member data:
  no names, phones, emails, ids or Firestore content.
- One block per hub in `hubs[]`: `hub` (key), `code` (id prefix), `name`, `baseUrl` (must be
  `https://…blackstoneward.org`, otherwise the whole block is ignored), `version` (hub version the text matches), `entries[]`.
- Entry: `id` = `<CODE>-<n>` (never reuse a number), `title`, `path` (page path on that hub), `text` (short blurbs <= 600 characters; tutorial entries may be up to 1500 characters).
  Bish entries also carry `tab` and optional `anchor`, so the Bish UI opens the tab instead of a link.
  Tutorial entries may also include `slug`, `keywords`, `hub`, `url`, and `hash`.
- Current hubs: `bish` (BISH-; ids BISH-1–21 except retired BISH-9, plus tutorials BISH-22–41), `home` (HOME-; HOME-1–8 plus tutorials HOME-9–17), `youth` (YOUTH-; YOUTH-1–3 plus tutorials YOUTH-4–17), `auction` (AUCT-1–4; auction tutorials left out of 1.4.8).
- Add a hub: append a block, e.g.
  `{ "hub": "music", "code": "MUSIC", "name": "...", "baseUrl": "https://music.blackstoneward.org", "version": "x.y.z", "entries": [ ... ] }`
  The server and UI need no change (UI links open only `https://*.blackstoneward.org`).
- Refresh: whenever a hub release changes tabs, buttons, page names or paths, edit that hub's entries and its
  `version`, and update `builtAt`.

## After either refresh
1. `cd ../BW_Platform && node --test tests/30-handbook-assistant.test.js` (checks structure, unique ids, no emails or
   phones, routing for each hub).
2. Bump the Home functions version, update BW_Home CHANGELOG.md / PROJECT_STATE.md and HUBS_NOTES.md.
3. Deploy ONLY the function, as its own approval (live change):
   `cd BW_Home && firebase deploy --only functions:handbookAssistant --project blackstoneward-b861c`

## Retrieval note (functions 1.4.2)
No index rebuild is needed for 1.4.2: word families, stop words, fillers, IDF-weighted coverage and follow-up expansion are applied in `functions/handbookAssistant.js` when the index loads and when a question arrives. The JSON files are unchanged.

## 3. Section embeddings (functions 1.4.4): `functions/handbook-embeddings.{json,f32}`
- One 768-dim normalized float32 vector per Handbook section (embeddinggemma), in the same order as `handbook-index.json`. Rebuild after EVERY Handbook index rebuild; a set whose `indexBuiltAt` differs from the index is ignored (the function silently runs lexical-only).
- Build (needs a local Ollama with `embeddinggemma`; about 12 s for 1170 × 768 (was ~8 s for 784)):
  `cd ~/Documents/0Church/Blackstone_Ward/zzWeb/BW_Home && node scripts/build-handbook-embeddings.cjs` (options `--model`, `--ollama http://localhost:11434`, `--out`).
- Then `cd ../BW_Platform && node --test tests/30-handbook-assistant.test.js` (checks count, dim, builtAt match).
- Run time: only the question is embedded, through the same Cloudflare Access upstream (`/api/embed`). Mac mini needs `embeddinggemma` pulled.

## 4. Safeguards and courtesies (functions 1.4.4): `functions/handbookGuard.js`
- Server-side only. Holds the profanity / explicit / jailbreak / off-topic lists, the Church-vocabulary list and the courtesy replies. Never copy it into any `public/` folder. Do not paste its lists into chat or reports (counts are in `COUNTS`).
- To change a list or a reply, edit that file and run the test file. Refusal sentence: `MSG.refuse` in `handbookAssistant.js`.

## 5. Retrieval constants (functions 1.4.6 tune, 2026-11-29)
Tuned in `functions/handbookAssistant.js` (no index or embeddings rebuild). Version stays 1.4.6 (not yet deployed). Every constant changed in this tune is listed here.

Changed:
- `SYN.youth`: `['youth', 'young', 'aaronic']` -> `['youth', 'young', 'aaronic', 'turn 12', 'young women', 'aaronic priesthood', 'unendowed']`. Multi-word synonyms are phrase alternatives: every token must appear in the section (`synAlts` / `altScore`). This is what puts 26.3.1 ("year they turn 12", "unendowed members") into the lexical ranking for "temple recommend interviews for youth".
- `SITE_K = 3` (new named constant; was a hard-coded `3` in `choose()`). How many site-help candidates are scored.
- `SITE_CAP_HANDBOOK_QUERY = 1` (new). When the question does not match `HUB_INTENT` and Handbook hits exist, `choose()` keeps handbook-first and at most this many site-help slots, so a hybrid rank-7 section such as 7.3 stays in the 8-slot / 8000-character budget.

Unchanged in this tune:
- `TOP_K = 8`
- `CONTEXT_MAX_CHARS = 8000`
- `COS_FLOOR = 0.35`
- `RRF_K = 60`
- `LEX_RRF_WEIGHT = 2`
- `MIN_SCORE = 2.5`
- `HUB_MIN_SCORE = 1.5`
- `NUM_CTX = 8192`
- function memory `256MiB`

Other `choose()` behavior (not a numeric constant): a Handbook-shaped question (`!HUB_INTENT`) with Handbook hits is no longer allowed to lead with site-help. Site-first intent questions such as "How do I use Horus?" are unchanged.
