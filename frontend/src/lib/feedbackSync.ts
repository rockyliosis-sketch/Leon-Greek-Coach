/**
 * 孩子端一键报错 · 队列安全合并与 Firestore REST 直连编码辅助
 *
 * 解决两大线上问题：
 * 1. 旧标签页/息屏唤醒后，Firestore SDK `setDoc` 可能卡死在 WebChannel 挂起态，
 *    通过带家庭登录凭证的 REST GET + PATCH 直连兜底，彻底杜绝提交按钮无反应；
 * 2. 先与云端最新 `user_feedback_0` 按 id 合并（以云端已处理状态为准），
 *    避免隔夜未刷新的平板覆盖家长或定时巡检已处理的记录。
 */

export const MAX_RESOLVED_FEEDBACK_KEEP = 30;

export interface FeedbackQueueItem {
  id: string;
  questionId: string;
  greek: string;
  expected: string;
  userTyped: string;
  wordKey: string;
  reason: 'alt_answer' | 'bad_word' | 'other';
  note?: string;
  date: string;
  status: 'pending' | 'approved' | 'rejected';
  v?: string;
  resolvedAt?: string;
  adminNote?: string;
}

/** 学生输入是否是真答案（排除占位符，避免把「(学生一键报错)」批准成正确答案） */
export const isRealTypedAnswer = (t: string | null | undefined): boolean => {
  const s = String(t || '').trim();
  return s.length > 0 && !/^\(.*\)$/.test(s) && !/^（.*）$/.test(s);
};

/** 裁剪已处理的旧报错：保留全部未处理(pending) + 最近 N 条已处理记录 */
export const compactFeedbackQueue = (
  list: any[] | undefined,
  maxResolved = MAX_RESOLVED_FEEDBACK_KEEP
): any[] => {
  if (!Array.isArray(list)) return [];
  const valid = list.filter((it) => it && typeof it === 'object');
  const pending = valid.filter((it) => it.status === 'pending');
  const resolved = valid.filter((it) => it.status !== 'pending').slice(-maxResolved);
  return [...resolved, ...pending];
};

/**
 * 合并云端队列、本地队列与本次新增条目：
 * - 同 id 以云端为准（绝不把云端已 approved/rejected 的记录退回 pending）；
 * - 本地尚未同步上去的 pending 条目照样保留；
 * - 最后按规则裁剪：保留全部 pending + 最近 30 条已处理记录。
 */
export const mergeUserFeedbackLists = (
  remoteList: any[] | undefined,
  localList: any[] | undefined,
  newItem?: any,
  maxResolved = MAX_RESOLVED_FEEDBACK_KEEP
): any[] => {
  const byId = new Map<string, any>();
  const orderedIds: string[] = [];

  const pushEntry = (entry: any, overwrite: boolean) => {
    if (!entry || typeof entry !== 'object') return;
    const rawId = entry.id !== undefined && entry.id !== null ? String(entry.id).trim() : '';
    const id = rawId || `anon_${orderedIds.length}_${String(entry.questionId || '')}_${String(entry.date || '')}`;
    if (!byId.has(id)) {
      orderedIds.push(id);
      byId.set(id, entry);
    } else if (overwrite) {
      byId.set(id, entry);
    }
  };

  // 1. 先放入云端权威记录
  for (const item of Array.isArray(remoteList) ? remoteList : []) {
    pushEntry(item, true);
  }
  // 2. 补充本地未上云的新 pending 条目（同 id 不覆盖云端状态）
  for (const item of Array.isArray(localList) ? localList : []) {
    if (item && item.status === 'pending') {
      pushEntry(item, false);
    }
  }
  // 3. 追加本次新提交条目
  if (newItem && typeof newItem === 'object') {
    pushEntry(newItem, false);
  }

  const merged = orderedIds.map((id) => byId.get(id)).filter(Boolean);
  return compactFeedbackQueue(merged, maxResolved);
};

/** 通用 JS 值 -> Firestore REST API v1 Value 编码 */
export const toFirestoreRestValue = (v: any): Record<string, any> => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return { nullValue: null };
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) {
    return {
      arrayValue: {
        values: v.filter((x) => x !== undefined).map(toFirestoreRestValue),
      },
    };
  }
  if (typeof v === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, fv] of Object.entries(v)) {
      if (fv !== undefined) fields[k] = toFirestoreRestValue(fv);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
};

/** Firestore REST API v1 Value -> 普通 JS 值解码 */
export const fromFirestoreRestValue = (v: any): any => {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return String(v.stringValue);
  if ('arrayValue' in v) {
    return Array.isArray(v.arrayValue?.values)
      ? v.arrayValue.values.map(fromFirestoreRestValue)
      : [];
  }
  if ('mapValue' in v) {
    const out: Record<string, any> = {};
    for (const [k, fv] of Object.entries(v.mapValue?.fields || {})) {
      out[k] = fromFirestoreRestValue(fv);
    }
    return out;
  }
  return null;
};

/** 从 Firestore REST GET 响应中提取 user_feedback 数组 */
export const parseUserFeedbackRestDoc = (rawDoc: any): any[] => {
  if (!rawDoc || typeof rawDoc !== 'object' || !rawDoc.fields) return [];
  const parsed = fromFirestoreRestValue({ mapValue: { fields: rawDoc.fields } });
  return Array.isArray(parsed?.user_feedback) ? parsed.user_feedback : [];
};

/** 构造 user_feedback_0 的 Firestore REST PATCH 请求体与 updateMask */
export const buildUserFeedbackRestPayload = (
  list: any[],
  nowIso = new Date().toISOString()
): {
  fieldPaths: string[];
  body: { fields: Record<string, any> };
} => {
  const compacted = compactFeedbackQueue(list);
  return {
    fieldPaths: ['user_feedback', 'updatedAt'],
    body: {
      fields: {
        user_feedback: toFirestoreRestValue(compacted),
        updatedAt: toFirestoreRestValue(nowIso),
      },
    },
  };
};
