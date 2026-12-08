import { type Segment, type SessionDetail } from '@vaani/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '@/lib/api';

const SAVE_DELAY_MS = 800;

export type SaveState = { status: 'idle' | 'pending' | 'saved' } | { status: 'failed'; message: string };

/**
 * Text as the user typed it, saved shortly after they stop.
 *
 * Saves run one at a time. A failed one stays queued, so the next edit or a retry sends it again, and
 * leaving the page with unsaved text asks for confirmation.
 */
export function useAutosave(sessionId: string) {
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [state, setState] = useState<SaveState>({ status: 'idle' });
  const unsaved = useRef(new Map<string, string>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saving = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    saving.current = saving.current.then(async () => {
      if (unsaved.current.size === 0) return;
      try {
        for (const [segmentId, text] of unsaved.current) {
          const saved = await api.editSegment(sessionId, segmentId, text);
          // The user may have typed on while this was being saved.
          if (unsaved.current.get(segmentId) === text) unsaved.current.delete(segmentId);
          queryClient.setQueryData<SessionDetail>(
            ['session', sessionId],
            (session) => session && { ...session, segments: replaceSegment(session.segments, saved) },
          );
        }
        setState({ status: unsaved.current.size > 0 ? 'pending' : 'saved' });
        void queryClient.invalidateQueries({ queryKey: ['revisions', sessionId] });
        void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      } catch (error) {
        setState({ status: 'failed', message: error instanceof ApiError ? error.message : 'Saving failed.' });
      }
    });
    return saving.current;
  }, [queryClient, sessionId]);

  const edit = useCallback(
    (segmentId: string, text: string) => {
      setDrafts((current) => ({ ...current, [segmentId]: text }));
      setState({ status: 'pending' });
      unsaved.current.set(segmentId, text);
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush],
  );

  const forgetDrafts = useCallback(() => {
    unsaved.current.clear();
    setDrafts({});
    setState({ status: 'idle' });
  }, []);

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (unsaved.current.size > 0) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      void flush();
    };
  }, [flush]);

  return { drafts, state, edit, flush, forgetDrafts };
}

const replaceSegment = (segments: Segment[], saved: Segment) =>
  segments.map((segment) => (segment.id === saved.id ? saved : segment));
