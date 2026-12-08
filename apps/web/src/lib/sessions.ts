import { segmentText, type ExportFormat, type Segment, type SessionDetail } from '@vaani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { recorder } from '@/recording/use-recorder';
import { api, exportUrl } from './api.ts';

const showError = (error: Error) => void toast.error(error.message);

export function useRenameSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => api.renameSession(id, title),
    onSuccess: (session) => {
      recorder.renamed(session);
      queryClient.setQueryData<SessionDetail>(['session', session.id], (detail) => detail && { ...detail, ...session });
      return queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: showError,
  });
}

export function useDeleteSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.deleteSession,
    onSuccess: (_result, id) => {
      if (recorder.getSnapshot().session?.id === id) recorder.reset();
      queryClient.removeQueries({ queryKey: ['session', id] });
      toast('Recording deleted');
      return queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: showError,
  });
}

export const transcriptText = (segments: Segment[]) =>
  segments
    .map(segmentText)
    .filter(Boolean)
    .join('\n');

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    toast.error('The browser did not allow copying.');
  }
}

/** Fetched rather than linked to, so that an export the server refuses shows a message, not a JSON page. */
export async function downloadTranscript(id: string, format: ExportFormat) {
  const response = await fetch(exportUrl(id, format)).catch(() => null);
  if (!response?.ok) {
    const failure = (await response?.json().catch(() => null)) as { error: { message: string } } | null;
    toast.error(failure?.error.message ?? 'The download failed. Try again.');
    return;
  }
  const encodedName = /filename\*=UTF-8''([^;]+)/.exec(response.headers.get('content-disposition') ?? '')?.[1];
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = encodedName ? decodeURIComponent(encodedName) : `transcript.${format}`;
  link.click();
  URL.revokeObjectURL(url);
}
