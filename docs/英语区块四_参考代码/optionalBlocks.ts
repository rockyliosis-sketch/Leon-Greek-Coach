/** 选做区块：能计时、能完成，但不算进「三大区块」、连胜、补卡和十二宫 */
export const ENGLISH_BLOCK_ID = 'block_english';
const OPTIONAL_BLOCK_IDS = new Set([ENGLISH_BLOCK_ID]);

export const countRequiredBlocksDone = (blocks?: Record<string, { status?: string } | undefined>): number =>
  Object.entries(blocks || {}).filter(([id, b]) => !OPTIONAL_BLOCK_IDS.has(id) && b?.status === 'done').length;
