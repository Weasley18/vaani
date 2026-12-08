import { useEffect, useRef } from 'react';
import { recorder } from '@/recording/use-recorder';

const BAR_WIDTH = 3;
const BAR_STEP = 5;
/** 60 ms of audio per bar. */
const LEVELS_PER_BAR = 3;

interface WaveformProps {
  running: boolean;
  speaking: boolean;
}

/** The last few seconds of microphone input, newest on the right. Coloured while speech is detected. */
export function Waveform({ running, speaking }: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const context = canvas.getContext('2d')!;
    let frame = 0;

    const draw = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      const scale = devicePixelRatio;
      if (canvas.width !== width * scale || canvas.height !== height * scale) {
        canvas.width = width * scale;
        canvas.height = height * scale;
      }
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, width, height);
      context.fillStyle = getComputedStyle(canvas).color;

      const { levels } = recorder;
      // Bars cover fixed groups of levels, so each keeps its height as it moves left.
      const pending = levels.count % LEVELS_PER_BAR;
      for (let bar = 0; bar * BAR_STEP < width; bar++) {
        let peak = 0;
        for (let i = 0; i < LEVELS_PER_BAR; i++) peak = Math.max(peak, levels.at(pending + bar * LEVELS_PER_BAR + i));
        // Loudness is perceived roughly logarithmically; the cube root is close and needs no floor.
        const barHeight = Math.max(2, Math.min(1, Math.cbrt(peak) * 1.25) * height);
        context.beginPath();
        context.roundRect(width - bar * BAR_STEP - BAR_WIDTH, (height - barHeight) / 2, BAR_WIDTH, barHeight, 1.5);
        context.fill();
      }
      if (running) frame = requestAnimationFrame(draw);
    };
    draw();

    const observer = new ResizeObserver(() => {
      if (!running) draw();
    });
    observer.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [running, speaking]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`h-10 w-full ${speaking ? 'text-blue' : 'text-pencil/55'}`}
    />
  );
}
