# Vaani

Live speech-to-text for the way people in India speak, with Hindi and English in the same sentence. Words appear
while you talk, every sentence is saved as it is finished, and the transcript can be searched, edited and exported.

**Try it: [vaani.harshringsia.me](https://vaani.harshringsia.me)** (no sign-up; recordings are limited to 15 minutes a day)

![Recording in the studio: finished sentences, the one being spoken in grey, and the live waveform](docs/images/studio.png)

## Why

Most transcription tools make you pick one language. Say "Aaj hum backend architecture discuss karenge" and you get
either broken English or every English word spelled in Devanagari. Vaani keeps the mix:
`आज हम backend architecture discuss करेंगे।`

## What it does

- **Studio.** Live transcript, waveform, pause and resume. Five ways of writing it down: code-mixed, original script,
  romanized, English translation and verbatim. The mode can be changed during a recording.

  ![One sentence, shown in the writing mode that is selected](docs/images/modes.png)

- **History.** Search in Hindi or English, filter, sort, rename, download and delete.
- **Editor.** Edits save themselves. The engine's original text is always kept, and any earlier version can be viewed
  and restored. Export as text, subtitles or JSON. If you chose to keep the audio, click a sentence to hear it.
- **In your language.** Choosing the language you speak also changes the interface and the sample sentence, on every
  screen. 13 Indian languages are translated, including Urdu with a right-to-left layout, and one click goes back to
  English.
- **Performance.** Latency and reliability of your own recordings, and the results of the benchmark below.

| Editor | Performance |
| --- | --- |
| ![Transcript editor with audio playback](docs/images/editor.png) | ![Measured latency and benchmark results](docs/images/performance.png) |

## How it works

```mermaid
flowchart LR
  mic[Microphone] --> worklet[AudioWorklet<br>resample to 16 kHz PCM]
  worklet --> outbox[Outbox<br>up to 60 s]
  outbox -- "WebSocket, binary" --> session[Live session<br>buffer, ordering, limits]
  session -- "WebSocket" --> sarvam[Sarvam Saaras v4]
  sarvam -- "interim and final text" --> session
  session -- "save, then show" --> db[(PostgreSQL)]
  session -- events --> ui[Live transcript]
  ui <-- REST --> db
```

One Node.js process serves the REST API, the WebSocket and the built React app, so there is a single origin, no CORS
and nothing to keep in sync.

| Part | Built with |
| --- | --- |
| Browser | React, TypeScript, Vite, Tailwind, Web Audio |
| Server | Node.js, TypeScript, Fastify, `ws`, Zod |
| Database | PostgreSQL, Drizzle, trigram indexes for search |
| Speech recognition | Sarvam Saaras v4, over its streaming API |
| Tests | Vitest, Playwright, GitHub Actions |
| Hosting | Docker Compose, Caddy, Oracle Cloud |

## How the hard parts are done

- **Text while you speak.** The browser resamples the microphone to 16 kHz on the audio thread and sends a numbered 100 ms
  chunk ten times a second. The server passes it on to Sarvam, so the API key never reaches the browser.
- **Text that changes its mind.** Interim text is replaced, never appended. A sentence gets its place in the transcript
  when its speech starts, and its final text takes over the same line.
- **Nothing lost when a connection drops.** Browser and server both keep up to a minute of audio until its text is stored.
  After a failure, the server opens a new stream to Sarvam and replays only what is missing. Speech that cannot be
  recovered is shown as a gap with its exact time.
- **Nothing written twice.** Repeated chunks are recognised by their number, stored sentences are not transcribed again,
  and a unique constraint in the database catches the rest.
- **Edits that can be undone.** The engine's text is never changed. Edits are stored beside it, with a history of versions.
- **Search in two scripts.** Trigram indexes find any part of a word, in Devanagari or Latin letters.
- **Private without an account.** Each browser gets a random cookie, of which only the hash is stored, and sees only its
  own recordings.
- **A bounded bill.** Everyone together can use 30 minutes of audio a day and 150 in 30 days, about ₹74.

The reasons behind these choices are in **[docs/design.md](docs/design.md)**, and the REST and WebSocket interfaces in
**[docs/api.md](docs/api.md)**.

## How it is tested

There are 124 automated tests, run on GitHub for every push. Unit tests cover the logic, integration tests run the server
against a real PostgreSQL, and Playwright records, edits and searches in a real browser. None of them call Sarvam: a
stand-in server speaks its protocol and copies what the live API was observed to do, including dropped connections and
refused keys.

## Benchmark

29 short clips of human speech, streamed to `saaras:v4` at speaking speed on 8 December 2026. Dataset,
scoring and limits are described in [evaluation/README.md](evaluation/README.md).

| Speech | Words | Word error rate | Character error rate | First text | Final text |
| --- | --- | --- | --- | --- | --- |
| Hindi and English mixed | 230 | 5.7% | 2.8% | 508 ms | 86 ms |
| Mixed, with background noise | 230 | 6.1% | 2.6% | 588 ms | 85 ms |
| English | 124 | 5.7% | 4.2% | 500 ms | 98 ms |
| Hindi | 81 | 6.2% | 1.3% | 593 ms | 105 ms |

First text is counted from when speech is detected, and final text from when its end is detected, which takes a
second of silence. The sample is small: one more error in the mixed group would add 0.4 points.

Two decisions came out of it:

- **The default language is Hindi, not automatic detection.** It was as good or better for every kind of speech, English
  included. Detection sometimes settled on English and wrote Hindi in Latin letters.
- **Audio is sent in 100 ms chunks.** 40, 100 and 500 ms made no practical difference to latency, because Sarvam sends
  interim text about once a second whatever the chunk size.

## How it is hosted

[vaani.harshringsia.me](https://vaani.harshringsia.me) runs on an Oracle Cloud VM in Mumbai. Docker Compose runs the app
and PostgreSQL, which listen only on the VM itself. Caddy receives the traffic from the internet and provides HTTPS, which
browsers require for microphone access. Database migrations run when the app starts, and a restart during a recording is
handled like any other dropped connection.

## Known limits

- **Speech is transcribed by Sarvam's hosted API.** A self-hosted Whisper was left out after a quick trial: on an
  Apple M4, `small` misspelled common words, and `large-v3-turbo` took about 11 seconds per pass on the CPU.
- **Translations are machine-made.** The interface texts come from Sarvam's and Google's language models, with
  corrections by hand, and have not been reviewed by native speakers. For the nine other languages Sarvam can
  transcribe, the menus stay in English.
- **Interim text is a draft.** Sarvam applies the chosen mode to finished sentences only. With the default language, English
  appears in Devanagari until the sentence ends.
- **An outage longer than a minute loses audio.** The missing stretch is marked in the transcript.
- **One server instance.** Live recordings are held in memory. They survive a restart, but running several instances
  would need each browser to return to the same one.
- **Guests only.** A transcript belongs to the browser that made it. Clearing cookies loses access.

## AI assistance

I used an AI coding assistant on this project.

- **My part:** the product concept and the architecture, set out in a detailed brief before any code was written. It
  covers the stack, the streaming path from browser to server to speech API, separate handling of interim and final
  text, the recording states, the database design, and the rule that lost speech must never be hidden. During the build
  I chose to use Sarvam alone instead of adding a second engine, set the design direction, asked for the interface to
  follow the spoken language, and deployed the app on my own server.
- **The assistant's part:** implementation, tests, documentation and the benchmark, working from that brief.
