/**
 * 内存版 Firestore，只给 test_sync_sim.mjs 用。照官方组件的行为来：
 * - 写入先在本机回声一次（hasPendingWrites=true、fromCache=false），云端确认后再来一次；事务没有回声
 * - 断网时打开页面，会先报一次「本机没有这份数据」（fromCache=true）
 * - 同一份数据还有排队的写入时，看到的是「云端 + 排队内容」，全部发完才算云端已确认
 * window.__net.slowGet：{ 文档名: 毫秒 }，单独读这一份时晚多久；window.__net.noGet：[文档名]，单独读这一份一直失败
 * window.__net.sdk：ok 正常 / hang 永远没回应 / slow 每次晚 11 秒；window.__net.rest：on / off
 * window.__net.budget：排队的写入最多发出去几份，用来模拟「补发到一半就关页面」（queued / sent 是计数）
 * window.__net.clash：直连带版本写入时，先被别的保存抢先几次；window.__net.condFail：直连带版本写入直接报这个错误码
 */
window.__net ??= { sdk: 'ok', rest: 'on', lat: 0 };
const net = window.__net;
net.queued = net.sent = net.condWrites = 0;
const cache = new Map();
const subs = new Map();
const rawFetch = window.fetch.bind(window);
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const DEL = { __del: 1 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gate = async () => {
  if (net.sdk === 'slow') await sleep(11000);
  else while (net.sdk === 'hang') await sleep(200); // 连接恢复后，排着队的写入会接着发，和官方组件一样
};
const read = async (id) => (await rawFetch(`/__fs/get?id=${id}`)).json();
const send = (id, op) => rawFetch(`/__fs/op?id=${id}`, { method: 'POST', body: JSON.stringify(op) }).then((r) => r.json());
// 真云端发回来的字段顺序和写进去时不一样，这里统一按字母排，免得测试放过「按文字逐字比对」的写法
const reorder = (x) =>
  Array.isArray(x) ? x.map(reorder)
  : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, reorder(x[k])])) : x;
const snap = (v, meta = {}) => ({
  exists: () => v != null,
  data: () => (v == null ? undefined : reorder(clone(v))),
  metadata: { fromCache: false, hasPendingWrites: false, ...meta },
});
const fire = (id, meta) => (subs.get(id) || new Set()).forEach((f) => queueMicrotask(() => f(snap(cache.get(id), meta))));
const patchLocal = (base, patch) => {
  const out = clone(base) || {};
  for (const [segs, v, del] of patch) {
    let t = out;
    for (const s of segs.slice(0, -1)) t = t[s] && typeof t[s] === 'object' ? t[s] : (t[s] = {});
    if (del) delete t[segs.at(-1)];
    else t[segs.at(-1)] = clone(v);
  }
  return out;
};
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const deep = (a, b) => Object.entries(b).reduce((o, [k, v]) => ({ ...o, [k]: isObj(v) ? deep(o[k] || {}, v) : v }), { ...a });
const toPatch = (p) => Object.entries(p).map(([k, v]) => [k.split('.'), v?.__del ? null : clone(v), v?.__del ? 1 : 0]);
let lastWrite = Promise.resolve();
const waiting = new Map(); // 每份数据还有几次写入在排队
const allow = async () => {
  while (net.budget !== undefined && net.sent >= net.budget) await sleep(100);
  net.sent++;
};
const write = async (id, next, op) => {
  cache.set(id, next);
  net.queued++;
  waiting.set(id, (waiting.get(id) || 0) + 1);
  fire(id, { hasPendingWrites: true });
  // 官方组件保证先写的先发，恢复连接后也不乱序
  const before = lastWrite;
  await (lastWrite = gate().then(() => before).then(allow).then(() => send(id, op)));
  waiting.set(id, waiting.get(id) - 1);
  await confirm(id);
};
const confirm = async (id) => {
  if (waiting.get(id)) return;
  const server = await read(id);
  if (waiting.get(id)) return;
  cache.set(id, server);
  fire(id);
};

export const deleteField = () => DEL;
export const initializeFirestore = () => ({});
export const getFirestore = () => ({});
export const enableNetwork = async () => {};
export const doc = (_db, _col, id) => ({ id });
const single = async (id) => {
  await gate();
  await sleep(net.slowGet?.[id] || 0);
  if (net.noGet?.includes(id)) throw Object.assign(new Error('模拟读不到'), { code: 'unavailable' });
  return snap(await read(id));
};
export const getDocFromServer = (r) => single(r.id);
export const getDoc = getDocFromServer;
export const setDoc = (r, d, o) =>
  o?.merge ? write(r.id, deep(cache.get(r.id) || {}, clone(d)), { merge: d }) : write(r.id, clone(d), { set: d });
export const updateDoc = (r, p) => write(r.id, patchLocal(cache.get(r.id), toPatch(p)), { patch: toPatch(p) });
export const runTransaction = async (_db, fn) => {
  const ops = [];
  const res = await fn({
    get: (r) => single(r.id),
    update: (r, p) => ops.push([r.id, { patch: toPatch(p) }]),
    set: (r, d) => ops.push([r.id, { set: d }]),
  });
  for (const [id, op] of ops) {
    await send(id, op);
    await confirm(id);
  }
  return res;
};
export const onSnapshot = (r, _opts, f) => {
  if (!subs.has(r.id)) subs.set(r.id, new Set());
  subs.get(r.id).add(f);
  void (async () => {
    await sleep(net.lat || 0);
    if (net.sdk === 'hang') f(snap(null, { fromCache: true }));
    await gate();
    if (!cache.has(r.id)) cache.set(r.id, await read(r.id));
    if (subs.get(r.id).has(f)) f(snap(cache.get(r.id)));
  })();
  return () => subs.get(r.id).delete(f);
};

// ── 直连通道（REST）；其他外网一律拦下 ──
const enc = (v) =>
  v == null ? { nullValue: null }
  : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } }
  : typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } }
  : typeof v === 'string' ? { stringValue: v }
  : typeof v === 'boolean' ? { booleanValue: v }
  : Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
const dec = (v) => {
  const [k, x] = Object.entries(v)[0];
  if (k === 'mapValue') return Object.fromEntries(Object.entries(x.fields || {}).map(([a, b]) => [a, dec(b)]));
  if (k === 'arrayValue') return (x.values || []).map(dec);
  return k === 'integerValue' || k === 'doubleValue' ? Number(x) : x;
};
window.fetch = async (url, init = {}) => {
  const s = String(url?.url || url);
  if (!/^https?:/.test(s) || s.startsWith(location.origin)) return rawFetch(url, init);
  if (!s.includes('firestore.googleapis.com') || net.rest === 'off') throw new TypeError(`模拟断网：${s.slice(0, 60)}`);
  const u = new URL(s);
  const id = decodeURIComponent(u.pathname.split('/').pop());
  if (init.method !== 'PATCH') {
    if (net.noGet?.includes(id)) return new Response('{}', { status: 503 });
    const { v, rev } = await (await rawFetch(`/__fs/rev?id=${id}`)).json();
    if (v == null) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify({ fields: enc(v).mapValue.fields, updateTime: String(rev) }));
  }
  const body = dec({ mapValue: JSON.parse(init.body) });
  const patch = u.searchParams.getAll('updateMask.fieldPaths').map((fp) => {
    const segs = fp.match(/`(?:\\.|[^`\\])+`|[^.]+/g).map((x) => (x[0] === '`' ? x.slice(1, -1).replace(/\\(.)/g, '$1') : x));
    const v = segs.reduce((t, k) => t?.[k], body);
    return [segs, v, v === undefined ? 1 : 0];
  });
  const ifRev = u.searchParams.get('currentDocument.updateTime');
  if (ifRev) {
    net.condWrites++;
    if (net.condFail) return new Response(JSON.stringify({ error: { code: net.condFail, status: 'UNAVAILABLE' } }), { status: net.condFail });
    if (net.clash > 0) {
      net.clash--;
      await send(id, { patch: net.clashPatch || [[['clash'], net.clash, 0]] });
    }
  }
  const r = await send(id, { patch, ifRev });
  // 真云端版本对不上时就是这样回的：400 + FAILED_PRECONDITION
  return r.ok ? new Response('{}') : new Response(JSON.stringify({ error: { code: 400, status: 'FAILED_PRECONDITION' } }), { status: 400 });
};
