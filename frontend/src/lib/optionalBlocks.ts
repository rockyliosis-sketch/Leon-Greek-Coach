/** 区块四英语：单独计时，不混进「三大区块」的时长，但每天必做（家长 2026-12-31 定） */
export const ENGLISH_BLOCK_ID = 'block_english';
/**
 * 从这天起区块四每天必做：单词没背完，不发「3 次背单词」的 4 分；整个区块没做完，不发区块的 10 分，
 * 这一天也不算通关（连胜、补卡、十二宫都看这个）。以前的日子不变，所以不能写成已经过去的日子。
 */
export const ENGLISH_REQUIRED_FROM = '2027-01-02';

type Blocks = Record<string, { status?: string } | undefined>;

export const isEnglishRequired = (date: string): boolean => date >= ENGLISH_REQUIRED_FROM;
export const isEnglishBlockDone = (blocks?: Blocks): boolean => blocks?.[ENGLISH_BLOCK_ID]?.status === 'done';

/** 前三个区块做完了几个 */
export const countMainBlocksDone = (blocks?: Blocks): number =>
  Object.entries(blocks || {}).filter(([id, b]) => id !== ENGLISH_BLOCK_ID && b?.status === 'done').length;

/** 这一天算不算通关：前三个区块至少做完两个，必做以后还要做完区块四 */
export const isMissionDayDone = (date: string, blocks?: Blocks): boolean =>
  countMainBlocksDone(blocks) >= 2 && (!isEnglishRequired(date) || isEnglishBlockDone(blocks));
