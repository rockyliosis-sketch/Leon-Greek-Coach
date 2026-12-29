#!/usr/bin/env node
/**
 * 专项回归测试：一键报错防卡死直连兜底 + 拼字大作战方案 A（前置词性/单复数 + 整词自由拼写 + 拼错拦截 + 同义词/语义兜底）
 * 直接通过 rolldown 打包并运行线上真实 TypeScript 生产代码：
 *   - frontend/src/lib/feedbackSync.ts
 *   - frontend/src/lib/spellingEngine.ts
 * 同时校验 dbService.ts / StudentApp.tsx / api/translate.mjs 的关键架构不变量。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fe = path.join(root, 'frontend');
const require = createRequire(path.join(fe, 'package.json'));
const { rolldown } = await import(require.resolve('rolldown'));

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leon-spelling-fb-'));
const entry = path.join(outDir, 'entry.ts');
fs.writeFileSync(
  entry,
  [
    `export * from ${JSON.stringify(path.join(fe, 'src/lib/feedbackSync.ts'))};`,
    `export * from ${JSON.stringify(path.join(fe, 'src/lib/spellingEngine.ts'))};`,
  ].join('\n')
);
const bundle = await rolldown({ input: entry, platform: 'node', logLevel: 'silent' });
const outFile = path.join(outDir, 'out.cjs');
await bundle.write({ file: outFile, format: 'cjs' });
await bundle.close();

const M = require(outFile);

// ============================================================================
// Part 1: feedbackSync.ts — 报错队列安全合并、防旧标签页复活、REST PATCH 编码
// ============================================================================

// 1.1 isRealTypedAnswer 排除空白与占位符
assert.equal(M.isRealTypedAnswer(''), false);
assert.equal(M.isRealTypedAnswer('   '), false);
assert.equal(M.isRealTypedAnswer('(学生一键报错)'), false);
assert.equal(M.isRealTypedAnswer('(空)'), false);
assert.equal(M.isRealTypedAnswer('（未作答）'), false);
assert.equal(M.isRealTypedAnswer('συνεργάζομαι'), true);
assert.equal(M.isRealTypedAnswer('πινακίδα'), true);

// 1.2 mergeUserFeedbackLists：云端已处理状态优先，绝不被隔夜未刷新的本地 pending 覆盖，且保留新提交条目
{
  const remote = [
    { id: '1798475559435', status: 'rejected', wordKey: 'ακόμη', resolvedAt: '2026-12-28T20:02:35.805Z' },
  ];
  const staleLocal = [
    { id: '1798475559435', status: 'pending', wordKey: 'ακόμη' },
    { id: 'local_unsynced_1', status: 'pending', wordKey: 'πινακίδες' },
  ];
  const newItem = {
    id: 'new_1798540000000',
    status: 'pending',
    wordKey: 'συνεργασία',
    userTyped: 'συνεργάζομαι',
    reason: 'alt_answer',
    note: '我写的是动词合作',
  };
  const merged = M.mergeUserFeedbackLists(remote, staleLocal, newItem);
  assert.equal(merged.length, 3);
  const oldOne = merged.find((x) => x.id === '1798475559435');
  assert.equal(oldOne.status, 'rejected', '已处理条目必须维持云端 rejected 状态，绝不被旧页盖回 pending');
  assert.ok(merged.some((x) => x.id === 'local_unsynced_1' && x.status === 'pending'));
  assert.ok(merged.some((x) => x.id === 'new_1798540000000' && x.userTyped === 'συνεργάζομαι'));
}

// 1.3 队列裁剪：保留全部 pending + 最近 30 条已处理
{
  const resolved35 = Array.from({ length: 35 }, (_, i) => ({
    id: `r_${i}`,
    status: 'rejected',
    date: '2026-12-01',
  }));
  const pending2 = [
    { id: 'p_1', status: 'pending', date: '2026-12-29' },
    { id: 'p_2', status: 'pending', date: '2026-12-29' },
  ];
  const merged = M.mergeUserFeedbackLists([...resolved35, pending2[0]], [], pending2[1]);
  assert.equal(merged.filter((x) => x.status === 'pending').length, 2);
  assert.equal(merged.filter((x) => x.status !== 'pending').length, 30);
  assert.equal(merged[0].id, 'r_5', '应裁剪掉最早的 5 条已处理记录');
}

// 1.4 REST 编解码往返无损
{
  const sample = [
    { id: '1', questionId: '90582', greek: 'συνεργασία', expected: '合作', userTyped: 'συνεργάζομαι', reason: 'alt_answer', status: 'pending', note: '动词也是合作' },
  ];
  const payload = M.buildUserFeedbackRestPayload(sample, '2026-12-29T10:30:00.000Z');
  assert.deepEqual(payload.fieldPaths, ['user_feedback', 'updatedAt']);
  const decoded = M.parseUserFeedbackRestDoc(payload.body);
  assert.deepEqual(decoded, sample);
}

// ============================================================================
// Part 2: spellingEngine.ts — 前置词性/单复数徽章（绝不剧透答案）
// ============================================================================

assert.equal(M.inferGreekGrammarBadge({ word_greek: 'συνεργασία', word_chinese: '合作' })?.label, '阴性名词（配 η）');
assert.equal(M.inferGreekGrammarBadge({ word_greek: 'πινακίδες', word_chinese: '路标 / 标牌' })?.label, '复数名词（配 οι）');
assert.equal(M.inferGreekGrammarBadge({ word_greek: 'προφυλάξεις', word_chinese: '预防措施' })?.label, '复数名词（配 οι）');
assert.equal(M.inferGreekGrammarBadge({ word_greek: 'βιάζεστε', word_chinese: '着急' })?.label, '动词（你们 · 复数）');
assert.equal(M.inferGreekGrammarBadge({ word_greek: 'συνεργάζομαι', word_chinese: '合作' })?.label, '动词（被动/反身）');
assert.equal(M.inferGreekGrammarBadge({ word_greek: 'ακόμη [quantitative]', word_chinese: '还，更' })?.label, '副词 / 虚词');
assert.equal(M.inferGreekGrammarBadge({ word_greek: 'συνεργείο, το', word_chinese: '汽车修理厂' })?.label, '中性名词（配 το）');
assert.equal(M.inferGreekGrammarBadge({ word_greek: 'επιστροφή', word_chinese: '返回' })?.label, '阴性名词（配 η）');
assert.equal(M.inferGreekGrammarBadge({ word_greek: 'επιστρέφω', word_chinese: '返回' })?.label, '动词（现在时）');
assert.equal(M.inferGreekGrammarBadge({ word_greek: 'ορμήσαμε', word_chinese: '我们冲了过去' })?.label, '动词（过去时 · 我们）');
assert.equal(M.inferGreekGrammarBadge({ word_greek: 'πινακίδα κυκλοφορίας', word_chinese: '交通标志牌' })?.label, '希腊语短语');

// ============================================================================
// Part 3: spellingEngine.ts — 方案 A 整词自由输入判题（Leon 真实场景 1:1 复现）
// ============================================================================

// 3.1 Leon 截图 2 真实场景：「合作」(συνεργασία)
{
  // 直接拼对目标词（忽略重音、忽略可选冠词 η）
  const okExact = M.evaluateSpellingAttempt({
    rawInput: 'συνεργασια',
    primaryTargets: ['συνεργασια'],
    chineseMeaning: '合作',
  });
  assert.equal(okExact.status, 'exact_pass');

  const okWithArticle = M.evaluateSpellingAttempt({
    rawInput: 'η συνεργασία',
    primaryTargets: ['συνεργασια'],
    chineseMeaning: '合作',
  });
  assert.equal(okWithArticle.status, 'exact_pass', '带正确前导冠词也应直接算对');

  // Leon 想写动词「συνεργάζομαι」：不再被半路拦截，完整提交后送语义校验兜底！
  const altVerb = M.evaluateSpellingAttempt({
    rawInput: 'συνεργάζομαι',
    primaryTargets: ['συνεργασια'],
    chineseMeaning: '合作',
  });
  assert.equal(altVerb.status, 'needs_semantic_check', '不同词性的完整合法词应交由语义校验核对');

  // 同音字母写错（συνεργασηα 把 ι 写成 η）：必须当场判拼写错并标红第 8 位，绝不交给 AI 放水！
  const homophoneErr = M.evaluateSpellingAttempt({
    rawInput: 'συνεργασηα',
    primaryTargets: ['συνεργασια'],
    chineseMeaning: '合作',
  });
  assert.equal(homophoneErr.status, 'wrong_spelling', '同音拼错必须本地拦截，绝不交给 AI');
  assert.equal(homophoneErr.letterFeedback[8].status, 'wrong');
  assert.equal(homophoneErr.letterFeedback[0].status, 'correct');
}

// 3.2 Leon 截图 3 真实场景：「路标 / 标牌」(πινακίδες)
{
  // 写单数 πινακίδα：自动识别为单复数合法变体直接通过！
  const singularPass = M.evaluateSpellingAttempt({
    rawInput: 'πινακιδα',
    primaryTargets: ['πινακιδεσ'],
    synonymTargets: [],
    chineseMeaning: '路标 / 标牌',
  });
  assert.equal(singularPass.status, 'synonym_pass');
  assert.equal(singularPass.isNumberVariant, true);

  // 写同义词 σήμα / ταμπέλα：送语义校验确认
  for (const altWord of ['σήμα', 'ταμπέλα']) {
    const res = M.evaluateSpellingAttempt({
      rawInput: altWord,
      primaryTargets: ['πινακιδεσ'],
      chineseMeaning: '路标 / 标牌',
    });
    assert.equal(res.status, 'needs_semantic_check', `同义词 ${altWord} 应进入语义核对`);
  }

  // 写错同音字母 πηνακιδες（ι->η）：本地直接判错
  const badSpell = M.evaluateSpellingAttempt({
    rawInput: 'πηνακιδες',
    primaryTargets: ['πινακιδεσ'],
    chineseMeaning: '路标 / 标牌',
  });
  assert.equal(badSpell.status, 'wrong_spelling');
  assert.equal(badSpell.letterFeedback[1].status, 'wrong');
}

// 3.3 昨晚真实场景：「比较大小」(σύγκριση) 缺字母 συγκρισ 必须判错
{
  const missingLetter = M.evaluateSpellingAttempt({
    rawInput: 'συγκρισ',
    primaryTargets: ['συγκριση'],
    chineseMeaning: '比较大小',
  });
  assert.equal(missingLetter.status, 'wrong_spelling', '缺字母拼写错必须被拦截');
}

// 3.4 昨晚真实场景：「返回」(επιστροφή) 写动词 επιστρέφω 应送语义核对（若在同义词里则直接通过）
{
  const verbAttempt = M.evaluateSpellingAttempt({
    rawInput: 'επιστρέφω',
    primaryTargets: ['επιστροφη'],
    chineseMeaning: '返回',
  });
  assert.equal(verbAttempt.status, 'needs_semantic_check');
}

// 3.5 空输入 / 非希腊字母（如英文或中文）不算错
{
  assert.equal(
    M.evaluateSpellingAttempt({ rawInput: '', primaryTargets: ['συνεργασια'] }).status,
    'empty'
  );
  assert.equal(
    M.evaluateSpellingAttempt({ rawInput: 'cooperation', primaryTargets: ['συνεργασια'] }).status,
    'non_greek'
  );
}

// ============================================================================
// Part 4: 源码架构不变量检查
// ============================================================================

const dbSrc = fs.readFileSync(path.join(fe, 'src/dbService.ts'), 'utf8');
assert.ok(dbSrc.includes('export const saveUserFeedbackReliable'), 'dbService 必须导出 saveUserFeedbackReliable');
assert.ok(dbSrc.includes('FIRESTORE_SDK_WRITE_TIMEOUT') && dbSrc.includes('buildUserFeedbackRestPayload'), 'saveUserFeedbackReliable 必须带超时和 REST PATCH 兜底');

const appSrc = fs.readFileSync(path.join(fe, 'src/pages/student/StudentApp.tsx'), 'utf8');
assert.ok(appSrc.includes('saveUserFeedbackReliable('), 'StudentApp 提交报错必须调用 saveUserFeedbackReliable');
assert.ok(appSrc.includes('<dialog') && appSrc.includes('feedback-modal-dialog'), '报错弹窗必须使用原生 <dialog>');
assert.ok(appSrc.includes('id="feedback-typed-answer"'), '报错弹窗必须支持手填/修改我想写的答案');
assert.ok(appSrc.includes('if (activeModule !== \'spelling\' || !currentSpellingWord || feedbackCtx) return;'), '拼字全局键盘监听必须在弹窗打开时放行');
assert.ok(appSrc.includes('strictSpelling: true'), '拼字语义校验必须开启 strictSpelling 严格拼写护栏');

const apiSrc = fs.readFileSync(path.join(root, 'api/translate.mjs'), 'utf8');
assert.ok(apiSrc.includes('payload.strictSpelling'), '后端 semantic_judge 必须支持 strictSpelling 护栏');

console.log('✅ test_spelling_and_feedback_sync.mjs: 全部断言通过！');
