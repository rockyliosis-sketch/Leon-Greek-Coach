# Codex 任务书 · 黄金十二宫开屏动画 & 觉醒大片影院全套美术与 SVG 资产规范（v1.0）

> **致 ChatGPT Codex**：本文件是 `Leon-Greek-Coach` 项目 **项目一（黄金十二宫日常开屏 + 晋宫觉醒大片影院）** 的唯一视觉资产生产标准。请严格遵循本规范的**画风锚点、透明底与体积要求、文件命名、分批预览验收流程与最终上传路径**执行。
>
> **总控协调**：Antigravity（负责接收定稿素材后，接入 React + Canvas 60fps 动效引擎、Web Audio 音效及 `已觉醒 + 1 预告` 状态机）。

---

## 一、强制协作流程（MUST FOLLOW，严禁跳过预览直接推送）

1. **第一步：本地生成 + 展示给家长审核（不入 Git）**
   - 先按「分批交付顺序」（建议先出 **第 0 批：通用背景 + 黄金星盘 SVG + 第 1 宫双鱼座阿布罗狄立绘** 作为画风定标样张）在本地生成素材并展示给家长逐张审美验收。
   - 按家长意见反复修改，**直到家长明确确认“满意/定稿”为止**。
   - ⚠️ **严禁把未通过的废稿、中间草稿提交进 Git 历史**，避免仓库体积膨胀。
2. **第二步：定稿格式标准化与轻量化压缩**
   - 所有位图统一输出为 **WebP（质量 `85`）**；需要叠加到星空/粒子上的角色与特效图必须确保 **100% 纯净透明背景（Alpha 通道干净，无白边/棋盘格底纹）**。
   - 所有矢量图统一输出为 **纯净内联友好 SVG**（保留下文指定的 `id` 与 `class` 命名，不嵌入 base64 位图）。
   - 检查单张体积是否全部达标（以各单项上限与**全套 33 个文件总计 `≤ 6 MB`** 为验收标准，越轻量清晰越好，无下限要求）。
3. **第三步：上传至指定中转目录并推送 GitHub**
   - 将全部**最终定稿文件**放入仓库根目录下的固定路径：
     ```text
     generated_images/saint_splash/
     ```
   - ⚠️ **不要直接放进 `frontend/public/`**（先放 `generated_images/saint_splash/` 经总控校验与集成，按 `scripts/vercel_ignore.sh` 规则推送此目录**不会触发 Vercel 冗余构建**）。
   - ⚠️ **不要打包成 `.zip` 推送**（`.gitignore` 已屏蔽 `*.zip`），请直接推送解压后的 `.webp` / `.svg` / `.json` 文件。
   - 推送命令参考：
     ```bash
     git pull --rebase origin main
     git add generated_images/saint_splash/
     git commit -m "assets(codex): add Gold Saint splash & awakening cinema assets (batch X)"
     git push origin main
     ```

---

## 二、全局统一美术 DNA（CRITICAL · 必须与仓库现有 12 枚徽章完全一致）

开始生图前，请先查看仓库里已定稿的黄金十二宫圆形徽章作为**唯一画风锚点**：
- 参考路径：`frontend/public/images/ranks/gold_01_pisces.png` ~ `gold_12_gemini.png`

**必须严格保持的 5 条视觉基因**：
1. **经典圣斗士动画赛璐璐质感（Classic 1980s–90s Shingo Araki Anime Cel-Shading）**：锐利精致的黑色墨线描边、明快饱满的二次元赛璐璐上色、高光极强的耀眼黄金圣衣金属质感（明黄 `#FFF066` → 亮金 `#FACC15` → 琥珀金 `#D97706` → 暗铜阴影 `#78350F`），绝不要画成写实油画、厚涂真人或 Q 版大头娃娃。
2. **零文字红线**：所有图片和 SVG 中**绝对不要生成任何中文、英文或希腊语文字**（双语标题、XP 进度与连胜火焰全部由前端动态叠加，保证 iPad 高清清晰度）。
3. **圣域星空统一色系**：深邃皇家午夜蓝至深靛蓝宇宙底色（`#04081A` → `#0B1742` → `#172554`），点缀四芒星光点与暖金星尘，衬托前景黄金圣衣的极致华丽。
4. **构图安全区**：
   - 宽屏背景图：四周微暗压角，中央与中下部留出简洁舞台区供黄金圣斗士与文字字幕叠加；
   - 圣斗士透明底立绘：人物居中，四周保留至少 **8% 安全边距**（头发、披风、武器与能量光晕**不可被画布边缘裁断**！）。
5. **跨端适配**：同时服务 iPad 横屏/竖屏与 MacBook 桌面宽屏，所有核心视觉焦点严格收敛在画布中央 65% 区域。

---

## 三、资产清单与精确规范（共 5 大包 · 33 个文件）

### 交付目录总览（全部放入 `generated_images/saint_splash/`）

```text
generated_images/saint_splash/
├── bg_sanctuary_cosmos.webp            # Pack A: 通用圣域深空底幕 (1600×900)
├── bg_sanctuary_gate.webp              # Pack A: 雅典圣域黄金大门与火钟夜景 (1600×900)
├── portrait_01_pisces.webp             # Pack B: 12 宫觉醒半身/全身立绘 (960×1200 透明底)
├── portrait_02_cancer.webp
├── ...
├── portrait_12_gemini.webp
├── zodiac_wheel_ring.svg               # Pack C: 十二宫黄金星环罗盘 (1000×1000 透明底 SVG)
├── sanctuary_fire_clock.svg            # Pack C: 圣域十二宫火钟盘面 (600×600 透明底 SVG)
├── constellation_01_pisces.svg         # Pack C: 12 星座天文连线 SVG (800×800 透明底)
├── ...
├── constellation_12_gemini.svg
├── fx_gold_aura_burst.webp             # Pack D: 黄金小宇宙爆发光轮 (1024×1024 透明底)
├── fx_light_pillar.webp                # Pack D: 天降黄金光柱 (640×1280 透明底)
├── seal_preview_wax.webp               # Pack D: 抢先预告火漆封印章 (400×400 透明底)
├── icon_cinema_emblem.webp             # Pack D: 圣域影院入口徽章 (256×256 透明底)
└── splash_presets.json                 # Pack E: 12 宫 Canvas 粒子色板与动效参数表
```

---

### Pack A：圣域通用宽屏背景（2 张 WebP）

| 文件名 | 尺寸 | 格式与体积上限 | 用途与构图要求 |
| :--- | :--- | :--- | :--- |
| `bg_sanctuary_cosmos.webp` | `1600 × 900` | WebP (Q85) `≤ 200 KB` | **日常开屏 & 影院通用宇宙底幕**：深邃午夜蓝至深紫蓝圣域宇宙星空，柔和银河星云与金色星尘，底部极远景隐约浮现雅典十二宫大理石神殿剪影。中央区域保持纯净深邃不杂乱，方便叠加旋转星环与圣斗士立绘。无人物、无文字。 |
| `bg_sanctuary_gate.webp` | `1600 × 900` | WebP (Q85) `≤ 220 KB` | **晋宫觉醒大片开场 & 影院大厅头图**：宏伟壮丽的古希腊雅典十二宫圣域石阶与巨大黄金神殿大门夜景，山巅远方矗立经典十二宫火钟塔剪影，神殿大门微启透出炽热神圣的金色光芒，星空璀璨。中央偏下构图开阔。无人物、无文字。 |

**Pack A Prompt 参考（EN）**：
- `bg_sanctuary_cosmos.webp`:
  > Epic classic Japanese anime background art in Saint Seiya Sanctuary style, 16:9 widescreen (1600x900). Deep midnight royal blue and indigo outer cosmos filled with shimmering golden stardust, subtle luminous nebula swirls, and crisp 4-point star sparkles. At the very bottom horizon, a faint atmospheric silhouette of ancient Greek Sanctuary marble temples on a mountain ridge. Center area kept clean, dark, and uncluttered as a stage for a golden character overlay. Zero characters, zero text, zero borders.
- `bg_sanctuary_gate.webp`:
  > Epic classic Japanese anime key background art in Saint Seiya Sanctuary style, 16:9 widescreen (1600x900). Majestic ancient Greek golden Sanctuary temple gates atop grand marble stairs at night under a blazing starry royal-blue cosmos. The giant ornate gold-and-marble sanctuary gates stand slightly ajar, radiating intense warm golden cosmic light from within. In the distant upper-left mountain peak, a towering classical Greek Zodiac Fire Clock tower silhouettes against the stars. Rich cel-shaded anime aesthetic, dramatic lighting, zero characters, zero text, zero borders.

---

### Pack B：黄金十二宫「觉醒立绘」（12 张透明底 WebP）

> **统一规格**：
> - **画布尺寸**：`960 × 1200 px`（4:5 竖版）
> - **格式与体积**：**透明背景 WebP**（由干净透明底 PNG 转换，画质 85），单张 `≤ 200 KB`
> - **构图规范**：头顶至膝盖/大腿的**英雄仰拍觉醒姿态（3/4 全身）**，角色面向镜头或微侧身爆发小宇宙，黄金圣衣质感极其闪耀，周身环绕少量本宫标志性淡光气场（**光效边缘柔和羽化，绝不触碰画布边缘被切齐**）。
> - **画风铁律**：严格对照 `frontend/public/images/ranks/gold_XX_*.png` 的五官、发色、瞳色与经典动画赛璐璐描边风格，保证 Leon 一眼认出和头像徽章是同一位黄金圣斗士！

#### 通用 Prompt 模板（Codex 生成每张时替换 `{CHARACTER_DESC}` 与 `{COSMO_FX}`）
> Classic 1980s–1990s Shingo Araki Saint Seiya anime cel-shaded character illustration, 3/4 full-body heroic awakening pose (head to thighs), centered on a 100% pure transparent background (isolated character cutout, clean edges, zero backdrop, zero ground shadow cutoff). {CHARACTER_DESC}. Wearing intricately detailed, dazzling polished metallic Gold Saint Cloth armor with bold black anime ink linework and luminous yellow-gold specular highlights. Surrounded by subtle localized {COSMO_FX} that fades softly well inside the canvas margins (at least 8% empty transparent margin on all four sides, nothing cropped). Dynamic anime energy, heroic expression, zero text, zero watermarks, 960x1200 portrait aspect ratio.

#### 12 宫逐一锚点清单（按游戏内晋宫顺序 01 → 12）

| 序号 | 建议批次 | 文件名 | 角色名（对照参考徽章） | `{CHARACTER_DESC}` 视觉锚点 | `{COSMO_FX}` 专属气场 | 主题色 Hex |
| :-: | :-: | :--- | :--- | :--- | :--- | :--- |
| 01 | **第 1 批（首发标杆）** | `portrait_01_pisces.webp` | 双鱼座 · 阿布罗狄 (`gold_01_pisces.png`) | Elegant noble male Gold Saint with long flowing pale cyan-aqua hair, sharp blue eyes, small beauty mark under left eye, holding a vivid crimson rose gracefully in one hand (or poised near lips), ornate fin-winged Pisces Gold Cloth armor | Swirling crimson and golden rose petals with delicate golden cosmos sparkles | `#F43F5E` / `#F59E0B` |
| 02 | **第 1 批** | `portrait_02_cancer.webp` | 巨蟹座 · 迪斯马斯克 (`gold_02_cancer.png`) | Fierce proud male Gold Saint with spiky dark indigo-blue hair, intense dark eyes, sharp confident smirk, raising one hand with glowing index finger pointing skyward, spiked crab-claw ornate Cancer Gold Cloth armor | Mystical azure-violet ghostly spirit orbs and swirling blue-gold cosmos aura | `#6366F1` / `#EAB308` |
| 03 | **第 1 批** | `portrait_03_taurus.webp` | 金牛座 · 阿鲁迪巴 (`gold_03_taurus.png`) | Towering broad-shouldered mighty male Gold Saint with short brown hair, noble courageous expression, arms crossed powerfully in iconic Great Horn stance, massive horned-bull helmet and heavy Taurus Gold Cloth armor | Golden shockwave rings and blazing amber-gold sonic cosmos aura | `#D97706` / `#FBBF24` |
| 04 | 第 2 批 | `portrait_04_capricorn.webp` | 摩羯座 · 修罗 (`gold_04_capricorn.png`) | Sharp disciplined male Gold Saint with short spiky dark emerald-black hair, fierce loyal eyes, right arm raised straight like a sacred blade (Excalibur stance), sleek horned Capricorn Gold Cloth armor | Razor-sharp golden vertical sword-light slash aura and bright gold sparks | `#F59E0B` / `#FEF08A` |
| 05 | 第 2 批 | `portrait_05_aquarius.webp` | 水瓶座 · 卡妙 (`gold_05_aquarius.png`) | Calm stoic dignified male Gold Saint with long straight teal-blue hair framing his face, cool piercing eyes, hands clasped overhead in Aurora Execution pose, flowing ornate Aquarius Gold Cloth armor | Crystalline ice-blue aurora frost shards, diamond dust, and cold cyan-gold aura | `#0EA5E9` / `#BAE6FD` |
| 06 | 第 2 批 | `portrait_06_scorpio.webp` | 天蝎座 · 米罗 (`gold_06_scorpio.png`) | Passionate charismatic male Gold Saint with long spiky royal-blue hair, fiery confident eyes, right hand thrust forward with glowing crimson Scarlet Needle fingertip, scorpion-tail helmeted Scorpio Gold Cloth armor | Piercing scarlet-red starlight needles and blazing ruby-gold cosmos sparks | `#EF4444` / `#F59E0B` |
| 07 | 第 2 批 | `portrait_07_leo.webp` | 狮子座 · 艾欧里亚 (`gold_07_leo.png`) | Brave energetic male Gold Saint with spiky warm chestnut-brown hair, fierce emerald-green eyes, heroic battle-ready fist thrust forward (Lightning Plasma pose), majestic lion-mane pauldron Leo Gold Cloth armor | Crackling golden-orange lightning plasma arcs and blazing solar gold aura | `#F97316` / `#FDE047` |
| 08 | 第 2 批 | `portrait_08_aries.webp` | 白羊座 · 穆 (`gold_08_aries.png`) | Serene wise male Gold Saint with long silky lavender-violet hair, gentle purple eyes, two distinctive dot marks on forehead, open palms channeling telekinetic Starlight Extinction, iconic curled ram-horn shoulder Aries Gold Cloth armor | Shimmering violet-gold stardust ribbons and translucent crystal wall hex light | `#A855F7` / `#F59E0B` |
| 09 | 第 3 批 | `portrait_09_sagittarius.webp` | 射手座 · 艾俄洛斯 (`gold_09_sagittarius.png`) | Legendary noble heroic male Gold Saint with spiky dark brown hair, determined eyes, wearing magnificent outstretched winged Sagittarius Gold Cloth armor, drawing a radiant golden bow and arrow aimed forward | Brilliant solar-gold feather stardust and blazing divine arrow light beam | `#F59E0B` / `#FEF9C3` |
| 10 | 第 3 批 | `portrait_10_libra.webp` | 天秤座 · 童虎 (`gold_10_libra.png`) | Mighty youthful martial-arts master Gold Saint with spiky dark brown hair, wise fierce eyes, commanding twin-palm Dragon stance, ornate Libra Gold Cloth armor adorned with golden circular shields and subtle sacred weapon accents | Emerald-jade and golden swirling cosmic dragon energy mist | `#10B981` / `#F59E0B` |
| 11 | 第 3 批 | `portrait_11_virgo.webp` | 处女座 · 沙加 (`gold_11_virgo.png`) | Ethereal transcendent male Gold Saint with long flowing golden-blonde hair, serene closed eyes, crimson tilaka dot on forehead, hands in sacred lotus mudra hovering gracefully, ornate wing-shoulder Virgo Gold Cloth armor | Radiant sacred golden lotus petals, luminous halo light, and heavenly gold dust | `#FACC15` / `#FEF08A` |
| 12 | 第 3 批 | `portrait_12_gemini.webp` | 双子座 · 撒加 (`gold_12_gemini.png`) | Supreme awe-inspiring male Gold Saint with long dramatic flowing deep royal-blue hair, intense commanding eyes, arms wide unleashing Galaxian Explosion, majestic twin-faced pauldron Gemini Gold Cloth armor with flowing white cape | Shattering miniature cosmic galaxy nebula, swirling indigo-gold starlight vortex | `#4F46E5` / `#FDE047` |

---

### Pack C：十二宫精密矢量 SVG（14 个纯净 SVG，单个 `≤ 25 KB`）

> **SVG 工程铁律（必须遵守，否则前端无法逐元素做动效）**：
> - 全部使用纯矢量 `<path>` / `<circle>` / `<line>` / `<polygon>` / `<defs>` 发光滤镜，**禁止内嵌 `<image base64>`**；
> - 透明背景，规范 `viewBox`，严格保留指定的元素 `id` 和 `class` 名称。

1. **`zodiac_wheel_ring.svg`**（`viewBox="0 0 1000 1000"`）
   - 结构分组：
     - `<g id="outer-ring">`：古希腊几何回纹（Meander）黄金外圈 + 360° 精细刻度线；
     - `<g id="zodiac-symbols">`：等分 12 宫扇区与 12 枚精准经典黄道星座符号（♓ ♋ ♉ ♑ ♒ ♏ ♌ ♈ ♐ ♎ ♍ ♊，矢量路径绘制非字体），每个符号包在 `<g id="zodiac-slot-1">` ~ `<g id="zodiac-slot-12">` 中；
     - `<g id="inner-ring">`：细金星轨双环与 12 方向星芒刻度。
   - 配色：线性金色渐变 `#FEF08A` → `#F59E0B` → `#B45309`，中心留空以便叠放圣斗士立绘。

2. **`sanctuary_fire_clock.svg`**（`viewBox="0 0 600 600"`）
   - 古希腊十二宫大理石火钟表盘正视图（透明底，精细金属线条），外圈均布 12 座火盆节点，必须分别命名：
     - `<g id="flame-1">` ~ `<g id="flame-12">`（每组内含火盆底座 + 可被前端单独切换亮灭/变色的火苗 `<path class="flame-fire">`）；
     - 中心为圣域神殿徽记圆盘 `<g id="clock-core">`。

3. **12 星座真实天文星图 SVG（`constellation_01_pisces.svg` ~ `constellation_12_gemini.svg`）**
   - 全部统一 `viewBox="0 0 800 800"`，透明底，图形居中占画面 70%（留出呼吸边距）：
     - 连线层 `<g class="constellation-lines">`：使用纯净 `<path class="constellation-line" stroke="#FDE047" stroke-width="3" fill="none" stroke-linecap="round"/>`（支持前端 `stroke-dashoffset` 依次连线点亮动画）；
     - 主星层 `<g class="constellation-stars">`：每颗主星用 `<circle class="star-node" fill="#FFFFFF"/>` 搭配轻柔金色外圈或 4 芒星 `<path class="star-flare"/>`（支持呼吸闪烁）；
     - 底部可附一层极低透明度（`opacity="0.16"`）的古典星座线条轮廓 `<g class="constellation-silhouette">` 增强识别度。
   - 精确文件名列表：
     - `constellation_01_pisces.svg`（双鱼座）
     - `constellation_02_cancer.svg`（巨蟹座）
     - `constellation_03_taurus.svg`（金牛座）
     - `constellation_04_capricorn.svg`（摩羯座）
     - `constellation_05_aquarius.svg`（水瓶座）
     - `constellation_06_scorpio.svg`（天蝎座）
     - `constellation_07_leo.svg`（狮子座）
     - `constellation_08_aries.svg`（白羊座）
     - `constellation_09_sagittarius.svg`（射手座）
     - `constellation_10_libra.svg`（天秤座）
     - `constellation_11_virgo.svg`（处女座）
     - `constellation_12_gemini.svg`（双子座）

---

### Pack D：开屏与影院通用特效贴图（4 张透明底 WebP）

| 文件名 | 尺寸 | 体积上限 | 描述与英文 Prompt 要点 |
| :--- | :--- | :--- | :--- |
| `fx_gold_aura_burst.webp` | `1024 × 1024` | `≤ 120 KB` | **透明底放射状黄金小宇宙光轮**：中心向外绽放的炽热金白光晕、细密星芒射线与能量波纹，四周彻底透明羽化至 0 透明度，用于觉醒瞬间放缩旋转爆发。 |
| `fx_light_pillar.webp` | `640 × 1280` | `≤ 110 KB` | **透明底天降黄金光柱**：从顶部垂直倾泻而下的神圣黄金能量光束，中心亮白金、两侧暖金柔光渐隐透明，含微弱上升光尘，用于日常开屏 2.5s 光柱降临效果。 |
| `seal_preview_wax.webp` | `400 × 400` | `≤ 80 KB` | **透明底古希腊暗金火漆封印章**：立体雕刻感暗金+深红皇家蜡封印章，浮雕为双橄榄枝环绕古希腊锁钥与星辰纹章，**无任何文字**（前端在印章旁叠字“待觉醒 · 还差 XXX XP”）。 |
| `icon_cinema_emblem.webp` | `256 × 256` | `≤ 50 KB` | **透明底圣域影院入口徽章**：雅典金蓝珐琅浮雕风（呼应现有全站 UI 图标），黄金十二宫星盘环绕璀璨星核，缩到 `28×28px` 依然锐利，无文字。 |

---

### Pack E：12 宫 Canvas 粒子与演出参数配置文件（1 个 JSON）

- **文件路径**：`generated_images/saint_splash/splash_presets.json`
- **作用**：由 Codex 依据每一宫的视觉气质，产出统一结构化的 Canvas 粒子配色、粒子形态与镜头参数，前端 Canvas 引擎直接读取渲染，确保美术与动效 100% 风格一致。
- **JSON Schema 示例**：

```json
{
  "version": "1.0",
  "palaces": {
    "gold_01_pisces": {
      "palaceNo": 1,
      "primaryColor": "#F43F5E",
      "secondaryColor": "#F59E0B",
      "glowColor": "rgba(244, 63, 94, 0.72)",
      "particleShape": "petal",
      "particlePalette": ["#FB7185", "#F43F5E", "#FDE047", "#FFFBEB"],
      "particleCountDaily": 45,
      "particleCountAwaken": 110,
      "motionStyle": "swirl_float",
      "camera": {
        "zoomFrom": 1.08,
        "zoomTo": 1.0,
        "shakeIntensity": 0.2,
        "flashColor": "rgba(251, 113, 133, 0.45)"
      },
      "signaturePhraseZh": "魔宫玫瑰绽放 · 双鱼座圣衣觉醒！",
      "signaturePhraseEl": "Ιχθύες · Αφροδίτη — Ξύπνημα του Χρυσού Ιππότη!"
    }
  }
}
```
> 注：
> - `particleShape` 枚举：`"petal" | "orb" | "spark" | "slash" | "crystal" | "needle" | "lightning" | "stardust" | "feather" | "dragon_mist" | "lotus" | "galaxy"`；
> - `motionStyle` 枚举：`"swirl_float" | "rise_up" | "burst_out" | "diagonal_rain" | "orbit_spin"`；
> - `camera` 字段：`zoomFrom`（`1.04–1.18`）、`zoomTo`（`1.0`）、`shakeIntensity`（`0–1`，如金牛/狮子/双子可偏高 `0.6–0.9`，双鱼/水瓶/处女偏轻 `0.15–0.3`）、`flashColor`（爆发闪光 RGBA）；共 12 宫请全部补齐。

---

## 四、推荐分批交付节奏（让网站最快落地可用！）

为避免一次性画完 12 张才发现画风要微调，强烈建议 Codex 按以下 **3 个批次** 交付给家长审图：

- **🔥 Batch 1（定标首发包 · 优先制作，完成后前端即可直接上线开屏与影院！）**
  - Pack A 全部（2 张背景）
  - Pack C 核心：`zodiac_wheel_ring.svg`、`sanctuary_fire_clock.svg`、`constellation_01_pisces.svg`、`constellation_02_cancer.svg`、`constellation_03_taurus.svg`
  - Pack B 首批 3 宫：`portrait_01_pisces.webp`、`portrait_02_cancer.webp`、`portrait_03_taurus.webp`
  - Pack D 全部（4 张特效与印章）
  - Pack E：`splash_presets.json`（先写全 12 宫配置）
- **Batch 2（中段 5 宫补齐）**
  - `portrait_04_capricorn.webp` ~ `portrait_08_aries.webp` + 对应 5 个星座 SVG
- **Batch 3（巅峰 4 宫收官）**
  - `portrait_09_sagittarius.webp` ~ `portrait_12_gemini.webp` + 对应 4 个星座 SVG

---

## 五、Codex 提交前自检 Checklist

- [ ] 所有图片均已经过家长视觉验收确认（未夹带废稿）
- [ ] 所有立绘与特效图均为 **100% 纯净透明底 WebP**，无白底、无黑框、无边缘裁切
- [ ] 全套图片与 SVG **零文字、零水印**
- [ ] 所有 12 张立绘画风与 `frontend/public/images/ranks/gold_01~12.png` 高度统一
- [ ] 所有 SVG 均保留规范 `id` / `class` 且未内嵌 base64 位图
- [ ] 全部文件已放至 `generated_images/saint_splash/` 且总大小控制在合理范围（单批 `< 2.5 MB`，全套 `< 6 MB`）
- [ ] 已执行 `git push origin main`（不含 `.zip`），并通知家长转告 Antigravity 拉取集成
