import { getScoutLevelInfo, SCOUT_LEVELS, type LevelInfo } from './levelSystem';
import { getGoldSaintPreset } from './saintSplashConfig';

export interface ReportStationeryTheme {
  id: string;
  level: LevelInfo;
  nextLevel: LevelInfo | null;
  xpToNext: number;
  levelProgressPct: number;
  isGoldSaint: boolean;
  palaceNo?: number;
  stationeryTitleZh: string;
  stationeryRibbonEn: string;
  sealText: string;
  mottoZh: string;
  heroArtUrl: string;
  /** Soft, high-legibility paper tint unique to each level */
  paperBg: string;
  /** Subtle secondary tint for stationery header/footer bands */
  paperWash: string;
  /** Outer ornate frame stroke color */
  frameOuter: string;
  /** Inner delicate gilded frame stroke color */
  frameInner: string;
  /** Fallback / standard-rank hero gradient stops */
  heroGradStart: string;
  heroGradEnd: string;
  /** Bottom velvet scrim RGB tuple for crisp white typography over hero art */
  scrimRgb: string;
  /** Primary accent for headings, section bars & highlights */
  accentPrimary: string;
  /** Metallic / gold highlight accent */
  accentGold: string;
  /** Soft border for KPI cards & report frames */
  cardBorder: string;
  /** Subtle tint for KPI cards */
  kpiTintBg: string;
  /** Custom CSS border/accent overrides for PDF/on-screen stationery */
  uiCardBg: string;
  uiCardBorder: string;
  zodiacWatermark: string;
}

interface PalaceStyleSpec {
  ribbonEn: string;
  paperBg: string;
  paperWash: string;
  frameOuter: string;
  frameInner: string;
  heroGradStart: string;
  heroGradEnd: string;
  scrimRgb: string;
  accentPrimary: string;
  accentGold: string;
  cardBorder: string;
  kpiTintBg: string;
  mottoZh: string;
}

const GOLD_PALACE_STATIONERY: Record<string, PalaceStyleSpec> = {
  gold_01_pisces: {
    ribbonEn: 'SANCTUARY HONOR ROLL · PALACE I · PISCES',
    paperBg: '#fffaf9',
    paperWash: '#fff1f2',
    frameOuter: '#be123c',
    frameInner: '#d97706',
    heroGradStart: '#4c0519',
    heroGradEnd: '#9f1239',
    scrimRgb: '32, 8, 28',
    accentPrimary: '#be123c',
    accentGold: '#f59e0b',
    cardBorder: '#fecdd3',
    kpiTintBg: '#fff5f7',
    mottoZh: '魔宫玫瑰绽放 · 每一份专注都是黄金圣衣的光芒',
  },
  gold_02_cancer: {
    ribbonEn: 'SANCTUARY HONOR ROLL · PALACE II · CANCER',
    paperBg: '#f9faff',
    paperWash: '#eef2ff',
    frameOuter: '#4338ca',
    frameInner: '#ca8a04',
    heroGradStart: '#1e1b4b',
    heroGradEnd: '#3730a3',
    scrimRgb: '15, 18, 46',
    accentPrimary: '#4338ca',
    accentGold: '#eab308',
    cardBorder: '#c7d2fe',
    kpiTintBg: '#f4f6ff',
    mottoZh: '星海冥月映照 · 踏实走好每一步，直通圣域深处',
  },
  gold_03_taurus: {
    ribbonEn: 'SANCTUARY HONOR ROLL · PALACE III · TAURUS',
    paperBg: '#fffcf5',
    paperWash: '#fef3c7',
    frameOuter: '#b45309',
    frameInner: '#d97706',
    heroGradStart: '#451a03',
    heroGradEnd: '#92400e',
    scrimRgb: '38, 19, 6',
    accentPrimary: '#b45309',
    accentGold: '#f59e0b',
    cardBorder: '#fde68a',
    kpiTintBg: '#fffbeb',
    mottoZh: '巨型号角稳如磐石 · 稳扎稳打终成不败实力',
  },
  gold_04_capricorn: {
    ribbonEn: 'SANCTUARY HONOR ROLL · PALACE IV · CAPRICORN',
    paperBg: '#f7fcf9',
    paperWash: '#ecfdf5',
    frameOuter: '#047857',
    frameInner: '#d97706',
    heroGradStart: '#064e3b',
    heroGradEnd: '#065f46',
    scrimRgb: '8, 30, 24',
    accentPrimary: '#047857',
    accentGold: '#f59e0b',
    cardBorder: '#a7f3d0',
    kpiTintBg: '#f0fdf7',
    mottoZh: '圣剑斩裂难题 · 锋芒来自日复一日的锤炼',
  },
  gold_05_aquarius: {
    ribbonEn: 'SANCTUARY HONOR ROLL · PALACE V · AQUARIUS',
    paperBg: '#f5fbff',
    paperWash: '#e0f2fe',
    frameOuter: '#0369a1',
    frameInner: '#d97706',
    heroGradStart: '#082f49',
    heroGradEnd: '#075985',
    scrimRgb: '8, 28, 48',
    accentPrimary: '#0369a1',
    accentGold: '#eab308',
    cardBorder: '#bae6fd',
    kpiTintBg: '#f0f9ff',
    mottoZh: '极光冰心明澈 · 冷静思考，精准攻克每一道关卡',
  },
  gold_06_scorpio: {
    ribbonEn: 'SANCTUARY HONOR ROLL · PALACE VI · SCORPIO',
    paperBg: '#fff9f8',
    paperWash: '#fee2e2',
    frameOuter: '#b91c1c',
    frameInner: '#d97706',
    heroGradStart: '#450a0a',
    heroGradEnd: '#991b1b',
    scrimRgb: '42, 10, 14',
    accentPrimary: '#b91c1c',
    accentGold: '#f59e0b',
    cardBorder: '#fecaca',
    kpiTintBg: '#fef2f2',
    mottoZh: '心宿赤星炽燃 · 用热爱与毅力点亮今日满分',
  },
  gold_07_leo: {
    ribbonEn: 'SANCTUARY HONOR ROLL · PALACE VII · LEO',
    paperBg: '#f7faff',
    paperWash: '#dbeafe',
    frameOuter: '#1d4ed8',
    frameInner: '#ea580c',
    heroGradStart: '#172554',
    heroGradEnd: '#1e40af',
    scrimRgb: '12, 22, 58',
    accentPrimary: '#1d4ed8',
    accentGold: '#f97316',
    cardBorder: '#bfdbfe',
    kpiTintBg: '#eff6ff',
    mottoZh: '闪电光速破晓 · 勇敢出击，成为自己的黄金雄狮',
  },
  gold_08_aries: {
    ribbonEn: 'SANCTUARY HONOR ROLL · PALACE VIII · ARIES',
    paperBg: '#fbf8ff',
    paperWash: '#f3e8ff',
    frameOuter: '#7e22ce',
    frameInner: '#d97706',
    heroGradStart: '#3b0764',
    heroGradEnd: '#6b21a8',
    scrimRgb: '30, 12, 52',
    accentPrimary: '#7e22ce',
    accentGold: '#f59e0b',
    cardBorder: '#e9d5ff',
    kpiTintBg: '#faf5ff',
    mottoZh: '星光水晶守护 · 智慧与修养并行，步步生辉',
  },
  gold_09_sagittarius: {
    ribbonEn: 'SANCTUARY HONOR ROLL · PALACE IX · SAGITTARIUS',
    paperBg: '#fffdf4',
    paperWash: '#fef9c3',
    frameOuter: '#ca8a04',
    frameInner: '#b45309',
    heroGradStart: '#422006',
    heroGradEnd: '#a16207',
    scrimRgb: '42, 26, 6',
    accentPrimary: '#b45309',
    accentGold: '#eab308',
    cardBorder: '#fde047',
    kpiTintBg: '#fefce8',
    mottoZh: '黄金之箭指星穹 · 志存高远，瞄准更高巅峰',
  },
  gold_10_libra: {
    ribbonEn: 'SANCTUARY HONOR ROLL · PALACE X · LIBRA',
    paperBg: '#f4fcf9',
    paperWash: '#d1fae5',
    frameOuter: '#0f766e',
    frameInner: '#d97706',
    heroGradStart: '#042f2e',
    heroGradEnd: '#115e59',
    scrimRgb: '7, 36, 34',
    accentPrimary: '#0f766e',
    accentGold: '#f59e0b',
    cardBorder: '#99f6e4',
    kpiTintBg: '#f0fdfa',
    mottoZh: '庐山百龙铸宗师 · 衡平之道，文武双全',
  },
  gold_11_virgo: {
    ribbonEn: 'SANCTUARY HONOR ROLL · PALACE XI · VIRGO',
    paperBg: '#fffef6',
    paperWash: '#fef3c7',
    frameOuter: '#b45309',
    frameInner: '#eab308',
    heroGradStart: '#451a03',
    heroGradEnd: '#a16207',
    scrimRgb: '40, 24, 8',
    accentPrimary: '#a16207',
    accentGold: '#facc15',
    cardBorder: '#fde68a',
    kpiTintBg: '#fffbeb',
    mottoZh: '天舞宝轮澄明之境 · 静水流深，照见万丈光芒',
  },
  gold_12_gemini: {
    ribbonEn: 'SANCTUARY APEX · PALACE XII · GEMINI',
    paperBg: '#f9f8ff',
    paperWash: '#ede9fe',
    frameOuter: '#4338ca',
    frameInner: '#eab308',
    heroGradStart: '#1e1b4b',
    heroGradEnd: '#4c1d95',
    scrimRgb: '18, 12, 48',
    accentPrimary: '#4338ca',
    accentGold: '#f59e0b',
    cardBorder: '#c4b5fd',
    kpiTintBg: '#f5f3ff',
    mottoZh: '银河星爆登临圣域巅峰 · 荣耀加冕，星辰大海为你开启',
  },
};

interface StandardTierStyle {
  tierTitle: string;
  ribbonEn: string;
  paperBg: string;
  paperWash: string;
  frameOuter: string;
  frameInner: string;
  heroGradStart: string;
  heroGradEnd: string;
  scrimRgb: string;
  accentPrimary: string;
  accentGold: string;
  cardBorder: string;
  kpiTintBg: string;
  mottoZh: string;
  watermark: string;
}

function getStandardTierStyle(level: LevelInfo): StandardTierStyle {
  const id = level.id;
  if (id.startsWith('glory_')) {
    return {
      tierTitle: `至尊荣耀 ${level.stars || 1}★ 星穹信纸`,
      ribbonEn: `SUPREME GLORY STATIONERY · RANK VI · ${level.stars || 1} STAR`,
      paperBg: '#fcfaff',
      paperWash: '#f3e8ff',
      frameOuter: '#7e22ce',
      frameInner: '#d97706',
      heroGradStart: '#3b0764',
      heroGradEnd: '#86198f',
      scrimRgb: '34, 10, 56',
      accentPrimary: '#7e22ce',
      accentGold: '#f59e0b',
      cardBorder: '#e9d5ff',
      kpiTintBg: '#faf5ff',
      mottoZh: '星穹荣耀加身 · 距离黄金十二宫圣域殿堂更进一步！',
      watermark: '★',
    };
  }
  if (id.startsWith('king_')) {
    return {
      tierTitle: `王者 ${level.stars || 1}★ 皇家纹章信纸`,
      ribbonEn: `ROYAL KING STATIONERY · RANK V · ${level.stars || 1} STAR`,
      paperBg: '#fffaf8',
      paperWash: '#fee2e2',
      frameOuter: '#be123c',
      frameInner: '#d97706',
      heroGradStart: '#7f1d1d',
      heroGradEnd: '#be123c',
      scrimRgb: '52, 12, 18',
      accentPrimary: '#be123c',
      accentGold: '#f59e0b',
      cardBorder: '#fecdd3',
      kpiTintBg: '#fff1f2',
      mottoZh: '王者荣光 · 以坚持铸就雅典学霸之路',
      watermark: '♛',
    };
  }
  if (id.startsWith('diamond_')) {
    return {
      tierTitle: `钻石 ${level.stars || 1}★ 爱琴海水晶信纸`,
      ribbonEn: `AEGEAN DIAMOND STATIONERY · RANK IV · ${level.stars || 1} STAR`,
      paperBg: '#f6fbff',
      paperWash: '#e0f2fe',
      frameOuter: '#0284c7',
      frameInner: '#38bdf8',
      heroGradStart: '#0c4a6e',
      heroGradEnd: '#0369a1',
      scrimRgb: '8, 36, 62',
      accentPrimary: '#0369a1',
      accentGold: '#38bdf8',
      cardBorder: '#bae6fd',
      kpiTintBg: '#f0f9ff',
      mottoZh: '如钻石般澄澈坚定 · 每天进步看得见',
      watermark: '◆',
    };
  }
  if (id.startsWith('gold_')) {
    return {
      tierTitle: '黄金段位 · 雅典荣耀信纸',
      ribbonEn: 'ATHENS GOLD STATIONERY · RANK III',
      paperBg: '#fffdf6',
      paperWash: '#fef3c7',
      frameOuter: '#b45309',
      frameInner: '#f59e0b',
      heroGradStart: '#78350f',
      heroGradEnd: '#d97706',
      scrimRgb: '48, 26, 6',
      accentPrimary: '#b45309',
      accentGold: '#f59e0b',
      cardBorder: '#fde68a',
      kpiTintBg: '#fffbeb',
      mottoZh: '黄金初绽 · 积累每一份希腊语底气',
      watermark: '✦',
    };
  }
  if (id.startsWith('silver_')) {
    return {
      tierTitle: '白银段位 · 月银大理石信纸',
      ribbonEn: 'SANCTUARY SILVER STATIONERY · RANK II',
      paperBg: '#f8fafc',
      paperWash: '#e2e8f0',
      frameOuter: '#475569',
      frameInner: '#94a3b8',
      heroGradStart: '#1e293b',
      heroGradEnd: '#475569',
      scrimRgb: '15, 23, 42',
      accentPrimary: '#334155',
      accentGold: '#94a3b8',
      cardBorder: '#cbd5e1',
      kpiTintBg: '#f8fafc',
      mottoZh: '银光稳进 · 每日耕耘自有回响',
      watermark: '✧',
    };
  }
  return {
    tierTitle: '青铜段位 · 圣域启程信纸',
    ribbonEn: 'SANCTUARY BRONZE STATIONERY · RANK I',
    paperBg: '#fdfaf6',
    paperWash: '#ffedd5',
    frameOuter: '#9a3412',
    frameInner: '#d97706',
    heroGradStart: '#431407',
    heroGradEnd: '#9a3412',
    scrimRgb: '42, 18, 8',
    accentPrimary: '#9a3412',
    accentGold: '#d97706',
    cardBorder: '#fed7aa',
    kpiTintBg: '#fff7ed',
    mottoZh: '圣域启程 · 千里之行始于今日满分',
    watermark: '❖',
  };
}

export function getReportStationeryTheme(score: number): ReportStationeryTheme {
  const safeScore = Math.max(0, Math.floor(score || 0));
  const level = getScoutLevelInfo(safeScore);
  const idx = SCOUT_LEVELS.findIndex((l) => l.id === level.id);
  const nextLevel = idx >= 0 && idx + 1 < SCOUT_LEVELS.length ? SCOUT_LEVELS[idx + 1] : null;
  const xpToNext = nextLevel ? Math.max(0, nextLevel.minPoints - safeScore) : 0;
  const span = nextLevel ? Math.max(1, nextLevel.minPoints - level.minPoints) : 1;
  const levelProgressPct = nextLevel
    ? Math.min(100, Math.max(4, Math.round(((safeScore - level.minPoints) / span) * 100)))
    : 100;

  if (level.tier === 'gold_saint') {
    const preset = getGoldSaintPreset(level.id);
    const spec = GOLD_PALACE_STATIONERY[level.id] || GOLD_PALACE_STATIONERY.gold_01_pisces;
    const palaceNo = level.palaceNo || preset.palaceNo || 1;
    const shortSaint = (level.saintTitle || level.name).replace(/（.*?）/g, '');
    return {
      id: level.id,
      level,
      nextLevel,
      xpToNext,
      levelProgressPct,
      isGoldSaint: true,
      palaceNo,
      stationeryTitleZh: `黄金十二宫 · 第 ${palaceNo} 宫 ${shortSaint} 专属荣誉信纸`,
      stationeryRibbonEn: spec.ribbonEn,
      sealText: `${level.icon} 圣域第 ${palaceNo} 宫 · ${shortSaint} 荣誉印鉴`,
      mottoZh: spec.mottoZh,
      heroArtUrl: preset.previewArtUrl,
      paperBg: spec.paperBg,
      paperWash: spec.paperWash,
      frameOuter: spec.frameOuter,
      frameInner: spec.frameInner,
      heroGradStart: spec.heroGradStart,
      heroGradEnd: spec.heroGradEnd,
      scrimRgb: spec.scrimRgb,
      accentPrimary: spec.accentPrimary,
      accentGold: spec.accentGold,
      cardBorder: spec.cardBorder,
      kpiTintBg: spec.kpiTintBg,
      uiCardBg: spec.paperBg,
      uiCardBorder: spec.cardBorder,
      zodiacWatermark: level.icon,
    };
  }

  const std = getStandardTierStyle(level);
  return {
    id: level.id,
    level,
    nextLevel,
    xpToNext,
    levelProgressPct,
    isGoldSaint: false,
    stationeryTitleZh: std.tierTitle,
    stationeryRibbonEn: std.ribbonEn,
    sealText: `${std.watermark} ${level.name} · 专属学习荣誉信纸`,
    mottoZh: std.mottoZh,
    heroArtUrl: '/images/ui/banner_hero_greece.jpg',
    paperBg: std.paperBg,
    paperWash: std.paperWash,
    frameOuter: std.frameOuter,
    frameInner: std.frameInner,
    heroGradStart: std.heroGradStart,
    heroGradEnd: std.heroGradEnd,
    scrimRgb: std.scrimRgb,
    accentPrimary: std.accentPrimary,
    accentGold: std.accentGold,
    cardBorder: std.cardBorder,
    kpiTintBg: std.kpiTintBg,
    uiCardBg: std.paperBg,
    uiCardBorder: std.cardBorder,
    zodiacWatermark: std.watermark,
  };
}
