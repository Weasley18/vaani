import type {
  ApiErrorBody,
  AppConfig,
  CreateSessionInput,
  ExportFormat,
  ListSessionsQuery,
  PerformanceReport,
  Revision,
  Segment,
  SessionDetail,
  SessionPage,
  SessionSummary,
} from '@vaani/shared';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'offline', 'The server could not be reached. Check your connection.');
  }
  if (response.ok) return (response.status === 204 ? undefined : await response.json()) as T;
  const failure = (await response.json().catch(() => null)) as ApiErrorBody | null;
  throw new ApiError(
    response.status,
    failure?.error.code ?? 'unknown',
    failure?.error.message ?? `The server answered with an error (${response.status}).`,
  );
}

export const api = {
  signIn: () => request<AppConfig>('POST', '/api/guest'),
  listSessions: (query: ListSessionsQuery) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value) params.set(key, String(value));
    return request<SessionPage>('GET', `/api/sessions?${params}`);
  },
  createSession: (input: CreateSessionInput) => request<SessionSummary>('POST', '/api/sessions', input),
  getSession: (id: string) => request<SessionDetail>('GET', `/api/sessions/${id}`),
  renameSession: (id: string, title: string) => request<SessionSummary>('PATCH', `/api/sessions/${id}`, { title }),
  deleteSession: (id: string) => request<void>('DELETE', `/api/sessions/${id}`),
  editSegment: (id: string, segmentId: string, text: string) =>
    request<Segment>('PATCH', `/api/sessions/${id}/segments/${segmentId}`, { text }),
  listRevisions: (id: string) => request<Revision[]>('GET', `/api/sessions/${id}/revisions`),
  getRevision: (id: string, revisionId: string) =>
    request<Array<{ segmentId: string; text: string }>>('GET', `/api/sessions/${id}/revisions/${revisionId}`),
  restoreRevision: (id: string, revisionId: string) =>
    request<SessionDetail>('POST', `/api/sessions/${id}/revisions/${revisionId}/restore`),
  performance: () => request<PerformanceReport>('GET', '/api/performance'),
};

export const exportUrl = (id: string, format: ExportFormat) => `/api/sessions/${id}/export?format=${format}`;
export const audioUrl = (id: string) => `/api/sessions/${id}/audio`;
