/**
 * /practice 出题的两条纯函数防线（不依赖 React，方便回归测试）。
 */

/**
 * 这个词的 example_chinese 是不是「例句的真译文」。
 *
 * 电子课本圈词、课堂笔记（都带 note_date）存进 example_chinese 的一直是语法说明
 * （「课本里写的是 X，是名词单数主格…」），不是例句译文。
 * 2026-12-25 查实：希译中 / 判断题把它当成标准答案，孩子翻得再对也对不上。
 */
export function hasRealExampleTranslation(word: {
  example_greek?: string | null;
  example_chinese?: string | null;
  note_date?: string;
  source?: string;
}): boolean {
  const el = String(word?.example_greek || '').trim();
  const zh = String(word?.example_chinese || '').trim();
  if (!el || !zh) return false;
  if (word.note_date || word.source === 'student_school') return false;
  return !/^课本里|原形是|(?:单数|复数)(?:主格|宾格|属格|所有格)/.test(zh);
}

/**
 * 判断题的「错误译文」：从候选里挑一个意思确实不同的。
 * 挑不到时返回 null，调用方必须改出「正确」题 —— 绝不能拿本题自己的正确译文当错误选项
 * （补做只剩 1 道时，从前就会显示正确译文、却判「错误」才对）。
 */
export function pickTfDistractor(
  correctZh: string,
  candidates: string[],
  seed: number,
  sameMeaning: (a: string, b: string) => boolean
): string | null {
  const n = candidates.length;
  const start = n > 0 ? Math.abs(seed) % n : 0;
  const own = String(correctZh || '').trim();
  for (let i = 0; i < n; i++) {
    const cand = String(candidates[(start + i) % n] || '').trim();
    if (cand && cand !== own && !sameMeaning(cand, own)) return cand;
  }
  return null;
}
