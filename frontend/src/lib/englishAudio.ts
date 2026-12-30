import { speakTextbookWord } from './textbookService';

/** 英语发音：有事先录好的就放录音，没有或放不出来就用设备自带朗读 */
const BASE = 'https://firebasestorage.googleapis.com/v0/b/leon-greek-coach.firebasestorage.app/o/';
let index: Record<string, string> = {};
let player: HTMLAudioElement | null = null;

export async function loadEnglishAudioIndex(): Promise<void> {
  try {
    const r = await fetch('/question_banks/english_core_audio.json', { cache: 'no-cache' });
    if (r.ok) index = await r.json();
  } catch {
    // 取不到就用设备朗读
  }
}

export function playEnglish(text: string): void {
  const file = index[text];
  if (!file) return speakTextbookWord(text, true);
  if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  // 一直用同一个播放器，iPad 上才不会叠着放
  player = player || new Audio();
  player.src = `${BASE}${encodeURIComponent(`history/english_core/v1/${file}`)}?alt=media`;
  player.play().catch(() => speakTextbookWord(text, true));
}
