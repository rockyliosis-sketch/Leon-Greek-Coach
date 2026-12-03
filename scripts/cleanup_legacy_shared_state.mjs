#!/usr/bin/env node
/**
 * 过渡期结束清理脚本：
 * 确认孩子 iPad 与电脑均已升级到 v2.36.0+ 分仓版后，运行本脚本卸除 shared_state 中的旧版冗余副本字段
 * （custom_vocab、answer_log、user_feedback、vocab_srs、textbook_preferences.aiAssistCache / circledWordsByBookPage），
 * 将 shared_state 主文档由 ~600 KB 瘦身至 ~35 KB（仅占 1 MiB 的 3%）。
 *
 * 默认 dry-run 只核对不修改；确认无误后传入 --apply 执行。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const { initializeApp } = require(path.join(repoRoot, 'frontend/node_modules/firebase/app'));
const { getFirestore, doc, getDoc, updateDoc, deleteField } = require(
  path.join(repoRoot, 'frontend/node_modules/firebase/firestore')
);

const firebaseTs = fs.readFileSync(path.join(repoRoot, 'frontend/src/firebase.ts'), 'utf8');
const cfg = {
  apiKey: firebaseTs.match(/apiKey:\s*"([^"]+)"/)[1],
  authDomain: firebaseTs.match(/authDomain:\s*"([^"]+)"/)[1],
  projectId: firebaseTs.match(/projectId:\s*"([^"]+)"/)[1],
};
const app = initializeApp(cfg);
const db = getFirestore(app);
const apply = process.argv.includes('--apply');

const mainRef = doc(db, 'leon_greek_coach', 'shared_state');
const mainSnap = await getDoc(mainRef);
if (!mainSnap.exists()) throw new Error('shared_state missing');
const mainData = mainSnap.data();
const mf = mainData.shard_manifest;
if (!mf || mf.version < 2) {
  throw new Error('shard_manifest v2 not found on shared_state — refusing to clean legacy fields!');
}

// Verify vocab_bank_* has >= as many words as legacy shared_state.custom_vocab
let shardedVocabCount = 0;
for (const sid of mf.vocabShards || []) {
  const s = await getDoc(doc(db, 'leon_greek_coach', sid));
  if (s.exists() && Array.isArray(s.data().words)) {
    shardedVocabCount += s.data().words.length;
  }
}
const legacyVocabCount = Array.isArray(mainData.custom_vocab) ? mainData.custom_vocab.length : 0;

let shardedCircledCount = 0;
for (const sid of mf.circledShards || []) {
  const s = await getDoc(doc(db, 'leon_greek_coach', sid));
  if (s.exists() && s.data().circledWordsByBookPage) {
    shardedCircledCount += Object.keys(s.data().circledWordsByBookPage).length;
  }
}
const legacyCircledCount = Object.keys(mainData.textbook_preferences?.circledWordsByBookPage || {}).length;

console.log(`Safety verification: shardedVocab=${shardedVocabCount} (legacy=${legacyVocabCount}), shardedCircledPages=${shardedCircledCount} (legacy=${legacyCircledCount})`);
if (shardedVocabCount < legacyVocabCount || shardedCircledCount < legacyCircledCount) {
  throw new Error('Aborting: sharded docs have fewer items than legacy shadow! Re-run migration first.');
}

if (!apply) {
  console.log('[DRY RUN] Verification passed. Re-run with --apply once iPad & MacBook are confirmed on v2.36.0+.');
  process.exit(0);
}

await updateDoc(mainRef, {
  custom_vocab: deleteField(),
  answer_log: deleteField(),
  user_feedback: deleteField(),
  vocab_srs: deleteField(),
  'textbook_preferences.aiAssistCache': deleteField(),
  'textbook_preferences.circledWordsByBookPage': deleteField(),
});
console.log('Legacy shadow fields removed cleanly from shared_state!');
process.exit(0);
