#!/usr/bin/env node
/**
 * 云端词库大扫除 & 死队列清理脚本（支持 --dry-run / --apply）
 *
 * 1. vocab_bank_0:
 *    - 清除确认的 6 条脏词条（ΟΕΔΒ、ΕΣΠΑ、τις λέξεις ότι δεν ξέρω、χαζρύουμε、οχήματα στον συγκεκριμένο x2）
 *    - 合并按希腊语小写/去重音归一后的重复词（保留来源优先级高/更早的条目，不丢失唯一词）
 * 2. model_gym_mastery:
 *    - 清理 practiceBackflowItems 中永远不会被 /practice 消费的数学题（仅保留 glossa / istoria）
 *    - 清理 recentOverflowQueue 中已废弃的旧版 frontier_probe 积压（保留当前 g3_graduation / g4_frontier）
 * 3. user_feedback_0:
 *    - 将 12 月已核查原题无误且学生未作答误触的 4 条 pending 报错标为 rejected
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const firebaseTs = fs.readFileSync(path.join(repoRoot, 'frontend/src/firebase.ts'), 'utf8');
const apiKey = firebaseTs.match(/apiKey:\s*"([^"]+)"/)?.[1];
const projectId = firebaseTs.match(/projectId:\s*"([^"]+)"/)?.[1] || 'leon-greek-coach';
const BASE = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/leon_greek_coach`;

const APPLY = process.argv.includes('--apply');

function fromFsVal(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFsVal);
  if ('mapValue' in v) {
    const out = {};
    for (const [k, fv] of Object.entries(v.mapValue.fields || {})) out[k] = fromFsVal(fv);
    return out;
  }
  return null;
}

function toFsVal(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) {
    return { arrayValue: { values: v.filter((x) => x !== undefined).map(toFsVal) } };
  }
  if (typeof v === 'object') {
    const fields = {};
    for (const [k, fv] of Object.entries(v)) {
      if (fv !== undefined) fields[k] = toFsVal(fv);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

function fetchDoc(docId) {
  const url = `${BASE}/${encodeURIComponent(docId)}?key=${encodeURIComponent(apiKey)}`;
  const raw = execFileSync('curl', ['-sS', '-w', '\n%{http_code}', url], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  const idx = raw.lastIndexOf('\n');
  const status = Number(raw.slice(idx + 1).trim());
  const body = raw.slice(0, idx);
  if (status < 200 || status >= 300) throw new Error(`GET ${docId} HTTP ${status}: ${body.slice(0, 200)}`);
  return fromFsVal({ mapValue: { fields: JSON.parse(body).fields || {} } });
}

function patchDoc(docId, plainObj) {
  const fields = {};
  for (const [k, v] of Object.entries(plainObj)) {
    if (v !== undefined) fields[k] = toFsVal(v);
  }
  const mask = Object.keys(fields).map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
  const url = `${BASE}/${encodeURIComponent(docId)}?${mask}&key=${encodeURIComponent(apiKey)}`;
  // 数据库改成登录后才能写以后，维护脚本用本机 gcloud 管理员身份写入；凭证走标准输入，不出现在命令行里
  const token = execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8' }).trim();
  const tmpFile = path.join('/tmp', `fs_patch_${docId}_${Date.now()}.json`);
  fs.writeFileSync(tmpFile, JSON.stringify({ fields }));
  try {
    const raw = execFileSync('curl', [
      '-sS', '-X', 'PATCH',
      '-H', 'Content-Type: application/json',
      '-H', '@-',
      '--data-binary', `@${tmpFile}`,
      '-w', '\n%{http_code}',
      url,
    ], { input: `Authorization: Bearer ${token}\n`, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const idx = raw.lastIndexOf('\n');
    const status = Number(raw.slice(idx + 1).trim());
    const body = raw.slice(0, idx);
    if (status < 200 || status >= 300) throw new Error(`PATCH ${docId} HTTP ${status}: ${body.slice(0, 300)}`);
  } finally {
    fs.unlinkSync(tmpFile);
  }
}

function normGreek(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .replace(/[.,!?;:«»"'()[\]{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const GARBAGE_IDS = new Set([90286, 90315, 90684, 90935, 91005, 91022]);
const GARBAGE_NORMS = new Set([
  normGreek('ΟΕΔΒ'),
  normGreek('ΕΣΠΑ'),
  normGreek('τις λέξεις ότι δεν ξέρω'),
  normGreek('χαζρύουμε'),
  normGreek('οχήματα στον συγκεκριμένο'),
]);

const SOURCE_PRIORITY = {
  '笔记': 3,
  '历史故事词汇': 2,
  '今日生词笔记': 1,
};

const nowIso = new Date().toISOString();

// 1. vocab_bank_0
const vbDoc = fetchDoc('vocab_bank_0');
const origWords = vbDoc.words || [];
const removedGarbage = [];
const keptMap = new Map();
const dedupedList = [];
let dupMerged = 0;

for (const w of origWords) {
  const g = String(w?.word_greek || '').trim();
  const key = normGreek(g);
  if (!g || GARBAGE_IDS.has(Number(w?.id)) || GARBAGE_NORMS.has(key)) {
    removedGarbage.push({ id: w?.id, greek: g, zh: w?.word_chinese });
    continue;
  }
  const existingIdx = keptMap.get(key);
  if (existingIdx === undefined) {
    keptMap.set(key, dedupedList.length);
    dedupedList.push(w);
  } else {
    dupMerged++;
    const prev = dedupedList[existingIdx];
    const prevPri = SOURCE_PRIORITY[prev?.book_id] || 0;
    const curPri = SOURCE_PRIORITY[w?.book_id] || 0;
    // Keep higher priority source (or earlier entry if equal), preserving non-empty example/chinese
    if (curPri > prevPri) {
      dedupedList[existingIdx] = {
        ...w,
        word_chinese: w.word_chinese || prev.word_chinese,
        example_greek: w.example_greek || prev.example_greek || '',
        example_chinese: w.example_chinese || prev.example_chinese || '',
      };
    } else {
      dedupedList[existingIdx] = {
        ...prev,
        word_chinese: prev.word_chinese || w.word_chinese,
        example_greek: prev.example_greek || w.example_greek || '',
        example_chinese: prev.example_chinese || w.example_chinese || '',
      };
    }
  }
}

console.log(`[vocab_bank_0] ${origWords.length} -> ${dedupedList.length} (removed garbage: ${removedGarbage.length}, merged dups: ${dupMerged})`);
for (const rg of removedGarbage) console.log('  - garbage:', rg);

// 2. model_gym_mastery
const mgmDoc = fetchDoc('model_gym_mastery');
const st = mgmDoc.state || {};
const origBf = st.practiceBackflowItems || [];
const cleanBf = origBf.filter((x) => x && (x.subject === 'glossa' || x.subject === 'istoria'));
const origOv = st.recentOverflowQueue || [];
const cleanOv = origOv.filter((x) => x && x.sourceKind !== 'frontier_probe');
console.log(`[model_gym_mastery] practiceBackflowItems: ${origBf.length} -> ${cleanBf.length} (removed ${origBf.length - cleanBf.length} dead math/other items)`);
console.log(`[model_gym_mastery] recentOverflowQueue: ${origOv.length} -> ${cleanOv.length} (removed ${origOv.length - cleanOv.length} legacy frontier_probe items)`);

// 3. user_feedback_0
const ufDoc = fetchDoc('user_feedback_0');
const origUf = ufDoc.user_feedback || [];
const VERIFIED_VALID_FB_IDS = new Set([
  'fb_mastery_1796487221624',
  'fb_mastery_1796580045331',
  'fb_mastery_1796733055974',
  'fb_mastery_1797269023664',
]);
let fbResolved = 0;
const cleanUf = origUf.map((f) => {
  if (f && f.status === 'pending' && VERIFIED_VALID_FB_IDS.has(f.id)) {
    fbResolved++;
    return {
      ...f,
      status: 'rejected',
      resolvedAt: nowIso,
      adminNote: '已核查原题与答案完全正确，属未作答时误触报错。',
    };
  }
  return f;
});
console.log(`[user_feedback_0] resolved ${fbResolved} verified-valid pending Dec feedbacks`);

if (!APPLY) {
  console.log('\nDRY-RUN ONLY. Re-run with --apply to write changes to Firestore.');
  process.exit(0);
}

patchDoc('vocab_bank_0', { words: dedupedList, updatedAt: nowIso });
console.log('✓ Patched vocab_bank_0');

patchDoc('model_gym_mastery', {
  state: {
    ...st,
    practiceBackflowItems: cleanBf,
    recentOverflowQueue: cleanOv,
    updatedAt: nowIso,
  },
  updatedAt: nowIso,
});
console.log('✓ Patched model_gym_mastery');

if (fbResolved > 0) {
  patchDoc('user_feedback_0', { user_feedback: cleanUf, updatedAt: nowIso });
  console.log('✓ Patched user_feedback_0');
}
console.log('\nALL CLOUD HYGIENE PATCHES APPLIED SUCCESSFULLY.');
