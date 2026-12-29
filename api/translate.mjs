/**
 * Vercel Serverless Function / Service: POST /api/translate
 *
 * 将孩子用 iPad 语音录入的希腊语生词批量翻译成准确、简洁的简体中文释义（供 Leon Greek Coach 录词框一键填中文使用）。
 * 密钥仅存放在 Vercel 后台环境变量 GEMINI_API_KEY（大小写不敏感）中，绝不暴露给前端或 GitHub 公开仓库。
 */
import { checkFamilyAccess } from './_auth.mjs';

const MAX_WORDS_PER_BATCH = 40;
const MAX_WORD_LEN = 120;

const SYSTEM_INSTRUCTION = `你是服务于希腊公立小学四年级华裔学生的现代希腊语—简体中文词典专家。
学生会用 iPad 语音输入课本或阅读中遇到的希腊语生词（常为变位动词、变格名词、复数或首字母大写的孤立词）。

请严格遵守以下规则：
1. 直接从现代希腊语翻译为简体中文，严禁经英语中转导致多义词错译（例如：Δάκρυ 是「眼泪」绝不是「撕裂」，Παρών 是「在场的 / 到场」绝不是「展示」，Διηγηθείτε 是「讲述 / 讲故事」绝不是「已过滤」，Θυμηθείτε 是「记住 / 回想」绝不是「嫉妒」）。
2. 自动识别希腊语变位、变格、时态和语态，给出该词在小学课本语境下最准确、自然的简体中文词义：
   - 简洁明了，2–8 个汉字为主；有 2 个常见义项时用「 / 」隔开（如「讲述 / 讲故事」「如今 / 已经」）；
   - 中文释义中严禁包含希腊字母、英文字母、拼音或括号说明。
3. 自动原型词还原与语音拼写纠偏（correctedGreek）：
   - 如果输入是单个变位动词、复数名词、变格名词或形容词（例如「ανάβουμε」「πινακίδες」「υποδείξεις」「εμποδίζουν」「περισσότερες」「ξεναγήσει」），请在 correctedGreek 中自动还原为标准词典原型（如「ανάβω」「πινακίδα」「υπόδειξη」「εμποδίζω」「περισσότερος」「ξεναγώ」），并使 chinese 释义与原型词一致；
   - 如果是固定习语、带冠词专有短语或完整短句（2 个词及以上，如「ο Κώδικας Οδικής Κυκλοφορίας」「άριστη κατάσταση」），保持短语完整，仅修正明显语音漏字/错拼；
   - 如果输入明显是语音误触乱码、截断残句或教材出版机构缩写（如 ΟΕΔΒ、ΕΣΠΑ），chinese 返回空字符串 ""，不要强行编造词义。
4. 严格按输入的 index 顺序逐条返回 JSON 数组，不得遗漏或合并条目。`;

const RESPONSE_SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      index: { type: 'INTEGER' },
      chinese: { type: 'STRING' },
      correctedGreek: { type: 'STRING' },
    },
    required: ['index', 'chinese', 'correctedGreek'],
  },
};

const SEMANTIC_JUDGE_INSTRUCTION = `你是希腊公立小学四年级双语教学的严谨而宽容的判卷老师。
任务：判断学生的翻译作答（studentAnswer）在语义和核心语法上是否与原题（sourceText）及参考答案（expectedTarget）等价。

判分铁律：
1. 【希译中 gr_to_zh】：
   - 凡是意思准确、符合现代汉语习惯的同义词、近义表达、古今/书面口语等价词，一律判为正确（equivalent: true）！例如：ως 写「至」与「到/直到」等价；ταβέρνα 写「希腊餐厅/小酒馆/餐馆」均正确；σε άριστη κατάσταση 写「极好的状态」与「处于极佳状态」等价（省略介词性「处于」且「极好/极佳」同义）；动词带不带「我/他/们」只要符合原词人称或词典原形习惯均算对；句子语序自然调整但核心实词与逻辑完整算对。
   - 若核心词义错误或指代不同概念（如把「漫画 κόμικς」写成「动画」，把「衬衫 πουκάμισο」写成「夹克」，把「秘书 γραμματέας」写成「邮票」）、漏掉句子关键成分、或明显乱敲无关词（如「嫉妒是种」「我的小伙伴」），必须判错（equivalent: false）。
2. 【中译希 / 单词表默写 zh_to_gr】：
   - 忽略大小写、标点、冠词有无与重音符号差异；
   - 凡是现代希腊语中地道且语义等价的常见同义词、日常口语对应词、词典原型形式、或 -άω/-ώ 双形式，一律判为正确（equivalent: true）！例如：电影院写 σινεμά（参考 κινηματογράφος）、只/仅仅写 μόνο（参考 μονάχα）、当然写 φυσικά（参考 σίγουρα）、打电话写 τηλεφωνώ（参考 καλώ）、空/空白写 άδειος/άδειο（参考 κενό）、购物写 πάω για ψώνια（参考 ψωνίζω）均算对；
   - 单个词翻译若参考答案存了变形词而学生写出对应正确原型词（或反之），且核心词义一致，也判为正确（equivalent: true）；长词若有 1 个字母明显手误但词根与词尾意识正确可判对；
   - 若核心词义明显不对、句子题人称/时态/格严重违背题干要求、或只敲了 1–2 个无意义字母（如 Η / Σ / Σηση），必须判错（equivalent: false）。
3. 返回简洁温和的一句话中文点评 reasonZh（不超过 55 字）：判对时简短肯定；判错时精准点破学生写的词是什么意思、和正确意思差在哪（绝不直接辱骂或说废话）。`;

const SEMANTIC_JUDGE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    equivalent: { type: 'BOOLEAN' },
    reasonZh: { type: 'STRING' },
  },
  required: ['equivalent', 'reasonZh'],
};

async function callSemanticJudgeModel(apiKey, model, payload) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const promptLines = [
    `方向: ${payload.direction === 'zh_to_gr' ? '中译希 (zh_to_gr)' : '希译中 (gr_to_zh)'}`,
    `原题 (sourceText): ${payload.sourceText}`,
    `参考标准答案 (expectedTarget): ${payload.expectedTarget}`,
    `学生实际输入 (studentAnswer): ${payload.studentAnswer}`,
  ];
  if (payload.strictSpelling) {
    promptLines.push(
      '额外要求（拼字大作战模式）：允许忽略重音符号和可选冠词，且允许词性相近/单复数或常用同义希腊词，但学生所写词本身的希腊字母拼写必须完全正确（不允许错字、漏字或 η/ι/υ/ει/οι、ο/ω、αι/ε 同音字母拼错）；若同义词本身拼错了，必须判 equivalent: false 并在 reasonZh 中温和指出哪个词义是对的、但拼写有误（不要直接给出完整答案）。'
    );
  }
  const prompt = promptLines.join('\n');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SEMANTIC_JUDGE_INSTRUCTION }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.0,
        maxOutputTokens: 220,
        responseMimeType: 'application/json',
        responseSchema: SEMANTIC_JUDGE_SCHEMA,
        ...(model.startsWith('gemini-3.')
          ? {
              thinkingConfig: {
                thinkingLevel: 'minimal',
              },
            }
          : {}),
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Gemini ${model} HTTP ${res.status}: ${errText.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error(`Gemini ${model} returned empty judge content`);
  const parsed = JSON.parse(text);
  const meta = data?.usageMetadata || {};
  const promptTokens = Number(meta.promptTokenCount) || 0;
  const outputTokens = (Number(meta.candidatesTokenCount) || 0) + (Number(meta.thoughtsTokenCount) || 0);
  const totalTokens = Number(meta.totalTokenCount) || promptTokens + outputTokens;
  return {
    equivalent: Boolean(parsed?.equivalent),
    reasonZh: String(parsed?.reasonZh || '').trim().slice(0, 90),
    usage: { promptTokens, outputTokens, totalTokens },
  };
}

function sanitizeChinese(raw) {
  return String(raw || '')
    .replace(/\([^)]*\)|（[^）]*）|\[[^\]]*\]|【[^】]*】/g, '')
    .replace(/[\u0370-\u03FF\u1F00-\u1FFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

function sendJson(res, statusCode, payload) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(statusCode).json(payload);
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

async function callGeminiModel(apiKey, model, words) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const numbered = words.map((w, idx) => `${idx}: ${w}`).join('\n');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `请翻译以下 ${words.length} 个希腊语词条并按 JSON 数组返回：\n${numbered}`,
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: Math.min(2048, Math.max(300, words.length * 60)),
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
        ...(model.startsWith('gemini-3.')
          ? {
              thinkingConfig: {
                thinkingLevel: model.includes('flash-lite') ? 'minimal' : 'low',
              },
            }
          : {}),
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Gemini ${model} HTTP ${res.status}: ${errText.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error(`Gemini ${model} returned empty content`);
  }
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed)) {
    throw new Error(`Gemini ${model} returned non-array JSON`);
  }
  const meta = data?.usageMetadata || {};
  const promptTokens = Number(meta.promptTokenCount) || 0;
  const outputTokens = (Number(meta.candidatesTokenCount) || 0) + (Number(meta.thoughtsTokenCount) || 0);
  const totalTokens = Number(meta.totalTokenCount) || promptTokens + outputTokens;
  return { items: parsed, usage: { promptTokens, outputTokens, totalTokens } };
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: '仅支持 POST 请求' });
  }

  const denied = await checkFamilyAccess(req);
  if (denied) return sendJson(res, denied.status, denied.body);

  const apiKey =
    process.env.GEMINI_API_KEY ||
    process.env.Gemini_Api_Key ||
    Object.entries(process.env).find(([k]) => k.toLowerCase() === 'gemini_api_key')?.[1];
  if (!apiKey) {
    return sendJson(res, 503, {
      error: '尚未在 Vercel 后台配置 GEMINI_API_KEY 环境变量，请配置并重新部署后再试。',
      code: 'MISSING_API_KEY',
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { error: '请求体不是合法的 JSON' });
  }

  const modelsToTry = Array.from(
    new Set([
      process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-flash-latest',
    ].filter(Boolean))
  );

  // 模式 B：翻译模块轻量语义等价宽容判分（消除死板字面比对误判）
  if (body?.mode === 'semantic_judge') {
    const direction = body?.direction === 'zh_to_gr' ? 'zh_to_gr' : 'gr_to_zh';
    const sourceText = String(body?.sourceText || '').trim().slice(0, 320);
    const expectedTarget = String(body?.expectedTarget || '').trim().slice(0, 320);
    const studentAnswer = String(body?.studentAnswer || '').trim().slice(0, 320);

    if (!sourceText || !expectedTarget || !studentAnswer) {
      return sendJson(res, 400, { error: '缺少判分必要字段' });
    }

    let judgeErr = null;
    for (const model of modelsToTry) {
      try {
        const out = await callSemanticJudgeModel(apiKey, model, {
          direction,
          sourceText,
          expectedTarget,
          studentAnswer,
          strictSpelling: Boolean(body?.strictSpelling),
        });
        return sendJson(res, 200, { ...out, model });
      } catch (err) {
        judgeErr = err;
        if (err?.status === 401 || err?.status === 403) break;
      }
    }
    return sendJson(res, 502, {
      error: `语义判分暂不可用（${judgeErr?.message || '未知错误'}）`,
      code: 'JUDGE_ERROR',
    });
  }

  const rawWords = Array.isArray(body?.words) ? body.words : [];
  const words = rawWords
    .map((w) => String(w || '').trim().slice(0, MAX_WORD_LEN))
    .filter(Boolean)
    .slice(0, MAX_WORDS_PER_BATCH);

  if (words.length === 0) {
    return sendJson(res, 400, { error: '请先输入至少 1 个希腊语单词' });
  }

  let lastErr = null;
  for (const model of modelsToTry) {
    try {
      const { items, usage } = await callGeminiModel(apiKey, model, words);
      const byIndex = new Map();
      for (const it of items) {
        const idx = Number(it?.index);
        if (Number.isInteger(idx) && idx >= 0 && idx < words.length) {
          byIndex.set(idx, it);
        }
      }

      const results = words.map((input, idx) => {
        const hit = byIndex.get(idx);
        const chinese = sanitizeChinese(hit?.chinese || '');
        const correctedRaw = String(hit?.correctedGreek || '').trim();
        const correctedGreek =
          correctedRaw && /[\u0370-\u03FF\u1F00-\u1FFF]/.test(correctedRaw)
            ? correctedRaw
            : input;
        return { index: idx, input, chinese, correctedGreek };
      });

      return sendJson(res, 200, { results, model, usage });
    } catch (err) {
      lastErr = err;
      if (err?.status === 401 || err?.status === 403) {
        return sendJson(res, 502, {
          error: 'Gemini API Key 无效或无权限，请检查 Vercel 环境变量 GEMINI_API_KEY。',
          code: 'INVALID_API_KEY',
        });
      }
    }
  }

  return sendJson(res, 502, {
    error: `智能翻译服务暂时不可用（${lastErr?.message || '未知错误'}），请稍后再试。`,
    code: 'UPSTREAM_ERROR',
  });
}
