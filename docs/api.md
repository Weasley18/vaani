# API

All requests need the guest cookie from `POST /api/guest`. Requests that change something, and the WebSocket, must come
from the site's own origin. Schemas are in [`schemas.ts`](../packages/shared/src/schemas.ts), response types in
[`api.ts`](../packages/shared/src/api.ts).

| Request | |
| --- | --- |
| `POST /api/guest` | Creates a guest if there is none. Returns limits and the remaining allowance. |
| `POST /api/sessions` | `{ title?, mode?, language?, keepAudio? }`. Creates a recording to connect to. |
| `GET /api/sessions` | `q`, `mode`, `status`, `sort`, `page`, `pageSize` |
| `GET` `PATCH` `DELETE /api/sessions/:id` | `PATCH` takes `{ title }` |
| `GET /api/sessions/:id/segments` | |
| `PATCH /api/sessions/:id/segments/:segmentId` | `{ text }` |
| `GET /api/sessions/:id/revisions` | Newest first |
| `GET /api/sessions/:id/revisions/:revisionId` | The text of that version |
| `POST /api/sessions/:id/revisions/:revisionId/restore` | |
| `GET /api/sessions/:id/export` | `format` is `txt`, `srt` or `json`; `version` is `edited` or `original` |
| `GET /api/sessions/:id/audio` | WAV, supports `Range` |
| `GET /api/sessions/:id/metrics` | |
| `GET /api/performance` | Totals and latency for the guest, and the server's load |
| `GET /health`, `GET /ready` | Process is up; database is reachable. No cookie needed. |

Errors are `{ "error": { "code", "message", "details"? } }`. Someone else's recording is a 404, not a 403. Editing or deleting a
recording that is still running is a 409.

## Live recording

Connect to `/ws/transcription?sessionId=…`, wait for `session.started`, then send audio from chunk `nextAudioSeq` on.

**Audio** is sent as binary frames of 3204 bytes: a little-endian `uint32` sequence number, then 1600 samples of 16 kHz mono
PCM16.

**Commands** are JSON: `session.pause`, `session.resume`, `session.stop`, `mode.set` with `mode`, and `ping` with `sentAt`.

**Events** are JSON:

| Event | |
| --- | --- |
| `session.started` | Also sent after a reconnect. Has the stored segments and `nextAudioSeq`. |
| `audio.received` | `received`: next chunk expected. `committed`: everything before it can be forgotten. |
| `speech.started`, `speech.ended` | |
| `transcript.partial` | Replaces earlier interim text with the same `segmentId` |
| `transcript.final` | A stored segment. `kind: "gap"` marks audio that could not be transcribed. |
| `transcript.discarded` | This interim text will not become final |
| `mode.changed` | Applies from the next sentence |
| `session.paused`, `session.resumed` | |
| `session.reconnecting` | The server lost Sarvam and is recovering. Keep sending audio. |
| `session.finalizing`, `session.completed` | `reason` says who or what ended the recording |
| `session.error` | `code`, `message`, `fatal` |
| `pong` | |

**Close codes:** 1000 finished, 1012 server restarting (reconnect), 4400 refused, 4401 no guest, 4409 continued in another
window. Reconnect after anything else.
