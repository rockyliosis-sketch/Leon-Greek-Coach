import { SCOUT_LEVELS, type LevelInfo } from './levelSystem';

export type SaintParticleShape =
  | 'petal'
  | 'orb'
  | 'spark'
  | 'slash'
  | 'crystal'
  | 'needle'
  | 'lightning'
  | 'stardust'
  | 'feather'
  | 'dragon_mist'
  | 'lotus'
  | 'galaxy';

export type SaintMotionStyle =
  | 'swirl_float'
  | 'rise_up'
  | 'burst_out'
  | 'diagonal_rain'
  | 'orbit_spin';

export interface SaintSplashCameraPreset {
  zoomFrom: number;
  zoomTo: number;
  shakeIntensity: number;
  flashColor: string;
}

export interface GoldSaintSplashPreset {
  palaceId: string;
  palaceNo: number;
  primaryColor: string;
  secondaryColor: string;
  glowColor: string;
  particleShape: SaintParticleShape;
  particlePalette: string[];
  particleCountDaily: number;
  particleCountAwaken: number;
  motionStyle: SaintMotionStyle;
  camera: SaintSplashCameraPreset;
  signaturePhraseZh: string;
  signaturePhraseEl: string;
  portraitUrl: string;
  hasDedicatedPortrait: boolean;
  /** Optional Google Flow cinematic video hosted on Firebase Storage */
  videoUrl?: string;
  /** Optional start second for the crisp 3s daily splash highlight */
  dailyClipStartSec?: number;
}

const FIREBASE_STORAGE_OBJECTS =
  'https://firebasestorage.googleapis.com/v0/b/leon-greek-coach.firebasestorage.app/o/';

export function firebaseSaintVideoUrl(filename: string): string {
  return `${FIREBASE_STORAGE_OBJECTS}history%2Fsaint_splash%2F${encodeURIComponent(filename)}?alt=media`;
}

export const SAINT_SPLASH_COMMON_ASSETS = {
  cosmosBg: '/images/saint_splash/bg_sanctuary_cosmos.webp',
  zodiacWheelSvg: '/images/saint_splash/zodiac_wheel_ring.svg',
} as const;

export const GOLD_SAINT_SPLASH_PRESETS: Record<string, GoldSaintSplashPreset> = {
  gold_01_pisces: {
    palaceId: 'gold_01_pisces',
    palaceNo: 1,
    primaryColor: '#F43F5E',
    secondaryColor: '#F59E0B',
    glowColor: 'rgba(244, 63, 94, 0.72)',
    particleShape: 'petal',
    particlePalette: ['#FB7185', '#F43F5E', '#E11D48', '#FDE047', '#FFFBEB'],
    particleCountDaily: 48,
    particleCountAwaken: 105,
    motionStyle: 'swirl_float',
    camera: {
      zoomFrom: 1.09,
      zoomTo: 1.0,
      shakeIntensity: 0.2,
      flashColor: 'rgba(251, 113, 133, 0.42)',
    },
    signaturePhraseZh: '魔宫玫瑰绽放 · 双鱼座黄金圣衣觉醒！',
    signaturePhraseEl: 'Ιχθύες · Αφροδίτη — Ξύπνημα του Χρυσού Ιππότη!',
    portraitUrl: '/images/saint_splash/portrait_01_pisces.webp',
    hasDedicatedPortrait: true,
    videoUrl: firebaseSaintVideoUrl('awaken_01_pisces.mp4'),
    dailyClipStartSec: 2.2,
  },
  gold_02_cancer: {
    palaceId: 'gold_02_cancer',
    palaceNo: 2,
    primaryColor: '#6366F1',
    secondaryColor: '#EAB308',
    glowColor: 'rgba(99, 102, 241, 0.72)',
    particleShape: 'orb',
    particlePalette: ['#818CF8', '#6366F1', '#38BDF8', '#FDE047'],
    particleCountDaily: 44,
    particleCountAwaken: 96,
    motionStyle: 'rise_up',
    camera: {
      zoomFrom: 1.1,
      zoomTo: 1.0,
      shakeIntensity: 0.35,
      flashColor: 'rgba(129, 140, 248, 0.42)',
    },
    signaturePhraseZh: '积尸气冥界波 · 巨蟹座黄金圣衣觉醒！',
    signaturePhraseEl: 'Καρκίνος · Ντέθμασκ — Φλόγα του Κόσμου!',
    portraitUrl: '/images/ranks/gold_02_cancer.png',
    hasDedicatedPortrait: false,
  },
  gold_03_taurus: {
    palaceId: 'gold_03_taurus',
    palaceNo: 3,
    primaryColor: '#D97706',
    secondaryColor: '#FBBF24',
    glowColor: 'rgba(245, 158, 11, 0.78)',
    particleShape: 'spark',
    particlePalette: ['#F59E0B', '#FBBF24', '#FEF08A', '#FFFFFF'],
    particleCountDaily: 52,
    particleCountAwaken: 115,
    motionStyle: 'burst_out',
    camera: {
      zoomFrom: 1.14,
      zoomTo: 1.0,
      shakeIntensity: 0.7,
      flashColor: 'rgba(251, 191, 36, 0.5)',
    },
    signaturePhraseZh: '巨型号角震彻圣域 · 金牛座黄金圣衣觉醒！',
    signaturePhraseEl: 'Ταύρος · Αλντεμπαράν — Ακατάβλητη Δύναμη!',
    portraitUrl: '/images/ranks/gold_03_taurus.png',
    hasDedicatedPortrait: false,
  },
  gold_04_capricorn: {
    palaceId: 'gold_04_capricorn',
    palaceNo: 4,
    primaryColor: '#F59E0B',
    secondaryColor: '#FEF08A',
    glowColor: 'rgba(251, 191, 36, 0.75)',
    particleShape: 'slash',
    particlePalette: ['#FDE047', '#F59E0B', '#FEF9C3', '#FFFFFF'],
    particleCountDaily: 45,
    particleCountAwaken: 100,
    motionStyle: 'diagonal_rain',
    camera: {
      zoomFrom: 1.12,
      zoomTo: 1.0,
      shakeIntensity: 0.55,
      flashColor: 'rgba(254, 240, 138, 0.5)',
    },
    signaturePhraseZh: '圣剑斩裂星河 · 摩羯座黄金圣衣觉醒！',
    signaturePhraseEl: 'Αιγόκερως · Σούρα — Ιερό Σπαθί!',
    portraitUrl: '/images/ranks/gold_04_capricorn.png',
    hasDedicatedPortrait: false,
  },
  gold_05_aquarius: {
    palaceId: 'gold_05_aquarius',
    palaceNo: 5,
    primaryColor: '#0EA5E9',
    secondaryColor: '#BAE6FD',
    glowColor: 'rgba(14, 165, 233, 0.75)',
    particleShape: 'crystal',
    particlePalette: ['#38BDF8', '#BAE6FD', '#E0F2FE', '#FDE047'],
    particleCountDaily: 50,
    particleCountAwaken: 110,
    motionStyle: 'diagonal_rain',
    camera: {
      zoomFrom: 1.08,
      zoomTo: 1.0,
      shakeIntensity: 0.25,
      flashColor: 'rgba(186, 230, 253, 0.5)',
    },
    signaturePhraseZh: '曙光女神之宽恕 · 水瓶座黄金圣衣觉醒！',
    signaturePhraseEl: 'Υδροχόος · Κάμους — Απόλυτο Μηδέν!',
    portraitUrl: '/images/ranks/gold_05_aquarius.png',
    hasDedicatedPortrait: false,
  },
  gold_06_scorpio: {
    palaceId: 'gold_06_scorpio',
    palaceNo: 6,
    primaryColor: '#EF4444',
    secondaryColor: '#F59E0B',
    glowColor: 'rgba(239, 68, 68, 0.75)',
    particleShape: 'needle',
    particlePalette: ['#EF4444', '#F87171', '#F59E0B', '#FEF08A'],
    particleCountDaily: 48,
    particleCountAwaken: 108,
    motionStyle: 'burst_out',
    camera: {
      zoomFrom: 1.12,
      zoomTo: 1.0,
      shakeIntensity: 0.5,
      flashColor: 'rgba(239, 68, 68, 0.46)',
    },
    signaturePhraseZh: '猩红毒针贯穿星宿 · 天蝎座黄金圣衣觉醒！',
    signaturePhraseEl: 'Σκορπιός · Μίλο — Κόκκινη Βελόνα!',
    portraitUrl: '/images/ranks/gold_06_scorpio.png',
    hasDedicatedPortrait: false,
  },
  gold_07_leo: {
    palaceId: 'gold_07_leo',
    palaceNo: 7,
    primaryColor: '#F97316',
    secondaryColor: '#FDE047',
    glowColor: 'rgba(249, 115, 22, 0.8)',
    particleShape: 'lightning',
    particlePalette: ['#FDE047', '#F97316', '#FBBF24', '#FFFFFF'],
    particleCountDaily: 52,
    particleCountAwaken: 120,
    motionStyle: 'burst_out',
    camera: {
      zoomFrom: 1.14,
      zoomTo: 1.0,
      shakeIntensity: 0.75,
      flashColor: 'rgba(253, 224, 71, 0.55)',
    },
    signaturePhraseZh: '闪电光速拳闪耀 · 狮子座黄金圣衣觉醒！',
    signaturePhraseEl: 'Λέων · Αιόλια — Αστραπή του Κόσμου!',
    portraitUrl: '/images/ranks/gold_07_leo.png',
    hasDedicatedPortrait: false,
  },
  gold_08_aries: {
    palaceId: 'gold_08_aries',
    palaceNo: 8,
    primaryColor: '#A855F7',
    secondaryColor: '#F59E0B',
    glowColor: 'rgba(168, 85, 247, 0.75)',
    particleShape: 'stardust',
    particlePalette: ['#C084FC', '#A855F7', '#FDE047', '#FFFFFF'],
    particleCountDaily: 48,
    particleCountAwaken: 110,
    motionStyle: 'orbit_spin',
    camera: {
      zoomFrom: 1.08,
      zoomTo: 1.0,
      shakeIntensity: 0.25,
      flashColor: 'rgba(192, 132, 252, 0.45)',
    },
    signaturePhraseZh: '星光灭绝与水晶墙 · 白羊座黄金圣衣觉醒！',
    signaturePhraseEl: 'Κριός · Μου — Φως των Άστρων!',
    portraitUrl: '/images/ranks/gold_08_aries.png',
    hasDedicatedPortrait: false,
  },
  gold_09_sagittarius: {
    palaceId: 'gold_09_sagittarius',
    palaceNo: 9,
    primaryColor: '#F59E0B',
    secondaryColor: '#FEF9C3',
    glowColor: 'rgba(253, 224, 71, 0.82)',
    particleShape: 'feather',
    particlePalette: ['#FEF08A', '#F59E0B', '#FBBF24', '#FFFFFF'],
    particleCountDaily: 50,
    particleCountAwaken: 115,
    motionStyle: 'rise_up',
    camera: {
      zoomFrom: 1.11,
      zoomTo: 1.0,
      shakeIntensity: 0.4,
      flashColor: 'rgba(254, 249, 195, 0.55)',
    },
    signaturePhraseZh: '黄金之箭划破长夜 · 射手座黄金圣衣觉醒！',
    signaturePhraseEl: 'Τοξότης · Αίολος — Χρυσό Βέλος!',
    portraitUrl: '/images/ranks/gold_09_sagittarius.png',
    hasDedicatedPortrait: false,
  },
  gold_10_libra: {
    palaceId: 'gold_10_libra',
    palaceNo: 10,
    primaryColor: '#10B981',
    secondaryColor: '#F59E0B',
    glowColor: 'rgba(16, 185, 129, 0.75)',
    particleShape: 'dragon_mist',
    particlePalette: ['#34D399', '#10B981', '#FDE047', '#F59E0B'],
    particleCountDaily: 48,
    particleCountAwaken: 110,
    motionStyle: 'swirl_float',
    camera: {
      zoomFrom: 1.12,
      zoomTo: 1.0,
      shakeIntensity: 0.55,
      flashColor: 'rgba(52, 211, 153, 0.45)',
    },
    signaturePhraseZh: '庐山百龙霸天 · 天秤座黄金圣衣觉醒！',
    signaturePhraseEl: 'Ζυγός · Ντόκο — Δύναμη των Εκατό Δράκων!',
    portraitUrl: '/images/ranks/gold_10_libra.png',
    hasDedicatedPortrait: false,
  },
  gold_11_virgo: {
    palaceId: 'gold_11_virgo',
    palaceNo: 11,
    primaryColor: '#FACC15',
    secondaryColor: '#FEF08A',
    glowColor: 'rgba(254, 240, 138, 0.88)',
    particleShape: 'lotus',
    particlePalette: ['#FEF08A', '#FACC15', '#FDE047', '#FFFFFF'],
    particleCountDaily: 52,
    particleCountAwaken: 120,
    motionStyle: 'swirl_float',
    camera: {
      zoomFrom: 1.07,
      zoomTo: 1.0,
      shakeIntensity: 0.2,
      flashColor: 'rgba(254, 249, 195, 0.6)',
    },
    signaturePhraseZh: '天舞宝轮照耀星穹 · 处女座黄金圣衣觉醒！',
    signaturePhraseEl: 'Παρθένος · Σάκα — Ουράνιο Φως!',
    portraitUrl: '/images/ranks/gold_11_virgo.png',
    hasDedicatedPortrait: false,
  },
  gold_12_gemini: {
    palaceId: 'gold_12_gemini',
    palaceNo: 12,
    primaryColor: '#4F46E5',
    secondaryColor: '#FDE047',
    glowColor: 'rgba(245, 158, 11, 0.9)',
    particleShape: 'galaxy',
    particlePalette: ['#818CF8', '#4F46E5', '#FDE047', '#F59E0B', '#FFFFFF'],
    particleCountDaily: 56,
    particleCountAwaken: 130,
    motionStyle: 'orbit_spin',
    camera: {
      zoomFrom: 1.16,
      zoomTo: 1.0,
      shakeIntensity: 0.85,
      flashColor: 'rgba(253, 224, 71, 0.6)',
    },
    signaturePhraseZh: '银河星爆登临圣域之巅 · 双子座撒加觉醒！',
    signaturePhraseEl: 'Δίδυμοι · Σάγκα — Έκρηξη του Γαλαξία!',
    portraitUrl: '/images/ranks/gold_12_gemini.png',
    hasDedicatedPortrait: false,
  },
};

export function getGoldSaintLevels(): LevelInfo[] {
  return SCOUT_LEVELS.filter((l) => l.tier === 'gold_saint');
}

export function getHighestUnlockedPalaceNo(score: number): number {
  let highest = 0;
  for (const lvl of getGoldSaintLevels()) {
    if (score >= lvl.minPoints && (lvl.palaceNo || 0) > highest) {
      highest = lvl.palaceNo || 0;
    }
  }
  return highest;
}

export type PalaceCinemaAccess = 'unlocked' | 'previewable' | 'locked';

/**
 * 家长定案「已觉醒 + 1 预告」核心规则：
 * - 已达标宫位：unlocked（可随时无限重播，且当前最高宫位启用每日开屏）
 * - 下一宫（highestUnlocked + 1）：previewable（可抢先观看觉醒大片，片尾带 XP 倒计时封印）
 * - 更后宫位（>= highestUnlocked + 2）：locked（不可观看）
 */
export function getGoldSaintCinemaAccess(score: number, palaceLevel: LevelInfo): PalaceCinemaAccess {
  if (palaceLevel.tier !== 'gold_saint') return 'locked';
  if (score >= palaceLevel.minPoints) return 'unlocked';
  const highest = getHighestUnlockedPalaceNo(score);
  if ((palaceLevel.palaceNo || 0) === highest + 1) return 'previewable';
  return 'locked';
}

export function getFeaturedSplashPalace(score: number): {
  level: LevelInfo;
  access: PalaceCinemaAccess;
  preset: GoldSaintSplashPreset;
} {
  const goldSaints = getGoldSaintLevels();
  const highest = getHighestUnlockedPalaceNo(score);
  if (highest >= 1) {
    const cur = goldSaints.find((l) => l.palaceNo === highest) || goldSaints[0];
    return {
      level: cur,
      access: 'unlocked',
      preset: GOLD_SAINT_SPLASH_PRESETS[cur.id] || GOLD_SAINT_SPLASH_PRESETS.gold_01_pisces,
    };
  }
  const first = goldSaints[0];
  return {
    level: first,
    access: 'previewable',
    preset: GOLD_SAINT_SPLASH_PRESETS[first.id] || GOLD_SAINT_SPLASH_PRESETS.gold_01_pisces,
  };
}

export function getGoldSaintPreset(palaceId: string): GoldSaintSplashPreset {
  return GOLD_SAINT_SPLASH_PRESETS[palaceId] || GOLD_SAINT_SPLASH_PRESETS.gold_01_pisces;
}
