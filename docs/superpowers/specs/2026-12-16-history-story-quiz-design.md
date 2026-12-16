# 历史故事馆配套练习册小测与通关闭环设计方案

> 日期：2026-12-16
> 分支：`history_stories_quiz_questions`
> 适用范围：希腊历史故事馆（三年级 47 课 + 四年级 44 课，共 91 课；未来按年级自动扩展至五年级）

---

## 1. 核心定位与系统边界

1. **忠于官方课本练习册，不高于课本、不硬凑题量**：
   - 全馆 91 课现有的 **475 道练习题**（已全量校验 0 错误）本身即对照官方历史练习册（`Τετράδιο Εργασιών`）与故事直白考点编写；每课有几道客观题就做几道（三年级每课 4–5 道，四年级每课 2–5 道）。
   - 无标准答案的开放思考卡（`prompt_card`）从必做判分流程中拆出，展示于完成客观题后的「💬 课本延伸想一想（可选）」彩蛋区。
   - 区块一（`g3-istoria-wb`）与区块三（`g4-istoria-wb`）维持原有的官方练习册变体与拔高静态大题库，不做改动。
2. **绝不新增新分、绝不污染黄金十二宫正确率 Combo**：
   - 沿用原有每日基础 20 分中的「历史故事 1 分 + 满 20 分 Combo 门禁」。
   - 做题记录**仅存在 `daily_missions[date].historyLog.trackCompletion[lessonId]` 中**，**不写入 `answer_log` 主刷题池**，不计入黄金十二宫 A/B/C 三轨精准连击与圣域道具。
3. **91 集全通关后保持每日打卡（预留五年级）**：
   - 进度统计按 `lessons` 中的 `grade` 动态分组（当前 3 / 4 年级，后续增加 5 年级 JSON 自动扩展）。
   - 全馆首轮全部通关后不取消每日历史打卡，自动提示「首轮已全通 · 复听巩固中（静待五年级上线）」，任选一集完成双语听读 + 练习题即可完成当日打卡。

---

## 2. 三步通关闭环与判分规则

### 2.1 当日任务点亮条件
同一集完成以下 **3 步**（允许当日分时段完成），自动点亮今日历史故事任务（`historyLog.listened = true`、写入 `episodeIds`、同步本课历史生词）：
1. 中文故事版 1.0× 原速完整播满 100%；
2. 希腊语磨耳朵版 1.0× 原速完整播满 100%；
3. 完成本集全部客观练习题并过关。

### 2.2 练习册小测过关机制
- **首答锁定**：选择题/判断题点击选项后立即锁定首答对/错并展示中文解析；连线题（`match`）记录是否出现错配（有错配记首答失误，仍允许完成剩余配对）。
- **答错轻闭环**：
  - 答错展示中文解析并触发 **4 秒精读倒计时锁**（防止盲点跳过解析）；
  - 首轮做完后，若存在答错题，自动进入「错题复考」仅重测刚才答错的题，全部改对清零即可过关。
- **防卡死底线（规则 B）**：
  - 每题保留「🚩 一键报错」（改写云端 `user_feedback_0` 分片，严格不泄露答案）与「⏭️ 跳过此题」；
  - 跳过上限：`objectiveCount >= 4` 最多跳过 1 题，`objectiveCount <= 3` 不可跳过（`maxAllowedSkips`）；超限时提示补做跳过的题，补齐即可过关。

---

## 3. 数据结构与涉及模块

1. `frontend/src/dbService.ts`：扩展 `DailyMissionRecord.historyLog.trackCompletion[lessonId]`，新增 `quizPassed`, `quizTotal`, `quizFirstTryCorrect`, `quizSkipped`, `quizPassedAt`。
2. `frontend/src/lib/historyQuizHelpers.ts`（新建纯函数与云端同步引擎）：
   - `splitLessonPractice`、`maxAllowedSkips`、`isEpisodeCompleteForDay`；
   - `applyHistoryStepToMission`（纯状态机，供单元测试与云端写入共用）；
   - `syncHistoryStepToCloud`（统一处理 `zh` / `el` / `quiz` 三步落库与历史词汇同步）；
   - `computeHistoryMasteryProgress`（按年级动态统计全馆累计通关进度）；
   - `formatHistoryQuizBadge` / `buildHistoryReportSummary`（日报文案与徽章格式化）。
3. `frontend/src/pages/student/HistoryPractice.tsx`、`useHistoryPlayer.ts`、`HistoryStoryHall.tsx`、`HistoryStoryHall.css`：
   - 播放器展示三步通关进度条；双语听完后自动展开并滚入「本集练习册小测」卡片，不再自动跳去下一集打断做题；
   - 书架顶部展示各年级累计通关进度，已通关集数标亮徽章。
4. `frontend/src/pages/student/DailyMissionHall.tsx`、`DailyStudyReport.tsx`、`exportStudyReport.ts`、`AdminDashboard.tsx`：
   - 首页卡片显示三步状态、练习首答对错、累计通关进度及全通后复听提示；
   - 日报四端（网页看板、纯文本复制、PNG 海报、PDF 打印）全部补齐今日练习册首答对错与累计通关进度。
5. `scripts/tests/test_history_quiz.mjs`：端到端逻辑、91 课数据校验、多步状态机、多年级扩展与黄金十二宫隔离自动化测试。
