# Design notes

Why the less obvious parts are the way they are.

## WebSockets

Audio goes up while text comes down, continuously and at the same time. HTTP requests would add overhead to ten chunks
a second, and server-sent events only go one way. WebRTC is built for lower latency than speech recognition can use
and would need a media server. Everything that is not live uses REST.

The server sits between the browser and Sarvam for two reasons: the API key must not reach the browser, and the
recording has to outlive the page's connection.

## From microphone to server

An `AudioWorklet` runs on the audio thread, so a busy page cannot cause dropouts. Microphones deliver 44.1 or 48 kHz;
Sarvam takes 16 kHz. Keeping every third sample would fold everything above 8 kHz back into the speech band as noise, so
[`resampler.ts`](../apps/web/src/recording/resampler.ts) applies a windowed-sinc low-pass filter first.

Samples become 16-bit PCM in chunks of exactly 100 ms, each with a sequence number. Because all chunks are the same
length, **a sequence number is also a position in the recording**, and the two never need to be reconciled. Chunks travel
as binary frames. Base64, which Sarvam requires, is added only where the server talks to Sarvam.

## A recording is a series of streams

Sarvam cannot resume a dropped stream. Instead of treating that as a special case,
[`live-session.ts`](../apps/server/src/transcription/live-session.ts) has one way of moving on: open a new stream and send
everything that is not committed yet. Pausing ends a stream, resuming opens one, and recovering from a failure is the
same step with some audio sent again.

All of these steps go through a queue, so a pause, a failure and a stop that arrive together are handled in turn.

## Committed audio

Audio counts as committed once it is transcribed and stored, or known to be silence. Everything else follows from it:

- The browser keeps audio until it is committed, up to a minute.
- The server keeps the same audio, to replay it to Sarvam.
- The position is stored **in the same transaction** as the segment it covers.

| What breaks | What happens |
| --- | --- |
| Browser's connection | The server keeps the stream open for 45 seconds. The browser reconnects, is told which chunk comes next and continues the same sentence. |
| Sarvam's connection | Noticed within about 15 seconds even if it was never closed, because pings go unanswered. The server opens another stream, trying for 45 seconds, and replays from the committed position. |
| The server | Segments and position are in the database. The browser reconnects and sends everything after the position. |
| More than a minute of any of these | The oldest audio is dropped, and the transcript gets a visible gap with its exact time. |

The browser does not track which commands were lost in an outage. It remembers what the user wants (recording, paused
or stopped) and after each reconnect sends whatever brings the server there.

## Partial and final results

Interim text is replaced, never appended. A segment gets its id and its place in the transcript when its speech
*starts*, so the final text takes over the same line, and finals that arrive out of order still end up in spoken order.
The browser is shown a final only after it is stored: black text means saved.

Sarvam's live API differs from its documentation in three ways that matter here, all handled in
[`sarvam.ts`](../apps/server/src/transcription/providers/sarvam.ts):

- Interim results come in bursts, about once a second, that rebuild the sentence word by word. Only the last of each burst
  is used; otherwise the text shrinks and regrows every second.
- The connection stays open after `session.end`, so the client has to close it.
- A mode change is acknowledged as `mode=translate (pending: …)`, not `mode`.

It also closes with code 1003 for a wrong key, an empty balance and rate limiting alike. The error event sent just before
tells them apart, which decides whether trying again makes sense.

## No duplicates

1. A chunk the server already has is ignored, by sequence number.
2. A final for an utterance that already has one is ignored.
3. A replay starts at the committed position, so stored sentences are not transcribed again.
4. `unique (session_id, seq)` turns a repeated insert into a no-op, for example when the database's reply was lost.

## Data model

`users` → `transcription_sessions` → `transcript_segments`, `transcript_revisions`, `session_metrics` and
`session_audio`, all deleted together with their session. `usage_ledger` is deliberately not: deleting a transcript must
not give back the allowance it used.

- **Edits** go into `edited_text`; `original_text` is never changed. A revision is a full copy of the text, and
  version 0 is the engine's output, so restoring the original is like restoring anything else. Edits within two
  minutes of each other are one revision.
- **Search** is `ILIKE` over trigram indexes. PostgreSQL has no Hindi stemmer worth using for mixed text, and substring
  search treats both scripts alike. Text is stored and searched in Unicode NFC, since the same Devanagari letter can be
  encoded in two ways.
- **Audio** is optional and stored in ten-second blocks in PostgreSQL. At a maximum of ten minutes and seven days that is
  small, and it avoids a second storage system with its own permissions and cleanup.

## Interface languages

The texts are one JSON file per language in [`messages/`](../apps/web/src/i18n/messages), loaded when a language is first
chosen. `t()` is a plain function; the app re-renders from the top when the language changes, so nothing needs a hook or a
provider. A test fails if a language misses a text or loses a placeholder, and anything missing falls back to English.

Urdu is written from right to left. The layout uses logical properties (`start` and `end` instead of `left` and `right`), so it
mirrors by itself, and everything a person wrote or said gets `dir="auto"`, because a Hindi transcript does not turn around with
the menus. Only the audio timeline always runs from left to right.

## Security and cost

Guests are identified by a random 256-bit cookie, of which only the hash is stored. Every query is limited to the
guest's own rows. Cookies are sent with WebSocket handshakes from any site and CORS does not apply to them, so the
`Origin` header is checked on those and on every request that changes something.

A guest can get a new cookie, so personal limits are a courtesy. The site-wide daily and 30-day limits are what bound the
bill. Audio that arrives faster than anyone can speak is refused, because it would bypass the limits' clock.
