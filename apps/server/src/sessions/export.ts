import { segmentText, type ExportFormat, type Segment, type SessionDetail } from '@vaani/shared';
import { AppError } from '../errors.ts';

const CONTENT_TYPES: Record<ExportFormat, string> = {
  txt: 'text/plain; charset=utf-8',
  json: 'application/json; charset=utf-8',
  srt: 'application/x-subrip; charset=utf-8',
};

export function exportTranscript(session: SessionDetail, format: ExportFormat, version: 'edited' | 'original') {
  const textOf = version === 'original' ? (segment: Segment) => segment.originalText : segmentText;
  const body = { txt: toText, json: toJson, srt: toSrt }[format](session, textOf);
  return { body, contentType: CONTENT_TYPES[format], disposition: contentDisposition(session.title, format) };
}

type TextOf = (segment: Segment) => string;

function toText(session: SessionDetail, textOf: TextOf) {
  const lines = session.segments.flatMap((segment) => {
    const time = segment.startMs === null ? '' : `[${clock(segment.startMs)}] `;
    if (segment.kind === 'gap') return [`${time}(${gapSeconds(segment)} s of audio could not be transcribed)`];
    const text = textOf(segment);
    return text ? [time + text] : [];
  });
  return `${session.title}\n${session.createdAt}\n\n${lines.join('\n')}\n`;
}

function toJson({ segments, ...session }: SessionDetail, textOf: TextOf) {
  return `${JSON.stringify(
    {
      ...session,
      segments: segments.map((segment) => ({
        kind: segment.kind,
        text: textOf(segment),
        sourceText: segment.sourceText ?? undefined,
        startMs: segment.startMs,
        endMs: segment.endMs,
        language: segment.language,
        mode: segment.mode,
      })),
    },
    null,
    2,
  )}\n`;
}

function toSrt({ segments }: SessionDetail, textOf: TextOf) {
  const cues = segments.filter((segment) => segment.kind === 'speech' && textOf(segment));
  if (cues.length === 0 || cues.some((cue) => cue.startMs === null || cue.endMs === null)) {
    throw new AppError(409, 'timestamps_unavailable', 'Subtitles need timestamps for every segment of the transcript.');
  }
  return cues
    .map((cue, i) => `${i + 1}\n${srtTime(cue.startMs!)} --> ${srtTime(cue.endMs!)}\n${textOf(cue)}\n`)
    .join('\n');
}

const pad = (value: number, length = 2) => String(Math.floor(value)).padStart(length, '0');
const clock = (ms: number) => `${pad(ms / 60_000)}:${pad((ms / 1000) % 60)}`;
const srtTime = (ms: number) =>
  `${pad(ms / 3_600_000)}:${pad((ms / 60_000) % 60)}:${pad((ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
const gapSeconds = (segment: Segment) => (((segment.endMs ?? 0) - (segment.startMs ?? 0)) / 1000).toFixed(1);

/** Titles are often in Hindi, which a plain filename parameter cannot carry (RFC 6266). */
function contentDisposition(title: string, format: ExportFormat) {
  const name = title.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').trim() || 'transcript';
  const encoded = encodeURIComponent(`${name}.${format}`).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  return `attachment; filename="transcript.${format}"; filename*=UTF-8''${encoded}`;
}
