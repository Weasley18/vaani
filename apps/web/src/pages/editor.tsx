import { segmentText, type LanguageCode, type Revision, type SessionDetail } from '@vaani/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, History, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { EditableTitle } from '@/components/editable-title';
import { GapNote } from '@/components/gap-note';
import { Notice } from '@/components/notice';
import { Skeleton } from '@/components/skeleton';
import { DeleteDialog, DownloadItems } from '@/components/session-actions';
import { Button } from '@/components/ui/button';
import { Menu } from '@/components/ui/menu';
import { languageLabel, modeName, t } from '@/i18n';
import { ApiError, api } from '@/lib/api';
import { formatClock, formatDate, statusLabel } from '@/lib/format';
import { copyText } from '@/lib/sessions';
import { AudioPlayer, type PlayerHandle } from './editor/audio-player.tsx';
import { RevisionPanel } from './editor/revision-panel.tsx';
import { SegmentEditor } from './editor/segment-editor.tsx';
import { useAutosave, type SaveState } from './editor/use-autosave.ts';
import { NotFoundPage } from './not-found.tsx';

export default function EditorPage() {
  const id = useParams().id!;
  const session = useQuery({ queryKey: ['session', id], queryFn: () => api.getSession(id) });

  if (session.data) return <Editor key={id} session={session.data} />;
  if (session.isPending) return <EditorSkeleton />;
  if (session.error instanceof ApiError && session.error.status < 500 && session.error.status >= 400) {
    return <NotFoundPage />;
  }
  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-12">
      <Notice title={t('common.loadFailed')} tone="problem">
        <p>{session.error.message}</p>
        <Button className="mt-3" onClick={() => session.refetch()}>
          {t('common.tryAgain')}
        </Button>
      </Notice>
    </div>
  );
}

function EditorSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl px-5 py-6 md:py-12">
      <Skeleton className="h-10 w-2/3" />
      <Skeleton className="mt-4 w-1/2" />
      <div className="mt-10 space-y-6">
        {['w-4/5', 'w-full', 'w-3/5'].map((width) => (
          <Skeleton key={width} className={`ms-12 h-5 ${width}`} />
        ))}
      </div>
    </div>
  );
}

function Editor({ session }: { session: SessionDetail }) {
  const navigate = useNavigate();
  const { drafts, state, edit, flush, forgetDrafts } = useAutosave(session.id);
  const [showRevisions, setShowRevisions] = useState(false);
  const [viewing, setViewing] = useState<Revision | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [playbackMs, setPlaybackMs] = useState<number | null>(null);
  const playerRef = useRef<PlayerHandle>(null);

  const viewed = useQuery({
    queryKey: ['revisions', session.id, viewing?.id],
    queryFn: () => api.getRevision(session.id, viewing!.id),
    enabled: viewing !== null,
  });
  const restore = useRestore(session.id, () => {
    forgetDrafts();
    setViewing(null);
  });

  const viewedText = viewing && viewed.data && new Map(viewed.data.map((entry) => [entry.segmentId, entry.text]));
  const recording = session.status === 'recording';
  const readOnly = viewing !== null || recording;
  const speech = session.segments.filter((segment) => segment.kind === 'speech');
  const textOf = (segment: (typeof speech)[number]) =>
    viewedText?.get(segment.id) ?? drafts[segment.id] ?? segmentText(segment);
  const canSubtitle = speech.length > 0 && speech.every((s) => s.startMs !== null && s.endMs !== null);

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-5 py-6 md:py-12">
            <EditableTitle session={session} className="text-4xl" />
            <Details session={session} save={state} onRetry={flush} />
            <div className="mt-3 -ms-3.5 flex flex-wrap items-center">
              <Button
                variant="ghost"
                disabled={speech.length === 0}
                onClick={() => copyText(speech.map(textOf).filter(Boolean).join('\n'))}
              >
                <Copy /> {t('common.copy')}
              </Button>
              <Menu
                trigger={
                  <Button variant="ghost" onPointerDown={() => void flush()}>
                    <Download /> {t('editor.export')}
                  </Button>
                }
              >
                <DownloadItems sessionId={session.id} disabled={canSubtitle ? [] : ['srt']} />
              </Menu>
              <Button
                variant="ghost"
                aria-pressed={showRevisions}
                onClick={() => {
                  setShowRevisions(!showRevisions);
                  setViewing(null);
                }}
              >
                <History /> {t('editor.revisions')}
              </Button>
              <Button variant="ghost" size="icon" aria-label={t('editor.delete')} onClick={() => setConfirmDelete(true)}>
                <Trash2 />
              </Button>
            </div>

            {recording && (
              <div className="mt-6">
                <Notice title={t('editor.running')}>{t('editor.running.about')}</Notice>
              </div>
            )}
            {viewing && (
              <div className="sticky top-0 z-10 mt-6 flex flex-wrap items-center gap-2 rounded-xl bg-action-wash px-4 py-2.5">
                <p className="me-auto font-medium text-action">
                  {viewing.kind === 'original'
                    ? t('revision.original')
                    : t('revision.from', { date: formatDate(viewing.updatedAt) })}
                </p>
                <Button onClick={() => setViewing(null)}>{t('revision.back')}</Button>
                <Button
                  variant="primary"
                  disabled={restore.isPending}
                  onClick={() => void flush().then(() => restore.mutate(viewing.id))}
                >
                  {t('revision.apply')}
                </Button>
              </div>
            )}

            <div className="mt-6 space-y-1">
              {session.segments.map((segment) =>
                segment.kind === 'gap' ? (
                  <GapNote key={segment.id} segment={segment} />
                ) : (
                  <SegmentEditor
                    key={segment.id}
                    segment={segment}
                    text={textOf(segment)}
                    readOnly={readOnly}
                    playing={
                      playbackMs !== null &&
                      segment.startMs !== null &&
                      segment.endMs !== null &&
                      playbackMs >= segment.startMs &&
                      playbackMs < segment.endMs
                    }
                    onChange={(text) => edit(segment.id, text)}
                    onBlur={() => void flush()}
                    onSeek={session.hasAudio ? (ms) => playerRef.current?.playFrom(ms) : undefined}
                  />
                ),
              )}
              {speech.length === 0 && <p className="text-muted">{t('editor.noSpeech')}</p>}
            </div>
          </div>
        </div>
        {session.hasAudio && (
          <AudioPlayer
            ref={playerRef}
            sessionId={session.id}
            durationMs={session.durationMs}
            segments={session.segments}
            onProgress={setPlaybackMs}
          />
        )}
      </div>
      {showRevisions && (
        <RevisionPanel
          sessionId={session.id}
          selected={viewing}
          onSelect={setViewing}
          onClose={() => {
            setShowRevisions(false);
            setViewing(null);
          }}
        />
      )}
      <DeleteDialog
        session={session}
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        onDeleted={() => navigate('/history')}
      />
    </div>
  );
}

function Details({ session, save, onRetry }: { session: SessionDetail; save: SaveState; onRetry(): void }) {
  // The engine reports a language only when it was asked to detect it.
  const detected = new Set(session.segments.flatMap((segment) => (segment.language ?? []) as LanguageCode));
  const language = (session.language === 'auto' ? [...detected] : [session.language]).map(languageLabel).join(', ');
  return (
    <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 text-sm text-muted">
      <span>{formatDate(session.createdAt)}</span>
      <span className="tabular-nums">{formatClock(session.durationMs)}</span>
      <span>{modeName(session.mode)}</span>
      {language && <span>{language}</span>}
      <span>{session.model}</span>
      {session.status !== 'completed' && <span className="text-warn">{statusLabel(session.status)}</span>}
      <span role="status" className="sm:ms-auto">
        {save.status === 'pending' && t('editor.saving')}
        {save.status === 'saved' && t('editor.saved')}
        {save.status === 'failed' && (
          <span className="text-danger">
            {t('editor.saveFailed')}{' '}
            <button type="button" onClick={onRetry} className="underline underline-offset-2">
              {t('editor.saveAgain')}
            </button>
          </span>
        )}
      </span>
    </div>
  );
}

function useRestore(sessionId: string, onRestored: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (revisionId: string) => api.restoreRevision(sessionId, revisionId),
    onSuccess: (session) => {
      queryClient.setQueryData(['session', sessionId], session);
      void queryClient.invalidateQueries({ queryKey: ['revisions', sessionId], exact: true });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      onRestored();
      toast(t('revision.applied'));
    },
    onError: (error) => void toast.error(error.message),
  });
}
