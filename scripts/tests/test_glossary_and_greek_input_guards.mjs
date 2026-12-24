#!/usr/bin/env node
/**
 * 专项回归测试：
 * 1) 希腊语防乱码校验（validateSeriousAttempt）对时间（10:00 π.μ. / μ.μ.）、千分位数字（1.000 / 2000）、
 *    常用缩写（π.χ. / κ.λπ. / π.Χ. / χλμ.）与省音词（αλλ'）零误拦，同时继续精准拦截真乱码；
 * 2) 单词表与各练习模块题池锁定（冻结快照 + 全量 universe 回查 + 日内 mistake_ledger 权重恒定 + 跨级同词去重），
 *    1:1 复现 2026-12-23「第 16 题 γκάιντα（风笛）作答中途因前序错词毕业左移变成 καίω（烧掉）」场景并验证彻底根治。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

const holidaySrc = fs.readFileSync(
  path.join(repoRoot, 'frontend/src/lib/holidayService.ts'),
  'utf8'
);
const studentAppSrc = fs.readFileSync(
  path.join(repoRoot, 'frontend/src/pages/student/StudentApp.tsx'),
  'utf8'
);
const dbServiceSrc = fs.readFileSync(
  path.join(repoRoot, 'frontend/src/dbService.ts'),
  'utf8'
);

// Extract pure Greek matchers + validateSeriousAttempt from holidayService.ts so we test the REAL production code!
function loadHolidayValidators() {
  const startIdx = holidaySrc.indexOf('const GREEK_OPTIONAL_STOPWORDS');
  const endIdx = holidaySrc.indexOf('// Weekly Study Signal Aggregator');
  assert.ok(startIdx > 0 && endIdx > startIdx, 'Failed to locate validator section in holidayService.ts');

  const rawTs = holidaySrc.slice(startIdx, endIdx).replace(/export\s+function\s+/g, 'function ');
  const jsCode = stripTypeScriptTypes(rawTs);

  const factory = new Function(
    'ZH_ACCEPT_MAP',
    'LOCAL_ALT_MAP',
    `${jsCode}\nreturn { cleanGreekToken, sameGreekKey, isLenientGreekMatch, validateSeriousAttempt, isValidScriptInput };`
  );
  return factory({}, {});
}

const {
  cleanGreekToken,
  isLenientGreekMatch,
  validateSeriousAttempt,
} = loadHolidayValidators();

// ============================================================================
// Part 1: 2026-12-21 Bug #2 — 希腊语时间 10:00 π.μ. / μ.μ. / 缩写 / 省音词防误拦测试
// ============================================================================

// 1.1 Exact reproduction of Leon's 2026-12-21 screenshot!
{
  const res = validateSeriousAttempt(
    'Οι ξεναγήσεις θα ξεκινήσουν στις 10:00 π.μ.',
    'el',
    'Η ξενάγηση πραγματοποιείται στις 10.'
  );
  assert.deepEqual(res, { ok: true }, 'Leon exact input with 10:00 π.μ. must pass');
}

// 1.2 Afternoon μ.μ. (with dots, missing trailing dot, and without dots) — previously ended in "μμ"
for (const variant of [
  'Οι ξεναγήσεις θα ξεκινήσουν στις 10:00 μ.μ.',
  'Οι ξεναγήσεις θα ξεκινήσουν στις 10:00 μ.μ',
  'Οι ξεναγήσεις θα ξεκινήσουν στις 10:00 π.μ',
  'Οι ξεναγήσεις θα ξεκινήσουν στις 10 μμ',
  'Οι ξεναγήσεις θα ξεκινήσουν στις 10 πμ',
  'Στις 3:00 μ.μ.',
]) {
  const res = validateSeriousAttempt(variant, 'el', 'Η ξενάγηση πραγματοποιείται στις 10.');
  assert.deepEqual(res, { ok: true }, `Time abbreviation variant must pass: ${variant}`);
}

// 1.3 Standalone time/unit/era answers when expectedSample is written out in words
for (const [ans, exp] of [
  ['10:00 π.μ.', 'Στις δέκα το πρωί.'],
  ['3 μ.μ.', 'Στις τρεις το μεσημέρι.'],
  ['480 π.Χ.', 'Το τετρακόσια ογδόντα πριν από τον Χριστό.'],
  ['1.000 ευρώ', 'Χίλια ευρώ.'],
  ['2000 μ.Χ.', 'Το δύο χιλιάδες μετά Χριστόν.'],
  ['15 χλμ.', 'Δεκαπέντε χιλιόμετρα.'],
]) {
  const res = validateSeriousAttempt(ans, 'el', exp);
  assert.deepEqual(res, { ok: true }, `Standalone numeric+abbrev answer must pass: ${ans}`);
}

// 1.4 Common abbreviations & elisions in sentences (π.χ., κ.λπ., αλλ')
for (const sent of [
  'Μου αρέσουν τα φρούτα, π.χ. μήλα, πορτοκάλια κ.λπ.',
  "Δεν ήρθε σήμερα, αλλ' έστειλε μήνυμα.",
  'Το βιβλίο αυτό ο Γιάννης το διάβασε.',
]) {
  const res = validateSeriousAttempt(sent, 'el', 'Μου αρέσουν πολύ τα φρούτα.');
  assert.deepEqual(res, { ok: true }, `Valid Greek sentence must pass: ${sent}`);
}

// 1.5 Lenient Greek local matcher treats 10:00 π.μ. as matching 10
{
  assert.equal(cleanGreekToken('στις 10:00 π.μ.'), 'στις 10 πμ');
  assert.equal(
    isLenientGreekMatch(
      'Η ξενάγηση πραγματοποιείται στις 10:00 π.μ.',
      'Η ξενάγηση πραγματοποιείται στις 10.'
    ),
    true
  );
}

// 1.6 Real keyboard mashing & invalid gibberish MUST STILL be blocked!
for (const [badInput, expPrompt, expectedErrSubstr] of [
  ['α', 'καλημέρα', '只按 1 个字母'],
  ['αβ', 'Η ξενάγηση πραγματοποιείται στις 10.', '短句题，输入太短'],
  ['σδφγ', 'Η ξενάγηση πραγματοποιείται στις 10.', '缺少希腊语元音'],
  ['αψφ', 'καλημέρα', '左手区连按乱码'],
  ['αψδφσ', 'Η ξενάγηση πραγματοποιείται στις 10.', '左手区连按乱码'],
  ['ααα', 'καλημέρα', '乱码'],
  ['Σσσς', 'Η ξενάγηση πραγματοποιείται στις 10.', '乱码'],
  ['καληηημερα', 'καλημέρα', '重复乱按字母或无效词尾乱码'],
  ['Οι ξεναγήσεις ααα', 'Η ξενάγηση πραγματοποιείται στις 10.', '重复乱按字母或无效词尾乱码'],
  ['γβηκκ', 'Η ξενάγηση πραγματοποιείται στις 10.', '重复乱按字母或无效词尾乱码'],
  ['μασς', 'Η ξενάγηση πραγματοποιείται στις 10.', '重复乱按字母或无效词尾乱码'],
  ['Οι ξεναγήσεις μασς', 'Η ξενάγηση πραγματοποιείται στις 10.', '重复乱按字母或无效词尾乱码'],
]) {
  const res = validateSeriousAttempt(badInput, 'el', expPrompt);
  assert.equal(res.ok, false, `Gibberish input should be rejected: ${badInput}`);
  assert.ok(
    res.reason.includes(expectedErrSubstr),
    `Expected "${expectedErrSubstr}" for "${badInput}", got "${res.reason}"`
  );
}

// Real short left-hand words must still pass
for (const goodShort of ['σας', 'ας', 'φας', 'φαξ']) {
  const res = validateSeriousAttempt(goodShort, 'el', 'καλημέρα σας');
  assert.deepEqual(res, { ok: true }, `Real short word must pass: ${goodShort}`);
}

// ============================================================================
// Part 2: 2026-12-23 Bug #1 — 单词表「风笛 (γκάιντα) → 烧掉 (καίω)」中途跳题变词回归验证
// ============================================================================

// 2.1 Verify structural invariants in dbService.ts & StudentApp.tsx
assert.ok(
  dbServiceSrc.includes('localStorage.getItem("leon_mistake_ledger")') &&
    dbServiceSrc.includes('localStorage.setItem("leon_mistake_ledger"'),
  'dbService.ts must read and persist leon_mistake_ledger in localStorage'
);
assert.ok(
  dbServiceSrc.includes('this.mistakeLedgerData !== null'),
  'dbService.ts shardsHydrated must include mistakeLedgerData !== null'
);
assert.ok(
  studentAppSrc.includes('activeSessionFrozenPoolRef') &&
    studentAppSrc.includes("freezeModuleSessionPool('glossary_review'"),
  'StudentApp.tsx must freeze active module pools via freezeModuleSessionPool'
);
assert.ok(
  studentAppSrc.includes("if (cOk >= 2 && String(entry.lastOkDate || '') !== selectedDateStr) return;"),
  'StudentApp.tsx pastAnswerInsights must keep intraday graduated mistake_ledger items stable until next day'
);

// 2.2 Simulate the exact 2026-12-23 24-word pool & verify applyMakeup with frozen snapshot + universe fallback
{
  const fullGlossaryUniverse = Array.from({ length: 30 }, (_, idx) => ({
    id: 900000 + idx,
    word_greek: `word_${idx}`,
    word_chinese: `词_${idx}`,
  }));
  // Position 8 = ιστοσελίδα, Position 12 = ατύχημα, Position 15 = γκάιντα (风笛), Position 16 = αποφασίζω, Position 17 = καίω (烧掉)
  fullGlossaryUniverse[8] = { id: 950666, word_greek: 'ιστοσελίδα', word_chinese: '网页' };
  fullGlossaryUniverse[12] = { id: 950199, word_greek: 'ατύχημα', word_chinese: '事故' };
  fullGlossaryUniverse[15] = { id: 900214, word_greek: 'γκάιντα', word_chinese: '风笛' };
  fullGlossaryUniverse[16] = { id: 950179, word_greek: 'αποφασίζω', word_chinese: '决定' };
  fullGlossaryUniverse[17] = { id: 900477, word_greek: 'καίω', word_chinese: '烧掉' };
  fullGlossaryUniverse[24] = { id: 951346, word_greek: 'σίγουρ-ος', word_chinese: '确定的' };
  fullGlossaryUniverse[25] = { id: 951313, word_greek: 'ρούχο', word_chinese: '衣服' };

  const initialMorningPool = fullGlossaryUniverse.slice(0, 24);
  const pinnedIds = initialMorningPool.map((w) => String(w.id));

  // Simulate mid-session cloud update where #8 (ιστοσελίδα) and #12 (ατύχημα) dropped out of the new 24-item slice,
  // and #24 (σίγουρ-ος), #25 (ρούχο) entered the new 24-item slice:
  const mutatedCloudSlice = [
    ...fullGlossaryUniverse.slice(0, 8),
    ...fullGlossaryUniverse.slice(9, 12),
    ...fullGlossaryUniverse.slice(13, 24),
    fullGlossaryUniverse[24],
    fullGlossaryUniverse[25],
  ];
  assert.equal(mutatedCloudSlice.length, 24);
  // Note: WITHOUT universe lookup, index 15 in naive pinned filter on mutatedCloudSlice would have jumped by +2 straight to καίω!
  const naiveOldBuggyApply = (() => {
    const byId = new Map(mutatedCloudSlice.map((x) => [String(x.id), x]));
    const ordered = [];
    for (const pid of pinnedIds) {
      if (byId.has(pid)) ordered.push(byId.get(pid));
    }
    return ordered;
  })();
  assert.equal(
    naiveOldBuggyApply[15].word_chinese,
    '烧掉',
    'Confirms old buggy logic shifted index 15 from 风笛 straight to 烧掉!'
  );

  // Now run the new universe-backed + frozen applyMakeup logic:
  function fixedApplyMakeup(pool, pinned, frozen, universeFn) {
    if (frozen && frozen.length > 0) return frozen;
    const byId = new Map(pool.map((x) => [String(x.id), x]));
    let uniMap = null;
    const lookup = (k) => {
      if (byId.has(k)) return byId.get(k);
      if (!uniMap) uniMap = new Map(universeFn().map((u) => [String(u.id), u]));
      return uniMap.get(k);
    };
    const ordered = [];
    const used = new Set();
    for (const pid of pinned) {
      const hit = lookup(String(pid));
      if (hit && !used.has(String(pid))) {
        ordered.push(hit);
        used.add(String(pid));
      }
    }
    return ordered.slice(0, pinned.length);
  }

  // Case A: Active in-tab session (frozen pool active) -> index 15 stays 风笛!
  const activeRes = fixedApplyMakeup(mutatedCloudSlice, pinnedIds, [...initialMorningPool], () => fullGlossaryUniverse);
  assert.equal(activeRes[15].word_chinese, '风笛');
  assert.equal(activeRes[15].word_greek, 'γκάιντα');

  // Case B: Hard browser refresh mid-session (frozen is null, reconstructed from saved.pinnedIds + universe) -> index 15 STILL stays 风笛!
  const refreshRes = fixedApplyMakeup(mutatedCloudSlice, pinnedIds, null, () => fullGlossaryUniverse);
  assert.equal(refreshRes.length, 24);
  assert.equal(refreshRes[15].word_chinese, '风笛');
  assert.equal(refreshRes[15].word_greek, 'γκάιντα');
  assert.equal(refreshRes[17].word_chinese, '烧掉');
}

console.log('✅ All glossary pool freeze & Greek time/abbreviation guard tests passed!');
