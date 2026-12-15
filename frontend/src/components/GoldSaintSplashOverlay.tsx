import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Sparkles, Volume2, VolumeX, X, Lock, Flame, Film, Zap } from 'lucide-react';
import type { LevelInfo } from '../lib/levelSystem';
import {
  getGoldSaintPreset,
  SAINT_SPLASH_COMMON_ASSETS,
  type GoldSaintSplashPreset,
} from '../lib/saintSplashConfig';

export type SaintSplashMode = 'daily' | 'awakening';

interface GoldSaintSplashOverlayProps {
  palace: LevelInfo;
  score: number;
  streak?: number;
  initialMode?: SaintSplashMode;
  isPreview?: boolean;
  isPromotion?: boolean;
  /** True when auto-triggered on page load so daily mode auto-dismisses cleanly */
  autoCloseDaily?: boolean;
  onClose: () => void;
}

type AwakeningAct = 'act1_constellation' | 'act2_charge' | 'act3_reveal' | 'act4_hold';
type DailyAct = 'd1_spin' | 'd2_flash' | 'd3_hold';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  rotation: number;
  vRot: number;
  color: string;
  kind: 'petal' | 'star' | 'streak';
  phase: number;
}

// Normalized Pisces constellation star nodes (0..1 space) for real-time Canvas drawing
const CONSTELLATION_NODES: Record<number, { pts: Array<[number, number]>; edges: Array<[number, number]> }> = {
  1: {
    // Pisces (V-shaped cords + Western Circlet + Northern Fish)
    pts: [
      [0.24, 0.42], [0.29, 0.36], [0.35, 0.39], [0.34, 0.46], [0.27, 0.48], // Circlet
      [0.42, 0.49], [0.51, 0.55], [0.60, 0.62], [0.68, 0.67], // Southern cord -> Alrescha (knot)
      [0.66, 0.57], [0.63, 0.47], [0.61, 0.37], [0.65, 0.28], [0.72, 0.31], // Northern cord & fish
    ],
    edges: [
      [0, 1], [1, 2], [2, 3], [3, 4], [4, 0],
      [3, 5], [5, 6], [6, 7], [7, 8],
      [8, 9], [9, 10], [10, 11], [11, 12], [12, 13], [13, 11],
    ],
  },
};

function getConstellationData(palaceNo: number) {
  if (CONSTELLATION_NODES[palaceNo]) return CONSTELLATION_NODES[palaceNo];
  // Procedural fallback constellation for palaces 2..12 until Codex SVGs arrive
  const pts: Array<[number, number]> = [];
  const edges: Array<[number, number]> = [];
  const count = 8;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 1.7 + palaceNo * 0.6;
    const r = 0.14 + ((i * 37 + palaceNo * 13) % 10) * 0.014;
    pts.push([0.5 + Math.cos(a) * r, 0.46 + Math.sin(a) * r * 0.85]);
    if (i > 0) edges.push([i - 1, i]);
  }
  return { pts, edges };
}

function playCinematicAudio(mode: SaintSplashMode): () => void {
  const timers: number[] = [];
  let ctx: AudioContext | null = null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return () => {};
    ctx = new AudioCtx();
    const audioCtx = ctx;

    const playTone = (
      freq: number,
      startOffset: number,
      duration: number,
      gainPeak: number,
      type: OscillatorType = 'triangle'
    ) => {
      const t0 = audioCtx.currentTime + startOffset;
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0008, t0);
      g.gain.exponentialRampToValueAtTime(gainPeak, t0 + Math.min(0.12, duration * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + duration);
      osc.connect(g);
      g.connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + duration + 0.05);
    };

    if (mode === 'daily') {
      // Crisp 2.4s heroic fanfare
      playTone(293.66, 0.05, 0.55, 0.05, 'sine');
      playTone(440.0, 0.2, 0.55, 0.055, 'sine');
      // Impact burst at 0.55s
      [146.83, 293.66, 369.99, 440.0, 587.33].forEach((f, idx) => {
        playTone(f, 0.52 + idx * 0.025, 1.65, 0.045, idx % 2 === 0 ? 'triangle' : 'sine');
      });
    } else {
      // 4-Act Awakening Cinema Score (4.8s)
      // Act 1 (0.0s - 1.3s): Celestial constellation chimes + deep cosmos drone
      playTone(73.42, 0.0, 2.5, 0.06, 'sine'); // Deep D2 drone
      [587.33, 659.25, 739.99, 880.0, 1174.66].forEach((f, i) => {
        playTone(f, 0.12 + i * 0.2, 0.65, 0.032, 'sine');
      });
      // Act 2 (1.35s - 2.45s): Rising tension harmonic swell
      playTone(110.0, 1.35, 1.25, 0.065, 'sawtooth');
      playTone(220.0, 1.5, 1.1, 0.05, 'triangle');
      playTone(329.63, 1.75, 0.85, 0.045, 'triangle');
      playTone(440.0, 2.0, 0.6, 0.045, 'sine');
      // Act 3 (2.55s): Massive Gold Saint Awakening Impact Chord!
      [73.42, 146.83, 220.0, 293.66, 369.99, 440.0, 587.33, 739.99].forEach((f, idx) => {
        playTone(f, 2.52 + idx * 0.02, 2.3, idx < 2 ? 0.065 : 0.042, idx % 2 === 0 ? 'triangle' : 'sine');
      });
    }

    const closeId = window.setTimeout(() => {
      audioCtx.close().catch(() => {});
    }, 5600);
    timers.push(closeId);
  } catch {
    // Ignore autoplay restriction
  }

  return () => {
    timers.forEach((id) => window.clearTimeout(id));
    if (ctx) ctx.close().catch(() => {});
  };
}

export const GoldSaintSplashOverlay: React.FC<GoldSaintSplashOverlayProps> = ({
  palace,
  score,
  streak = 0,
  initialMode = 'awakening',
  isPreview = false,
  isPromotion = false,
  autoCloseDaily = false,
  onClose,
}) => {
  const preset: GoldSaintSplashPreset = getGoldSaintPreset(palace.id);
  const [mode, setMode] = useState<SaintSplashMode>(initialMode);
  const [runKey, setRunKey] = useState(0);
  const [closing, setClosing] = useState(false);
  const [muted, setMuted] = useState(initialMode === 'daily' && autoCloseDaily);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoLoading, setVideoLoading] = useState(!isPreview && Boolean(preset.videoUrl));
  const [videoProgress, setVideoProgress] = useState(0);
  const [showVideoPlaque, setShowVideoPlaque] = useState(false);
  const [needsUnmuteTap, setNeedsUnmuteTap] = useState(false);
  const [awakenAct, setAwakenAct] = useState<AwakeningAct>('act1_constellation');
  const [dailyAct, setDailyAct] = useState<DailyAct>('d1_spin');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const actRef = useRef<{ mode: SaintSplashMode; awakenAct: AwakeningAct; dailyAct: DailyAct; startTs: number }>({
    mode: initialMode,
    awakenAct: 'act1_constellation',
    dailyAct: 'd1_spin',
    startTs: performance.now(),
  });

  // Strict rule: Next-palace preview (isPreview === true) NEVER plays video — keyframe artwork showcase only!
  const useNativeVideo = !isPreview && Boolean(preset.videoUrl) && !videoFailed;
  const palaceNo = palace.palaceNo || preset.palaceNo || 1;
  const targetWheelDeg = -((palaceNo - 1) * 30);
  const xpRemaining = Math.max(0, palace.minPoints - score);
  const progressToUnlockPct =
    palace.minPoints > 0 ? Math.min(100, Math.max(4, Math.round((score / palace.minPoints) * 100))) : 100;

  const triggerClose = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => {
      onClose();
    }, 320);
  };

  const handleReplay = (nextMode?: SaintSplashMode) => {
    const targetMode = nextMode || mode;
    if (nextMode) setMode(nextMode);
    setShowVideoPlaque(false);
    setVideoProgress(0);
    setAwakenAct('act1_constellation');
    setDailyAct('d1_spin');
    actRef.current = {
      mode: targetMode,
      awakenAct: 'act1_constellation',
      dailyAct: 'd1_spin',
      startTs: performance.now(),
    };
    setRunKey((k) => k + 1);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') triggerClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closing]);

  // Native Google Flow video playback controller (Full Awakening vs 3s Daily Highlight)
  useEffect(() => {
    if (!useNativeVideo) return;
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    setShowVideoPlaque(mode === 'daily');
    setVideoProgress(0);
    setNeedsUnmuteTap(false);

    const startSec = mode === 'daily' ? preset.dailyClipStartSec ?? 2.2 : 0;
    const dailyDuration = 3.5;

    const startPlayback = async () => {
      try {
        if (video.readyState >= 1) {
          video.currentTime = Math.min(startSec, Math.max(0, (video.duration || 8) - 1.5));
        }
        video.muted = muted;
        await video.play();
        if (!cancelled) setVideoLoading(false);
      } catch {
        // iPad Safari autoplay fallback: play muted first, show one-tap sound pill
        try {
          video.muted = true;
          setMuted(true);
          setNeedsUnmuteTap(true);
          await video.play();
          if (!cancelled) setVideoLoading(false);
        } catch {
          if (!cancelled) setVideoLoading(false);
        }
      }
    };

    const handleLoadedMetadata = () => {
      if (startSec > 0 && video.duration > startSec + 1) {
        video.currentTime = startSec;
      }
      startPlayback();
    };

    const handleTimeUpdate = () => {
      const dur = video.duration || 8;
      if (mode === 'daily') {
        const elapsedDaily = Math.max(0, video.currentTime - startSec);
        setVideoProgress(Math.min(100, Math.round((elapsedDaily / dailyDuration) * 100)));
        if (elapsedDaily >= dailyDuration) {
          video.pause();
          setVideoProgress(100);
          if (autoCloseDaily) {
            triggerClose();
          }
        }
      } else {
        setVideoProgress(Math.min(100, Math.round((video.currentTime / dur) * 100)));
        if (dur - video.currentTime <= 2.3 || video.currentTime >= dur * 0.72) {
          setShowVideoPlaque(true);
        }
      }
    };

    const handleEnded = () => {
      setVideoProgress(100);
      setShowVideoPlaque(true);
      if (mode === 'daily' && autoCloseDaily) {
        triggerClose();
      }
    };

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('ended', handleEnded);

    if (video.readyState >= 1) {
      startPlayback();
    }

    return () => {
      cancelled = true;
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('ended', handleEnded);
    };
  }, [useNativeVideo, mode, runKey, autoCloseDaily, preset.dailyClipStartSec]);

  // Sync mute state cleanly to <video>
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = muted;
    }
  }, [muted]);

  // Multi-act choreography timeline (fallback only when no Google Flow video is available; preview plays gentle chime only)
  useEffect(() => {
    if (useNativeVideo) return;
    if (isPreview) {
      const stopAudio = !muted ? playCinematicAudio('daily') : () => {};
      return () => {
        stopAudio();
      };
    }
    actRef.current = {
      mode,
      awakenAct: 'act1_constellation',
      dailyAct: 'd1_spin',
      startTs: performance.now(),
    };
    setAwakenAct('act1_constellation');
    setDailyAct('d1_spin');

    const stopAudio = !muted ? playCinematicAudio(mode) : () => {};
    const timers: number[] = [];

    if (mode === 'daily') {
      timers.push(
        window.setTimeout(() => {
          setDailyAct('d2_flash');
          actRef.current.dailyAct = 'd2_flash';
        }, 520)
      );
      timers.push(
        window.setTimeout(() => {
          setDailyAct('d3_hold');
          actRef.current.dailyAct = 'd3_hold';
        }, 1250)
      );
      if (autoCloseDaily) {
        timers.push(
          window.setTimeout(() => {
            triggerClose();
          }, 2650)
        );
      }
    } else {
      // 4-Act Awakening Cinema (4.8s)
      timers.push(
        window.setTimeout(() => {
          setAwakenAct('act2_charge');
          actRef.current.awakenAct = 'act2_charge';
        }, 1350)
      );
      timers.push(
        window.setTimeout(() => {
          setAwakenAct('act3_reveal');
          actRef.current.awakenAct = 'act3_reveal';
        }, 2550)
      );
      timers.push(
        window.setTimeout(() => {
          setAwakenAct('act4_hold');
          actRef.current.awakenAct = 'act4_hold';
        }, 3650)
      );
    }

    return () => {
      stopAudio();
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [useNativeVideo, isPreview, muted, mode, runKey, autoCloseDaily]);

  // High-impact 60fps Canvas 2D Director (Preview ambient particles OR fallback animation)
  useEffect(() => {
    if (useNativeVideo) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const palette = preset.particlePalette.length > 0 ? preset.particlePalette : ['#F43F5E', '#FDE047', '#FFFFFF'];

    // Clean, unobtrusive ambient stardust/petal layer for Next-Palace Still-Art Preview
    if (isPreview) {
      const count = 42;
      const amb = Array.from({ length: count }, () => ({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        vx: (Math.random() - 0.5) * 0.55,
        vy: -(0.22 + Math.random() * 0.65),
        r: 1.6 + Math.random() * 3.0,
        alpha: 0.25 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
        color: palette[Math.floor(Math.random() * palette.length)],
        isPetal: preset.particleShape === 'petal' || preset.particleShape === 'lotus' || preset.particleShape === 'feather',
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.03,
      }));
      let t = 0;
      const renderAmbient = () => {
        t += 1;
        const w = window.innerWidth;
        const h = window.innerHeight;
        ctx.clearRect(0, 0, w, h);
        for (const p of amb) {
          p.x += p.vx + Math.sin(t * 0.015 + p.phase) * 0.25;
          p.y += p.vy;
          p.rot += p.vRot;
          if (p.y < -20) {
            p.y = h + 20;
            p.x = Math.random() * w;
          }
          if (p.x < -20) p.x = w + 20;
          if (p.x > w + 20) p.x = -20;

          const twinkle = 0.45 + 0.55 * Math.sin(t * 0.05 + p.phase);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = p.alpha * twinkle;
          ctx.fillStyle = p.color;
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 10;
          if (p.isPetal && p.r > 2.6) {
            ctx.beginPath();
            ctx.ellipse(0, 0, p.r * 2.0, p.r * 0.9, 0, 0, Math.PI * 2);
            ctx.fill();
          } else {
            const rr = p.r;
            ctx.beginPath();
            ctx.moveTo(0, -rr * 2.1);
            ctx.quadraticCurveTo(rr * 0.24, -rr * 0.24, rr * 2.1, 0);
            ctx.quadraticCurveTo(rr * 0.24, rr * 0.24, 0, rr * 2.1);
            ctx.quadraticCurveTo(-rr * 0.24, rr * 0.24, -rr * 2.1, 0);
            ctx.quadraticCurveTo(-rr * 0.24, -rr * 0.24, 0, -rr * 2.1);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }
        rafId = window.requestAnimationFrame(renderAmbient);
      };
      rafId = window.requestAnimationFrame(renderAmbient);
      return () => {
        window.cancelAnimationFrame(rafId);
        window.removeEventListener('resize', resize);
      };
    }

    const constellation = getConstellationData(palaceNo);

    const makeParticle = (burstFromCenter = false): Particle => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const roll = Math.random();
      const kind: Particle['kind'] =
        roll < 0.48 && preset.particleShape === 'petal' ? 'petal' : roll < 0.85 ? 'star' : 'streak';
      const color =
        kind === 'star'
          ? Math.random() < 0.65
            ? '#FEF08A'
            : '#FFFFFF'
          : palette[Math.floor(Math.random() * palette.length)];

      if (burstFromCenter) {
        const angle = Math.random() * Math.PI * 2;
        const speed = kind === 'streak' ? 7 + Math.random() * 10 : 2.5 + Math.random() * 6.5;
        return {
          x: w * 0.5 + (Math.random() - 0.5) * 40,
          y: h * 0.44 + (Math.random() - 0.5) * 40,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: kind === 'petal' ? 7 + Math.random() * 10 : kind === 'streak' ? 28 + Math.random() * 44 : 1.6 + Math.random() * 3.2,
          alpha: 0.7 + Math.random() * 0.3,
          rotation: angle,
          vRot: (Math.random() - 0.5) * 0.09,
          color,
          kind,
          phase: Math.random() * Math.PI * 2,
        };
      }

      return {
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 1.4,
        vy: kind === 'star' ? -(0.45 + Math.random() * 1.3) : 0.45 + Math.random() * 1.35,
        size: kind === 'petal' ? 6.5 + Math.random() * 9.5 : 1.5 + Math.random() * 3,
        alpha: 0.35 + Math.random() * 0.65,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.055,
        color,
        kind: kind === 'streak' ? 'star' : kind,
        phase: Math.random() * Math.PI * 2,
      };
    };

    const maxParticles = mode === 'awakening' ? 145 : 75;
    const particles: Particle[] = Array.from({ length: maxParticles }, () => makeParticle(false));
    let burstTriggered = false;
    let tick = 0;

    const drawFourPointStar = (x: number, y: number, r: number, color: string, alpha: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.shadowColor = '#FDE047';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(0, -r * 2.1);
      ctx.quadraticCurveTo(r * 0.24, -r * 0.24, r * 2.1, 0);
      ctx.quadraticCurveTo(r * 0.24, r * 0.24, 0, r * 2.1);
      ctx.quadraticCurveTo(-r * 0.24, r * 0.24, -r * 2.1, 0);
      ctx.quadraticCurveTo(-r * 0.24, -r * 0.24, 0, -r * 2.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const drawRosePetal = (p: Particle) => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      const tilt = 0.45 + Math.abs(Math.sin(tick * 0.04 + p.phase)) * 0.55;
      ctx.scale(1, tilt);
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(0, -p.size);
      ctx.bezierCurveTo(p.size * 0.95, -p.size * 0.5, p.size * 0.9, p.size * 0.72, 0, p.size);
      ctx.bezierCurveTo(-p.size * 0.9, p.size * 0.72, -p.size * 0.95, -p.size * 0.5, 0, -p.size);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const render = (now: number) => {
      tick += 1;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const cx = w * 0.5;
      const cy = h * 0.44;
      const elapsed = now - actRef.current.startTs;

      ctx.clearRect(0, 0, w, h);

      // AWAKENING ACT 1: Draw glowing live Pisces Constellation step-by-step!
      if (actRef.current.mode === 'awakening' && elapsed < 2550) {
        const drawProgress = Math.min(1, elapsed / 1200);
        const fadeOut = elapsed > 1850 ? Math.max(0, 1 - (elapsed - 1850) / 650) : 1;
        const boxSize = Math.min(w * 0.85, h * 0.72);
        const ox = (w - boxSize) * 0.5;
        const oy = (h - boxSize) * 0.42;

        // Draw golden constellation lines progressively
        const edgeCount = constellation.edges.length;
        const visibleEdges = drawProgress * edgeCount;
        ctx.save();
        ctx.strokeStyle = `rgba(253, 224, 71, ${0.85 * fadeOut})`;
        ctx.lineWidth = 2.4;
        ctx.shadowColor = '#F59E0B';
        ctx.shadowBlur = 14;
        ctx.lineCap = 'round';
        for (let i = 0; i < edgeCount; i++) {
          const segProg = Math.min(1, Math.max(0, visibleEdges - i));
          if (segProg <= 0) continue;
          const [aIdx, bIdx] = constellation.edges[i];
          const [ax, ay] = constellation.pts[aIdx];
          const [bx, by] = constellation.pts[bIdx];
          const x1 = ox + ax * boxSize;
          const y1 = oy + ay * boxSize;
          const x2 = x1 + (ox + bx * boxSize - x1) * segProg;
          const y2 = y1 + (oy + by * boxSize - y1) * segProg;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        ctx.restore();

        // Draw twinkling constellation star nodes
        constellation.pts.forEach(([px, py], idx) => {
          const starAppear = Math.min(1, Math.max(0, drawProgress * constellation.pts.length - idx * 0.7));
          if (starAppear <= 0) return;
          const sx = ox + px * boxSize;
          const sy = oy + py * boxSize;
          const pulse = 0.8 + 0.35 * Math.sin(tick * 0.09 + idx);
          drawFourPointStar(sx, sy, (idx % 3 === 0 ? 5.5 : 3.6) * starAppear * pulse, '#FFFBEB', fadeOut);
        });
      }

      // AWAKENING ACT 2: Cosmo Energy Inward Vortex (1.35s - 2.55s)
      if (actRef.current.mode === 'awakening' && actRef.current.awakenAct === 'act2_charge') {
        const chargeProg = Math.min(1, Math.max(0, (elapsed - 1350) / 1150));
        // Rotating golden energy rays converging to center
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tick * 0.035);
        for (let r = 0; r < 12; r++) {
          const a = (r / 12) * Math.PI * 2;
          const len = Math.max(w, h) * 0.45 * (1.15 - chargeProg * 0.45);
          const grad = ctx.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
          grad.addColorStop(0, `rgba(254, 240, 138, ${0.42 * chargeProg})`);
          grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2.5 + chargeProg * 4;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Trigger explosive outward burst at reveal moment!
      const shouldBurst =
        (actRef.current.mode === 'awakening' && actRef.current.awakenAct === 'act3_reveal') ||
        (actRef.current.mode === 'daily' && actRef.current.dailyAct === 'd2_flash');

      if (shouldBurst && !burstTriggered) {
        burstTriggered = true;
        for (let i = 0; i < particles.length; i++) {
          particles[i] = makeParticle(true);
        }
      }

      // Draw & update particles
      const isCharging = actRef.current.mode === 'awakening' && actRef.current.awakenAct === 'act2_charge';
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (isCharging) {
          // Pull particles inward toward center in a golden spiral!
          const dx = cx - p.x;
          const dy = cy - p.y;
          const dist = Math.hypot(dx, dy) || 1;
          p.x += (dx / dist) * 6.5 - (dy / dist) * 3.2;
          p.y += (dy / dist) * 6.5 + (dx / dist) * 3.2;
          if (dist < 26) {
            const angle = Math.random() * Math.PI * 2;
            const radius = Math.max(w, h) * 0.55;
            p.x = cx + Math.cos(angle) * radius;
            p.y = cy + Math.sin(angle) * radius;
          }
        } else {
          // Smooth deceleration after burst into graceful floating
          if (burstTriggered) {
            p.vx *= 0.986;
            p.vy = p.vy * 0.986 + (p.kind === 'petal' ? 0.018 : -0.008);
          }
          p.x += p.vx + Math.sin(tick * 0.025 + p.phase) * (p.kind === 'petal' ? 0.65 : 0.15);
          p.y += p.vy;
          p.rotation += p.vRot;

          if (p.x < -50 || p.x > w + 50 || p.y < -50 || p.y > h + 50) {
            particles[i] = makeParticle(false);
            if (p.kind === 'petal') particles[i].y = -20;
            else particles[i].y = h + 20;
          }
        }

        if (p.kind === 'streak') {
          ctx.save();
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = Math.max(0.08, p.alpha * 0.75);
          ctx.lineWidth = 2.2;
          ctx.shadowColor = '#FDE047';
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 3.5, p.y - p.vy * 3.5);
          ctx.stroke();
          ctx.restore();
          p.alpha *= 0.96;
          if (p.alpha < 0.08) particles[i] = makeParticle(false);
        } else if (p.kind === 'petal') {
          drawRosePetal(p);
        } else {
          const twinkle = 0.45 + 0.55 * Math.sin(tick * 0.08 + p.phase);
          drawFourPointStar(p.x, p.y, p.size, p.color, p.alpha * twinkle);
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [useNativeVideo, isPreview, mode, runKey, preset, palaceNo]);

  // Derived visual states per mode
  const isAwakening = mode === 'awakening';

  // =========================================================================
  // MODE A: Next-Palace Sealed Keyframe Artwork Showcase (ZERO Video Spoiler!)
  // =========================================================================
  if (isPreview) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${palace.name} 下一宫觉醒原画抢先预览`}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          overflow: 'hidden',
          background: '#030614',
          opacity: closing ? 0 : 1,
          transition: 'opacity 320ms ease',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        <style>{`
          @keyframes saintPreviewKenBurns {
            0% { transform: scale(1.07) translate3d(0, 0, 0); }
            100% { transform: scale(1.0) translate3d(0, -1%, 0); }
          }
          @keyframes saintPreviewWheelSpin {
            0% { transform: translate(-50%, -50%) rotate(0deg); }
            100% { transform: translate(-50%, -50%) rotate(360deg); }
          }
          @keyframes saintPreviewShimmer {
            0% { transform: translateX(-140%) skewX(-18deg); }
            100% { transform: translateX(340%) skewX(-18deg); }
          }
          @keyframes saintPreviewFadeUp {
            0% { opacity: 0; transform: translateY(20px); }
            100% { opacity: 1; transform: translateY(0); }
          }
        `}</style>

        {/* Full-bleed Blurred Ambient Backdrop from Selected Keyframe */}
        <img
          src={preset.previewArtUrl}
          alt=""
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            filter: 'blur(28px) brightness(0.36) saturate(1.25)',
            transform: 'scale(1.1)',
            pointerEvents: 'none',
          }}
        />

        {/* Soft Rotating Sanctuary Zodiac Ring Aura */}
        <img
          src={SAINT_SPLASH_COMMON_ASSETS.zodiacWheelSvg}
          alt=""
          style={{
            position: 'absolute',
            left: '50%',
            top: '46%',
            width: 'min(92vw, 92vh)',
            height: 'min(92vw, 92vh)',
            opacity: 0.16,
            filter: `drop-shadow(0 0 28px ${preset.glowColor})`,
            animation: 'saintPreviewWheelSpin 48s linear infinite',
            pointerEvents: 'none',
            zIndex: 1,
          }}
        />

        {/* Hero 16:9 Cinema Frame with Gentle Ken Burns Motion */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 'clamp(56px, 8vh, 84px) clamp(12px, 3vw, 40px) clamp(150px, 23vh, 210px)',
            zIndex: 2,
          }}
        >
          <div
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: 1120,
              aspectRatio: '16 / 9',
              maxHeight: '100%',
              borderRadius: 22,
              overflow: 'hidden',
              border: '2px solid rgba(253, 224, 71, 0.62)',
              boxShadow: `0 24px 72px rgba(0, 0, 0, 0.78), 0 0 46px ${preset.glowColor}`,
              background: '#050816',
            }}
          >
            <img
              src={preset.previewArtUrl}
              alt={`${palace.saintTitle || palace.name} 觉醒原画`}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                display: 'block',
                animation: 'saintPreviewKenBurns 11s ease-in-out infinite alternate',
              }}
            />

            {/* Subtle Golden Foil Light Sweep */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  width: '26%',
                  background:
                    'linear-gradient(90deg, transparent, rgba(254, 240, 138, 0.16), rgba(255, 255, 255, 0.24), rgba(254, 240, 138, 0.16), transparent)',
                  animation: 'saintPreviewShimmer 5.2s ease-in-out infinite',
                }}
              />
            </div>

            {/* Corner Sanctuary Seal Tag inside Artwork */}
            <div
              style={{
                position: 'absolute',
                top: 14,
                right: 14,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 12px',
                borderRadius: 999,
                background: 'rgba(15, 23, 42, 0.74)',
                backdropFilter: 'blur(8px)',
                border: '1px solid rgba(253, 224, 71, 0.52)',
                color: '#fef08a',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              <Lock size={13} color="#fda4af" />
              <span>觉醒动画大片封印中 · 仅展示原画</span>
            </div>

            {/* Subtle Bottom Frame Vignette */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background:
                  'linear-gradient(180deg, rgba(2, 6, 23, 0.14) 0%, rgba(2, 6, 23, 0) 22%, rgba(2, 6, 23, 0) 76%, rgba(2, 6, 23, 0.56) 100%)',
                pointerEvents: 'none',
              }}
            />
          </div>
        </div>

        {/* Live Constellation Particle Overlay (makes the keyframe painting breathe!) */}
        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            zIndex: 6,
          }}
        />

        {/* Top Bar (No video mode switcher!) */}
        <div
          style={{
            position: 'absolute',
            top: 'max(14px, env(safe-area-inset-top))',
            left: 16,
            right: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            zIndex: 25,
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '7px 14px',
              borderRadius: 999,
              background: 'rgba(136, 19, 55, 0.68)',
              backdropFilter: 'blur(10px)',
              border: '1px solid rgba(251, 113, 133, 0.55)',
              color: '#ffe4e6',
              fontSize: 12.5,
              fontWeight: 800,
            }}
          >
            <Sparkles size={14} color="#fde047" />
            <span>
              下一宫封印预览 · 第 {palaceNo} 宫 觉醒原画
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => setMuted((prev) => !prev)}
              title={muted ? '开启星域音效' : '静音'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 34,
                height: 34,
                borderRadius: '50%',
                border: '1px solid rgba(255, 255, 255, 0.28)',
                background: 'rgba(15, 23, 42, 0.65)',
                color: '#f8fafc',
                cursor: 'pointer',
              }}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>

            <button
              type="button"
              onClick={triggerClose}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '7px 14px',
                borderRadius: 999,
                border: '1px solid rgba(255, 255, 255, 0.35)',
                background: 'rgba(255, 255, 255, 0.16)',
                color: '#ffffff',
                fontSize: 12.5,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <span>返回大厅</span>
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Bottom Sealed Unlock Plaque */}
        <div
          style={{
            position: 'absolute',
            left: 16,
            right: 16,
            bottom: 'max(18px, env(safe-area-inset-bottom))',
            display: 'flex',
            justifyContent: 'center',
            zIndex: 25,
            animation: 'saintPreviewFadeUp 0.6s cubic-bezier(0.22, 1, 0.36, 1) forwards',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 680,
              padding: '14px 22px',
              borderRadius: 20,
              background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.86) 0%, rgba(30, 27, 75, 0.82) 100%)',
              backdropFilter: 'blur(14px)',
              border: '1.5px solid rgba(253, 224, 71, 0.56)',
              boxShadow: `0 16px 42px rgba(0, 0, 0, 0.62), 0 0 28px ${preset.glowColor}`,
              textAlign: 'center',
              color: '#fff',
            }}
          >
            <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '0.16em', color: '#fde047' }}>
              第 {palaceNo} 宫 · {palace.nameEl} · {palace.range}
            </div>
            <div
              style={{
                fontSize: 'clamp(21px, 3.2vw, 27px)',
                fontWeight: 900,
                background: 'linear-gradient(180deg, #ffffff 0%, #fef08a 58%, #f59e0b 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                marginTop: 2,
              }}
            >
              {palace.saintTitle || palace.name}
            </div>
            <div style={{ fontSize: 12.5, color: '#e2e8f0', fontWeight: 600, marginTop: 3 }}>
              {preset.signaturePhraseZh}
            </div>

            <div
              style={{
                marginTop: 10,
                padding: '9px 14px',
                borderRadius: 13,
                background: 'rgba(159, 18, 57, 0.36)',
                border: '1px solid rgba(251, 113, 133, 0.56)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                  fontSize: 12.5,
                  fontWeight: 800,
                  color: '#fecdd3',
                }}
              >
                <Lock size={13} color="#fda4af" />
                <span>
                  当前 {score.toLocaleString()} XP · 再攒{' '}
                  <strong style={{ color: '#fde047' }}>{xpRemaining.toLocaleString()} XP</strong>{' '}
                  解封本宫专属开屏视频与荣誉信纸！
                </span>
              </div>
              <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
                <div
                  style={{
                    height: '100%',
                    width: `${progressToUnlockPct}%`,
                    background: 'linear-gradient(90deg, #f43f5e, #f59e0b, #fde047)',
                    borderRadius: 999,
                    transition: 'width 500ms ease',
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // MODE B: Unlocked Palace Native Google Flow Video Cinema
  // =========================================================================
  if (useNativeVideo && preset.videoUrl) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${palace.name} 黄金圣衣觉醒大片`}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          overflow: 'hidden',
          background: '#030614',
          opacity: closing ? 0 : 1,
          transition: 'opacity 320ms ease',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        <style>{`
          @keyframes saintVideoPlaqueUp {
            0% { opacity: 0; transform: translateY(24px); }
            100% { opacity: 1; transform: translateY(0); }
          }
          @keyframes saintVideoSpin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }
        `}</style>

        {/* Blurred Ambient Cosmos Backdrop (matched to current palace artwork!) */}
        <img
          src={preset.previewArtUrl || SAINT_SPLASH_COMMON_ASSETS.cosmosBg}
          alt=""
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            filter: 'blur(24px) brightness(0.42) saturate(1.15)',
            transform: 'scale(1.08)',
            pointerEvents: 'none',
          }}
        />

        {/* Real Google Flow Cinema Video */}
        <video
          ref={videoRef}
          src={preset.videoUrl}
          poster={preset.previewArtUrl || SAINT_SPLASH_COMMON_ASSETS.cosmosBg}
          playsInline
          preload="auto"
          muted={muted}
          onCanPlay={() => setVideoLoading(false)}
          onError={() => {
            setVideoFailed(true);
            setVideoLoading(false);
          }}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            background: 'transparent',
            zIndex: 2,
          }}
        />

        {/* Subtle Bottom Vignette for Legible Title Overlay */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'linear-gradient(180deg, rgba(2, 6, 23, 0.42) 0%, rgba(2, 6, 23, 0) 18%, rgba(2, 6, 23, 0) 68%, rgba(2, 6, 23, 0.82) 100%)',
            pointerEvents: 'none',
            zIndex: 4,
          }}
        />

        {/* Buffering Halo Indicator */}
        {videoLoading && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
              zIndex: 12,
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                border: '3px solid rgba(253, 224, 71, 0.25)',
                borderTopColor: '#fde047',
                animation: 'saintVideoSpin 0.9s linear infinite',
              }}
            />
            <div style={{ fontSize: 13, fontWeight: 800, color: '#fef08a', letterSpacing: '0.08em' }}>
              正在唤醒第 {palaceNo} 宫圣域影像…
            </div>
          </div>
        )}

        {/* Top Controls Bar */}
        <div
          style={{
            position: 'absolute',
            top: 'max(14px, env(safe-area-inset-top))',
            left: 16,
            right: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            zIndex: 25,
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '7px 14px',
              borderRadius: 999,
              background: 'rgba(15, 23, 42, 0.62)',
              backdropFilter: 'blur(10px)',
              border: '1px solid rgba(253, 224, 71, 0.42)',
              color: '#fef08a',
              fontSize: 12.5,
              fontWeight: 800,
            }}
          >
            <Sparkles size={14} color="#fde047" />
            <span>
              第 {palaceNo} 宫 · {isPromotion ? '新宫晋升觉醒加冕' : isAwakening ? '圣域觉醒大片（完整原声）' : '欢迎归来 · 每日开屏'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {needsUnmuteTap && muted && (
              <button
                type="button"
                onClick={() => {
                  setMuted(false);
                  setNeedsUnmuteTap(false);
                  if (videoRef.current) {
                    videoRef.current.muted = false;
                    videoRef.current.play().catch(() => {});
                  }
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '6px 12px',
                  borderRadius: 999,
                  border: '1px solid rgba(253, 224, 71, 0.7)',
                  background: 'linear-gradient(135deg, #d97706, #f59e0b)',
                  color: '#fff',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <Volume2 size={14} />
                点击开启原声
              </button>
            )}

            <div
              style={{
                display: 'inline-flex',
                padding: 3,
                borderRadius: 999,
                background: 'rgba(15, 23, 42, 0.68)',
                backdropFilter: 'blur(10px)',
                border: '1px solid rgba(255, 255, 255, 0.24)',
              }}
            >
              <button
                type="button"
                onClick={() => handleReplay('daily')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  border: 'none',
                  borderRadius: 999,
                  padding: '5px 12px',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                  background: !isAwakening ? 'linear-gradient(135deg, #f59e0b, #fde047)' : 'transparent',
                  color: !isAwakening ? '#451a03' : '#e2e8f0',
                }}
              >
                <Zap size={12} />
                日常开屏 3.5s
              </button>
              <button
                type="button"
                onClick={() => handleReplay('awakening')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  border: 'none',
                  borderRadius: 999,
                  padding: '5px 12px',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                  background: isAwakening ? 'linear-gradient(135deg, #e11d48, #f59e0b)' : 'transparent',
                  color: '#ffffff',
                }}
              >
                <Film size={12} />
                完整觉醒大片
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setMuted((prev) => !prev);
                setNeedsUnmuteTap(false);
              }}
              title={muted ? '开启原声' : '静音'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 34,
                height: 34,
                borderRadius: '50%',
                border: '1px solid rgba(255, 255, 255, 0.28)',
                background: 'rgba(15, 23, 42, 0.65)',
                color: '#f8fafc',
                cursor: 'pointer',
              }}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>

            <button
              type="button"
              onClick={() => handleReplay()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '7px 12px',
                borderRadius: 999,
                border: '1px solid rgba(253, 224, 71, 0.45)',
                background: 'rgba(15, 23, 42, 0.65)',
                color: '#fef08a',
                fontSize: 12.5,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <RotateCcw size={14} />
              重播
            </button>

            <button
              type="button"
              onClick={triggerClose}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '7px 14px',
                borderRadius: 999,
                border: '1px solid rgba(255, 255, 255, 0.35)',
                background: 'rgba(255, 255, 255, 0.16)',
                color: '#ffffff',
                fontSize: 12.5,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <span>{mode === 'daily' && autoCloseDaily ? '跳过' : '进入大厅'}</span>
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Bottom Bilingual Coronation Plaque (glides in during finale so video stays unobstructed!) */}
        {showVideoPlaque && (
          <div
            style={{
              position: 'absolute',
              left: 16,
              right: 16,
              bottom: 'max(22px, env(safe-area-inset-bottom))',
              display: 'flex',
              justifyContent: 'center',
              zIndex: 25,
              animation: 'saintVideoPlaqueUp 0.65s cubic-bezier(0.22, 1, 0.36, 1) forwards',
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: isAwakening ? 640 : 480,
                padding: isAwakening ? '14px 22px' : '10px 20px',
                borderRadius: 20,
                background: 'rgba(15, 23, 42, 0.72)',
                backdropFilter: 'blur(12px)',
                border: '1.5px solid rgba(253, 224, 71, 0.52)',
                boxShadow: `0 14px 36px rgba(0, 0, 0, 0.55), 0 0 24px ${preset.glowColor}`,
                textAlign: 'center',
                color: '#fff',
              }}
            >
              <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '0.16em', color: '#fde047' }}>
                第 {palaceNo} 宫 · {palace.nameEl}
              </div>
              <div
                style={{
                  fontSize: isAwakening ? 'clamp(22px, 3.5vw, 28px)' : 'clamp(19px, 3vw, 24px)',
                  fontWeight: 900,
                  background: 'linear-gradient(180deg, #ffffff 0%, #fef08a 60%, #f59e0b 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  marginTop: 2,
                }}
              >
                {palace.saintTitle || palace.name}
              </div>

              {isAwakening && (
                <>
                  <div style={{ fontSize: 13, color: '#f1f5f9', fontWeight: 700, marginTop: 4 }}>
                    {preset.signaturePhraseZh}
                  </div>
                  {isPreview ? (
                    <div
                      style={{
                        marginTop: 10,
                        padding: '8px 12px',
                        borderRadius: 12,
                        background: 'rgba(159, 18, 57, 0.38)',
                        border: '1px solid rgba(251, 113, 133, 0.55)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          fontSize: 12,
                          fontWeight: 800,
                          color: '#fecdd3',
                        }}
                      >
                        <Lock size={13} color="#fda4af" />
                        <span>
                          抢先预告封印 · 当前 {score.toLocaleString()} XP，距正式觉醒还差{' '}
                          <strong style={{ color: '#fde047' }}>{xpRemaining.toLocaleString()} XP</strong>
                        </span>
                      </div>
                      <div style={{ height: 5, borderRadius: 999, background: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
                        <div
                          style={{
                            height: '100%',
                            width: `${progressToUnlockPct}%`,
                            background: 'linear-gradient(90deg, #f43f5e, #f59e0b, #fde047)',
                            borderRadius: 999,
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div
                      style={{
                        marginTop: 8,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '5px 12px',
                        borderRadius: 999,
                        background: isPromotion ? 'rgba(225, 29, 72, 0.34)' : 'rgba(245, 158, 11, 0.22)',
                        border: isPromotion
                          ? '1px solid rgba(253, 224, 71, 0.78)'
                          : '1px solid rgba(253, 224, 71, 0.48)',
                        fontSize: 12,
                        fontWeight: 800,
                        color: '#fef08a',
                      }}
                    >
                      <Flame size={13} color="#fb923c" />
                      <span>
                        {isPromotion
                          ? `恭喜晋升第 ${palaceNo} 宫！专属开屏视频与荣誉信纸已解锁 · ${score.toLocaleString()} XP`
                          : `黄金圣衣已觉醒 · ${score.toLocaleString()} XP${streak > 0 ? ` · 连续满分第 ${streak} 天` : ''}`}
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Hairline Golden Playback Progress Bar */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 3,
            background: 'rgba(255, 255, 255, 0.14)',
            zIndex: 30,
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${videoProgress}%`,
              background: 'linear-gradient(90deg, #f43f5e, #f59e0b, #fde047)',
              transition: 'width 180ms linear',
            }}
          />
        </div>
      </div>
    );
  }

  const showLetterbox = isAwakening && (awakenAct === 'act1_constellation' || awakenAct === 'act2_charge');
  const showWheel = !isAwakening || awakenAct !== 'act1_constellation';
  const showSilhouette = isAwakening && awakenAct === 'act2_charge';
  const showFullPortrait =
    (!isAwakening && (dailyAct === 'd2_flash' || dailyAct === 'd3_hold')) ||
    (isAwakening && (awakenAct === 'act3_reveal' || awakenAct === 'act4_hold'));
  const isClimaxFlash =
    (!isAwakening && dailyAct === 'd2_flash') || (isAwakening && awakenAct === 'act3_reveal');
  const isHolding = (!isAwakening && dailyAct === 'd3_hold') || (isAwakening && awakenAct === 'act4_hold');
  const shakePx = Math.max(3, Math.round((preset.camera?.shakeIntensity || 0.35) * 14));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${palace.name} 开屏动画`}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        overflow: 'hidden',
        background: '#030614',
        opacity: closing ? 0 : 1,
        transition: 'opacity 320ms ease',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      <style>{`
        @keyframes saintCameraShake {
          0%, 100% { transform: translate(0, 0); }
          15% { transform: translate(-${shakePx}px, ${Math.round(shakePx * 0.6)}px); }
          30% { transform: translate(${shakePx}px, -${Math.round(shakePx * 0.7)}px); }
          45% { transform: translate(-${Math.round(shakePx * 0.7)}px, -${Math.round(shakePx * 0.4)}px); }
          60% { transform: translate(${Math.round(shakePx * 0.6)}px, ${Math.round(shakePx * 0.5)}px); }
          75% { transform: translate(-${Math.round(shakePx * 0.3)}px, ${Math.round(shakePx * 0.2)}px); }
        }
        @keyframes saintBgAwaken {
          0% { transform: scale(1.18); filter: brightness(0.45) saturate(1.1); }
          52% { transform: scale(1.09); filter: brightness(0.72) saturate(1.2); }
          65% { transform: scale(1.02); filter: brightness(1.15) saturate(1.25); }
          100% { transform: scale(1.0); filter: brightness(0.95) saturate(1.1); }
        }
        @keyframes saintBgDaily {
          0% { transform: scale(1.12); filter: brightness(0.65); }
          35% { transform: scale(1.02); filter: brightness(1.1); }
          100% { transform: scale(1.0); filter: brightness(0.95); }
        }
        @keyframes saintWheel3DCharge {
          0% { transform: translate(-50%, -50%) perspective(900px) rotateX(62deg) rotateZ(${targetWheelDeg - 190}deg) scale(0.55); opacity: 0; }
          35% { opacity: 0.96; }
          100% { transform: translate(-50%, -50%) perspective(900px) rotateX(48deg) rotateZ(${targetWheelDeg - 20}deg) scale(1.06); opacity: 0.95; }
        }
        @keyframes saintWheelSnapFlat {
          0% { transform: translate(-50%, -50%) perspective(900px) rotateX(48deg) rotateZ(${targetWheelDeg - 20}deg) scale(1.06); opacity: 1; }
          100% { transform: translate(-50%, -50%) perspective(900px) rotateX(0deg) rotateZ(${targetWheelDeg}deg) scale(1); opacity: 0.82; }
        }
        @keyframes saintWheelDailySpin {
          0% { transform: translate(-50%, -50%) rotate(${targetWheelDeg - 135}deg) scale(0.78); opacity: 0; }
          35% { opacity: 0.92; }
          100% { transform: translate(-50%, -50%) rotate(${targetWheelDeg}deg) scale(1); opacity: 0.75; }
        }
        @keyframes saintWheelSlowOrbit {
          0% { transform: translate(-50%, -50%) rotate(${targetWheelDeg}deg) scale(1); }
          50% { transform: translate(-50%, -50%) rotate(${targetWheelDeg + 4}deg) scale(1.025); }
          100% { transform: translate(-50%, -50%) rotate(${targetWheelDeg}deg) scale(1); }
        }
        @keyframes saintSilhouettePulse {
          0% { opacity: 0; transform: scale(0.86) translateY(20px); filter: brightness(0) drop-shadow(0 0 18px #fde047); }
          50% { opacity: 0.92; transform: scale(0.97) translateY(4px); filter: brightness(0) drop-shadow(0 0 38px #f59e0b) drop-shadow(0 0 60px ${preset.primaryColor}); }
          100% { opacity: 1; transform: scale(1.03) translateY(-2px); filter: brightness(0) drop-shadow(0 0 54px #fef08a) drop-shadow(0 0 84px ${preset.primaryColor}); }
        }
        @keyframes saintPortraitExplodeIn {
          0% { opacity: 0.35; transform: scale(1.16) translateY(14px); filter: brightness(2.5) contrast(1.25) drop-shadow(0 0 60px #fef08a); }
          45% { opacity: 1; transform: scale(0.99) translateY(-4px); filter: brightness(1.18) drop-shadow(0 0 32px ${preset.glowColor}); }
          100% { opacity: 1; transform: scale(1) translateY(0px); filter: brightness(1.05) drop-shadow(0 18px 34px rgba(0,0,0,0.62)) drop-shadow(0 0 24px ${preset.glowColor}); }
        }
        @keyframes saintPortraitHover {
          0%, 100% { transform: translateY(0px) scale(1); }
          50% { transform: translateY(-9px) scale(1.015); }
        }
        @keyframes saintRingWave {
          0% { transform: translate(-50%, -50%) scale(0.18); opacity: 1; }
          100% { transform: translate(-50%, -50%) scale(2.4); opacity: 0; }
        }
        @keyframes saintBigFlash {
          0% { opacity: 0.96; }
          100% { opacity: 0; }
        }
        @keyframes saintAct1Banner {
          0% { opacity: 0; letter-spacing: 0.36em; transform: scale(0.94); }
          25% { opacity: 1; letter-spacing: 0.22em; transform: scale(1); }
          80% { opacity: 1; }
          100% { opacity: 0; letter-spacing: 0.18em; transform: scale(1.04); }
        }
        @keyframes saintPlaqueReveal {
          0% { opacity: 0; transform: translateY(28px) scale(0.96); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes saintShimmerSweep {
          0% { transform: translateX(-140%) skewX(-24deg); }
          100% { transform: translateX(240%) skewX(-24deg); }
        }
      `}</style>

      {/* Main Camera Stage (shakes on awakening impact!) */}
      <div
        key={`stage-${runKey}-${mode}`}
        style={{
          position: 'absolute',
          inset: 0,
          animation: isClimaxFlash ? 'saintCameraShake 0.48s ease-out' : 'none',
        }}
      >
        {/* Layer 1: Cosmos Background */}
        <img
          src={SAINT_SPLASH_COMMON_ASSETS.cosmosBg}
          alt=""
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center bottom',
            animation: isAwakening
              ? 'saintBgAwaken 4.8s cubic-bezier(0.22, 1, 0.36, 1) forwards'
              : 'saintBgDaily 2.6s cubic-bezier(0.22, 1, 0.36, 1) forwards',
          }}
        />

        {/* Atmospheric Vignette */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: isAwakening && awakenAct === 'act1_constellation'
              ? 'radial-gradient(circle at 50% 44%, rgba(6, 12, 36, 0.42) 0%, rgba(2, 6, 23, 0.88) 78%)'
              : 'radial-gradient(circle at 50% 42%, rgba(15, 23, 42, 0.05) 0%, rgba(4, 8, 26, 0.48) 64%, rgba(2, 6, 23, 0.84) 100%)',
            transition: 'background 500ms ease',
            pointerEvents: 'none',
          }}
        />

        {/* Layer 2: Descending Golden Light Pillar (Daily + Awakening Act 2/3) */}
        {(showWheel || !isAwakening) && (
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: '50%',
              transform: 'translateX(-50%)',
              width: isClimaxFlash ? 'min(540px, 82vw)' : 'min(360px, 60vw)',
              height: '100%',
              background: `linear-gradient(180deg, rgba(254, 240, 138, ${isClimaxFlash ? 0.85 : 0.42}) 0%, ${preset.glowColor} 45%, rgba(245, 158, 11, 0.14) 78%, transparent 100%)`,
              filter: 'blur(28px)',
              transition: 'width 400ms ease, opacity 500ms ease',
              pointerEvents: 'none',
            }}
          />
        )}

        {/* Layer 3: Zodiac Golden Wheel SVG (3D tilted in Awakening Act 2, snapping flat in Act 3!) */}
        {showWheel && (
          <img
            src={SAINT_SPLASH_COMMON_ASSETS.zodiacWheelSvg}
            alt=""
            style={{
              position: 'absolute',
              top: '43%',
              left: '50%',
              width: 'min(640px, 88vmin)',
              height: 'min(640px, 88vmin)',
              objectFit: 'contain',
              pointerEvents: 'none',
              filter: `drop-shadow(0 0 ${isClimaxFlash ? 36 : 20}px rgba(250, 204, 21, 0.78))`,
              animation: isAwakening
                ? awakenAct === 'act2_charge'
                  ? 'saintWheel3DCharge 1.2s cubic-bezier(0.22, 1, 0.36, 1) forwards'
                  : awakenAct === 'act3_reveal'
                    ? 'saintWheelSnapFlat 0.75s cubic-bezier(0.16, 1, 0.3, 1) forwards'
                    : 'saintWheelSlowOrbit 6s ease-in-out infinite'
                : dailyAct === 'd3_hold'
                  ? 'saintWheelSlowOrbit 6s ease-in-out infinite'
                  : 'saintWheelDailySpin 1.1s cubic-bezier(0.16, 1, 0.3, 1) forwards',
            }}
          />
        )}

        {/* Dual Shockwave Rings on Climax Reveal */}
        {isClimaxFlash && (
          <>
            <div
              style={{
                position: 'absolute',
                top: '43%',
                left: '50%',
                width: 'min(360px, 56vmin)',
                height: 'min(360px, 56vmin)',
                borderRadius: '50%',
                border: '4px solid rgba(254, 240, 138, 0.95)',
                boxShadow: `0 0 48px ${preset.glowColor}, inset 0 0 40px rgba(254, 240, 138, 0.75)`,
                animation: 'saintRingWave 1.05s cubic-bezier(0.16, 1, 0.3, 1) forwards',
                pointerEvents: 'none',
              }}
            />
            <div
              style={{
                position: 'absolute',
                top: '43%',
                left: '50%',
                width: 'min(260px, 40vmin)',
                height: 'min(260px, 40vmin)',
                borderRadius: '50%',
                border: `3px solid ${preset.primaryColor}`,
                boxShadow: `0 0 36px ${preset.primaryColor}`,
                animation: 'saintRingWave 1.3s 0.12s cubic-bezier(0.16, 1, 0.3, 1) forwards',
                pointerEvents: 'none',
              }}
            />
          </>
        )}

        {/* Layer 4: 60fps Canvas Director (Constellation + Vortex + Petals + Rays) */}
        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
          }}
        />

        {/* AWAKENING ACT 1: Epic Greek Prologue Title over Live Constellation */}
        {isAwakening && awakenAct === 'act1_constellation' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'flex-end',
              paddingBottom: '15vh',
              pointerEvents: 'none',
              animation: 'saintAct1Banner 1.35s ease-out forwards',
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 800, color: '#fde047', letterSpacing: '0.28em' }}>
              {palace.nameEl}
            </div>
            <div
              style={{
                fontSize: 'clamp(24px, 4.4vw, 38px)',
                fontWeight: 900,
                color: '#ffffff',
                textShadow: '0 0 24px rgba(253, 224, 71, 0.85)',
                marginTop: 6,
              }}
            >
              燃烧吧 · 黄金小宇宙！
            </div>
          </div>
        )}

        {/* Layer 5: Gold Saint Portrait (Act 2 Burning Silhouette -> Act 3/Daily True Reveal) */}
        {(showSilhouette || showFullPortrait) && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: isAwakening ? '46px 12px 156px' : '50px 12px 136px',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                animation: showSilhouette
                  ? 'saintSilhouettePulse 1.18s ease-in forwards'
                  : isHolding
                    ? 'saintPortraitHover 4.2s ease-in-out infinite'
                    : 'saintPortraitExplodeIn 0.85s cubic-bezier(0.22, 1, 0.36, 1) forwards',
              }}
            >
              {/* Radiant Cosmo Halo */}
              <div
                style={{
                  position: 'absolute',
                  width: 'min(420px, 66vmin)',
                  height: 'min(420px, 66vmin)',
                  borderRadius: '50%',
                  background: `radial-gradient(circle, rgba(254, 240, 138, 0.56) 0%, ${preset.glowColor} 40%, transparent 72%)`,
                  filter: 'blur(26px)',
                  zIndex: 0,
                }}
              />
              <img
                src={preset.portraitUrl}
                alt={palace.saintTitle || palace.name}
                style={{
                  position: 'relative',
                  zIndex: 1,
                  maxHeight: isAwakening ? 'min(74vh, 660px)' : 'min(70vh, 610px)',
                  maxWidth: 'min(90vw, 560px)',
                  width: 'auto',
                  height: 'auto',
                  objectFit: 'contain',
                  borderRadius: preset.hasDedicatedPortrait ? 0 : '50%',
                  border: preset.hasDedicatedPortrait ? 'none' : '4px solid #fbbf24',
                }}
              />
            </div>
          </div>
        )}

        {/* Awakening Act 2 Charging Subtitle */}
        {showSilhouette && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: '13vh',
              textAlign: 'center',
              pointerEvents: 'none',
              color: '#fef08a',
              fontSize: 'clamp(16px, 2.5vw, 22px)',
              fontWeight: 900,
              letterSpacing: '0.24em',
              textShadow: `0 0 22px ${preset.primaryColor}, 0 0 12px #f59e0b`,
            }}
          >
            第 {palaceNo} 宫 · 圣衣共鸣中…
          </div>
        )}

        {/* Full-Screen Climax Impact White-Gold Flash */}
        {isClimaxFlash && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: `radial-gradient(circle at 50% 42%, rgba(255, 255, 255, 0.92) 0%, ${preset.camera.flashColor} 45%, transparent 82%)`,
              animation: 'saintBigFlash 0.78s ease-out forwards',
              pointerEvents: 'none',
            }}
          />
        )}
      </div>

      {/* Cinema Letterbox Bars (Act 1 & Act 2 only — blasts open on Act 3 Reveal!) */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: showLetterbox ? '9vh' : '0vh',
          background: '#000',
          transition: 'height 420ms cubic-bezier(0.22, 1, 0.36, 1)',
          zIndex: 15,
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: showLetterbox ? '9vh' : '0vh',
          background: '#000',
          transition: 'height 420ms cubic-bezier(0.22, 1, 0.36, 1)',
          zIndex: 15,
          pointerEvents: 'none',
        }}
      />

      {/* Top Controls Bar */}
      <div
        style={{
          position: 'absolute',
          top: 'max(14px, env(safe-area-inset-top))',
          left: 16,
          right: 16,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          zIndex: 25,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '7px 14px',
            borderRadius: 999,
            background: 'rgba(15, 23, 42, 0.62)',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(253, 224, 71, 0.4)',
            color: '#fef08a',
            fontSize: 12.5,
            fontWeight: 800,
          }}
        >
          <Sparkles size={14} color="#fde047" />
          <span>
            第 {palaceNo} 宫 · {isAwakening ? '四幕觉醒大片 (4.8s)' : '每日疾速开屏 (2.6s)'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div
            style={{
              display: 'inline-flex',
              padding: 3,
              borderRadius: 999,
              background: 'rgba(15, 23, 42, 0.68)',
              backdropFilter: 'blur(10px)',
              border: '1px solid rgba(255, 255, 255, 0.24)',
            }}
          >
            <button
              type="button"
              onClick={() => handleReplay('daily')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                border: 'none',
                borderRadius: 999,
                padding: '5px 12px',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
                background: !isAwakening ? 'linear-gradient(135deg, #f59e0b, #fde047)' : 'transparent',
                color: !isAwakening ? '#451a03' : '#e2e8f0',
              }}
            >
              <Zap size={12} />
              日常开屏 2.6s
            </button>
            <button
              type="button"
              onClick={() => handleReplay('awakening')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                border: 'none',
                borderRadius: 999,
                padding: '5px 12px',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
                background: isAwakening ? 'linear-gradient(135deg, #e11d48, #f59e0b)' : 'transparent',
                color: '#ffffff',
              }}
            >
              <Film size={12} />
              四幕觉醒大片 4.8s
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMuted((prev) => !prev)}
            title={muted ? '开启音效' : '静音'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 34,
              height: 34,
              borderRadius: '50%',
              border: '1px solid rgba(255, 255, 255, 0.28)',
              background: 'rgba(15, 23, 42, 0.65)',
              color: '#f8fafc',
              cursor: 'pointer',
            }}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>

          <button
            type="button"
            onClick={() => handleReplay()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '7px 12px',
              borderRadius: 999,
              border: '1px solid rgba(253, 224, 71, 0.45)',
              background: 'rgba(15, 23, 42, 0.65)',
              color: '#fef08a',
              fontSize: 12.5,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={14} />
            重播
          </button>

          <button
            type="button"
            onClick={triggerClose}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '7px 14px',
              borderRadius: 999,
              border: '1px solid rgba(255, 255, 255, 0.35)',
              background: 'rgba(255, 255, 255, 0.16)',
              color: '#ffffff',
              fontSize: 12.5,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            <span>{mode === 'daily' && autoCloseDaily ? '跳过' : '进入大厅'}</span>
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Bottom Title Plaque — Compact Sleek Banner for Daily vs Grand Coronation Plaque for Awakening */}
      {showFullPortrait && (
        <div
          key={`plaque-${runKey}-${mode}`}
          style={{
            position: 'absolute',
            left: 16,
            right: 16,
            bottom: 'max(20px, env(safe-area-inset-bottom))',
            display: 'flex',
            justifyContent: 'center',
            zIndex: 25,
            animation: 'saintPlaqueReveal 0.72s cubic-bezier(0.22, 1, 0.36, 1) forwards',
          }}
        >
          {!isAwakening ? (
            /* Daily Mode: Sleek minimal cinematic subtitle bar */
            <div
              style={{
                width: '100%',
                maxWidth: 520,
                padding: '12px 22px',
                borderRadius: 18,
                background: 'linear-gradient(90deg, rgba(15, 23, 42, 0.25) 0%, rgba(15, 23, 42, 0.78) 22%, rgba(15, 23, 42, 0.78) 78%, rgba(15, 23, 42, 0.25) 100%)',
                borderTop: '1px solid rgba(253, 224, 71, 0.6)',
                borderBottom: '1px solid rgba(253, 224, 71, 0.35)',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '0.18em', color: '#fde047' }}>
                第 {palaceNo} 宫 · {palace.nameEl}
              </div>
              <div
                style={{
                  fontSize: 'clamp(20px, 3.2vw, 26px)',
                  fontWeight: 900,
                  color: '#ffffff',
                  textShadow: `0 0 18px ${preset.glowColor}`,
                  marginTop: 2,
                }}
              >
                {palace.saintTitle || palace.name}
              </div>
            </div>
          ) : (
            /* Awakening Cinema Mode: Full Coronation Plaque with Shimmer & Seal */
            <div
              style={{
                position: 'relative',
                overflow: 'hidden',
                width: '100%',
                maxWidth: 660,
                padding: '16px 24px',
                borderRadius: 22,
                background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.84) 0%, rgba(30, 27, 75, 0.78) 100%)',
                backdropFilter: 'blur(14px)',
                border: '1.5px solid rgba(253, 224, 71, 0.58)',
                boxShadow: `0 18px 46px rgba(0, 0, 0, 0.6), 0 0 32px ${preset.glowColor}`,
                textAlign: 'center',
                color: '#fff',
              }}
            >
              {/* Shimmer sweep */}
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  width: '32%',
                  background: 'linear-gradient(90deg, transparent, rgba(254, 240, 138, 0.22), transparent)',
                  animation: 'saintShimmerSweep 2.4s 0.3s ease-in-out infinite',
                  pointerEvents: 'none',
                }}
              />

              <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '0.16em', color: '#fde047', marginBottom: 4 }}>
                第 {palaceNo} 宫 · {palace.nameEl}
              </div>
              <div
                style={{
                  fontSize: 'clamp(24px, 3.8vw, 32px)',
                  fontWeight: 900,
                  background: 'linear-gradient(180deg, #ffffff 0%, #fef08a 55%, #f59e0b 100%)',
                  WebkitBackgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  lineHeight: 1.2,
                }}
              >
                {palace.saintTitle || palace.name}
              </div>
              <div style={{ fontSize: 13.5, color: '#f1f5f9', fontWeight: 700, marginTop: 6 }}>
                {preset.signaturePhraseZh}
              </div>

              {isPreview ? (
                <div
                  style={{
                    marginTop: 12,
                    padding: '9px 14px',
                    borderRadius: 14,
                    background: 'rgba(159, 18, 57, 0.36)',
                    border: '1px solid rgba(251, 113, 133, 0.58)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      fontSize: 12.5,
                      fontWeight: 800,
                      color: '#fecdd3',
                    }}
                  >
                    <Lock size={14} color="#fda4af" />
                    <span>
                      抢先预告封印 · 当前 {score.toLocaleString()} XP，距正式觉醒还差{' '}
                      <strong style={{ color: '#fde047' }}>{xpRemaining.toLocaleString()} XP</strong>（{palace.minPoints.toLocaleString()} XP 解锁每日开屏）
                    </span>
                  </div>
                  <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.16)', overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${progressToUnlockPct}%`,
                        background: 'linear-gradient(90deg, #f43f5e, #f59e0b, #fde047)',
                        borderRadius: 999,
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    marginTop: 10,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 14px',
                    borderRadius: 999,
                    background: 'rgba(245, 158, 11, 0.22)',
                    border: '1px solid rgba(253, 224, 71, 0.48)',
                    fontSize: 12.5,
                    fontWeight: 800,
                    color: '#fef08a',
                  }}
                >
                  <Flame size={14} color="#fb923c" />
                  <span>
                    黄金圣衣已觉醒 · {score.toLocaleString()} XP
                    {streak > 0 ? ` · 连续满分第 ${streak} 天` : ''}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default GoldSaintSplashOverlay;
