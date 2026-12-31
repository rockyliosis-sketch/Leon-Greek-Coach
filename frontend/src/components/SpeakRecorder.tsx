import React, { useEffect, useRef, useState } from 'react';
import { stopEnglish } from '../lib/englishAudio';
import { setExternalMediaActive } from '../lib/lockScreenTimerBar';

/** 跟读录音：只在这台设备上放给他自己听，不上传、不保存。真的出过声才算录好 */
const MIN_MS = 1200;
const MIN_PEAK = 0.04;

export const SpeakRecorder: React.FC<{ onReady: () => void; onUnavailable: () => void }> = ({ onReady, onUnavailable }) => {
  const [state, setState] = useState<'idle' | 'rec' | 'ready'>('idle');
  const [warn, setWarn] = useState('');
  const [url, setUrl] = useState('');
  const stopRef = useRef<(() => void) | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      stopRef.current?.();
      setExternalMediaActive('speak_recorder', false);
    };
  }, []);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const start = async () => {
    setWarn('');
    stopEnglish();
    setExternalMediaActive('speak_recorder', true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      void ctx.resume();
      const meter = ctx.createAnalyser();
      ctx.createMediaStreamSource(stream).connect(meter);
      const buf = new Float32Array(meter.fftSize);
      let peak = 0;
      const timer = window.setInterval(() => {
        meter.getFloatTimeDomainData(buf);
        for (const v of buf) peak = Math.max(peak, Math.abs(v));
      }, 60);
      const rec = new MediaRecorder(stream);
      const parts: Blob[] = [];
      const from = Date.now();
      rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      rec.onstop = () => {
        window.clearInterval(timer);
        window.clearTimeout(limit);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
        stopRef.current = null;
        setExternalMediaActive('speak_recorder', false);
        if (!aliveRef.current) return;
        if (Date.now() - from < MIN_MS || peak < MIN_PEAK) {
          setState('idle');
          setWarn('没录到完整的一句，靠近一点，大声再说一遍。');
          return;
        }
        setUrl(URL.createObjectURL(new Blob(parts, { type: rec.mimeType })));
        setState('ready');
        onReady();
      };
      const limit = window.setTimeout(() => stopRef.current?.(), 15000);
      stopRef.current = () => { if (rec.state !== 'inactive') rec.stop(); };
      rec.start();
      if (!aliveRef.current) return stopRef.current();
      setState('rec');
    } catch {
      setExternalMediaActive('speak_recorder', false);
      // 没给麦克风权限或设备不支持：改成听写，不卡人
      onUnavailable();
    }
  };

  const btn: React.CSSProperties = { padding: '12px 20px', minHeight: 48, borderRadius: 12, border: '2px solid #be185d', background: state === 'rec' ? '#be185d' : '#fff', color: state === 'rec' ? '#fff' : '#be185d', fontWeight: 800, fontSize: 16, cursor: 'pointer' };
  return (
    <div data-speak={state}>
      <button type="button" style={btn} onClick={() => (state === 'rec' ? stopRef.current?.() : void start())}>
        {state === 'rec' ? '说完了，停止' : state === 'ready' ? '再录一遍' : '开始录音'}
      </button>
      {warn && <div role="alert" style={{ color: '#b91c1c', fontSize: 14, fontWeight: 700, marginTop: 8 }}>{warn}</div>}
      {state === 'ready' && <audio controls src={url} style={{ display: 'block', marginTop: 10, width: '100%' }} />}
    </div>
  );
};
