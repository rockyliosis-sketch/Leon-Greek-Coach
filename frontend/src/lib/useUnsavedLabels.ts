import { useEffect, useState } from 'react';
import { unsavedLabels } from '../dbService';
import { subscribeOutbox } from './saveOutbox';

/** 平时几秒就存好，不打扰孩子；超过这么久还没存上才算「没存上」 */
const SHOW_AFTER_MS = 20_000;

/** 迟迟没存上云端的有哪几项（中文名）；都存好了就是空的 */
export function useUnsavedLabels(): string[] {
  const [labels, setLabels] = useState<string[]>([]);
  useEffect(() => {
    const check = () => {
      const next = unsavedLabels(SHOW_AFTER_MS);
      setLabels((prev) => (prev.join() === next.join() ? prev : next));
    };
    check();
    const timer = setInterval(check, 3000);
    const off = subscribeOutbox(check);
    return () => {
      clearInterval(timer);
      off();
    };
  }, []);
  return labels;
}
