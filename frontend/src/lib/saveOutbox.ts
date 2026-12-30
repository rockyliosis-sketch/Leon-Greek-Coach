/**
 * 待存清单（2026-12-29，v2.54.0 复查后新增）
 *
 * 所有要进云端的进度，先把「改了哪几条」记在这台设备的 localStorage 里，云端确认收到才划掉。
 * 断网、连接卡死、刷新、换新版都不会丢：重新打开后，把清单里的改动叠加到云端数据上，再自动补传。
 *
 * 只记改动的那几条，不记整份数据：补传时不会用旧的整份数据盖掉另一台设备刚写的内容。
 * 加新的进度字段时，在 SPECS 里登记一行，否则它没有这层保护（test_save_outbox.mjs 会查）。
 */

import { setLocal } from './localStore';

type Kind =
  | 'map' // { 键: 值 }，逐键记
  | 'map2' // { 键: { 键: 值 } }，逐个小键记
  | 'dates' // { 日期: [名称] }，逐个名称记
  | 'list'; // [{…}]，按 id 逐条记

interface FieldSpec {
  kind: Kind;
  label: string;
  /** list 用：一条记录的唯一标识 */
  id?: (item: any) => string;
  /** 传进来的只是一部分，缺少的键不代表删除 */
  partial?: boolean;
}

export const answerLogKey = (e: any): string =>
  `${e?.d}|${e?.m}|${e?.q}|${e?.t || e?.ms}|${e?.fu ? 1 : 0}`;

export const SPECS: Record<string, FieldSpec> = {
  answer_log: { kind: 'list', label: '做题记录', id: answerLogKey, partial: true },
  adaptive_mastery_state: { kind: 'map2', label: '闯关进度' },
  completed_date_modules: { kind: 'dates', label: '模块打卡' },
  skipped_date_modules: { kind: 'map2', label: '跳过的题' },
  practice_progress: { kind: 'map2', label: '做到第几题', partial: true },
  daily_reading: { kind: 'map', label: '每日阅读', partial: true },
  custom_vocab: { kind: 'list', label: '新录生词', id: (w) => `${w?.id}|${w?.word_greek}` },
  vocab_srs: { kind: 'map', label: '单词复习' },
  circled_words: { kind: 'map', label: '课本圈词' },
  user_feedback: { kind: 'list', label: '题目报错', id: (f) => String(f?.id), partial: true },
  gold_saint_sanctuary: { kind: 'map', label: '黄金十二宫' },
  g3_glossa_progress: { kind: 'map', label: '三年级进度' },
  page_progress: { kind: 'list', label: '课本页码', id: (p) => String(p?.id ?? JSON.stringify(p)) },
  unit_study_dates: { kind: 'map', label: '单元日期' },
  alternative_translations: { kind: 'map', label: '备选答案' },
  // 每日任务有自己的保存队列，这里只放「已送到、先留着」的那几天（见 holdValue）
  daily_missions: { kind: 'map', label: '任务计时' },
};

export interface OutboxEntry {
  v?: any;
  del?: true;
  /** 每次改动一个新编号；云端确认的是哪一次，就只划掉哪一次 */
  n: string;
  at: number;
  /** 这一条先前有过哪些样子（短码）。云端若正好是其中之一，就是被这台设备排队的旧写入改回去了 */
  was?: string[];
  /**
   * 直连已经送到云端，但官方组件里还排着更早的写入，发出来会把云端改回旧样子，所以先留着。
   * 值是当时那次打开页面的编号。留着的不算「没存上」，不提示、不重发。
   */
  held?: string;
}
type FieldEntries = Record<string, OutboxEntry>;
type Outbox = Record<string, FieldEntries>;

const STORAGE_KEY = 'leon_save_outbox_v1';
export const OUTBOX_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const SEP = '\u0000';

const isObj = (x: any): x is Record<string, any> => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

/** 与键的先后顺序无关的比较（云端回来的对象键序会变） */
export const stable = (x: any): string => {
  if (Array.isArray(x)) return `[${x.map((v) => (v === undefined ? 'null' : stable(v))).join(',')}]`;
  if (isObj(x)) {
    return `{${Object.keys(x)
      .filter((k) => x[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(x[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(x) ?? 'null';
};

const ABSENT = '-';
/** 一个值的短码，只用来认「是不是同一个样子」 */
export const mark = (v: any): string => {
  if (v === undefined) return ABSENT;
  const text = stable(v);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
};

/** 云端这一条是不是被这台设备排队的旧写入改回去了。别的设备写的新内容不在 was 里，不算 */
const isRolledBack = (e: OutboxEntry, current: any): boolean => {
  const now = mark(current);
  return now !== mark(e.del ? undefined : e.v) && (e.was || [ABSENT]).includes(now);
};

const flatten = (field: string, value: any): Map<string, any> => {
  const spec = SPECS[field];
  const out = new Map<string, any>();
  if (spec.kind === 'list') {
    for (const item of Array.isArray(value) ? value : []) if (item) out.set(spec.id!(item), item);
    return out;
  }
  if (!isObj(value)) return out;
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    if (spec.kind === 'dates' && Array.isArray(v)) for (const name of v) out.set(k + SEP + name, true);
    else if (spec.kind === 'map2' && isObj(v)) {
      for (const [k2, v2] of Object.entries(v)) if (v2 !== undefined) out.set(k + SEP + k2, v2);
    } else out.set(k, v);
  }
  return out;
};

/** 比较改动前后，得出改了、加了、删了哪几条 */
export const diffField = (field: string, prev: any, next: any): Record<string, { v?: any; del?: true }> => {
  const a = flatten(field, prev);
  const b = flatten(field, next);
  const out: Record<string, { v?: any; del?: true }> = {};
  for (const [k, v] of b) if (!a.has(k) || stable(a.get(k)) !== stable(v)) out[k] = { v };
  if (!SPECS[field].partial) for (const k of a.keys()) if (!b.has(k)) out[k] = { del: true };
  return out;
};

/** 把清单里的改动叠加到一份数据上，不改动传入的数据 */
export const applyEntries = (field: string, base: any, all: FieldEntries | undefined): any => {
  if (!all || Object.keys(all).length === 0) return base;
  let entries = all;
  if (Object.values(all).some((e) => e.held)) {
    // 已送到云端的，只在这份数据确实退回旧样子时才补上，免得盖掉别的设备后来做的
    const cur = flatten(field, base);
    entries = Object.fromEntries(Object.entries(all).filter(([k, e]) => !e.held || isRolledBack(e, cur.get(k))));
    if (Object.keys(entries).length === 0) return base;
  }
  const spec = SPECS[field];
  if (spec.kind === 'list') {
    const left = new Map(Object.entries(entries));
    const out: any[] = [];
    for (const item of Array.isArray(base) ? base : []) {
      const e = item ? entries[spec.id!(item)] : undefined;
      if (!e) out.push(item);
      else if (left.delete(spec.id!(item)) && !e.del) out.push(e.v);
    }
    for (const e of left.values()) if (!e.del) out.push(e.v);
    return out;
  }
  const out: Record<string, any> = isObj(base) ? { ...base } : {};
  for (const [key, e] of Object.entries(entries)) {
    const cut = key.indexOf(SEP);
    if (cut < 0) {
      if (e.del) delete out[key];
      else out[key] = e.v;
      continue;
    }
    const k = key.slice(0, cut);
    const k2 = key.slice(cut + 1);
    if (spec.kind === 'dates') {
      const names = new Set<string>(Array.isArray(out[k]) ? out[k] : []);
      if (e.del) names.delete(k2);
      else names.add(k2);
      out[k] = [...names];
    } else {
      const inner = isObj(out[k]) ? { ...out[k] } : {};
      if (e.del) delete inner[k2];
      else inner[k2] = e.v;
      out[k] = inner;
    }
  }
  return out;
};

// ── 存取 ──
let cacheRaw: string | null = null;
let cache: Outbox = {};
let storageOk = true;
let serial = 0;
const listeners = new Set<() => void>();

const load = (): Outbox => {
  if (!storageOk) return cache; // 本机存满了，只能靠内存
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return cache;
  }
  if (raw === cacheRaw) return cache;
  cacheRaw = raw;
  cache = {};
  try {
    const now = Date.now();
    for (const [field, entries] of Object.entries((raw ? JSON.parse(raw) : {}) as Outbox)) {
      if (!SPECS[field] || !isObj(entries)) continue;
      const kept = Object.entries(entries).filter(([, e]) => e && now - e.at <= OUTBOX_TTL_MS);
      if (kept.length > 0) cache[field] = Object.fromEntries(kept);
    }
  } catch {
    // 清单坏了就当空的，云端数据不受影响
  }
  return cache;
};

const store = (next: Outbox) => {
  cache = next;
  try {
    if (Object.keys(next).length === 0) {
      localStorage.removeItem(STORAGE_KEY);
      cacheRaw = null;
      storageOk = true;
    } else {
      const raw = JSON.stringify(next);
      storageOk = setLocal(STORAGE_KEY, raw);
      if (storageOk) cacheRaw = raw;
    }
  } catch {
    storageOk = false;
  }
  listeners.forEach((fn) => fn());
};

const withField = (box: Outbox, field: string, entries: FieldEntries): Outbox => {
  const next = { ...box };
  if (Object.keys(entries).length === 0) delete next[field];
  else next[field] = entries;
  return next;
};

/** 改动前的样子都记上：没改过时的，加上清单里先前那几次的 */
const pastMarks = (old: OutboxEntry | undefined, before: any): string[] => [
  ...new Set([...(old?.was || []), mark(before), ...(old ? [mark(old.del ? undefined : old.v)] : [])]),
];

/** 记下一次改动（要在发往云端之前调用） */
export const stageChange = (field: string, prev: any, next: any): void => {
  if (!SPECS[field]) return;
  const changes = diffField(field, prev, next);
  if (Object.keys(changes).length === 0) return;
  const box = load();
  const now = Date.now();
  const entries: FieldEntries = { ...(box[field] || {}) };
  const before = flatten(field, prev);
  for (const [k, c] of Object.entries(changes)) {
    // 发出去的内容不能带 undefined，先去掉，免得和云端比较时永远不相等
    const v = c.del ? undefined : JSON.parse(JSON.stringify(c.v));
    entries[k] = {
      ...(c.del ? { del: true as const } : { v }),
      n: `${now}_${++serial}`,
      at: (!entries[k]?.held && entries[k]?.at) || now,
      was: pastMarks(entries[k], before.get(k)),
    };
  }
  store(withField(box, field, entries));
};

/** 记下「这一条要删掉」 */
export const stageDelete = (field: string, path: string[]): void => {
  const box = load();
  const now = Date.now();
  const key = path.join(SEP);
  const entry = { del: true as const, n: `${now}_${++serial}`, at: now, was: pastMarks(box[field]?.[key], undefined) };
  store(withField(box, field, { ...(box[field] || {}), [key]: entry }));
};

const pick = (entries: FieldEntries | undefined, keep: (e: OutboxEntry) => boolean): FieldEntries =>
  Object.fromEntries(Object.entries(entries || {}).filter(([, e]) => keep(e)));

/** 还没存上云端的（不含「已送到、先留着」的） */
export const pendingEntries = (field: string): FieldEntries => pick(load()[field], (e) => !e.held);
export const pendingFields = (): string[] => Object.keys(load()).filter((f) => Object.keys(pendingEntries(f)).length > 0);
/** 清单里有内容的字段，含「已送到、先留着」的 */
export const stagedFields = (): string[] => Object.keys(load());
export const applyPending = (field: string, base: any): any => applyEntries(field, base, load()[field]);
/** 只落实「要删掉」的那几条 */
export const applyPendingDeletes = (field: string, base: any): any =>
  applyEntries(field, base, pick(load()[field], (e) => Boolean(e.del)));

/** 云端确认收到了 sent 里的这几次改动；发送期间又改过的那几条编号不同，会继续留着 */
export const confirmSent = (field: string, sent: FieldEntries): void => {
  const box = load();
  const cur = box[field];
  if (!cur) return;
  const left = Object.fromEntries(Object.entries(cur).filter(([k, e]) => sent[k]?.n !== e.n));
  if (Object.keys(left).length !== Object.keys(cur).length) store(withField(box, field, left));
};

// ── 已送到、先留着：防官方组件排队的旧写入把云端改回去 ──
/** 这次打开页面的编号。官方组件的排队只在内存里，页面一关就没了 */
export const PAGE_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** 直连送到了，但官方组件里还有更早的写入在排队：不划掉，改成先留着 */
export const holdSent = (field: string, sent: FieldEntries): void => {
  const box = load();
  const cur = box[field];
  if (!cur) return;
  const next = Object.fromEntries(
    Object.entries(cur).map(([k, e]) => [k, sent[k]?.n === e.n ? { ...e, held: PAGE_ID } : e])
  );
  store(withField(box, field, next));
};

/** 同上，用于不走清单登记的每日任务：was 是还在排队的那几份的短码 */
export const holdValue = (field: string, key: string, v: any, was: string[]): void => {
  const box = load();
  const now = Date.now();
  const entry = { v: JSON.parse(JSON.stringify(v)), n: `${now}_${++serial}`, at: now, was, held: PAGE_ID };
  store(withField(box, field, { ...(box[field] || {}), [key]: entry }));
};

export const dropEntry = (field: string, key: string): void => {
  const box = load();
  if (!box[field]?.[key]) return;
  const rest = { ...box[field] };
  delete rest[key];
  store(withField(box, field, rest));
};

const release = (e: OutboxEntry): OutboxEntry => ({ ...e, held: undefined, at: Date.now() });

/** 排队的旧写入都发完了：把留着的改回「没存上」，再存一次最新的 */
export const releaseHeld = (): void => {
  for (const [field, entries] of Object.entries(load())) {
    if (!Object.values(entries).some((e) => e.held === PAGE_ID)) continue;
    store(
      withField(load(), field, Object.fromEntries(Object.entries(entries).map(([k, e]) => [k, e.held === PAGE_ID ? release(e) : e])))
    );
  }
};

/** 上次打开页面时留下来的（那时的排队已经随页面没了） */
export const leftoverHeld = (field: string): FieldEntries =>
  pick(load()[field], (e) => Boolean(e.held) && e.held !== PAGE_ID);

/** 重新打开后对照云端：被改回旧样子的重新补存；已经是最新的、或别的设备又改过的，划掉 */
export const settleLeftover = (field: string, serverValue: any): void => {
  const left = leftoverHeld(field);
  if (Object.keys(left).length === 0) return;
  const server = flatten(field, serverValue);
  const box = load();
  const next = { ...box[field] };
  for (const [k, e] of Object.entries(left)) {
    if (isRolledBack(e, server.get(k))) next[k] = release(e);
    else delete next[k];
  }
  store(withField(box, field, next));
};

/** 收到云端「已确认」的数据：已经一致的划掉。绝不能拿本机回声（hasPendingWrites）来调用 */
export const pruneConfirmed = (field: string, serverValue: any): void => {
  const box = load();
  const cur = box[field];
  if (!cur) return;
  const server = flatten(field, serverValue);
  const left = Object.fromEntries(
    Object.entries(cur).filter(([k, e]) => (e.del ? server.has(k) : !server.has(k) || stable(server.get(k)) !== stable(e.v)))
  );
  if (Object.keys(left).length !== Object.keys(cur).length) store(withField(box, field, left));
};

export const pendingSummary = (olderThanMs: number): string[] => {
  const now = Date.now();
  return Object.entries(load())
    .filter(([, entries]) => Object.values(entries).some((e) => !e.held && now - e.at >= olderThanMs))
    .map(([field]) => SPECS[field].label);
};

export const isStorageOk = (): boolean => storageOk;

export const subscribeOutbox = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** 清单里一条「日期 + 模块」这类两级键拆开 */
export const splitKey = (key: string): string[] => key.split(SEP);
