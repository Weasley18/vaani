import { isLive, type StopReason } from '@vaani/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Mic, PenLine } from 'lucide-react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { EditableTitle } from '@/components/editable-title';
import { Notice } from '@/components/notice';
import { Button } from '@/components/ui/button';
import { formatClock } from '@/lib/format';
import { copyText, transcriptText } from '@/lib/sessions';
import type { RecorderSnapshot } from '@/recording/recorder';
import { recorder, useRecorder } from '@/recording/use-recorder';
import { Controls } from './studio/controls.tsx';
import { LiveTranscript } from './studio/live-transcript.tsx';
import { describeProblem } from './studio/problems.ts';
import { Setup } from './studio/setup.tsx';

export function StudioPage() {
  const snapshot = useRecorder();
  const { state, session, transcript, error } = snapshot;
  const live = isLive(state);
  useRefreshWhenFinished(state);

  if (!live && (!session || state === 'IDLE')) {
    return (
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-5 py-8 md:py-14">
          {error && (
            <div className="mb-8">
              <Problem snapshot={snapshot} />
            </div>
          )}
          <Setup initialMode={snapshot.mode} />
        </div>
      </div>
    );
  }

  const isEmpty = transcript.segments.length === 0 && transcript.interim.length === 0;
  return (
    <>
      <div data-scroller className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-5 pt-6 md:pt-10">
          <header className="mb-6 flex min-h-9 items-center gap-3">
            {session ? <EditableTitle session={session} /> : <h1 className="text-xl font-semibold">New recording</h1>}
            {transcript.segments.length > 0 && (
              <Button variant="ghost" onClick={() => copyText(transcriptText(transcript.segments))}>
                <Copy /> Copy
              </Button>
            )}
          </header>
          {error && (
            <div className="mb-6">
              <Problem snapshot={snapshot} />
            </div>
          )}
          {isEmpty && live && <p className="transcript text-pencil">{waitingText(snapshot)}</p>}
          <LiveTranscript transcript={transcript} />
        </div>
      </div>
      {live ? <Controls snapshot={snapshot} /> : <Finished snapshot={snapshot} />}
    </>
  );
}

function waitingText({ state, mode }: RecorderSnapshot) {
  if (state === 'FINALIZING') return 'Finishing…';
  // Sarvam applies the chosen mode to finished sentences only; interim text is always plain transcription.
  return mode === 'transcribe'
    ? 'Your words appear here as you speak.'
    : 'Your words appear here as you speak, first as a draft in the spoken language. Each sentence takes its final form when you pause.';
}

function Problem({ snapshot: { error, transcript, state } }: { snapshot: RecorderSnapshot }) {
  if (!error) return null;
  const { title, advice } = describeProblem(error);
  const savedPart = state === 'FAILED' && transcript.segments.length > 0;
  return (
    <Notice title={title} tone="problem">
      {advice} {savedPart && 'Everything shown below is saved.'}
    </Notice>
  );
}

const END_MESSAGES: Partial<Record<StopReason, string>> = {
  max_duration: 'It reached the maximum length.',
  usage_limit: 'Today’s recording time is used up.',
  idle: 'It was paused for too long.',
};

function Finished({ snapshot }: { snapshot: RecorderSnapshot }) {
  const navigate = useNavigate();
  const { session, state, transcript, endReason } = snapshot;
  if (!session) return null;
  const hasText = transcript.segments.some((segment) => segment.kind === 'speech');
  const summary = hasText ? `Saved, ${formatClock(recorder.elapsedMs)}` : 'No speech was detected';
  return (
    <div className="border-t border-line bg-sheet">
      <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-x-2.5 gap-y-3 px-5 py-4">
        <p role="status" className="mr-auto">
          <span className="font-medium">{state === 'FAILED' && !hasText ? 'Nothing was recorded' : summary}</span>
          {endReason && END_MESSAGES[endReason] && (
            <span className="block text-sm text-pencil">{END_MESSAGES[endReason]}</span>
          )}
        </p>
        {hasText && (
          <Button onClick={() => navigate(`/transcripts/${session.id}`)}>
            <PenLine /> Edit transcript
          </Button>
        )}
        <Button variant="primary" onClick={() => recorder.reset()}>
          <Mic /> New recording
        </Button>
      </div>
    </div>
  );
}

/** A finished recording changes the history, the remaining allowance and the performance figures. */
function useRefreshWhenFinished(state: RecorderSnapshot['state']) {
  const queryClient = useQueryClient();
  const finished = state === 'COMPLETED' || state === 'FAILED';
  useEffect(() => {
    if (finished) void queryClient.invalidateQueries();
  }, [finished, queryClient]);
}
