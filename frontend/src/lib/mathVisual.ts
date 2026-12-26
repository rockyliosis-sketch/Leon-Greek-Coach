/** 数学图解的数据和判断规则（纯函数）。数据由 scripts/model_gym_visuals.py 生成，写在每道题的 visual 里。 */

/** 自由画：l 线段、c 圆、p 多边形、x 文字；a 是坐标，n 是第几步填对后才出现 */
export interface DrawItem { t: 'l' | 'c' | 'p' | 'x'; a: number[]; s?: string; f?: string; c?: string; d?: boolean; n?: number }

export type MathDiagram =
  | { k: 'bar'; rows: Array<{ l: string; s: Array<[number, string]>; t: string }> }
  | { k: 'line'; p: Array<[number, string]>; j: Array<[number, number, string]> }
  | { k: 'flow'; b: string[]; f: string[]; r: string[] }
  | {
      k: 'rect'; w: number; h: number; top: string; left: string; mid: string;
      inner?: [number, number, number, number, string]; gap?: [number, string]; cols?: number; fill?: number; wall?: boolean; diag?: boolean; axes?: boolean; solid?: boolean;
    }
  | { k: 'grid'; g: Array<{ c: number; r: number; f: number[]; t: string; x: string[] }> }
  | { k: 'table'; rows: string[][] }
  | { k: 'coord'; p: Array<[number, number]>; t: string[] }
  | { k: 'draw'; h: number; e: DrawItem[] }
  | { k: 'own' };

export interface MathVisual {
  d: MathDiagram;
  /** [思路名, 讲解]；讲解里 [[答案]] 要孩子填，[[对|错|错]] 要孩子选 */
  s: Array<[string, string]>;
  /** 思路确认时混进去的、用不上的一步 */
  x: string;
  /** 每步的先后；数字相同的两步谁先都行 */
  o: number[];
}

/** 看一次图解的过程：s 秒（离开页面不算），f 填错几次，i 最先卡在第几步，p 思路排错几次 */
export interface WalkStats { s: number; f: number; i?: number; p: number }

export type StepPart = { text: string } | { blank: string; choices: string[] };

export function parseStep(text: string): StepPart[] {
  return text
    .split(/(\[\[[^\]]+\]\])/)
    .filter(Boolean)
    .map((p) => {
      if (!p.startsWith('[[')) return { text: p };
      const all = p.slice(2, -2).split('|');
      return { blank: all[0], choices: all.length > 1 ? all : [] };
    });
}

/** 空格后面的话可能会说出答案（「[[7]]，▲ 是 7」）：没填对前只留单位，标点后面的先收起来 */
export const tailBeforeFill = (tail: string): string => tail.split(/[，。；：]/)[0];

/** 提醒里有没有图解还要孩子自己算的数（题目里本来就有的不算） */
export function tipGivesAway(tip: string, v: Pick<MathVisual, 's'>, prompt: string): boolean {
  const nums = (s: string) => new Set(s.match(/\d+(?:[.,:]\d+)*/g) || []);
  const known = nums(prompt);
  const inTip = nums(tip);
  return v.s.some(([, body]) =>
    parseStep(body).some((p) => 'blank' in p && [...nums(p.blank)].some((n) => inTip.has(n) && !known.has(n))));
}

/** 图里的「内容@n」：第 n 步填对前是问号；now=正要填的就是它 */
export function reveal(raw: string, done: number): { text: string; now: boolean } {
  let now = false;
  const text = String(raw).replace(/([^\s|]*)@(\d)/g, (_, v: string, n: string) => {
    if (Number(n) === done + 1) now = true;
    return done >= Number(n) ? v : '?';
  });
  return { text, now };
}

/** 小数逗号、句点都收；1.625 和 1625 算一样（希腊写法的千位点） */
export function sameValue(input: string, expected: string): boolean {
  const clean = (s: string) => s.replace(/\s/g, '').replace(/[€%]/g, '');
  const a = clean(input);
  const b = clean(expected);
  if (!a) return false;
  if (a === b) return true;
  if (/[:：]/.test(b)) {
    const hm = (s: string) => s.replace('：', ':').replace(/^0/, '').replace('.', ':');
    return hm(a) === hm(b);
  }
  if (b.includes('/')) return false;
  if (!/^\d+([.,]\d+)*$/.test(a)) return false;
  const want = Number(b.replace(',', '.'));
  if (!b.includes(',') && /^\d{1,3}(\.\d{3})+$/.test(a)) return Number(a.replace(/\./g, '')) === want;
  // 要求写成两位小数的空（如 2,60），少写末尾的 0 也算对，不在这里考格式
  return Number(a.replace(',', '.')) === want;
}

/** 排思路时去掉「先 / 再 / 最后」，免得名字把顺序说出来 */
export const planName = (label: string): string => label.replace(/^(先|再|最后)/, '');

/** 已经点了 picked 步，下一步点 idx 对不对；idx=-1 是用不上的那一步 */
export function isNextStep(v: Pick<MathVisual, 'o'>, picked: number[], idx: number): boolean {
  if (idx < 0 || picked.includes(idx)) return false;
  const rest = v.o.filter((_, i) => !picked.includes(i));
  return v.o[idx] === Math.min(...rest);
}
