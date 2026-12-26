'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ha = require('../functions/handbookAssistant');
const hc = require('../functions/handbookCache');
const evalData = JSON.parse(fs.readFileSync(path.join(__dirname, 'eval/horus-handbook-eval.json'), 'utf8'));
const rawIndex = require('../functions/handbook-index.json');
const realIndex = ha.buildIndex(rawIndex);

// ---------- Test helpers ----------
function makeMockDb(initialCacheDocs = []) {
  const store = new Map();
  // Seed config + leader
  store.set('handbook_assistant_config/main', { enabled: true, seats: ['RC2'], limits: { perUserPerMinute: 10, perUserPerHour: 200, globalPerMinute: 30 } });
  store.set('ward_leaders/leader1', { rcCodes: ['RC2'], active: true });
  const cacheDocs = new Map();
  for (const d of initialCacheDocs) cacheDocs.set(d.id, d.data);

  function docRef(col, id) {
    const k = `${col}/${id}`;
    return {
      async get() {
        const d = col === hc.CACHE_COLLECTION ? cacheDocs.get(id) : store.get(k);
        return { exists: d !== undefined, id, data: () => d };
      },
      async set(val) {
        if (col === hc.CACHE_COLLECTION) cacheDocs.set(id, val);
        else store.set(k, val);
      }
    };
  }
  return {
    _cacheDocs: cacheDocs,
    collection(col) {
      return {
        doc: (id) => docRef(col, id),
        where(field, op, value) {
          return {
            limit(n) {
              return {
                async get() {
                  if (col === hc.CACHE_COLLECTION) {
                    const docs = [];
                    for (const [id, data] of cacheDocs.entries()) {
                      if (op === '==' && data[field] === value) {
                        docs.push({ id, data: () => data });
                        if (docs.length >= n) break;
                      }
                    }
                    return { empty: docs.length === 0, docs };
                  }
                  if (col === 'ward_leaders') {
                    const docs = [];
                    for (const [k, data] of store.entries()) {
                      if (k.startsWith('ward_leaders/') && data[field] === value) {
                        docs.push({ id: k.split('/')[1], data: () => data });
                      }
                    }
                    return { empty: docs.length === 0, docs };
                  }
                  return { empty: true, docs: [] };
                }
              };
            }
          };
        }
      };
    },
    async runTransaction(fn) {
      const tx = {
        async get(ref) { return ref.get(); },
        set(ref, val) { ref.set(val); }
      };
      return fn(tx);
    }
  };
}

function makeMockAdmin() {
  return {
    auth: () => ({
      async verifyIdToken() {
        return { uid: 'leader1', firebase: { sign_in_provider: 'custom' } };
      }
    })
  };
}

function makeMockRes() {
  const headers = {};
  const chunks = [];
  let statusCode = 200;
  let jsonBody = null;
  let ended = false;
  return {
    headers,
    chunks,
    get statusCode() { return statusCode; },
    get jsonBody() { return jsonBody; },
    get writableEnded() { return ended; },
    set(k, v) { headers[k.toLowerCase()] = v; return this; },
    status(c) { statusCode = c; return this; },
    flushHeaders() {},
    write(c) { chunks.push(String(c)); },
    end() { ended = true; return this; },
    json(b) { jsonBody = b; ended = true; return this; },
    send(b) { chunks.push(String(b)); ended = true; return this; }
  };
}

function makeNdjsonStream(lines) {
  const enc = new TextEncoder();
  let idx = 0;
  return new ReadableStream({
    pull(controller) {
      if (idx < lines.length) {
        controller.enqueue(enc.encode(lines[idx++] + '\n'));
      } else {
        controller.close();
      }
    }
  });
}

function makeMiniIndex() {
  return {
    builtAt: '2026-12-08T15:38:00.000Z',
    entries: [
      {
        section: '18.9.2',
        title: 'Passing the Sacrament',
        chapter: '18. Performing Priesthood Ordinances and Blessings',
        url: 'https://www.churchofjesuschrist.org/study/manual/general-handbook/18-priesthood-ordinances-and-blessings',
        excerpt: 'Deacons, teachers, priests, and Melchizedek Priesthood holders may pass the sacrament under the direction of the bishopric.'
      },
      {
        section: '18.7.3',
        title: 'Who Performs the Ordinance of Baptism',
        chapter: '18. Performing Priesthood Ordinances and Blessings',
        url: 'https://www.churchofjesuschrist.org/study/manual/general-handbook/18-priesthood-ordinances-and-blessings',
        excerpt: 'A baptism is performed by a priest or a Melchizedek Priesthood holder. A person outside his own ward must show a current temple recommend.'
      }
    ]
  };
}

function makeMiniEmbeddings(miniIdx) {
  const dim = 4;
  const arr = new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0
  ]);
  return {
    meta: { model: ha.EMBED_MODEL, dim, count: 2, indexBuiltAt: miniIdx.builtAt, sections: ['18.9.2', '18.7.3'] },
    buf: Buffer.from(arr.buffer)
  };
}

// ---------- 1. PII / Person-Name Guard ----------
describe('Optimization 1: PII & person-name detector', () => {
  it('blocks emails, phones, SSN/MRN, dates, addresses, titled names, and proper names', () => {
    const cases = [
      ['Email john.doe@example.com about tithing', 'email'],
      ['Call 508-555-1234 for interview', 'phone'],
      ['Phone (508) 555-1234', 'phone'],
      ['SSN 123-45-6789', 'id-number'],
      ['MRN 123-4567-8901', 'id-number'],
      ['Record 00123456789', 'id-number'],
      ['Born on 01/15/2010, can he be ordained?', 'date-pii'],
      ['DOB March 4, 2005', 'date-pii'],
      ['Lives at 123 Main Street', 'address'],
      ['Can Brother Smith pass the sacrament?', 'titled-name'],
      ['Does Sister Sarah Johnson need a recommend?', 'titled-name'],
      ['Can Bishop Harris approve this?', 'titled-name'],
      ['Ask President Smith about this policy', 'titled-name'], // 1.4.23: President Nelson is a published Church President and is now allowed ([pt1061u])
      ['What should we do for John Smith?', 'person-name'],
      ['Check Sarah\u2019s baptism record', 'person-name'],
      ['Should we interview Emily Davis?', 'person-name'],
      ['Can Michael Laverty stand in the circle?', 'person-name']
    ];
    for (const [q, expectedReason] of cases) {
      const r = hc.containsPiiOrPersonName(q);
      assert.equal(r.blocked, true, `Expected blocked for: ${q}`);
      assert.equal(r.reason, expectedReason, `Expected reason ${expectedReason} for: ${q}, got ${r.reason}`);
    }
  });

  it('allows ALL 36 generic Handbook eval questions (zero false positives)', () => {
    for (const item of evalData.items) {
      const r = hc.containsPiiOrPersonName(item.question);
      assert.equal(r.blocked, false, `False positive on ${item.id} (${r.reason}): ${item.question}`);
    }
  });

  it('allows direct section lookups and Church capitalized terms without person names', () => {
    const allowed = [
      'What does 38.6.23 say?',
      'Section 18.10.2 about ordaining deacons',
      'Can Sister Missionaries attend Ward Council?',
      'What does the General Handbook say about Aaronic Priesthood and Melchizedek Priesthood?',
      'When is Tithing Declaration held in Blackstone Ward?',
      'What is the Word of Wisdom and Law of Chastity policy?'
    ];
    for (const q of allowed) {
      const r = hc.containsPiiOrPersonName(q);
      assert.equal(r.blocked, false, `False positive (${r.reason}) on: ${q}`);
    }
  });
});

// ---------- 1b. 1.4.23: Handbook institutional phrases no longer false-positive ----------
describe('1.4.23: tightened PII / person-name filter (Handbook phrases allowed, real names still blocked)', () => {
  it('allows the Handbook phrases that falsely blocked pre-warm answers', () => {
    const allowed = [
      'These health assessments are reviewed by the Missionary Department and the area office.',
      'Leaders can see attendance in Member Tools.',
      'A person outside his own ward must show a current Temple Recommend.',
      'They only describe the process for preparing the Child Record Form and creating the membership record and Blessing Certificate.',
      'A clerk first uses LCR to prepare an Aaronic Priesthood Ordination Record.',
      '* **Original Certificate:** The ordinance can be validated with the original certificate issued at the time.',
      '* **Young Single Adults (18-35):** May choose to be members of either their geographic ward or a YSA ward.',
      '* **Single Adults (36-45):** May choose to be members of a single adult ward.',
      '* **Temporary Attendance:** If a YSA plans to attend a ward temporarily, the record is kept in the ward they attend.',
      '* **Hospitals or Care Facilities:** Records should be in the ward that can best serve them.',
      '* **Other Assignments:** If assignments require members to move from their geographic ward, records are moved.',
      '* **General Exceptions:** Rare exceptions require the consent of the bishops and stake presidents involved.',
      '* **Other Exceptions:** Rare exceptions are approved by the stake president.',
      '* **Other Options:** If neither a certificate nor witnesses are available, the ordination must be performed again.',
      '* **Temporary Absence:** Records stay in the home ward during a short absence.',
      'They must be created using Ward Directory and Map on ChurchofJesusChrist.org.',
      '* **Move Restrictions:** If a member moves while formal membership restrictions are pending, a clerk may place one.',
      '* **Formal Restrictions:** Formal Church membership restrictions are noted on a record by Church headquarters.',
      'The clerk reviews the Individual Ordinance Summary for accuracy.',
      '* **Priesthood Ordination:** This is received according to biological sex at birth.',
      '* **Temple Ordinances:** These are received according to biological sex at birth.',
      '* **Witness Testimony:** The ordinance can be validated by the written testimony of two Church members of record.',
      'Additionally, the Quarterly Report provides insights for ministering efforts.',
      'Presiding authorities, visiting high councilors, and General Officers should be invited to sit on the stand.',
      'Do you believe in God as our Eternal Father, Jesus Christ as the Son of God and Savior?',
      '* Are Church members of record at the time they give their testimony.',
      '* Be Church members of record when giving testimony.'
    ];
    for (const t of allowed) {
      const r = hc.containsPiiOrPersonName(t);
      assert.equal(r.blocked, false, `False positive (${r.reason}) on: ${t}`);
    }
  });

  it('still blocks every existing PII and real-name case', () => {
    const blocked = [
      'Email john.doe@example.com about tithing',
      'Call 508-555-1234 for interview',
      'Phone (508) 555-1234',
      'SSN 123-45-6789',
      'MRN 123-4567-8901',
      'Record 00123456789',
      'Born on 01/15/2010, can he be ordained?',
      'DOB March 4, 2005',
      'Lives at 123 Main Street',
      'Can Brother Smith pass the sacrament?',
      'Does Sister Sarah Johnson need a recommend?',
      'Can Bishop Harris approve this?',
      'Ask President Smith about this policy',
      'What should we do for John Smith?',
      'Check Sarah\u2019s baptism record',
      'Should we interview Emily Davis?',
      'Can Michael Laverty stand in the circle?'
    ];
    for (const t of blocked) {
      assert.equal(hc.containsPiiOrPersonName(t).blocked, true, `Expected blocked: ${t}`);
    }
  });

  it('still blocks real names beside or inside an allowed Handbook phrase, and in list items', () => {
    const blocked = [
      'Brother Smith in Missionary Department',
      'Contact Sister Jones about the Ward Directory',
      'Member Tools shows Sarah Johnson',
      'The Missionary Department Smith approved it',
      'John Quarterly Report',
      'Ask Elder Bednar about the Blessing Certificate',
      '* John Smith should be interviewed',
      '* Be John Smith present',
      '* Are Church members of record? John Smith asked',
      '1. John Smith will speak',
      'Note: John Smith asked about the Quarterly Report',
      'Brother Joseph Smith restored the gospel',
      'They also assess belief in the Restoration through Joseph Smith and Sister Jane Doe.'
    ];
    for (const t of blocked) {
      assert.equal(hc.containsPiiOrPersonName(t).blocked, true, `Expected blocked: ${t}`);
    }
  });

  it('pins computeCacheVersion for the live inputs (1.4.24 prompt changes the hash)', () => {
    const idx = ha.buildIndex(rawIndex);
    const key = idx.syntheticQuestionsUpdatedAt ? `${idx.builtAt}|${idx.syntheticQuestionsUpdatedAt}` : idx.builtAt;
    assert.equal(hc.computeCacheVersion(ha.MODEL, key, ha.SYSTEM_PROMPT), 'gemma4:31b-mlx|2026-12-26T02:10:39.511Z|2026-12-26T02:11:04.487Z|d029c7693b00');
  });
});

// ---------- 1c. 1.4.23: published Church leaders & historical names allowed (Duane [pt1061u], scope [pt1062u]) ----------
describe('1.4.23: published Church leaders and historical names are not treated as member PII', () => {
  it('allows Presidents of the Church, First Presidency, Twelve Apostles, and Restoration/scriptural names', () => {
    const allowed = [
      'Joseph Smith',
      'Joseph Smith Jr.',
      'The Restoration through Joseph Smith',
      'Joseph Smith restored the gospel',
      'They also assess belief in the Restoration through Joseph Smith.',
      'Prophet Joseph Smith',
      'the Prophet Joseph Smith taught that the purpose of Relief Society',
      'Joseph Smith Translation, Mark 14:20',
      'Brigham Young',
      'John Taylor',
      'President John Taylor',
      'Wilford Woodruff',
      'Lorenzo Snow',
      'Joseph F. Smith',
      'President Joseph F. Smith',
      'Heber J. Grant',
      'George Albert Smith',
      'President George Albert Smith',
      'David O. McKay',
      'Joseph Fielding Smith',
      'Harold B. Lee',
      'Spencer W. Kimball',
      'Ezra Taft Benson',
      'Howard W. Hunter',
      'Gordon B. Hinckley',
      'Thomas S. Monson',
      'Russell M. Nelson',
      'President Russell M. Nelson',
      'President Nelson',
      'Ask President Nelson about this policy',
      'President Nelson\u2019s counsel',
      'Dallin H. Oaks',
      'President Dallin H. Oaks',
      'President Oaks',
      'Henry B. Eyring',
      'President Eyring',
      'D. Todd Christofferson',
      'Elder D. Todd Christofferson',
      'President Christofferson',
      'Jeffrey R. Holland',
      'Elder Jeffrey R. Holland',
      'Dieter F. Uchtdorf',
      'Elder Dieter F. Uchtdorf',
      'David A. Bednar',
      'Elder David A. Bednar',
      'Quentin L. Cook',
      'Neil L. Andersen',
      'Ronald A. Rasband',
      'Gary E. Stevenson',
      'Dale G. Renlund',
      'Gerrit W. Gong',
      'Ulisses Soares',
      'Patrick Kearon',
      'Boyd K. Packer',
      'M. Russell Ballard',
      'Oliver Cowdery',
      'Oliver Cowdery\u2019s',
      'Hyrum Smith',
      'Emma Smith',
      'Sidney Rigdon',
      'Martin Harris',
      'David Whitmer',
      'Parley P. Pratt',
      'Orson Pratt',
      'Eliza R. Snow',
      'John the Baptist',
      'King Benjamin',
      'King Benjamin\u2019s counsel',
      'Alma the Younger',
      'Captain Moroni',
      'for Joseph Smith',
      'about Brigham Young',
      'The Missionary Department and Joseph Smith'
    ];
    for (const t of allowed) {
      const r = hc.containsPiiOrPersonName(t);
      assert.equal(r.blocked, false, `False positive (${r.reason}) on: ${t}`);
    }
  });

  it('still blocks local member names, ambiguous titled surnames, Seventies, PII, and mixed cases', () => {
    const blocked = [
      'Brother John Smith',
      'Sister Jane Doe',
      'Bishop Harris',
      'Duane Harris',
      'President Smith',
      'Ask President Smith about this policy',
      'Elder Taylor',
      'Elder Smith',
      'Brother Taylor',
      'Brother John Taylor',
      'Elder John Taylor and Brother Taylor',
      'Sister Emma Smith',
      'Brother Hyrum Smith',
      'Elder Bednar',
      'Elder Holland',
      'Elder Uchtdorf',
      'President Lee',
      'President Cook',
      'Joseph Smith and Sister Jane Doe',
      'President Holland and Sister Jane Doe',
      'President Oaks, Sister Jane Doe',
      'Duane Harris and Joseph Smith',
      'President Nelson met Duane Harris',
      'Joseph Smith interviewed Sarah Johnson',
      'Elder Bednar and Brother Smith',
      'W. Craig Zwick',
      'Can Brother Smith pass the sacrament?',
      'Does Sister Sarah Johnson need a recommend?',
      'Can Bishop Harris approve this?',
      'What should we do for John Smith?',
      'Check Sarah\u2019s baptism record',
      'Should we interview Emily Davis?',
      'Can Michael Laverty stand in the circle?',
      'John Quarterly Report',
      'Email john.doe@example.com about tithing',
      'Call 508-555-1234 for interview',
      'Record 00123456789',
      'Born on 01/15/2010, can he be ordained?',
      'Lives at 123 Main Street'
    ];
    for (const t of blocked) {
      assert.equal(hc.containsPiiOrPersonName(t).blocked, true, `Expected blocked: ${t}`);
    }
  });
});

// ---------- 2. Two-Layer Q&A Cache ----------
describe('Optimization 1: Exact + Semantic Q&A Cache', () => {
  it('serves exact cache hits without calling /api/embed or /api/chat', async () => {
    const miniIdx = makeMiniIndex();
    const miniEmb = makeMiniEmbeddings(miniIdx);
    const db = makeMockDb();
    let embedCalls = 0;
    let chatCalls = 0;
    const logs = [];
    const handler = ha.makeHandler({
      db,
      admin: makeMockAdmin(),
      setCorsHeaders: () => {},
      isAllowedOrigin: () => true,
      getSecrets: () => ({ id: 'id', secret: 'sec' }),
      index: miniIdx,
      siteIndex: { hubs: [] },
      embeddings: miniEmb,
      log: (_, obj) => logs.push(obj),
      fetchImpl: async (url) => {
        if (url.endsWith('/api/embed')) {
          embedCalls++;
          return { status: 200, headers: new Headers(), text: async () => JSON.stringify({ embeddings: [[1, 0, 0, 0]] }) };
        }
        chatCalls++;
        return {
          status: 200, headers: new Headers(),
          text: async () => JSON.stringify({
            message: { content: 'Deacons, teachers, priests, and Melchizedek Priesthood holders may pass the sacrament.\nSource: 18.9.2 Passing the Sacrament' },
            eval_count: 25, done_reason: 'stop'
          })
        };
      }
    });

    const req1 = { method: 'POST', headers: { authorization: 'Bearer tok' }, body: { scope: 'handbook', question: 'Who can pass the sacrament?' } };
    const res1 = makeMockRes();
    await handler(req1, res1);
    assert.equal(res1.statusCode, 200);
    assert.equal(res1.jsonBody.covered, true);
    assert.equal(res1.jsonBody.cached, false);
    assert.equal(embedCalls, 1);
    assert.equal(chatCalls, 1);

    // Second call with case/punctuation variation -> exact hit, ZERO upstream calls!
    const req2 = { method: 'POST', headers: { authorization: 'Bearer tok' }, body: { scope: 'handbook', question: 'who can pass the sacrament' } };
    const res2 = makeMockRes();
    await handler(req2, res2);
    assert.equal(res2.statusCode, 200);
    assert.equal(res2.jsonBody.cached, 'exact');
    assert.equal(res2.jsonBody.answer, res1.jsonBody.answer);
    assert.equal(embedCalls, 1, 'Exact hit must skip /api/embed');
    assert.equal(chatCalls, 1, 'Exact hit must skip /api/chat');
    assert.equal(logs[logs.length - 1].cache, 'exact');
  });

  it('serves semantic cache hits (>= 0.95) and misses (< 0.95)', async () => {
    const miniIdx = makeMiniIndex();
    const miniEmb = makeMiniEmbeddings(miniIdx);
    const db = makeMockDb();
    let chatCalls = 0;
    let nextVec = [1, 0, 0, 0];
    const handler = ha.makeHandler({
      db,
      admin: makeMockAdmin(),
      setCorsHeaders: () => {},
      isAllowedOrigin: () => true,
      getSecrets: () => ({ id: 'id', secret: 'sec' }),
      index: miniIdx,
      siteIndex: { hubs: [] },
      embeddings: miniEmb,
      log: () => {},
      fetchImpl: async (url) => {
        if (url.endsWith('/api/embed')) {
          return { status: 200, headers: new Headers(), text: async () => JSON.stringify({ embeddings: [nextVec] }) };
        }
        chatCalls++;
        return {
          status: 200, headers: new Headers(),
          text: async () => JSON.stringify({
            message: { content: 'Deacons, teachers, priests, and Melchizedek Priesthood holders may pass the sacrament.\nSource: 18.9.2 Passing the Sacrament' },
            eval_count: 20, done_reason: 'stop'
          })
        };
      }
    });

    // Seed cache
    const res1 = makeMockRes();
    await handler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { scope: 'handbook', question: 'Who can pass the sacrament?' } }, res1);
    assert.equal(chatCalls, 1);

    // Paraphrase with cosine ~0.98 -> semantic hit!
    nextVec = [0.98, 0.199, 0, 0];
    const res2 = makeMockRes();
    await handler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { scope: 'handbook', question: 'Which priesthood holders are allowed to pass the sacrament?' } }, res2);
    assert.equal(res2.jsonBody.cached, 'semantic');
    assert.equal(chatCalls, 1, 'Semantic hit must skip /api/chat');

    // Different question with cosine 0.70 -> semantic miss!
    nextVec = [0.7, 0.714, 0, 0];
    const res3 = makeMockRes();
    await handler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { scope: 'handbook', question: 'Who is allowed to perform a baptism?' } }, res3);
    assert.equal(res3.jsonBody.cached, false);
    assert.equal(chatCalls, 2, 'Semantic miss must call /api/chat');
  });

  it('skips cache read and write when question contains PII or person name, or has history', async () => {
    const miniIdx = makeMiniIndex();
    const miniEmb = makeMiniEmbeddings(miniIdx);
    const db = makeMockDb();
    let chatCalls = 0;
    const logs = [];
    const handler = ha.makeHandler({
      db,
      admin: makeMockAdmin(),
      setCorsHeaders: () => {},
      isAllowedOrigin: () => true,
      getSecrets: () => ({ id: 'id', secret: 'sec' }),
      index: miniIdx,
      siteIndex: { hubs: [] },
      embeddings: miniEmb,
      log: (_, obj) => logs.push(obj),
      fetchImpl: async (url) => {
        if (url.endsWith('/api/embed')) {
          return { status: 200, headers: new Headers(), text: async () => JSON.stringify({ embeddings: [[1, 0, 0, 0]] }) };
        }
        chatCalls++;
        return {
          status: 200, headers: new Headers(),
          text: async () => JSON.stringify({
            message: { content: 'Deacons, teachers, priests, and Melchizedek Priesthood holders may pass the sacrament.\nSource: 18.9.2 Passing the Sacrament' },
            eval_count: 20, done_reason: 'stop'
          })
        };
      }
    });

    // Seed normal non-PII entry with vec [1,0,0,0]
    await handler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { scope: 'handbook', question: 'Who can pass the sacrament?' } }, makeMockRes());
    assert.equal(chatCalls, 1);
    const sizeBefore = db._cacheDocs.size;

    // PII question (same vec [1,0,0,0]) must NOT read from or write to cache!
    const resPii = makeMockRes();
    await handler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { scope: 'handbook', question: 'Can Brother Smith pass the sacrament?' } }, resPii);
    assert.equal(resPii.jsonBody.cached, false);
    assert.equal(chatCalls, 2);
    assert.equal(logs[logs.length - 1].cache, 'skip-pii');
    assert.equal(db._cacheDocs.size, sizeBefore, 'PII question must not write to Firestore cache');

    // Follow-up question (has history) must NOT read from or write to cache!
    const resFollow = makeMockRes();
    await handler({
      method: 'POST', headers: { authorization: 'Bearer tok' },
      body: {
        scope: 'handbook',
        question: 'Who can pass the sacrament?',
        history: [{ role: 'user', content: 'Tell me about sacrament meeting.' }, { role: 'assistant', content: 'Sacrament meeting is held weekly.' }]
      }
    }, resFollow);
    assert.equal(resFollow.jsonBody.cached, false);
    assert.equal(chatCalls, 3);
    assert.equal(logs[logs.length - 1].cache, 'skip-followup');
  });

  it('invalidates cache when model, indexBuiltAt, or prompt changes and warm-loads from Firestore', async () => {
    const v1 = hc.computeCacheVersion('gemma4:31b-mlx', '2026-12-08T15:38:00.000Z', ha.SYSTEM_PROMPT);
    const v2 = hc.computeCacheVersion('gemma4:31b-mlx', '2026-12-25T00:00:00.000Z', ha.SYSTEM_PROMPT);
    const v3 = hc.computeCacheVersion('gemma4:12b-mlx', '2026-12-08T15:38:00.000Z', ha.SYSTEM_PROMPT);
    assert.notEqual(v1, v2);
    assert.notEqual(v1, v3);

    const db = makeMockDb();
    const cache1 = hc.createQaCache({ db });
    await cache1.put({
      scope: 'handbook',
      question: 'Who can pass the sacrament?',
      version: v1,
      answer: 'Cached answer from Firestore.',
      sources: [{ section: '18.9.2', title: 'Passing the Sacrament' }],
      qvec: Float32Array.from([1, 0, 0, 0])
    });

    // Cold-start instance warm-loads from Firestore for v1, misses for v2
    const cache2 = hc.createQaCache({ db });
    const hit1 = await cache2.lookupExact('handbook', 'who can pass the sacrament', v1);
    assert.ok(hit1 && hit1.entry.answer === 'Cached answer from Firestore.');
    const hit2 = await cache2.lookupExact('handbook', 'who can pass the sacrament', v2);
    assert.equal(hit2, null, 'Different cacheVersion must not match');
  });
});

// ---------- 1d. 1.4.24: margin-guarded semantic cache lookup (Duane [pt1068u]) ----------
describe('1.4.24: margin-guarded semantic cache lookup', () => {
  const version = 'v-test';
  // Query vector [1, 0]; a cached vector [c, sqrt(1 - c^2)] has cosine c with it.
  const query = Float32Array.from([1, 0]);
  const vecFor = (c) => Float32Array.from([c, Math.sqrt(1 - c * c)]);
  async function cacheWith(scores) {
    const cache = hc.createQaCache({});
    let i = 0;
    for (const c of scores) {
      await cache.put({ scope: 'handbook', question: 'Cached question ' + (i++) + '?', version, answer: 'Answer for cosine ' + c + '.', sources: [], qvec: vecFor(c) });
    }
    return cache;
  }

  it('exports the margin constants and keeps the 0.95 direct threshold', () => {
    assert.equal(hc.SEMANTIC_CACHE_THRESHOLD, 0.95);
    assert.equal(hc.SEMANTIC_MARGIN_THRESHOLD, 0.83);
    assert.equal(hc.SEMANTIC_MIN_MARGIN, 0.10);
  });

  it('hits when best is 0.834 and runner-up is 0.703 (margin 0.131 >= 0.10)', async () => {
    const cache = await cacheWith([0.834, 0.703, 0.55]);
    const hit = await cache.lookupSemantic('handbook', query, version);
    assert.ok(hit, 'Expected a margin-guarded semantic hit');
    assert.equal(hit.hit, 'semantic');
    assert.ok(Math.abs(hit.similarity - 0.834) < 1e-5, 'similarity ' + hit.similarity);
    assert.ok(Math.abs(hit.margin - 0.131) < 1e-5, 'margin ' + hit.margin);
    assert.equal(hit.entry.answer, 'Answer for cosine 0.834.');
  });

  it('misses when best is 0.86 and runner-up is 0.80 (margin 0.06 < 0.10)', async () => {
    const cache = await cacheWith([0.86, 0.80]);
    assert.equal(await cache.lookupSemantic('handbook', query, version), null);
  });

  it('misses when best is 0.82, below the 0.83 floor, even with a wide margin', async () => {
    const cache = await cacheWith([0.82, 0.50]);
    assert.equal(await cache.lookupSemantic('handbook', query, version), null);
  });

  it('single cached entry: 0.86 misses, 0.96 hits', async () => {
    const low = await cacheWith([0.86]);
    assert.equal(await low.lookupSemantic('handbook', query, version), null, 'Single entry below 0.95 must miss');
    const high = await cacheWith([0.96]);
    const hit = await high.lookupSemantic('handbook', query, version);
    assert.ok(hit, 'Single entry at 0.96 must hit');
    assert.ok(Math.abs(hit.similarity - 0.96) < 1e-5);
    assert.equal(hit.margin, null);
  });

  it('still hits at >= 0.95 even when the runner-up is close', async () => {
    const cache = await cacheWith([0.97, 0.965]);
    const hit = await cache.lookupSemantic('handbook', query, version);
    assert.ok(hit);
    assert.equal(hit.entry.answer, 'Answer for cosine 0.97.');
  });

  it('ignores entries from another scope or cache version when counting candidates', async () => {
    const cache = await cacheWith([0.86]);
    await cache.put({ scope: 'site', question: 'Other scope?', version, answer: 'Site answer.', sources: [], qvec: vecFor(0.2) });
    await cache.put({ scope: 'handbook', question: 'Other version?', version: 'v-other', answer: 'Other version answer.', sources: [], qvec: vecFor(0.2) });
    assert.equal(await cache.lookupSemantic('handbook', query, version), null, 'Only one handbook candidate for this version, so 0.86 must miss');
  });
});

// ---------- 3. End-to-End SSE Streaming ----------
describe('Optimization 2: End-to-end SSE streaming', () => {
  it('streams delta tokens and final shaped done event while holding back trailing Source line', async () => {
    const db = makeMockDb();
    let seenChatBody = null;
    const handler = ha.makeHandler({
      db,
      admin: makeMockAdmin(),
      setCorsHeaders: () => {},
      isAllowedOrigin: () => true,
      getSecrets: () => ({ id: 'id', secret: 'sec' }),
      index: rawIndex,
      siteIndex: { hubs: [] },
      embeddings: false,
      log: () => {},
      fetchImpl: async (url, init) => {
        seenChatBody = JSON.parse(init.body);
        const ndjson = [
          JSON.stringify({ message: { content: 'Deacons, teachers, ' }, done: false }),
          JSON.stringify({ message: { content: 'and priests may pass the sacrament.' }, done: false }),
          JSON.stringify({ message: { content: '\nSource: 18.9.2 Passing the Sacrament' }, done: false }),
          JSON.stringify({ message: { content: '' }, done: true, eval_count: 18, done_reason: 'stop' })
        ];
        return { status: 200, headers: new Headers({ 'content-type': 'application/x-ndjson' }), body: makeNdjsonStream(ndjson) };
      }
    });

    const res = makeMockRes();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer tok' },
      body: { scope: 'handbook', question: 'Who can pass the sacrament?', stream: true }
    }, res);

    assert.equal(seenChatBody.stream, true);
    assert.equal(res.headers['content-type'], 'text/event-stream; charset=utf-8');
    const rawSse = res.chunks.join('');
    const frames = rawSse.split('\n\n').filter(Boolean);
    const deltas = frames.filter(f => f.startsWith('event: delta')).map(f => JSON.parse(f.split('data: ')[1]).token);
    const doneFrame = frames.find(f => f.startsWith('event: done'));
    assert.ok(deltas.length >= 2, 'Expected multiple delta events');
    assert.equal(deltas.join('').includes('Source:'), false, 'Trailing Source: line should be held back from delta stream');
    assert.ok(doneFrame, 'Expected final done event');
    const doneData = JSON.parse(doneFrame.split('data: ')[1]);
    assert.equal(doneData.ok, true);
    assert.equal(doneData.covered, true);
    assert.equal(doneData.sources[0].section, '18.9.2');

    // Second streaming request for the exact same question -> instant SSE done from cache!
    const resCached = makeMockRes();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer tok' },
      body: { scope: 'handbook', question: 'Who can pass the sacrament?', stream: true }
    }, resCached);
    const cachedFrames = resCached.chunks.join('').split('\n\n').filter(Boolean);
    assert.equal(cachedFrames.length, 1);
    const cachedDone = JSON.parse(cachedFrames[0].split('data: ')[1]);
    assert.equal(cachedDone.cached, 'exact');
  });

  it('parses SSE frames in BW_Bish/public/js/horus.js parseSseFrame', async () => {
    const horusSrc = fs.readFileSync(path.resolve(__dirname, '../../BW_Bish/public/js/horus.js'), 'utf8');
    const fnMatch = horusSrc.match(/export function parseSseFrame\(rawFrame\)\s*\{[\s\S]*?\n\}/);
    assert.ok(fnMatch, 'parseSseFrame export must exist in horus.js');
    const parseSseFrame = new Function('return ' + fnMatch[0].replace('export ', ''))();
    const mod = { parseSseFrame };
    const d = mod.parseSseFrame('event: delta\ndata: {"token":"Hello "}');
    assert.deepEqual(d, { event: 'delta', data: { token: 'Hello ' } });
    const done = mod.parseSseFrame('event: done\ndata: {"ok":true,"covered":true,"answer":"Hi"}');
    assert.equal(done.event, 'done');
    assert.equal(done.data.answer, 'Hi');
    assert.equal(mod.parseSseFrame(''), null);
  });
});

// ---------- 4. Dynamic num_ctx + Embedding Short-Circuit ----------
describe('Optimization 3: Dynamic num_ctx sizing & direct-section embedding short-circuit', () => {
  it('picks stepped num_ctx buckets based on prompt size', () => {
    assert.equal(ha.computeNumCtx([{ role: 'user', content: 'a'.repeat(4000) }], 800, 16384), 4096);
    assert.equal(ha.computeNumCtx([{ role: 'user', content: 'a'.repeat(16000) }], 800, 16384), 8192);
    assert.equal(ha.computeNumCtx([{ role: 'user', content: 'a'.repeat(28000) }], 800, 16384), 12288);
    assert.equal(ha.computeNumCtx([{ role: 'user', content: 'a'.repeat(45000) }], 800, 16384), 16384);
    assert.equal(ha.computeNumCtx([{ role: 'user', content: 'a'.repeat(2000) }], 300, 6144, ha.SITE_CTX_BUCKETS), 2048);
  });

  it('skips /api/embed on direct section-number queries and sends dynamic num_ctx to /api/chat', async () => {
    const miniIdx = makeMiniIndex();
    const miniEmb = makeMiniEmbeddings(miniIdx);
    const db = makeMockDb();
    let embedCalls = 0;
    let seenNumCtx = 0;
    const logs = [];
    const handler = ha.makeHandler({
      db,
      admin: makeMockAdmin(),
      setCorsHeaders: () => {},
      isAllowedOrigin: () => true,
      getSecrets: () => ({ id: 'id', secret: 'sec' }),
      index: miniIdx,
      siteIndex: { hubs: [] },
      embeddings: miniEmb,
      log: (_, obj) => logs.push(obj),
      fetchImpl: async (url, init) => {
        if (url.endsWith('/api/embed')) {
          embedCalls++;
          return { status: 200, headers: new Headers(), text: async () => JSON.stringify({ embeddings: [[0, 1, 0, 0]] }) };
        }
        seenNumCtx = JSON.parse(init.body).options.num_ctx;
        return {
          status: 200, headers: new Headers(),
          text: async () => JSON.stringify({
            message: { content: 'A baptism is performed by a priest or a Melchizedek Priesthood holder.\nSource: 18.7.3 Who Performs the Ordinance of Baptism' },
            eval_count: 15, done_reason: 'stop'
          })
        };
      }
    });

    const res = makeMockRes();
    await handler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { scope: 'handbook', question: 'What does 18.7.3 say?' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.jsonBody.covered, true);
    assert.equal(embedCalls, 0, 'Direct section lookup must skip /api/embed');
    assert.equal(logs[logs.length - 1].hybrid, 'direct-skip');
    assert.equal(seenNumCtx, 4096, 'Small direct-section prompt should use num_ctx 4096, not 16384');
  });

  it('causes ZERO embedding short-circuits on the 36-question eval set (zero citation regressions)', () => {
    for (const item of evalData.items) {
      assert.equal(ha.shouldSkipEmbedding(realIndex, item.question, []), false, `Unexpected skip on ${item.id}`);
    }
    assert.equal(ha.shouldSkipEmbedding(realIndex, 'What does 38.6.23 say?', []), true);
    assert.equal(ha.shouldSkipEmbedding(realIndex, 'What does 38.6.23 say?', [{ role: 'user', content: 'prev' }]), false);
  });
});
// ---------- 5. 1.4.22: Streaming disconnect listener ----------
describe('1.4.22: streaming disconnect listener uses res close, not req close', () => {
  const { EventEmitter } = require('node:events');
  function makeStreamHandler(fetchImpl, logs = []) {
    return ha.makeHandler({
      db: makeMockDb(),
      admin: makeMockAdmin(),
      setCorsHeaders: () => {},
      isAllowedOrigin: () => true,
      getSecrets: () => ({ id: 'id', secret: 'sec' }),
      index: rawIndex,
      siteIndex: { hubs: [] },
      embeddings: false,
      log: (_, obj) => logs.push(obj),
      fetchImpl
    });
  }
  const ndjsonFetch = async () => ({
    status: 200, headers: new Headers({ 'content-type': 'application/x-ndjson' }),
    body: makeNdjsonStream([
      JSON.stringify({ message: { content: 'Deacons, teachers, ' }, done: false }),
      JSON.stringify({ message: { content: 'and priests may pass the sacrament.' }, done: false }),
      JSON.stringify({ message: { content: '\nSource: 18.9.2 Passing the Sacrament' }, done: false }),
      JSON.stringify({ message: { content: '' }, done: true, eval_count: 18, done_reason: 'stop' })
    ])
  });

  it('does not abort streaming when req emits close right after the handler starts (Node 22 POST body finished)', { timeout: 5000 }, async () => {
    const logs = [];
    let seenSignal = null;
    const handler = makeStreamHandler(async (url, init) => { seenSignal = init.signal; return ndjsonFetch(); }, logs);
    const req = Object.assign(new EventEmitter(), {
      method: 'POST', headers: { authorization: 'Bearer tok' },
      body: { scope: 'handbook', question: 'Who can pass the sacrament?', stream: true }
    });
    const res = makeMockRes();
    const pending = handler(req, res);
    req.emit('close'); // Node 22 fires this once the POST body has been read
    await pending;
    const frames = res.chunks.join('').split('\n\n').filter(Boolean);
    const deltas = frames.filter(f => f.startsWith('event: delta'));
    const doneFrame = frames.find(f => f.startsWith('event: done'));
    assert.ok(deltas.length >= 1, 'Expected delta SSE events after req close');
    assert.ok(doneFrame, 'Expected final done SSE event after req close');
    assert.equal(seenSignal ? seenSignal.aborted : false, false, 'req close must not abort the upstream call');
    assert.equal(res.writableEnded, true, 'Streaming response must be ended');
    assert.notEqual(logs[logs.length - 1].outcome, 'client-abort');
  });

  it('aborts the upstream signal and ends the response when res emits close before the response ends', { timeout: 5000 }, async () => {
    const logs = [];
    let seenSignal = null;
    let markStarted;
    const started = new Promise((resolve) => { markStarted = resolve; });
    const handler = makeStreamHandler(async (url, init) => {
      seenSignal = init.signal;
      markStarted();
      return new Promise((resolve, reject) => {
        const fail = () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); };
        if (init.signal && init.signal.aborted) return fail();
        if (init.signal) init.signal.addEventListener('abort', fail, { once: true });
      });
    }, logs);
    const resEmitter = new EventEmitter();
    const res = makeMockRes();
    res.on = resEmitter.on.bind(resEmitter);
    const pending = handler({
      method: 'POST', headers: { authorization: 'Bearer tok' },
      body: { scope: 'handbook', question: 'Who can pass the sacrament?', stream: true }
    }, res);
    await started;
    assert.equal(res.writableEnded, false);
    resEmitter.emit('close'); // real client disconnect while the answer is still generating
    await pending;
    assert.ok(seenSignal, 'Upstream chat call should have started');
    assert.equal(seenSignal.aborted, true, 'res close before end must abort the upstream signal');
    assert.equal(res.writableEnded, true, 'Aborted streaming response must still be ended');
    assert.equal(logs[logs.length - 1].outcome, 'client-abort');
  });
});
