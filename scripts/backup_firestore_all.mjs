#!/usr/bin/env node
/**
 * 一键全仓巡检与无损备份脚本（Firestore 多文档分仓架构 v2.36.0+）
 *
 * 用法：
 *   node scripts/backup_firestore_all.mjs                # 仅巡检各分片精确体积并打印报表
 *   node scripts/backup_firestore_all.mjs --out /path/to/backup.json  # 巡检并导出完整 JSON 备份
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

if (!apiKey) {
  console.error('Failed to extract apiKey from frontend/src/firebase.ts');
  process.exit(1);
}

const BASE = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/leon_greek_coach`;

function firestoreValSize(v) {
  if (!v || typeof v !== 'object') return 0;
  if ('nullValue' in v || 'booleanValue' in v) return 1;
  if ('integerValue' in v || 'doubleValue' in v || 'timestampValue' in v) return 8;
  if ('stringValue' in v) return Buffer.byteLength(v.stringValue, 'utf8') + 1;
  if ('bytesValue' in v) return Buffer.byteLength(v.bytesValue, 'base64');
  if ('arrayValue' in v) {
    return (v.arrayValue.values || []).reduce((s, it) => s + firestoreValSize(it), 0);
  }
  if ('mapValue' in v) {
    const fields = v.mapValue.fields || {};
    return Object.entries(fields).reduce(
      (s, [k, fv]) => s + Buffer.byteLength(k, 'utf8') + 1 + firestoreValSize(fv),
      0
    );
  }
  return 0;
}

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
    for (const [k, fv] of Object.entries(v.mapValue.fields || {})) {
      out[k] = fromFsVal(fv);
    }
    return out;
  }
  return null;
}

function exactDocBytes(docId, rawDoc) {
  const nameBytes = Buffer.byteLength('leon_greek_coach', 'utf8') + 1 + Buffer.byteLength(docId, 'utf8') + 1 + 16;
  const fieldsBytes = Object.entries(rawDoc.fields || {}).reduce(
    (s, [k, fv]) => s + Buffer.byteLength(k, 'utf8') + 1 + firestoreValSize(fv),
    0
  );
  return nameBytes + 32 + fieldsBytes;
}

async function fetchDoc(docId) {
  const url = `${BASE}/${encodeURIComponent(docId)}?key=${encodeURIComponent(apiKey)}`;
  const raw = execFileSync('curl', ['-sS', '-w', '\n%{http_code}', url], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  const lastNl = raw.lastIndexOf('\n');
  const body = raw.slice(0, lastNl);
  const status = Number(raw.slice(lastNl + 1).trim());
  if (status === 404) return null;
  if (status < 200 || status >= 300) throw new Error(`HTTP ${status} reading ${docId}: ${body.slice(0, 200)}`);
  return JSON.parse(body);
}

const outIdx = process.argv.indexOf('--out');
const outPath = outIdx >= 0 ? process.argv[outIdx + 1] : null;

const mainRaw = await fetchDoc('shared_state');
if (!mainRaw) {
  console.error('shared_state not found!');
  process.exit(1);
}
const mainPlain = fromFsVal({ mapValue: { fields: mainRaw.fields || {} } });
const mf = mainPlain.shard_manifest || {};

const shardIds = Array.from(
  new Set([
    'shared_state',
    ...(mf.vocabShards || ['vocab_bank_0']),
    ...(mf.circledShards || ['textbook_notes_0']),
    'textbook_notes_srs',
    'ai_cache_current',
    'answer_log_mistakes',
    ...(mf.activeAnswerMonths || []).map((m) => `answer_log_${m}`),
    'model_gym_state',
    'model_gym_mastery',
    ...(mf.activeMissionMonths || []).map((m) => `missions_${m}`),
    'user_feedback_0',
  ])
);

const allPlain = {};
let grandTotal = 0;
console.log('=== Leon Greek Coach · Firestore 全分仓容量巡检 ===');
for (const docId of shardIds) {
  const raw = docId === 'shared_state' ? mainRaw : await fetchDoc(docId);
  if (!raw) {
    console.log(`  ${docId.padEnd(24)} : (not created yet)`);
    continue;
  }
  const bytes = exactDocBytes(docId, raw);
  grandTotal += bytes;
  const pct = ((bytes / 1048576) * 100).toFixed(2);
  allPlain[docId] = fromFsVal({ mapValue: { fields: raw.fields || {} } });
  console.log(`  ${docId.padEnd(24)} : ${String(bytes).padStart(9)} B / 1,048,576 B (${pct.padStart(6)}%)`);
}
console.log(`=== 全部 ${Object.keys(allPlain).length} 个分片总占用：${(grandTotal / 1024).toFixed(1)} KB / 1,048,576 KB (免费 1 GB 额度的 ${(grandTotal / (1024 * 1024 * 1024) * 100).toFixed(4)}%) ===`);

if (outPath) {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(
    path.resolve(outPath),
    JSON.stringify({ exportedAt: new Date().toISOString(), docs: allPlain }, null, 2)
  );
  console.log(`Full multi-shard backup written to: ${path.resolve(outPath)}`);
}
