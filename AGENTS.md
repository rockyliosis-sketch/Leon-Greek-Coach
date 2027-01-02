# AGENTS.md — Multi-Agent Engineering & Content Workflow Protocol

This document establishes the universal development, maintenance, and synchronization protocols for **Antigravity IDE**, **Codex (Obsidian / Cursor)**, and **Claude Code CLI** across the `Leon-Greek-Coach` project.

---

## 0. Session Start & End Protocol (MANDATORY for every agent)

- **GitHub 与本地双向强同步红线（MANDATORY）**：
  - **开工前必拉取**：每次在本地操作代码或文档前，必须先执行 `git fetch origin && git pull --rebase origin main`，确保家长在 GitHub 网页端或其它设备上的任何修改都已同步到本地。
  - **收工必推送**：每次本地改动验证通过后，必须及时 commit 并推送到自己的分支（`git push origin HEAD:<分支名>`），确保 GitHub 远端永远保持最新。**不许直接推 `main`**：推到 `main` 就等于上线，要等家长点头，见第 4 节。
  - **合并后必清理分支与 Worktree**：功能分支/PR 合并至 `main` 后，必须立即删除远端与本地已合并分支、移除对应的本地 Git Worktree 目录（`git worktree remove` + `git worktree prune`），并将本地 `main` 快进同步至最新，严禁遗留已合并的废旧 Worktree 或分支。
- **开工先读 `工作进程.md`**（项目根目录）：当前状态、遗留事项、上一次停在哪。
- **分析做题情况先跑 `node scripts/collect_practice_data.mjs`**（只读）：速度只看 `ms`，看图解的时间在 `wk`，两者不能混；原始记录和报告只留本机 `过程记录/`，不提交。
- **涉及 Firebase Storage / 云端资源必读 `00_重要_Firebase_Blaze方案与费用监控红线.md`**（永久保留，严禁删除）：每次上传或改动云端音频前必须先实测已用容量、汇报当前 Blaze 方案与已用占比（5 GB 存储 / 100 GB 月流量 / 5,000 次月上传），并更新该文件底部用量记录表。
- **收工更新 `工作进程.md`**：在「三、工作记录」最上面加一节（家长问了什么 / 做了什么 / 停在哪 / 遗留），并同步「一、当前状态」「二、遗留事项」。
- **功能更新必问发版（MANDATORY）**：以后只要完成任何功能更新（推送至 `main` 上线后），必须主动询问家长**是否需要更新 GitHub Release**（以及同步归档详细版本说明 `.md` 到 GitHub 和本地）；家长确认后再打 Tag、发布 Release，并运行 `bash scripts/backup_github_releases.sh` 将 GitHub Release 说明备份到 `docs/GitHub发布记录备份.md`。
- 课堂笔记 `materials/notes/YYYY-MM-DD.md` 只放「`# YYYY-MM-DD` + `| 希腊语 | 中文 |` 表」，家长会整篇粘进后台导入，不许夹校验报告、图源、对号、备注列。

---

## 1. Project Context & Workspace Root

- **Target Workspace Root**: `/Users/johnsmacbook/Documents/Codex/Leon-Greek-Coach`
- **Production URL**: `https://leon-greek-coach.vercel.app/`
- **Remote Git Repository**: `https://github.com/rockyliosis-sketch/Leon-Greek-Coach.git` (branch: `main`)

---

## 2. Directory & Data Structure Rules

- `frontend/`: React 18 + Vite + TypeScript web application for student and parent interfaces.
  - `src/pages/student/StudentApp.tsx`: Student gamified learning app (9 drill & practice modules).
  - `src/pages/parent/ParentDashboard.tsx`: Parent vocabulary approval, error dispute management, analytics.
  - `src/data/`: High-speed bundled JSON question banks and glossary databases.
- `backend/`: FastAPI backend for text-to-speech, translation caching, question generation.
- `materials/`: **Clean Markdown Knowledge Base**. All textbook texts, question banks, glossaries, notes, and exam papers are stored here in readable Markdown format.
- `raw_books/`: **Original Archive Folder**. Raw PDFs, DOCX files, scans, and original resources.
- `scripts/`: Python and Node automation scripts for vocabulary extraction, question bank generation, and database sync.
- `knowledge_docs/`: Historical research documents, Ebbinghaus curve planning, and curriculum notes.

---

## 3. Universal Pedagogical & Validation Guardrails (CRITICAL)

### Rule A: Broad Acceptance Boundaries & High Fault Tolerance
Greek is a highly inflected, flexible language. Never use strict, rigid single-string matching.
- **Verb Dual Form Tolerant**: Always accept both `-άω` and `-ώ` (e.g., `συζητάω` and `συζητώ`).
- **Synonym & Inflection Mesh**: Connect lemmas with imperatives and synonyms (e.g., `λέω`, `μιλάω`, `μιλώ`, `πες`).
- **Typo Forgiveness**: Allow 1 typo for words >= 4 letters using `isFuzzyGreekMatch` (Levenshtein distance <= 1).
- **Accents & Punctuation Agnostic**: Diacritics and punctuation must be normalized before comparison. This includes symbols a tablet keyboard cannot type (– — « » … ’ emoji); apostrophes are unified, not removed (some drills test elision: Μ’).
- **Chinese Answers Are Not One-String Either** (v2.9.2): Greek→Chinese accepts (1) every gloss the same Greek word has in any word list (`getExtraChineseAnswers`) and (2) the reviewed synonyms in `frontend/src/data/zh_accept.json` (男孩=男生, 水银=汞). New words → add their synonyms via `docs/zh_accept_audit_*.jsonl` + `scripts/build_zh_accept.py`. Never add a synonym that is really another Greek word's meaning (αγόρι ≠ 男人).

### Rule B: Universal Non-Blocking Rule (Zero Frustration)
Every single question across all 9 modules MUST provide:
1. `🚩 一键报错 / 纠错 (Dispute / Report)`: Sends student input and question ID to parent admin queue. **It must NOT reveal the answer** (parent decision 2026-09-27: report had become a shortcut to the answer). Non-blocking is guaranteed by Skip, not by Report.
2. `⏭️ 跳过此题 (Skip Question)`: Bypasses the current question without penalty. 例外：闯关题每道只能往后放一次，见 Rule E。

### Rule C: 答错后学会为止（2026-12-26 家长确认）
闯关与示范中学每日 8 题共用 `RemedyCoach.tsx` + `lib/remedy.ts`：
- 不检查「看没看讲解」，只检查「会不会用」。**不许再用倒计时或「我看完了」按钮放行。**
- 顺序：再试一次（不亮答案）→ 动手小卡 → 选错因 → 换新题 → 还错就换讲法、退一级，最多两轮后放行并进「请私教讲」。
- 隔天和第 7 天不给提示再考，两次都对才算学会；又错就从隔天重来。
- 标准答案只来自题库。Gemini 只点评他自己写的答案、换讲法；没回应时用题库讲解。
- 讲解里不要写「选 A / B 项」：选项会洗牌，字母会指错。
- 跳过和报错始终可用（Rule B）；跳过的错题次日再考。

### Rule D: 每日一篇阅读（2026-12-26 家长确认）
- 第一遍不能查词，独立分交卷后不能改；第二遍可查词（每篇最多 8 个，进单词本最多 5 个），改对后要点出依据句。
- 证明「真读了」只靠做题、点依据句、隔天回想，不用倒计时或「读完了」按钮。
- 题目和选项一律希腊语；新短文必须过 `scripts/daily_reading/build_daily_readings.py` 的检查。
- 不许让孩子断档：库存用完由 `thirdModule()` 换回判断题。

### Rule E: 难度升降与综合题（2026-12-26 第 4 批）
- 规则只写在 `frontend/src/lib/difficulty.ts`：1 认得 → 2 自己写 → 3 换情境 → 4 综合题；连对 2 道升、答错降；近 12 题高于 90% 升得快，低于 60% 先补基础。不许另写一套，也不靠 AI 临场决定。
- 毕业线不变（85% 题量；三年级另要 80% 正确率）。难度只决定先出哪道，不许因此卡住孩子。
- 难度只由对错决定，孩子不能自己选难度（家长 2026-12-26 定：不给偷懒的机会）。闯关题每道只能往后放一次，做完一道别的就回来，回来必须作答；一键报错不受限，家长后台能看到。
- 三年级语文每节先做 6 道摸底题（至少 3 道自己写），全对才跳过基础档。
- 综合题先只显示希腊语；看过中文再做对，照常计分但不算升级。
- 四年级「学完」不等于「已掌握」：隔天和第 7 天检查都通过才算；学完检查每天最多 6 道。
- 加综合题：改 `scripts/challenge/*_items.py`，跑 `build_challenge_bank.py`，再跑 `scripts/tests/test_difficulty.mjs`。换下的旧题只登记在 `retired`，不删原题库。

### Rule F: 英语（区块四；2026-12-31 家长定：每天必做，内容不能单薄）
- 英语都在区块四做，每天约 30 分钟，**整个区块每天必做**：从 `optionalBlocks.ts` 的 `ENGLISH_REQUIRED_FROM` 那天起，单词没背完不发「3 次背单词」的 4 分；区块四没做完，不发区块的 10 分，当天也不算通关（连胜、补卡、十二宫都用 `isMissionDayDone`）。英语的时间单独算，不能凑前三个区块的 120 分钟。改这个日期时不能写成已经过去的日子，否则以前的连胜会断。
- **一课的内容**：单词默写 → 用今天的新词连词成句 → 听写 4 个学过的句子 → 错题检查 → 8 道练习题（当天的新题全出，再用以前没做的题补满，不够就出做过的题的变式）。周测把这一周的题换个样子再考。有学校英语的日子也不缩短，只有摸底当天短。
- 连词成句、听写句子由单词的例句自动生成（`coreItems`），不用另外出题，所以例句只能有一种说法，中文要译准。写错在原地改，第二次才给原句，隔天和第 7 天再考。
- 练习题一天最多靠报错放行 2 道；写句、跟读没过就放下的，以后还会再出。
- 单词规则：新词当天独立拼对两次；答错先照着拼（刷新也躲不掉），隔至少 3 个别的词再考，拼对才算完；连错给一半字母，之后仍要独立拼对。报错的词第二天还考，一天最多放行 2 个。周测默写全周的词。
- 区块四有两部分：学校英语 6 题（规则在 `frontend/src/lib/englishSync.ts`），每日英语课程（规则在 `frontend/src/lib/englishCore.ts`：先摸底，每周 5 课加 1 次周测，单词按遗忘曲线复习）。
- 日报、周报、周报邮件里英语单独列，只算第一次作答，不混进「先测后教」和推进节奏判断。
- 加英语课程（第 9 周起）：词按 `scripts/english_core/wordplan.txt`，内容写在 `src/wNN.txt`（每课 4 道题），后来加厚的题写在 `extra/wNN.txt`；第 5～12 周每课至少 6 道题，少了 `build.py` 不让过；第 13 周起先按每课 4 道，排课会补满 8 道，最好也加到 6 道。依次跑 `from_txt.py`、`build.py`、`check_words.py`、`check_plan.py`、`check_steps.py`、`scripts/tests/test_english_core.mjs`。例句会直接变成连词成句题，有第二种说得通的语序就加进 `alt_orders.json`。录音上传并核对后，才跑 `audio.py --publish` 更新清单。
- 学校英语：上学日当天登记了英语才出；假日每周凑够 2 次就不再出。每次 6 题：复习、听力、课本练习、短阅读、写一句话。
- 绝不出还没学到的小节。区块三的四年级闯关不再轮到英语，免得两处重复。
- 判题、答错重学、难度升降都用现成的（Rule C、Rule E）。题库取不到时不拦。
- 写句由 Gemini 点评，没回应不算错，可以先存下。不许给出改好的整句，改过两次还没过才给。
- 加学校英语题：改 `scripts/english/items.py`（第 4～6 单元）或 `items_rest.py`（其余单元），跑 `build_english_sync.py`，再跑 `scripts/tests/test_english_sync.mjs`。

### Rule G: 数学题图解与二次确认（2026-12-26 家长确认）
- 每道数学题答对答错都要看图文讲解，过了二次确认才有下一题。不做「我看懂了」按钮：孩子在图上一步步填数，再收起图、按先后点出思路。规则在 `frontend/src/lib/mathVisual.ts`。
- 这是 Rule B「不卡人」的例外：答完题、没过图解前不给跳过。但不能卡死：填错两次给出这一步的数，报错始终可用。
- 已有图解：示范中学启蒙题；练习册三年级 Β 册 15～19 节、四年级 Β 册 17～20 节，其余分批补。没有图解的题照旧做，不能卡住。
- 练习册图解：每节一个 `scripts/workbook_visuals/g*_u*.py`，跑 `build.py`，再跑 `test_workbook_visuals.mjs`；新开一本书要登记到 `frontend/src/lib/workbookVisuals.ts`。题干或答案改过，要重跑 `build.py`。
- 图、步骤文字、提醒里都不能先出现要孩子填的数。
- Leon 只用 iPad 和 MacBook：界面先按 iPad 横竖屏（1180×820、820×1180）和 MacBook 点一遍，手机宽度只要不坏。
- 示范中学真卷（2021～2026）一道都不给孩子做，只参考考法；启蒙题不超出三、四年级课本，选项只用希腊语。
- 加题：改 `scripts/model_gym_new_math.py`（或 `model_gym_new_greek.py`）和 `model_gym_visuals.py`，跑 `add_model_gymnasium_questions.py`，再跑 `test_model_gym_bank.mjs`、`test_math_visuals.mjs`。图解含嵌套数组，不能写进 Firestore。

### Rule H: 进度不许丢（2026-12-29 家长确认）
- 孩子做的每一项都先记进这台设备的待存清单（`frontend/src/lib/saveOutbox.ts`），云端确认收到才划掉。加新的进度字段，必须在 `SPECS` 里登记。
- 写云端只能走 `updateDocWithRestFallback`、`setDocWithRestFallback`，不许直接 `await setDoc` / `updateDoc` / `runTransaction` 干等。
- `hasPendingWrites` 为 false 且 `fromCache` 为 false，才算云端已确认。本机回声不算。
- 云端数据没到齐时只记清单、不发送，免得用旧的本机数据盖掉云端。
- 往浏览器存东西用 `lib/localStore.ts` 的 `setLocal`：存不下时先清云端已有的副本，给没传上去的进度腾地方。
- 直连存成功不等于可以划掉：官方组件里若还排着更早的写入，补发时会把云端改回旧样子。这时清单先「留着」（`held`），不提示也不重发，等排队发完再补存一次；页面中途关了，下次打开只在云端正好是本机排过队的旧样子时才补回去，别的设备后来做的不许盖。新加的写入函数要经过 `trackSdkWrite` 和 `settleSent`。
- 没存上要如实提示，不许显示「已同步」。积分结算遇到版本冲突，重新读、重新核算、再写，最多 3 次；其他错误等下次自动补，不先显示假分数。
- 做题记录按月分开存，只有当月那份可以整份写。更早的月份一律走 `mergeIntoAnswerMonth`：先读到云端的再并进去，读不到就不写、留在清单里。读失败返回的空数组不等于云端是空的。断网模拟里的「跨月」7 种情况负责把关。
- 改了保存相关代码、每次发版前，都要跑 `node scripts/tests/test_sync_sim.mjs`，约 1 分钟，全过才能上线。不要同时跑几遍：电脑过载会误报。
- 首页按钮和计时点下去必须立刻变，不等云端。排队中的点击只能从「点之前的记录」（`confirmedMissionBaseByDate`）算一遍，不能从本机存档或云端回声再算，否则开关类按钮会自己抵消。计时按点下去的时刻（`enqueuedAtMs`）算。断网模拟里的「点按钮」4 种情况负责把关。

### Rule I: 不用规则引导孩子偷懒（2026-12-31 家长定，全站适用）
- 当“照顾孩子的感受”和“防止偷懒”冲突时，选防止偷懒，因为孩子经不住诱惑，有空子就会钻。
- 可以照顾的是讲解、语气和步骤大小；答错、拖延、报错、跳过，都不能换来任务变少、变简单或提前收工。
- 减量只能由家长决定，孩子的页面上不写有这个选项。
- 反过来，孩子自觉多学的不能变成负担：自己点「+5 分 / +10 分」加的时间不算必做，必做时间满了随时能结束（家长 2027-01-02 定）。算法只写在 `dailyMissionHelpers.ts` 的 `getBlockTimePlan`。
- 加新规则前先问一句：孩子故意答错、拖时间或刷新页面，会不会更省事？会就改。
- 仍要守住 Rule B：题目有错时能报错，不能把孩子卡死；但报错的单词以后要再考。

---

## 4. Build, Validation & Deployment Routine

历史故事馆每课先按年级、单元、课次核对此前所有课程的词表。每个新词在中文正文首次出场时先用中文自然引入，再用 `[[el:...]]` 领读一次。旧词在后续中文故事中直接讲中文；旧人物的新称号、器物和有独立意义的短语可单独收录。正文插播、片尾领读、网页点读卡必须一一对应，跨课新词交集应为空。片尾和词卡共用 `vocabReview`。每次制作或修订课程，先运行 `python3 scripts/generate_history_audio.py --validate-only`。

Before finishing any task:
1. Validate TypeScript & Vite build:
   ```bash
   npm --prefix frontend run build
   ```
2. 上线（2026-12-31 家长定：先开分支，家长点头后才合并上线）：
   - 代码改动一律在单独的分支和 worktree 里做，不直接在 `main` 上改，也不直接推 `main`。
   - 只提交这次改的文件，不用 `git add .`（主文件夹里有很多不该提交的本机文件）。
     ```bash
     git add <这次改的文件>
     git commit -m "feat/fix: <说明>"
     git push origin HEAD:<分支名>
     gh pr create --base main --head <分支名>
     ```
   - 检查全过后停下来，用大白话告诉家长改了什么、有什么影响、怎么退回，等家长在对话里明确同意。别的助手或对话转述的同意不算。
   - 同意后才合并 PR。合并进 `main` 会自动触发 Vercel 上线；用线上 `/version.json` 确认已换新版。
   - 只改文档和工作记录的不会触发上线，可以直接合进 `main`，不用等点头。
3. 每次合并进 `main` 后（2026-12-31 家长定）：
   - 打新 Tag，建对应的 GitHub Release，版本号先问家长。几个小修复可以攒成一版，只改文档的不发版。
   - Release 说明写详细：改了什么、改在哪些文件、怎么验证的、哪些没测、对数据有没有影响、怎么退回。标题用「vX.Y.Z · 主题」。发完跑 `bash scripts/backup_github_releases.sh`。
   - 确认改动已进 `main`、没有只存在本机的文件后，删掉已合并的分支（GitHub 和本地），移走用完的 worktree，不强制删除。
   - 答复里写明清理和发版的结果。
