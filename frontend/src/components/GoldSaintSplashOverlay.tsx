import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Sparkles, Volume2, VolumeX, X, Lock, Flame } from 'lucide-react';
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
  /** True when auto-triggered on page load so daily mode auto-dismisses cleanly */
  autoCloseDaily?: boolean;
  onClose: () => void;
}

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
  isStar: boolean;
  phase: number;
}

function playEpicGoldenChord(mode: SaintSplashMode): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.exponentialRampToValueAtTime(mode === 'awakening' ? 0.14 : 0.1, now + 0.18);
    master.gain.exponentialRampToValueAtTime(0.001, now + (mode === 'awakening' ? 2.6 : 1.7));
    master.connect(ctx.destination);

    // Heroic D-major / Lydian golden chord shimmer
    const freqs = mode === 'awakening' ? [146.83, 220.0, 293.66, 369.99, 440.0, 587.33] : [220.0, 293.66, 440.0, 587.33];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.04);
      g.gain.setValueAtTime(0.001, now + idx * 0.04);
      g.gain.exponentialRampToValueAtTime(0.28 / freqs.length, now + idx * 0.04 + 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, now + (mode === 'awakening' ? 2.4 : 1.55));
      osc.connect(g);
      g.connect(master);
      osc.start(now + idx * 0.04);
      osc.stop(now + (mode === 'awakening' ? 2.7 : 1.75));
    });

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 3000);
  } catch {
    // Ignore autoplay restriction or unsupported AudioContext
  }
}

export const GoldSaintSplashOverlay: React.FC<GoldSaintSplashOverlayProps> = ({
  palace,
  score,
  streak = 0,
  initialMode = 'awakening',
  isPreview = false,
  autoCloseDaily = false,
  onClose,
}) => {
  const preset: GoldSaintSplashPreset = getGoldSaintPreset(palace.id);
  const [mode, setMode] = useState<SaintSplashMode>(initialMode);
  const [runKey, setRunKey] = useState(0);
  const [closing, setClosing] = useState(false);
  const [muted, setMuted] = useState(false);
  const [stagePhase, setStagePhase] = useState<'enter' | 'burst' | 'hold'>('enter');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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
    if (nextMode) setMode(nextMode);
    setStagePhase('enter');
    setRunKey((k) => k + 1);
  };

  // Keyboard Escape support
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') triggerClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closing]);

  // Animation timeline choreography
  useEffect(() => {
    setStagePhase('enter');
    if (!muted) {
      playEpicGoldenChord(mode);
    }

    const burstMs = mode === 'daily' ? 420 : 720;
    const holdMs = mode === 'daily' ? 1150 : 1850;
    const tBurst = window.setTimeout(() => setStagePhase('burst'), burstMs);
    const tHold = window.setTimeout(() => setStagePhase('hold'), holdMs);

    let tAutoClose: number | undefined;
    if (mode === 'daily' && autoCloseDaily) {
      tAutoClose = window.setTimeout(() => {
        triggerClose();
      }, 2650);
    }

    return () => {
      window.clearTimeout(tBurst);
      window.clearTimeout(tHold);
      if (tAutoClose) window.clearTimeout(tAutoClose);
    };
  }, [mode, runKey, autoCloseDaily]);

  // 60fps Canvas particle engine (Rose petals + golden cosmo stardust)
  useEffect(() => {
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

    const total = mode === 'daily' ? preset.particleCountDaily : preset.particleCountAwaken;
    const palette = preset.particlePalette.length > 0 ? preset.particlePalette : ['#FDE047', '#F59E0B', '#FFFFFF'];

    const spawnParticle = (initialSpread: boolean): Particle => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const isStar = Math.random() < 0.56;
      const color = isStar
        ? Math.random() < 0.7
          ? '#FEF08A'
          : '#FFFFFF'
        : palette[Math.floor(Math.random() * palette.length)];

      if (preset.motionStyle === 'burst_out' && !initialSpread) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1.1 + Math.random() * 2.4;
        return {
          x: w * 0.5 + (Math.random() - 0.5) * 60,
          y: h * 0.45 + (Math.random() - 0.5) * 60,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: isStar ? 1.5 + Math.random() * 2.8 : 6 + Math.random() * 8,
          alpha: 0.45 + Math.random() * 0.55,
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.06,
          color,
          isStar,
          phase: Math.random() * Math.PI * 2,
        };
      }

      return {
        x: Math.random() * w,
        y: initialSpread ? Math.random() * h : Math.random() < 0.5 ? h + 20 : -20,
        vx: (Math.random() - 0.5) * (isStar ? 0.5 : 1.15),
        vy: isStar ? -(0.4 + Math.random() * 1.1) : 0.35 + Math.random() * 1.1,
        size: isStar ? 1.4 + Math.random() * 2.6 : 6.5 + Math.random() * 8.5,
        alpha: 0.35 + Math.random() * 0.65,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.045,
        color,
        isStar,
        phase: Math.random() * Math.PI * 2,
      };
    };

    const particles: Particle[] = Array.from({ length: total }, () => spawnParticle(true));
    let tick = 0;

    const drawPetal = (p: Particle) => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      const scaleY = 0.55 + Math.abs(Math.sin(tick * 0.03 + p.phase)) * 0.45;
      ctx.scale(1, scaleY);
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(0, -p.size);
      ctx.bezierCurveTo(p.size * 0.9, -p.size * 0.5, p.size * 0.85, p.size * 0.7, 0, p.size);
      ctx.bezierCurveTo(-p.size * 0.85, p.size * 0.7, -p.size * 0.9, -p.size * 0.5, 0, -p.size);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const drawStar = (p: Particle) => {
      const twinkle = 0.45 + 0.55 * Math.sin(tick * 0.07 + p.phase);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.globalAlpha = p.alpha * twinkle;
      ctx.fillStyle = p.color;
      ctx.shadowColor = '#FDE047';
      ctx.shadowBlur = 10;
      const r = p.size;
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.9);
      ctx.quadraticCurveTo(r * 0.25, -r * 0.25, r * 1.9, 0);
      ctx.quadraticCurveTo(r * 0.25, r * 0.25, 0, r * 1.9);
      ctx.quadraticCurveTo(-r * 0.25, r * 0.25, -r * 1.9, 0);
      ctx.quadraticCurveTo(-r * 0.25, -r * 0.25, 0, -r * 1.9);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const render = () => {
      tick += 1;
      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx + Math.sin(tick * 0.02 + p.phase) * (p.isStar ? 0.15 : 0.45);
        p.y += p.vy;
        p.rotation += p.vRot;

        if (p.x < -30 || p.x > w + 30 || p.y < -40 || p.y > h + 40) {
          particles[i] = spawnParticle(false);
        }

        if (p.isStar || preset.particleShape !== 'petal') {
          drawStar(p);
        } else {
          drawPetal(p);
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [mode, runKey, preset]);

  const isBurstOrHold = stagePhase === 'burst' || stagePhase === 'hold';
  const zoomStart = preset.camera?.zoomFrom || 1.09;
  const zoomEnd = preset.camera?.zoomTo || 1.0;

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
        background: '#04081a',
        opacity: closing ? 0 : 1,
        transition: 'opacity 320ms ease',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      <style>{`
        @keyframes saintBgKenBurns {
          0% { transform: scale(${zoomStart}); opacity: 0.45; }
          100% { transform: scale(${zoomEnd}); opacity: 1; }
        }
        @keyframes saintWheelSpinLock {
          0% { transform: translate(-50%, -50%) rotate(${targetWheelDeg - 140}deg) scale(0.76); opacity: 0; }
          30% { opacity: 0.92; }
          100% { transform: translate(-50%, -50%) rotate(${targetWheelDeg}deg) scale(1); opacity: 0.78; }
        }
        @keyframes saintWheelIdleBreath {
          0%, 100% { transform: translate(-50%, -50%) rotate(${targetWheelDeg}deg) scale(1); filter: drop-shadow(0 0 18px rgba(250, 204, 21, 0.55)); }
          50% { transform: translate(-50%, -50%) rotate(${targetWheelDeg + 2.5}deg) scale(1.02); filter: drop-shadow(0 0 30px rgba(253, 224, 71, 0.85)); }
        }
        @keyframes saintPillarDescend {
          0% { opacity: 0; transform: translateX(-50%) scaleY(0.15) scaleX(0.6); }
          35% { opacity: 0.92; transform: translateX(-50%) scaleY(1) scaleX(1.08); }
          100% { opacity: 0.34; transform: translateX(-50%) scaleY(1) scaleX(0.95); }
        }
        @keyframes saintShockwave {
          0% { transform: translate(-50%, -50%) scale(0.2); opacity: 0.95; }
          100% { transform: translate(-50%, -50%) scale(2.1); opacity: 0; }
        }
        @keyframes saintPortraitRise {
          0% { opacity: 0; transform: translateY(34px) scale(0.9); filter: brightness(1.85) drop-shadow(0 0 36px ${preset.glowColor}); }
          55% { opacity: 1; transform: translateY(-4px) scale(1.02); filter: brightness(1.18) drop-shadow(0 0 28px ${preset.glowColor}); }
          100% { opacity: 1; transform: translateY(0px) scale(1); filter: brightness(1.04) drop-shadow(0 0 22px ${preset.glowColor}); }
        }
        @keyframes saintPortraitFloat {
          0%, 100% { transform: translateY(0px) scale(1); }
          50% { transform: translateY(-8px) scale(1.012); }
        }
        @keyframes saintImpactFlash {
          0% { opacity: 0; }
          25% { opacity: 0.72; }
          100% { opacity: 0; }
        }
        @keyframes saintTitleGlide {
          0% { opacity: 0; transform: translateY(22px); }
          100% { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      {/* Layer 1: Sanctuary Cosmos Backdrop */}
      <img
        key={`bg-${runKey}-${mode}`}
        src={SAINT_SPLASH_COMMON_ASSETS.cosmosBg}
        alt=""
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          objectPosition: 'center bottom',
          animation: `saintBgKenBurns ${mode === 'daily' ? '2.6s' : '4.8s'} cubic-bezier(0.22, 1, 0.36, 1) forwards`,
        }}
      />

      {/* Cinematic Vignette */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(circle at 50% 42%, rgba(15, 23, 42, 0.08) 0%, rgba(4, 8, 26, 0.55) 62%, rgba(2, 6, 23, 0.86) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Layer 2: Golden Cosmic Light Pillar */}
      <div
        key={`pillar-${runKey}-${mode}`}
        style={{
          position: 'absolute',
          top: 0,
          left: '50%',
          width: 'min(420px, 68vw)',
          height: '100%',
          background: `linear-gradient(180deg, rgba(254, 240, 138, 0.75) 0%, ${preset.glowColor} 44%, rgba(245, 158, 11, 0.16) 76%, transparent 100%)`,
          filter: 'blur(26px)',
          transformOrigin: 'top center',
          animation: `saintPillarDescend ${mode === 'daily' ? '1.6s' : '2.4s'} ease-out forwards`,
          pointerEvents: 'none',
        }}
      />

      {/* Layer 3: Rotating Zodiac Golden Wheel SVG */}
      <img
        key={`wheel-${runKey}-${mode}`}
        src={SAINT_SPLASH_COMMON_ASSETS.zodiacWheelSvg}
        alt=""
        style={{
          position: 'absolute',
          top: '44%',
          left: '50%',
          width: 'min(580px, 84vmin)',
          height: 'min(580px, 84vmin)',
          objectFit: 'contain',
          pointerEvents: 'none',
          filter: 'drop-shadow(0 0 22px rgba(250, 204, 21, 0.65))',
          animation:
            stagePhase === 'hold'
              ? 'saintWheelIdleBreath 5.2s ease-in-out infinite'
              : `saintWheelSpinLock ${mode === 'daily' ? '1.15s' : '1.75s'} cubic-bezier(0.16, 1, 0.3, 1) forwards`,
        }}
      />

      {/* Layer 4: Radial Shockwave Burst on Saint Reveal */}
      {isBurstOrHold && (
        <div
          key={`wave-${runKey}-${mode}`}
          style={{
            position: 'absolute',
            top: '44%',
            left: '50%',
            width: 'min(360px, 56vmin)',
            height: 'min(360px, 56vmin)',
            borderRadius: '50%',
            border: '3px solid rgba(254, 240, 138, 0.92)',
            boxShadow: `0 0 42px ${preset.glowColor}, inset 0 0 36px rgba(254, 240, 138, 0.65)`,
            animation: 'saintShockwave 1.15s cubic-bezier(0.16, 1, 0.3, 1) forwards',
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Layer 5: 60fps Canvas Particles (Rose Petals + Golden Stardust) */}
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
        }}
      />

      {/* Layer 6: Heroic Gold Saint Transparent Portrait */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '64px 16px 170px',
          pointerEvents: 'none',
        }}
      >
        <div
          key={`portrait-wrap-${runKey}-${mode}`}
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: isBurstOrHold ? 1 : 0,
            animation: isBurstOrHold
              ? stagePhase === 'hold'
                ? 'saintPortraitFloat 4.2s ease-in-out infinite'
                : `saintPortraitRise ${mode === 'daily' ? '0.72s' : '1.05s'} cubic-bezier(0.22, 1, 0.36, 1) forwards`
              : 'none',
          }}
        >
          {/* Soft Backlight Aura Behind Saint */}
          <div
            style={{
              position: 'absolute',
              width: 'min(340px, 56vmin)',
              height: 'min(340px, 56vmin)',
              borderRadius: '50%',
              background: `radial-gradient(circle, rgba(254, 240, 138, 0.5) 0%, ${preset.glowColor} 42%, transparent 72%)`,
              filter: 'blur(24px)',
              zIndex: 0,
            }}
          />
          <img
            src={preset.portraitUrl}
            alt={palace.saintTitle || palace.name}
            style={{
              position: 'relative',
              zIndex: 1,
              maxHeight: 'min(62vh, 560px)',
              maxWidth: 'min(82vw, 480px)',
              width: 'auto',
              height: 'auto',
              objectFit: 'contain',
              borderRadius: preset.hasDedicatedPortrait ? 0 : '50%',
              border: preset.hasDedicatedPortrait ? 'none' : '4px solid #fbbf24',
              filter: `drop-shadow(0 16px 32px rgba(0, 0, 0, 0.55)) drop-shadow(0 0 18px ${preset.glowColor})`,
            }}
          />
        </div>
      </div>

      {/* Impact Flash Layer */}
      {stagePhase === 'burst' && (
        <div
          key={`flash-${runKey}-${mode}`}
          style={{
            position: 'absolute',
            inset: 0,
            background: `radial-gradient(circle at 50% 44%, ${preset.camera.flashColor} 0%, transparent 70%)`,
            animation: 'saintImpactFlash 0.85s ease-out forwards',
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Top Controls Bar */}
      <div
        style={{
          position: 'absolute',
          top: 'max(16px, env(safe-area-inset-top))',
          left: 16,
          right: 16,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          zIndex: 20,
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '7px 14px',
            borderRadius: 999,
            background: 'rgba(15, 23, 42, 0.58)',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(253, 224, 71, 0.38)',
            color: '#fef08a',
            fontSize: 12.5,
            fontWeight: 800,
            letterSpacing: '0.04em',
          }}
        >
          <Sparkles size={14} color="#fde047" />
          <span>
            黄金十二宫 · 第 {palaceNo} 宫 {isPreview ? '抢先预告大片' : mode === 'daily' ? '每日圣衣开屏' : '觉醒大片'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {/* Mode Switcher (Daily 2.6s vs Awakening 4.8s) */}
          <div
            style={{
              display: 'inline-flex',
              padding: 3,
              borderRadius: 999,
              background: 'rgba(15, 23, 42, 0.62)',
              backdropFilter: 'blur(10px)',
              border: '1px solid rgba(255, 255, 255, 0.22)',
            }}
          >
            {(['daily', 'awakening'] as SaintSplashMode[]).map((m) => {
              const active = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleReplay(m)}
                  style={{
                    border: 'none',
                    borderRadius: 999,
                    padding: '5px 12px',
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: 'pointer',
                    background: active ? 'linear-gradient(135deg, #f59e0b, #fde047)' : 'transparent',
                    color: active ? '#451a03' : '#e2e8f0',
                  }}
                >
                  {m === 'daily' ? '日常开屏 2.6s' : '觉醒大片 4.8s'}
                </button>
              );
            })}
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
              background: 'rgba(15, 23, 42, 0.62)',
              backdropFilter: 'blur(10px)',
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
              border: '1px solid rgba(253, 224, 71, 0.4)',
              background: 'rgba(15, 23, 42, 0.62)',
              backdropFilter: 'blur(10px)',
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
              background: 'rgba(255, 255, 255, 0.14)',
              backdropFilter: 'blur(10px)',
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

      {/* Bottom Bilingual Title & Awakening Seal Plaque */}
      <div
        key={`title-${runKey}-${mode}`}
        style={{
          position: 'absolute',
          left: 16,
          right: 16,
          bottom: 'max(22px, env(safe-area-inset-bottom))',
          display: 'flex',
          justifyContent: 'center',
          zIndex: 20,
          animation: 'saintTitleGlide 0.85s 0.45s cubic-bezier(0.22, 1, 0.36, 1) both',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 640,
            padding: '16px 22px',
            borderRadius: 22,
            background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.78) 0%, rgba(30, 27, 75, 0.72) 100%)',
            backdropFilter: 'blur(14px)',
            border: '1.5px solid rgba(253, 224, 71, 0.5)',
            boxShadow: `0 18px 46px rgba(0, 0, 0, 0.55), 0 0 28px ${preset.glowColor}`,
            textAlign: 'center',
            color: '#fff',
          }}
        >
          <div
            style={{
              fontSize: 12,
              fontWeight: 800,
              letterSpacing: '0.14em',
              color: '#fde047',
              textTransform: 'uppercase',
              marginBottom: 4,
            }}
          >
            第 {palaceNo} 宫 · {palace.nameEl}
          </div>
          <div
            style={{
              fontSize: 'clamp(22px, 3.6vw, 30px)',
              fontWeight: 900,
              background: 'linear-gradient(180deg, #ffffff 0%, #fef08a 58%, #f59e0b 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              lineHeight: 1.2,
            }}
          >
            {palace.saintTitle || palace.name}
          </div>
          <div style={{ fontSize: 13.5, color: '#e2e8f0', fontWeight: 700, marginTop: 6 }}>
            {preset.signaturePhraseZh}
          </div>

          {/* Preview Wax-Seal Countdown vs Unlocked Streak Banner */}
          {isPreview ? (
            <div
              style={{
                marginTop: 12,
                padding: '9px 14px',
                borderRadius: 14,
                background: 'rgba(159, 18, 57, 0.32)',
                border: '1px solid rgba(251, 113, 133, 0.55)',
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
                background: 'rgba(245, 158, 11, 0.2)',
                border: '1px solid rgba(253, 224, 71, 0.45)',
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
      </div>
    </div>
  );
};

export default GoldSaintSplashOverlay;
