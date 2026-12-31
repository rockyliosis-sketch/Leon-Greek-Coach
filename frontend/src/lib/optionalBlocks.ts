/** 选做区块：能计时、能完成，但不算进「三大区块」、连胜、补卡和十二宫 */
export const ENGLISH_BLOCK_ID = 'block_english';
/** 从这天起，英语单词没背完，当天「3 次背单词」的 4 分不发（家长 2026-12-31 同意）。以前的日子不变 */
export const ENGLISH_WORDS_REQUIRED_FROM = '2027-01-04';
const OPTIONAL_BLOCK_IDS = new Set([ENGLISH_BLOCK_ID]);

export const countRequiredBlocksDone = (blocks?: Record<string, { status?: string } | undefined>): number =>
  Object.entries(blocks || {}).filter(([id, b]) => !OPTIONAL_BLOCK_IDS.has(id) && b?.status === 'done').length;
