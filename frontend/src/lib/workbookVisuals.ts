import type { MathVisual } from './mathVisual';
import { hashStr } from './remedy';

/** 已经有图解的练习册；新做一本就加进来（文件由 scripts/workbook_visuals/build.py 生成） */
export const WORKBOOK_VISUAL_BOOKS = new Set<string>(['g3-math-wb-b', 'g4-math-wb-b']);

export type WorkbookVisuals = Record<string, Record<string, MathVisual>>;

/** 题号可能带「隔天复查」「示范中学」等前缀和日期后缀，这里取出原题号 */
const bankIdOf = (id: string) => id.match(/g\d-math-wb-[a-z]-u\d+-p\d+_\d+-[a-z]-\d+/)?.[0] || '';
export const workbookOf = (id: string) => bankIdOf(id).match(/^g\d-math-wb-[a-z]/)?.[0] || '';

const cache = new Map<string, Promise<WorkbookVisuals | null>>();

/** 图解单独一个文件，用到才下载；取不到返回 null，题目照旧做，不卡住 */
export function loadWorkbookVisuals(bookId: string): Promise<WorkbookVisuals | null> {
  if (!WORKBOOK_VISUAL_BOOKS.has(bookId)) return Promise.resolve(null);
  const hit = cache.get(bookId);
  if (hit) return hit;
  const promise = (async () => {
    try {
      const url = `/question_banks/visuals/${bookId}.json`;
      const resp = await fetch(url, { cache: 'no-cache' }).catch(() => fetch(url, { cache: 'force-cache' }));
      return resp.ok ? ((await resp.json()) as WorkbookVisuals) : null;
    } catch {
      return null;
    }
  })();
  cache.set(bookId, promise);
  void promise.then((d) => {
    if (!d) cache.delete(bookId);
  });
  return promise;
}

/** 按题号加「题干|答案」取图解：主题和同类题会对调，题目改过而图解没改时也不会配错 */
export function findWorkbookVisual(
  all: WorkbookVisuals | null | undefined,
  id: string,
  q: { promptEl: string; expectedAnswer: string }
): MathVisual | undefined {
  return all?.[bankIdOf(id)]?.[String(hashStr(`${q.promptEl}|${q.expectedAnswer}`))];
}
