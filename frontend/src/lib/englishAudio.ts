import { setExternalMediaActive } from './lockScreenTimerBar';
import { speakTextbookWord } from './textbookService';

/** 英语发音：有事先录好的就放录音，没有或放不出来就用设备自带朗读 */
const BASE = 'https://firebasestorage.googleapis.com/v0/b/leon-greek-coach.firebasestorage.app/o/';
let index: Record<string, string> = {};
let player: HTMLAudioElement | null = null;
let playToken = 0;

export async function loadEnglishAudioIndex(): Promise<void> {
  try {
    const r = await fetch('/question_banks/english_core_audio.json', { cache: 'no-cache' });
    if (r.ok) index = await r.json();
  } catch {
    // 取不到就用设备朗读
  }
}

export function playEnglish(text: string, opts?: { auto?: boolean }): void {
  const file = index[text];
  const auto = Boolean(opts?.auto);
  if (!file) {
    if (!auto) setExternalMediaActive('english_audio', false);
    speakTextbookWord(text, true);
    return;
  }
  if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  const token = ++playToken;
  // 先停掉锁屏静音保活，避免在 iPad 上与英语录音互相打断
  setExternalMediaActive('english_audio', true);
  // 一直用同一个播放器，iPad 上才不会叠着放
  if (!player) {
    player = new Audio();
    (player as any).playsInline = true;
    player.setAttribute('playsinline', 'true');
  }
  const release = () => {
    if (token === playToken) setExternalMediaActive('english_audio', false);
  };
  player.onended = release;
  player.onerror = release;
  player.onpause = release;
  player.src = `${BASE}${encodeURIComponent(`history/english_core/v1/${file}`)}?alt=media`;
  try {
    const p = player.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        release();
        // iPad 首次自动播放受浏览器限制时静默跳过，不报错，按钮保持可点
        if (auto && err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) return;
        speakTextbookWord(text, true);
      });
    }
  } catch {
    release();
    if (!auto) speakTextbookWord(text, true);
  }
}
