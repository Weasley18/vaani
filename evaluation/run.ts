/**
 * Streams the dataset to Sarvam at speaking speed, through the same provider code the app uses, and
 * writes accuracy and latency to results/sarvam.json. Uses about 13 minutes of API credit.
 *
 *   pnpm evaluate
 */
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import type { LanguageCode, TranscriptionMode } from '../packages/shared/src/index.ts';
import { loadEnv } from '../apps/server/src/config/env.ts';
import { createSarvamProvider } from '../apps/server/src/transcription/providers/sarvam.ts';
import type { TranscriptionProvider } from '../apps/server/src/transcription/providers/types.ts';
import { score } from './score.ts';

const BYTES_PER_MS = 32;
const PARALLEL_STREAMS = 4;
const NOISE_SNR_DB = 10;
const CHUNK_SIZES_MS = [40, 100, 500];
const CHUNK_TEST_CLIPS = 3;

interface Clip {
  file: string;
  group: string;
  mode: TranscriptionMode;
  source: string;
  text: string;
}
interface Job extends Omit<Clip, 'source'> {
  pcm: Buffer;
  chunkMs: number;
  language: LanguageCode;
}

const folder = new URL('./dataset/', import.meta.url);
const silence = (ms: number) => Buffer.alloc(ms * BYTES_PER_MS);

async function loadPcm(file: string) {
  const wav = await readFile(new URL(`audio/${file}`, folder));
  return wav.subarray(wav.indexOf('data') + 8);
}

/** White noise from a fixed seed, so every run hears exactly the same thing. */
function addNoise(pcm: Buffer) {
  const samples = new Int16Array(pcm.length / 2).map((_, i) => pcm.readInt16LE(i * 2));
  const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;
  const amplitude = Math.sqrt((3 * power) / 10 ** (NOISE_SNR_DB / 10));
  let seed = 1;
  const noisy = Buffer.alloc(pcm.length);
  samples.forEach((sample, i) => {
    seed = (seed * 48_271) % 2_147_483_647;
    const noise = ((2 * seed) / 2_147_483_647 - 1) * amplitude;
    noisy.writeInt16LE(Math.max(-32_768, Math.min(32_767, Math.round(sample + noise))), i * 2);
  });
  return noisy;
}

async function transcribe(provider: TranscriptionProvider, job: Job) {
  const finals = new Map<number, string>();
  const startedAt = new Map<number, number>();
  const endedAt = new Map<number, number>();
  const firstPartialMs = new Map<number, number>();
  const finalizationMs: number[] = [];
  let failure: Error | null = null;

  const stream = await provider.openStream(
    { mode: job.mode, language: job.language },
    {
      speechStarted: (utterance) => startedAt.set(utterance, performance.now()),
      speechEnded: (utterance) => endedAt.set(utterance, performance.now()),
      partial: ({ utterance }) => {
        const started = startedAt.get(utterance);
        if (started && !firstPartialMs.has(utterance)) firstPartialMs.set(utterance, performance.now() - started);
      },
      final: ({ utterance, text }) => {
        finals.set(utterance, text);
        const ended = endedAt.get(utterance);
        if (ended) finalizationMs.push(performance.now() - ended);
      },
      modeChanged: () => {},
      failed: (error) => (failure = error),
    },
  );
  // Trailing silence lets the engine notice the end of the sentence by itself, as it would in a recording.
  const audio = Buffer.concat([job.pcm, silence(1500)]);
  const begin = performance.now();
  for (let offset = 0; offset < audio.length; offset += job.chunkMs * BYTES_PER_MS) {
    stream.send(audio.subarray(offset, offset + job.chunkMs * BYTES_PER_MS));
    await sleep(Math.max(0, begin + offset / BYTES_PER_MS + job.chunkMs - performance.now()));
  }
  if (!(await stream.end()) || failure) throw failure ?? new Error(`${job.file}: the stream did not finish`);

  const hypothesis = [...finals.keys()].sort((a, b) => a - b).map((utterance) => finals.get(utterance)).join(' ');
  return {
    file: job.file,
    group: job.group,
    language: job.language,
    chunkMs: job.chunkMs,
    audioMs: audio.length / BYTES_PER_MS,
    reference: job.text,
    hypothesis,
    ...score(job.text, hypothesis),
    firstPartialMs: [...firstPartialMs.values()].map(Math.round),
    finalizationMs: finalizationMs.map(Math.round),
  };
}
type Result = Awaited<ReturnType<typeof transcribe>>;

async function runAll(provider: TranscriptionProvider, jobs: Job[]) {
  const results: Result[] = [];
  const queue = jobs.entries();
  const worker = async () => {
    for (const [index, job] of queue) {
      results[index] = await transcribe(provider, job);
      const { group, language, wordErrors, words, hypothesis } = results[index];
      console.log(`${group.padEnd(16)} ${language.padEnd(5)} ${wordErrors}/${words} word errors  ${hypothesis}`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_STREAMS }, worker));
  return results;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const rate = (errors: number, total: number) => (total === 0 ? null : Number((errors / total).toFixed(4)));
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? null;

function summarize(results: Result[]) {
  const total = (key: 'words' | 'wordErrors' | 'characters' | 'characterErrors' | 'switchWords' | 'switchErrors') =>
    sum(results.map((result) => result[key]));
  return {
    clips: results.length,
    words: total('words'),
    wordErrorRate: rate(total('wordErrors'), total('words')),
    characterErrorRate: rate(total('characterErrors'), total('characters')),
    switchErrorRate: rate(total('switchErrors'), total('switchWords')),
    firstPartialMs: median(results.flatMap((result) => result.firstPartialMs)),
    finalizationMs: median(results.flatMap((result) => result.finalizationMs)),
  };
}

const env = loadEnv({ DATABASE_URL: 'unused', ...process.env });
const provider = createSarvamProvider(env);
if (!provider) throw new Error('SARVAM_API_KEY is not set');

const clips = JSON.parse(await readFile(new URL('manifest.json', folder), 'utf8')) as Clip[];
const asHindi: Job[] = await Promise.all(
  clips.map(async (clip) => ({ ...clip, language: 'hi-IN', chunkMs: 100, pcm: await loadPcm(clip.file) })),
);
const asAuto = asHindi.map((job): Job => ({ ...job, language: 'auto' }));
const mixed = asHindi.filter((job) => job.group === 'code-mixed');
const noisy = mixed.map((job) => ({ ...job, group: 'code-mixed, noisy', pcm: addNoise(job.pcm) }));
const [first, second] = mixed as [Job, Job];
const longPause: Job = {
  ...first,
  file: `${first.file} + ${second.file}`,
  group: 'long pause',
  text: `${first.text} ${second.text}`,
  pcm: Buffer.concat([first.pcm, silence(8000), second.pcm]),
};

const results = await runAll(provider, [...asAuto, ...asHindi, ...noisy, longPause]);
const chunkJobs = CHUNK_SIZES_MS.flatMap((chunkMs) =>
  mixed.slice(0, CHUNK_TEST_CLIPS).map((job) => ({ ...job, chunkMs })),
);
const chunkResults = await runAll(provider, chunkJobs);

const audioMs = sum([...results, ...chunkResults].map((result) => result.audioMs));
const report = {
  date: new Date().toISOString().slice(0, 10),
  model: provider.model,
  audioMinutes: Number((audioMs / 60_000).toFixed(1)),
  estimatedCostInr: Number(((audioMs / 60_000) * env.SARVAM_INR_PER_MINUTE).toFixed(2)),
  groups: [...Map.groupBy(results, ({ group, language }) => `${group}|${language}`).values()].map((members) => ({
    group: members[0]!.group,
    language: members[0]!.language,
    ...summarize(members),
  })),
  chunkSizes: CHUNK_SIZES_MS.map((chunkMs) => {
    const { wordErrorRate, firstPartialMs, finalizationMs } = summarize(
      chunkResults.filter((result) => result.chunkMs === chunkMs),
    );
    return { chunkMs, wordErrorRate, firstPartialMs, finalizationMs };
  }),
  clips: results.map(({ file, group, language, reference, hypothesis, words, wordErrors }) => ({
    file,
    group,
    language,
    reference,
    hypothesis,
    words,
    wordErrors,
  })),
};
await writeFile(new URL('./results/sarvam.json', import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
console.table(report.groups);
console.table(report.chunkSizes);
console.log(`${report.audioMinutes} minutes of audio, about ₹${report.estimatedCostInr}`);
