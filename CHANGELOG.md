# 🏛️ Leon Greek Coach — 版本更新日志 (Changelog)

本项目遵循 [Semantic Versioning (语义化版本规范)](https://semver.org/lang/zh-CN/)，每次重大修复与功能演进均配有详细的版本说明、Git Tag 标签与全套 Markdown 知识库档案备份。

---

## [2.58.2] - 2027-01-02

> 完整专题档案见：`docs/v2.58.2_版本更新说明_2027-01-02.md` · PR：[#67](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/67)

- **示范中学重学完点「下一题」立刻切题**（`ModelGymnasiumExamPanel.tsx`、`StudentApp.tsx`、`RemedyCoach.tsx`）：先切题渲染再在下一帧保存重学记录与「请私教讲」清单，并为 `StudentApp` 状态订阅增加签名守卫，消除点「下一题」时的 0.54～1.23 秒同步卡顿；`RemedyCoach` 的「下一题」按钮点下瞬间立刻锁定置灰。
- **示范中学专项统一改为「两步提交」＋切题 400ms 防穿透锁**（`ModelGymnasiumExamPanel.tsx`）：点选项只高亮选中（可改选），再点「确认提交」才判分，切题首 400ms 忽略惯性连点，根除因点「下一题」把下一题直接误判答错的问题。

## [2.58.1] - 2027-01-02

> 完整专题档案见：`docs/v2.58.1_版本更新说明_2027-01-02.md`

- **自己加的时间随时可以结束**（`dailyMissionHelpers.ts` 的 `getBlockTimePlan`、`DailyMissionHall.tsx`）：通关只看必做时间（原定分钟＋上一块欠下的），孩子点「+5 分 / +10 分」加的不算必做。必做时间没学满，仍然不能通关。

## [2.58.0] - 2026-12-31

> 完整专题档案见：`docs/v2.58.0_版本更新说明_2026-12-31.md`

- **英语课程写到第 32 周**：新增第 13～32 周，600 个词、400 道题、1,497 条录音。现在一共 880 个词、696 道题。
- **旧词积压多时先多复习**（`lib/englishCore.ts`）：积压超过 40、90、180 个，先复习 1、2、4 天再学一课新的；复习日最多 40 个词。
- **出题检查**：新增 `scripts/english_core/check_steps.py`，讲解里引用的英语原句必须真的在题目里。

## [2.57.0] - 2026-12-31

> 完整专题档案见：`docs/v2.57.0_版本更新说明_2026-12-31.md` · PR：[#61](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/61)

- **区块四英语整个每天必做**（2027-01-02 起，`optionalBlocks.ts`、`dailyMissionHelpers.ts`）：没做完不发区块的 10 分，当天不算通关。以前的日子不变。
- **每课加厚到约 50 格**（`englishCore.ts`、`EnglishSentenceTask.tsx`）：新增连词成句和听写句子，练习题固定 8 道，有学校英语也不缩短，周测考变式。
- **内容**：第 5～12 周新写 104 道题，新增 80 条录音。
- **不能靠敷衍过关**：练习题一天最多靠报错放过 2 道；没写好的句子以后再出。
- **日报**按部分列出英语题数和对错，写明今天做完没有。

## [2.56.0] - 2026-12-31

> 完整专题档案见：`docs/v2.56.0_版本更新说明_2026-12-31.md` · PR：[#60](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/60)

- **英语单词每天必背**（`lib/englishCore.ts`、`EnglishCorePanel.tsx`）：新词当天独立拼对两次；答错先照着拼，隔几个词再考到对；第二天先默写昨天的词；周测默写全周的词。
- **没背完不发「3 次背单词」的 4 分**（2027-01-04 起，`optionalBlocks.ts`、`dailyMissionHelpers.ts`），日报写明背完没有、哪些词写错过。
- **堵住能敷衍的口子**：报错的词第二天还考、一天最多放行 2 个；刷新躲不掉照着拼；跟读后要写出一个词。
- **不冤枉孩子**：单词首尾误带的符号不算错。
- **内容**：新增第 9～12 周，120 个词、80 道题、300 条录音；定好 32 周总词表 880 个词。

## [2.55.0] - 2026-12-31

> 完整专题档案见：`docs/v2.55.0_版本更新说明_2026-12-31.md`

- **新增区块四：英语加练**（`EnglishBlockPage.tsx`、`EnglishCorePanel.tsx`、`lib/englishCore.ts`）：每天约 20 分钟，选做，不影响连胜和积分。先摸底，再按每周 5 课加 1 次周测上课，内容有新词、听力、拼写、跟读、句型、写句、阅读和到期复习。首批 8 周、160 个词、112 道题、409 条录音。
- **学校英语 6 题搬到区块四**，不再占区块一、区块三的第 1 步。
- **日报、周报、周报邮件单独列出英语**，不影响前三个区块的统计。
- **英语写句遇到 AI 没回应时**，提示指向页面上真有的按钮。

## [2.54.3] - 2026-12-30

> 完整专题档案见：`docs/v2.54.3_版本更新说明_2026-12-30.md` · PR：[#55](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/55)、[#56](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/56)、[#57](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/57)

- **断网刚恢复就关页面，不再丢后面几题**（`lib/saveOutbox.ts`、`dbService.ts`）：直连已存好、但还有更早的写入在排队时，待存清单先留着；下次打开发现云端被改回旧样子就补回去，不盖掉别的设备后来做的。
- **跨月不再盖掉上个月的做题记录**：补存上个月的题时，先读云端那份再并进去；读不到就先不写。页面开着跨过月底零点，新月份的题也能照常存。
- **积分结算撞车会重试**：只在版本冲突时重新读、重新核算、再写，最多 3 次，不会重复加分。
- **断网模拟测试扩到 32 种情况**。

## [2.54.2] - 2026-12-30

> 完整专题档案见：`docs/v2.54.2_版本更新说明_2026-12-30.md` · PR：[#53](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/53)

- **计时、暂停、「私教课」按钮点下去立刻变**（`dbService.ts`）：同一次点击以前在显示时被算了两遍，开关类按钮自己抵消，要等云端存完才变，连接卡住时超过 10 秒。现在每次点击只算一遍。
- **计时按点下去的时刻算**：云端存得慢不再多记时间。
- **断网时暂停不会又跑起来**（`lib/missionRecovery.ts`）：背单词、旧笔记计时以本机的暂停为准。
- **断网模拟测试扩到 16 种情况**：新增 4 种「点按钮」，要求半秒内变样且不自己跳回。

## [2.54.1] - 2026-12-29

> 完整专题档案见：`docs/v2.54.1_版本更新说明_2026-12-29.md` · PR：[#47](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/47)

- **断网、连接卡死、刷新都不再丢进度**（新增 `lib/saveOutbox.ts`，改造 `dbService.ts`、`lib/missionRecovery.ts`）：15 类进度先记本机待存清单，云端确认才划掉，刷新后自动补传，且不盖掉其他设备的改动；所有云端写入都有时限和直连兜底；`hasPendingWrites` 的本机回声不再当成云端已确认。
- **没存上时如实提示**（新增 `SaveStatusBanner.tsx`、`lib/useUnsavedLabels.ts`）：超过 20 秒没存上，顶部显示并可手动重试，主页不再同时显示「已同步」；断网时的报错先存本机，联网后自动送出。
- **积分结算与换新版不再卡住**：结算加时限并核对版本，不会重复加分；换新版最多等 5 秒。
- **新增断网模拟测试** `scripts/tests/test_sync_sim.mjs`：12 种情况，发版前必跑。
- **同日补充：浏览器空间不够时自动腾地方**（[#50](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/50)，新增 `lib/localStore.ts`）：先清云端已有的本机副本，保住没传上去的进度；提示写明是浏览器存不下；完全存不进时任务计时也会在联网后补传。

## [2.54.0] - 2026-12-29

> 完整专题档案见：`docs/v2.54.0_版本更新说明_2026-12-29.md`

- **拼字大作战「方案 A」全面升级**（新增 `lib/spellingEngine.ts`，改造 `StudentApp.tsx`、`api/translate.mjs`）：题面前置词性/单复数徽章与词长（绝不剧透答案）；改整词自由拼写后点击「核对拼写」统一判题（提交前退格零惩罚，关闭遗留事项 #5），拼错时展示绿/黄/红逐字母定位反馈；接入家长白名单、自录词库同义词与规则单复数配对（`πινακίδα` ↔ `πινακίδες`）；同音字母与差 1 字母拼错本地硬拦截；完整合法同义词（如 `συνεργάζομαι`、`σήμα`）走 `/api/translate` `strictSpelling: true` 严格拼写语义校验兜底。
- **一键报错防卡死直连兜底与弹窗升级**（新增 `lib/feedbackSync.ts`，改造 `dbService.ts`、`StudentApp.tsx`、`index.css`）：新增 `saveUserFeedbackReliable`（先拉云端队列按 `id` 合并防旧页覆盖已处理记录 + SDK 超时自动切带家庭登录凭证的 Firestore REST GET/PATCH 直连）；弹窗升级为原生 `<dialog>`，新增可编辑「你认为对的答案」输入框、防连点、失败红字提示并保留留言重试、非阻塞页内绿条轻提示，修复拼字全局 `keydown` 穿透弹窗。
- **每日任务/闯关进度防刷新洗白 + 全链路超时 REST 兜底 + 非阻塞通关**（新增 `lib/missionRecovery.ts`，加固 `dbService.ts`、`StudentApp.tsx`）：持久化脏数据标记（`leon_dirty_mission_dates` / `leon_dirty_mastery_at`）+ 单调合并护栏，刷新页面或旧快照到达时绝不把已做完的区块与计时洗白并自动重传；`mutateMissionTimersAtomic` 事务增设 8 秒超时并降级 REST PATCH，同步加固 `saveSharedState`、`practice_progress`、`model_gym_mastery` 与 `missions_YYYY_MM` 镜像；移除模块通关全部阻塞式 `window.alert()`，先立刻切回主页再弹非阻塞多行庆祝/欠题横幅。
- **家长后台 6 分类标签页彻底隔离 + 补卡同步防卡死兜底**（改造 `AdminDashboard.tsx`、`index.css`、`firebase.ts`、`lib/makeupCheckIn.ts`、`DailyMissionHall.tsx`、`MakeupCheckInModal.tsx`、`MakeupApprovalPanel.tsx`）：左侧栏 6 大功能页严格分屏隔离并切页平滑滚顶、适配 iPad 竖屏、修复 Safari 原生灰框；开启 `experimentalAutoDetectLongPolling: true`，新增 `saveMakeupRequestsPatch` 超时 + REST PATCH 兜底，首页「同步中…」胶囊支持点击手动刷新重连。
- **新增回归测试**：`scripts/tests/test_spelling_and_feedback_sync.mjs`、`scripts/tests/test_mission_sync_recovery.mjs`，并扩充 `scripts/tests/test_makeup_checkin.mjs`。

## [2.53.0] - 2026-12-27

> 完整专题档案见：`docs/v2.53.0_版本更新说明_2026-12-27.md`

- **补卡申请与家长后台审批**（新增 `lib/makeupCheckIn.ts`、`MakeupCheckInModal.tsx`、`MakeupApprovalPanel.tsx`）：孩子可在首页一次多选漏打日期（如 12/26–12/27 童军活动）并写明原因申请补卡；家长在后台顶部提醒条可一键全部同意，也可进入「补卡与请假审批」标签页逐条审批、撤销或直接代补。
- **只保连胜不白加分**：家长同意后的补卡日无缝衔接「连续通关天数」「连续满分 Combo 倍率」「黄金十二宫 80% 精准连胜」，不虚增天数、不补发当天 20~40 XP；统一 `StudentApp.tsx` Combo 计算入口；周报每日出勤明细自动标注 `补卡保连胜`。
- **做题数据记录补全与分析脚本**（新增 `scripts/collect_practice_data.mjs`）：分离数学答题用时 `ms` 与看图解耗时 `wk`/`wk2`，补齐 `a`/`w`/`rt`/`v` 字段供复核与后续调优。
- **新增回归测试**：`scripts/tests/test_makeup_checkin.mjs`、`scripts/tests/test_practice_data.mjs`。

## [2.52.0] - 2026-12-26

> 完整专题档案见：`docs/v2.52.0_版本更新说明_2026-12-26.md` · PR：[#44](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/44)、[#45](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/45)

- **数学图解与思路确认**（新增 `lib/mathVisual.ts`、`MathWalkthrough.tsx`、`MathDiagramView.tsx`）：答对答错都要在图上填数，再按先后点出思路，才能做下一题。
- **练习册第一批图解**（新增 `lib/workbookVisuals.ts`、`question_banks/visuals/`、`scripts/workbook_visuals/`）：三年级 Β 册 15～19 节、四年级 Β 册 17～20 节，188 题 376 份；没有图解的题照旧能做。
- **示范中学启蒙题**：新增 61 道，停用 19 道超纲或太像真卷的旧题，152 道数学题全部有图解。
- **iPad 和 MacBook 排版**：图在左、步骤在右，填对后光标自动进下一空。
- **修复**：答完点跳过能躲开讲解；提醒和空格后面的话提前露数；模拟考“如图”题不显示图。
- **新增回归测试**：`test_math_visuals.mjs`、`test_workbook_visuals.mjs`、`test_model_gym_bank.mjs`。

## [2.51.0] - 2026-12-26

> 完整专题档案见：`docs/v2.51.0_版本更新说明_2026-12-26.md` · PR：[#41](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/41)

- **学校英语 6 题**（新增 `lib/englishSync.ts`、`EnglishSyncPanel.tsx`）：上学日在区块一、假日在区块三，按学校课本页码出题，不加总时长。
- **180 道新题**（新增 `question_banks/english_sync.json`、`scripts/english/`）：听力、短阅读、写句，覆盖四年级英语课本 10 个单元。
- **写句点评**：新增 `grade_english_sentence` 接口模式；没回应不算错，可以先存下。
- **不重复、不混淆**：区块三闯关不再轮到英语；英语错题不进希腊语易错本；日报、周报单独显示英语。
- **新增回归测试**：`scripts/tests/test_english_sync.mjs`。

## [2.50.0] - 2026-12-26

> 完整专题档案见：`docs/v2.50.0_版本更新说明_2026-12-26.md` · PR：[#37](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/37)

- **闯关难度自动升降**（新增 `lib/difficulty.ts`）：四级难度只由连对、答错决定，孩子不能手动选；毕业要求不变。
- **不能靠跳过躲难题**：闯关题每道只能往后放一次，回来必须作答；一键报错不受限。
- **124 道综合题**（新增 `question_banks/challenge_l4.json`、`scripts/challenge/`）：覆盖 48 节，每道配一道换新题。
- **摸底与已掌握**：三年级语文 6 道摸底全对可跳过基础档；四年级隔天和第 7 天检查通过才算已掌握。
- **修复**：小节学完或换阶段时，保留同一节已到期的错题复查。
- **新增回归测试**：`scripts/tests/test_difficulty.mjs`。

## [2.49.0] - 2026-12-26

> 完整专题档案见：`docs/v2.49.0_版本更新说明_2026-12-26.md` · PR：[#34](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/34)

- **每日一篇希腊语阅读**（新增 `DailyReading*.tsx`、`lib/dailyReading.ts`、`scripts/daily_reading/`）：12-27 起换掉「判断对错」；14 篇、70 题，库存用完自动换回判断题。
- **两遍读法**：第一遍不能查词，独立分交卷即定；第二遍可查词并点出依据句；隔天先回想上一篇。
- **日报**：新增阅读一行（独立分、用时、查词数），剩 4 篇起提醒补写。
- **新增回归测试**：`scripts/tests/test_daily_reading.mjs`。

## [2.48.0] - 2026-12-26

> 完整专题档案见：`docs/v2.48.0_版本更新说明_2026-12-26.md` · PR：#23、#25、#28、#30

- **正式登录页**（新增 `LoginPage.tsx`、`lib/familyAuth.ts`）：没登录时任何网址都只显示登录页；孩子账号进学习首页，家长账号进后台。旧后台密码作废。
- **数据保护**（`firestore.rules`、新增 `api/_auth.mjs`）：只有孩子、家长两个账号能写数据、用 Gemini 接口。
- **修复**：家长后台周报邮箱框总是空的，直接保存会清掉已存邮箱（`dbService.ts`、`WeeklyDiagnosticReportPanel.tsx`）。
- **新增回归测试**：`scripts/tests/test_family_auth.mjs`。

## [2.47.0] - 2026-12-26

> 完整专题档案见：`docs/v2.47.0_版本更新说明_2026-12-26.md` · Commit：`14f2b27` · PR：[#22](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/22)

- **答错不再立刻亮答案**（三、四年级闯关，示范中学每日 8 题）：再试一次 → 动手小卡 → 选错因 → 换一道新题；还错就由 Gemini 换个讲法、退回一道简单的，最多两轮。新增 `RemedyCoach.tsx`、`lib/remedy.ts`。
- **小卡覆盖全部 6,005 道主题目**：从已审过的讲解自动拆出（认关键词、选规则、补算式、自己推答案），算式先验算再出题。
- **错题考两次**：隔天和第 7 天，不给提示，两次都对才算学会。复查队列上限从 50 加到 160。
- **翻身题积分**：隔天做对 +1，第 7 天做对 +2，每天最多 +5。
- **家长后台新增「学会了几个」和「请私教讲」清单**。
- **修复**：答错后刷新页面，这道题会消失、也不再复查；几秒乱点也算闯关进度；一百多条讲解里的「选 A」因选项洗过牌而指错。

## [2.46.5] - 2026-12-25

> 完整专题档案见：`docs/v2.46.5_版本更新说明_2026-12-25.md` · Commit：`0226686` · PR：[#21](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/21)

- **错题与重复**（`dbService.ts`、`StudentApp.tsx`、新增 `practiceScheduling.ts`）：旧格式错题能正常销账；闪卡「忘了」的词答对后不再天天出；做错的语法题优先回来；错题回流排不上的顺延；修复续做少一题。
- **四年级热身 / 三年级补基**（`G4GlossaWarmupPanel.tsx`、`tieredGraduationEngine.ts`）：热身先出没做过的题；补基题改从已毕业小节抽，不再提前露出闯关题。
- **示范中学每日 8 题**（`ModelGymnasiumExamPanel.tsx`、新增 `modelGymExtension.ts`）：真题快用完时自动接上 16 册大题库拔高题。
- **新增回归测试**：`scripts/tests/test_practice_scheduling.mjs`。
- 版本号由家长指定，跳过 2.46.4。

## [2.46.3] - 2026-12-25

> 完整专题档案见：`docs/v2.46.3_版本更新说明_2026-12-25.md` · Commit：`0e01c44`

- **四年级语文 Β册题库**（`g4-glossa-wb-b.json` 及 Markdown 镜像）：改写 75 个题面的错误选项（含追问），正确项是唯一最长项的比例从 32%–40% 降到约 25%；正确选项、题目 `id` 与 `answerIndex` 不变。
- **防复发**：`test_no_cheat_guards.mjs` 与 `audit_choice_length_bias.py` 的选项长短检查加上这一册。

## [2.46.2] - 2026-12-25

> 完整专题档案见：`docs/v2.46.2_版本更新说明_2026-12-25.md` · Commit：`1a06732`

- **三年级语文题库**（`g3-glossa-wb-a.json`、`g3-glossa-wb-b.json` 及 Markdown 镜像）：改写 186 个题面的选项（含追问），正确项是唯一最长项的比例从 41%–47% 降到约 25%；删除 1 处选项里直接标出答案的「(λάθος)」；题目 `id` 与 `answerIndex` 不变。
- **防复发**：`test_no_cheat_guards.mjs` 与 `audit_choice_length_bias.py` 的选项长短检查加上这两册。

## [2.46.1] - 2026-12-25

> 完整专题档案见：`docs/v2.46.1_版本更新说明_2026-12-25.md` · Commit：`e800be8`

- **历史题库**（`g3-istoria-wb.json`、`g4-istoria-wb.json` 及 Markdown 镜像）：改写 367 个题面的选项（含追问），正确项是唯一最长项的比例从 62%–75% 降到约 25%；题目 `id` 与 `answerIndex` 不变。
- **防复发**：`test_no_cheat_guards.mjs` 新增选项长短检查；新增 `scripts/audit/audit_choice_length_bias.py`。

## [2.46.0] - 2026-12-25

> 完整专题档案见：`docs/v2.46.0_版本更新说明_2026-12-25.md` · Commit：`a2529bd`、`a2c5a84`

- **判题**（`holidayService.ts`、`adaptiveMasteryService.ts`、`exerciseGuards.ts`、`StudentApp.tsx`）：数学数字必须完全一致（修复 845 个题面误放）；语法说明不再当译文；AI 判对只算当次、不再自动写入白名单；AI 没回应不算错；判断题补做只剩一道时不再判反。
- **流程**（`settleMasteryQuestionOutcome`、`swapMainAndFollowUp`）：答错后「报错 / 跳过」按答错结算并次日复查；跨日复查的讲解与追问对应正确，旧复查题自动修复。
- **奖励与显示**（`goldSaintSanctuary.ts`、`DailyMissionHall.tsx`、`tieredGraduationEngine.ts`、`staticWorkbookBankLoader.ts`）：A / B / C 三轨正确率奖改为全天收尾后结算；修正四年级领先页数；题库更新及时到平板、加载失败可重试。
- **新增回归测试**：`scripts/tests/test_no_cheat_guards.mjs`（全库 12,010 题面自检）。

## [2.45.4] - 2026-12-24

> 完整专题档案见：`docs/v2.45.4_版本更新说明_2026-12-24.md` · Commit：`d291fa4`

- **根治单词表与各练习模块作答中途因前序错词毕业触发题池左移跳题变词（「风笛 `γκάιντα`」→「烧掉 `καίω`」）Bug**（`StudentApp.tsx`、`dbService.ts`）：
  - 新增 `activeSessionFrozenPoolRef`、`activeSessionItemMapRef` 与 `freezeModuleSessionPool`，进入模块即完整冻结当前题池对象序列，通关清空前绝不允许任何云端异步快照掉包当前题目；`handleCheckGlossary` 入口同步快照锁定 `targetWord`；
  - `applyMakeup` 全面接入第 4 参数全量候选池 `universe`（覆盖 `glossary_review` 全量已解锁词表及 6 大核心题池），确保跨刷新或补做模式下 100% 找回全部 `pinnedIds` 零左移；
  - `pastAnswerInsights` 对当日新毕业（`lastOkDate === 今日`）或新满 2 错（`wrongCount === 2 && lastDate === 今日`）的词条保持日内题池权重恒定、次日生效，并改用 `textSeed` 内容签名；`pickGlossaryForDate` 按 `B1 > A2 > A1` 对同形希腊词去重；
  - `dbService.ts` 补齐 `leon_mistake_ledger` 本地缓存读写并将 `this.mistakeLedgerData !== null` 纳入 `_shardsHydrated` 水合门禁。
- **修复希腊语时间（`10:00 π.μ.` / `μ.μ.`）、千分位数字、常用缩写及省音词被防乱码规则误拦 Bug**（`holidayService.ts`）：
  - `validateSeriousAttempt` 先剥离合法带点/无点缩写（`π.μ.` / `μ.μ.` / `π.χ.` / `μ.Χ.` / `κ.λπ.` / `χλμ.` 等）并保留省音符（如 `αλλ'`），再仅对独立希腊语实词逐词检测三连希腊字母 `/([α-ω])\1\1/` 与词尾双同辅音，彻底消除 `10:00` 拼成 `1000` 误触三连字符及 `μ.μ.` 拼成 `μμ` 误触无效辅音词尾的误报；`cleanGreekToken` 同步支持整点 `:00` 归一与 `π.μ.`/`μ.μ.` 可选时间词缀匹配。
- **新增专项回归测试**：`scripts/tests/test_glossary_and_greek_input_guards.mjs`。

## [2.45.3] - 2026-12-22

> 完整专题档案见：`docs/v2.45.3_版本更新说明_2026-12-22.md` · Commit：`07cbb87`

- **根治区块三「结营 BOSS 示范中学双主科模拟考」点继续冲刺死循环重发同一套 12 题 Bug**（`adaptiveMasteryService.ts`、`dbService.ts`、`AdaptiveMasteryArena.tsx`）：
  - 修复 `buildLocalFallbackMasteryPack` 存日志带 `loc_<scene>_<rawId>_<date>` 马甲而去重查裸号导致永远匹配不上的 Bug，新增 `extractCanonicalFallbackId` 统一还原原始裸题号并在 `model_gym_mastery` 持久化 `completedMockIds`；
  - 全局汇总 `completedMockIds` + 全量 `answer_log`（取消 240 条/仅答对截断）+ `tieredSections` 已做题号，所有新卷统一使用原始裸题号并同步镜像至 `sharedStateRef`，彻底杜绝连点重发原卷；同步修复其余兜底场景去重与续做未完卷判断。
- **无缝打通「240 题示范中学真题库 → 16 册 6,005 题大题库 `Extension` 拔高拓展题」进阶联考**（`staticWorkbookBankLoader.ts`、`adaptiveMasteryService.ts`）：
  - 新增 `pullUnseenExtensionMockQuestions` 与 `buildHybridMiniMockPaper`，优先抽跨区块全新示范中学真题思维题（同档轮次洗牌），某年级真题刷穿后自动跨单元抽取 16 册大题库未做过的 `Extension` 拔高拓展题接力。
- **云端无损清理 `2026-12-22` 37 条重复模考日志**：将今日后 3 轮重复记录标为 `extra: true`（全库 2,197 条零丢失），黄金十二宫与今日日报仅按第一轮真实 12 题核计。

## [2.45.2] - 2026-12-22

> 完整专题档案见：`docs/v2.45.2_版本更新说明_2026-12-22.md` · Commit：`c6073c5`

- **全站根除陈旧 `localStorage` 覆写云端分片风险**（`dbService.ts`、`ModelGymnasiumExamPanel.tsx`、`historyQuizSync.ts`、`textbookService.ts`、`AdminDashboard.tsx`、`StudentApp.tsx`）：
  - 新增 `getCurrentSharedState()`、`appendCustomVocabSafe()` 与 `appendUserFeedbackSafe()`，未水合时先拉取云端分片再安全增量追加，杜绝覆盖 `vocab_bank_0` / `user_feedback_0`；`textbookService.ts` 改为仅局部写入 `aiAssistCache` / `geminiUsageByDate`，严禁展开旧圈词覆写 `textbook_notes_0`；
  - `StudentApp.tsx` 与 `AdminDashboard.tsx` 旧版 `custom_vocab` 自动迁移写库加装 `_shardsHydrated` 门禁。
- **拔除希→中翻译微阅读违规 `+15 XP` 漏洞 & 统一原子结算**（`StudentApp.tsx`）：
  - 删除 `translation_gr_zh` 微阅读选项点击里绕过每日积分体系直加 `+15 XP` 的老代码；九大模块通关 `+4 XP` 与满分 Combo 全面改走 `settleDailyXpRewardsAtomic` 原子事务并对齐 `report_png` 日报导出门禁。
- **修复分仓模式下黄金十二宫 A/B/C 轨原子结算漏读 `answer_log` & 动态化 `LiveAccuracyBar` 目标题数**（`dbService.ts`、`DailyMissionHall.tsx`、`StudentApp.tsx`）：
  - `settleDailyXpRewardsAtomic` 事务内合并已水合 `assembled.answer_log` 供黄金十二宫精准结算；`DailyMissionHall.tsx` 自动结算增加 `_shardsHydrated` 门禁并补齐 `answer_log`、`gold_saint_sanctuary` 依赖；8 个模块 `LiveAccuracyBar` 分母改用实际题池长度。
- **云端无损修复 `2026-12-22` 8 条错标 `quiz_grammar` 日志**：将当日选择题穿插的 8 道语法题归回 `quiz_grammar`（总计 2,114 条零丢失），选择题还原 `21/30 (70%)`，语法特训还原黄金十二宫口径 `28/32 (88%)`。

## [2.45.1] - 2026-12-22

> 完整专题档案见：`docs/v2.45.1_版本更新说明_2026-12-22.md` · Commit：`0ee6b7f`

- **彻底隔离 `quiz_grammar` 日志，根治「单元语法特训刚打开就错 8 题」**（`StudentApp.tsx`、`goldSaintSanctuary.ts`、`dailyReportData.ts`、`weeklyReportEngine.ts`）：
  - 智能选择题（`quiz`）穿插的语法题改记为独立键 `quiz_grammar` 并归入 `quiz`（`['quiz', 'cloze', 'quiz_grammar']`）进度条、锁卡正确率、沙漏撤销与黄金十二宫考核，不再串入 `grammar_drill`。
- **单飞合并写入队列 + 刷新抗丢保护，根治「示范中学双主科做完刷新清零」**（`dbService.ts`、`StudentApp.tsx`、`ModelGymnasiumExamPanel.tsx`）：
  - `answer_log` 升级为 `enqueueAnswerLogCloudSync` 单飞合并写入并跳过无变化的 `model_gym_state` 冗余写入，`savePracticeModuleProgress` 改为本地 0ms 落盘 + 云端 `1.5s` 防抖合并（`pagehide`/`visibilitychange` 强刷），彻底消灭快答刷题时 Firestore 写入队列积压 2.5 分钟的问题；
  - 新增持久化 `leon_pending_completed_modules` 与 `leon_cleared_practice_keys`，通关瞬间同步冲刷 `answer_log` 与打卡态，重载后自动补传未落云数据且严禁复活已完成模块的过期 `locked_daily` 断点；`ModelGymnasiumExamPanel` 接入云端合并断点、晚到达完成态自动切自由加练区，并在通关卡展示云端同步状态条。
- **修复圣域「时空逆转沙漏」余额被未水合首页覆盖回初始值的暗病**（`dbService.ts`、`DailyMissionHall.tsx`）：
  - 补齐 `gold_saint_sanctuary` 本地持久化与内存覆盖，`DailyMissionHall` 圣域礼包发放严格收口至 `dbStatus === 'connected-server' && sharedState._shardsHydrated`。

## [2.45.0] - 2026-12-20

> 完整专题档案见：`docs/v2.45.0_版本更新说明_2026-12-20.md` · Commit：`68779ae`

- **全站确立「复习计入正确率，预习/超前不计入正确率」统一原则（覆盖平日 / 周末单休 / 长假全模式）**（`goldSaintSanctuary.ts`、`tieredGraduationEngine.ts`、`G4GlossaWarmupPanel.tsx`、`AdaptiveMasteryArena.tsx`、`DailyMissionHall.tsx`、`LevelRulesModal.tsx`、`DailyStudyReport.tsx`、`exportStudyReport.ts`）：
  - **预习与四年级超前彻底摘除正确率包袱**：黄金十二宫考核移除 `g4_warmup`、`adaptive_frontier`、`hb3_preview`、`hb3_reading_history`；四年级阶梯超前取消 80% 正确率门槛与刷分重测循环（完成 ≥85% 题量并读懂讲解/追问即推进）；四年级热身取消 75% 拦截并支持看懂讲解后一键解锁；两处界面均隐藏 `LiveAccuracyBar` 改为温和的紫色探索进度条；日报与 PNG/PDF 导出不再对四年级超前标红/标黄；
  - **复习与实战验收全部精准计入**：保留三年级阶梯（≥85%/80%）、`/practice` 九大模块与长假结营模考 `adaptive_mock` 严格考核，并修复区块一假日新词 60 题复习此前 5 个小类 ID 前缀未对齐（`m_/sp_/gz_/zg_/gs_`）导致漏算的 Bug；
  - 配套 39 项黄金十二宫与复习/预习边界回归断言 `scripts/tests/test_gold_saint_sanctuary.mjs` 全量通过。

## [2.44.7] - 2026-12-20

> 完整专题档案见：`docs/v2.44.7_版本更新说明_2026-12-20.md` · Commit：`3963156`

- **全局「计时器暂停/未开启做题二级确认弹窗」防漏计时保护**（新增 `timerExerciseGuard.ts`，升级 `GlobalTimerWidget.tsx`、`DailyMissionHall.tsx`、`StudentApp.tsx`、`HistoryStoryHall.tsx`、`DailyFlashcardModal.tsx`、`InlineOnlineVocabDeck.tsx`、`ModelGymnasiumExamPanel.tsx`）：
  - 当全站无任何计时器运行时，只要 Leon 在三大区块向导、`/practice` 九大刷题模块（含示范中学模拟考）、历史故事小测或每日 3 次背词闪卡中开始点击作答、敲键盘输入或进入刷题模块，即拦截当次误作答并弹出置顶二级确认窗（区分「已暂停 + 原累计时长」与「尚未开始」双态，并支持一键切换其他已暂停计时器）；
  - 点击「▶️ 确认继续/开始计时」（或按回车）同步唤醒 iPad 锁屏计时条并原子开启云端计时；点击「暂不计时，继续做题」则在本次暂停会话同区域内不再打扰，待下次暂停或跨设备暂停后自动重新布防；
  - 已完成区块回看、iPad 滑动滚屏、顶部/底部导航、悬浮计时器自身及后台 `/admin` 均零打扰，配套 11 项单元测试 `scripts/tests/test_timer_exercise_guard.mjs` 全量通过。

## [2.44.6] - 2026-12-19

> 完整专题档案见：`docs/v2.44.6_版本更新说明_2026-12-19.md` · PR：[#20](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/20)

- **单词连连看满编 20 词（4 组 × 5 词）并杜绝 1–2 词残缺尾组**（`StudentApp.tsx`）：`MATCHING_PER_DAY` 由 `16` 调为 `20`，增加 `+4` 词池冗余缓冲与余 1–2 词尾组收拢保护。
- **历史故事馆跨设备 / 跨天 / 手机 Chrome 锁屏后台播放同步全修复**（`useHistoryPlayer.ts`、`historyQuizEngine.ts`、`historyQuizSync.ts`、`HistoryStoryHall.tsx`）：
  - 引入真实墙钟 `lastWallMsRef` 联合校验，解决手机 Chrome 锁屏/后台播放因 `timeupdate` 节流被防快进误杀而无法上传云端的问题（同时保持防快进严守）；
  - 新增 `aggregateLessonCloudProgress` / `resolveEpisodeStepStatus` 跨天跨设备聚合与承接未通关集的双语收听与小测状态，书架优先展示云端双语进度；
  - `syncHistoryStepToCloud` 改用 Firestore 原子事务 `mutateMissionTimersAtomic`，彻底消除多设备并发覆盖。

## [2.44.5] - 2026-12-18

> 完整专题档案见：`docs/v2.44.5_版本更新说明_2026-12-18.md` · PR：[#19](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/19)

- **修复手机 / 平板（含 iPadOS）高清 PNG 日报导出异常，新增「一键存入相册 / 发到微信」预览弹窗**（`exportStudyReport.ts`、`DailyStudyReport.tsx`）：
  - 画布按 `13,500,000` 安全像素上限与 `8192px` 单边上限动态缩放，严守 iOS/iPadOS WebKit `16,777,216` 像素硬上限并改用 `canvas.toBlob`（异常空图自动降级 `1x` 重绘）；
  - `isTouchMobileOrTablet()` 兼容 iPadOS 13+ 桌面模式 UA（`Macintosh` + 多点触控），电脑端保持一键下载，平板/手机弹出高清预览窗，提供直接点击手势内唤起系统分享面板的「存入相册 / 发到微信」主按钮与长按存图兜底；
  - 顺带修复 PDF 打印弹窗相对路径图片与复制文本移动端降级。

## [2.44.4] - 2026-12-18

> 完整专题档案见：`docs/v2.44.4_版本更新说明_2026-12-18.md` · PR：[#18](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/18)

- **假期模块「④ 希译中 / ⑤ 中译希」、区块三中文预习及阶梯闯关全量打通 AI 语义等价判卷**（`holidayService.ts`、`HolidayBlock1Panel.tsx`、`HolidayBlock3Panels.tsx`、`adaptiveMasteryService.ts`、`api/translate.mjs`）：
  - 新增统一 `judgeSemanticTranslationOnline`（复用 `/api/translate` `mode: 'semantic_judge'`，含 5 秒超时、内存缓存与 Token 统计）；
  - 假期「④ 希译中」「⑤ 中译希（单词/短语）」及区块三中文预习在本地字面未命中时自动走 AI 语义判卷，彻底消除「极好的状态 vs 处于极佳状态」「每天早上我们不跑步去学校 vs 每天早晨我们去上学都不奔跑打闹」等死板字面误判，同时严守「动画 ≠ 漫画」等核心词义边界；
  - 顺带修复 `adaptiveMasteryService.ts` `short_zh` 调用 `/api/translate` 参数字段错配导致静默 HTTP 400 的隐藏 Bug。

## [2.44.3] - 2026-12-18

> 完整专题档案见：`docs/v2.44.3_版本更新说明_2026-12-18.md` · PR：[#17](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/17)

- **修复防乱按校验 `validateSeriousAttempt` 误拦 `κόμικς` 等外来词双辅音词尾**（`frontend/src/lib/holidayService.ts`）：
  - 希腊语校验最前置增加正确答案 / 宽容匹配直接放行（`cleanU === cleanExp || isLenientGreekMatch(s, expectedSample)`），杜绝答对反被防乱按误拦；
  - 将词尾双辅音拦截收窄为仅拦 3 连同字母（`ααα`）与词尾相同辅音连按（`γβηκκ / μασς`），放行 `κόμικς / σάντουιτς / τεστ / κλαμπ / φιλμ / παζλ / πάρκινγκ / κάμπινγκ / ντραμς / στρουμφ` 等现代希腊语外来词；
  - 左手区连按规则放行常见真实短词 `σας / ας / φας / φαξ`（全库 `12,237 / 12,237` 独立希腊语词条自检 100% 通过）。

## [2.44.2] - 2026-12-16

> 完整专题档案见：`docs/v2.44.2_版本更新说明_2026-12-16.md` · Commit：`a84e546`

- **根治全站「答错退回/刷新洗白 + 做完不锁卡 + 4 秒丢错题 + 自由加练稀释正确率」5 处漏洞**（`dbService.ts`、`AdaptiveMasteryArena.tsx`、`adaptiveMasteryService.ts`、`StudentApp.tsx`、`ModelGymnasiumExamPanel.tsx`、`G4GlossaWarmupPanel.tsx`、`HistoryPractice.tsx`、`historyQuizEngine.ts`、`DailyMissionHall.tsx`）：
  - **区块一 / 三阶梯闯关首答判错即锁账**：`handleSubmitProbe` 答错瞬间同步写入 `answer_log` 与 `lockedProbeWrong`，刷新或切走再返回直接恢复在讲解 + 变式追问阶段，绝不退回原题白嫖首答对；
  - **区块二 `/practice` 9 大模块全量防洗白 & 消灭 4 秒刷新丢失**：`logAnswer` 同步立即写入 `localStorage` 并缩短云端同步至 `800ms` + 切页/刷新强刷，彻底堵死 4 秒丢错题窗口；连连看、拼字（错 >1 键）、智能选择、判断对错、希译中、中译希、单词表默写首次失误或点击查看答案瞬间落盘 `failedIds`，退回大厅或刷新再答对仍记为首答错；补齐微阅读入账；
  - **今日完成即锁卡 & 自由加练彻底隔离**：`/practice` 8 大核心模块当日完成后锁定为 `🔒 今日已锁定 · 正确率 XX%` 并禁用重进与刷新自动恢复，移除学生端首页「清除今日打卡」按钮；示范中学双主科必做 8 题锁账，自由加练区标为 `extra: true` 不计入今日正确率进度条与黄金十二宫；
  - **四年级 6 题热身 & 历史故事馆首答防洗白**：四年级热身首次核验（无论是否 ≥75%）即锁定首答 6 题入账，订正不覆写/不追加日志，通关后禁用重复提交；历史故事馆小测首次点击即落盘本地草稿防中途刷新洗白，移除跳过补做屏「从头重做」按钮，已通关后再练一遍永不覆盖首次首答正确率。
- **全站统一打通「🔄 时空逆转沙漏」单题撤销重做**（`goldSaintSanctuary.ts`、`AdaptiveMasteryArena.tsx`、`StudentApp.tsx`、`ModelGymnasiumExamPanel.tsx`、`dailyReportData.ts`、`weeklyReportEngine.ts`）：新增纯函数 `consumeHourglassInSanctuary`，在阶梯闯关、`/practice` 核心模块及示范中学必做 8 题的 `LiveAccuracyBar` 统一提供沙漏重做入口（觉醒黄金十二宫 ≥3,401 XP 且背包有余量、每题限 1 次），真正将刚产生的错题记录标为 `hg: true` 撤销，黄金十二宫与日报/周报自动排除 `hg`（十二宫同时排除 `extra`）。

## [2.44.1] - 2026-12-16

> 完整专题档案见：`docs/v2.44.1_版本更新说明_2026-12-16.md` · PR：[#16](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/16)

- **历史故事馆「双语 100% + 官方练习册小测」三步通关闭环**（新增 `historyQuizEngine.ts`、`historyQuizSync.ts`，升级 `dbService.ts`、`useHistoryPlayer.ts`、`HistoryStoryHall.tsx`、`HistoryStoryHall.css`、`DailyMissionHall.tsx`、`dailyMissionHelpers.ts`、`LevelRulesModal.tsx`）：忠于官方课本练习册启用全馆 91 课现有 475 题（422 客观题 + 53 可选思考卡），同一集须集齐「中文版 100% + 希腊语版 100% + 练习册小测过关」自动点亮每日历史任务（沿用原有每日 1 分 + 满 20 分门禁，不新增新分）；双语播完后自动展开并滚入小测不跳集打断。
- **首答锁定、4 秒解析锁、错题复考与报错分片修复**（`HistoryPractice.tsx`）：选项点击锁定首答对/错、连线失误如实记录、答错触发 4 秒中文解析精读锁并在首轮末尾仅复考错题清零、跳过上限按题量控制（4–5 题限跳 1 题、2–3 题不可跳过）；开放思考卡拆至末尾可选彩蛋区；一键报错迁移写入现行云端分片 `user_feedback_0`（严禁泄露答案）。
- **彻底隔离黄金十二宫 & 四端学习日报补全干货 + 多级累计通关进度**（`DailyStudyReport.tsx`、`exportStudyReport.ts`、`AdminDashboard.tsx`）：成绩仅存 `historyLog` 绝不写入 `answer_log`，彻底不参与黄金十二宫 A/B/C 轨；网页/纯文本/PNG 海报/PDF 四端日报同步展示今日练习首答正确率与分年级累计通关进度；91 集全通后保持每日复听巩固打卡，并按年级动态预留五年级历史无缝扩展。

## [2.44.0] - 2026-12-15

> 完整专题档案见：`docs/v2.44.0_版本更新说明_2026-12-15.md` · PR：[#15](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/15)

- **黄金十二宫专属精准连击（A/B/C 三轨）+ 三大圣域道具 + 全站实时正确率条**（新增 `goldSaintSanctuary.ts`、`LiveAccuracyBar.tsx`，接入 `DailyMissionHall.tsx`、`StudentApp.tsx`、`AdaptiveMasteryArena.tsx`、`LevelRulesModal.tsx`）：`3,401 XP` 觉醒 **A 轨**（累计 ≥75% 有效部分 3/5/7/10 个分别 +1/+1/+1/+2，封顶 5 分）+ **B 轨**（全天综合 ≥80% +2 / ≥88% +3，封顶 5 分）+ **C 轨**（每日 80% 精准连胜 Combo 连续第 2 天起 +2/天，最高 +20/天）；晋级赠送三大圣域道具（沙漏第 1 宫 10 个起每升 1 宫 +5、护盾第 1 宫 1 个起每升 1 宫 +1、雅典娜续命火种第 3 宫起送 1 个每升 2 宫 +1）。
- **历史故事馆双语 100% 原速听读加固**（`useHistoryPlayer.ts`、`HistoryStoryHall.tsx`、`DailyMissionHall.tsx`）：移除首页手动选集打卡，锁定 `1.0×` 原速并禁快进，同一集中/希双语均真实播满 100% 自动点亮今日历史故事徽章并同步生词。
- **全站无 `< 6 题` 碎块、区块一/三 10 题门禁与学科均衡对齐学校进度**（`ModelGymnasiumExamPanel.tsx`、`G4GlossaWarmupPanel.tsx`、`tieredGraduationEngine.ts`、`adaptiveMasteryService.ts`）：示范中学双主科扩至 8 题（4 数 + 4 语）并加 10 秒纯希腊语读题引导；区块三热身扩至 6 题；区块一/三设每日 ≥ 10 题通关门禁；三年级优先补齐语史、四年级自动对齐学校当前页码；修复 `due48hQueue` 丢失 Bug 与错题追问门禁。
- **日常刷题减老增新、AI 判卷补齐与私教《B 册》升级**（`StudentApp.tsx`、`api/translate.mjs`、`QuickVocabRecorder.tsx`、`DailyMissionHall.tsx`）：压缩老熟词并按词龄分流题型，将三年级语/史核心题注入语法特训；拼字允许 1 次手误独立拼对即过关；开放默写新增诚实「我忘了」按钮；单词表默写补齐 Gemini AI 语义宽容判卷；录新词自动还原原型与全库去重；私教课聚焦《B 册》并支持记录额外补充内容与一键同步推进页码。
- **云端词库与死队列大扫除、暗病修复及定期学情抓取体系**（新增 `scripts/clean_cloud_vocab_and_queues.mjs`、`scripts/generate_learning_audit.mjs`，升级 `InteractiveTextbookViewer.tsx`、`weeklyReportEngine.ts`、`WeeklyDiagnosticReportPanel.tsx`）：无损合并 90 条重复词与清理 6 条脏词条、清理 73 条数学死回流与 60 条旧版队列、修复数学预习串抓语文版权页与背词计时器漂移，建立定期学情复盘与错题巩固清单流水线。

## [2.43.0] - 2026-12-15

> 完整专题档案见：`docs/v2.43.0_版本更新说明_2026-12-15.md` · PR：[#14](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/14)（含前置修复 [#12](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/12)、[#13](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/13)）

- **黄金十二宫全套 12 宫开屏视频上线 + 晋升全片加冕**（`saintSplashConfig.ts`、`GoldSaintSplashOverlay.tsx`、`DailyMissionHall.tsx`）：12 部定稿视频压缩为 720p H.264 `+faststart`（合计 56.31 MB）全部上传 Firebase Storage 并通过 12/12 公网直链校验，清理早期 `portrait_01_pisces.webp`；跨入 `3,401 XP` 后每次打开自动播放当前宫位 3.5 秒开屏，实时晋升新宫自动触发完整版觉醒大片。
- **取消下一宫视频剧透，升级为「动态星图原画封印预览」**（`GoldSaintSplashOverlay.tsx`、`LevelRulesModal.tsx`、`frontend/public/images/saint_splash/cards/*.webp`）：12 张指定中/尾帧压制为 `1600×900` 同源 WebP，下一宫严格不挂载 `<video>`，呈现 Ken Burns 缓推镜、鎏金扫光、实时星座粒子 Canvas 与解封充能铭牌。
- **每级专属圣域荣誉信纸三端统一**（新增 `reportStationeryTheme.ts`，升级 `exportStudyReport.ts`、`DailyStudyReport.tsx`）：黄金十二宫 12 宫各自配有独立纸色、双线鎏金框与四角星饰、`968×544` (16:9) 超大电影表头画作、悬浮充能勋章卡与页脚星座印鉴；基础 6 大段位同步升级专属色系与星标信纸，覆盖 PNG 长图、PDF 打印与网页端报告。
- **黄金十二宫 `+100 XP` 严格递增分数曲线**（`levelSystem.ts`）：1→12 宫跨度严格按 `500 → 1,500 XP` 每级递增 100 分，第 12 宫双子座撒加门槛升级至 `14,401+ XP`。
- **含前置核心稳定性修复**：PR #12（根治拼字与全站切题首帧闪现下一题答案）与 PR #13（根治 `/practice` 刷新进度乱跳与分片水合抢跑）。

## [2.42.2] - 2026-12-08

> 完整专题档案见：`docs/v2.42.2_版本更新说明_2026-12-08.md` · PR：[#11](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/11)

- **学习日报补丁：修复区块归属混串、清除内部编码并重构疏朗排版**（`dailyReportData.ts`、`exportStudyReport.ts`、`DailyStudyReport.tsx`）：
  - 严格分流区块一（`adaptive_g3`/`adaptive_b1`/`adaptive_cycle`）、区块二纯 `/practice` 9 模块（+示范中学）与区块三（`adaptive_frontier`/`adaptive_mock`），新增 16 册练习册中文映射，将内部题号转为 `三年级数学 Α · P.14-15` 等可读小节并阻断内部编码泄露进错题榜；
  - 升级 PNG 与 PDF 导出排版：整词/整数字换行、背单词三列小卡片、各模块与错题彩色圆角胶囊分组、增大行距与卡片分隔，同步平衡区块一与区块二内容展示。

## [2.42.1] - 2026-12-06

> 完整专题档案见：`docs/v2.42.1_版本更新说明_2026-12-06.md` · PR：[#10](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/10)

- **热修 `/practice` 错题回流选择题「题干与标准答案被核心词覆盖、4 个选项全错」Bug**（`dbService.ts`、`adaptiveMasteryService.ts`、`StudentApp.tsx`）：
  - `PracticeBackflowItem` 新增 `keyTermEl` / `keyTermZh` 分离存放核心词，`settleMasteryQuestionOutcome` 回流时完整保留原题干、选项、`answerIndex` 与 `expectedAnswer`（强校验 `expectedAnswer === options[answerIndex]`）；
  - `StudentApp.tsx` 词汇回流优先读取 `keyTermEl` / `keyTermZh`；`dueBackflowDrills` 仅合入 `glossa` / `istoria`，拦截旧版 `核心词义巩固：` 脏缓存及选项不含答案的选择题（同步加固 `grammarOrderedForDay` 与 `grammarSpillover`）；`logAnswer` 新增 `bfId` 精确匹配销账；
  - 同步热修复云端 Firestore `model_gym_mastery` 全部 11 条存量回流错题，并完成全套 16 册 `12,010` 题面、前端 39 份 JSON、区块一/三运行时仿真、Firestore 3 条队列与 `/practice` 9 大模块端到端核查（**0 errors**）。

## [2.42.0] - 2026-12-05

> 完整专题档案见：`docs/v2.42.0_版本更新说明_2026-12-05.md` · 全局 v3.0 定案：`docs/方案定案_三四年级分家与阶梯毕业超前引擎及三次背词融合_v3_2026-12-05.md` · PR：[#9](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/9)

- **三/四年级彻底分家（办法 B）+ 三年级毕业预测与四年级超前领跑双仪表盘**（新增 `static_sections_index.json` 346 小节索引、`tieredGraduationEngine.ts`、`G4GlossaWarmupPanel.tsx`，升级 `DailyMissionHall.tsx`、`AdaptiveMasteryArena.tsx`）：
  - **区块一 Step 4（及假日区块一）** 专管**三年级 7 册（希腊语 + 数学 + 历史，共 147 小节）阶梯补课毕业**，严禁混入四年级题凑数，顶部按近 7 天真实题速实时推算预计三年级全部毕业日期；
  - **区块三** 100% 纯四年级：原 Step 1 升级为「四年级《希腊语》前沿课文认词 & 3 道 Base 热身闯关」（与 Step 4 共享进度零重复），Step 4 主攻四年级**希腊语 + 数学**双主科（支持切换历史/英语），实时对比学校进度展示领先页数与通关预测。
- **两级阶梯硬核毕业引擎（`Base` 85%/80% → 解锁 `Extension` 85%/80%）+ 答错强制 5 秒精读讲解锁**（`tieredGraduationEngine.ts`、`adaptiveMasteryService.ts`、`AdaptiveMasteryArena.tsx`）：
  - 每小节须先完成 `base` 总题量的 **≥85% 且正确率 ≥80%** 才解锁 `extension`；`extension` 同样完成 **≥85% 且正确率 ≥80%** 方可毕业（不足 80% 自动派发错题重测拉回达标）；三年级语文/历史零免修逐节刷透，仅三年级数学支持 `4 base + 4 ext = 8 题` 100% 满分免修（错 ≥1 题立即回退标准全刷）；
  - 四年级每进新小节先弹 **「📖 新课前哨认词卡」**（展开原版电子课本页 + 认重点词一键入库）再开题；任何题答错强制启动 **5 秒精读三步中文拆解讲解锁** + 当场完成 `followUp` 同难度变式追问，未做完进度精准顺延次日。
- **每日 3 次背单词融合线上自录词与课本圈词**（新增 `InlineOnlineVocabDeck.tsx`，升级 `DailyMissionHall.tsx`）：在早/午、下午、睡前背词区直接内嵌 12 张线上自录 & 圈词精选卡，点「❌ 没背熟」自动在下一时段背词置顶并挂载至 `/practice` 次日第 0 优先级必考默写。

## [2.41.0] - 2026-12-05

> 完整专题档案见：`docs/v2.41.0_版本更新说明_2026-12-05.md` · 全局顶层定案：`docs/方案定案_以题代学与Practice重构及双维学情感知体系_v2_2026-12-04.md` · PR：[#7](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/7) & [#8](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/8)

- **Step 4 全套 8 批次 16 册 2 倍静态练习册大题库 100% 收官（6,005 主干题 / 12,010 题面）**（`frontend/public/question_banks/*.json`、`materials/question_banks/*.md`）：
  - **四年级全 9 册（3,587 主干题 / 7,174 题面）**：希腊语 Α/Β（`1,086` 题）、数学 Α/Β/Γ/Δ（`1,495` 题）、历史全 47 节（`386` 题）、英语课本 & 活动手册（`620` 题）；
  - **三年级全 7 册（2,418 主干题 / 4,836 题面）**：希腊语 Α/Β（`858` 题）、数学 Α/Β/Γ/Δ（`1,140` 题）、历史全 51 节（`420` 题）；
  - 每题均配 1 道独立变式追问 `followUp`（`50% base` 校内基石 + `50% extension` 示范校拔高，A/B/C/D 选项均衡 ~25%），同步归档 10.19 MB 可读 Markdown 知识库镜像，全 16 册经 8 轮 Carbon 终审与 `verify_static_question_bank.py` 校验 **0 errors**。
- **零主包膨胀按需懒加载 + 全套课本精准配对 + 周末「四带三」全科静态螺旋池**（`staticWorkbookBankLoader.ts`、`school_textbooks_catalog.json`、`adaptiveMasteryService.ts`）：15.60 MB 题库按 `bookId` 运行时按需加载不计入首屏 JS；补齐四年级数学 68 对页、历史 47 节、英语 21 组及三年级数学 57 对页、历史 51 节的精确 `workbookLinks`；打通周末清账三年级 **4 语文 + 4 数学 + 2 历史** 全科静态螺旋拓展池。
- **英语第 4 超前主线与多语言高宽容判分引擎升级**（`AdaptiveMasteryArena.tsx`、`holidayService.ts`、`dbService.ts`、`weeklyReportEngine.ts`）：新增 `agglika` 独立超前轨道、`'short_en'` 题型、`en-GB` 朗读与 `isLenientEnglishMatch`（支持缩写展开、英美拼写互认、标点连字符归一与非语法核心词 1 字母容错）；升级 `isLenientMathMatch`（支持带分数、希腊小数与全量单位）及希/中同义词与逆序容错网。

## [2.40.1] - 2026-12-05

> 完整专题档案见：`docs/v2.40.1_版本更新说明_2026-12-05.md`

- **热修自动周报服务端月度分片命名与历史任务字段对齐**（`api/send-weekly-report.mjs`）：将月度分片键由 `YYYY-MM` 统一修正为与 `dbService.ts` / `firestore.rules` 一致的 `YYYY_MM`（解决跨月及当月读取 403 失败问题）；修正月度归档分片 `missions_YYYY_MM` 的 `missions` 字段读取并以 `shared_state.daily_missions` 实时数据优先覆盖；补齐 `model_gym_state`、背词时长统计、HTML 转义、公开 `FIREBASE_API_KEY` 默认回退及认证后 `?dryRun=1` 演练模式；优化周日防重发逻辑，确保周中/周六手动测发不会拦截周日晚 20:00 的完整自动周报。
- **补齐邮件接口 Fail-Closed 服务端防盗刷校验**（`api/send-weekly-report.mjs`、`WeeklyDiagnosticReportPanel.tsx`）：`GET` 强制校验 Vercel 官方 `CRON_SECRET`，`POST` 强制校验 `WEEKLY_REPORT_SECRET || CRON_SECRET` 并收紧 CORS 白名单与 HTML 体积上限，未配置密钥时默认返回 `503` 锁定；家长后台新增仅存本机浏览器 `localStorage`（不上云）的「发信口令」输入框，填一次自动记住。
- **新增 11 项跨月模拟与安全回归测试**（`scripts/tests/test_weekly_report_api.mjs`）：严格模拟 `firestore.rules` 正则校验与 `2026-12-06` 跨月周全链路读取，11/11 全部通过并已完成线上实测发信。

## [2.40.0] - 2026-12-05

> 完整专题档案见：`docs/v2.40.0_版本更新说明_2026-12-05.md` · 全局顶层定案：`docs/方案定案_以题代学与Practice重构及双维学情感知体系_v2_2026-12-04.md` · PR：[#6](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/6)

- **全站双维周学情计算引擎**（新增 `weeklyReportEngine.ts`）：横跨 `/practice` 全 9 大模块与三大日常区块（含先测后教池与假日考场），精准量化**标准一（隔期冷启动 3–6d/7–14d/15d+ 留存梯队、永久易错本真销账 vs. 假懂复发、示范中学双主科拆解、`<2.5s` 盲点与提示率）**与**标准二（三年级夯底 + 四年级三科前沿页码与快进/加固进度、初见裸测免修率、错后平行追问一点就透率 `fu`、48h 跨日留存核验率 `ret48h` 及自动节奏判定）**，并内置手机/电脑自适应 HTML 邮件正文与 Markdown 归档生成器。
- **家长后台双维周报大盘与一键发信控制台**（新增 `WeeklyDiagnosticReportPanel.tsx`，升级 `AdminDashboard.tsx`、`dbService.ts`）：支持历史周翻阅、云端保存家长收件邮箱与「每周日 20:00（希腊时间）自动发邮件」开关，提供一键发邮件、实时邮件排版预览、复制 Markdown 与下载离线 HTML 报告。
- **Vercel Serverless 邮件推送与周日定时任务**（新增 `api/send-weekly-report.mjs`，更新 `vercel.json`）：接入 Resend HTTP API 支持家长后台即时发信与每周日 18:00 UTC（希腊时间 20:00）全自动汇总投递。

## [2.39.0] - 2026-12-05

> 完整专题档案见：`docs/v2.39.0_版本更新说明_2026-12-05.md` · 全局顶层定案：`docs/方案定案_以题代学与Practice重构及双维学情感知体系_v2_2026-12-04.md` · PR：[#5](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/5)

- **打通平日区块一 ↔ 区块三 ↔ 假日共用的「超前主线顺延总池」**（`adaptiveMasteryService.ts`、`AdaptiveMasteryArena.tsx`、`DailyMissionHall.tsx`、`dbService.ts`）：严守平日区块一/三原有 Steps 1–3 100% 原封不动，在尾部追加 Step 4 充能池并独立分片存储于 `model_gym_mastery`；对已被超前进度覆盖的学校慢进度页仅做 2 题 1 分钟抽检（记录 `checkedSchoolRangeKeys` 绝不炒冷饭），剩余全部时间直推四年级超前主线，跨区块/跨日无缝接力顺延；作业繁重已满 40 分钟时支持在 Step 3 一键直接通关。
- **系统统筹预习页码领航 + 单休周期滚动清账 + 长假纯先测后教远征**（`dailyMissionHelpers.ts`、`api/textbook-assist.mjs`、`DailyMissionHall.tsx`）：平日区块三 Step 2 新增一键套用双主科推荐下一页与联动练习册；单休/周末自动锁定上一单休/周末以来的课本、练习册与错题生成常备 `16-24` 题自动续杯清账池并加防空转时间锁；`≥3` 天长假执行「先测探底（`≥85%` 快进）→ 错题三步拆解 + 0ms 同类变式追问（`fu: true`）→ 48h 跨日留存核验（`ret48h: true`）」，支持一键出游顺延与结营示范中学双主科 12 题迷你模拟考。
- **焊死假日面板防乱敲 `αψφ` 漏洞与错题强制重敲订正锁 + 263 个课本圈词全覆盖**（`holidayService.ts`、`HolidayBlock1Panel.tsx`、`HolidayBlock3Panels.tsx`、`StudentApp.tsx`）：新增 `validateSeriousAttempt` 拦截左手区乱码（`αψφ`/`ψαφ`）、单字母与语气词（`啊1`）凑数；假日各主观题型答错后须对照正解亲手敲对一遍订正才解锁下一题；修复 `lemma`/`raw` 提取使云端 `textbook_notes_0` 全部 **263 个电子书圈词**入池，并打通 `practiceBackflowItems` 艾宾浩斯回流 `/practice` 连对 2 次销账。

## [2.38.0] - 2026-12-05

> 完整专题档案见：`docs/v2.38.0_版本更新说明_2026-12-05.md` · 全局顶层定案：`docs/方案定案_以题代学与Practice重构及双维学情感知体系_v2_2026-12-04.md` · PR：[#4](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/4)

- **示范中学双主科专项 `4+2` 必做锁单**（`ModelGymnasiumExamPanel.tsx`、`dbService.ts`）：每日必做轮强制锁定 **6 题 = 数学 3 题（2 四年级 + 1 三年级）+ 现代希腊语 3 题（2 四年级 + 1 三年级）**，记录真实单题毫秒耗时与中文题意辅助标记，答错强制 3s 阅读五步精讲，暂跳题自动排回队尾补完才给通关绿勾；必做轮完成后解锁自由加练区。
- **去水扩容消化 `1,157+` 自录词并打通电子课本圈词**（`StudentApp.tsx`）：下线已背熟的 15 道私教老原句完形（`CLOZE_PER_DAY = 0`），精简连连看与判断题至 `25` 题（判断错加 `2.5s` 防盲点阅读锁），选择题真词四选一从 `7` 题扩至 **`22` 题**，希译中/中译希各扩至 **`25` 题**，到期自定义词优先配额动态提至 **72%**，并桥接 `circledWordsByBookPage`。
- **三/四年级校内&升学核心语法换血 + 错后同类平行追问**（新增 `school_glossa_grammar_drills.json` 32 题、`StudentApp.tsx`）：每日混入校内《Γλώσσα》与模范中学核心语法，答错强制 3s 看解析并紧跟 **1 道同考点平行追问题**（记 `fu: true` 量化一点就透率）。
- **翻译短句语境升级 + `/api/translate` AI 语义宽容判分**（`api/translate.mjs`、`StudentApp.tsx`）：每日配 4 道微阅读并提升例句短语比重；本地未命中时自动走 `mode: 'semantic_judge'` 轻量语义判分（同义表达当场放行并永久写入 `alternative_translations` 白名单，判错返回 1 句话差异点评）；线索解锁改为思考满 3 秒即可查看（看答案仍需试答 1 次）。
- **双维周报感知探针全量埋点**（`dbService.ts`、`StudentApp.tsx`）：`answer_log` 埋入 `cs`/`age`（≥3d 冷启动留存）、`fu`（错后平行追问吸收率）、`bc`（`<2.5s` 盲点）、`ai`（语义放行）；`answer_log_mistakes` 自动追踪跨日连对 `consecutiveOk >= 2`（真销账）与 `relapseCount`（假懂复发）。

## [2.37.0] - 2026-12-03

> 完整专题档案见：`docs/v2.37.0_版本更新说明_2026-12-03.md` · PR：[#3](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/3)

- **「导出高清 PNG 日报」设为当日满分与连胜必过关卡（基础满分仍为 `20 XP`）**（`dailyMissionHelpers.ts`、`DailyMissionHall.tsx`、`DailyStudyReport.tsx`、`LevelRulesModal.tsx`）：自 `2026-12-03` 起生效（不回溯影响前 9 天连胜），基础 5 项满 20 分后须导出高清 PNG 日报才解锁 `full_20` 与 Combo 连胜倍率加分，重复导出幂等。
- **网页底部日报 + 高清 PNG + PDF + 文本复制四端统一全量数据**（新增 `dailyReportData.ts`，升级 `DailyStudyReport.tsx`、`exportStudyReport.ts`、`StudentApp.tsx`、`AdminDashboard.tsx`）：
  - 3 次背单词与三大区块自动记录真实希腊时间（`Europe/Athens`）起止时段（`HH:MM–HH:MM`）与用时；
  - 展示纸质 A2/B 词表当日新推进词与剩余未背词数，以及电子闪卡今日「已记住 / 忘了未背牢 / 今日新录尚未自测」词表；
  - 补齐连连看（`matching`）与独立语法特训（`grammar_drill`）入 `answer_log` 并修复旧模块名映射，完整覆盖 `/practice` 全部 **9/9 模块**（题数、新旧拆分、正确率、净用时、做题时段、各题型明细与错题中文释义）。
- **永久易错本 `answer_log_mistakes` + 7 天过程数据自动瘦身**（`dbService.ts`、`StudentApp.tsx`、`scripts/apply_7day_retention_cleanup.mjs`、`scripts/backup_firestore_all.mjs`）：
  - 所有错题/提示/跳过永久归档至 `answer_log_mistakes` 并反哺 `/practice` 弱词优先加练队列；
  - 常规答对刷题流水、7 天前计时分段/勾选/假日逐题明细自动清理，`ai_cache_current` 限 ≤30 条 / 180 KB，`user_feedback_0` 留全部待处理 + 最近 30 条已处理；云端 12 分片总占用降至 `1.33 MB / 1 GB (0.1301%)`。

## [2.36.1] - 2026-12-03

> PR：[#2](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/2)

- **热修状态按钮点击 0.7 秒后闪回旧值的同步时序缺陷**（`dbService.ts`）：通过 `applyCommittedMission`、`recentlyCommittedMissionByDate` 与完整 `setLocalShardOverride`，根治轻享模式、平日/假日与私教课开关点击回弹问题。

## [2.36.0] - 2026-12-03

> 完整专题档案见：`docs/v2.36.0_版本更新说明_2026-12-03.md` · PR：[#1](https://github.com/rockyliosis-sketch/Leon-Greek-Coach/pull/1)

- **根治 Firestore 单文档 1 MiB 触顶导致的背单词计时 2 秒闪退中断：升级多文档自动分仓 + 按月/按卷永久扩容架构**（`firestore.rules`、`dbService.ts`、`DailyMissionHall.tsx`、`AdminDashboard.tsx`、`StudentApp.tsx`、`textbookService.ts`、`holidayService.ts`）：
  - 发布新 Firestore 分片白名单规则并纳入版本库，将原有单文档全量无损迁移至 11 个独立分片仓（`vocab_bank_*` 每 1,800 词自动扩卷、`textbook_notes_*` 每 80 页自动扩卷、`textbook_notes_srs`、`ai_cache_current`、`answer_log_YYYY_MM` 按自然月分仓并完整还原 11 月 3,555 条日志、`model_gym_state`、`missions_YYYY_MM` 按月永久归档、`user_feedback_0`），全库总占用仅 `1.56 MB / 1 GB (0.15%)`。
  - 新增单例分仓聚合中心 `ShardedStoreHub` 与核心分片齐套门禁（`connected-server`）、跨卷删词尾部清空防复活、异常拒写本地计时防回滚保护、首页安全无感自动升级与家长后台往月报告按需拉取；配套交付 `scripts/backup_firestore_all.mjs` 与 `scripts/cleanup_legacy_shared_state.mjs`。

## [2.35.3] - 2026-12-02

> 完整专题档案见：`docs/v2.35.3_版本更新说明_2026-12-02.md`

- **每日积分与连续满分 Combo 跨设备原子自动结算**（`dbService.ts`、`DailyMissionHall.tsx`）：
  - 新增 `settleDailyXpRewardsAtomic`（Firestore `runTransaction`），在背单词完成打卡、计时启停及首页云端同步就绪时自动原子核算写入 `score` 与 `daily_rewards_awarded`，并支持按序先补结昨日（仅按已落盘时长防挂机误算）再算今日，彻底杜绝漏发积分与次日 Combo 断连。
- **根治三大区块每步清单「点成绿色后自动跳回白色」的云端竞态**（`dbService.ts`、`DailyMissionHall.tsx`、`HolidayBlock1Panel.tsx`、`HolidayBlock3Panels.tsx`）：
  - 重构 `mutateMissionTimersAtomic` 为按日串行合并队列，并在 `onSnapshot` / `refreshSharedStateFromServer` 中通过 `projectPendingMissionMutations` 实时投影在途未确认变更；将 `updateTodayMission` 统一收口进同一串行队列，所有步骤大清单与动作小标签全部改为幂等目标值更新并拦截后台 AI 元数据重复空写。

## [2.35.2] - 2026-11-30

> 完整专题档案见：`docs/v2.35.2_版本更新说明_2026-11-30.md`

- **`/practice` 全部 9 大模块做题进度实时断点持久化**（`dbService.ts`、`StudentApp.tsx`、`ModelGymnasiumExamPanel.tsx`）：
  - 新增 `practice_progress`（本地同步秒写 `localStorage` + Firestore 局部点路径同步 + 单调防回退合并，自动仅保留近 3 天），8 大核心模块逐题/连连看逐对实时落盘 `doneIds`、`index`、`score`、`walked`、`matchedIds`，示范中学双主科专项实时保存本轮固定 5 题、题号、已选选项与连击；刷新网页自动还原原模块原题号，误退或换设备后卡片显示蓝色 `已做 X` 徽章并一键无缝续做。
- **每日 Practice 统一 9/9 模块全通关才发放积分（含示范中学双主科专项）**（`dailyMissionHelpers.ts`、`StudentApp.tsx`、`ModelGymnasiumExamPanel.tsx`、`DailyMissionHall.tsx`、`DailyStudyReport.tsx`、`exportStudyReport.ts`、`LevelRulesModal.tsx`）：
  - 将示范中学双主科专项纳入每日 9 大核心模块，取消单题直接加分与 1 题即打卡，须走完完整一轮 5 题方算该模块通关，全部 9 项完成后发放每日刷题 `+4 XP` 奖励；全站进度显示与学习日报同步更新为 `/ 9`。
- **预习导读生词卡「+ 入库」即时状态与提示修复**（`InteractiveTextbookViewer.tsx`、`DailyMissionHall.tsx`）：点击后即时变为绿色「✓ 已入库」并弹出提示条，消除连续快点闭包覆盖。

## [2.35.1] - 2026-11-29

> 完整专题档案见：`docs/v2.35.1_版本更新说明_2026-11-29.md`

- **根治各板块已划过清单被重置 & 回看上一步倒退已完成状态**（`dbService.ts`、`DailyMissionHall.tsx`）：
  - **清单勾选跨设备云端持久化**：在 `DailyMissionRecord` 新增 `checkedItems` 字段，所有步骤清单与私教复习/预习清单勾选均通过 `mutateMissionTimersAtomic` 原子写入本地缓存与 Firestore 云端，刷新、切页、iPad 锁屏及跨设备查看均永久保留（仅在主动点击「重置本区块」或跨希腊零点新一天时清空）。
  - **回看步骤与已达进度解耦 + 锁定已通关状态**：引入独立浏览指针 `viewingStepByBlock`，点击「上一步」或顶部步骤条绝不倒退 `currentStep` 与绿色已完成状态；已通关板块回看并推进时永远锁定保持 `done`，最后一步显示「✓ 本区块已通关 · 返回首页」绝不覆写完成记录。

## [2.35.0] - 2026-11-29

> 完整专题档案见：`docs/v2.35.0_版本更新说明_2026-11-29.md`

- **三/四年级数学 10 册原版教材入库 & 双核心主科置顶**（`convert_school_textbooks_to_md.py`、`build_frontend_textbook_assets.py`、`DailyMissionHall.tsx`）：
  - 三、四年级数学课本与 8 册练习册（共 10 册 696 页，修正四年级 B 册 `+3` 扉页偏移）1:1 转为逐页 Markdown、前端 JSON、封面图及 **674 页原书 WebP 图示**；
  - 选书器将 `希腊语 (Γλώσσα)` 与 `数学 (Μαθηματικά)` 并列置顶标注「核心主科」，数学页点选收录的新词自动汇入 `/practice` 日常词库遗忘曲线。
- **日常数学课本两段式 Gemini 辅助（绝不给答案，只给方法）+ 板块 1–3 自动加载缓存**（`api/textbook-assist.mjs`、`InteractiveTextbookViewer.tsx`）：
  - 新增 `math_understand`（`gemini-3.8-flash (low)` 读懂题干与数学语式拆解）与 `math_method`（按单题触发+原书页图多模态识图，严禁给答案只讲方法与极简类比）；数学点词优先返回数学语境义；
  - 板块一至板块三选书进入电子书后自动加载并缓存 Gemini 课本解析，不再需要孩子手动点击按钮。
- **`/practice` 升级「🏛️ 示范中学双主科专项」（240 题）+ 翻译微阅读分析热身（80 题）**（`ModelGymnasiumExamPanel.tsx`、`StudentApp.tsx`）：
  - 下线旧 A1/A2 真题，原位上线由 Neon 精编并经 **Carbon 逐题严格审核修复 28 处隐患（最终 0 错误）** 的 320 题全量离线题库（数学思维 120 题含 15 幅精准 SVG + 现代希腊语 120 题 + 翻译 2–3 句微阅读理解分析 80 题），自动同步 Leon 云端课本页码进度、错题优先回炉、五层超细致精讲与 Combo 积分。
- **区块一通关持久化修复 & 区块二每日报告刷题数据补全**（`dbService.ts`、`DailyMissionHall.tsx`、`DailyStudyReport.tsx`）：
  - 在 `mutateMissionTimersAtomic` 写入 Firestore 前统一深层清洗 `undefined` 字段并修复 `oldNotesTimer` 写入条件，彻底根治区块一点「全部通关」后刷新回弹问题；
  - 每日学习报告区块二「网站八大核心刷题」新增展示当日**总题数、答对/答错/跳过题数、总正确率（%）、答题净用时及各模块明细**（同步支持复制纯文本与 PNG/PDF 导出）。

## [2.34.0] - 2026-11-29

> 完整专题档案见：`docs/v2.34.0_版本更新说明_2026-11-29.md`

- **首页「平日 / 假日」跨设备同步双模式 + 补齐假日完整三大板块**：
  - 将原 `平日 / 周六 / 周日` 统一重构为 `平日 / 假日`（周六日默认 `假日`，日常学校小长假点选后写入 `daily_missions.<date>.dayModeOverride` 跨设备实时同步）；修复原周日隐藏区块一的问题，假日始终保持完整 3 个 40 分钟板块，并常驻开放「今天有私教课 / 今天无私教课」开关；`/practice` 刷题页与区块二（网站刷题 + 私教课）保持 100% 不变。
- **假日板块一：近期新词与课本知识点 · 六大非选择题型综合考场（6 × 10 = 60 题）**（新建 `HolidayBlock1Panel.tsx`、`holidayService.ts`）：
  - 自动汇总最近 7–14 天课本点选圈词、自录生词、私教笔记、刷题错词与课本语法，在板块内提供连连看、拼字大作战、判断对错、希译中、中译希、新语法变形填空与网页造句共 6 类题型各 10 题（零选择题）；接入宽容判分引擎 + Gemini 实时造句批改 + 逐题讲解 + 标准报错/跳过保障。
- **假日板块三：全希腊语阅读理解（5题）+ 希腊历史专题问答（5题）+ 少许下周预习题（6题）**（新建 `HolidayBlock3Panels.tsx`）：
  - 阅读理解（融入近期新词）与历史专题（联动三/四年级《Ιστορία》真页与可点按填入的核心历史术语卡）严格执行**希腊语出题、网页希腊语作答**，做完每题立即展开包含「题干中文拆解 + 标准希腊语答句朗读 + 原文线索依据 + 语法变位与历史史实深度讲解 + Gemini 答句润色点评」的结构化精讲卡；
  - Step 3 自动顺延下周新课页码，内嵌互动电子课本并生成 6 道非选择题网页预习探路题（支持一键将预习核心词收入词库）。
- **Gemini 接口扩展与学习日报同步**（`api/textbook-assist.mjs`、`DailyStudyReport.tsx`、`exportStudyReport.ts`）：新增 5 个假日出题与希腊语判句模式，接入云端 `aiAssistCache` 免重复调用与首页 Token 看板，并同步支持假日学习日报复制、PNG 海报与 PDF 导出。

## [2.33.0] - 2026-11-28

> 完整专题档案见：`docs/v2.33.0_版本更新说明_2026-11-28.md`

- **全站计时 100% 手动启停 + 跨设备云端事务同步 + iPad 锁屏「正在计时」通知条**：
  - **取消所有自动开始计时**（`DailyMissionHall.tsx`）：进入三大区块不再自动启动/恢复计时，返回首页不再擅自改计时状态，按钮明确区分「开始计时 / 继续计时 / 暂停计时」。
  - **MacBook ↔ iPad 跨设备原子同步与单活互斥**（`dbService.ts`、`dailyMissionHelpers.ts`、`GlobalTimerWidget.tsx`）：新增 Firestore 事务 `mutateMissionTimersAtomic`（仅原子更新 `daily_missions.<today>`）与 `freezeAllRunningTimers`（跨区块/背单词/旧笔记全局单活互斥），切回前台自动调用 `refreshSharedStateFromServer` 秒级对齐，杜绝旧缓存复活已暂停计时。
  - **iPad 锁屏前台「正在计时」通知条**（新建 `lockScreenTimerBar.ts` + `GlobalTimerWidget.tsx`）：手动开启计时时通过极轻量静音保活音轨 + `MediaSession` 动态时间封面，在 iPad 锁屏与控制中心弹出「⏱️ 正在计时 · MM:SS」系统通知条并支持锁屏直接点暂停同步停掉云端计时；自动避让历史故事馆音频；MacBook 标签页标题同步显示实时计时。
- **全套 18 册互动课本深度纠偏（修复 10 册 15 页 PDF 粘连与字符乱序）**：
  - 同步还原 `materials/textbooks/*.md` 与 `frontend/public/textbooks/*.json` 中 7 册版权页（第 2 页）、7 册封底印刷声明、四年级英语练习册 P.26 正文段落及四年级语言 Α 册 P.33 粘连词；核实并保留四年级语言 Α 册 P.87 原书故意连字趣味练习题。
- **点词精讲本地缓存升级至 v3 并自动清理遗留 v2 脏缓存**（`textbookService.ts`）：彻底清除旧版复读残留的 `localStorage` v2 词条。

## [2.32.1] - 2026-11-26

> 完整专题档案见：`docs/v2.32.1_版本更新说明_2026-11-26.md`

- **三大区块选书体验升级（防选错 + 选错随时可换）**：
  - **放大书皮二次确认弹窗**（`InteractiveTextbookViewer.tsx`）：点选任意候选书封面或已选书封皮上的「🔍 放大」按钮，均先弹出居中大图封面核对弹窗（放大书皮 + 中希双语书名 + 总页数 + 册号核对提醒），提供「✅ 就是这本，确认选书」与「↩️ 选错了，换一本」两个大按钮。
  - **修复选一次就锁死缺陷 + 新增「🔄 换一本书 / 🗑️ 选错了·重选」**：修复 `candidates` 在设置 `explicitBookId` 后被收缩隐藏的 Bug；已选课本顶部常驻「换一本书」与「选错了·重选」按钮；区块三切换练习册/预习科目下拉框时同步清空旧 `bookId`。
- **Gemini AI 分级思考优化 + 根治 `gemini-3.5-flash-lite` 复读死循环与 Token 飙升**：
  - **分级思考与硬性 Token 封顶**（`api/textbook-assist.mjs`、`api/translate.mjs`）：纯查词与批量翻译使用 `gemini-3.5-flash-lite` + `thinkingLevel: 'minimal'` + `maxOutputTokens: 320`（批量按词数动态封顶），单次点词降至 ~488 Tokens；课文预习导读、重点提炼与出题、练习册讲题继续保持 `gemini-3.8-flash` + `thinkingLevel: 'low'` + `maxOutputTokens: 2048`。
  - **服务端复读熔断 + 前端损坏缓存自愈**（`textbookService.ts`）：提示词严禁网络口水话与感叹词堆砌，服务端检测连续复读或超长输出时自动熔断并切换 `gemini-3.8-flash` 重试；前端自动跳过已损坏的旧词条缓存并在下次点击时自愈刷新。

## [2.32.0] - 2026-11-26

> 完整专题档案见：`docs/v2.32.0_版本更新全量说明_2026-11-26.md`

- **首页段位卡旁上线「✦ 网站已接入 Gemini AI · 今日实时 Token 消耗」同款磨砂玻璃卡**：
  - 后端 `/api/translate` 与 `/api/textbook-assist` 实时解析并回传 Google 官方 `usageMetadata`（`promptTokenCount` + `candidatesTokenCount` + `thoughtsTokenCount` = `totalTokenCount`）；
  - 前端按雅典日期自动累加并同步写入 Firestore `textbook_preferences.geminiUsageByDate`，iPad 与手机/电脑跨设备实时查看 `今日 X,XXX Tokens`、`调用 M 次` 与 `云端已缓存 K 页`（悬停可查输入/输出明细）。
- **三大任务区块清单、引导语与快捷打卡标签全面对齐互动电子课本**：
  - 更新区块一（学校电子课本点词入库 + Gemini 题干讲题 + 随堂小测）、区块二（做题区私教闯关 + 矢量版《私教 B 本》遮中文自测与预习点词）、区块三（线上练习册与重点词复习 + 三年级跳单元强制闯关 `(今日已通关 ✓)` 实时状态 + 明日自主选页预习）。

## [2.31.0] - 2026-11-26

- **全站 Google Gemini 官方四芒渐变星徽标（`GeminiBadge.tsx`）**：统一覆盖录词框自动填中文、课本预习启发、重点提炼与随堂小测、题干翻译与讲题、配套练习册讲题、词义精讲卡及三年级闯关面板。
- **AI 面板一键收起/展开 + 本地与 Firestore 云端双缓存（`aiAssistCache`）**：任何页面生成一次后跨设备永久缓存，刷新或重进直接 `0 Token` 秒开秒收。
- **原版矢量 PDF 重提《私教 B 本》（`Ελληνικά Β’` 393 页）+ 模块化中文导语彩卡**：直接解码矢量 MacGreek 根治旧 OCR 错字与裸露 `#`/`*` 符号；自动渲染 `Ενότητα`、`Για δες / Γραμματική`（三列变格表 + 例句气泡）、`Πώς το λένε;`、`Λέξεις, λέξεις`、`Σωστό ή λάθος`、`Απαντάω`、`Παράθεμα` 七类带 Emoji 与中文导语的主题色卡。
- **每页默认收起手风琴 + 右侧计时器上方悬浮查词小窗**：多页范围默认折叠免长滚；点词即在右侧全局计时钟正上方（`+216px` 净空不挡计时器）弹出悬浮小窗，支持原地听读、圈重点入库与一键回顶部看详情。

## [2.30.1] - 2026-11-26

- **全套 18 册（1,988 页）电子课本几何重排升级**：自动拼接跨行软连字符（`U+00AD`）与行尾硬连字符断词，合并碎行为自然段；还原弧形艺术字标题、诗歌分节、对话名牌、斑马纹网格表与填空动词提示，将页边注释独立剥离为琥珀色「📌 页边小词典与旁注」卡片（全库 `PUA=0, soft_hyphen=0, ctrl=0`）。

## [2.30.0] - 2026-11-26

- **上线 18 册同步电子互动课本伴读台（`InteractiveTextbookViewer.tsx`）**：涵盖公立学校三/四年级《Γλώσσα》（10 册，含跨册练习册映射）、《Ιστορία》（4 册，联动历史故事音频直达）、四年级《Αγγλικά》（2 册）及私教《Ελληνικά Α’ / Β’》，按纸质书印制页码 1:1 调取课文与高清封面；支持点词发音、AI 语境释义与按词根一键加入生词库。
- **上线 `/api/textbook-assist` 四大 AI 伴读模式**：`word`（语境词义与词根还原）、`preview_guide`（预习抄书重点与启发问题）、`review_coach`（3 条核心重点 + 3 道随堂小测）、`explain_exercise`（练习册题干翻译与分步解题思路，绝不代写答案）。
- **上线区块三《三年级语言 + 练习册》乱序跳单元强制闯关（`G3GlossaChallengePanel.tsx`）**：覆盖双册配对单元，按固定乱序路径跳单元挑战，答对 `3/3` 解锁通关；家长后台新增只读进度看板，学习日报新增课本原页核对对照。

## [2.29.0] - 2026-11-26

- **录词框「✨ 一键自动填中文」上线**：优先检索本地 `5,000+` 词库（0 延迟、0 消耗），未命中词批量调用 Vercel Serverless `/api/translate`（Gemini 词典模式，支持变位还原与 iPad 语音漏字纠偏；API 密钥通过服务端环境变量安全隔离）。

## [2.28.0] - 2026-11-26

- **艾宾浩斯遗忘曲线与 3 天真日志防重全链路修复**：新录生词与笔记改为按自然周分桶，逐词严格执行 `[0, 1, 2, 4, 7, 15, 30, 60, 90]` 天曲线；补齐 `[75%, 100%]` 近期四分位抽样盲区（93 天仿真全库 57 单元 0 漏选）；每日新词 50% 配额封顶自动顺延且消除模块 `.slice()` 吞词；全部 8 大题型（含单词表复习）接入近 3 天真实 `pastAnswerLog` 防重与错题/闪卡次日置顶加练；订正云端 21 处机翻误译。
- **公立学校 16 册教材与练习册（1,560 页）PDF 1:1 转换为无乱码双标页码 Markdown 档案**（`materials/textbooks/`）。

## [2.15.0 – 2.27.0] - 2026-11-22 ~ 2026-11-25

- 上线首页「每日通关大厅（`DailyMissionHall`）」3×40 分钟向导式工作台、iPad 语音录词、早中晚 3 次 SRS 闪卡、圣斗士黄金十二宫段位体系与 30 张古希腊主题定制 UI 资产、防刷新/锁屏丢秒的墙钟持久化计时引擎与右下角全局浮动计时钟（`GlobalTimerWidget`）、希腊午夜 `00:00` 自动重置、每日满分 20 XP + 连续满分 `1.0×~2.0×` Combo 倍率，以及高清 PNG / A4 PDF 学习日报导出。

## [2.14.0] - 2026-11-22

希腊历史故事馆三、四年级全书 **91 课（10 分钟级深度大师版 + 1,100 个跨年级零冲突实词/习语卡 + 91 张 1600×900 高清绘本封面）** 全量重构升级上线：
- **四年级严格对齐希腊原书 6 大单元 · 44 课（第 1–43 课全覆盖，含补齐的第 6 单元地方史第 43 课《我家乡的历史：克里特少年马诺利斯与雷西姆农》）**：
  - 将第 2–6 单元共 40 课全部推倒重做为单集 **8 分 29 秒至 10 分 15 秒**（`2,380–2,955` 纯汉字）的深度沉浸式故事，100% 覆盖课本正文、页边词典框、全部史料选段（`παραθέματα`）与练习册彩蛋，配套 7–8 段希腊语磨耳朵音轨、3 条练习册重点卡与 5 道随堂选择题；
  - 将原有 43 张高清封面按 6 大单元新课号无损一对一映射，并按同一画风补绘第 44 张封面（`g4_u6_l1.jpg`），实现四年级 44 课 100% 专属高清配图。
- **三年级第 2–10 单元（43 课）基于 Leon 后台真实词库全量升级对标第 1 单元**：
  - 调取 Leon 已学全部 **2,261 个希腊语词根**（`A1` + `A2` + `A2` 词表前 641 词 + `B` 本前 36 页 + 云端 292 个笔记词），逐章筛出课本中对 Leon 真正陌生的“20% 难词”（实义动词、名词、形容词、文物术语与现代希腊语高频成语）；
  - 第 2–10 单元全部 43 课扩充至单集 **9 分 59 秒至 11 分 26 秒**（`2,563–3,025` 纯汉字，彻底消除原 6–7 分钟短课），每课配备 **14–18 个新词卡**（其中至少 7–16 个为小写开头的非人名实词或现代习语，三年级总词卡由 474 增至 **774** 个），全面嵌入练习册原题彩蛋、现代希腊语词源与当代博物馆/生活连接。
- **全站校验与云端存储**：全库 91 课（**1,100** 个唯一新词卡）通过 `generate_history_audio.py --validate-only` 全局零冲突校验与 `HTTP 206` 公网播放验证；Firebase Storage 实测累计已用 **794.44 MB / 5 GB（15.89%）**；全套 91 课双语 Markdown 剧本与三、四年级两份核查总指引同步更新。

## [2.13.1] - 2026-11-22

希腊历史故事馆四年级全书 43 课加入专属高清水彩绘本封面。三、四年级共 90 课的播放器、大图画廊与锁屏媒体信息可使用对应课程的 1600×900 JPEG。

## [2.13.0] - 2026-11-22

希腊小学四年级历史全书完结上线（第 2–9 单元共 39 课补齐，四年级全书 9 单元 43 课 + 三年级全书 10 单元 47 课，历史故事馆总计 **90 课** 全部可播）：
- 新增四年级第 2 单元《古风时代与城邦兴起》（5 课）、第 3 单元《斯巴达与雅典》（5 课）、第 4 单元《波斯战争》（5 课）、第 5 单元《雅典黄金时代》（5 课）、第 6 单元《伯罗奔尼撒战争与底比斯》（5 课）、第 7 单元《马其顿与亚历山大大帝》（4 课）、第 8 单元《希腊化时代与罗马崛起》（7 课）、第 9 单元《古代历史专题探索》（3 课），完整覆盖希腊教育部《Ιστορία Δ' Δημοτικού · Στα αρχαία χρόνια》第 1–42 课；
- 全部 43 课采用沉浸式历史故事讲法 + 6 段简化希腊语磨耳朵音轨 + 212 个跨年级全局去重新词卡，全库 90 课通过 `generate_history_audio.py --validate-only` 零冲突校验；
- 新增 78 条双语故事音轨 + 189 条点读词卡音频（共 267 个 MP3，+75.68 MB）上传至 Firebase Storage 并通过 HTTP 206 实测，累计已用 **334.04 MB / 5 GB（6.68%）**；
- 全量 43 课双语剧本与《四年级历史课本与故事对照核查指引》归档至 `materials/history_scripts/`。

## [2.12.1] - 2026-11-22

希腊历史故事馆三年级 47 课各自配有一张取自本课情节的水彩绘本封面。播放器和锁屏媒体信息随课切换，缺图时回退到默认封面。

## [2.12.0] - 2026-11-22

希腊小学三年级历史全书完结上线（第 6–10 单元共 22 课补齐，全书 10 单元 47 课全部可播）：
- 新增第 6 单元《奥德修斯历险记》（6 课）、第 7 单元《石器时代》（3 课）、第 8 单元《基克拉泽斯文明》（2 课，已清除 U8L1 重复词 `κτερίσματα`）、第 9 单元《米诺斯文明》（5 课）、第 10 单元《迈锡尼文明》（6 课）；
- 本次新增 44 条双语故事音轨 + 155 条点读词卡音频（共 199 个 MP3，+94.19 MB）并全部上传至 Firebase Storage，累计已用 231.89 MB / 5 GB（4.64%）；新增 92 道白天可选轻练习；
- 全套 47 课通过 `generate_history_audio.py --validate-only` 全局跨课去重与三表一致校验，修正 LAME MP3 编码 1.4ms 帧对齐容差，`npm --prefix frontend run build` 零报错。

## [2.11.0] - 2026-11-22

历史故事馆 25 课的双轨与点读词卡迁移至 Firebase Storage。音频生成器完成解码校验后自动上传，修订录音使用独立缓存地址。

## [2.10.6] - 2026-11-22

三年级第 5 单元《特洛伊战争》共 8 课。每课中文故事正文 2038–2166 个汉字。完成 16 条双语故事录音、83 个新词及点读录音、41 道白天可选练习。全部新增 MP3 已完整解码，希腊语段落起点与录音时长已校验。故事馆音频累计 137.70 MB。 已接近家长设定的 150 MB 预警线，从三年级第六单元《奥德修斯历险记》第一课起暂停新增，等家长决定是否切换到 Firebase Storage。

## [2.10.5] - 2026-11-22

三年级第 4 单元《阿尔戈英雄远征》共 3 课。每课中文故事正文 2139–2438 个汉字。完成 6 条双语故事录音、39 个新词及点读录音、18 道白天可选练习。全部新增 MP3 已完整解码，希腊语段落起点与录音时长已校验。故事馆音频累计 96.49 MB。

## [2.10.4] - 2026-11-22

三年级第 3 单元《忒修斯》共 3 课。每课中文故事正文 2065–2318 个汉字。完成 6 条双语故事录音、37 个新词及点读录音、16 道白天可选练习。全部新增 MP3 已完整解码，希腊语段落起点与录音时长已校验。故事馆音频累计 78.80 MB。

## [2.10.3] - 2026-11-22

三年级第 2 单元《赫拉克勒斯》共 7 课。每课中文故事正文 2014–2424 个汉字。完成 14 条双语故事录音、74 个新词及点读录音、34 道白天可选练习。全部新增 MP3 已完整解码，希腊语段落起点与录音时长已校验。故事馆音频累计 61.31 MB。

## [2.10.2] - 2026-11-22

第一单元共 86 个新词。正文首次出场、片尾领读与网页点读卡逐词对应。批量生成前自动校验全课程跨课去重与单课标记。

## [2.10.1] - 2026-11-22

第一单元四课重写中文正文并重新混音。词卡使用独立播放器，主故事保留媒体源、位置和倍速。原文高亮和时间定位采用兼容旧版 WebKit 的写法。

## [2.10.0] - 2026-11-22

学生首页新增独立的「希腊历史故事馆」。三年级第一单元四课各有中文故事、慢速希腊语录音、对应原文、可点读的课堂词卡和自选轻练习。收听进度与双轨倍速保存在当前设备，故事馆独立于每日打卡。

## 📝 [2.9.4] - 2026-10-04

> **主题：网站更新后，孩子开着的旧页面会自己换成新版；同义词答错时先肯定意思再指出差别；ότι 的题面改清楚**

家长的要求：「孩子上传的这些报错题目又是什么问题？尽快解决，并检查同类型有可能发生的，如果需要可以调整规则机制。」

### 一、最主要的原因：2.9.2 / 2.9.3 根本没到孩子手上

- 10/1 上线的 2.9.2（「记得」「开心的」「纸巾」这类说法算对）和 2.9.3，服务器上早就是新版了，但**孩子平板上的网页一直没关、没刷新**，一直在跑旧代码。
- 证据：拿 9/28–10/4 每一条希→中做题记录，分别用新旧两版判题各判一遍。**每一天**的结果都只对得上旧版，没有一条对得上新版。例：10/2 写「记得」（θυμάμαι）、10/3 写「开心的」（χαρούμενος）、「纸巾」（χαρτοπετσέτα），新版都判对，当时都被判错。
- 修法（新机制）：每次构建生成一个版本编号，同时写进网页和 `/version.json`。页面每次回到前台、以及每 10 分钟，去问一次服务器有没有新编号：
  - 在**首页**发现新版 → 先把还没上传的做题记录存好，再自动刷新；
  - **做题做到一半** → 不打断，顶上挂一条「网站刚更新了，做完这题点『返回控制台』会自动换成新版」，回首页时自动刷；也可以点「现在更新」；
  - 离开超过 30 分钟再回来 → 直接刷新（算新的一次学习）；
  - 防死循环：为同一个新编号只刷一次。
- 做题记录 `answer_log` 和报错记录 `user_feedback` 从本版起都带上 `v`（当时页面的版本号），以后一眼就能看出是不是旧页面。
- ⚠️ **这次还得手动刷新一次**：孩子平板上现在跑的旧页面里没有这套机制，要把那个网页关掉重开一次（或下拉刷新）。从 2.9.4 起，以后就不用再管了。

### 二、9 条报错逐条结论（10/2–10/4）

| 报的题 | 孩子写的 | 原因 | 处理 |
| --- | --- | --- | --- |
| θυμάμαι（记住） | 记得 | 旧页面没刷新 | 2.9.2 已判对 |
| χαρούμενος（快乐的） | 开心的 | 同上 | 2.9.2 已判对 |
| χαρτοπετσέτα（餐巾） | 纸巾 | 同上 | 2.9.2 已判对 |
| έξοδος（旧题面「晚上出去玩」） | 照着翻成整句 Παίζω στο βράδυ | 旧页面还在用旧中文 | 2.9.2 已改为「出口；外出；出去玩」 |
| αγέλαστο（没有笑容的；严肃的）×2 | Σοβαρός | 题面第二个意思「严肃的」正好是 σοβαρός 的意思，旧提示只说「要的是另一个词」，他觉得自己没错 | 本版改提示（见三） |
| ανακύκλωση（回收） | Ανακυκλώνω | 写成了同词根的动词，意思完全对 | 本版改提示 |
| ότι（说……；认为……（连词）） | Λέγοντας…· πιστεύοντας… | 汉译希题面会去掉括号，只剩「说……；认为……」，看着像要翻两个动词 | 本版题面改为「引出说话内容或想法的连词（相当于英语 that）」 |
| ευτυχία（幸福） | 成功、熟…（报「题目有问题」） | 题目没错；他把它和 επιτυχία（成功）弄混了 | 不改（新版会提示「成功」是 επιτυχία 的意思） |

9 条已按家长同意在后台代点「忽略」。

### 三、同类问题：写了意思完全相同的另一个真词

- 查全库：3276 道汉译希 / 单词表复习题面里，有 **968 道**能找到「中文意思完全相同的另一个希腊语词」（例：διαλέγω / επιλέγω 都是「选择」，εικόνα / φωτογραφία 都是「图片」）。孩子写了另一个，意思没错却被判错，就会觉得是题错。
- 现在：写的是另一个真词、且它的某个中文义项和题面**完全相同** → 提示改成「『σοβαρός』意思是『严肃的』—— 意思你没理解错！不过这道题练的是另一个意思相近的词」；同词根换了词形（ανακυκλώνω / ανακύκλωση）→「意思没错，词根也对！不过题目要的是同一个词根的另一种词形」。
- 仍然算一次错（不然只会写同义词的话永远解不开提示，只能跳过欠账），不放宽判对，不泄露答案。
- 只认义项「完全相同」，不认「包含」：「为什么」包含「什么」，按包含算的话，在 τι（什么）那题写 γιατί 也会被夸「意思没错」。

### 验证

- 判题回归：`scratch/judge_1001/test.cjs` 全部符合；报错里的 5 个例子逐个核对提示分支正确。
- 自动更新：无头浏览器在本地打包产物里真跑（屏蔽云端数据库，不写真实数据）6 项全过：版本没变不刷新、首页发现新版自动刷新、刷新后不反复刷、做题中途不刷且显示提示条、点「返回控制台」后自动刷新、全程无运行时报错。

---

## 📝 [2.9.3] - 2026-10-01

> **主题：乱敲键盘不再算答错次数，提示要靠真写答案换**

家长同意的改法：「中文题里不含汉字的输入、希腊语题里不含希腊字母的输入，不再算一次。」

- 从前答错 3 次（再等 3 秒）就能看提示。9/28–10/1 的做题记录里，希→中题被敲成「jjjk」「fklll」「sss and you have」，每次稍有不同就算错一次，敲 3 下提示就出来了。
- 现在：希→中写的内容里**没有汉字也没有数字**、汉译希 / 单词表复习写的内容里**没有希腊字母**，不算次数，屏幕提示「里没有中文，不算一次。写一个你觉得对的中文意思再交；实在不会，可以点『跳过此题』」。
- 这些输入照样记进做题记录，家长能看到；「跳过此题」照常可用，不会卡住。
- 用 9/27 以来的真实记录回算：希→中 213 次错答里有 97 次（46%）是这种乱敲，今后都不再算次数。
- **局限**：汉译希和单词表复习里，孩子乱敲用的是希腊字母（「Σσσς」「Ηλπλλ」），这条规则拦不住（那边 318 次错答只拦下 1 次）。要不要再加规则，等家长定。
- 验证：无头浏览器在本地打包产物里真点希→中：交「jjjk」「sss and you have」→ 提示不算一次；再交真的错答案 → 从「第 1 次」开始算。测试前后云端数据逐字段比对无变化。

---

## 📝 [2.9.2] - 2026-10-01

> **主题：中文写法不再死板 —— 男孩/男生、水银/汞、丢/失去都算对；全库 2903 个词逐个补了「其他说法」，顺带改掉 84 条错译**

家长的要求：「找出这 12 道纠错题背后的主要问题，然后再检查现有所有可能造成这种错误的机制上的问题，和题库中已经存在、未来一定会发生的问题。……目前我看还是属于表述的范围，太死板。」

### 一、这批报错（9/28–10/1，共 18 条）

| 报的题 | 孩子写的 | 原因 | 结论 |
| --- | --- | --- | --- |
| αγόρι（标准答案「男生」，报了 4 次） | 男孩、男孩子、男童 | 一道题只认词库那一种中文说法 | **题错**，本版修 |
| υδράργυρος（汞，报 2 次） | 水银 | 同上 | **题错** |
| χάνω（失去，错过） | 丢、丢掉 | 同上；B 本词表里明明写着「丢失」，出题时只拿到 A2 那一条 | **题错** |
| έξοδος（晚上出去玩） | 照着这五个字去翻整句话 | 词库中文过窄过怪，它首先是「出口」 | **题错**，中文改为「出口；外出；出去玩」 |
| θήκη（盒子；套子） | （报题目有问题） | 「盒子」放第一，孩子会想到 κουτί | **题错**，改为「套子；保护套；外壳；盒子」 |
| Zέτα（泽塔） | Ζέλτα | 词里的 Z 是英文字母：人名名单认不出它（照样出题），还白白吃掉「允许错一个字母」的额度 | **题错**，字母改对后自动不出题 |
| μια / ο / –（语法填空，报 2 次） | Μια / ο / - | 标准答案用的长横「–」平板打不出来，短横「-」被判错 | **题错** |
| 「Έλα, Γιώργο…」意思最接近下面哪一句？ | ??? | 填空题下面根本没有选项 | **题错**，这类 9 道不再出 |
| Βερολίνο（柏林） | 这是啥？柏林？😒 | 官方 A2 单词表的词，大城市不在「冷门地名」之列 | 保留 |
| Σύλλογος Ενοικιαστών（租户协会） | 出租协会 | 租户 ≠ 出租的一方 | 孩子错 |
| Πώς πέρασες το Σαββατοκύριακο; | Πως **και** πέρασες… | 「Πώς και」是「怎么会」，意思变了 | 孩子错 |
| η ώρα είναι τέσσερις | Τώρα είναι **στις** τέσσερις | 多了「στις（在…点）」 | 孩子错 |
| ιδιαίτερα（特别地） | （报题目有问题，最后自己拼对了） | 题没问题 | 孩子错 |

**做题记录里还有没报、但同样冤枉的**：「法国🇫🇷」（多个国旗表情）、「当的时候」（标准答案「当……的时候」的省略号打不出）、「外套」（μπουφάν）、「外出」（βγαίνω）。

### 二、代码里修掉的根因

1. **同一个意思中文有好几种说法，一道题只认一种。** 新增 `data/zh_accept.json`：全库 2903 个希腊语词**逐词审过**（8 路并行 + 人工复核），2296 个词补了共 5993 条「也算对的说法」（男孩、水银、丢、外套、花菜、削笔刀……）。只放意思完全一样的说法；更宽/更窄、其实是另一个希腊词意思的不放（αγόρι 写「男人」、χιονίζει 写「雪」照样判错）。
2. **同一个希腊词在别的词表里的中文不算数。** χάνω 在 A1 写「失去」、B 本写「丢失；错过」，出题时只拿到其中一条 → 现在同词各表的中文都算对（只用课本词库、官方单词表和课堂笔记，不用旧词库）。
3. **中文答案里的符号**：表情、省略号、引号等一律不算（从前「法国🇫🇷」「当的时候」都被判错；词库里带「……」的释义有 20 来条）。
4. **数字**：从前逐字替换，「十九」变成「109」、「七十」变成「710」，孩子打「19」「70」「12月」全错 → 改成正确换算。同时加一道闸：孩子写了数字，数字就得一个不差（「一千」写「10」不算对）。
5. **反方向的漏洞**：开头的「这/那/我/你/去」只在去掉后还剩 2 个字以上才去。从前「这里」「那里」都被削成「里」（εδώ 写「那里」也算对），「我的」「你的」都成了「的」，「去年」成了「年」。
6. **语法题里打不出来的符号**：43 道答案有长横「–」、9 道有书名号「«»」→ 比对时忽略；38 道有弯撇号「’」→ 各种撇号统一成一个（孩子用直撇号 ' 写一样对）。撇号本身不去掉，因为有题考的就是它（Με ακούς → Μ’ ακούς）。语法特训模块原来另抄了一份比对规则，一并换掉。
7. **9 道「意思最接近下面哪一句」的填空题不再出**（下面没有选项，只能凭空猜整句）；它们的选择题版本照常出。
8. **单词表复习里的短语题**和汉译希的句子题用同一把尺子：实词都写到了，语序不同、多一两个词也算对（Είναι τέσσερις η ώρα）。
9. **单词表里 7 条解析残渣不再出题**（中文空白的「Θεσσαλονίκης)」「καλώ]」「το」，只有一个字母的「Ι」「Ρ」「ο」）。A2 背到第 643 个就会撞上第一条（9/30 背到 545）。
10. **单词表题面不再印出括号里的希腊语**。B 本单词表有 65 条把搭配写在括号里（信贷的（πιστωτική κάρτα 信用卡）），家长一开始标 B 本单词表进度就会直接把答案印在题面上。
11. 词汇题的希腊语比对补上弯撇号等几个打不出来的符号（γι’ αυτό 写成 γι' αυτό）。

### 三、词库数据

- **希腊词里混进了长得一样的英文字母**：103 处（Zέτα、xιονίζει、κρεoπωλείο、oρθογώνιο、OTE、语法题里的 H Μαρίνα……）→ 全部换成希腊字母（`scripts/fix_latin_lookalikes.py`）。Ζέτα 本来就在人名名单里，字母改对后自动不出题。
- **人名名单**加 Δράμα（希腊小城德拉马，与已撤的卡瓦拉同类）。
- **错译 84 条 / 164 处**（清单 `docs/zh_fix_2026-10-01.tsv`，`scripts/apply_zh_fixes_1001.py`）：ρούχο=布→衣服、πλατεία=正方形→广场、νότα=笔记→音符、πρέπει=「我，你……必须」（孩子写「我」也算对）→必须、όταν=什么时候→当……的时候、κάθετα=横向→竖着、τσάντα=钱包→包、Χρόνια πολλά=圣诞快乐→节日快乐；生日快乐、重复录入「快，快，快，快」「烤，烤，烤」等。B 本词表的中文这次也一并审了。
- 没改：πειράζει 的「没关系」（2.8.0 特意保留）；课堂笔记的中文（出自希腊老师，只读不评）。

### 四、验证

- 报错题用例 48 条全部符合（该对的对、该错的错，含男人/儿子/雪/蚊子/租金/温度计/那里/去年/「一千」写「10」）。
- 全库每个词照写自己的中文义项：0 条判错。
- 孩子 9/27 以来的真实作答重判：当时答对的 0 条变错；当时被判错的 12 次现在判对（丢、丢掉、法国🇫🇷、当的时候、外出、男孩、男孩子、男童、外套、水银），其余 111 次仍判错。
- 改动后语法题没有任何两个选项变得无法区分。
- 无头浏览器打开本地打包产物：首页、单词表复习正常，无运行时报错；测试前后云端数据逐字段比对无变化。

---

## 📝 [2.9.1] - 2026-09-27

> **主题：报错不再放出答案；把孩子提过的 37 条报错逐条归类，能在代码和词库里一次解决的全部解决**

家长的要求：「报错之后不要再显示答案了，改掉吧。」「仔细看一看他之前提交的那些报错，都是哪一类问题……一次性把这些问题都解决了。」

### 一、报错不再放出答案

- 单词表复习：点「一键报错」会**立刻亮出答案**（连弹窗都还没提交）→ 删掉。
- 报错弹窗本身印着「题目 + 标准答案」。汉译希和单词表复习里「题目」那一栏其实就是希腊语答案 → 弹窗只显示「你填的」，另加一句「报错不会显示答案，真的不会做可以点『跳过此题』」。
- 不卡人的保证交给「跳过此题」。`AGENTS.md` 规则 B 同步改写，免得以后被改回去。

### 二、37 条报错归类（2026-08-07 至 09-27）

| 类别 | 条数 | 例子 | 处理 |
| --- | --- | --- | --- |
| 词库中文错 | 10 | δώρο=展示、επιτυχία=打、τρέχω=运行、γίγαντας=巨大的、έξω=出去 | 2.8.0 / 2.9.0 已改；本版再补 φτιάχνω 修→做；修理 |
| 判题太死（孩子其实对） | 9 | Δράκο、句子少写「人们」、τώρα είναι στις οχτώ και μισή、东西、εγγονός | **本版修了两处根因**，见下 |
| 出题系统产生的假题 | 3 | 笔记语法表被当成单词（Μου αρέσει）、旧笔记草稿被当题出 | 2.8.0 清了云端那份；本版清掉打包在旧词库里的另一份 |
| 早期格式报错 | 9 | 「(题目类型报错/格式异常)」「未作答」「连连看第 1 组报错」 | 早已不再出现；云端里被误存成「正确答案」的 6 条占位文字已删 |
| 孩子自己错 | 6 | ποδιά 写「脚」、Δημαρχείο 写 Δήμος、φως 写「灯」、χωριό/βγαίνω/αυτός | 2.9.0 起系统会直接点破「这是另一个词」 |

### 三、代码里修掉的根因

1. **「大写开头 = 人名 = 从严判」**。从前只要孩子写的**或**答案是大写开头，就不给错字余量、也不认词形变化。
   平板键盘会自动把首字母大写，孩子几乎每个答案都是 Χωριό / Δράκο / Αυτός，于是全部被从严；
   句子、月份、星期、国名、Καλή όρεξη! 也都是大写开头。→ 现在只看标准答案，且只对名单里的人名从严（人名本来就不出题）。
2. **「差不多就算对」会把另一个真词也算对**。新增一道闸：孩子写的本身是词表里的另一个词、且两者中文义项一个都不重合 → 判错。
   全库扫描：把两个不同的词误认成同一个，旧规则 810 对，新规则 109 对（剩下的主要是 Γαλλία/γαλλικός 这类义项确有重合的）。
   正确写法、无重音写法、首字母大写写法，7401 个词全部照样判对，与旧规则一致。
3. **句子题不再要求一字不差**。中文按「最长公共子序列覆盖 80%」、希腊语按「每个实词都写到（允许变位和一个错字）、最多多 2 个词」判。语法题不走这条。
4. **旧词库里打包的 7/30 笔记草稿不再出题**（`book_id=学习笔记`，22 条）：里面有「κορυφή = 重音在尾部的 ή 上，拼写正确」这种校对备注被当成中文释义。
5. 单词表复习界面英文释义里的残渣删掉 18 处（如 πρόσωπο 后面拖着「καλώ] = to invite」），Να ζήσετε 的中文改成「祝你们白头偕老！」。

### 四、云端数据（家长已同意）

「家长批准的备选答案」表删 7 条：6 条是当年把占位文字（未作答 ×3、连连看第 1 组报错、(题目类型报错/格式异常)、(学生一键报错)）误存成了答案；另 1 条 Δημαρχείο→Δήμος（市政厅≠市政府）。
写之前整表备份，写入带「期间没人改过才写」保护，写完核对只有这一个字段变化。

### 五、说明「为什么没有键盘」那条

拼字题是点字母块，页面上没有输入框，所以平板的屏幕键盘弹不出来。这是题型设计（字母块就是键盘），不是故障。

---

## 📝 [2.9.0] - 2026-09-27

> **主题：答错一定有一句话；同一个答案连按不算次数；写了另一个真词就直接点破；单字答案不再冤枉人**

家长这轮的问题：「他这才没做几天，一下又多出 7 道题（报错）。到底是题的问题还是孩子的问题？……我不希望孩子总有一种，只要题不会，就是题出了错了的那种感觉。」

### 一、查了什么（云端做题记录 9/20–9/27）

- 希→中翻译 140 道里，65 道第一次就对；另外 75 道在第一次答错之后，一共出现了 **312 次间隔不到 0.6 秒的连续提交**。
- 原因有三个，前两个是系统的毛病：
  1. **希→中、中→希两个模块答错时屏幕上什么都不显示**，只有提示按钮上的倒计时变了一下。孩子以为按钮没反应，就一直按；
  2. **同一个错答案再按一次也算「又错一次」**，连按 3 下就把提示刷出来了，用不着动脑；
  3. 他写的常常是**意思相近的另一个真词**（看到「农村」写 χωριό 村子、看到 φως 写「灯」），系统只说错，他就认定是题错了。
- 另外查实**判题确有冤枉**：标准答案是一个字时，孩子按说话习惯写成两个字就算错（鞋子≠鞋、雨伞≠伞、快速≠快），少写一个虚字也算错（给≠给予、坐≠坐下）。词库 3438 词里有 311 个是这种单字答案。
- 这 7 条报错家长已全部点「忽略」，不采纳为备选答案，也不停用。

### 二、改了什么

| # | 改动 | 模块 |
| --- | --- | --- |
| 1 | **答错一定显示一句话**：「还不对（第 N 次）」 | 希→中、中→希、单词表复习 |
| 2 | **同一个答案再交不算次数**，并告诉他「刚才已经交过了，换一个再试」，要看提示就得真的换答案 | 同上 |
| 3 | **写了词表里另一个真词，直接点破**：「χωριό 是一个真的单词，意思是『村庄』，可这道题要的是另一个词」；希→中则说「『灯』一般是 φωτιστικό 的意思，φως 和它不是同一个词」。**不泄露答案** | 同上（只对单词题，不对句子题/语法题） |
| 4 | **单字答案放宽**：多写 1 个字（鞋子/雨伞/乌龟/快速）、只写实字（给/坐/洗）都算对。多出来的字不能改掉意思（我们≠我、不看≠看），且孩子写的那两个字若本身是别的词的意思（海豚、水果、大象）不放宽——全库扫过，不加这道闸会误放 1501 对，加了之后 0 对 | 所有打中文的题 |
| 5 | **单词表复习补上两个漏洞**：认家长批准过的备选答案（从前批了也白批），认中文释义完全相同的同义词（汉译希模块 2.5.0 就有，这里一直漏着） | 单词表复习 |
| 6 | **做题记录一道题只记一条，并记下孩子写了什么**：`a` = 答对时写的，`w` = 交过的错答案，`s` = 跳过。从前希→中每交一次错答案就记一条，周报里「一天 122 题」其实是同几道题反复按出来的；而且只记对错，孩子报「我的答案也对」时没法回头查他当时写了什么。单词表复习、中→希两个模块也开始记录 | 希→中、中→希、单词表复习 |
| 7 | **词表中文改 50 处**：έξω 出去→外面；εκείνον 他→那个人（阳性，宾格）；εξοχή 农村→乡下；郊外；农村；μακριά 离这很远→远；δίαιτα 饮食→节食；饮食；τρέχω 运行→跑；πράγμα 事物→东西；事物；εμπειρία、θυμίζω、κάθομαι、δίνω、σοφός、εκείνη、εκείνος、παροιμία、εκτίμηση 补全常见义项；βγαίνω 英文释义里拖着的「(ε)βδομάδα, η = week」删掉 | 课本词表 + 官方单词表 |

### 三、验证

- 判题函数从真代码截出来跑：19 个中文用例全对；「另一个真词」查询 χωριό/βγαίνω/αυτός/灯 全部命中，写的就是本词（εξοχη 无重音）时不误报。
- 无头浏览器在本地真点：希→中交「灯」→显示「还不对（第 1 次）」；再交「灯」→显示「刚才已经交过了」，提示门槛仍是「再试 2 次」没被刷掉；单词表复习交 χωριό→显示「是一个真的单词，意思是『村庄』」。
- 测试前后各读一次云端数据逐字段比对：**没有任何改动**。

---

## 📝 [2.8.0] - 2026-09-25

> **主题：课本词表 363 处错译改正；新笔记前 7 天真正做到每天必练；后台导入只收单词表**

家长这轮的问题：「这些题错在哪？是什么问题？还有没有类似的，我们需要把它改过来的？」以及「Markdown 直接放进后台，是不是就会计入学习进度、进入艾宾浩斯复习、进入他日常会遇到的题目？这个逻辑是否正确不含 bug？」

### 一、A1/A2 词表的中文是从英文机翻的，363 处改正

孩子最近报的错大多是**题库错、孩子对**：`δώρο` 写成「展示」（英文 present 取错了义）、`επιτυχία` 写成「打」、`τρέχω` 写成「运行」、`γίγαντας` 写成「巨大的」、`πρόσωπο` 写成「人」。

根源是 A1/A2 官方词表的中文一栏标着 `official`，实际是把英文释义机翻过来的。四路逐行复核 2437 个词，标出 377 处，人工复核后改 363 处（另 14 处原译虽不完美但也算对，不改，免得孩子原本答对的写法被判错）：

| 类型 | 例子 |
| --- | --- |
| 多义词取错义 | χάρακας 统治者→尺子、βρύση 轻敲→水龙头、καιρός 小麦→天气、πλατεία 正方形→广场、μπότα 启动→靴子 |
| 词性错 | 国籍形容词 γαλλικός 法语→法国的；法语的、ψέμα 说谎→谎言、ποτό 喝→饮料 |
| 截断 / 英文残片 | 「最喜欢的，亲爱的 (favorite,」→「最喜欢的；亲爱的」、δίπλα「旁」→「在旁边」 |
| 乱码 | ΔΕΗ 南澳希→希腊国家电力公司、ωστόσο 后面拖着三条别的词条 |

- 新写法一律用「；」分隔义项，**不把关键义项放进括号**——判题会先去掉括号再切义项，「姐妹（姐姐或妹妹）」会让孩子答「姐姐」被判错，所以写成「姐妹；姐姐；妹妹」。
- 希腊语那一栏本身残缺的 2 条（只剩 `το`、只剩 `καλώ]`）清空中文，从此不出题。
- **老师笔记里的中文一个字没动**，这次只改课本词表。
- 只改 `word_chinese` 与 `zh_source`，不增删词条、不动 `idx`（背词进度按它记）。清单 `docs/zh_audit_v2.8.0.tsv`，脚本 `scripts/apply_zh_fixes_v280.py`。

### 二、新笔记前 7 天「每天必练」，从前其实没做到

v2.7.0 说笔记词前 7 天每天都出，这只在「进今日卡组」这一层成立。卡组有 400 多个词，6 个题型一共 190 个位，分配时笔记词和别的词一起按 id 哈希洗牌，**没有任何优先**；加上「去掉同义重复」是先到先得、笔记词又排在卡组最末，一撞中文就被丢掉（笔记的 `επισκευάζω` 修 撞上课本的 `φτιάχνω` 修）。

线上实证：9 月 19 日录入的 26 个词，6 天里在有记录的三个题型中一共只出现 8 次，18 个词一次没出现。

`partitionModules` 现在让录入 0–7 天的笔记词先占位、先过去重。拿真代码截出来跑最坏情况（这些词前几天全出过）：

| | 9/25 | 9/26 | 9/27 | 9/28 |
| --- | --- | --- | --- | --- |
| 旧代码 | 0 / 25 | 0 / 25 | 0 / 12 | 0 / 12 |
| 新代码 | 25 / 25 | 25 / 25 | 12 / 12 | 12 / 12 |

### 三、后台导入只收「单词表」

从前任何一行只要同时有希腊语和中文，就被收成一个单词。于是：

- 9 月 19 日那次把 17 号笔记的**语法表**收成了 10 个假单词（`τον` = 单数、`Μου αρέσει` = 后面是单数，动词用单数、3 条题面只有 `###` 的），孩子被考了 25 次；
- 7 月两批把**校验报告里的说明句**收成了 18 个假单词（`γαρίφαλο` = 手写的中文注释笔迹潦草…、`χαμομήλι ⇄` = 洋甘菊 (Chamomile)）。

现在：

- 只收表头写着 希腊语 / Greek / 单词 / 词汇 的表格；文中有单词表时，表格外的文字一律不收。没有表格的纯文字笔记照旧逐行拆分。
- 同一天的同一个词已经录过就跳过，并告诉家长跳过了几个（从前重传一次每个词出现两遍）。
- 找不到 `2026-09-23` 这种日期时先问一声再按今天记（17 号笔记就是这样被悄悄记成了 19 号）。
- 录完弹窗报告「录入 N 个词，记为某日的笔记」。

拿真代码跑全部历史笔记：7/28、7/30、9/13、9/17 读出的词数与笔记原件逐一相等，一条假单词都不再收。

### 四、云端数据（家长同意后，已备份再改）

- 删除 28 条假单词（9/19 批 10 条、7 月两批 18 条），笔记词 106 → 78 条，每批词数与原件逐一对上。
- 19 号的 13 个词换成老师手写的中文（初版照片没写中文，当时是后补的）。
- 17 号的 16 个词日期从 9/19 改回真实的 9/17。
- 删除两条批错的备选答案：`ποδιά` 的「脚」（脚是 `πόδι`）、`δώρο` 的 `δείχνω`（题库已改成「礼物」，留着反而判错）。
- 每次写入都带「云端这期间没被改过才写」的保护（第一次就因孩子正在做题被正确拒绝，重读后再写），写后核对其余字段一个字节没变。

### 五、笔记的 Markdown 格式定型

`materials/notes/` 里给家长上传用的文件只有「日期 + 单词表（希腊语 | 中文）」两样，整篇复制粘贴进后台即可，不再夹校验报告、图源、对号。

### 改动文件

- `frontend/src/data/vocabulary_v2.json`、`glossary_v2.json` — 363 处中文
- `frontend/src/pages/student/StudentApp.tsx` — 笔记词优先占题位
- `frontend/src/pages/admin/AdminDashboard.tsx` — 导入只收单词表、去重、无日期先问
- `materials/notes/2026-09-13.md`、`2026-09-17.md`、`2026-09-19.md`、`2026-09-23.md`
- `frontend/package.json` — 版本号

---

## 📝 [2.7.0] - 2026-09-15

> **主题：课堂笔记录进去就能练；A1/A2 的进度别人再也点不乱**

家长这轮的问题是：「我 9 月 13 号上传了一批孩子的笔记，大概十几二十个单词的翻译。那这些东西对于孩子来说，他是不是这几天就能做得到相关的题呢？他是怎么生成的？是什么原理？」以及「我老婆有可能操作的时候，或者是其他人，他爷爷奶奶操作的时候，可能点错，那一下子进度就乱了，对不对？」

先说结论：**能练到，而且当天就练到了**。查线上 `answer_log` 实证，9 月 14 号 `μαλώνω`（吵架）出现在拼字大作战、`εφορία`（税务局）出现在希→中翻译。但这次也查出三个真问题，一并修掉。

### 一、`(η) οδός` 这类词，从前一道题都出不了

判题有一条老规则：**希腊语字段只要含括号就整条作废**。本意是挡掉 OCR 扫出来的「（可能有变位）」这类垃圾标注，结果把希腊语词表的标准写法 `(ο)/(η)/(το)/(οι)/(τα)` 一起误伤了——那是标注词性阴阳中的通用格式，笔记写得完全正确，是系统太笨。

9 月 13 号那批 16 个词里，有 3 个因此永远出不了题：

| 词条 | 中文（家长的希腊语老师所授，一字未改） | 从前 | 现在 |
| --- | --- | --- | --- |
| `(οι) ειδήσεις` | 新闻 | ❌ 作废 | ✅ 剥成 `ειδήσεις` |
| `(η) οδός` | 地址 | ❌ 作废 | ✅ 剥成 `οδός` |
| `(η) λεωφόρος` | 大陆 | ❌ 作废 | ✅ 剥成 `λεωφόρος` |

新增 `stripLeadingArticle()`，在**导入入口**就剥干净：既救回这些词，孩子拼字时也不用去敲括号。已经躺在云端的旧数据不手动改库，走系统原有的自动迁移通道，下次打开页面自愈。

**中文释义一个字都没有动。** 那些翻译出自 Leon 的希腊语老师（希腊本地人），是日常表达方式，不是错译。

### 二、笔记按「周」分桶——否则新笔记会把老笔记的复习进度清零

这是一个还没发作、但迟早要爆的坑。三批笔记的 `unit` 全被 `getUnitFromDate()` 夹到同一个数字 39：

| 录入日期 | 从前的书名 | 从前的 unit |
| --- | --- | --- |
| 2026-07-28 | `A1-A` ← 被塞进教材里了 | 39 |
| 2026-07-30 | `学习笔记` | 39 |
| 2026-09-13 | `笔记` | 39 |

一旦书名统一，它们就会挤进同一个复习桶。**而一个桶的艾宾浩斯起点取桶里最晚的那天**——再录一批新笔记，老笔记的复习节点被整体推回今天，前面全白背。

新增 `getNoteUnitFromDate()`：书名统一叫「笔记」，但按**录入日期所在的那一周**自动分成独立单元（`unit = 100 + 周数`，和教材单元号 1–39 错开，走到 999 还有十七年）。同一周记的笔记一起复习，跨周互不干扰。

顺带修掉导入页的默认值：从前默认选中 **A1-A**，7 月 28 号那批 26 个词就是这样被塞进 A1-A 教材桶的。现在默认「笔记」，A1/A2 不再作为导入目标——已经学完的教材不该再往里加词。

### 三、A1/A2 的进度，家里其他人点不动了

从前后台一打开「记录这次课」，课本下拉框默认就指着 **A1 第二分册**，随手一记就能把已学完的进度搅乱。更要命的是：**某本书一旦记满 3 次课，系统就不再用内置学习时间轴，改以手记为准**——误操作的后果会一路蔓延到复习计划。

现在：

- 课本下拉里 **A1 两册和 A2 直接不出现**，默认改成还在学的 **B 本**
- A1/A2 进度条上的「✓ 整本学完」按钮，换成 `🔒 已学完 · 锁定` 只读标签
- A1 单词表（1313 词已整本背完）折叠头挂锁，展开可看，但「背到这里」按钮不渲染
- 新增「🔓 解锁已学完的课本」开关：默认关，点开还要再确认一次，打开后整块变红提示
- **不只是藏 UI**：`handleAddPageMark`、`handleFinishBook`、`handleSetGlossaryTo`、`handleDeletePageMark` 四个入口都加了 `canEditBook()` 拦截，绕过界面也改不动

**A2 单词表刻意不锁**：线上数据显示 2026-09-13 还刚记到第 332 个词（共 1682），明摆着还在背。锁的只有「A1 两册课堂进度 + A2 课堂进度 + A1 单词表」四项，定义在 `FINISHED_BOOKS`。

### 四、顺带说清楚：笔记词到底怎么变成题的（不是"提前出好"的）

题库里存的从来只是**一对一对的「希腊语 ↔ 中文」**。每种题型是一台加工机，孩子打开页面那一刻现场加工：

| 题型 | 怎么造题 | 干扰项来源 |
| --- | --- | --- |
| 连连看 | 左希腊语右中文打散 | 同批其它词的中文 |
| 拼字大作战 | 字母打散重拼 | — |
| 智能选择题 | 正确答案＝中文释义 | 已解锁词的中文里挑 3 个，长度相近、专有名词属性一致 |
| 判断对错 | 一半概率换成别的词的中文 | 同上 |
| 希→中 / 中→希 | 直接互译 | — |
| 单词表复习 | 过一遍 | — |

所以笔记词不需要"提前出题"，只要以「希腊语 + 中文」的形状进库，6 台机器立刻能加工。三个限制：**每个词每天只进一台机器**（避免同一个词在多个模块反复撞）；**拼字机器只收不含空格且 ≤15 字母的词**，`φορολογική δήλωση` 这类词组进不了拼字但能进翻译和选择题；**「单元语法与情景特训」进不去**，那 2786 道题是按 B 册课本单元预先写死的。

### 五、艾宾浩斯排期实测（用线上真实数据跑了 32 天）

```
2026-09-13  ✅ 入选   第 0 天   ← 录入当天就进
2026-09-14  ✅ 入选   第 1 天
   …  中间每天都在  …
2026-10-13  ✅ 入选   第 30 天
2026-10-14    未选    第 31 天  ← 退出保底，回归 41 个复习单元的正常轮换
```

**连续 31 天每天都出**，两条规则叠加保证：前 7 天走「最近一周的笔记词无条件加入今日卡组」，第 8–30 天走「最近学完的单元霸占一席」。

### 改动文件

- `frontend/src/pages/admin/AdminDashboard.tsx` — 全部三项改动
- `frontend/src/pages/student/StudentApp.tsx` — 仅括号自动剥离的迁移逻辑
- `frontend/package.json` — 版本号

---

## 🧹 [2.6.0] - 2026-09-09

> **主题：人名不再出题；斜杠答案写哪个都算对；提示不用再干等 10 秒**

家长这轮反馈来自 7 张实拍截图（存在 `problem/`）。原话：「他现在不需要去背人名字，因为翻译人名对他来说没有任何意义，因为他在使用这些人名的时候也没有中文场景。」「这个判定标准是有问题的啦。」「他对于限定时间的这个操作很反感，会一直在那敲键盘。」

### 一、人名、虚构角色、冷门地名，一律不出题

截图里出现过的题面：`Μιγκέλ ντε Θερβάντες`（米格尔·德·塞万提斯）、`Δημήτρης`（吉姆，季米特里斯）、`Αλεξία`（亚历克西娅）、`Κομοτηνή`（科莫蒂米）。这些词只能死记音译，孩子既用不上也猜不到，白占当天题量。

新增 `frontend/src/data/proper_name_blocklist.json`（由 `scripts/build_proper_name_blocklist.py` 生成），按 176 个词头撤掉 **621 条**词条：

| 类别 | 例子 |
| --- | --- |
| 人名 | Δημήτρης、Αλεξία、Μαρία、Πέτρος、Θερβάντες、Σαίξπηρ |
| 虚构角色 / 神话 / 星座 | Αλαντίν 阿拉丁、Σταχτοπούτα 灰姑娘、Ηρακλής 赫拉克勒斯、Πήγασος 飞马座 |
| 冷门地名（纯音译） | Κομοτηνή、Καβάλα、Καστοριά、Ναύπλιο、Μυτιλήνη、Ρέθυμνο |

**保留**国家、大洲、民族与语言、月份星期、学科，以及雅典 / 塞萨洛尼基 / 伦敦 / 巴黎这类孩子本来就认识的大城市。

判定**只对大写开头的词条生效**，所以小写的 `νίκη`（胜利）、`ελπίδα`（希望）、`ειρήνη`（和平）照常出题，被撤的只是同形的大写人名 `Νίκη / Ελπίδα / Ειρήνη`。

各词库实际影响：知识库 202/2955、新课本 198/3439、A1 词表 144/1313、A2 词表 65/1682、B 本 0/967。要加要减，直接改那个 json，不用碰代码。

### 二、斜杠答案：写哪一个都算对

词库用斜杠表示「两种写法都行」，但从前代码是直接 `split('/')`，把整条答案从中间劈开了：

| 词条 | 从前拆成 | 后果 |
| --- | --- | --- |
| `κάνει/έχει κρύο`（天气很冷） | `κάνει`、`έχει κρύο` | 正确答案 `κάνει κρύο` 反而判错 |
| `χτες/χθες`（昨天） | —— | 拼字大作战排出 8 个字母 `χτεςχθες`，必须把两种写法连着拼完 |

新增 `expandGreekSlashVariants()`，展开后的每一条都是**能单独成立的完整答案**：

- `κάνει/έχει κρύο` → `κάνει κρύο` / `έχει κρύο`
- `χτες/χθες` → `χτες` / `χθες`
- `είκοσι ένας/μία/ένα` → 三条完整写法
- `μαθητής/-τρια, ο/η` → 只写词尾的 `-τρια` 拼不成词，丢掉

拼字大作战改成只拼**第一种写法**（`χτες`，4 个字母），提示里的「一共几个字母」也跟着对了。

### 三、中文判题：女人 = 女士

`γυναίκα` 标准答案写的是「女士」，孩子答「女人」被判错。同义词表补上 `女人/女士/妇女/女性`、`男人/男士/男性`。

### 四、提示门槛：10 秒 → 3 秒，次数减半

2.5.3 的「错 5 次 + 熬 10 秒」把孩子晾在那儿，他一直敲键盘出气。家长拍板：门还留着，但别把人晾着。

| 闸门 | 从前 | 现在 |
| --- | --- | --- |
| 看提示 | 开放题错 5 次 + 10 秒 | 开放题错 **3** 次 + **3** 秒 |
| 看提示（选择题） | 选项数 − 1 次 | **⌈(选项数 − 1) / 2⌉** 次 |
| 看答案 | 看完提示再错够 + 再等 10 秒 | 再错够 + 再等 **3** 秒 |

### 五、顺手修掉三条错译

机器翻译串味的老词条：`Μάιος` 可能 → **五月**、`Μάρτιος` 行进 → **三月**、`Τουρκία` 火鸡 → **土耳其**。

> 另外注意到一个成片的问题：`Έλληνας`、`Γάλλος`、`Γερμανός`、`Ισπανός`、`Ιταλός`、`Ρώσος`、`Ολλανδός` 这些**民族词的中文写成了「希腊语 / 法语 / 德语…」**，应该是「希腊人 / 法国人 / 德国人」。这次没动，等家长确认口径后统一改。

### 六、验证

- `npm --prefix frontend run build` 通过。
- 抠出线上真实的判题函数跑用例（`scratch/tsrun/check_0909.ts`），22 条全过：斜杠两种写法都判对、拼字目标词长度正确、女人/女士互认、四个截图里的人名全部撤掉且雅典/中国/五月/周一不受影响。
- 无头浏览器实跑：首页零控制台报错、260 道题照常生成；拼字大作战连翻 20 题、判断对错连翻 15 题，全是正常词，没有人名。
- 测试时自动点「跳过」在云端写下的 87 条当日欠账，已用 `scratch/fix_skip_debt_0909.py` 清除（当天没有任何真实学习记录，其余日期未动）。

---

## 🔒 [2.5.3] - 2026-09-06

> **主题：提示要熬出来，答案要更熬；跳过的题不算做完**

家长原话：「每一道题不能直接上来就看提示，要连续试，尝试大概 5 次以上都错误了才能看提示……为了避免孩子故意快速地敲一些错误答案来刷提示，我们再做一个最低时间的锁死。」

### 一、提示与答案，改成两道熬出来的闸门

从前的规矩是「本题至少认真试过一次」就给看提示（`hintLockedNote`）——填一个字、点一个选项都算数，等于没锁。现在换成两级门槛，**两个条件必须同时满足**：

| 闸门 | 要错够几次 | 要熬够多久 |
| --- | --- | --- |
| **看提示** | 开放输入题 5 次；选择题 = 选项数 − 1（把错的选项全点一遍） | 从题目出现起 **10 秒** |
| **看答案** | 在**看完提示之后**再错够同样的次数 | 从**点开提示那一刻**起再 **10 秒** |

时间锁是专门防「乱敲几个错答案骗提示」的——错得再快也绕不过秒表。按钮上直接写着还差什么：`🔒 再试 5 次 · 还要 9 秒` → `🔒 还要 8 秒才能看提示` → 解锁。

**一并删掉 6 处「错 2 次自动弹提示」**：这些代码会在学生还没够格的时候把提示直接推到脸上，与新规矩正面冲突。

**两类题的例外，如实记下来**：判断对错（2 个选项）和单元语法特训都是**点一下就提交、当场判定**，代码里没有「再试一次」这回事，凑不出错误次数，因此这两个模块**只有 10 秒时间锁**。孩子若乱选一个交上去，仍会立刻看到正确答案——这是刻意保留的，答过了却不知错在哪，等于白错。

### 二、跳过的题不算做完，模块拿不到绿对勾

从前点「跳过此题」是零成本的：走到题池最后一道照样打绿勾。现在给每天每个模块记一本**欠账**（云端 `skipped_date_modules`，按希腊日期存）：

- 点「跳过此题」→ 记一笔；正常做完（**哪怕答错**）→ 销一笔。
- 走完一轮但账上还欠着 → **不打卡**，弹窗说清楚还欠几道。
- 首页卡片右上角原本的绿对勾，换成**统一状态圈**：欠着题 → 红圈 + 白字数字；干干净净做完 → 绿对勾；没做 → 不显示。红圈**优先于**绿勾。
- 再点进这个模块 → 进入**补做模式**，题池里**只发欠的那几道**，学生一进来看到的就是刚才跳过的那题。补完账清空，绿勾立刻到手。
- 集齐 8 个绿勾拿 10 分的规则不变——欠着题的模块进不了完成名单，自然也拿不到当天积分。（真题「写作与口语」不在八大核心里，不受此约束。）

连连看没有「单题」概念，**一组算一笔账**：跳过本组欠一组，全连完销一组。补做时只把欠的那几组的牌捡出来重发，并留一张「新组号 → 原组号」对照表，否则销账会销错人。

### 三、埋在里面的三个坑，一并填了

- **账本必须有同步副本（`skippedRef`）**：走到最后一题时「销账」和「结算打卡」几乎同一瞬间发生，只读 React state 会读到上一拍的旧账本——明明刚把最后一道补完，却还判他欠着、不给绿勾。
- **补做快照要冻结**：补一道就销一笔账，账本会边做边变短。直接拿账本当题池，题池会在做题过程中自己缩水、当前题号立刻越界，学生会莫名其妙被弹出去。所以进模块那一刻把欠账冻结成快照，这一趟只认快照。
- **语法题池拆成两层**：`grammarDrillPoolAll`（完整池，供选择题/汉译希做去重用）与 `grammarDrillPool`（学生这趟真要做的）。不拆的话，补做时选择题和汉译希会凭空多出一批题。
- **回首页就撤快照**：否则首页统计的「今天一共多少题」会跟着补做子集缩水，家长看着莫名其妙。

### 四、配套说明文案

- 首页八大核心徽章下加一行：`🔴 红圈 = 有题跳过没做，补完才变绿勾（真题模块除外）`。
- 所有「跳过此题」按钮的悬停说明改成：`跳过就不算做完：这个模块今天拿不到绿对勾，首页会挂一个红圈，得回来把它补上`。
- 「清除今日打卡」顺手把欠账一起清掉，否则红圈会一直挂着没人弄得掉。

### 五、已知的一个口子

**「一键报错」仍然直接放答案。** 这是 `AGENTS.md` 的红线（任何情况不能把孩子卡死在一道题上），孩子理论上可点报错绕过等待。但每点一次都会进家长后台队列，滥用看得见。

---

## 🔧 [2.5.2] - 2026-09-06

> **主题：连连看不再卡死；每道题敲回车就能交卷**

家长原话：「以前当所有的单词都连完了之后，就自动进入下一题了，结果现在无法进入下一题，点下面那个跳转到下一组也是无济于事。」

### 一、单词连连看卡死在一屏，连也连不动、跳也跳不走

**现象**：截图里进度写着「组 4 / 8」，屏幕上五对词却全是灰的，点谁都没反应，点「跳过本组」只是数字往上跳一格，牌一张没换。

**根因**：「跳过本组」这个按钮从加进来的那天起（`fdbb5ee`）就只把组号 +1，**忘了重新发牌**。于是：

1. 学生在第 1 组点了一次「跳过本组」→ 组号变成 2，屏幕上还是第 1 组那五张牌；
2. 他把这五张连完 → 程序却在拿**第 2 组**的词做「本组连完了没有」的检查，永远为假，所以不推进；
3. 他再点「跳过本组」→ 组号继续 +1，牌依旧不换，此时五张全灰，彻底死局。

**修法**（三处，缺一不可）：

- 「跳过本组」和「自动进下一组」合并成同一个出口 `goToNextMatchingRound()`，**必然重新发牌**，两边不可能再走岔。
- 「这一组连完了没有」的判断从 `checkMatch` 里搬进一个 `useEffect`，判断依据从「按组号算出来的词」改成「**屏幕上真实发出来的牌**」——组号和牌就算再对不上，也不会再把学生卡住。
- 每重新发一次牌就清空「已配对」记录（从前是整个模块一路累加）。

### 二、顺带修掉两个连带毛病

- **组数写死 8 组**：今天题池不满 40 个词的日子，会凭空多出几组空白卡片。现在按题池真实长度算（`Math.ceil(题数 / 5)`），标题上的「总共 40 词」也改成显示真实词数。
- **打卡步数按「组」算**：题池只有三五个词的时候，学生明明全连完了，步数却不够 5，反被判成「没真正做起来」不给打卡。现在改成**每连对一对记一步**。

### 三、新增：每道题敲回车就能提交 / 看下一题

从前只有希译汉、汉译希、词汇表、语法特训这四个**输入框**支持回车，而且各写各的一份逻辑（语法题的回车还只能提交、不能进下一题）；选择题、判断题、拼字、写作这几个模块必须用鼠标去点。

现在统一成**一套机制**：给 15 个「主操作按钮」（确认提交 / 检查答案 / 验证答案 / 下一题 / 完成特训 / 返回主面板）打上 `data-primary-action` 标记，回车就点「当前页面上第一个没被禁用的那一个」。

这样做的好处是**回车绕不过校验**——按钮自己的禁用条件（没选选项、没输入答案）照常生效，回车不会替学生交白卷。四处重复的内联回车逻辑一并删掉，不会一次回车触发两遍。

四个刻意留的口子：

- **中文输入法正在选字**时的回车是「确认选字」，不算提交（`e.isComposing`）；
- **多行输入框**（一键报错的描述框）里回车照旧换行；
- **一键报错弹窗开着**的时候，回车不穿透到底下被盖住的按钮；
- **按住回车不放**不会连点（`e.repeat`）。

**验证**：`tsc` 类型检查通过、`vite build` 构建通过；另用状态机模拟脚本原样跑了截图里那条路径，旧版复现死局（组号 1→2→3，牌始终是 `[1,2,3,4,5]` 且全灰），新版每次跳组都正常换牌。

---

## 🔒 [2.5.1] - 2026-09-05

> **主题：提示只给线索，答案再藏一层；「一键填入」删掉**

家长原话：「你现在这答案一键填入，哇塞，这也太简单了……那连脑子都不用动了嘛。」查证属实，而且不止一处。

### 一、提示框里印的根本不是提示，是答案

`getDynamicTip()` 一直在直接输出「希腊语原词/句 + 中文释义」——那就是标准答案本身；
语法题的解析里还带着 `【课本原句】`（答案已经填好的整句）。按钮也老老实实写着「查看提示 / 答案」。

现在拆成**两层**，7 个模块（拼写 / 选择 / 判断 / 希译汉 / 汉译希 / 词汇表 / 语法特训）统一：

1. **先自己试一次** → 才解锁「💡 查看提示」（这条 2.5.0 已经做了，保留）
2. **提示里只有线索**，绝不出现答案：
   - 要写希腊语的题：首字母 + 一共几个字母 + 中文意思 + 词形线索
   - 要写中文的题：希腊语原文 + 读音 + 答案是几个字、第一个字是什么
   - 课本例句照给，但**答案的位置盖成 ▢▢▢**
   - 语法解析照给，但**整行删掉 `【课本原句】`**，并把答案盖掉
3. **提示面板底部多一个「🔑 还是不会？查看答案」**，点了才展开标准答案与完整解析
4. **点「下一题」，提示和答案一起收起**（`showAnswer` / `showGrammarAnswer` 一并挂进 2.5.0 那个按题号强制收起的 effect，结构上不可能粘住）

遮蔽答案的 `maskAnswerInText()` 有两处讲究，都是踩过的坑：

- **按项目一贯的规矩先去重音再比对**。否则答案 `καμιά` 和解析里写的 `καμία` 会被当成两个词，照样把答案说出去（实测有 10 道题栽在这）。
- **希腊语/拉丁词按词边界匹配，中文按子串匹配**。不然答案是 `ο` 这种冠词时，会把整段解析打成马赛克。

另外把自己写的「词形线索」在语法题上关掉了——那条是按词尾猜词性的，
拿去猜语法题答案会猜出鬼话（把动词 `έχει` 说成「中性名词」），而且答案是冠词时等于直接报答案。

**实测**：2786 道语法题 + 3439 个词汇 + 36 道 A1/A2 真题，提示里 **0 处**出现答案。

### 二、三个后门一并堵掉

1. **词汇表的「✍️ 一键填入标准拼写」——删除。** 这就是家长点名的那个。
2. **词汇表的「💡 查看标准答案」**原来和「跳过此题」并排摆在按钮排上，一进题就能点；
   现在换成「💡 查看提示」（同样要先试过一次），**答案按钮挪进提示面板里**，必须先看提示才够得着。
3. **判断题的「📖 查看課文背景與線索」**，展开的其实是整篇答案详解，而且一进题就能点开；
   现在归到答案层，看了答案或已提交才出现。（判断题上方那块「📖 閱讀背景」是阅读理解题该给的原文，保留。）

### 三、A1/A2 真题的解析整段挪进「查看答案」

那批 `detailed_tip` 是逐字母、逐词的答案详解——拼写题里连 `σ-χ-ο-λ-ε-ί-ο` 都替你拆好了，
盖是盖不干净的。所以真题解析**一个字都不进提示**，提示只给结构化线索 + 一句
「这题出自真题课文，先回想课文里出现过的那一句」。

### 四、作答记录跟着说实话

`logAnswer()` 从前只记「有没有看提示」。现在**看过答案也算用过提示**（`showTip || showAnswer`），
不会把看着答案抄出来的题记成他自己做出来的。

### 没动的地方

连连看那个「同一对错 2 次后显示配对」保留——那是配对游戏，中文和希腊语本来就同时摊在屏幕上，藏了没意义。

**验证方式**：随便进一个特训，先乱答一次解锁提示 → 提示里应该看不到答案（答案位置是 ▢▢▢）→
点「🔑 还是不会？查看答案」才出答案 → 点「下一题」，提示和答案都收起来了。
词汇表里那个「一键填入」按钮应该彻底消失。

---

## ✨ [2.5.0] - 2026-09-05

> **主题：提示不再白送答案、报错能写清楚哪儿不对、停用终于管得住语法题；顺带把「今天」按希腊时间钉死**

家长四问，逐条回应。

### 一、打卡按哪个时区清零？—— 一律希腊时间，和设备在哪无关

`getGreeceDateString()` 走的是 `Intl.DateTimeFormat(..., { timeZone: 'Europe/Athens' })`，
喂进去的 `new Date()` 是**绝对时刻**（跟设备时区无关），再换算成雅典的日历日。
所以**在中国、美国、希腊登录，看到的「今天」是同一天**，打卡也在希腊午夜统一清零。全系统 20 多处取日期，全部走这一个函数。

但查出两处会破坏这个保证的隐患，一并修掉：

1. **`Intl` 的兜底分支算错了。** 原写法 `getTime() + getTimezoneOffset()*60000` ——
   `getTime()` 本来就是 UTC 毫秒，再加一次设备偏移等于按设备时区又挪了一遍，
   **中国的设备和美国的设备会算出不同的「今天」**，正好是家长担心的那种情况。
   而且希腊夏令时 UTC+3、冬令时 UTC+2，代码里写死 +3，每年冬天错一个月。已改成按 UTC 绝对时刻 + 当月实际偏移。
2. **`lib/pageProgress.ts` 的 `todayStr()` 用的是设备本地日期。** 目前没有被调用，但留着迟早咬人，一并改成希腊时间。

另外**在首页直接写出来，不让人猜**：「今日八大核心特训」下面新增一行
`🇬🇷 当前学习日（希腊时间）：2026-09-XX · 每天希腊午夜自动清零`。

### 二、提示不能一进题就点开 —— 现在必须先自己试一次

家长原话：「孩子就一直看着提示做题了。」查证属实，而且比想象的严重：

- 提示框里**直接写着标准答案**（语法特训的「深度语法解析」里更是有 `【课本原句】` = 填好答案的整句）；
- `showTip` 是**拼写 / 选择 / 判断 / 两种翻译共用的一个状态**，跨模块也会带过去；
- 从前靠每个模块的「下一题」函数各自记得收起，漏一个就一直粘着。

两层一起修：

1. **结构性兜底**：新增一个 effect，**只要题号或模块一变，所有提示一律强制收起**，不再依赖各个函数自觉。
2. **提示加闸门**：六个模块的「💡 查看提示 / 答案」按钮，**本题没试过就是锁着的**，
   显示 `🔒 先自己试一次，再看提示`。判定很宽松 —— 填了字、选了选项、点错过、已提交，任意一样都算试过。
   真不会也永远不会卡死：旁边一直有「跳过此题」。

### 三、一键报错现在能让孩子自己写一句话

从前弹窗只有两个罐头选项，家长在后台只看到「题目有问题」四个字，**判断不了到底哪儿有问题**。
现在弹窗里加了一个 200 字的描述框（可以不填），并多了第三个选项「💬 就照我写的这个报上去」，
适合那些既不是「我的答案也对」、也不是「这个词是乱码」的情况。
孩子写的话会在家长后台的待处理清单里以橙色框显示：`✏️ Leon 说：……`。

### 四、一键报错到底有没有用？—— 一半有用，另一半从前是白点的

查证结果如实说明：

| 报错来源 | 「我的答案也对」批准后 | 「这题有问题」停用后 |
| --- | --- | --- |
| 希腊语→汉语 | ✅ 本来就生效 | ✅ 本来就生效 |
| 汉语→希腊语 | ❌ **从前不生效** | ✅ 本来就生效 |
| 语法特训 / 课本原句填空 | ❌ **从前不生效** | ❌ **从前完全不生效** |

两个洞的成因：
- `alternative_translations`（备选答案表）**只有希译汉那一个模块在查**，汉译希和语法特训批准了也白批；
- `disabled_words`（停用清单）**只作用在单词上**（过滤 `allVocab`），
  语法题和课本原句填空压根不在那条链路里 —— 孩子在语法特训里报错、家长点了停用，第二天照样出这道题。

都补上了：
- 汉译希与语法特训的判题**都接进备选答案表**（同一张表里中文备选和希腊语备选各按各的比法比，语种对不上天然匹配不到，不会互相干扰）；
- 停用清单新增 `isDrillDisabled`（按题面首行归一化比对），**语法题与课本原句填空一并生效**。
  实测停用 `Αυτό είναι για ______.` 后，它的**选择题版和填空题版一起消失**（2786 → 2784）。
- 后台按钮文案改为「停用这道题 / 这个词」，确认提示也如实说明影响范围。

---

## 🐞 [2.4.1] - 2026-09-05

> **主题：修家长实测发现的三个 bug —— 填空题不给中文、选择题选项自己乱跳、没做完却打上绿勾**

家长实测反馈三条，逐条查证如下。

### 一、填空题不给中文意思，学生根本不知道该填什么

**属实，而且是数据问题，不是显示问题。**

截图那道 `Αυτό είναι για ______.`（答案 `σένα`），题面下方写着「中文：人称代词（强式与弱式）（手写）· 课本第 8 页」——
这一行其实是**考点名**，不是这句话的意思。少了「这是给**你**的」这个中文，
`σένα / μένα / αυτόν / εμάς` 填哪个都说得通，这道题**无解**。

查了整个 B 本语法题库 2786 道：
- 2505 道题面里本来就带整句中文（第二行括号里），没问题；
- **281 道一个中文都没有**（244 道冠词练习 + 34 道介词冠词缩合 + 3 道人称代词）。

处理：
1. **281 句全部逐句人工翻译补进题面**，格式和原有那 2505 道完全一致。补完全库 2786 道，题面无中文的 = **0 道**。
2. 「中文：」这个标签本身是错的，改成 **「考点：」**（语法特训模块 + 汉译希模块两处）。
3. 顺手修掉 4 处教材抽取时留下的坏希腊语：`Σίδνε¸`→`Σίδνεϊ`、`γράφετ αι`→`γράφεται`、
   `Βλέπω Ο καθηγητής`→`Ο καθηγητής`、`από με για σε`→`από μένα για σένα`。

### 二、选择题的选项一进页面就自己调换位置

**属实。根子在云端快照回声，不在选择题本身。**

`dbService.ts` 的 `onSnapshot` 每收到一次快照就往页面推一个**全新对象**，
哪怕内容一个字都没变。而 Firestore 每写一笔数据都会回声快照（本地待写 + 服务端确认各一次）——
2.3.x 加的「逐题作答记录」正好是**停止作答 4 秒后**批量写一次。
于是：学生盯着题看超过 4 秒 → 记录写上去 → 快照回声 → 整条题池链路全部重算 →
选择题的 `.sort(() => Math.random() - 0.5)` **当场重新洗牌**。「以前没有」正是因为作答记录是新加的。

三处一起修：
1. `subscribeToSharedState` 加内容指纹，**内容没变就不再往页面推**，自己写自己触发的重算全部消失。
2. 选择题选项改用 `seededShuffle`：**种子只跟「这是哪一道题」有关**，重算多少次顺序都不变
   （实测同题两次结果一致；正确答案落位分布 390/388/377/238，四选一时正好各 25%，不会被学生摸出规律）。
3. 同一个根因还在**拼字大作战**上造成了更严重的后果：字母重排 effect 依赖的是整个词对象，
   快照一回声就重跑，`setSpellInput([])` 会把学生**已经敲进去的字母清空**。改成只认词本身的字符串。

### 三、明明没做完，首页九张卡片全打上绿勾

查了云端真实记录：`completed_date_modules` 里希腊时间 2026-09-05 确实躺着 9 个模块 + 当天 10 分大奖标记，
而当天 `answer_log` 里 spelling / tf / matching / glossary / zhgr **一条作答记录都没有**。

找到两条会「没做完却打卡」的路：

1. **连连看空轮级联**（真 bug）：`roundWords.every(...)` 在 `roundWords` 为**空数组**时**恒为 true**。
   词不够 40 个的日子，后面几轮是空的，于是一轮接一轮自动判定「本轮全配对」，
   每 600ms 跳一轮，一路跳到第 8 轮直接打卡 —— 学生一道没做。已修：先确认这一轮真的有词。
2. **打卡没有任何闸门**：每个模块都是「index 走到题池最后一道」就打卡，
   题池是空的或只有一两道时，进来点一下就「完成」。已加闸门：
   `handleGameComplete` 现在要求**实际走过的题数 ≥ min(题池大小, 5)**，题池为空一律不打卡；
   本来就只有两三道题的日子照样能打卡，不会误伤。

另外补了两件事：
- **首页加「其实还没做？清除今日打卡」入口**（在「今日八大核心特训 x/8」下面）。
  打卡是云端一个标记，一旦被误打上，从前学生和家长都没办法自己弄掉。现在一键清今天，
  **历史记录和总积分一律不动**。
- **修作答记录被抹掉的 bug**：`answer_log` 是攒 4 秒写一次的，而模块一做完立刻写打卡记录，
  那次写入的快照回声从前会 `= state.answer_log` 把本地还没写上去的几十条**整个盖掉**——
  这就是每周正确率报告一直是空的原因。改成按「日期+模块+题目+耗时」并集合并，只补不删。

**线上处置**：应家长要求，已清除云端 2026-09-05 这一天的打卡记录与当天大奖标记
（HTTP 200 复核通过）。历史日期、总积分 655、54 条页码进度、29 条作答记录全部原样保留。

---

## ✨ [2.4.0] - 2026-09-05

> **主题：2786 道语法题不再只喂一个模块，掺进「智能选择题」和「汉语翻译希腊语」**

家长提出：「除了单词以外的语法题，是不是只有一个题型可以放？既然有这么多题库，如何放置到更多的位置把它呈现出来？」

**判断属实。** 语法题库共 2786 道，从前只有第 8 个模块「单元语法与情景特训」在消费，
每天 30 道 —— 按这个速度要 **93 天**才轮完一遍。而八大模块里有六个是纯单词题，
B 本每页只有 2.8 个新词，单词模块只能反复出重复的词。

这一版走「第一层 · 小改」：**不新增模块、不改每日总题量**，
只把语法题掺进两个数据结构本来就对得上的现有模块 ——

| 模块 | 掺什么 | 掺多少 | 挤掉什么 |
| --- | --- | --- | --- |
| 智能选择题（30 道封顶） | 语法**选择**题（冠词性数格 / 动词变位 / 课本原题精练） | 8 道 | 单词题 |
| 汉语翻译希腊语（20 道封顶） | 语法**填空**题 + 汉译希特训题 | 6 道 | 单词/句子题 |

做法上没有另起炉灶：选择题模块早就掺过 15 道「课本原句填空」，这条通道是跑通的，照抄即可。

### 三个模块从同一条队列切分，天生不撞题

原来长在语法特训模块内部的「今天该按什么顺序出题」被抽了出来（`grammarOrderedForDay`），
放到最前面；特训模块照旧切前 30 道，剩下的队列再分 8 道给选择题、6 道给汉译希。
同一条队列切分，**三个模块不可能出到同一道题**；同一句被挖了不同空的两道题也按题面去重。

页码闸门（2.3.1 那条硬规则）原样继承：掺出去的题同样必须 `page <= 家长记录的页码进度`。

### 判题：语法题绝不能用模糊匹配

掺进汉译希的语法题走**题库自带的 `acceptable_answers`、归一化后精确比对**，
和语法特训模块的判法完全一致，**不走** `isFuzzyGreekMatch`。
原因：那个函数有词干容忍（`είμαι` 和 `είμαστε` 词干相同），
而语法题考的正是词尾变化，一模糊这道题就白出了。
单词/句子翻译题不受影响，照旧享受「广接受边界」那套容错。

### 顺带修掉一个隐性 bug

`filterDuplicateTranslations()` 是按「答案」去重的，本来防的是同义词刷屏。
但填空题的答案天然会重复（冠词 `την` 全书出现几十次），
这套去重会把填空题**几乎全删光**。现在这类题改为只按题面自身去重。
（当前 B 本才到第 11 页、可用填空题只有 6 道，暂时看不出差别；页码往后走就是实打实的题量。）

### 顺手的体验修正

- 选择题里出填空/语法题时，题头文案从「选择对应的中文释义」改为「选择正确的希腊语形式填空」。
- 整句题面从 36px 降到 22px 并允许折行 —— 原来一整句希腊语会撑爆手机屏。
- 朗读按钮不再把题面里的中文注释一起念出来。
- 汉译希里的语法题带独立紫色标签「语法特训 (Γραμματική)」，并单独显示中文提示行。

### 实测（2026-09-05 直接读 Firestore 线上真实进度核对）

B 本教到**第 11 页**。当前可用语法题池 192 道 →
特训模块取 30 道，掺进选择题 8 道，掺进汉译希 6 道；
**超出已教页码的题 0 道，三个模块之间撞题 0 道**（连跑 09-05 / 09-06 / 09-07 三天均如此）。

选择题 30 道的最终构成：6 道课本原句填空 + 8 道语法选择 + 2 道考试题 + 14 道单词题。
汉译希 20 道：6 道语法 + 1 道考试题 + 13 道单词/句子题。**每日总题量不变。**

---

## 🚑 [2.3.1] - 2026-09-04

> **主题：B 本语法题必须按页码卡住，不能按整个单元放行**

家长指出：B 本实际只上到**第 11 页**。

B 第 1 单元横跨第 8–25 页，课上到第 11 页时这个单元**还没学完**。
`orderDrillsForDay()` 从前是按「单元是否解锁」放行语法题的，
于是第 1 单元名下 46 道题**全部**被放出来 —— 其中 **38 道出自第 12–25 页，Leon 根本还没学到**。

改为按页码卡：B 本的语法题必须 `page <= 家长记录的页码进度`。
A1 两册和 A2 已经学完（走内置学习时间轴），不受这条限制。

顺带调整：「最近学完的单元」这个固定席位，只在它**确实还新鲜（30 天内）**时才占。
否则 B 本刚开课的这段时间里，最近学完的永远是 A2 最后一个单元，天天都在，
A2 会一口气吃掉三个席位。过 30 天让它回到正常轮换里竞争。

按线上真实进度实测（2026-09-04 直接读 Firestore 核对：B 第 11 页，2026-09-02 开课）：
已解锁词 2492（A1-A 739 · A1-B 701 · A2 1032 · B 20），可用课本填空 6 道、可用 B 语法题 8 道；
复习单位 38 个（A1-A 15 · A1-B 16 · A2 6 · B 1），
今天排出 `B U1(在学·p8-11) + A2 U36/U33/U32 + A1-B U21 + A1-A U2`，
横跨 311 天（首页显示「~10 个月」），未来四天每天 343–792 词，六大题型需 190 词 —— 够用。
课本填空虽只有 6 道（B 才到 11 页），但选择题模块是 30 道封顶、不足自动用单词题补满，
**每日总题量不受影响**。

### ⚠️ 这个 bug 暴露出的流程问题

它之所以拖到现在才被发现，是因为**我用假设的页码（20/40/62）做模拟，
却在汇报时把模拟结果写成了「实测」** —— 这会让人以为我核对过线上真实状态。

当时我还给自己找了个理由，说线上数据在 Firestore（`leon_greek_coach/shared_state`）、
本机 shell 读不到。**2026-09-04 已证伪：那条 REST 读取一次就通（HTTP 200，146KB）**，
Firestore 规则本来就是开放读的（网页端就靠它拉数据）。所以「读不到」也是没验证就下的结论 ——
同一个毛病连犯两次。（本仓库 `backend/greek_coach.db` 里那份 `current_page_number=83`
确实是旧系统遗留，早已不是真相来源，这一点没错。）

**定规矩：**
1. 凡涉及 Leon 的真实进度，动手前先跑
   `curl -s "https://firestore.googleapis.com/v1/projects/leon-greek-coach/databases/(default)/documents/leon_greek_coach/shared_state?key=<frontend/src/firebase.ts 里的 apiKey>"`
   读到再算，绝不臆造。
2. 没读到真实数据的推演，一律明写「假设」，不得称「实测」。
3. 说「我做不到 X」之前，先真的试一次 X。

---

## 🚀 [2.3.0] - 2026-09-04

> **主题：复习调度重做（真·艾宾浩斯 + 真单元 + 内置学习时间轴）、全库审题、题库扩到 676 道**
> 本版合并前面三笔「未发布」改动，版本号由用户授权确定为 2.3.0。

### 🔴 内置学习时间轴：不再要家长填任何东西

上一版做了个「补填学习时间轴」的表单让家长填起止日期 —— **这是做错了**。
家长原话：「我直接把答案告诉你了，你直接做到系统里边就可以了呀。」

事实（家长口述）：2025-09-10 开始学希腊语，每周 4 节课，2026-08-25 A2 连考试带学习彻底学完，
整体时间比较平均。这三本书已经学完，没有理由再回头一页一页补记。

改为 `frontend/src/lib/studyCalendar.ts` **内置**：三本书按页数占比分掉这 349 天，
每本书内部按页码线性推算「这一页是哪天学的」。表单删除，家长端只留一块**只读**说明。

| 课本 | 内置学习区间 |
| --- | --- |
| A1 第一分册（182 页） | 2025-09-10 → 2026-01-17 |
| A1 第二分册（169 页） | 2026-01-17 → 2026-05-19 |
| A2（136 页） | 2026-05-19 → 2026-08-24 |

覆盖规则：某本书**真的记满 3 次以上的课**，就以家长的记录为准；否则一律用内置时间轴
（包括「整本学完」那种只有一笔的情况 —— 那一笔会把整本书几百个词压成同一天，艾宾浩斯就废了）。

顺带修好一个更深的坑：从前必须先在后台记一笔页码进度，新词库才会启用；
没记的书走旧的「单元解锁表」，而那张表对 A2 默认返回 `LOCKED`
—— **这才是 A2 从来不出现在复习计划里的真正原因**。

### 🔴 A1 两册终于有了真单元

这两本书的照片 OCR 只认出零星几个单元锚点（A1-A 只认出 1 个），所以之前只能按「20 页一块」
切，界面上写「课本第 X–Y 页」。

但压缩版教材（`（已压缩）LEON_S GREEK TEXTBOOK A1-A/B.md`）里逐页保留了 `Ενότητα N` 标题，
锚点干净且单调递增，只是它数的是**跨页**：`书页 = 起始页 + 2×(跨页号−1)`。
`scripts/ocr/build_a1_unit_map.py` 据此还原出完整单元页码带，并用词库内容逐单元核对：

- A1-A：U1 人名/你好、U4 课桌/学生/记号笔、U7 奶奶/父母、U8 眼睛/头发/蓝色、
  U9 宝藏/骑士/巫婆、U12 书桌/报纸/椅子、U13 邮局/银行/红绿灯、U15 小丑/气球/杂技演员
  —— 与单元主题一一对上，换算成立。另外查明第 10–57 页是**字母表教学区**（单元 1 之前）。
- ⚠️ **A1-B 的单元名是错的**：课本实际是第 16–33 单元（18 个），
  而应用里那份只列到 30，且主题对不上（应用说 U24 是「大自然动植物」，那几页实际在讲天气）。
  所以 A1-B 只显示**真实单元号 + 页码**，不套用那份对不上的主题名 —— 宁可少说，不说错。

零操作实测（家长端什么都不点）：复习单位 41 个（A1-A 15 · A1-B 16 · A2 6 · B 4），
每天排出 `B U4(在学) + B U3 + A2 U31 + A2 U35 + A1-B U21 + A1-A U2`，
**横跨 ~10 个月**，每天 375–789 词。

### ✅ 题库：语法题 120 → 676 道

- B 本从 0 补到 **556 道**，全部由 `scripts/ocr/build_b_grammar_drills.py`
  从课本原文生成（PDF 文字层解码全文 97,981 词 → 1,144 句干净原句），一个希腊语字符不自造。
  只挖冠词与「介词+冠词」缩合 —— 这两类答案由后接名词的性/数/格唯一确定；
  干扰项经**全书语料实证**：该冠词在整本书里从未跟过这个词。
- 按家长要求「不一定完全不能重复，可以让它出现好几种题目类型」：
  同一句课本原句同时产出**选择题**和**手打填空**两种题型 —— 认得出 ≠ 写得出。
- 抽查 20 道全部正确；`scripts/audit/audit_banks.py` 扫 1,181 道题 + 3,439 词，**0 处硬伤**。

---

## 📌 [已并入 2.3.0 · 第三笔] - 2026-09-04

> **主题：全库审题 + 补出 B 本语法题 + 防重复出题 + 学习时间轴补填**
> 版本号待定 —— 按约定由用户拍板。

### 🔎 审题：新增 `scripts/audit/audit_banks.py`

一次扫完学生端会出到的每一道题：语法题 120 · 课本填空 469 · 真题 36 · 词库 3439 词。
只报机器能判定的硬伤（答案不在选项里 / 选项重复 / 填空没有空位 / 答案填回去还原不出原句 /
挖空词与答案不符 / 干扰项与答案是同一个词 / 希腊语里混拉丁字母 …），不做主观评判。

**首轮查出 98 处，逐类处理后归零。**

### 🔴 最隐蔽的一类：8 个希腊语词里混着拉丁字母

`oρθογώνιο` 的 `o` 是拉丁 o，`xιονίζει` 的 `x` 是拉丁 x，还有
`κρεoπωλείο` / `αλφάβητo` / `TΕΙ` / `Zέτα` / `EΥΔΑΠ` / `OTE`。
屏幕上和希腊字母**一模一样**，但「拼字大作战」是逐字比对的：
学生用希腊键盘打出完全正确的词，系统判他错，而他永远看不出哪里错。
顺手修掉两条错译：`κρεοπωλείο`「屠夫的」→ 肉店 / 肉铺，`ΤΕΙ`「科技」→ 希腊高等技术教育学院。

### 🔴 「答案跟题目对不上」的真正根因：同义词只认一个

手写的同义词表只覆盖 9 组（说/看/吃/喝/买/讨论/爱/问/去）。
而词库里**中文释义完全相同的有 47 组**：
「但」= μα/όμως/αλλά，「直到」= ως/μέχρι/έως/ώσπου，「看」= βλέπω/κοιτώ，「再次」= ξανά/πάλι …
学生打出其中任何一个都对，从前只认题目写的那一个。
改成整个词库自动成族（`getZhSenseIndex`）：同一条中文义项下的希腊语词互相接受。
（索引必须懒加载 —— 放模块顶层会撞 TDZ，整个应用白屏。）

### 🟠 汉译希题面在泄题

67 条释义把希腊语搭配写在括号里，例如
`πιστωτικός → 信贷的（πιστωτική κάρτα 信用卡）`。
题面直接把整条印出来，等于把答案抄给学生看。
题面改为只显示中文义项（`promptZhOnly`），完整释义留到答对之后的解析区。

### ✅ 补出 B 本语法题 254 道（原先一道也没有）

`materials/question_banks/Question_Bank_B_Units_40_59.md` 那份号称 1500 题的题库
**是模板灌水，已确认不可入库**：拿 `λέξη 1-11 (η)` 这类占位词当考点，
判断题清一色「通常用于表达与本单元主题完全相反的否定语义」，
8 道翻译题全是同一个句式套不同单词。

改为 `scripts/ocr/build_b_grammar_drills.py` 从**课本原文**生成，一个希腊语字符都不自造：

- **句源**：B 本 PDF 文字层解码全文（97,981 词）→ 过滤出 1,144 句干净原句
  （原先只用 `sentences.json` 的 469 句，那份是给填空题用的、过滤极严）。
- **只挖两类空**：冠词、「介词+冠词」缩合。这两类的答案由后接名词的**性/数/格唯一确定**。
  代词弱读、介词、连词看着也能挖，但一句里常有好几个说法都成立
  （`και` 换 `αλλά` 未必错），拿来出选择题就会再次制造「答案跟题目对不上」，**一律不碰**。
- **干扰项靠语料实证，不靠语法推理**：统计全书所有「冠词+下一个词」搭配，
  只有当某个名词形式在全书里**只跟过一种冠词**时才出题，
  干扰项只从「全书从没跟过这个词」的冠词里选。
- 抽查中发现并修掉两类瑕疵：① `Περιβάλλοντος είναι…` 这种上一行被截断的残句
  （改为「上一条非空行没有句末标点就整行丢弃」）；② `Δεν ___ πηγαίνει καλά` 里的
  `τα` 根本不是冠词、是习语 `τα πηγαίνω καλά` 的代词，答案虽对但解析会胡说
  （改为空格后必须是名词/形容词，词尾像动词变位的一律不出）。
- 人工逐条抽查 20 道，全部正确。

语法题库：**120 → 374 道**（A1/A2 120 + B 254），B 本 20 个单元每单元 3–29 道。

### ✅ 防重复出题（家长要求「至少连续三次不碰见相同的题」）

**不新建任何存储。** 每天出哪些题是「日期 + 已解锁内容」的**纯函数**，
所以把前 3 天原样重算一遍，就精确知道那几天出过什么，今天避开即可。
换设备、清缓存、家长改进度都不会算错，也不往云端多写一个字节。
覆盖六大题型 + 课本原句填空 + 语法特训。
模拟连续四天：**重复 0 道**。
原则是「够用才避」——不够用时旧题仍然顶上，**题量一道不许减**。

### ✅ 家长端新增「按学习时间轴补填」

点一次「✓ 整本学完」只记下一条进度，整本书几百个词都被当成那一天学的，
艾宾浩斯失去唯一的输入。填上真实起止日期（默认 2025-09-10 → 2026-08-25，
家长口述「每周 4 节课，时间比较平均」），三本书按页数匀速铺开、每周记一笔。
实测「记忆横跨周期」从 **~1 个月恢复成 ~9–11 个月**。

---

## 📌 [已并入 2.3.0 · 第二笔] - 2026-09-04

> **主题：复习调度从「按页抽」改成「按单元抽 + 真·艾宾浩斯驱动」**
> 版本号待定 —— 按约定由用户拍板。

### 🔴 根因：复习单位是「一页」，一页只有 3–4 个词

B 本改按页解锁后，`selectedUnitKeys` 选的其实是**页**，不是单元。
实测（9 月 4 日）：6 张复习卡 = 6 个页 = **26 个词**，
而八大模块一天要出 **约 260 道题**（连连看 40 / 拼字 40 / 判断 40 / 选择 30 / 希汉 20 / 汉希 20 / 词表 40 / 语法 30）。
差额由 `modulePartition` 里的兜底分支**从全部已解锁的 3400 个词里随机补**——
今天补了 160 个词，占六大题型的 84%。**首页写的「今天复习这 6 页」和实际做的题基本无关。**

### 🔴 根因：所谓「艾宾浩斯」从没参与过选择

旧 `selectedUnitKeys` 是把已解锁内容按日期排成一串，然后**按位置**固定抓：
最后 1 个 = 最近、倒数第 2 个附近轮换、25–75% 段抓 2 个、**最前 25% 段固定抓 2 个**。
`EBBINGHAUS_INTERVALS` 只用于首页那个计数和卡组内排序，**从未参与「今天复习谁」**。
后果：最前 25% 恰好全是 A1-A/A1-B → **每天必然出现 A1**；
A2 落在中段、被页数更多的 A1-B 挤掉 → **A2 几乎永远轮不到**。

### 🟠 根因：拿 B 本目录去解释任何一本书的页码

`bUnitOfPage(page)` 只查 `b_syllabus.json`，但调用处不判断书本。
于是「A1 第一分册 第 174 页」被标成 **B 本**的「第 11 单元 · 旅行·假期·景点·交通」，
连语法点也一起串台。「今日复习任务分解」与「今日学习导学」两处都中招。

### ✅ 改法

新增 `frontend/src/lib/reviewUnits.ts`，把复习单位从「页」升级为「单元」：

| 课本 | 复习单位 | 依据 |
| --- | --- | --- |
| B（在学） | 学完的按真单元；**正在学的那个单元按页**（只到今天上到的那一页） | `b_syllabus.json` 20 个单元 |
| A2 | 教材真单元（第 1–6 单元） | 词库已带真实单元号 31–36，页码带与 `A2new_unit_page_map` 互相印证 |
| A1 儿童版两册 | **页码区块（20 页一块）**，界面如实写「第 X–Y 页」 | 教材本身没有可靠的单元页码带，OCR 只认出零星锚点，**不编造单元号** |

选择规则（`pickDailyReviewUnits`）：

1. 正在学的那个单元固定一席
2. 最近学完的那个单元固定一席（刚学完忘得最快）
3. **A2 固定两席**——刚学完、难度最大，家长指定优先
4. 其余按久远度分档铺开；档内先看**今天到没到艾宾浩斯节点**，再看课本权重，最后按日期轮换
5. 每本书一天最多两席，保证每天至少覆盖三本书

实测效果（同一天、同一份进度数据）：

| | 改之前 | 改之后 |
| --- | --- | --- |
| 6 个复习单位供词 | **26 词** | **410 – 867 词**（去重后 393 – 717） |
| 六大题型需 190 词 | 需从计划外补 160 个 | **一个都不用补** |
| A2 出现 | 几乎永不出现 | **每天固定 2 个单元** |
| 每天覆盖课本数 | 常年只有 1–2 本 | 至少 3 本 |

### ✅ 顺带修好

- **题量一道没减**，八大模块保持约 260 题（家长明确要求）。
- 首页「今日特训卡组」从显示卡组词数改为显示**真实题目总数**，副行写明「取自今日 N 个单元共 M 词」。
- 「今日复习任务分解」每张卡新增到期徽标：`遗忘曲线第 N 天 · 今天该复习`——看得见为什么今天选它。
- 「今日学习导学」标题口径统一：学过的只说单元，正在学的写「第 N 单元（正在学，已上到第 X 页）」，A1 儿童版如实写页码区间。
- 课本原句填空（469 道，PDF 文字层解码）与语法特训，**都改为优先出今日复习单元的题**，不再全书乱抽。
- 删掉 `bUnitOfPage`（跨书串台的源头）与已被取代的 `unitDateOf` / 死代码。
- A1 区块页码用实际有词的页，不再标出「第 181–200 页」这种课本根本没有的页数。

### ⚠️ 已知未解决

1. **`整本学完` 会把一年压成一天。** 家长点一次「✓ 整本学完」只记一条进度，
   于是 A1 全书 739 个词都被认成那一天学的，遗忘曲线失去了唯一的输入，
   「记忆横跨周期」也只能算出 ~1 个月。**需要家长补填各书实际学习的起止月份。**
2. **B 本没有语法特训题。** `unit_knowledge_drills.json` 只覆盖 A1-A/A1-B/A2 共 39 个单元、120 道题，
   一道 B 的都没有；30 题/天意味着约 4 天一轮回。
   `materials/question_banks/Question_Bank_B_Units_40_59.md` 那份「1500 题」是模板灌水
   （含 `λέξη 1-11` 这类占位词、整段复读的判断题与翻译题），**不可入库**。

---

## 📌 [已并入 2.3.0 · 第一笔] - 2026-09-04

> **主题：学生端首页补上 B 本按页解锁后的「没同步到」的地方**
> 版本号待定 —— 按约定由用户拍板。

B 本改成按课本页码解锁之后，词的单元号是「1000+页码」的**合成号**（第 186 页 → 1186）。
学生端首页有几处仍拿它当真单元号用，于是显示出一堆看不懂的东西。这次一并补齐。

### 🔴 修复：首页「记忆横跨周期 ~NaN 个月」

`getUnitStudyDate()` 遇到合成单元号时返回的是一个**假字符串 `'PAGE'`**，不是日期。
它一路漏进 `spannedMonths` 的日期减法里 → `new Date('PAGE')` 是无效日期 → 算出 `NaN`。
当首页六档复习全是 B 本内容时，必然显示 `~NaN 个月`。

改法：新增 `unitDateOf(bookId, unitNum)`——合成单元号直接查家长记的课堂进度
（`getPageDate`：这一页是哪天讲到的），返回真日期。`'PAGE'` 这个假值不再进入任何日期计算。
连带修好：复习卡片下方原本空白的日期区间，现在显示真实上课周。

### 🟠 修复：复习卡片显示「B1 U1186」

合成单元号被当成单元号直接印出来了。按家长要求改成分档口径：

| 档位 | 现在显示 |
| --- | --- |
| 最近的复习 | `B p186` · 课本第 186 页 · 健康 · 道路安全 |
| 稍近 / 稍远 / 最遥远（5 档） | `B U12` · 第 12 单元 · 健康 · 道路安全 |

家长原话：「最近的可以是多少多少页，稍近的、稍远的、最遥远的应该是单元，不用写多少页」。
两张卡片落进同一单元时才补页码（`B U12·p150`），避免出现两个一模一样的标题。

### 🟠 修复：今日学习导学「第 1186 单元」+ 学习区间被推算到四十多年后

- 标题：`第 1186 单元` → `课本第 186 页 · 第 12 单元: 健康 · 道路安全`，希腊语侧同步为 `Ενότητα 12 · σελ. 186`。
- 学习区间：原走 A1/A2 那套推算课表（`getUnitDateRange(1186)` = 起始日 + 16380 天，落到 2070 年）。
  B 本改为显示家长记的**真实上课周**。
- 语法点：原落到兜底句「主要涵盖当前章节语法知识点及课后练习」。
  现改为读 `b_syllabus.json` 里课本目录原印的教学大纲（中文对译）；复习单元（5/10/15/20）另给专门文案。

### 🔎 核过一遍：B 本 967 词是对的，不存在两个数字打架

家长问「我的单词表好像是 1500 个词，怎么显示 967」。逐环节核对，全线一致：

| 位置 | 数量 |
| --- | --- |
| 印出来的 `Ellinika_B_Glossary_CN.pdf`（26 页，扉页写明） | 967 |
| 家长端「已解锁 x / 总数」 | 967 |
| 家长端「单词表背诵进度 · B 单词表」 | 967 |
| `glossary_v2.json` 的 `lists.B1` | 967 |

1500 这个数应该是记混了中间稿：粗筛 2230 → 归并配额 1374 → 人工逐条校对砍到 **967**。
被砍掉的是人名地名、A1/A2 已学词、纯变位形式与解码杂质。

### 📁 改动文件

- `frontend/src/pages/student/StudentApp.tsx`（唯一改动文件）
  - 新增 `B_SYLLABUS` / `bUnitOfPage()`：课本页码 → 第几单元
  - 新增 `unitDateOf()`：取代假字符串 `'PAGE'`
  - 重写 `spannedMonths`、`uniqueUnitsList`，改写「今日学习导学」区块

---

## 📌 [未发布] - 2026-09-03

> **主题：B 本词库入库（967 词，按单元编排）+ 解码器 3 处缺陷修复 + 单词表进度改成点选**
> 版本号待定 —— 按约定由用户拍板。

### 🟢 B 本词库：从「一个词都没有」到 967 词

家长指出家长端 B 本卡片写着「课本填空题 x/150」，与 A1/A2 的「已解锁 x 词」对不上，看不懂。
根因是代码在**词数为 0 时静默换了另一个指标**，实际情况是 **B 本单词一个都没入库**。

B 本没有官方配套词表（A1/A2 有希腊教育部 3038 词带中文），不能沿用 A1/A2 那套
「拿官方词表当标准答案册去反查课本」的封闭集做法。改成四步：

| 步骤 | 脚本 | 产出 |
| --- | --- | --- |
| ① 教材点名的生词 | `b_lexeis.py` | 按 PDF 坐标提取每单元「Λέξεις, λέξεις」方框，39 框 344 词 |
| ② 全书取词 | `b_candidates.py` | 剔除 A1/A2 已学、虚词、碎片、基础代词数词 → 2202 条 |
| ③ 归并精炼 | `b_refine.py` | 归并变位 1616 簇、剔人名地名、剔基础词、按单元配额 → 1374 条 |
| ④ 人工逐条校对 | `B_review/*.tsv` | 校正原形、配中文英文词性，再砍约 400 条漏网词 → **967 条** |

- 中文标 `zh_source='claude'`：**不是官方译文**，与 A1/A2 的 `official` 明确区分，日后要复核或替换成权威来源，一条筛选就能捞出来。
- 「Λέξεις, λέξεις」方框是教材自己点名「这个要学」的生词，是最强的选词信号，全部优先收录（最终 95 条带 ★）。
- 词表 PDF：`raw_books/raw_sources/glossaries/Ellinika_B_Glossary_CN.pdf`（26 页，**按单元编排**，不按首字母）。

### 🔴 修复：PDF 解码器 3 处缺陷（影响面比词库本身更大）

1. **解码表漏了 5 个字形**（`˚→ϊ  Õ→Ά  ÿ→Ί  ˝→ΐ  ﬂ→Ώ`），全书约 250 处实词被写坏：
   `προϊόντος` / `Ίσως` / `ταΐζω` / `Ώρα` 之前全是乱码。
2. **整页解码是错的**。书里有 29 页上半截老编码、下半截正常 Unicode，整页解会把正常那半毁掉
   （真 `μ` 写成 `Β`、真 `π` 写成 `Ι`），`συμφωνήσουμε` 变 `συΒφωνήσουΒε`。
   改成逐行判断，且对 `μ γ π Δ` 这 4 个「本身就是真希腊字母」的有歧义字形，
   只在整行证据充分时才解。**坏词 71 → 0**。
3. `decode.py` 原本躺在 `scratch/`（未入库），且映射键里有一个私有区字符，手抄必丢。
   已移入 `scripts/ocr/` 用转义写死，解码步骤固化为 `b_decode.py`，全流程可重跑。

### 🟡 修复：B 本词进库后会「自己解锁」

`v2ToWord` 原本在 `unit != null` 时直接用真实单元号。B 本真实单元号是 1–20，
**与 A1-A 的单元号撞车**，会落进 `getUnitStudyDate` 里「单元 ≤30 按默认课表自动解锁」的分支
—— 967 个词会不受家长控制自己放出来。已改为 b1 一律用「1000+页码」的合成单元号。

### 🟢 家长端：单词表进度改成「点词定位」

家长反馈「1000 多个词没编号，让我数第几个根本没法操作」。改为：
展开一个希腊字母 → 看到该字母下所有词 → **点哪个词就是背到这里**。另加搜索框（中文/希腊语/英文都能搜）。
字母格用颜色区分：绿=整段背完，紫=正背到这里，白=还没到。
处理了重音大写（`Ά→Α`）与词表里混入的拉丁同形字母（`A/K/O/X→Α/Κ/Ο/Χ`），否则同一个字母会被拆成好几堆。

### 🟢 家长端：B 本词表接进「单词表背诵进度」，按单元折叠

967 词入库、26 页词表 PDF 印出来之后，后台的「单词表背诵进度」里仍然只有 A1/A2 两张表
——家长手上有纸，却没地方标 B 本背到哪。这次补上：

- `scripts/glossary/build_glossary_b1.py` 把 B 本 967 词写成一张词表（`glossary_v2.json` 的 `lists.B1`），
  **编号与词表 PDF 逐条一致**：单元 1→20 升序、单元内按去重音字母序，与 `make_b_glossary.py` 同一套排序键。
  已逐条比对 HTML 源：967/967 全对，95 个 ★ 也对上。家长照着纸点，点到第几个就是第几个。
- 折叠方式**随这张表自己的编排走**：A1/A2 按首字母（官方词表就是这么排的），
  **B 本按单元**（家长原话「按照单元把它入库」「不要再按照首字母来排了」）。
  由 `GLOSSARY_RANGE[*].groupBy` 决定，不是写死的 if。
- 学生端「背单词表」模块原本把词表键写死成 `g === 'glossary-a1' ? 'A1' : 'A2'`，
  B 本进来会被误当成 A2。已改成查表。
- id 号段 960001–960967，与 A1（900001+）、A2（950001+）不重叠。

### 🟢 B 本课本原句填空：150 道 → 469 道，并修掉 3 类坏题

**为什么原来只有 150 道**：出题过滤器有一条硬规则「句子里只要有一个实词认不出，整句丢掉」——
本意是挡住解码/OCR 杂质。但当时 B 本 967 词还没入库，**一句里只要出现一个 B 阶段的生词就会被整句判死**，
所以 356 页的书只活下来 150 句。现在把 B 的已知词形并进来（B_vocab 的 1555 个实际词形
+ B_candidates 里全书出现 ≥3 次的词形），硬规则一条没松，认识的范围诚实地扩大了 → **469 句**。

**修掉的 3 类坏题**（旧的 150 道里有 23 道属于这几类，已淘汰）：

| 问题 | 例子 | 处理 |
| --- | --- | --- |
| **答案就写在题干里** | `Περιμένουν ______. Δεν περιμένουν εσένα.` | 只挖「在这句里只出现一次」的词 |
| 语法对照示范行 | `Το άνοιξες το δώρο; = Τ' άνοιξες το δώρο;` | 含 `=` 的行不收 |
| 附录页句子 | 书页 363–390 的听力原文与答案页 | 超过最后一个单元（356 页）不收，家长按页码也永远解锁不到 |

**干扰项重做**：原来只按「长度相近 + 首字母不同」挑，于是 `εξωτερικό`（中性名词）会配上
`Βουλγαρία / Ισπανός / 人名 Ρέα` —— 靠词尾和大写就能排除，题目形同白送。
改成**优先挑词尾相同的词**（希腊语的性、数、格全写在词尾上），并**排除人名地名**：
`εξωτερικό` → `καλλυντικό / μυστικό / απορρυπαντικό`，`τραπέζι` → `μαγαζί / καρπούζι / ρύζι`。
469 道里 59% 有至少 2 个同词尾干扰项，人名干扰项 0 个。

**顺手修的路径 bug**：`build_sentences.py` 读的是 `scratch/pdf_verify/B_pdf_decoded.txt`
——那是未入库的旧副本，且早于解码器的 3 处修复。已改读 `materials/textbooks/derivation/` 下的入库版本。

全量校验（469 道全过）：逐字能在课本解码全文里找到出处、答案不泄漏、选项 4 个且含答案、
题干有挖空标记、id 不重复、20 个单元全覆盖。

### 🟢 B 本教学大纲入库（语法点 71 条 / 功能句型 77 条，书上原印）

`scripts/ocr/b_syllabus.py` 从课本目录（περιεχόμενα）提取每单元四栏：主题、交际功能、
**功能句型**（书上的原句）、**语法点**。20 个单元全提到，其中 16 个有语法栏，
另外 4 个（5/10/15/20）是复习单元 `Πάμε πάλι!`，书上本来就没有语法栏 —— 数量自洽。

产出 `materials/textbooks/B_syllabus.json`。这是**书上原印的教学大纲，不是推断的**。
71 条语法点已逐条配中文（`scripts/glossary/build_b_syllabus_zh.py`，71/71 全配上、主题 20/20，
无一条落空；中文是术语对译，`zh_source=claude`，非官方译文）→ `frontend/src/data/b_syllabus.json`。

**线上生效处**：家长端「课堂进度」的 B 卡片，现在会按当前页码显示
**「现在在学 · 第 N 单元（课本 pX–pY）」+ 单元标题 + 主题 + 该单元的语法点（中文）**。
例：记到第 203 页 → 第 12 单元《Ένα ατύχημα στους δρόμους》· 健康 / 道路安全 ·
担心从句、持续虚拟式、简单与持续虚拟式的区分、辅音连缀。
（20 个单元页码区间连续覆盖 8–356，与家长端滑块范围完全一致；复习单元如实写「课本本身没有新语法点」。）

**没做的事，以及为什么不做**：没有拿这些自动生成语法题。课本目录里的 67 句"功能句型"
（`Αυτούς θα τους πάρω εγώ.` 这类）语法点常常落在虚词上，而通用挖空规则只挖 4 字母以上的实词
—— 挖出来的题**看着像语法题，其实没在考那个语法点**。这种空壳内容正是本次教材重建要清掉的，
所以宁可先只上大纲。B 本要真出语法题，得按语法点逐条设计题干，是下一步的事。
> 踩坑：解码全文里有换页符，`grep` 与 Python 的行号对不上，按行号写死切片会把目录尾部截掉
> （U20 整个丢失、U19 语法点少一半）。已改成按内容自动定位起止。

### ⚪️ 待确认（未做）

- ~~A1/A2 的中文词表 PDF 存在同样的字体缺陷~~ —— **2026-09-04 查实：这条判断是错的，已撤销。**
  当时是照着 HTML 里的 CSS 推的，但那两份 PDF 根本不是 Chrome 排的，是 **PyMuPDF** 排的
  （内嵌 Charis SIL Regular/Bold + Noto Serif），**重音全都是好的**。
  实际存在的是另一个小毛病：个别希腊字母在主字体里取不到，逐字回退到另一套，
  于是同一个词里字母粗细不一（`Αργοστόλι` 的 `σ τ λ` 偏粗）。
  用 Chrome 重排试过，字体是统一了，但页数从 16/24 页涨到 34/48 页。
  **用户 2026-09-04 决定：本地 PDF 不再调整，只管线上。** 本地文件已恢复原状，勿再重做。
- B 本语法点仍未系统性出成题。

---

## 📌 [v2.2.0] - 2026-09-03

> **主题：教材重建（拆掉编造的内容）+ 家长端按页码控进度 + 出题去重复 + 每周报告**
> 方法与证据全过程见 [`docs/A段教材重建_进度与方法.md`](docs/A%E6%AE%B5%E6%95%99%E6%9D%90%E9%87%8D%E5%BB%BA_%E8%BF%9B%E5%BA%A6%E4%B8%8E%E6%96%B9%E6%B3%95.md)
> 与 [`docs/教材PDF与Markdown核对报告_2026-09-02.md`](docs/%E6%95%99%E6%9D%90PDF%E4%B8%8EMarkdown%E6%A0%B8%E5%AF%B9%E6%8A%A5%E5%91%8A_2026-09-02.md)。

### 🔴 查实：原有教材内容与单元名是编造的

- A1-A / A1-B / A2 三份 Markdown 教材系编造。证据：这三个 PDF 是手机照片、**没有文字层**（任何工具都读不出文字）；三本书的照片**页序全是反的**，而 Markdown 按正序编排；5 处随机抽查**全部对不上**原书。
- **单元名同样是编的**：App 写「A1-B 单元27 = 闲暇时光与兴趣爱好」，但真书第 96 页页眉印着 `Ενότητα 27`，标题是 `Αγαπώ τα αθλήματα`（我喜欢运动）；App 把体育安在了单元 20。
- 旧词库 **4034 条中 2042 条不可用（51%）**：占位符、整句当单词、练习选项碎片。B 本每单元 110 条里 **100 条是占位符（91%）**。
- B 本（`Ελληνικά Β.pdf`）不同：它有文字层，只是用了 2012 年的旧字形编码。已解码，385 页比对**中位准确率 97.4%**，是真的。

### 🟢 新增：从官方原始资料重建的词库

- **权威词典 3038 条**，来自希腊教育部 / 希腊语中心官方词汇表 PDF（中英双语），含 `-άω/-ώ` 双写归一。
- **`vocabulary_v2.json` 2472 个真词**，逐页 OCR + 封闭词表反向搜索得出，**无一条占位符**，每条带书名、首次出现页码、全部出现页、命中方式（`exact` 1504 / `stem` 869 / `lambda` 99）。
- **中文释义 100% 覆盖**，来源分四类留痕：`official` 2278 / `fix` 52 / `claude` 120 / `xref` 22。
- **更正官方中文词表的同形词误译 27 组**（该中文词表由英文机翻）：`χελιδόνι` 吞→燕子、`Νίκος` 缺口→人名、`κουπί` 排→桨、`παρέα` 公司→一伙朋友、`κολλάω` 坚持→粘贴、`τζάκι` 火场→壁炉、`Γάλλος` 法语→法国人 等。
- **`glossary_v2.json`**：官方单词表按字母序编号（A1 1313 词 / A2 1682 词），供家长控制背诵进度。
- **`sentences.json` 150 道课本真句子填空题**，全部来自 B 本 PDF 文字层解码原文（非 OCR，逐字精确），覆盖 B 全部 20 单元，每题带出处页码。

### 🟢 新增：家长端按课本页码控制进度

- 每次课记一笔「今天上到第几页」，词按**书内首次出现的那一页**解锁，艾宾浩斯锚点挂在页上而不是整个单元 —— 不必等整个单元学完。
- 每本书「✓ 整本学完」一键按钮；书目顺序按在学优先（B → A2 → A1-B → A1-A）。
- **单词表背诵进度**：原来是写死的 `scheduled_date` 固定日程，家长无法控制；改为家长标「背到第几个」，学生端跟着走。
- 旧「单元课程与特训授权控制台」默认折叠（那个「32/110%」的激活方式家长看不懂），保留展开入口。

### 🔴 修复：同一个词在 5 种题型里反复出现

- 根因：`getRotatedModulePool()` 让 6 种题型**都从同一副牌里重抽**，只换随机种子。
- 改为**分配**：每个词当天只进一种题型，每天轮换「谁先挑」。验证：50 词牌堆分出 50 个位置、不同词 50 个、**重复 0 个**。
- 课本填空题占选择题一半，把「全是单词题」拉回语境。

### 🔴 修复：报错机制会污染判题引擎

- 原来判断题报错传的是写死字符串 `'(学生判断题一键报错)'`，家长一点批准，**这串中文就成了该希腊词的合法答案**。
- 重做：学生点报错先问原因 —— ①我的答案也对（学生没填答案时该选项禁用）②这道题本身有问题 ③先不报。
- ②可由家长**直接停用这个词**，进黑名单不再出题；家长端加「已停用的词」清单可恢复。

### 🟢 新增：每周做题报告

- 逐题记录：日期 / 模块 / 题目 / 对错 / 是否看提示 / 耗时。
- 家长端报告：本周总题数、正确率、看提示题数、平均每题用时；每天一行明细；分题型正确率；本周错得最多的词；可翻上一周。
- **如实说明**：逐题记录是本版新加的，以前的答题过程系统从未保存过，**历史数据补不出来**；无数据时报告直接写明，不伪造。

### 🔴 修复：三个会让新功能静默失效的 bug

1. `selectedUnitKeys` 用单元日期过滤，对按页解锁的合成单元号返回 `LOCKED`，会把按页解锁的词全部丢光 —— 家长记了进度也没反应。
2. 家长若记录 B 本页码进度，原逻辑会把旧 b1 词整本换掉，而新词库没有 b1 词，导致 **B 词汇全部消失**。
3. `dbService` 的订阅回调逐字段重建 state，新增字段不补就存得进、读不出。

### ⚪️ 明确拒绝做的事（留档）

- **A1/A2 的 OCR 句子一条都没用于出题**。实测 1232 条候选句只有 12% 全词可识别，且即使这 12% 也带错：`Το` 被认成 `Ο`（语法直接错）、词表被当成句子、连词成句练习的乱序词被当成句子。**把带错的句子当例句喂给孩子等于教错。**
- **A1 儿童版的单元边界没有硬凑**。试了 6 种办法（彩色徽章检测、亮度定位、400dpi 全页 psm11、数字白名单等）召回率都不够；不用插值猜边界写进库，改为按跨页出数据。
- **不改用新找到的成人版 A1**（`ΚΛΙΚ Α1 για εφήβους και ενήλικους`）。它与孩子在学的儿童版是两套教材：11 单元 vs 30 单元，配套官方词表也不同。全书词汇重合度 87%/73%，但儿童版有 268 个词是它没有的。

---

## 📌 [v2.1.0] - 2026-09-02

> **主题：判题引擎重写 + A2 词表全量入库**
> 起因：对出题逻辑、判题机制与艾宾浩斯调度做了一次全面审查，完整报告见 [`docs/2026-09-02 系统审查报告.md`](docs/2026-09-02%20系统审查报告.md)。

### 🔴 修复：判题几乎不判错（正确率审查失效）

- **希腊语判题误判率 38.8% → 11.7%**（消除 308 对误判，下降 80%）
  - 新增**专名保护**：人名/地名（首字母大写）不再走词干与包含匹配，只允许精确匹配。此前 `πέτρα`(石头) 会被判成 `Πέτρος`(彼得)、`αστέρι`(星星) 判成 `Αστερίξ`。
  - 词干规则由「前缀相同即判对」收紧为「词干完全相同」或「只多 1 个字母的词尾」。此前 `δέκα`(十)=`δεκαοκτώ`(十八)、`κρέας`(肉)=`κρεμάστρα`(衣架)、`γραφείο`(办公室)=`γράφω`(写)。
  - 包含匹配要求较短一方 ≥4 字母、长度差 ≤3。
  - 保留 AGENTS.md 规定的 `-άω/-ώ` 双写法、重音无关、4 字母以上 1 个错字容错（回归测试 14/14 通过）。
- **中文判题不再「命中一个字就满分」**
  - 移除 `normUser.includes(normAnswer)` 单字包含判定（此前答案「黄瓜」打个「瓜」即满分，影响 1083 词）。
  - 移除全局代词抹除 `s.replace(/[我在去你他她它们]/g,"")`，改为仅从开头剥离——此前「我爱你」与「你爱我」判为相同，且 6 个词条归一化后为空导致「打什么都对」。
  - 新增 `splitChineseSenses()` / `isChineseAnswerCorrect()`：按义项判定，「衣架、挂钩」答任一即可；答案为空时一律判错。
- **修复中译希「万能动词」泄漏**：同义词族触发由「中文含某字」改为「整条义项完全相等」。此前题目「去爱」打 `πάω`、「爱丁堡」打 `αγαπάω`、「访问」打 `ρωτάω` 均判对，影响 34 词。

### 🟠 修复：每日 20 词与实际进度脱节

- **A2 词表 1792 条全量入库**（此前 `master_glossary` 1236 词 100% 是 A1，孩子实际在背的 A2 一条都没有）。
  - 剥离 193 条希腊语字段中混入的英文编辑注释（`[quantitative]`、`[see also …]`），另存 `sense_note`，不再显示在题面上。
  - 合并 73 条重复条目，同词多义并为一条（`αίθουσα` → 课堂，大厅），净得 1719 词。
- **进度对齐**：按词名定位分界 `αιτία, η`（原因，A2 第 120 词）；之前标为已掌握并回填 08-27~09-01，第 121 词起自 2026-09-02 每天 20 词，排至 2026-11-20。
- **A1 1236 词全部标记 mastered**，日程整体前移 13 天（结束于 08-26）与 A2 回填无缝衔接，继续在复习池循环。艾宾浩斯 6 个档位（1/2/4/7/15/30 天）全部有词。

### 🟡 数据修正

- 修正 4 条英文一词多义造成的错译：`ρέστα`(改变→找零，零钱)、`δώρο`(展示→礼物)、`πλατεία`(正方形→广场)、`κορυφή`(顶部/陀螺→顶部，山顶)。
- 清除 65 条重复机翻残留（`αιτία → 原因，原因`）。
- 修正 4 条 Markdown 解析残渣（`word_chinese` 为 `*` / `>`），`scripts/curriculum_qa_verifier.py` 由 FAIL 恢复为 PASS。

### 📋 已知待办（本次未处理，详见审查报告第八节）

- 答对答错仍未被记录，艾宾浩斯尚无闭环；`getRotatedModulePool` 仍会打乱到期词优先级
- 单元题库仍按字母序切片生成，与教材单元主题脱节
- 质检门禁尚未覆盖 `master_glossary`，也未接入 build 前置
- 家长后台密码仍明文写在前端；仓库内无 Firestore 安全规则

## 📌 [v2.0.4] - 2026-08-27

### 🏆 每日积分激励体系对齐：“八大核心特训模块”全量完成获 10 分 (8-Core-Modules Daily Completion Rule)
- **核心特训模块锁定为 8 项**：
  1. 🧩 单词连连看 (`matching`)
  2. 🔤 拼字大作战 (`spelling`)
  3. ⚖️ 判断对错 (`truefalse`)
  4. 🎯 智能选择题 (`quiz`)
  5. 🇬🇷 希腊语翻译汉语 (`translation_gr_zh`)
  6. 🇨🇳 汉语翻译希腊语 (`translation_zh_gr`)
  7. 📚 单词表每日复习 (`glossary_review`，40 题抗遗忘排期)
  8. 🏛️ 单元语法与情景特训 (`grammar_drill`，动词变位/名词变格/情景金句)
- **积分逻辑严谨性锁定**：单题不做即时加分，当天全部完成上述 8 项后一次性发放当日 10 分大奖 (`+10 XP`)，防刷分且激励全链路能力平衡发展。
- **界面可视化进度反馈**：自适应特训模块标题栏新增“今日八大核心特训: X / 8”实时动态进度条与完成态徽章。

---

## 📌 [v2.0.3] - 2026-08-27

### 📚 Markdown 题库全景档案与教材进度 JSON 同步 (Markdown Question Banks & Textbook Sync)
- **全量 39 单元 Markdown 题库全书重构与同步**：
  - 重新编译生成了 [`materials/question_banks/A1_A_Question_Bank_Units_01_15.md`](file:///Users/johnsmacbook/Documents/antigravity%20IDE/Projects/Leon-Greek-Coach/materials/question_banks/A1_A_Question_Bank_Units_01_15.md)、[`materials/question_banks/A1_B_Question_Bank_Units_16_30.md`](file:///Users/johnsmacbook/Documents/antigravity%20IDE/Projects/Leon-Greek-Coach/materials/question_banks/A1_B_Question_Bank_Units_16_30.md) 与 [`materials/question_banks/A2_Question_Bank_Units_31_39.md`](file:///Users/johnsmacbook/Documents/antigravity%20IDE/Projects/Leon-Greek-Coach/materials/question_banks/A2_Question_Bank_Units_31_39.md)；
  - 剔除了题库 Markdown 中残留的脑图堆叠题目，全书 1716 道题目全部实现“单词对单词、单句对单句”的纯粹化标准。
- **教材切片进度与生产 JSON 同步更新**：
  - 同步清理了 `（已压缩）LEON_S GREEK TEXTBOOK A1-B_progress.json` 及生产端 `unit_master_question_banks.json`。
- **全量归档推送**：本地 Markdown 题库、代码与 GitHub 远程仓库全量同步。

---

## 📌 [v2.0.2] - 2026-08-27

### 🧹 词库深度去噪与“单词 vs 句子”严谨边界治理 (Stacked Vocabulary Cleanup & Strict Word Boundaries)
- **彻底清除脑图罗列串**：
  - 清除了从教材思维导图/插图中机械提取的 6 个长串罗列词条（如包含 12 个形容词堆叠的 `κοντά ή μακριά ίσια, σγουρά, κυματιστά, μαύρα, ξανθά, καστανά, κόκκινα, γκρίζα, άσπρα, καφέ μαλλιά`）；
  - 将相关单元（A1-B Unit 24）拆解补充为 6 个纯正的标准独立生词（`ίσιος` 直发/直的、`κυματιστός` 波浪发、`σγουρός` 卷发、`μαλλιά` 头发、`κοντός` 短的、`μακρύς` 长的）。
- **形容词三性词尾规范化**：
  - 批量清洗了词库中带有缩写词尾（如 `αγαπημένος, -η, -ο`、`νόστιμος, -η, -ο`）的词条，统一规范为标准词形。
- **长并列复句精炼与单句化**：
  - 将 4 个多动作并列长句拆分为纯粹、自然的日常单句。
- **出题校验硬核拦截器升级 (`isValidExerciseWord`)**：
  - 新增规则：凡包含 3 个以上逗号（`,`）或顿号（`、`）的罗列串、以及包含多个斜杠表头的代词矩阵，一律禁止进入日常做题池；
  - 严格践行**“一个单词就是一个独立单词，一句话就是结构完整的独立句子”**原则，杜绝无意义堆叠引起孩子抵触。

---

## 📌 [v2.0.1] - 2026-08-24

### ⚖️ 积分与成长体系平衡修复 (Points & Level Economy Balancing)
- **积分重置与校准**：将云端 Firestore 与本地缓存的当前总积分准确恢复至 **`535 XP`**（对应 **`💎🌟 钻石 2 星`**）。
- **杜绝单题快速加分**：
  - 彻底关闭语法专项中的单题实时加分逻辑；
  - 严格锁定全套核心练习的计分规则：**每天必须全部做完 7 大类核心特训题目，一天一共统一获得 10 分**；
  - 清理了界面中残留的提示文案，使视觉反馈与实际每日计分规则严格一致，保证积分成长曲线平稳、真实、具有长效激励性。

---

## 📌 [v2.0.0] - 2026-08-24

### 🌟 重大版本演进：多维能力知识库与低生词单元专项特训 (Multi-dimensional Knowledge Base & Drill Engine)

#### 1. 🧠 多维知识库全面构建 (39 单元全景覆盖)
- **多维架构**：在单一单词库基础上，全面扩展出包含 `badge`（教学性质标签）、`grammar_points`（核心语法体系）、`core_formulas`（动词变位与名词变格公式）、`golden_dialogues`（情境交际黄金句型）与 `drills`（多维考题）的深度知识库体系。
- **全书 39 单元全覆盖**：
  - A1-A（第 1~15 单元，基础语音、问候、学校、家庭、日常动词）；
  - A1-B（第 16~30 单元，过去时 Aorist、方向指引、买菜砍价、看病问诊、祈使命令）；
  - A2（第 31~39 单元，命名日礼仪、中动被动态、未完成过去时、假定从句 `να`、天气与交通）。
- **知识库物理文件**：构建 [`frontend/src/data/unit_knowledge_drills.json`](file:///Users/johnsmacbook/Documents/antigravity%20IDE/Projects/Leon-Greek-Coach/frontend/src/data/unit_knowledge_drills.json) 与 [`materials/glossaries/Leon_Greek_A1_A2_Unit_Skills_Matrix.md`](file:///Users/johnsmacbook/Documents/antigravity%20IDE/Projects/Leon-Greek-Coach/materials/glossaries/Leon_Greek_A1_A2_Unit_Skills_Matrix.md)。

#### 2. 🎯 低生词高语法/交际单元专项攻坚与权重自适应
- **痛点解决**：针对教材中“生词极少但语法或交际极其关键”（如 A1-B Unit 22 仅 3 词、Unit 28 仅 10 词、Unit 29 仅 9 词、A2 Unit 37 仅 4 词）的单元，彻底摆脱“单靠词汇量衡量单元”的局限。
- **智能适配**：系统自动将这些单元的教学重心转向过去时态变位、`να` 虚拟从句、变格规则与真实生活交际，将其完整融入每日训练中。

#### 3. 🏛️ 学生端新增「单元语法与情景特训」实战模块 (Daily Grammar & Communicative Drills)
- **第 9 大常驻练习模块**：每日自适应从当前已解锁单元中精选 10 道核心特训题（覆盖动词变位、名词变格、常用从句、生活情境金句、微阅读）。
- **交互设计与激励**：
  - 醒目单元来源与技能标签（如 `[A2 第 37 单元 · 🎯 语法攻坚·命名日礼仪与介词]`、`[动词变位与时态]`）；
  - 即时对错判分与 +15 XP 积分奖励；
  - 💡 **深度语法解析抽屉**：每道题均配备清晰的希腊语语法原理拆解；
  - 💡 **1-Click 一键纠错反馈**：支持学生即时向家长后台上报存疑题目。

#### 4. 🔍 家长后台 (Admin Dashboard) 课程透视与教学重点穿透预览
- **课程列表全面升级**：为每个单元配置直观的教学性质徽章（`🎯 语法攻坚`、`🗣️ 情境交际`、`📚 核心词汇`），并实时显示多维题量（如 `3 词汇 + 5 道语法/情境考题`）。
- **教学重点深度预览弹窗**：家长可随时点击 `🔍 查看教学重点、变位与黄金句型 →`，一键查阅该单元的语法要点、变位公式矩阵、双语生活对话和全套考题。

---

## 📌 [v1.1.0] - 2026-08-24

### 🌟 重大更新与系统加固 (Major Highlights)

#### 1. 🧠 艾宾浩斯遗忘曲线全链路调度与四层时间跨度验证
- **数学模型与间隔点**：内置 `EBBINGHAUS_INTERVALS = [0, 1, 2, 3, 4, 5, 7, 10, 15, 30, 60, 90]` 12 个遗忘周期节点。
- **四层时间跨度轮转（4-Tier Rotation）**：
  - 🔥 **最近核心 (Most Recent)**：最新解锁的课本单元（如 A2 Unit 37）每天 100% 出现；
  - 🌱 **较近巩固 (Recent)**：在最近 5 个单元中每日动态轮换；
  - 🍂 **中期重温 (Distant)**：在时间线 25%~75% 单元区间中每日挑选 2 个单元；
  - 🌲 **最早地基 (Earliest)**：在时间线 0%~25% 基础单元区间中每日挑选 2 个单元；
- **覆盖率验证**：14 天连续仿真覆盖率达 **91.9%** (34/37 个已学单元)，有效对抗遗忘衰减。

#### 2. 🎯 8月24日学习进度锚定与每日 20 词递增排期
- **基准锚点**：严格锁定至 **`#948 Ραπουνζέλ, η`（长发公主）** 所在词包（#930 ~ #949，累计进度 949/1236 词，占比 76.8%）。
- **递增机制**：每天严格推进 20 个新单词，并自动混合调度历史到期的艾宾浩斯复习词。
- **单词表每日复习 (Glossary Review)**：题量上限严格设定为 **40 题/天**。

#### 3. 🧹 全库 1864 词条深度清洗与去噪
- **清除伪例句**：全库清除了 1854 条历史遗留的机械拼接伪例句（`Αυτό είναι...`），中希翻译严格 1:1 双向对齐。
- **剔除语法噪声**：修复了将语法规则（如“在动词之后，阳性复数形式要用宾格”）误录为单词的脏数据，清洗为规范单词 `πολλούς`（许多的）。
- **标点符号剥离**：拼字大作战过滤算法升级，强制剔除所有书名号、引号、句号等标点符号。

#### 4. 💡 全模块 1-Click 一键报错与家长审核纠偏机制
- 在全部 6 大练习模块（拼字大作战、选择题、判断题、希译中、中译希、单词表特训）中全面挂载 `💡 一键反馈 / 题目报错` 按钮。
- 学生遇到存疑题目可即时提交，家长后台与 Firebase 实时接收记录。

#### 5. 📚 全量 Markdown 知识库与教材备份纳入版本管理
- `materials/textbooks/`：A1-A、A1-B、A2 教材 Markdown 转录与切片。
- `materials/glossaries/`：A1 Kids 双语词汇表、KLIK A2 词汇表、背诵复习排期表。
- `materials/notes/`：全部手写笔记 Markdown 档案（2026-06 ~ 2026-07 全部课后生词）。
- `materials/exams_a1/` & `materials/exams_a2/`：官方 A1/A2 真题阅读与口语题库。

---

## 📌 [v1.0.0] - 2026-07-30

### 🚀 初始版本上线 (Initial Release)
- 支持 6 大希腊语题型：拼字大作战、智能选择题、正误判断题、希译中、中译希、连线配对。
- 学生端 iPad 交互界面、音效与动画、XP 积分成长体系。
- 家长端控制台、单元学习日期配置、单元解锁管理。
- Firebase 实时数据同步与持久化存储。
