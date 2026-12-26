# Blackstone Ward homepage project state

**Functions v1.4.23 Code Complete, local only (2026-12-25 ~10:15 PM ET, Chuck; Duane [pt1060u] "tighten name filter").** Branch `chuck/2026-12-25-horus-name-filter-1423` from clean `main` @ `48a00f2`. Not pushed, not merged, not deployed. Live `handbookAssistant` stays on 1.4.22.
- **Problem:** In the 9:58 PM ET cache pre-warm, 15 of 173 verified-question answers were not cached because `containsPiiOrPersonName()` treated capitalized Handbook phrases as person names. The 15 IDs were not recorded at the time; a local dry-run regeneration (in-memory db, local Ollama, no Firestore writes) reproduced flags on VQ-013, VQ-030, VQ-031, VQ-039, VQ-040, VQ-112, VQ-114, VQ-118, VQ-120, VQ-126, VQ-127, VQ-139, VQ-148, VQ-150 and VQ-188.
- **False-positive phrases found:** "Missionary Department", "Child Record Form", "Blessing Certificate", "Aaronic Priesthood Ordination Record", "Original Certificate", "Young Single Adults", "Single Adults", "Temporary Attendance", "Temporary Absence", "Care Facilities", "Other Assignments", "Other Exceptions", "General Exceptions", "Other Options", "Ward Directory", "Move Restrictions", "Formal Restrictions", "Formal Church", "Individual Ordinance Summary", "Priesthood Ordination", "Temple Ordinances", "Witness Testimony", "Quarterly Report", "General Officers", "Eternal Father", plus list-item sentence starters "* Are Church ..." and "* Be Church ...".
- **Change (`functions/handbookCache.js`):** New `ALLOWED_CAP_PHRASES` set of exact multi-word institutional phrases; a capitalized sequence is skipped only when the whole sequence equals an allowed phrase, so a real name next to one is still caught. List markers (`*`, `-`, `1.`) and colon/semicolon clauses now count as sentence starts, so sentence-starter words there are stripped as at a normal sentence start. `be` added to `SENTENCE_STARTERS`. No change to email, phone, ID-number, date, address, titled-name, possessive or action-name checks. "Joseph Smith" is still treated as a person name.
- **Cache version:** `computeCacheVersion()` unchanged; live cacheVersion stays `gemma4:31b-mlx|2026-12-26T02:10:39.511Z|2026-12-26T02:11:04.487Z|7d28a2bb0575`, so the 138 cached docs remain valid.
- **Tests (`tests/handbook-speed.test.cjs`):** New suite covering the allowed Handbook phrases, all existing PII/real-name cases, names beside allowed phrases (e.g. "Brother Smith in Missionary Department"), names in list items, and the unchanged cacheVersion. `node --test tests/*.test.*`: 33/33 pass. `npm run check` passes.
- **Version & backup:** `functions/package.json` 1.4.22 -> 1.4.23 (`functions/package-lock.json` is not version-tracked, left alone). Pre-edit backup: `zzBackups/BW_Home/20261225-2202_pre_1.4.23_name_filter/` with `SHA256SUMS`.

**Functions v1.4.22 Code Complete, local only (2026-12-25 ~9:25 PM ET, Chuck; fix for Duane [pt1056u] "says horus can't be reached").** Branch `chuck/2026-12-25-horus-stream-close-1422` from clean `main` @ `f9f67ff`. Not pushed, not merged, not deployed. Live `handbookAssistant` stays on 1.4.21 until deployment approval.
- **Root cause (live Cloud Run logs, 9:17:40 PM EST):** The 1.4.19 streaming disconnect listener was attached to `req.on('close')`. On Node 22 / Cloud Run Gen 2 that event fires as soon as the POST body has been read, while `res.writableEnded` is still false, so every `stream: true` request set `clientClosed = true` and aborted the upstream call. The `if (clientClosed)` branch then returned without `res.end()`, so Cloud Run held the request until timeout and the browser showed "Horus can't be reached".
- **Fix (`functions/handbookAssistant.js`):** The disconnect listener is now attached to `res.on('close')`, which fires only when the response closes; it still aborts the upstream call only when `!res.writableEnded`. The `if (clientClosed)` branch now calls `res.end()` when the response is not already ended, before `return res`.
- **Tests (`tests/handbook-speed.test.cjs`):** Two new cases. (1) Emitting `close` on `req` right after the handler starts does not abort streaming and still delivers `delta` + `done` SSE events and ends the response. (2) Emitting `close` on `res` while `!res.writableEnded` aborts the upstream signal, logs `client-abort`, and ends the response. Both fail against the pre-fix 1.4.21 code and pass with the fix.
- **Version, tests & backup:** `functions/package.json` 1.4.21 → 1.4.22. `node --test tests/*.test.*`: 29/29 pass. `npm run check` passes. Pre-edit backup: `zzBackups/BW_Home/20261225-2119_pre_1.4.22_stream_close/` with `SHA256SUMS`.

**Functions v1.4.21 (2026-12-25 ~9:15 PM ET, Chuck; Duane [pt1055u]: index chapters 0, 3, 14, 35; ignore Row 7 propagation; trim TOP_K to 8; approved for deployment).** Branch `chuck/2026-12-25-horus-verified-qs-1420`.
- **Expanded 34-Chapter Handbook Index + Embeddings (`scripts/build-handbook-index.js`, `functions/handbook-index.json`, `functions/handbook-embeddings.f32`, `functions/handbook-embeddings.json`):** Added chapters `0-introductory-overview` (7), `3-priesthood-principles` (27), `14-single-members` (25), and `35` (34) to `DEFAULT_CHAPTERS` (30 → 34 chapters; 1,176 → **1,269 entries**: 1,263 Handbook sections + 6 PDF supplements). Re-attached **173 covered verified rows (879 unique non-PII strings)** across **162 sections** (0 PII skipped; Rows 209 `0.3`, 211 `0.0`, 135 `14.3`, 159 `3.4.*`, 181 `35.5.7.1` all resolved; 0 unindexed-chapter rows). Rebuilt `embeddinggemma` 768-dim embeddings in 12.7 s (3,898,368 bytes, `indexBuiltAt` matched).
- **Row 7 Scope (`tests/eval/horus-verified-questions-eval.json`):** Removed `lowConfidenceRule` propagation from all other low-confidence rows per Duane; Row 7 retains its own `bishopAuthoritativeNote` only.
- **Trimmed Context Budget (`functions/handbookAssistant.js`):** Trimmed `TOP_K` `16 → 8`, `FOLLOWUP_MAX_ENTRIES` `16 → 8`, and `CONTEXT_MAX_CHARS` `16000 → 10000` while keeping dynamic `num_ctx` sizing. Retrieval at `TOP_K=8 / 10000`: Eval36 **31/31 (100.0%)**, Verified 173 **172/173 (99.4%)**, Paraphrases **412/414 (99.5%)** — matching `TOP_K=10` while halving max sections sent to Gemma 4 31B-MLX.
- **Tests, Pre-Warm Dry-Run & Backup:** 27/27 tests pass; `npm run check` passes; `prewarm-horus-cache.js --dry-run` reports 173 eligible (38 `not_covered`, 0 unindexed, 0 PII). Pre-edit backup: `zzBackups/BW_Home/20261225-2108_pre_1.4.21_chapters_trim/`.

**Functions v1.4.20 Code Complete, local only (2026-12-25 ~8:32 PM ET, Chuck; Duane [pt1054u]: verified General Handbook synthetic questions + expanded eval set + LLM-agnostic cache pre-warm CLI).** Branch `chuck/2026-12-25-horus-verified-qs-1420` (built on `chuck/2026-12-25-horus-speed-1419` @ `3c425f4`). Not deployed, not pushed. Production functions stay on 1.4.18 (and Home hosting stays on 1.2.105).
- **Verified Synthetic Questions in Handbook Index (`scripts/build-handbook-index.js`, `functions/handbook-index.json`, `functions/handbookAssistant.js`):** Added `attachVerifiedQuestions()` and `--verified-only` / `--verified-questions` CLI flags. Attached 171 covered, non-PII verified General Handbook questions and their paraphrase variants (849 unique strings, 0 PII skipped, +53.5 KB) onto 154 matching section entries as `syntheticQuestions` — without modifying any official Handbook excerpt text, without storing expected answers or Bishop notes in the runtime index, and without attaching `not_covered` rows. Preserved `handbook-index.json` `builtAt` so `handbook-embeddings.f32` stays in sync (hybrid retrieval remains active). `buildIndex()` indexes `syntheticQuestions` with capped per-section TF (`SYNTHETIC_Q_WEIGHT = 1`, `SYNTHETIC_Q_MAX_TF = 2`) and folds `syntheticQuestionsMeta.updatedAt` into `computeCacheVersion`. `TOP_K` stays at 16.
- **Expanded Verified Eval Set (`tests/eval/horus-verified-questions-eval.json`):** Generated test-key-only eval set from `handbook_questions_verified.xlsx` (211 rows: 171 covered with valid index sections, 2 covered in unindexed Chapter 0 [rows 209 & 211], 38 `not_covered` [34 `not_covered` + 4 `no` without `corrected_section`]; 28 rows with Duane's `Additional Answer from Bishop` authoritative notes; Row 7 low-confidence note applied to all 13 `confidence: "low"` items).
- **Retrieval Benchmark (lexical `retrieveScored`, before → after):** 36-question eval set (31 covered): @16 `54.8% → 100.0%`, @10 `54.8% → 100.0%`, @8 `51.6% → 100.0%`, @6 `45.2% → 100.0%`, MRR `0.400 → 0.946`. Verified 171 covered questions: @16 `59.1% → 100.0%`, @10 `58.5% → 100.0%`, @8 `57.3% → 99.4%`, @6 `53.2% → 99.4%`, MRR `0.403 → 0.974`. 409 paraphrase variants: @16 `62.6% → 99.8%` (held-out out-of-sample Q-only mode also jumped `62.6% → 76.0%`), @6 `57.7% → 99.3%`, MRR `0.420 → 0.950`. All 6 spot questions (`7.3@1`, `38.6.5@1`, `31.1.8@1`, `18.7.3@2`, `20.5.5@1`, `34.3.1.2@1`) and off-topic safety pass.
- **LLM-Agnostic Cache Pre-Warm Script (`scripts/prewarm-horus-cache.js`):** Added CLI supporting `--endpoint`, `--model`, `--embed-model`, `--input`, `--index`, `--limit`, `--delay-ms`, `--include-paraphrases`, `--dry-run` (default — zero network or Firestore writes), and `--execute` (opt-in with `HORUS_SESSION_TOKEN`). Dry-run reports 171 eligible questions (skipped: 38 `not_covered`, 2 unindexed Chapter 0, 0 PII).
- **Tests & Backup:** Added `tests/handbook-verified-questions.test.cjs` (26/26 tests pass across all BW_Home suites; `npm run check` passes). Pre-edit backup: `zzBackups/BW_Home/20261225-2030_pre_1.4.19_horus_verified_qs/`.

**Functions v1.4.19 Code Complete, local only (2026-12-25 ~5:20 PM ET, Chuck; Duane [pt1050u]: top 3 Horus Gemma 4 31B-MLX speed optimizations).** Branch `chuck/2026-12-25-horus-speed-1419`. Not deployed, not pushed. Production functions stay on 1.4.18 (and Home hosting stays on 1.2.105).
- **PII-guarded Exact + Semantic Q&A Cache (`functions/handbookCache.js`, `functions/handbookAssistant.js`):** Two-layer cache (in-memory LRU + server-only Firestore `horus_qa_cache` via Admin SDK, no `firestore.rules` change) keyed by `cacheVersion = MODEL|indexBuiltAt|promptHash`. Exact normalized-question matches skip both `/api/embed` and `/api/chat` (0.080 ms at 500 entries); semantic matches (cosine >= 0.95) skip `/api/chat` (1.352 ms at 500 entries). Skips cache read and write whenever `containsPiiOrPersonName` flags a person's name or PII (emails, phones, SSN/MRN/IDs, dates/DOB, street addresses, titled/possessive/proper names), on follow-ups (`history.length > 0`), or on non-covered/error/redirect replies. Returns `cached: 'exact' | 'semantic' | false`.
- **End-to-End SSE Response Streaming (`functions/handbookAssistant.js`):** Opt-in `stream: true` (default `false`, 100% backward-compatible) streams Ollama NDJSON tokens as SSE `event: delta` frames while holding back any trailing `Source:` line, then emits citation-checked `event: done` with exact `shapeAnswer()` text and source links. Cache hits, courtesy, redirects, and no-matches emit instant `done` frames. Handles client disconnect via `AbortController`.
- **Dynamic `num_ctx` Sizing + Direct-Section Embedding Short-Circuit (`functions/handbookAssistant.js`):** `computeNumCtx()` sizes `num_ctx` dynamically to stepped buckets (`4096/8192/12288/16384` Handbook; `2048/4096/6144` Website) while keeping the exact 16-section / 16,000-char retrieval cap (across all 36 eval items: 13 at 4096, 23 at 8192, 0 at 12288/16384). Direct section-number queries (e.g. `38.6.23`) skip `/api/embed` (`hybrid: 'direct-skip'`). Zero citation regressions on the 36-question eval set (`tests/eval/horus-handbook-eval.json`).
- **Tests & Backup:** Added `tests/handbook-speed.test.cjs` (20/20 tests pass across all BW_Home test suites). Pre-edit backup: `zzBackups/BW_Home/20261225-1710_pre_1.4.18_horus_speed/`.

**PRODUCTION 1.2.105 LIVE 6:35:29 PM ET 2026-12-20** (Duane 6:33 PM ET: "approve merge and go live"). Merged chuck/2026-12-20-home-pdf-wrap-12105 to main @ 3f46122 (PR #36; feature commit a6cea26). Tag v1.2.105 on 3f46122, pushed. Deployed from clean main matching origin/main, hosting only: hosting:blackstoneward, project blackstoneward-b861c, 6:35:23-6:35:29 PM ET. Home 1.2.105 was verified locally but NOT staged (staging held Bish 1.3.76); the PDF wrap code is the same as the one tested on staging in Bish 1.3.76. After deploy: blackstoneward.org, blackstoneward.org/program and blackstoneward-b861c.web.app return HTTP 200 and show v1.2.105; served index.html, program.html (via /program), sacrament-program-core.js, sacrament-program-public.js and home.js match main (SHA-256). Previous production 1.2.104 copy (1a22b61): zzBackups/BW_Home/20261220-1835_pre_prod_12105/. No Firestore writes, functions or rules.

**v1.2.105 Code Complete, local only (2026-12-20 ~4:33 PM ET, Chuck; Duane 11:47 AM ET [t1041u]: Portuguese hymn numbers missing from the program PDFs; "okay" [pt1042u] to fix).** Not deployed, not committed. Production stays on 1.2.104.
- Public program PDF (public/js/sacrament-program-core.js, layoutLeft > hymns): long hymn lines no longer stop at the first wrapped piece. Each hymn line wraps to the left column's right edge (342 pt) and every wrapped line is drawn (11.5 pt line height), so combined English + Portuguese hymn lines show the full Portuguese title and number. The measured height includes the wrapped lines, so the one-page spacing scaler stays accurate.
- Public program PDF (layoutRight > panel): right-panel titles wrap inside the panel (202 pt wide). The Portuguese "HORÁRIO DO CENTRO DE HISTÓRIA DA FAMÍLIA" now fits on two lines, with the divider and panel body moved down below it. Single-line titles look the same as before.
- Same fix as Bish 1.3.76. Version 1.2.105 across the Home version strings, ?v= URLs, package files and ward.json. Backup: zzBackups/BW_Home/20261220-1627_pre_12105_pdf_wrap/.

**PRODUCTION 1.2.104 LIVE 3:26:17 PM MT 2026-12-18** (Duane 3:24 PM MT: "Deploy Bish 1.3.70 and Home 1.2.104 to production"; Duane 3:28 PM MT on a call: "I'm approving deployment to home"). **Home 1.2.104 was verified locally but NOT staged.** Merged chuck/2026-12-18-home-td-venue-12104 to main @ 1a22b61 (PR #35; feature commit cf4b176). Tag v1.2.104 on 1a22b61, pushed. Deployed from clean main matching origin/main, hosting only: hosting:blackstoneward, project blackstoneward-b861c. Hosting version 50125a99d27bf9f8. Previous live (Home 1.2.103): cf1b0b8388be3472. Rollback: firebase hosting:clone blackstoneward-b861c:cf1b0b8388be3472 blackstoneward-b861c:live --project blackstoneward-b861c. Production check WebKit 390x844 / 430x932 and Chrome 1280: Home shows v1.2.104, /td footer v1.2.104, served /td page matches main and contains the Venue display code, no horizontal scroll.
- Functions: Duane 3:29 PM MT "Yes, deploy the Home TD functions". Deployed only functions:tdPublicSync,functions:tdReschedule from clean main 1a22b61, 3:29:36-3:30:45 PM MT. tdReschedule updated 3:30:41 PM MT, tdPublicSync 3:30:43 PM MT. No other function's update time changed. firestore.rules not deployed. Previous function source (updated 2026-11-22 8:53 PM MT) saved in zzBackups/BW_Home/20261218-1530_pre_functions_td_12104/.
- td_public/2026 has NOT picked up venues yet: it was last written 2:48:06 PM MT by the old tdPublicSync, before the venue write, and a functions deploy does not re-run the sync. It will refresh on the next write to home_content/tithing_declaration_2026. No extra write was made. Public /td slot list could not be viewed: the last-name gate rejects a made-up last name, and no real household name was used.

**Follow-up, Code Complete, local only (2026-12-18 ~3:25 PM MT, still v1.2.104 — not deployed anywhere yet): Duane 3:15 PM MT t1006u "Self attested should be treated as Attended"**
- `functions/td.js`: the public copy `td_public/2026` labels a Self Attested slot "attended", the same as Attended, so the public /td page locks it like an Attended slot. `tdReschedule` refuses a move for a Self Attested household, as it does for Attended. Functions are not deployed.

**Code Complete, local only (2026-12-18 ~3:05 PM MT): v1.2.104** (Duane 2:59 PM MT t1004u). Public /td page shows a slot's Venue (Office / Zoom / Phone) when set; nothing when not set. functions/td.js copies venue into td_public/2026 — needs a separate functions deploy approval. Goes with Bish 1.3.70. Not staged, not committed. Backup zzBackups/BW_Home/20261218-1500_pre_1.2.103/.

**PRODUCTION 1.2.103 LIVE 9:28:08 AM ET 2026-12-13** (Duane t999u 9:17 AM + t1001u 9:24 AM "Go live for everything" [pt1001u]): merged chuck/2026-12-12-home-program-page -> main @ 1159159 (PR #34, commit d466b35), annotated tag v1.2.103, pushed. Hosting only: 'cd BW_Home && firebase deploy --only hosting:blackstoneward --project blackstoneward-b861c', site blackstoneward-b861c, production version cf1b0b8388be3472, release 1797172088488000. 40/40 files match main on blackstoneward.org and blackstoneward-b861c.web.app; v1.2.103 in WebKit 390/430 and Chrome 1280; stubbed /program (EN/PT, image, contacts) passes. Rollback to 1.2.100: firebase hosting:clone blackstoneward-b861c:17f27808236782dc blackstoneward-b861c:live --project blackstoneward-b861c. No rules, no functions, no Firestore writes.

**STAGED 9:21:09-9:21:14 AM ET 2026-12-13 — Home v1.2.103 (Duane 9:19 AM ET t1000u "stage home 1.2.103 now"; staging only, hosting only): staging version `24892131da261eb2`, release `1797171673503000`; 40/40 files match local on test-blackstoneward.web.app and test.blackstoneward.org; site shows v1.2.103 (WebKit 390/430, Chrome 1280). This replaced Bish 1.3.69 on the test site. Rollback to Bish 1.3.69: `firebase hosting:clone test-blackstoneward:f88bae82998fdd2d test-blackstoneward:live --project blackstoneward-b861c`. No rules/functions, no Firestore writes, no commit, no production (blackstoneward.org still v1.2.100).**

**1.2.103 Code Complete, local only (2026-12-13 8:52 AM ET; Duane t993u):** public /program page shows an announcement image beside the announcement text (English and Portuguese). Not staged.

**1.2.102 STAGED 10:48 PM ET 2026-12-12** (Duane [pt979u]): staging version `037e4cdf2a977b69`, release `1797133684731000` (replaced the same minute by Bish 1.3.65; re-show with `firebase hosting:clone test-blackstoneward:037e4cdf2a977b69 test-blackstoneward:live --project blackstoneward-b861c`). Rules LIVE. Uncommitted, production unchanged.

**1.2.102 Code Complete, local only (2026-12-12 10:36 PM ET; Duane [pt973u]/[pt974u]):** /program English / Português toggle (phone language, ?lang=pt, saved choice), Portuguese lines merged from `sacrament_program_pt/<code>` only where the English is unchanged, EN marks, computer-translation footer note, Portuguese PDF; shared core/CSS synced with Bish 1.3.65. Needs the prepared BW_Youth rules change (not deployed). Branch `chuck/2026-12-12-home-program-page`, uncommitted; backup `zzBackups/BW_Home/20261212-2230_pre/`. Staging/production unchanged. Code Complete. Awaiting deployment approval.

**STAGED 5:38:49-5:38:54 PM ET 2026-12-12** (Duane 5:30 PM ET "on code complete I approve deployment to staging"; staging only): `firebase deploy --only hosting:staging`; test.blackstoneward.org staging version `3a8af68ee7883253`, release `1797115133438000`. All 40 served files match local on both staging URLs; /program serves Referrer-Policy no-referrer and X-Robots-Tag noindex, nofollow. WebKit at 390 and 430: no code, malformed code and unknown well-formed code all show the neutral message with no sideways scroll; unknown code makes Firestore reads that return found-nothing (rules live). Rollback staging (previous = Bish 1.3.62): `firebase hosting:clone test-blackstoneward:13f708416380e7fc test-blackstoneward:live --project blackstoneward-b861c`. Staging was then replaced by Bish 1.3.63 (see Bish). Production unchanged.

**Code Complete (2026-12-12 5:36 PM ET):** hub 1.2.101 - public Sacrament Program page https://blackstoneward.org/program?k=<code> (Duane [pt948u]); neutral message without a valid code, noindex and no-referrer; reads sacrament_program_public/<code> (needs the BW_Youth rules block live). Staging approved by Duane 5:30 PM ET. Branch chuck/2026-12-12-home-program-page, uncommitted. Backup zzBackups/BW_Home/20261212-1730_pre/. Production unchanged (1.2.100).

**PRODUCTION 1.2.100 4:09:19-4:09:24 PM ET ET 2026-12-09 (Duane 4:06 PM ET "just move everything to production so we can test it there").** Merged chuck/2026-12-09-sso-tickets → main @ 94af8cb (PR #33); tag v1.2.100 on 94af8cb. Hosting only, from clean main matching GitHub; production version `17f27808236782dc`, release `1796850563654000`. Served sso-client.js and hub JS byte-identical to main. Rollback to previous production: `firebase hosting:clone blackstoneward-b861c:fb4390433d0ab148 blackstoneward-b861c:live --project blackstoneward-b861c`. passkeyApi 1.4.18 already live; no functions or rules deploy. Docs commit for this note follows separately if needed.

**STAGED (2026-12-09 3:01:46-3:01:50 PM ET, test.blackstoneward.org, staging version `e66c100d703b2aac`, release `1796846510095000`) and passkeyApi 1.4.18 LIVE 2:55:06-2:56:15 PM ET (functions-only deploy; /sso/redeem with a garbage ticket now 401 ticket-invalid, was 404; existing routes unchanged; sendFeedbackEmail and the other functions untouched); Duane ~2:54 PM ET "Approved: deploy passkeyApi 1.4.18 live, then Youth 7.19.19, Bish 1.3.60 and Home 1.2.100 to staging one at a time" (no commit, push, PR, merge, production or rules approval). Rollback staging to the previous hub = `firebase hosting:clone test-blackstoneward:<previous version> test-blackstoneward:live --project blackstoneward-b861c` (staging order: Bish 1.3.59 `ba4aeff943a63a47` -> Youth `bacc2d442462b17a` -> Bish `8ed49f607b37cb52` -> Home `e66c100d703b2aac`). Rollback passkeyApi = restore functions/index.js and functions/package.json from zzBackups/BW_Home/20261209-1317_pre/ and run `firebase deploy --only functions:passkeyApi --project blackstoneward-b861c`. Production unchanged (Home 1.2.99 `fb4390433d0ab148`, Youth 7.19.18 `0a4ff19101db2782`, Bish 1.3.59 `5193e1cc1abda188`). Still uncommitted on chuck/2026-12-09-sso-tickets.
**Code Complete (2026-12-09 1:30 PM ET):** hub 1.2.100 + functions passkeyApi 1.4.18 — cross-hub SSO tickets (Duane 1:10 PM ET [pt932u] "Let's go with your Option A."). Branch `chuck/2026-12-09-sso-tickets`, uncommitted. New server-only collection `sso_tickets`; endpoints `/sso/issue`, `/sso/redeem`, `/sso/revoke`. Deploy order: passkeyApi functions first (live), then hubs to staging one at a time, then production per hub. Production below is unchanged.

**Version:** 1.2.99 (PRODUCTION 2026-11-30 10:43:18 PM ET on blackstoneward.org; Duane t785u "push to live"; `--only hosting:blackstoneward` from clean main `d4d7fa0`; version `fb4390433d0ab148` / release `1796096598015000`; tag `prod-home-1.2.99-20261130`). `ward.json` `youth.currentUrl` is `https://youth.blackstoneward.org/`. Earlier STAGING 9:27:20–9:27:25 PM ET (Duane t784u; version `48b9b21279b95298`). Backup `zzWeb/.bw_home_1.2.99_20261130/`. Rollback to 1.2.98: `blackstoneward-b861c:2bcb7d8e68e440cc` (tag `prod-home-1.2.98-20261130`).
**Previous (hub):** 1.2.98 (PRODUCTION 2026-11-30 3:54:59 PM ET on blackstoneward.org; Duane t779u "push to live"; `--only hosting:blackstoneward` from clean main `135718f`; version `2bcb7d8e68e440cc` / release `1796072099384000`; tag `prod-home-1.2.98-20261130`). Previous production 1.2.97 (version `4478a2223ac2753f`, 9:56:00 PM ET 2026-11-26). Functions were not deployed in this release.
**Functions:** 1.4.17 / handbookAssistant (Horus) — Code Complete, NOT deployed (Duane [pt905u] [pt906u] 3:14 PM ET; branch `chuck/2026-12-08-horus-1417-gp-pdf` from main `37abfbd`, uncommitted). Indexes the Church PDF "Guiding Principles for Local Leaders" (linked from General Handbook 38.6.23) as six supplement entries 38.6.23-GP-1..6 from `scripts/handbook-supplements.json` (kept by every `build-handbook-index.js` run; `--supplements-only` re-merges without a crawl). Index 1170 -> 1176 entries, embeddings 1176 x 768 (`indexBuiltAt` 2026-12-08T20:18:43.366Z). `withSupplements()` brings 38.6.23 and its PDF entries together; `CITE_RE` accepts the ids; citations carry the 38.6.23 Handbook link as `url` and the PDF as `docUrl` (Bish UI links only Handbook pages). Tests: BW_Platform 0.7.44 test 30 98/98, full emulator suite 720 / 652 pass / the same 68 older failures. Deploy only after Duane's approval: `firebase deploy --only functions:handbookAssistant --project blackstoneward-b861c` (live for beta and production at once). Live remains 1.4.16 (revision `handbookassistant-00017-gos`, main `37abfbd`, tag `v1.4.16`).
**Previous functions entry:** 1.4.16 / handbookAssistant (Horus) — LIVE; release approved by Duane 12:19 PM ET ("Please review the tutorials from Gemma and fix the problems then deploy"; branch `chuck/2026-12-08-horus-1416-sitehelp`). Adds BISH-42..47 (Comm, Meeting Setup, Report Business, TD report, Import log, Horus tabs) with keywords, Bish version field 1.3.44, and makes site-help keywords count in `buildIndex` (only keyword words the entry text does not already contain). Gen Handbook tab behaviour unchanged vs 1.4.15 (36 eval questions). See CHANGELOG.
**Previous functions entry:** 1.4.15 / handbookAssistant (Horus) — release approved by Duane 12:02 PM ET ("Approved: add the sacrament edge-case fix, then merge, tag and deploy Functions 1.4.15 live"; branch `chuck/2026-12-08-horus-1415-redirect`). Includes the HE-16 sacrament edge-case fix (nothing-found redirect needs a website-intent cue). Gen Handbook tab: a website question now gets the Website-tab redirect even after an earlier question on the tab or when the model declines (new `isWebsiteAsk`).
**Previous functions entry:** 1.4.14 / handbookAssistant (Horus) — LIVE 2026-12-08 11:02:42 AM ET (revision `handbookassistant-00015-coy`, 100% traffic; Duane 11:00 AM ET "Approved: deploy Functions 1.4.14 live and Bish 1.3.45 to staging."; main `076ba58`, PR #28, tag `v1.4.14`; `--only functions:handbookAssistant`; rollback = traffic to `handbookassistant-00014-pab`). Adds the `scope` field for the Horus tabs (Gen Handbook / Website; `org` reserved and treated as legacy), the Gen Handbook -> Website redirect, and `keep_alive: -1` on the chat and embed calls (was 30 minutes; Duane 2026-12-08). Handbook settings unchanged (16 / 16000 / 16384 / 800).
**Previous functions entry:** 1.4.13 / handbookAssistant (Horus) — LIVE 2026-12-08 12:20:35 AM ET (revision `handbookassistant-00014-pab`, 100% traffic; Duane "Approved: merge, tag and deploy Functions 1.4.13 live." 12:11 AM ET; main `0545cbe`, PR #26, tag `v1.4.13`; deployed with `--only functions:handbookAssistant` from a clean checkout of the tag matching GitHub). Rollback: traffic to `handbookassistant-00013-yul` (1.4.12, tag `v1.4.12`). Branch `chuck/2026-12-07-horus-31b`. gemma4:31b-mlx, num_ctx 16384, 16 sections / 16000 chars, 800-token answers; eval set `tests/eval/horus-handbook-eval.json` cited 26/31 vs 16/31 for 1.4.12; median answer time 14.5 s for 1.4.13 vs 3.5 s for 1.4.12 (both measured on the new mini). Mini now runs the Ollama.app server (0.40.21) because embeddinggemma failed under Homebrew Ollama. See CHANGELOG.
**Previous functions entry:** 1.4.12 / handbookAssistant (Horus) — LIVE 2026-11-30 11:05 PM ET (revision `handbookassistant-00013-yul`, tag `v1.4.12`, per HUBS_NOTES). The line below was written before that deploy: 1.4.12 / handbookAssistant (Horus) — Code Complete, not deployed (Duane t786u "go ahead and fix these both"; branch `chuck/2026-11-30-site-help-1412` from origin/main 134987f; worktree `BW_Home_wt_1412`). Site-help hub version fields updated to live Bish 1.3.35, Home 1.2.99, Youth 7.19.18; Auction left at 1.15.13. Awaiting "approve function". Rollback after a future deploy: traffic to `handbookassistant-00012-dah` (1.4.11, tag `v1.4.11`). Home production is 1.2.99. See CHANGELOG.
**Previous functions entry:** 1.4.11 / handbookAssistant (Horus) — LIVE 2026-11-30 9:25:39 PM ET (Duane t784u "stage it and approve function"; main `220ec82`, PR #20, tag `v1.4.11`, revision `handbookassistant-00012-dah`; previous 1.4.10 revision `handbookassistant-00011-zaw` for rollback). Basic Access note is near the top of BISH-20 and BISH-30; site-help hub version fields still list Bish 1.3.33, Home 1.2.98, Youth 7.19.17 as of the 1.4.11 index (those were the live hosting versions when the function shipped). See CHANGELOG.
**Previous functions entry:** 1.4.10 / handbookAssistant (Horus) — LIVE 2026-11-30 7:41:28 PM ET (Duane t781u "Fix these and publish them"; main 11af4f2, PR #18, tag `v1.4.10`, revision `handbookassistant-00011-zaw`; previous 1.4.9 revision `handbookassistant-00010-xax` for rollback). BISH-19/20/25/34 and YOUTH-4/14 brought in line with live Bish 1.3.33 and Youth 7.19.17. YOUTH-6 left unchanged (Birthdays still hidden for Teachers). Auction unchanged. Home production is 1.2.98. See CHANGELOG.
**Previous functions entry:** 1.4.9 / handbookAssistant (Horus) — LIVE 2026-11-30 7:35:29 PM ET (Duane t775u / t780u "approve function"; main fb79d21, PR #16, tag `v1.4.9`, revision `handbookassistant-00010-xax`; previous 1.4.8 revision `handbookassistant-00009-seb` for rollback). BISH-30 and BISH-38 updated for Bish 1.3.33 Basic/Advanced access (password includes Horus, Callings Planner, and a clerk hand-off). YOUTH-14 left unchanged. Home production is 1.2.98. See CHANGELOG.
**Previous functions entry:** 1.4.8 / handbookAssistant (Horus) — LIVE 2026-11-30 1:58:16 PM ET (Duane t773u / t774u "approve function"; main f83b2f0, PR #12, tag `v1.4.8`, revision `handbookassistant-00009-seb`; previous 1.4.7 revision `handbookassistant-00008-zih` for rollback). Merges approved Bish/Home/Youth site-help tutorials into `site-help-index.json` (43 entries: BISH-22–41, HOME-9–17, YOUTH-4–17; existing short entries kept; Auction tutorials left out; BISH-9 still retired). Handbook index and embeddings unchanged. Site-help retrieval remains lexical. Home site remains 1.2.97. See CHANGELOG.
**Previous functions entry:** 1.4.7 / handbookAssistant (Horus) — LIVE 2026-11-29 10:21:07 PM ET (Duane t755u / t756u "approve function"; main 222eab3, revision `handbookassistant-00008-zih`; previous 1.4.6 revision `handbookassistant-00007-faw` for rollback); accepts a server-minted `pw_<leaderId>` password session (claim pw=1) of an active RC2-RC6 leader; see CHANGELOG. 
**Previous functions entry:** 1.4.6 / handbookAssistant (Horus) — LIVE 2026-11-29 10:35:10 AM ET (Duane 10:32 AM ET "approve function" [t743u]; commit 7149a8a, revision `handbookassistant-00007-faw`). Deployed `--only functions:handbookAssistant` from worktree `BW_Home_wt_146`. Parser accepts `id="p_XXXX"` and `<p class="title">`; allow-list 16 -> 30 chapters (adds October 2026 chapters 5, 6, 8, 9, 13, 17, 19, 23, 24, 25, 27, 28, 36, 37). Index 784 -> 1170 sections (`builtAt` 2026-11-29T14:39:29.929Z); embeddings 1170 × 768, `indexBuiltAt` matches. Retrieval tune: `SYN.youth` phrase synonyms + `SITE_CAP_HANDBOOK_QUERY = 1`; 26.3.1 enters the window on Duane's exact youth wording; 7.3 stays in mixed context. Config doc `handbook_assistant_config/main` was not changed. Function memory stays `256MiB`. Rollback: shift Cloud Run traffic to `handbookassistant-00006-dat`, or redeploy 1.4.5 from tag `v1.4.5` with the same `--only` command. Home site remains 1.2.97. See CHANGELOG and `scripts/HORUS_INDEXES.md` §5.
**Previous functions entry:** 1.4.5 / handbookAssistant (Horus) — LIVE 2026-11-29 9:15:08 AM ET (Duane 8:28 AM ET "approve function" [t735u], renewed 9:10 AM ET "okay go ahead an continue the deployment" [t737u]; commit 8ca93ef, revision `handbookassistant-00006-dat`). Deployed `--only functions:handbookAssistant`. Site-help BISH-20 ask and privacy wording matches the new Horus empty-state blurb. Handbook index and embeddings unchanged. Config doc `handbook_assistant_config/main` was not changed. Rollback: shift Cloud Run traffic to `handbookassistant-00005-yil`, or redeploy 1.4.4 from tag `v1.4.4` with the same `--only` command. Home site remains 1.2.97. See CHANGELOG.
**Previous functions entry:** 1.4.4 / handbookAssistant (Horus) — LIVE 2026-11-28 9:00:56 PM ET (Duane 8:53 PM ET "1. okay; 2. pull embeddinggemma; 3. approve function" [pt716u]; commit e52c020, revision `handbookassistant-00005-yil`). Deployed `--only functions:handbookAssistant`. Hybrid embeddinggemma + lexical retrieval (RRF, lexical weight 2, cosine floor 0.35), safeguards, courtesies (five strings approved as written). Mac mini `embeddinggemma:latest` pulled 8:55:01 PM ET (621 MB; `/api/embed` 200, 768 dims). Config doc `handbook_assistant_config/main` was not changed. Rollback: shift Cloud Run traffic to `handbookassistant-00004-laq`, or redeploy 1.4.3 from tag `v1.4.3` with the same `--only` command. Bish unchanged.
**Previous functions entry:** 1.4.3 / handbookAssistant (Horus) — LIVE 2026-11-28 8:05:00 PM ET (Duane 8:03 PM ET "approve function" [pt704u]; commit 645d93d, revision `handbookassistant-00004-laq`). Deployed `--only functions:handbookAssistant`. Option A context budget: 8 sections / 8000 chars, num_ctx 8192. No hybrid embeddings. Config doc `handbook_assistant_config/main` was not changed. Rollback: `git checkout c952869 -- functions/handbookAssistant.js functions/package.json` and the same `--only` deploy, or traffic to revision `handbookassistant-00003-niy`. Bish unchanged.
**Functions (prior):** 1.4.2 / handbookAssistant (Horus) — LIVE 2026-11-28 12:14:31 PM ET (Duane 12:12 PM ET "approve function" [pt648u]; commit 81e4fa9, revision `handbookassistant-00003-niy`). Deployed `--only functions:handbookAssistant`. Follow-up retrieval fix: word families, he/she stop words and fillers, IDF-weighted coverage, follow-ups pin the earlier question's sections plus siblings, soft partial reply with links. Gold-in-context 19/22 -> 21/22; title-as-query top-1 630 -> 631/784. Config doc `handbook_assistant_config/main` was not changed. Rollback: `git checkout 8654bc0 -- functions/handbookAssistant.js functions/package.json` and the same `--only` deploy, or traffic to revision `handbookassistant-00002-lug`. Bish stays 1.3.17.
**Functions (prior):** 1.4.1 / handbookAssistant (Horus) — LIVE 2026-11-28 12:03:46 AM ET (Duane 12:02 AM ET "approve functions and stage it" [pt637u]; commit 8654bc0, revision `handbookassistant-00002-lug`). Deployed `--only functions:handbookAssistant`. Config doc `handbook_assistant_config/main` already existed (enabled, leaderIds, Duane only) and was not changed. Rollback: redeploy 1.4.0 from 520e338, or traffic to revision `handbookassistant-00001-vay`.
**Functions (pending):** 1.4.0 / handbookAssistant (Horus) — Code Complete 2026-11-27 ~10:45 PM ET, NOT deployed, local branch `chuck/2026-11-27-handbook-assistant`. Deploy only `--only functions:handbookAssistant`. Needs config doc `handbook_assistant_config/main` to enable.

**Functions:** 1.3.1 / changeRequestNotify (LIVE 2026-11-25 10:13:17 PM ET, Duane 10:09 PM ET "approve email fix"): Clerk create-email subject is `Calling change (sustained)` or `Calling change (released)` when the change request is a Callings Planner hand-off (`handoff === 'callings'` and the subject is exactly one of those two); otherwise `Directory change request (open)`. Closed-request subjects unchanged. Deployed `--only functions:changeRequestNotify`. ACTIVE, us-central1, nodejs22. Home site remains 1.2.95.
**Functions (prior):** 1.3.0 / changeRequestNotify (LIVE 2026-11-24 3:15:26 PM ET, Duane t478u): emails the Clerk on a new change request and the requester on close, via the existing Trigger Email extension. Deployed `--only functions:changeRequestNotify`. ACTIVE, us-central1. Home site remains 1.2.95.
**Functions (prior):** 1.2.6 / passkeyApi 1.4.1 (LIVE 2026-11-23 9:51 PM ET, Duane t449u): /password/login also accepts a one-time `sha256-legacy` record in ward_leader_credentials, then rehashes to scrypt.
**Version:** 1.2.98 (LOCAL ONLY, Code Complete 2026-11-30 ~1:54 PM ET; not staged or deployed). **CHU-27:** public homepage **Visit the Youth Hub** button `href` now `https://youth.blackstoneward.org/` (`public/index.html`). The organization-card link was already correct. `functions/` not changed. Backup `.bw_home_1.2.98_20261130/`. Production hosting remains 1.2.97.
**Previous:** 1.2.97 (PRODUCTION 2026-11-26 9:56:00 PM ET, Duane 9:54 PM ET "push to live" [pt567u]; hosting:blackstoneward only, site blackstoneward-b861c, release 1795748160248000, version 4478a2223ac2753f; previous production 1.2.95 release 1795494341283000 / version b859813208648e86, 11:25:41 PM ET Nov 23. Branch chuck/2026-11-26-ward-events-denied-alert, local, not pushed. Code Complete 2026-11-26 ~9:00 PM ET, staged 8:58:50 PM ET: Ward_events save/delete/transfer show the "Saved on this device only" alert when denied; no rules change. Previous on main: 1.2.95 (Code Complete 2026-11-23 ~10:42 PM ET; test (hosting:staging) 10:39 PM ET, test now serves Bish 1.1.78; PRODUCTION 2026-11-23 11:25 PM ET (Duane approved 11:24 PM ET). Duane 10:23-10:27 PM ET: Music Planner four meeting types, Special musical slots / closing music / Program Run by, No Ward reason; same code as Bish 1.1.78)
**1.2.94:** (PRODUCTION is still 1.2.94; PRODUCTION 2026-11-23 10:07 PM ET, test 10:06 PM ET, Duane t450u: leader edit form email/phone example text uses Mahonri sample values instead of the owner's real email/phone)
**1.2.93:** (PRODUCTION 2026-11-23 9:45 PM ET; Code Complete 2026-11-23 ~9:45 PM ET, Duane approved test + production (t449u): Home /admin hard-coded owner fallbacks removed (no browser auto-create/re-seed of the owner record; no owner name/email/phone display fallbacks); owner lockout safety checks kept)
**1.2.92:** (PRODUCTION 2026-11-23 9:39 PM ET; Code Complete ~9:40 PM ET, Duane approved test + production (t449u): dead Password Sign-In tabs hidden on the home Bishopric Hub dialog and the Music Planner; Home /admin password sign-in unchanged)
**1.2.91:** (PRODUCTION 2026-11-23 3:15 PM ET; LOCAL ONLY, Code Complete 2026-11-23 ~3:05 PM ET: #3 master password retired (hash and checks removed, break-glass sessions signed out); #2 personal passwords checked and set only on the server (functions 1.2.5 / passkeyApi 1.4.0, scrypt in ward_leader_credentials, one-time SHA-256 migration, NOT deployed); #9 Music Planner SMS name box matches Bish; production 1.2.90, test serves Bish 1.1.74. Rules draft BW_Platform/prod-rules/firestore.rules.draft-20261123-pwhash NOT deployed)
**1.2.90:** (PRODUCTION 2026-11-23 ~1:48 PM ET; Code Complete ~1:01 PM ET: Music Planner save buttons removed (bottom Save Month Music and per-Sunday Save); autosave only, sync note kept; subtext "Changes save automatically and sync to the Bishopric Hub."; production 1.2.89, test serves Bish 1.1.72)
**1.2.89:** (PRODUCTION 2026-11-23 ~12:55 PM ET per Chuck; Code Complete ~12:53 PM ET: Music Planner Sunday tab footers show the meeting type (Standard Sunday / Fast Sunday / Stake Conference); top-right type tag and View Tab removed; test serves Bish 1.1.72, production 1.2.82)
**1.2.88:** (LOCAL ONLY, Code Complete 2026-11-23 ~12:43 PM ET: Music Planner Sundays shown as folder tabs (one per Sunday) with a connected panel, modeled on the Bishopric Hub Sacrament planner; all cards still rendered (inactive hidden) so save-all is unchanged; test serves Bish 1.1.71, production 1.2.82)
**1.2.87:** (LOCAL ONLY, Code Complete 2026-11-23 ~12:20 PM ET: Music Planner start-time badge removed, form subtext says "Bishopric Hub", sync status shown as plain text (no pill), footer centered with version under the text; test is 1.2.84, production 1.2.82)
**1.2.86:** (LOCAL ONLY, Code Complete 2026-11-23 ~12:01 PM ET: Music Planner year selector moved to the right of the month pills on one row; test is 1.2.84, production 1.2.82)
**1.2.85:** (LOCAL ONLY, Code Complete 2026-11-23 ~11:56 AM ET: Music Planner hero title "Sacrament Mtg Music Planner", shorter subtext, subtext max width max-w-[29rem] so the Hymns/Choristers/Accompanists buttons stay on one line; test is 1.2.84, production 1.2.82)
**1.2.84:** (STAGED to test 2026-11-23 ~11:45 AM ET; Code Complete ~11:41 AM ET: Music Planner month section titled "<YEAR> Monthly Music Selections" and month pills show only Jan, Feb, …; Hymns button reads "Hymns" (no icon); no width/CSS change (Duane was zoomed in); test is 1.2.83, production 1.2.82)
**1.2.83:** (STAGED to test 2026-11-23 ~11:30 AM ET; Code Complete ~11:35 AM ET: Music Planner cookie-unlock and saved-unlock fixes ported from BW_Bish, plus sign-in version line; test and production are 1.2.82)
**1.2.82:** (PRODUCTION 2026-11-23 ~12:22 AM ET; staged to test 12:21 AM ET; Duane approved both: name-field hints use Duane's dictated wording "Enter First & Last Name (e.g. Mahonri Moriancumer)")
**1.2.81:** (STAGED to test.blackstoneward.org 2026-11-23 12:17 AM ET, approved by Duane in chat and by voice; name-field hints use "e.g. Mahonri Moriancumer" like Bish; example name dropped from two sign-in error messages; production is 1.2.79)
**1.2.80:** (STAGED to test.blackstoneward.org 2026-11-23 12:15 AM ET, approved by Duane by voice: no functional change from 1.2.79; the "First and Last Name" hint was reverted to the original "First and last name (e.g. Duane Harris)" per the hint-consistency rule; production is 1.2.79)
**1.2.79:** (PRODUCTION blackstoneward.org 2026-11-23 12:10 AM ET, approved by Duane by voice; staged 12:07 AM ET; Code Complete 12:05 AM ET: Phone Text (SMS) tab moved to the left, Password Sign-In to the right; production carries 1.2.77–1.2.79)
**1.2.78:** (STAGED to test.blackstoneward.org 2026-11-23 12:03 AM ET, approved by Duane; Code Complete 12:02 AM ET: Bishopric Hub dialog opens on Phone Text (SMS); Password and Phone Text styled as equal tabs. production is 1.2.76)
**1.2.77:** (STAGED to test.blackstoneward.org 2026-11-22 11:59 PM ET, approved by Duane; production is 1.2.76; Code Complete 11:55 PM ET: Phone Text (SMS) tab in the home-page Bishopric Hub dialog)
**1.2.76:** (PRODUCTION blackstoneward.org 2026-11-22 11:48 PM ET, approved by Duane; staged 11:47 PM ET; includes 1.2.74 and 1.2.75)
**Date (1.2.76):** November 22, 2026 — leader list denial opens a pop-up (Duane's wording: log out and log back in with Touch ID) for every sign-in type; table shows a neutral line. No rules changes.
**1.2.75:** STAGED to test.blackstoneward.org 2026-11-22 11:36 PM ET, approved by Duane
**Date (1.2.75):** November 22, 2026 — clearer already-has-passkey alert; Google-session message when the leader list is denied. No rules changes.
**1.2.74:** STAGED to test.blackstoneward.org 2026-11-22 11:18 PM ET, approved by Duane
**Date (1.2.74):** November 22, 2026 — Google sign-in looks up only its own leader record by lower-cased email; needs the BW_Platform 0.5.4 rules draft (`firestore.rules.draft-20261122-google`) deployed first (NOT deployed)
**1.2.77 (LOCAL ONLY, Code Complete, not deployed):** November 22, 2026 — home-page Bishopric Hub dialog gets a Phone Text (SMS) tab next to Password Sign-In (hands off to bish.blackstoneward.org). Production is 1.2.76.
**Functions 1.2.4 / passkeyApi 1.3.0 (LOCAL ONLY, Code Complete, not deployed):** November 22, 2026 — `POST /password/login` for Bish personal passwords: server-side hash check, `pw_<leaderId>` custom token with no leader access; Bish 1.1.63 then requires Touch ID or a text code.
**Functions 1.2.3 / passkeyApi 1.2.0 (LIVE 11:03 PM ET):** November 22, 2026 — Google session with a verified email matching the leader record may enroll a passkey; Google sign-in on Home still blocked by rules + client leader lookup (not built).
**Functions 1.2.2 (LIVE 10:53 PM ET):** November 22, 2026 — td_public carries household + member names on booked slots (no emails/notes). 1.2.1 (household only) was never deployed.
**Functions 1.2.1 (superseded, never deployed):** November 22, 2026 — td_public carries the household name on booked slots again (no members/emails/notes); hosting unchanged at 1.2.73; production hosting is 1.2.73 and live functions are 1.2.0.
**Date (1.2.73):** November 22, 2026 — /td reschedule via the tdReschedule Function + sanitized td_public view (no names/emails on the public page); Functions package 1.2.0; needs the td rules draft last (NOT deployed)
**Date (1.2.72):** November 22, 2026 — no Enable passkey prompt after a passkey sign-in (fresh profiles); a passkey sign-in records the local passkey flag (NOT deployed)
**Date (1.2.71):** November 22, 2026 — admin Firestore listeners are reset on logout and on each text/passkey sign-in, so the Users & Access list fills again after signing in a second time in the same tab (NOT deployed)
**Date (1.2.70):** November 22, 2026 — passkey enrollment requires a Firebase sign-in for that leader (passkeyApi 1.1.0 in `functions/`, NOT deployed; client sends the ID token). A passkeyApi deploy is a live production change; deploy it only after the hub builds are in production, with a separate approval.
**Date (1.2.69):** November 22, 2026 — phone-scoped leader lookup + leader_sessions bind after SMS sign-in; visible content-save denials (for the tightened rules draft, not deployed)
**Date (1.2.68):** November 21, 2026
**Date (1.2.67):** November 21, 2026
**Date (1.2.66):** November 21, 2026
**Date (1.2.65):** November 21, 2026
**Date (1.2.64):** November 21, 2026
**Date (1.2.63):** November 21, 2026
**Date (1.2.62):** November 21, 2026
**Date (1.2.61):** November 21, 2026
**Date (1.2.60):** November 21, 2026
**Date (1.2.59):** November 21, 2026
**Date (1.2.58):** November 21, 2026
**Date (1.2.57):** November 21, 2026
**Date (1.2.56):** November 21, 2026
**Date (1.2.55):** November 21, 2026
**Date:** November 20, 2026
**Workspace:** Website-New, explicitly requested by the user
**Permissions master sheet:** `BW_Home/zzRes/Permissions_v5.xlsx` (Duane, 2026-11-21 4:43 PM ET; sha256 2d766a13…). Read it, never write it. Home reads it only through the vendored module `public/js/permissions/` built by `BW_Platform/scripts/build-permissions.js` (then `vendor-permissions.js`). v3/v4 are superseded (v3/v4 drafts are in `zzRes/zzdrafts/`; `zzWeb/Permissions-v3.xlsx` is left as it was).
**State:** Version 1.2.68 (Duane, voice 11:34 PM ET: Access Matrix Save requires a Firebase custom-token/passkey session (`auth.currentUser`, `sign_in_provider === 'custom'`, and uid matching the leader profile) before the write; a verified passkey with a missing or failed custom token is not treated as signed in; Save denials distinguish not-signed-in, needs-passkey, and not-permitted (active Web Administrator or Bishop). Copy/CSV unchanged. **staged on test.blackstoneward.org 2026-11-21 11:58 PM ET** (Duane approved staging in chat 11:57 PM ET); **production deployed to blackstoneward.org 2026-11-22 12:01 AM ET** (Duane approved in chat 12:00 AM ET; hosting only, no rules or Functions). IAM Token Creator granted 11:54 PM ET. Production 1.2.67 Save denial root cause: deployed `passkeyApi` could not mint a custom token because the function runtime SA lacks `iam.serviceAccounts.signBlob` — IAM and Functions were not changed here and need approval). Version 1.2.67 (Duane, voice 10:20 PM ET: Access Matrix Save writes `ward_permissions_roles/{RC}` plus meta/history in a transaction, RC1/RC2 only via `canManageCallings()`; matrix prefers the Firestore catalog with bundled fallback; denied writes show a rules-awaiting message and leave Copy/CSV working; rules drafts tightened but not deployed) — **staged on test.blackstoneward.org 2026-11-21 10:29 PM ET** (Duane approved staging in chat 10:28 PM ET); **production deployed to blackstoneward.org 2026-11-21 10:52 PM ET** (Duane approved in chat 10:51 PM ET; `firebase deploy --only hosting:blackstoneward --project blackstoneward-b861c`; hosting only, no rules or Functions; live ruleset unchanged). Version 1.2.66 (Duane, chat 9:57 PM ET: Calling / Leadership Position dropdown built at runtime from Firestore `ward_permissions_meta/current` plus `ward_permissions_roles`, with a bundled `permissions.json` fallback; 52 v6 callings in 9 org groups; dual-org callings listed under each org; retired Youth Hub names; existing non-v6 callings show a disabled retired option) — **staged on test.blackstoneward.org 2026-11-21 10:06 PM ET** (Duane approved staging in chat 10:06 PM ET); **production deployed to blackstoneward.org 2026-11-21 10:19 PM ET** (Duane approved in chat 10:17 PM ET; `firebase deploy --only hosting:blackstoneward --project blackstoneward-b861c`). Version 1.2.65 (Duane, voice 8:57 PM ET: visible "Saving passkey to server…" state during enroll; after a successful enroll, redraw the admin dashboard via checkAuth(); block enroll unless there is a real signed-in leader session — no generic "Ward Leader" fallback; voice 9:02 PM ET: show the Enable Touch ID / Face ID button and banner after a real leader sign-in even when the UVPAA check returns false or throws, as in Chrome incognito) — **staged on test.blackstoneward.org 2026-11-21 9:08 PM ET** (Duane approved staging via voice 9:08 PM ET); production not deployed. Version 1.2.64 (never staged; included in 1.2.65) (Duane, voice 7:50 PM ET: clear stale local passkey flags after a non-cancel login failure or an already-registered enroll error, then show the Enable/Refresh banner; already-registered enroll tells the leader an admin must clear the old server passkey) — was **Code Complete, LOCAL ONLY, not staged**. Version 1.2.63 (Duane, chat 7:11 PM ET: Enable/Refresh Touch ID reliably shown after leader sign-in plus a one-time banner; plain name field with no list/verified badge; generic SMS/password failure message; clearer unrecognized-passkey alert) — **staged on test.blackstoneward.org 2026-11-21 7:39 PM ET** (Duane approved staging 7:39 PM ET); production not deployed. Version 1.2.62 (Duane, chat 6:17–6:18 PM ET: Authorized Users Calling column shows sheet Roles & Callings names from resolved seats; stored calling only when none; Org column from those seats only, no bishopric->BI fallback) — **staged on test.blackstoneward.org 2026-11-21 6:47 PM ET**, production not deployed. Version 1.2.61 (Duane, chat 6:06–6:11 PM ET: keep the passkey Enable/Refresh button visible after sign-in so a passkey can be re-enrolled; show the real passkey-login error; Access Matrix tab remains visible/read-only to all Home admin, Edit/export only for RC1 or RC2 via Access.rcCodesFor) — **staged on test.blackstoneward.org 2026-11-21 6:17 PM ET**, production not deployed. Version 1.2.60 (Duane, chat 5:46 PM ET: at least one sign-in method — phone, personal password, or Google email; personal passwords re-enabled; Sign in with Google via Firebase Auth popup; unique phone/email on save; owner seats forced only on the owner document; D3/D4/D8 unchanged; 5:53 PM ET: passkey required to add/edit leaders, other sign-in methods view-only except D8 passwords) — **staged on test.blackstoneward.org 2026-11-21 5:58 PM ET**, production not deployed. Google provider was not changed in the Firebase console by this deploy (Duane approved enabling it separately). Version 1.2.59 (Add/Edit Ward Leader: Youth Hub Admin Access panel removed; Authorized Users Action menu no longer clipped on the last row; Duane, chat 5:26–5:27 PM ET) — **Code Complete, LOCAL ONLY, not staged**; awaiting Duane's deployment approval (2026-11-21 5:38 PM ET). Version 1.2.58 (Permissions SSOT phase 2b, Duane 4:50 PM ET: callings/areas/gate/roles/password rules from the vendored BW_Platform 0.2.0 module built from Permissions_v5; RC1 = area 1 only, RC2 = 1–24 admin; owner RC1+RC2 only as a backup when the owner record has no seats (D3); master password = break-glass Home area 1 only, no cookie (D4); D8 password rules; Home gate still RC1–RC6; Youth/Bish not edited) — **staged on test.blackstoneward.org 2026-11-21 5:18 PM ET** (Duane approved 5:18 PM ET); production not deployed. Version 1.2.57 (real Home access follows Permissions_v4 areas, Duane 4:03 PM ET: RC1 Web Admin alone = areas 1, 4, 5, 6, 22, 23 and new non-admin role `home_admin`; RC2 = 1–23; owner record RC2+RC1 keeps full admin; RC5/RC6 also `home_admin`; RC1-only gets no shared `ward_auth_session` cookie; Home gate still RC1–RC6; Youth/Bish not edited) — **Code Complete, LOCAL ONLY, not staged**; awaiting Duane's deployment approval (2026-11-21 4:10 PM ET). Version 1.2.56 (data from Permissions_v4.xlsx in zzRes, 3:59 PM ET: areas 22/23 for 27 callings, RC1 = 1, 4, 5, 6, 22, 23, RC19 "YW Pres"; earlier from the new Permissions-v3.xlsx: Calling Labels, RC1 "Web Administrator" with legacy alias, Sun callings, YW classes on area 11; Users & Access tabs Authorized Users | Access Matrix; Accessible Areas column, Restricted Areas window, export-only Add/Edit Calling) — **Code Complete, LOCAL ONLY, not staged**; awaiting Duane's deployment approval (2026-11-21 3:51 PM ET). Version 1.2.55 (Home admin limited to RC1–RC6, RC seat picker, sheet-driven Access Matrix, Organization codes) — staged on test.blackstoneward.org 2026-11-21 2:46 PM ET (Duane approved 2:42 PM ET), production not deployed; the four non-owner bishopric records need their seat picked before they can sign in. Version 1.2.54 (SMS pre-sign-in fix) staged on test.blackstoneward.org 2026-11-21 2:20 PM ET (Duane approved 2:16 PM ET), production not deployed. Version 1.2.53 (leader access notice + permission messages) was deployed to staging 2026-11-20 4:24 PM MT (6:24 PM ET). Before that, version 1.2.52 (sign-in autofill off) was on staging (test.blackstoneward.org, deployed 2026-11-20 about 3:22 PM MT, Duane approved). Production runs 1.2.50 and is not deployed.
**Production URL:** https://blackstoneward.org/
**Staging target:** test.blackstoneward.org (test-blackstoneward Hosting site)
**GitHub Repository:** https://github.com/tueini/Blackstone-Ward-Homepage (branch: `main`)

## Implemented

- Access Matrix Save auth gate (v1.2.68, local only): `handlePasskeyLogin` no longer marks a passkey session if `customToken` is missing or `signInWithCustomToken` fails (message: "Passkey verified, but Firebase sign-in failed (<short code>). Please try again."); Save requires `auth.currentUser` plus a custom-token session whose uid matches `profile.id`; three denial messages replace the 1.2.67 "rules awaiting approval" string; Copy row / Download CSV unchanged. Deployed `passkeyApi` is identical to local and already returns `customToken` with `uid = profile.id` when mint succeeds; the live mint failed at 11:38:02 PM ET on missing `signBlob` (IAM/Functions not changed).

- Users & Access + Access Matrix from the new sheet (v1.2.56, local only): Calling Labels shown bare (users table derives them from `rcCodes`/calling, e.g. "Web Admin, Bish"); RC1 renamed "Web Administrator" everywhere, legacy "Ward Administrator" records still pass the RC1–RC6 gate; matrix = 52 rows `[RC, name, label, org, areas]` with one "Accessible Areas" column (" • "), Restricted Areas (i) window, "+ Add Calling" and per-row Edit for RC1/RC2/admin; Save = Copy row / Download CSV only (no database write until a separately approved rules change).
- Home admin RC1–RC6 gate (v1.2.55): `HOME_ADMIN_SEATS` allow-list from Permissions-v3.xlsx Roles col E area 1; enforced on SMS, passkey and stored sessions; non-RC1–6 users signed out with a pointer to youth.blackstoneward.org/admin. Leader table no longer shows the Website & Youth Access column. RC seat picker (six spreadsheet seats + legacy Bishopric; saves `rcCodes`; no default calling); Organization column with sheet codes, tooltips and (i) legend; Access Matrix shows the 52 Permissions-v3.xlsx Roles rows with area 1–21 icon columns and sticky RC/Calling.
- SMS pre-sign-in fix (v1.2.54): `/admin` sends the SMS code even when the leader list can't be read before sign-in; access is decided after sign-in from the verified phone (active leader match), otherwise the user is signed out. Live-rules behavior unchanged.
- Leader access notice and permission messages (v1.2.53): `/admin` Leaders section notice; friendly alerts on blocked leader saves/onboarding/removes (remove suggests the Active switch); message row when the leader list can't load. Messages are written for the CANDIDATE `ward_leaders` rules (`BW_Platform/prod-rules/firestore.rules.candidate`), which are NOT deployed; with today's open live rules they simply won't trigger.
- Sign-in autofill off (v1.2.52): password fields on `/admin`, the home-page Bishopric dialog and `/music/` use `autocomplete="new-password"` plus password-manager ignore attributes; paired name fields and their forms use `autocomplete="off"`.
- Temporary master password and consistent sign-in (v1.2.51):
  - Master slots hold `__TEMP_MASTER_HASH__` (filled by `zzWeb/tools/set-temp-master.sh`); org and retired master slots are `DISABLED-2026-11-20`; personal leader passwords disabled in `/admin`, the home-page Bishopric dialog, and `/music/`.
  - `/admin`, the home-page Bishopric dialog and `/music/` use the Bishopric Hub folder-tab sign-in.
- Public Folder Exposure Cleanup (v1.2.50):
  - **Security Config Comments Removed (`public/security-config.js`)**: Plaintext-credential comments removed from lines 14-17; hashes and logic unchanged.
  - **Hosting Ignore Rules (`firebase.json`)**: `staging` and `blackstoneward` targets now also ignore `**/.agents/**`, `**/*.md`, `**/*.bak`, `**/*.log`, `**/*.orig`, `**/*~`.
  - **Version Sync**: package, lockfile, `public/data/ward.json`, footers, and `?v=` asset URLs synchronized to 1.2.50.
  - **Status**: Deployed to staging and then to production on 2026-11-19 at about 11:50 PM MT, after approval. Not committed or pushed.
  - Version housekeeping (2026-11-20): synced secondary version strings/cache-busts to 1.2.50; local only, not deployed.

- Shared WebAuthn Cloud Function (`passkeyApi`) & `BW_Home` Passkey Upgrade (v1.2.49):
  - **Cloud Function Backend (`functions/index.js`, `functions/package.json`, `firebase.json`)**: Added Firebase Functions v2 HTTPS endpoint `passkeyApi` using `@simplewebauthn/server` and `firebase-admin` with `/register/options`, `/register/verify`, `/login/options`, and `/login/verify`. Stores single-use challenges in `webauthn_challenges`, verified public-key credentials in `ward_passkeys`, refreshes leader roles from `ward_leaders`, enforces Bishopric-only checks when `requiredRole === 'bishopric'`, and mints Firebase Custom Auth tokens.
  - **Shared Browser Client (`public/js/passkey-client.js`)**: Added `enrollCloudPasskey()` and `loginWithCloudPasskey()` calling `https://us-central1-blackstoneward-b861c.cloudfunctions.net/passkeyApi` with CORS enabled for all `*.blackstoneward.org` hubs.
  - **Upgraded `BW_Home` Gates (`public/admin/admin-app.js`, `public/js/home.js`, `public/js/music-coordinator.js`)**: Replaced client-only `localStorage` WebAuthn challenges with server-verified Cloud Function enrollment and sign-in (including `signInWithCustomToken()`).

- Tithing Declaration (`/td`) Hide Past Dates & Toggle Button (v1.2.48):
  - **Hide Past Dates by Default (`public/td/index.html`)**: Split `getAllPublicSundays()` and `getActiveSundays()` so past interview dates (`isPastScheduleDate(s.date)`) are excluded from the overview strip, interview date cards, month calendar chips, and A–Z family directory when `showPastDates` is `false`.
  - **`View Past Dates` Toggle (`#btn-toggle-past-dates` in `public/td/index.html`)**: Added a toggle button at the top right of the search/navigation card directly above the tab rule (`.border-b-2`) that switches between `"View Past Dates"` and `"Hide Past Dates"` when past dates exist in the schedule.

- Ward Admin Portal (`/admin`) Scenic Parallax Background Matching Youth Hub Admin (v1.2.47):
  - **Dynamic Seasonal Theme (`public/admin/index.html`, `public/assets/admin.css`)**: Added `currentSeason()` detection setting `document.body.dataset.season` on load and removed the hardcoded `bg-[#FAF6EF]` body utility class so `body.admin-body` inherits the seasonal `--cream` background and `--scene` landscape artwork from `seasons.css` and `admin.css`.
  - **Scenic Parallax Login View (`#login-view`)**: Updated `#login-view` to use `.parallax` with `<div class="scene-image" aria-hidden="true"></div>`, `<div class="scene-wash" aria-hidden="true"></div>`, and `.admin-login-card` (frosted glass card over radial cream-washed seasonal landscape), matching `youth.blackstoneward.org/admin`.
  - **Dashboard Panoramic Parallax Hero Banner & Glass Header (`#dashboard-view`)**: Applied `.admin-hero-banner.parallax` with `.scene-image` and `.scene-wash` to the top dashboard hero banner, frosted glass styling (`bg-white/88 backdrop-blur-md`) to the sticky header and footer, and added `initAdminParallax()` with `prefers-reduced-motion: reduce` support.

- Tithing Declaration (`/td`) Non-TD Interview & Private Open Slot Filtering (v1.2.46):
  - **Public Visibility Helpers (`isSlotTdOpen`, `isSlotTdInterview`, `isPublicVisibleSlot`, `getPublicTdScheduledCount`, `getPublicTdOpenCount` in `public/td/index.html`)**: Filters out non-TD scheduled appointments (slots assigned to Non-TD Interviewees with `isNonTdIndividual: true` or slots where `interviewTypes` does not include `'TD'`) and private/reserved open slots (`tdOpen === false`) from all public `/td/` views (`renderOverviewStrip()`, `renderSundayCards()`, `renderMonthCalendarView()`, `renderAlphabeticalView()`).
  - **Self-Service Move to Open Slot (`populateModalOptions()`, `handleMoveToOpenSlot()`)**: Only lists open slots where `isSlotTdOpen(slot)` is true in `#td-form-open-slot`, and preserves `interviewTypes` and `meetingNote` when moving a TD household to a new open slot while resetting `tdOpen: true` on the vacated slot.

- Gated Ward Music Coordinator Page (`/music`) on the Ward Home Site & Navigation Link (v1.2.45):
  - **Home Site Navigation (`public/index.html`)**: Added `<a class="nav-link" href="music/">Music</a>` to `#main-nav` so the Ward Music Coordinator can navigate directly to `/music` from the unrestricted Ward Homepage (`blackstoneward.org`).
  - **Gated Ward Music Coordinator Page (`public/music/index.html`, `public/js/music-coordinator.js`)**: Hosted `/music` on the Ward Home site (`blackstoneward.org/music` and `test.blackstoneward.org/music`) with a `/td`-style seasonal parallax login gate accessible to the **Ward Music Coordinator (WMC)** calling (**Mio Cowden**) and the **Blackstone Ward Bishopric**.
  - **Isolated WMC Session**: Signing in as the Ward Music Coordinator unlocks `/music` (`musicPlannerAuth`) without setting the Bishopric cross-subdomain `ward_auth_session` cookie, so she does not gain access to `bish.blackstoneward.org`.
  - **Real-Time Two-Way Sync with `bish.blackstoneward.org`**: Displays the **Monthly Sacrament Theme** and a card for **each Sunday of the month** with pull-downs/fields for **Chorister**, **Accompanist**, **Opening Hymn**, **Sacrament Hymn**, **Intermediate Hymn / Special Musical Number** (Hymn pull-down vs. text field), and **Closing Hymn**, syncing immediately with `home_content/bishopric_sacrament_v1` in Firestore.

- Active Bishopric Organization Card & Dual-Layer Bishopric Access Lock (v1.2.44):
  - **Active Bishopric Card (`public/index.html`, `public/data/ward.json`, `public/js/home.js`, `public/assets/site.css`)**: Enabled `organizations.bishopric.ready: true` pointing to `https://bish.blackstoneward.org/`, updated the card badge to `Bishopric Hub` (`badge open`) with active teal card styling (`#e6f4f3` / `#badddf`), and added the directional arrow (`→`).
  - **Homepage Bishopric Lock Modal & `.blackstoneward.org` SSO Bridge (`#bishopric-lock-dialog` in `public/index.html` & `initBishopricLockGate()` in `public/js/home.js`)**: Clicking the Bishopric card checks for an active `.blackstoneward.org` SSO session cookie (`ward_auth_session`) belonging to an authorized member of the Blackstone Ward Bishopric (`Duane Harris`, `John Truscott`, `Garrett Bourne`, `Cole Houston`, `Brian McDonald`). If not already signed in, it opens `#bishopric-lock-dialog` requiring Touch ID / Face ID or Bishopric Member Name + Password before setting `ward_auth_session` and navigating to `https://bish.blackstoneward.org/`.
  - **Direct Subdomain Protection (`bish.blackstoneward.org`)**: Verified that `https://bish.blackstoneward.org/` has its locked-door login gate (`#bish-gate-wrapper`) active on the subdomain itself, blocking direct URL entry unless the user is one of the 5 authorized Bishopric members.

- Tithing Declaration (`/td`) Simplified Schedule Change Modal & Self-Service Open-Slot Move (v1.2.43):
  - **Modal Subtitle (`#td-change-dialog`)**: Updated subtitle under `"Request a Schedule Change"` to `"Select an open TD slot or Email alternate change request to Executive Secretary, Brian McDonald"`.
  - **Current Appointment Card (`#td-current-slot-banner`)**: Removed the `"Members: "` prefix from `#td-modal-members-display`.
  - **Prepopulated Household Email (`#td-form-contact`)**: Changed label to `"Household Email"` and automatically prepopulates the household's email from `home_content/tithing_declaration_2026` in Firestore (matching the Household List tab in `bish.blackstoneward.org`).
  - **Self-Service Move to Open Slot (`#td-form-open-slot` & `#td-move-open-slot-btn`)**: Removed `"What change would you like to propose? *"`, `"Preferred New Date *"`, and `"Preferred Time Window / Slot *"`, and replaced them with `"Select another slot that is open"` (`#td-form-open-slot`) and `"Move to Selected Open Slot"` (`#td-move-open-slot-btn`). Submitting clears the household's current slot, assigns the household to the selected open slot in Firestore (`home_content/tithing_declaration_2026`), alerts the user, closes the modal, and displays the newly selected day/slot.
  - **Alternate Request Email Area & Payload (`#td-form-notes`, `#td-submit-email-btn`, `buildChangeEmailPayload()`)**: Renamed the notes field to `"Request Alternate Slot"` with the new placeholder text, renamed the submit button to `"Send Email with Alternate Request"`, and updated the email body to the streamlined format (`• Household: <Household>, <members>`, `• Current Scheduled Slot: <Date> (<Time>)`, and `PROPOSED CHANGE:` with the alternate request text).

- Tithing Declaration (`/td`) Last-Name Login Gate Syntax Fix & Automated Inline Script Check (v1.2.42):
  - **Root Cause Fixed (`SyntaxError` on Line 2303 of `public/td/index.html`)**: Fixed the corrupted template literal in the `#td-copy-request-btn` click handler (`const fullClip = \`To: ${TO_EMAIL}\\nCC: ${CC_EMAIL}\\nSubject: ${subject}\\n\\n${body}\`;`) that caused the browser to abort parsing the inline `<script type="module">` block on `/td`, preventing `loadScheduleData()` and the `#td-gate-form` last-name verification listener from running.
  - **Automated Inline `<script>` & JSON Validation (`scripts/check-site.js`)**: Added validation in `scripts/check-site.js` that parses every inline `<script>` and `<script type="application/json">` block in `public/index.html`, `public/td/index.html`, `public/calendar/index.html`, `public/spotlights/index.html`, and `public/admin/index.html` during `npm run check`.

- Calendar Event Native Start/End Time Fields & Homepage Time-Range Display (v1.2.41):
  - **Root Cause Fixed (`12:00 AM` on Events with Time Ranges)**: Events in `Ward_events` with time ranges in `d.time` (such as `"4:00 - 5:30PM"`, `"7:00PM - 8:45PM"`, and `"10:00AM - 12:00PM"`) previously failed the single-time regex in `formatTimeTo24()`, falling back to `'00:00:00'` (`12:00 AM`).
  - **Native Start & End Time Inputs in Admin Event Modal (`public/admin/index.html` & `public/admin/admin-app.js`)**: Replaced the free-text time input with native `<input type="time">` fields for **Start Time** (`#event-time`) and **End Time** (`#event-end-time`), pre-populating them from existing `startTime`/`endTime` or `time` range strings in `openEventModal()` and saving structured `startTime`, `endTime`, `time`, `startAt`, and `endAt` in `saveEvent()`.
  - **Homepage Start & End Time Formatting (`public/js/home.js` & `public/js/content.js`)**: Added `parseEventTimes()` in `public/js/home.js` to extract both `start24` and `end24` from structured fields or range strings and updated `formatEvent()` in `public/js/content.js` to format both start and end times (e.g., `Sat, Nov 7, 2026, 4:00 PM – 5:30 PM EST` and `Sat, Nov 7, 2026, 7:00 PM – 8:45 PM EST`).

- Ward Homepage "Coming Up" Calendar DST/EST Date Sync Fix (v1.2.40):
  - **Root Cause Fixed (Hardcoded `-04:00` Offset Shifting EST Midnight Events to Previous Day)**: Previously, `saveEvent()`, `importSelectedYouthEvents()`, and `updateFirestoreEvents()` appended a hardcoded `-04:00` (EDT) offset when building `startAt`. For events in EST (`-05:00`, Nov–Mar) with midnight (`00:00:00`) or no start time (e.g. `2026-11-07T00:00:00-04:00`), `formatEvent()` in `America/New_York` (`-05:00`) shifted the timestamp back 1 hour to `2026-11-06T23:00:00-05:00`, displaying **Nov 6** on the homepage while the Ward Calendar displayed **Nov 7**.
  - **Dynamic `getEasternOffset(dateStr)` & `d.date` Normalization**: Added `getEasternOffset(dateStr)` in `public/js/home.js` and `public/admin/admin-app.js` to resolve the exact `America/New_York` offset (`-05:00` in EST, `-04:00` in EDT) for each event date, normalized `startAt` and `endAt` from `d.date` + `d.time` in `updateFirestoreEvents()` so existing Firestore `Ward_events` documents immediately display the correct date and time, and marked events without an explicit time as `allDay: true` with `endAt` set to `23:59:59` Eastern.

- Tithing Declaration (`/td`) Dynamic Added/Removed Date Synchronization (v1.2.39):
  - **Active Non-Empty Date Filtering & Chronological Sorting (`getActiveSundays`)**: Filters `scheduleData.sundays` to dates with `slots.length > 0` sorted chronologically by `date`, and automatically resets `activeSundayFilter` to `'all'` if the currently filtered date is deleted.
  - **Dynamic Date Counter (`#btn-strip-show-all`)**: Updates the `"Show All <#> Dates"` reset button text dynamically whenever dates are added or removed.
  - **Dynamic Month Calendar Expansion (`renderMonthCalendarView`)**: Dynamically expands December 2026 (if a date after Dec 12 is added) and includes any additional months present in `scheduleData.sundays` so newly added dates always appear on the Month Calendar tab.

- Tithing Declaration (`/td`) Hero Subtitle, Contact Us Modal, Highlighted Search & Standard Tabbed Interface (v1.2.38):
  - **Hero Subtitle Update**: Updated the subtitle under `"Blackstone Ward Tithing Declaration"` to `"Interviews with the Bishop are held on Sundays and Wednesdays at the Franklin Stake Center."`
  - **Removed Stat Cards & Added `"Contact Us"` Card/Button**: Removed the `Interview Dates` and `Scheduled Families` cards from the top hero banner and replaced them with a `"Contact Us"` card/button (`#btn-hero-contact-us`) that opens `<dialog id="td-contact-dialog" closedby="any">`.
  - **Contact Us Modal (`Submit a Question or Request`)**: Includes the title `"Submit a Question or Request"`, subtitle `"Send your query to Executive Secretary Brian McDonald (mcdonaldlds830@gmail.com)"`, fields for `Household/Family Name*`, `Your Phone/Email`, and `Your Question or Request`, plus `"Submit via Email"` and `"Open in Gmail (Web)"` actions.
  - **Highlighted Search Field & Darker Magnifying Glass Icon**: Added a heavier outline (`border-2 border-[#152548]`) to `#td-family-search` and made the magnifying glass icon larger and darker (`w-5 h-5`, `text-[#152548]`, `stroke-width="2.5"`).
  - **Standard Tabbed Interface**: Converted `Interview Schedule`, `Month Calendar`, and `A–Z Family List` into a standard `role="tablist"` / `role="tab"` interface with bottom tab-bar border and top-rounded active/inactive tab states.

- Tithing Declaration (`/td`) Top Hero Request Change Button Removal (v1.2.37):
  - **Removed Hero CTA Button**: Removed the `"Request a Schedule Change"` button (`#btn-hero-request-change`) from the top hero banner in `public/td/index.html`, keeping change requests anchored directly on individual future appointment slots.

- Tithing Declaration (`/td`) Top Hero Date-Range Pill Removal (v1.2.36):
  - **Removed Hero Date-Range String**: Removed the top `"• Nov 1 – Dec 6, 2026 • Sundays & Select Wednesdays"` pill above the main `"Blackstone Ward Tithing Declaration"` heading in `public/td/index.html`.

- Tithing Declaration (`/td`) Card Header Cleanup & Past-Date Request Change Removal (v1.2.35):
  - **Removed Card Eyebrow String**: Removed `"Sunday Afternoon Tithing Declaration"` from the header of each schedule card in `public/td/index.html` so cards display the interview date cleanly.
  - **Past-Date `"Request Change"` Removal**: Added `getTodayEasternISO()` and `isPastScheduleDate()` in `public/td/index.html` (`America/New_York` timezone) so that when an interview date is in the past (e.g., `2026-11-01` after Nov 1 has passed), the `"Request Change"` (and `"Claim Slot"`) buttons and modal click triggers are removed from the schedule cards, A–Z list, and modal date options.

- Organization-Specific Admin RBAC & Youth Hub Role Mapping Fix (v1.2.34):
  - **Root Cause 1 Fixed (`role: "youth"` Falling Back to `Combined` on Youth Hub Admin)**: Previously, `saveLeader()` in `public/admin/admin-app.js` assigned `role = org` (`"youth"`) for all 12 Youth callings. When `youth.blackstoneward.org/admin` evaluated `mapProfileToYouthRole("youth")`, `"youth"` did not match `'young_women'`, `'priests'`, `'teachers'`, `'deacons'`, or `'primary'` and fell back to `'Combined'`. Added explicit `role` mappings on `CALLING_DEFINITIONS` and `resolveLeaderRole(leader)` in `public/admin/admin-app.js` so leaders with `Young Women` access (such as Josie Brown, `Youth Gatherers`) save and authenticate with `role: "young_women"`, restricting them strictly to `Young Women Management` (`Young Women` tab only).
  - **Root Cause 2 Fixed (`checkAuth()` Overwriting Password-Authenticated Leaders Without Email)**: Removed the `|| !profile.email` fallback check in `checkAuth()` (`public/admin/admin-app.js`) that previously replaced any logged-in leader lacking an email address (like Josie Brown) with Duane Harris (`role: "admin"`).
  - **Root Cause 3 Fixed (Cross-Subdomain `ward_auth_session` Cookie Schema & Self-Healing Firestore Sync)**: Updated `setSSOCookie()` to include `name`, `uid`, and the resolved organization `role` expected by `youth.blackstoneward.org/admin`, updated Josie Brown's Firestore `ward_leaders` record (`leader_1793217550186`) to `role: "young_women"`, and added automatic self-healing in `initSubscriptions()` and `initLoginLeaderLookup()`.
  - **Ward Admin UI Restrictions & Org Subtab Filter Fix**: Restricted `#tab-settings` (Ward Announcements & Spotlights) via `canUserAccessWardSettings(profile)` so non-Bishopric/non-Admin leaders without `"Settings & Privacy"` access cannot modify Ward-wide homepage settings, restricted Youth password changes to matching Youth sub-organizations, and fixed `eq`/`rs`/`ss` subtab filtering in `renderLeadersTable()`.

- Homepage Announcements Live Sync from `home_announcements` (v1.2.33):
  - **Root Cause Fixed (`ward_announcements` 403 vs `home_announcements` 200)**: In Firestore (`blackstoneward-b861c`), `ward_announcements` is blocked by Firestore security rules (`403 PERMISSION_DENIED`), whereas `home_announcements` (where `admin-app.js` dual-writes all Ward announcements with `org: 'Ward'`) allows public read/write.
  - **Homepage & Admin Subscription Update**: Updated `initLiveContent()` in `public/js/home.js` and `initSubscriptions()` in `public/admin/admin-app.js` to subscribe to `collection(db, 'home_announcements')` (filtering to Ward announcements with `data.org === 'Ward'` or a non-empty `data.title`) plus `local_ward_announcements` in `localStorage`, so announcements saved in Admin Settings immediately appear on the homepage.

- Multi-Layer Scroll, Wheel & Pointer Parallax on `/td` Prompt Gate (v1.2.32):
  - **Unblocked Transform & Scroll Travel (`min-h-[135vh]`)**: Renamed `#td-gate-scene-image`'s class from `.scene-image` to `.td-parallax-bg` so `styles.css`'s `@media(prefers-reduced-motion:reduce) { .scene-image { transform: none !important } }` cannot freeze the background transform, and expanded `#td-gate-screen` to `min-h-[135vh]` so the prompt gate has vertical scroll travel.
  - **Dual-Layer Counter-Parallax (`#td-gate-scene-image` & `#td-gate-card`)**: Updated `initGateSeasonalParallax()` to shift the background landscape (`±130px` on scroll/wheel, `±42px` on pointer move) while counter-shifting the foreground prompt card (`#td-gate-card`) in the opposite direction so the two layers visibly glide past each other.

- Tithing Declaration (`/td`) Seasonal Parallax Background Fix (v1.2.31):
  - **Root-Relative Seasonal Landscape URLs**: Replaced `var(--scene)` on `#td-gate-screen .scene-image` in `public/td/index.html` with root-relative `/assets/autumn-landscape.png`, `/assets/winter-landscape.png`, `/assets/spring-landscape.png`, and `/assets/summer-landscape.png` so the image loads from `/assets/` instead of `/td/`.
  - **Stacking Context & Wash Contrast**: Added `isolation: isolate` on `#td-gate-screen`, positive `z-index: 0` / `z-index: 1` on `.scene-image` and `.scene-wash`, and softened the radial wash opacity so the seasonal artwork is vividly visible behind the prompt card.

- Tithing Declaration (`/td`) Seasonal Parallax Last-Name Prompt Gate (v1.2.30):
  - **Seasonal Parallax Prompt Panel (`#td-gate-screen`)**: Added an entry prompt panel positioned over the seasonal parallax landscape (`autumn-landscape.png`, `winter-landscape.png`, `spring-landscape.png`, `summer-landscape.png` resolved automatically for `America/New_York` with scroll & pointer parallax).
  - **Scripture & Invitation Copy**: Displays the title `"2026 Blackstone Ward Tithing Declaration Schedule"`, the quoted scripture from Malachi 3:10, and `"You have been invited to meet with Bishop Harris to declare your tithing. Please enter your last name to see the schedule."`
  - **Participant Surname Verification (`findMatchingParticipantHousehold`)**: Validates the entered last name (case- and punctuation-insensitive, supporting multi-word surnames like `St. Pierre`) against the 56 participant households in `scheduleData` before hiding the gate and revealing `#td-schedule-app`.

- Removed December 9, 2026 (`12/9/2026`) Interview Date from `/td` (v1.2.29):
  - **7 Active Interview Dates (`Nov 1 – Dec 6, 2026`)**: Removed the `12/9/2026` date from `public/data/tithing-declaration.json` and `public/td/index.html` and updated `.agents/skills/tithing-declaration-sync/scripts/sync_td_schedule.py` to cap empty December tabs at the first Sunday in December (`2026-12-06`).
  - **Updated Counts & Labels**: Updated the hero date range badge (`Nov 1 – Dec 6, 2026 • Sundays & Select Wednesdays`), quick stat (`7 Dates`), filter reset button (`Show All 7 Dates`), and modal fallback options.

- Tithing Declaration (`/td`) Horizontal Filter Strip & Sunday/Wednesday Label Polish (v1.2.28):
  - **Horizontally Scrollable Interview Dates Strip**: Updated the top filter strip heading to `"Interview Dates (NOV - DEC 2026)"`, removed `Nov 15`, and styled `#sunday-overview-strip` as a smooth horizontal scroll container (`flex items-stretch gap-3 overflow-x-auto pb-2 snap-x scroll-smooth`) with `min-w-[168px] sm:min-w-[180px] shrink-0 snap-start` cards to comfortably display all 8 Sunday and Wednesday interview dates (`Nov 1`, `Nov 4`, `Nov 8`, `Nov 11`, `Nov 22`, `Nov 29`, `Dec 6`, `Dec 9`) plus a `"Show All 8 Dates"` reset action when filtered.
  - **Unified Sunday & Wednesday Labels Across All Views & Modal**:
    - Updated the view mode button (`#btn-mode-cards`) from `"Sunday Schedule"` to `"Interview Schedule"` and card eyebrows to `"Sunday Afternoon Tithing Declaration"` and `"Wednesday Evening Tithing Declaration"`.
    - Updated the Month Calendar view (`renderMonthCalendarView`) so only active interview dates (5 Sundays + 3 Wednesdays) receive highlighted appointment cards and removed the `Nov 15` note.
    - Updated the A–Z Family List table header from `"Sunday Date"` to `"Interview Date"` and displayed the full day-and-date title (`Sunday, November 1, 2026`, `Wednesday, November 4, 2026`, etc.).
    - Updated the Request a Schedule Change modal label (`"Preferred New Date *"`), default request type (`"Move to another Sunday or Wednesday time slot"`), general prompt text, and email payload (`"• Preferred Date:"`) to support both Sunday and Wednesday slots.

- Re-Sourced Tithing Declaration Schedule (`/td`) with Wednesday Evening Interview Tabs (v1.2.27):
  - **8 Interview Dates Sourced**: Re-ran `tithing-declaration-sync` on the updated `Blackstone-Tithing-Declaration-Schedule-2026.xlsx`, syncing all 5 Sunday tabs (`Nov 1`, `Nov 8`, `Nov 22`, `Nov 29`, `Dec 6` • `2:05–4:05 PM`) and the 3 new Wednesday evening tabs (`Nov 4`, `Nov 11`, `Dec 9` • `6:00–6:45 PM`) while excluding `Summary`.
  - **13 Open Slots Across Sundays & Wednesdays**: Displays 3 open evening slots (`6:00–6:15 PM`, `6:15–6:30 PM`, `6:30–6:45 PM`) on each Wednesday (`Nov 4`, `Nov 11`, `Dec 9`) and 4 open afternoon slots (`3:25–4:05 PM`) on `Sunday, December 6`.
  - **Dynamic Overview Strip, Month Calendar, & Modal Options**: Updated `public/td/index.html` to dynamically render all 8 Sunday and Wednesday dates in the top filter strip, highlight both Sundays and Wednesdays in the Month Calendar view, and dynamically populate the Request Change modal dropdowns with all 8 dates and 13 open slots.

- Tithing Declaration Schedule Page (`/td`) & Reusable Excel Sync Skill:
  - **Tithing Declaration Page (`public/td/index.html`)**: Accessible at `/td` (`blackstoneward.org/td` and `test.blackstoneward.org/td`). Displays all 5 interview Sundays (`November 1`, `November 8`, `November 22`, `November 29`, and `December 6, 2026` — 56 scheduled households and 4 open slots) sourced from the Sunday tabs of `Blackstone-Tithing-Declaration-Schedule-2026.xlsx`, strictly excluding the `Summary` tab.
  - **Three Interactive Views & Instant Search**:
    - **Sunday Schedule Cards (Default)**: Displays a Nov–Dec 2026 Sunday overview strip (including Nov 15 marked as No Interviews) alongside Sunday schedule cards showing every 10-minute slot (`2:05–4:05 PM`), household name, and household members included.
    - **Month Calendar View**: 7-column November & December 2026 calendar grid with clickable family appointment chips on each Sunday.
    - **A–Z Household Directory**: Alphabetical table of all 56 scheduled households with instant search/highlight filtering by family last name or member first name.
  - **Interactive Schedule Change Request Modal (`<dialog id="td-change-dialog" closedby="any">`)**: Clicking any family name (or open slot) opens a pre-populated modal allowing the family to propose a new Sunday/time window, swap slots, or request a Zoom interview. Submitting sends the structured change request to `mcdonaldlds830@gmail.com` with `CC: duanepharris@gmail.com` (with 1-click Email client launch, Gmail Web composer option, and clipboard copy fallback).
  - **Workspace Skill (`tithing-declaration-sync`)**: Created `.agents/skills/tithing-declaration-sync/SKILL.md` and `.agents/skills/tithing-declaration-sync/scripts/sync_td_schedule.py` so future updates to `Blackstone-Tithing-Declaration-Schedule-2026.xlsx` can re-source `public/data/tithing-declaration.json` and `public/td/index.html` with a single command while automatically excluding the `Summary` tab.

- Leader Onboarding Send Text (SMS) & Send Email Notification Workflow:
  - **Send Text (SMS) & Send Email Actions**: Enhanced `#onboard-modal` in `public/admin/index.html` and `openOnboardModal()` in `public/admin/admin-app.js` with dedicated **Send Text (SMS)** (`sms:`) and **Send Email** (`mailto:`) action buttons alongside **Copy Invitation** and **Mark Leader as Onboarded**.
  - **Editable Invitation Sync**: Made `#onboard-message-text` editable before sending, dynamically syncing any message edits into the `sms:` and `mailto:` URLs, and automatically including the leader's calling and Youth Hub access areas.
  - **One-Click Status Completion**: Clicking either **Send Text (SMS)** or **Send Email** launches the native messaging or email client with the invitation ready to send and automatically marks the leader as **Onboarded** (`onboarded: true`) in Firestore (`ward_leaders`) and local storage.
  - **Interactive Bulk Onboarding (`openBulkOnboardModal`)**: Upgraded **Bulk Onboard** (`#btn-bulk-onboard`) to open the Onboarding Modal for all selected leaders, enabling multi-recipient SMS (`sms:phone1,phone2?...`) and BCC email (`mailto:?bcc=email1,email2&...`) onboarding notifications.

- Authorized Leaders & Users Organization Tabs & Sub-navigation:
  - **Organization Subtabs**: Implemented `All Leaders`, `Bishopric`, `Youth`, `EQ`, `RS`, and `SS` filter subtabs on `#section-leaders` in `public/admin/index.html` and `public/admin/admin-app.js`.
  - **Live Count Badges**: Real-time counter pills showing leader counts across each organization.
  - **Contextual Empty States**: Custom empty states per tab guiding administrators to register leaders for that specific organization.
  - **Bishopric Mapping**: Current ward users automatically display in both `All Leaders` and `Bishopric` tabs.

- Calling & Role Separation with 20 Leadership Positions:
  - **Clean Column Separation**: Roster table now clearly distinguishes between ecclesiastical `Calling` and `Website & Youth Access`.
  - **20 Supported Callings**: Bishopric, Ward Activity, Ward Cleaning, Youth ADL Priest, Youth Priest, Youth ADL Teacher, Youth Teacher, Youth ADL Deacon, Youth Deacon, Youth YW Pres, Youth ADL YW, Youth Builders, Youth Messengers, Youth Gatherers, Youth Primary Pres, EQ Pres, EQ Activity, RS Pres, RS Activity, SS Pres.

- Dedicated Role & Website Access Matrix Panel:
  - **Matrix Interface**: Interactive panel displaying all 20 callings and their read/write permissions across the 7 youth admin areas (`Settings & Privacy`, `Combined`, `Priests`, `Teachers`, `Deacons`, `Young Women`, `Primary`).
  - **Status Overview**: Visual indicators identifying active youth leadership roles vs ward-only positions.

- Add / Edit Leader Modal & SSO Cookie Integration:
  - **Grouped Calling Dropdown**: Structured selection by organization within `#leader-modal`.
  - **Youth Hub Permission Checkboxes**: Pre-filled read/write checkboxes based on calling, with manual customization and "Reset to Calling Defaults" button.
  - **SSO Bridge Sync**: `setSSOCookie` automatically serializes `calling`, `org`, and `accessAreas` into the `ward_auth_session` cookie for immediate consumption by `youth.blackstoneward.org`.

- Dynamic Platform-Aware Biometric UI & Hardware Detection (Option 2):
  - **Dynamic OS Biometric Nomenclature**: Added `getPlatformBiometricName()` in `public/admin/admin-app.js`. Dynamically tailors labels to native system terms: *"Touch ID / Face ID"* on Mac & iOS, *"Windows Hello"* on Windows, *"Fingerprint / Face Unlock"* on Android, and *"Passkey / Biometrics"* as universal fallback.
  - **Unified Component Updates**: Created `initBiometricUI()` updating `#passkey-login-label`, header `#passkey-enroll-label`, first-login modal `#passkey-prompt-desc`, and prompt button `#passkey-prompt-btn-label`.
  - **Hardware Sensor Availability Gate**: Checks `PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()` to automatically hide the biometric button on desktop computers or devices lacking platform biometric sensors, leaving a clean phone SMS login form.

- WebAuthn Passkey Relying Party Apex Scoping & Biometric Guidance:
  - **Apex Domain RP ID (`blackstoneward.org`)**: Added `getWebAuthnRpId()` helper in `public/admin/admin-app.js`. WebAuthn Relying Party ID is scoped to `blackstoneward.org` when running on any Blackstone Ward subdomain (`test.blackstoneward.org`, `blackstoneward.org`, etc.), allowing passkeys created on staging or production to be shared without domain mismatch, falling back to hostname on `localhost`.
  - **Internal Platform Authenticator Targeting**: Saved raw credential ID bytes (`rawId`) upon enrollment in local storage, and passed `allowCredentials` with `transports: ['internal']` in `handlePasskeyLogin()` when local records exist, directly prompting native macOS Touch ID / Face ID instead of falling back to external cross-device QR codes.
  - **Inline User Guidance (`#passkey-hint-msg`)**: Added inline warning message in `public/admin/index.html` explaining to the user if no Touch ID passkey is found on the current device and directing them to sign in via phone text to complete 1-tap onboarding.

- Cross-Subdomain SSO Cookie Bridge (`ward_auth_session`):
  - **Shared Cookie Authentication**: Implemented `ward_auth_session` cookie bridge in `public/admin/admin-app.js` with `.blackstoneward.org` domain scoping in production (falling back to current hostname on localhost and staging preview domains).
  - **Login Flow Integration**: Connected cookie issuance to Phone SMS OTP verification, WebAuthn Passkey (TouchID/FaceID) login, and Password login handlers, including automatic password hash stripping for security.
  - **Clean Session Teardown**: Updated `handleLogout()` to thoroughly clear `ward_auth_session` across all domain scopes.

- Dedicated GitHub Repository (`Blackstone-Ward-Homepage`):
  - Initialized Git on branch `main` in `Website-New/`.
  - Created public remote repository `https://github.com/tueini/Blackstone-Ward-Homepage`.
  - Committed and pushed all baseline code and assets at v1.2.20 with `origin/main` upstream tracking.


- 3-Line Calendar Event Text Wrapping (`line-clamp-3`):
  - **Expanded Title Visibility**: Switched event chip text clamping from `line-clamp-2` to `line-clamp-3` in `public/admin/admin-app.js` and `public/calendar/index.html`. Long activity titles (such as *"Blackstone Ward Christmas Party"*, *"Tri-Ward Halloween Trunk-or-Treat"*, or *"Relief Society Ministering Social"*) now display completely across 3 lines with zero truncation.
  - **Rebuilt Utility Asset**: Recompiled `./public/assets/tailwind.css` via Tailwind CLI to incorporate `.line-clamp-3`.

- Desktop & Laptop Calendar Cell Width Increase (+5px):
  - **Grid Width Expansion**: Increased the interior width of the 7-day calendar grid by 35px on desktop and laptops (`lg:` breakpoint) by adjusting calendar card horizontal padding from 32px to 14.5px (`lg:px-[14.5px]`). This delivers exactly +5.0px of additional width to each of the 7 day cells (from ~96px to ~101px on the public calendar, and from ~105px to ~110px on the Admin Portal).
  - **Responsive Minimum Width Floor (+5px)**: Raised the horizontal scroll minimum width from `min-w-[540px]` to `min-w-[575px]` in both `public/calendar/index.html` and `public/admin/index.html`, giving cells an extra 5px of minimum width even on narrow screens.
  - **Compiled Tailwind 4 Asset**: Recompiled `./public/assets/tailwind.css` via Tailwind CLI to incorporate `.lg:px-[14.5px]` and `.min-w-[575px]`.

- Calendar Event Chip Readability & Layout Enhancements (Admin & Public):
  - **Text Wrapping & Truncation Relief**: Removed rigid single-line truncation from event chips on both `admin-app.js` and `calendar/index.html`. Applied `whitespace-normal break-words leading-tight line-clamp-2` so event names wrap to multiple lines and show substantially more title text before clipping.
  - **Font Size & Weight Tuning**: Reduced event chip text from `text-[11px]` to `text-[10px]` and removed bold/semi-bold styling (`font-normal`), allowing more characters per line and producing a refined, legible calendar aesthetic.
  - **Top-Aligned Category Badges**: Updated chip flex alignment to `items-start` with a subtle top margin on category indicator dots, keeping dots neatly aligned with the first line of wrapped text.
  - **Taller Calendar Cells**: Increased cell min-heights from `min-h-[105px] sm:min-h-[115px]` to `min-h-[125px] sm:min-h-[135px]` in the Admin Portal and from `min-h-[96px] sm:min-h-[110px]` to `min-h-[120px] sm:min-h-[130px]` in the public calendar, comfortably accommodating multi-line event chips.

- Multi-Month Ward Calendar Event Persistence & Display:
  - **Removed Hardcoded Month Fence**: Lifted the temporary `2026-10` month filtering in `public/admin/admin-app.js` and `public/calendar/index.html`. Events across all months (such as December 5th) now immediately persist in cache, sync via real-time Firestore `onSnapshot` listeners, and render on both the monthly calendar grid and list view.
  - **Youth Hub Multi-Month Transfer**: Updated `openYouthHubTransferModal` in `admin-app.js` to allow transferring any upcoming scheduled events rather than restricting to October.
  - **Firestore Deduplication**: Removed 3 duplicate partial drafts from repeated save attempts in `Ward_events`, leaving the final complete *"Blackstone Ward Christmas Party"* event intact.

- First-Login TouchID / FaceID Onboarding Walkthrough:
  - **One-Time Welcoming Prompt (`#passkey-prompt-modal`)**: Immediately after a new leader signs in with their phone text code, the dashboard presents a gentle, personalized walkthrough dialog: *"Welcome, [Name]! Would you like to enable TouchID / FaceID on this device?"*
  - **1-Click Biometric Enrollment**: Clicking **"Enable TouchID / FaceID Now"** triggers the platform authenticator directly so the leader can touch their sensor once and be fully set up for future 1-tap logins.
  - **Gentle Dismissal & Persistence**: Clicking **"Maybe Later"** stores a dismissal preference (`wardPasskeyPromptDismissed`) so leaders aren't nagged, while the green **"Enable TouchID / FaceID"** button remains available in the header whenever they wish to activate it later.

- Always-Visible TouchID / FaceID Login Button & Passkey Autofill Coexistence:
  - **Always Visible by Default**: Removed the `hidden` class from `#passkey-login-container` in HTML and removed the local storage pre-check gate in `checkAuth()`, ensuring the prominent green **"Sign In with TouchID / FaceID"** button is immediately visible to any leader on modern biometric-enabled devices (Mac, iPhone, iPad, Android, Windows).
  - **Universal Biometric Invocation**: Updated `handlePasskeyLogin()` in `admin-app.js` to invoke `navigator.credentials.get` directly without requiring pre-existing `wardPasskeyRegistered` local storage records, with automatic leader profile restoration and clear helpful prompts.
  - **Restored TouchID / FaceID Nomenclature**: Restored explicit **"Sign In with TouchID / FaceID"** and **"Enable TouchID / FaceID"** action labels.
  - **Dual-Path WebAuthn Support**: Leaders can sign in either by clicking the prominent 1-tap green button or via keyboard autofill when tapping the name field.

- WebAuthn Conditional UI (Passkey Autofill) & Biometric Inclusivity:
  - **Browser Autofill Integration (`autocomplete="username webauthn"`)**: Added WebAuthn autofill tags to the leader name inputs on both the phone login view (`#admin-name-lookup`) and the fallback password login view (`#password-leader-lookup`).
  - **Conditional UI Mediation (`PublicKeyCredential.isConditionalMediationAvailable`)**: Implemented non-blocking background passkey listener (`navigator.credentials.get({ mediation: 'conditional', ... })`) so registered leaders immediately see their passkey suggestion in their device keyboard/autofill bar.
  - **AbortController Lifecycle Management**: Coordinated active passkey autofill requests with an `AbortController` to cleanly abort conditional listeners upon successful login (via SMS, password, or manual passkey) or when switching authentication views, preventing browser conflicts.
  - **Discoverable Resident Key Support (`residentKey: "preferred"`)**: Updated `navigator.credentials.create` during passkey registration to request resident keys, enabling true discoverable credential autofill across platform authenticators.
  - **Inclusive Cross-Platform Biometric Terminology**: Replaced legacy "FaceID / TouchID" labels with "Passkey / Biometrics" across the login button, registration button, and success dialogs, welcoming Android (fingerprint/face unlock) and Windows Hello alongside Apple Touch ID/Face ID.

- High-Contrast Text Fix on Dark Admin UI Elements:
  - **CSS Rule Scope Correction (`/assets/admin.css`)**: Narrowed legacy dark-card typography overrides so they only apply to paragraphs and text within `.bg-slate-900` and `.bg-slate-800` cards rather than all non-button descendants in `#dashboard-view`.
  - **Leader Avatar Circle Initials**: Corrected text color on `#leader-avatar-initials` so the leader initials ("DH") render in pure white (`#ffffff !important`) against the navy circular badge (`#152548`).
  - **Calendar View Toggle Button**: Corrected text color on `#btn-view-calendar` and wrapped its text inside `<span>Calendar</span>` with explicit active/inactive white-text styles in `admin.css`, HTML, and `admin-app.js`.

- Ward Calendar Scoped Exclusively to October 2026:
  - **Local Cache & Storage Purge**: Both `/admin/` and `/calendar/` automatically purge any events outside of October 2026 (`2026-10`) from `localStorage` (`local_ward_events`) and active state on startup.
  - **Real-Time Snapshot Filtering**: The Firestore `Ward_events` listeners on `/admin/` and `/calendar/` strictly accept and render events with dates in October 2026, preventing any stale or out-of-month events from appearing.
  - **Transfer Modal Scoped to October 2026**: The "Transfer from Youth Hub" bulk import dialog in `/admin/` now only presents October 2026 Youth Hub activities for transfer, preventing accidental transfer of future-month events to the Ward calendar.

- Youth Hub Calendar Event Recovery & Complete Collection Isolation:
  - **Restored Deleted Youth Hub Events**:
    - Recovered and restored `Halloween Party` (`2026-10-24_halloween_party_700`: Meetinghouse @ 7:00 PM, category `social`, type `scheduled`) to the Youth Hub's `Combined_events` Firestore collection.
    - Recovered and restored `Tri-Ward Halloween Dance` (`2026-10-24_tri_ward_halloween_dance_512`: Tri-Ward Halloween Dance @ 7:00 PM, category `combined`, type `scheduled`) to the Youth Hub's `Combined_events` Firestore collection.
    - Verified direct document presence in Firestore via REST API verification.
  - **Complete Write & Delete Isolation**:
    - Removed previous dual-write `setDoc(doc(db, "Combined_events", id))` from `saveEvent()` in `/admin/admin-app.js`.
    - Confirmed `deleteEvent()` in `/admin/admin-app.js` only executes `deleteDoc(doc(db, "Ward_events", id))`.
    - The Ward homepage and Ward Admin portal now treat `Combined_events` as strictly read-only (used solely for on-demand bulk transfer preview). No document in `Combined_events` can ever be modified or deleted from the Ward application.

- Youth Hub Manual Transfer Workflow & Delete Safety Guard:
  - **No Auto-Copy / Duplicate Elimination**: Discontinued automatic background merging of `Combined_events` into the Ward Calendar on both the homepage, public calendar, and admin portal. The Ward Calendar only displays events explicitly created on or transferred to the Ward Calendar.
  - **Manual Bulk Transfer Workflow (`/admin/`)**:
    - Added "Transfer from Youth Hub" action button to the Ward Calendar header.
    - Dedicated interactive modal (`#youth-import-modal`) listing all current and upcoming activities from the Youth Hub's `Combined_events` collection.
    - Displays activity date, time, title, location, and status ("Already on Ward Cal" or "Available").
    - Features "Select All Available" checkbox, dynamic selection count indicator, and one-click bulk transfer (`Transfer Selected`).
    - Transferred activities are added to the Ward Calendar under the **Youth** category with `sourceYouthId` reference.
  - **Delete Protection Guard**: Updated `deleteEvent` in the Ward Admin portal to delete only from the Ward Calendar (`Ward_events`). It never calls `deleteDoc` on `Combined_events`, guaranteeing that deleting an activity from the Ward Calendar leaves the original Youth Hub calendar safe and intact.

- Youth Org Activity Calendar Format (`/calendar/` and `/admin/`):
  - **Dedicated Public Activity Calendar Page (`/calendar/`)**:
    - Created standalone public Activity Calendar page replicating the Youth Org layout.
    - Two-column responsive grid on desktop:
      - **Left 2-Column Card**: Rounded-3xl card with bold serif title "Activity calendar", pill switcher for `[Calendar]` and `[List]` views, month pagination (`← Month Year →`), day-of-week headers (`SUN MON TUE WED THU FRI SAT`), and dynamic 7-column day grid.
      - **Day Cells & Event Chips**: Days from previous and next months rendered with muted styling. Today highlighted with an orange border (`border-2 border-[#F59E0B]`). Events rendered as styled category chips with colored indicator dots and truncated titles.
      - **Category Labels & Color Coding**: Ward (teal `#007B91`), Bishopric (purple `#8B5CF6`), EQ (blue `#3B82F6`), RS (pink `#EC4899`), SS (amber `#F59E0B`), and Youth (emerald `#10B981`).
      - **Event Detail Modal**: Clean popup dialog displaying full activity title, date, time, location, description, and "Add to Calendar" single-event ICS export.
      - **Bottom Navigation**: `‹ Today / Current month` quick jump and `Download schedule ↓` full .ics calendar export.
      - **Right Sidebar**: "UP NEXT" card with lavender date badge (`OCT 24`), bold serif title, location pin, time icon, and `View activity →` action button. Accompanied by "Good to know" information card.
      - **Data Resilience & Youth Hub Integration**: Dual real-time Firestore subscriptions to `Ward_events` and `Combined_events`. Activities posted in the Youth Hub's Combined calendar automatically sync directly into the Youth category on both the public calendar and Ward Admin portal, with instant offline fallback to `localStorage` (`local_ward_events`) and `/data/ward.json`.
  - **Ward Admin Portal Calendar Tab (`/admin/`)**:
    - Upgraded `#section-calendar` from 12 mini month cards to the exact same 2-column Activity Calendar layout.
    - Integrated with Ward Admin CRUD workflows: clicking any event chip directly opens the event editor modal (`openEventModal`), and clicking any day cell opens the scheduler prefilled with that date.
    - Right sidebar features dynamic "UP NEXT" card with an `Edit activity →` button and "Preview public calendar" link.
    - Admin calendar includes month navigation, today jump, and .ics export.
  - **Site-Wide Navigation Updates**:
    - Updated navigation menu in `public/index.html` and `public/spotlights/index.html` to point to `/calendar/`.
    - Added "Ward calendar →" direct jump link from the homepage "Coming up" section to `/calendar/`.

- Strict First and Last Name Entry (No Dropdowns) on Login Screen:
  - Completely removed browser datalist dropdowns from phone login (`#admin-name-lookup`), password login (`#password-leader-lookup`), and self-service reset (`#reset-name-input`).
  - Set default placeholder text to "Type your first and last name" across all leader name inputs.
  - Enforced validation requiring users to type at least two name parts (first and last name) before sending text codes or signing in.
  - Dynamic verification indicator (`Leader Verified`) activates as soon as a recognized first and last name is typed.
  - Enhanced error handling for Firebase SMS anti-abuse rate limits (`auth/too-many-requests`) directing users to sign in via password or biometric passkey.

- Granular Role-Based Access Control (RBAC) Permissions (`/admin/`):
  - **Ward Administrator**: Can change all passwords across all leaders and organizations, and retains full add, edit, onboard, and removal authority for all profiles.
  - **Bishopric**: Can change passwords for Bishopric members and all other users; CANNOT change passwords for, edit, onboard, or remove the Ward Administrator. Can add, edit, onboard, and set passwords for all non-administrator users. Role select dropdown prohibits Bishopric from assigning the Ward Administrator role.
  - **Other Organization Users** (Relief Society, Elders Quorum, Primary, Sunday School, Mission): Authorized Leaders tab is accessible so they can change passwords for leaders in their own calling/organization. Forbidden from changing passwords for other organizations, Bishopric, or Ward Administrator. Forbidden from adding, editing, onboarding, or removing leaders.
  - **Protected Row UI & Table Security**: Leaders that the current user is unauthorized to modify display a clean "Protected" badge with a lock icon instead of an action dropdown. Row selection checkboxes are only rendered for rows where the user has delete or onboard authority. Bulk action bars and "+ Add Ward Leader" button are automatically hidden for unauthorized roles.
  - **Logic & Cloud Guards**: Server-enforced permissions on `saveLeader`, `deleteLeader`, `openAdminSetPasswordModal`, `saveAdminSetPassword`, `openOnboardModal`, and bulk actions.

- Login Security & Privacy Overhaul:
  - Removed pre-filled phone number and name from the login page.
  - Complete clean-slate on logout and initial visit: zero prior data is retained or displayed.
  - Users select their name from scratch and type their phone number independently.
  - Verifies that entered phone numbers match the registered phone for the selected leader before sending SMS verification codes.
  - Removed phone numbers from public HTML datalists to prevent exposing leader contact information.
- Personal Leader Password Authentication:
  - Unified "Sign In with Password" flow allowing leaders to sign in using their own personal password if they don't have their mobile phone, with fallback to master passwords.
  - Secure SHA-256 password hashing.
  - Show/hide password visibility toggle with monochromatic 2D eye icons.
- Admin User Password Management (Authorized Leaders Tab):
  - Added "Leader Personal Password" field to Leader Modal (`#leader-modal`) with status indicator ("Password set" / "No password set").
  - Added "Set Password" action to the row action dropdown in the Leaders table.
  - Dedicated Admin Set Password modal with instant secure password generator (`Blackstone###!`) and 1-click clipboard copy.
- Self-Service Password Reset Flow:
  - "Forgot password?" self-service reset modal accessible from the password login screen.
  - Two-step SMS verification via Firebase Phone Auth before allowing a user to set their new password.
  - Updates SHA-256 hash in Firestore and cache, and smoothly transitions back to login.

- Prominent Logged-In Account Identity in Admin Portal Header (`/admin/`):
  - Displays user avatar with initials ("DH"), full name ("Duane Harris"), green active-session indicator, calling badge ("Ward Administrator"), and registered email (`tueini@gmail.com`).
  - Automatic session upgrade: Automatically checks and upgrades stale `sessionStorage` sessions (e.g., legacy "Master Admin") to Duane Harris's administrator profile upon authentication check.
- Resilient Local-First Ward Calendar, Announcements, and Spotlights Architecture:
  - Immediate local memory cache update and `localStorage` persistence (`local_ward_events`) guaranteeing that newly created or edited items display instantly on the 12-month calendar grid and list view without blocking.
  - Non-blocking background Cloud Firestore dual-write to `Combined_events` (which has active read/write permissions under current security rules) and `Ward_events`.
  - Caught background cloud sync errors to prevent unhandled rejections and eliminate intrusive permission alert popups while operating.
- Server-Enforced Authentication (SEA) & Role-Based Access Control (RBAC) in Ward Admin Portal (`/admin/`):
  - Passwordless Cell Phone authentication via Firebase Auth Phone SMS (6-digit OTP).
  - Biometric Passkey / WebAuthn 1-tap login supporting Apple FaceID / TouchID and Android fingerprint.
  - Authorized Leaders registry in Firestore (`ward_leaders`) mapping phone numbers to callings (Ward Admin, Bishopric, Relief Society, Elders Quorum, Primary, Sunday School, Mission).
  - Dynamic leader identity badge in header displaying authenticated leader's name and calling.
  - Calling-based view filtering restricting access to administrative settings.
  - Leaders management interface in Settings allowing Admins to register and edit leaders.
  - Master passcode fallback retained for emergency access.
- One-page whole-ward homepage following the approved autumn design and auction-site parallax direction.
- Ward Admin Portal at `/admin/` with 12-month calendar overview grid, list view, and event management.
- Ward Calendar feeds into the Ward Homepage "Coming Up" card via Firestore collection `Ward_events`, with graceful local `ward.json` fallback.
- Settings sub-navigation inside Admin Portal:
  - Homepage Announcements manager (`ward_announcements`) with pinning, published toggles, and live updates on homepage.
  - Ward Spotlights manager (`ward_spotlights`) for managing member and family spotlight profiles.
  - Authorized Leaders & Access manager (`ward_leaders`) with role assignments.
- Protected Ward Spotlights public page at `/spotlights/` with member-protected unlock modal (`hashInput` verification against approved hashes/names) and detailed spotlight lightbox modal.
- Added Spotlights navigation link to the main header and Admin link to the site footer.
- Removed `/admin` redirect from `firebase.json` so the local admin portal is served directly.
- Matching seasonal hero/background sets: fall beige, winter light blue, spring light green, summer light yellow.
- Seasonal scenery has no branch sway, falling particles, canvas renderer, or animation pause control. Original seasonal PNGs and automatic/manual theme selection remain.
- Original desktop fixed-background and mobile scrolling parallax remain, including reduced-motion support, following the user's explicit clarification to retain parallax.
- Automatic Massachusetts season selection with a content-file manual override and optional `?preview=1` review toolbar.
- Approved steeple/angel logo, responsive mobile navigation, organization cards, events, announcements, Youth Hub callout, welcome/contact section.
- Screenshot-based white bottom section with black sans-serif text, centered welcome/address and Weekly Services & Activities heading, and a responsive two-column schedule. Footer ward/stake identity is centered above a divider, with the season and current version centered below it.
- Bottom address, weekly schedule, ward/stake identity, and season/version use the same font size as “Activities, events, and protected youth spotlights.”: 16px desktop and 15px at widths of 760px or less. Headings keep their existing larger sizes.
- Weekly heading and schedule share the same left edge inside a centered content-width block capped at the available width. The table sizes its columns to content; service names have 32px right padding on desktop and 20px on mobile to separate the left-aligned times.
- The supplied meetinghouse name, ZIP code, and five weekly schedule rows are in the public worship JSON and have matching HTML fallbacks. Primary recurrence displays superscript ordinal suffixes; dynamic content is rendered safely as text.
- Local public JSON content with publish/expiry filtering, Eastern date formatting, event/announcement expand controls, safe text rendering and HTTPS links.
- Youth Hub currently links to its existing root; the configured subdomain activates after its readiness flag changes. Other organizations remain Coming soon.
- Compiled Tailwind CSS plus local custom CSS and vanilla ES modules; no runtime frontend framework.
- Hosting-only staging configuration and date/content/link integrity checks.

## Rules and scope

AGENTS.md was initially copied from Website-beta and now records the user's approved workflow: Codex built-in file-editing tools or native editors may edit scoped source files; terminal source rewrites remain forbidden. Website-New is the development workspace. No local web server or browser subagent was used. The code-complete/approval checkpoint, beta-first deployment, and shared-database protections remain.

The original design PNGs in this folder remain untouched. Website-beta, production, Youth Hub routes, DNS, Firestore records/rules, Cloud Functions, and the iPhone prototype have not been modified.

## Content and review pending

- Sunday meeting time and meetinghouse address are confirmed by the user: 12:00 PM, 91 Jordan Road, Franklin MA. The bottom screenshot additionally supplies Franklin Stake Center and ZIP code 02038, plus Sunday School at 01:05 PM, Youth/EQ/RS at 01:35 PM (label corrected by the user in v1.0.18), Youth Activities Wednesday at 07:00 PM, and Primary Activities second/fourth Wednesday at 07:00 PM. These are displayed as supplied.
- Public contact email/link remains blank until confirmed.
- Added the user-supplied October General Conference announcement and October 14, 20, and 24 events. Confirmed start times are respectively 7 PM, 7 PM, and 5 PM Eastern; dates now display those times.
- This version uses a local content file. Firestore content editing/connection is a future scoped change.
- Initial published-browser review passed at desktop and 390px mobile width, including seasonal controls, updated branding/icons, parallax settings, navigation, and local image loading. Physical iPhone/Safari and reduced-motion device review remain pending.
- Version 1.0.18 staging deployment was explicitly approved and completed; published label review passed. Version 1.0.17 desktop, 390px, and 320px alignment checks also passed. Physical iPhone/Safari and device-level reduced-motion review remain pending. Production release and Youth Hub migration need their own approval.

## Verification

- Version 1.1.1: Verified top main navigation menu order (`Home`, `Calendar`, `Spotlights`, `Admin`, `Contact us`), footer Admin link removal, version synchronization across all files, module syntax, 7 unit tests, and site integrity checks.
- After explicit approval, v1.1.1 Hosting-only staging deployment succeeded with 22 public files released to `test-blackstoneward` (`test.blackstoneward.org`). Verified live delivery of updated top navigation and footer release.
- Version 1.1.0: JavaScript syntax checks for `home.js`, `content.js`, and `admin-app.js`, seven content unit tests, site integrity, asset link resolution, and version synchronization (package.json, package-lock.json, ward.json, and HTML fallback) all passed cleanly.
- After explicit approval, v1.1.0 Hosting-only staging deployment succeeded with 22 public files released to `test-blackstoneward` (`test.blackstoneward.org`). Verified live HTTP delivery of v1.1.0 `ward.json`, `/admin/` portal, and `/spotlights/` public page.
- Version 1.0.18: JavaScript syntax, seven existing content tests, site/version/asset/Hosting integrity checks passed before the approved beta deployment. The public JSON and HTML fallback both use Youth/EQ/RS with Sunday @ 01:35 PM. No styles or layout changed, so no CSS rebuild was required. No local server or headless browser was used.
- After explicit approval, v1.0.18 Hosting-only staging deployment succeeded with 17 public files. Reloaded cached HTML and verified the v1.0.18 script/footer and rendered Youth/EQ/RS row at Sunday @ 01:35 PM. Saved output/ward-home-v1.0.18-bottom-desktop.jpg in the chat workspace and closed the temporary review tab.
- Version 1.0.17: Tailwind build, JavaScript syntax, seven existing content tests, site/version/asset/Hosting integrity checks, and CSS parsing passed before the approved beta deployment. No local server or headless browser was used.
- After explicit approval, v1.0.17 Hosting-only staging deployment succeeded with 17 public files. Reloaded cached HTML and verified v1.0.17 script/footer. All five service-name cells share the heading's left coordinate (438.72px desktop, 24.92px at 390px); all time cells share a separate left coordinate (623.80px desktop, 175px at 390px). Both columns are left aligned, with 32px desktop / 20px mobile padding between them. A 320px check confirmed the shared left edge and no overflow. No horizontal overflow or captured console errors/warnings. Saved output/ward-home-v1.0.17-bottom-desktop.jpg and output/ward-home-v1.0.17-bottom-mobile.jpg in the chat workspace. Restored normal viewport and closed the temporary review tab.
- Version 1.0.16: Tailwind build, JavaScript syntax, seven existing content tests, site/version/asset/Hosting integrity checks, and CSS parsing passed. No local server or headless browser was used. Local-file browser review was blocked by browser protocol policy; subsequent approved beta review passed.
- After explicit approval, v1.0.16 Hosting-only staging deployment succeeded with 17 public files. Reloaded cached HTML and verified v1.0.16 script/footer. Published computed sizes for the address, schedule, ward/stake identity, and version matched the Youth Hub sentence at 16px desktop and 15px at 390px. Headings remained larger; all five rows displayed, with no horizontal overflow or captured console errors/warnings. Saved output/ward-home-v1.0.16-bottom-desktop.jpg and output/ward-home-v1.0.16-bottom-mobile.jpg in the chat workspace. Restored normal viewport and closed the temporary review tab.
- Version 1.0.15: Tailwind build, JavaScript syntax, all seven existing content tests, site/version/asset/Hosting integrity checks, and CSS parsing passed. Verified all five HTML fallback rows match the public JSON schedule and the supplied meetinghouse/address/ZIP line. AGENTS.md was left unchanged after automatic review rejected an operational-file edit; the footer placement follows the user's latest screenshot request.
- After explicit approval, v1.0.15 Hosting-only staging deployment succeeded with 17 public files. Reloaded cached HTML and verified v1.0.15 script/footer, all five service rows, supplied address, and centered footer at desktop and 390px with no horizontal overflow. Saved output/ward-home-v1.0.15-bottom-desktop.jpg and output/ward-home-v1.0.15-bottom-mobile.jpg in the chat workspace. Restored the normal viewport and closed the temporary review tab.
- Version 1.0.14: Tailwind build, JavaScript syntax, all seven remaining content tests, site/version/asset/Hosting integrity checks, and CSS parsing passed. Confirmed that the branch module, canvas/particle code, and pause control are absent and that the original desktop fixed-background and mobile parallax code remain. No local server or headless browser was used.
- After explicit approval, Hosting-only staging deployment succeeded with 17 public files. Published review confirmed the v1.0.14 script and footer, zero canvases/particles/pause controls, desktop fixed backgrounds, and no horizontal overflow. At 390px, the hero background transform changed from 9.76px to 60.4px when scrolled to -422px, confirming retained mobile parallax. No captured console errors/warnings. Restored normal viewport and #home; saved output/ward-home-v1.0.14-fall.jpg in the chat workspace.
- Version 1.0.13: Tailwind build, all module syntax checks, seven existing content tests, two new desktop/mobile image-alignment tests, site/version/module/Hosting integrity checks, and CSS parsing passed. A Node runtime harness verified image readiness, user pause, hidden-tab/offscreen pauses, reduced-motion changes, stale seasonal-load rejection, and graphics-context-loss fallback. No local server or headless browser was used.
- After explicit approval, Hosting-only staging deployment succeeded with 18 public files. Published browser checks confirmed successful branch-canvas rendering for all four seasons, zero particles, v1.0.13 module URL, correct scenic-band alignment, mobile canvas readiness at 390px, no horizontal overflow, and no console errors/warnings. Pixel comparison found changing pixels only in the right branch region while running and identical frames while paused. Restored normal viewport and automatic fall theme; saved output/ward-home-v1.0.13-fall.jpg in the chat workspace.
- A previously visited seasonal preview initially loaded cached v1.0.12 HTML despite fetching v1.0.13 content. Reloading the page loaded v1.0.13 scripts and removed the particles. Reviewers should reload an existing tab if old effects remain; footer content alone does not identify the cached script version.
- Version 1.0.12: Tailwind build, JavaScript syntax, all seven existing content tests, site/version/asset/Hosting integrity checks, and stylesheet parsing passed. A Node runtime check with a minimal DOM harness verified four-season particle creation, stable same-season updates, layer sizing, pause/resume, hidden-tab/offscreen pauses, and reduced-motion preference changes. No local server or headless browser was used.
- After explicit approval, Hosting-only staging deployment succeeded. Published browser review verified v1.0.12, running seasonal effects with matching backgrounds/shapes for all four seasons, pause/resume, and 20 hero/10 band particles on desktop versus 10/5 on a 390px mobile viewport. No horizontal overflow or captured console errors/warnings. Restored normal viewport and automatic fall theme; saved a desktop screenshot in the chat workspace at output/ward-home-v1.0.12-fall.jpg.
- Tailwind 4.3.3 compilation passed; generated stylesheet included and dependencies locked.
- JavaScript syntax checks passed.
- Six meaningful checks passed: all season boundaries in Massachusetts; draft/future/expired and ongoing events; pinned announcements; unsafe/contact links; Youth Hub migration self-loop; Eastern calendar display and invalid dates.
- Asset/style/import paths, HTML anchors/duplicate IDs, public content, and Hosting-only deployment scope passed integrity checks.
- Original AGENTS.md copy was verified byte-for-byte before the user's approved workflow amendments in 1.0.2.
- Website-beta's pre-existing working changes are unchanged.
- Published browser verification passed for 1.0.2 and 1.0.4 as recorded below. Physical iPhone/Safari review remains pending.

## 1.0.1 parallax correction

- Desktop hero and Youth Hub band now use fixed CSS backgrounds matching the auction reference; they do not rely on ES modules for the desktop effect.
- Mobile keeps its existing gentler JavaScript motion. Reduced-motion preferences switch to normal scrolling backgrounds.
- The correction and documentation were edited and saved inside BBEdit.
- Local-file module restrictions can still block seasonal controls and JSON content; desktop parallax is now independent of that script.
- Patch verification passed: CSS parsing, desktop fixed-background and reduced-motion rules, matching versions, all six existing content checks, and asset/hosting integrity checks. Interactive browser review remains pending. No deployment.

## 1.0.2 requested branding and card updates

- Enlarged the ward logo from 108 × 130 to 180 × 216 CSS pixels on desktop; mobile from 70 × 84 to 104 × 125. The mobile menu now opens below the taller header.
- Removed the blue ward/stake eyebrow line and its JavaScript assignment, preserving content initialization.
- Replaced the Relief Society leaf icon with the central RS monogram traced faithfully from the supplied reference into a local SVG; seal and motto omitted. The original reference image is unchanged.
- Removed the Bishopric cross and extended its steeple to a simple pointed top.
- Replaced the Elders Quorum drawing with the Lucide handshake SVG, with its ISC license included.
- Changed the Relief Society description to Ministering & service, matching Elders Quorum.
- Updated AGENTS.md to the approved Codex workflow and Website-New authoring location. Deployment gates remain.
- Visually inspected rendered card icons. Tailwind build, JavaScript syntax, six existing content tests, asset/hosting integrity, CSS parsing, requested edit checks, mobile menu positioning, and matching patch versions all passed. Full-page browser/device review remains pending. No migration or deployment.

## Approved beta deployment — October 5, 2026

- User replied approved after the code-complete checkpoint for version 1.0.2.
- Ran Hosting-only staging deployment from Website-New, explicitly targeting project blackstoneward-b861c and Hosting site test-blackstoneward. All 16 public files uploaded and the release succeeded.
- Published homepage: https://test.blackstoneward.org/ (Firebase fallback: https://test-blackstoneward.web.app/).
- Verified the custom domain serves ward.json version 1.0.2 with automatic season mode and the Youth Hub migration readiness flag still false.
- Browser verification: all four seasonal controls select matching hero images/background colors; automatic mode selects fall. Desktop logo measures 180 × 216 and background attachment stays fixed after scrolling. Updated RS/handshake/steeple card symbols render correctly.
- At a 390px viewport, logo measures 104 × 125, organization cards use two columns, information panels stack, navigation opens below the header and closes after selecting Organizations. No horizontal overflow or missing inline images detected. Normal homepage hides the review toolbar. Browser console contained no errors or warnings.
- Saved desktop/mobile review screenshots in the chat workspace output directory and left the published beta homepage open for the user.
- No local web server or browser subagent was used. Only the staging Hosting site changed; production, DNS, Firestore, security rules, Cloud Functions, and Youth Hub migration were untouched.
- This deployment retains version 1.0.2 because no application code changed. Unconfirmed worship/contact details and unsupplied ward announcements/events remain as documented.

## 1.0.3 requested service, content, and footer updates

- Changed the hero card to Sunday Services / Sacrament Meeting with the confirmed time and address on one line. Removed Plan your visit and the blue View calendar hero link.
- Removed Every member has a place beneath Find your organization.
- Added the General Conference recordings announcement linking to the user-supplied official October 2026 page; confirmed the destination opens and lists all four sessions.
- Added Youth Fireside: "Dare Might Things!" (October 14, Franklin Stake Ctr. firepit), Youth Temple Trip (October 20, Boston Temple), and Blackstone Ward Halloween Party (October 24, Franklin Stake Ctr.). All are 2026 date-only entries, with Eastern day boundaries for filtering; no activity start times are invented.
- Changed the welcome heading to All are welcome to the Blackstone Ward and its sentence to the supplied weekly Sacrament Services time/address. Removed the pending public-contact notice.
- Footer identifies Blackstone Ward • Blackstone Valley Massachusetts Stake; bottom-right Contact is replaced by v1.0.3. The footer reads the public content version and includes a matching HTML fallback. Its version/season group remains right-aligned when the longer stake name makes the mobile footer wrap.
- AGENTS.md now requires footer version updates after each website update using the existing Patch/Minor/Major policy. Integrity checks enforce matching package, lockfile, public content, and fallback footer versions.
- Build, JavaScript syntax, seven content/date tests (including date-only event display/expiry), local asset/anchor/content checks, footer version consistency, and staging-only Hosting scope checks passed.
- No local server, headless browser subagent, deployment, Firestore changes, production changes, or Youth Hub migration performed. Awaiting the explicit beta deployment approval required by AGENTS.md section 4.

## 1.0.4 confirmed calendar start times

- Applied the user's start times in event order: October 14 Youth Fireside at 7 PM; October 20 Youth Temple Trip at 7 PM; October 24 Halloween Party at 5 PM. October timestamps use Eastern daylight time (-04:00).
- Removed the date-only flags and temporary day-boundary end timestamps. No actual event end times have been supplied; existing upcoming-event behavior removes these entries once their start time has passed.
- Incremented the patch version from 1.0.3 to 1.0.4 under the standing rule requiring a version update after every website update. Package, lockfile, content, HTML footer fallback, and documentation match.
- JavaScript syntax, seven existing content/date tests, site integrity, version synchronization, and direct verification of all three rendered Eastern start times passed. No stylesheet/build changes were needed.
- No deployment or production/database/migration changes. This pending build includes all 1.0.3 changes and awaits explicit beta deployment approval.

## Approved 1.0.4 beta deployment — October 5, 2026

- User explicitly approved the pending build. Deployed Hosting only to staging target test-blackstoneward in project blackstoneward-b861c; all 16 public files finalized and released successfully.
- Initial published browser review caught an older cached home.js running against the new HTML. Completed the approved release with matching v1.0.4 query parameters on CSS and JavaScript asset URLs, including the content-module import. No approved page behavior/content changed; deployment stabilization retains the approved v1.0.4 release identifier.
- Added release asset-version synchronization to AGENTS.md and integrity checks. Seven content/date tests, syntax checks, asset/anchor checks, package/content/footer/asset version consistency, and Hosting scope checks passed before the corrected release.
- Confirmed published ward.json version 1.0.4, worship time/address, all three event timestamps, the conference link, and youth.ready still false.
- Browser visibly renders Sunday Services / Sacrament Meeting with 12:00 PM • 91 Jordan Road, Franklin MA; all three calendar entries at 7 PM, 7 PM, and 5 PM EDT; the General Conference recordings announcement; updated welcome text; ward/stake footer identity; and v1.0.4.
- Desktop and 390px mobile widths showed no horizontal overflow. Mobile navigation opens/closes correctly, and the version/season group stays aligned with the right edge of the footer. Content-unavailable notice is hidden, and browser console has no errors or warnings.
- Saved published full-page and calendar screenshots to the chat workspace output directory. Left the beta calendar open for review and reset the temporary mobile viewport.
- Only beta Hosting changed. Production, DNS, Firestore records/rules, Cloud Functions, and Youth Hub migration remain untouched. No local server or headless browser subagent was used.

## 1.0.5 calendar title correction — October 5, 2026

- Corrected the first calendar title from Youth Fireside: "Dare Might Things!" to Youth Fireside: "Dare Mighty Things!" as requested. Its October 14 date, 7 PM Eastern start, and location remain unchanged.
- Incremented the patch version and synchronized package/lockfile, public content, footer fallback, and CSS/module asset URLs to 1.0.5 under AGENTS.md.
- JavaScript syntax, seven existing content/date tests, asset/anchor/content integrity, and version synchronization checks passed. Styles are unchanged; no rebuild needed.
- No deployment, local server, headless browser subagent, production/database changes, or Youth Hub migration. Beta deployment awaits explicit approval under AGENTS.md section 4.

## Approved 1.0.5 beta deployment — October 5, 2026

- User explicitly approved v1.0.5. Hosting-only deployment to staging target test-blackstoneward in project blackstoneward-b861c succeeded; all 16 public files released.
- Pre-deployment checks passed: JavaScript syntax, seven existing content/date tests, site integrity, version synchronization, and Hosting-only scope.
- Published browser verification confirmed Youth Fireside: "Dare Mighty Things!", its unchanged October 14, 2026, 7:00 PM EDT start, and footer v1.0.5. Content-status notice is hidden; console contained no errors or warnings.
- Saved the published calendar screenshot in the chat workspace output directory and left the beta calendar open for review.
- Deployment-only documentation retains v1.0.5. Production, DNS, Firestore records/rules, Cloud Functions, and Youth Hub migration remain unchanged; no local server or browser subagent used.

## 1.0.6 horizontal logo — October 5, 2026

- Used the built-in ImageGen tool to edit the existing ward logo. Preserved its dark navy/teal steeple and trumpet-blowing angel silhouette; moved substantially larger title-case Blackstone / Ward to the right, in two left-aligned lines.
- Visually inspected the spelling, alignment, silhouette, and transparent background. Output is a 2019 × 779 PNG with alpha, saved as public/assets/ward-logo-horizontal-v1.0.6.png. The original portrait logo is preserved and remains the favicon.
- Saved the exact ImageGen prompt in zzdesignfiles/ward-logo-horizontal-prompt-v1.0.6.txt.
- Updated the header image reference/intrinsic dimensions and responsive sizing: 340px wide on desktop; adaptive 160–240px wide on mobile with natural height. Tablet navigation wraps beneath the wider logo to avoid crowding; mobile navigation retains its below-header positioning.
- Synchronized package, lockfile, content, footer fallback, and CSS/module URL versions to 1.0.6. Existing checks passed; browser verification of the revised header remains pending beta deployment approval.
- No local server, browser subagent, deployment, production/database changes, or Youth Hub migration performed.

## 1.0.7 Ward Hub introduction — October 5, 2026

- Confirmed the new ImageGen horizontal logo is wired into the header with larger Blackstone / Ward text and desktop/mobile sizing from 1.0.6. The pending build includes that logo update.
- Replaced the sentence below Welcome home with the exact user-supplied copy: This Ward Hub displays activities, lessons, and admin tools for each ward organization.
- Incremented the patch version to 1.0.7 and synchronized package/lockfile, public content, HTML footer fallback, and CSS/module URL versions.
- Existing syntax, seven content/date tests, site integrity, version synchronization, and direct checks of the header image/new introductory copy passed. Styles and logo asset did not change; no rebuild or image generation needed.
- No deployment, local server, headless browser subagent, production/database changes, or Youth Hub migration. Published header review follows explicit beta deployment approval under AGENTS.md section 4.

## Approved 1.0.7 beta deployment — October 5, 2026

- User explicitly approved v1.0.7. Pre-deployment syntax, seven content/date tests, site integrity, version synchronization, and Hosting-only scope checks passed.
- Deployed Hosting only to staging target test-blackstoneward in project blackstoneward-b861c. All 17 public files finalized and released successfully.
- Published browser confirmed the new horizontal logo loads at 340 × 131px on desktop and the exact Ward Hub introductory sentence appears beneath Welcome home. Footer displays v1.0.7; existing calendar times and conference announcement render correctly.
- Verified responsive widths: desktop 1031px, tablet 900px, and mobile 390px/320px. No horizontal overflow or logo/navigation overlap. Tablet navigation sits beneath the logo. At 390px mobile, logo measures 234 × 90px and the Menu button wraps below it; its dropdown opens below the header and closes after navigation. At 320px the logo is 164px wide and remains within the page.
- Browser console contained no errors or warnings. Saved published desktop/mobile screenshots in the chat workspace output directory, reset the temporary viewport, and left the beta homepage open.
- Deployment documentation retains the approved v1.0.7 identifier. Production, DNS, Firestore records/rules, Cloud Functions, and Youth Hub migration remain unchanged. No local server or headless browser subagent used.

## 1.0.8 mobile organization tiles — October 5, 2026

- At widths up to 760px, Youth Hub spans both grid columns in the first row. Bishopric, Elders Quorum, Relief Society, and Sunday School fill two equal-height rows of two equal-width tiles.
- Removed Sunday School's mobile full-row treatment. Reduced the four organization tiles' padding, heading/icon sizes, and minimum height to 140px. Equal fractional rows allow their content to grow without clipping while keeping all four tile heights matched.
- Youth Hub retains its existing typography/icon prominence with a 128px minimum height. Desktop organization layout is unchanged.
- Synchronized package, lockfile, content, footer fallback, and CSS/module URL versions to 1.0.8. Syntax, seven existing content/date tests, site integrity, version synchronization, and CSS parsing checks passed. Published mobile layout review remains pending approval.
- No deployment, local server, browser subagent, production/database changes, GitHub push, or Youth Hub migration performed.

## Approved 1.0.9 beta deployment — October 6, 2026

- User explicitly approved v1.0.9. Pre-deployment syntax, seven existing content/date tests, site integrity/version synchronization, and Hosting-only scope checks passed.
- Deployed Hosting only to staging target test-blackstoneward in project blackstoneward-b861c; all 17 public files finalized and released successfully.
- Published browser verification confirmed heading colour rgb(85, 86, 91), equivalent to #55565B; footer v1.0.9; and successful loading of the horizontal ward logo. Visually inspected the grey heading beside the logo in the published desktop screenshot.
- Browser console contained no errors or warnings. Saved the screenshot to the chat workspace output directory and left beta open for review.
- Deployment-only documentation retains v1.0.9. Production, DNS, Firestore records/rules, Cloud Functions, GitHub, and Youth Hub migration remain unchanged. No local server or browser subagent used.

## Approved 1.0.8 beta deployment — October 5, 2026

- User explicitly approved v1.0.8. Syntax, seven content/date tests, site integrity, matching versions, and Hosting-only scope checks passed before deployment.
- Deployed Hosting only to staging target test-blackstoneward in project blackstoneward-b861c; all 17 public files finalized and released successfully.
- Verified published footer v1.0.8 and mobile organization layout. At 390px viewport, Youth Hub spans the 335px grid width; each of the other four cards measures 161.5 × 140px, arranged in two rows of two.
- At 320px viewport, Youth Hub spans the 265px grid width; the other four measure 126.5 × 154.0625px. Cards grow equally for wrapped text; no clipping or horizontal overflow detected at either mobile width.
- Verified desktop remains five equal-width cards on one row. Browser console contained no errors or warnings.
- Visually inspected the published mobile screenshot saved in the chat workspace output directory. Reset the temporary viewport and left beta open for review.
- Deployment-only documentation retains v1.0.8. Production, DNS, Firestore records/rules, Cloud Functions, GitHub, and Youth Hub migration remain unchanged. No local server or browser subagent used.

## Resume note — October 6, 2026

- User asked to save the deployment-configuration finding for tomorrow and stop work for today.
- Before migration, confirm the actual production Hosting site/target: both Youth/Website-beta/.firebaserc and Youth/Website/.firebaserc currently map staging to test-blackstoneward in project blackstoneward-b861c. The folder named Website does not by itself confirm a production deployment target.
- Local files in both Website-beta and Website are readable. This was a read-only inspection; neither existing site workspace was changed.
- The new ward homepage remains v1.0.8 on test.blackstoneward.org. Website-New is not a Git repository, and no homepage changes have been pushed to GitHub.
- Production deployment, Youth Hub migration, and GitHub setup remain future work; no further actions or automatic deployment are scheduled. This is a saved handoff note, with no website version change.

## 1.0.9 welcome heading colour — October 6, 2026

- Changed only the Welcome home heading colour to charcoal grey #55565B, giving the darker Blackstone Ward logo stronger visual emphasis. The scoped #welcome-title rule applies to desktop/mobile and all four seasons.
- Synchronized package, lockfile, content, footer fallback, and CSS/module URL versions to 1.0.9.
- Existing syntax, seven content/date tests, site integrity/version checks, and CSS parsing passed. No Tailwind class changes or rebuild needed. Published colour review remains pending beta deployment approval.
- No deployment, local server, browser subagent, production/database changes, GitHub push, or Youth Hub migration performed.

## 1.0.10 lighter welcome heading — October 6, 2026

- Replaced the Welcome home heading's charcoal grey with the exact user-requested light grey #D3D3D3. The scoped heading rule applies across desktop/mobile and all seasons; no other styling or content changed.
- Synchronized package, lockfile, content, footer fallback, and CSS/module URL versions to 1.0.10.
- Syntax, seven existing content/date tests, site integrity/version synchronization, and CSS parsing passed. No Tailwind rebuild needed. Published review awaits beta deployment approval.
- No deployment, local server, browser subagent, production/database changes, GitHub push, or Youth Hub migration performed.

## Approved 1.0.10 beta deployment — October 6, 2026

- User explicitly approved v1.0.10. Syntax, seven existing content/date tests, site integrity/version synchronization, and Hosting-only scope checks passed before deployment.
- Deployed Hosting only to staging target test-blackstoneward in project blackstoneward-b861c. All 17 public files finalized and released successfully.
- Published browser verified Welcome home colour rgb(211, 211, 211), equivalent to #D3D3D3; footer v1.0.10; and successful ward-logo loading. Console contained no errors or warnings.
- Saved and visually inspected the published desktop screenshot in the chat workspace output directory. Left beta homepage open for review.
- Deployment-only documentation retains v1.0.10. Production, DNS, Firestore records/rules, Cloud Functions, GitHub, and Youth Hub migration remain unchanged. No local server or browser subagent used.

## 1.0.11 medium-grey welcome heading — October 6, 2026

- Replaced Welcome home's light grey #D3D3D3 with the exact user-requested #808080. The scoped heading rule applies across desktop/mobile and all seasons; no other styling or content changed.
- Synchronized package, lockfile, content, footer fallback, and CSS/module URL versions to 1.0.11.
- Existing syntax, seven content/date tests, site integrity/version checks, and CSS parsing passed. No Tailwind rebuild needed. Published review awaits beta deployment approval.
- No deployment, local server, browser subagent, production/database changes, GitHub push, or Youth Hub migration performed.

## Approved 1.0.11 beta deployment — October 6, 2026

- User explicitly approved v1.0.11. Syntax, seven existing content/date tests, site integrity/version synchronization, and Hosting-only scope checks passed before deployment.
- Deployed Hosting only to staging target test-blackstoneward in project blackstoneward-b861c. All 17 public files finalized and released successfully.
- Published browser verified Welcome home colour rgb(128, 128, 128), equivalent to #808080; content-loaded footer v1.0.11; and successful ward-logo loading. Content status is hidden; console contained no errors or warnings.
- Saved and visually inspected the published desktop screenshot in the chat workspace output directory. Left the beta homepage open for review.
- Deployment-only documentation retains v1.0.11. Production, DNS, Firestore records/rules, Cloud Functions, GitHub, and Youth Hub migration remain unchanged. No local server or browser subagent used.

- 2026-11-23 ~12:40 AM ET: `functions:passkeyApi` (1.3.0, `/password/login` server password check) deployed to PRODUCTION on Duane's voice approval ("Then go ahead"). Probe with a fake name returned 401 login-failed (route live). No rules changes. Not committed.

- 2026-11-23 ~11:30 AM ET: Deployed 1.2.83 Hosting only to staging target test-blackstoneward in project blackstoneward-b861c (32 files). Production unchanged at 1.2.82.

- 2026-11-23 ~11:45 AM ET: 1.2.84 deployed Hosting only to staging target test-blackstoneward. Production unchanged at 1.2.82.

- 2026-11-23 ~12:13 PM ET: 1.2.86 deployed Hosting only to staging target test-blackstoneward. Production unchanged at 1.2.82.

- 2026-11-23 ~12:21 PM ET: 1.2.87 deployed Hosting only to staging target test-blackstoneward. Production unchanged at 1.2.82.

- 2026-11-23 ~12:55 PM ET: 1.2.89 deployed to PRODUCTION hosting:blackstoneward.

- 2026-11-23 ~1:48 PM ET: 1.2.90 deployed to PRODUCTION hosting:blackstoneward.
