import { useEffect, useState } from 'react';
import { formatClock } from '@/lib/format';
import { recorder } from '@/recording/use-recorder';

/** Re-renders itself rather than the page: the recorder's length changes ten times a second. */
export function Elapsed() {
  const [seconds, setSeconds] = useState(() => Math.floor(recorder.elapsedMs / 1000));
  useEffect(() => {
    const timer = setInterval(() => setSeconds(Math.floor(recorder.elapsedMs / 1000)), 200);
    return () => clearInterval(timer);
  }, []);
  return <time>{formatClock(seconds * 1000)}</time>;
}
