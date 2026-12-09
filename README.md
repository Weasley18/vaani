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
and nothing to keep in sync. React, Vite and Tailwind in the browser; Fastify, `ws` and Drizzle on the server.

The part worth reading about is what happens when something breaks in the middle of a sentence. That, and how audio,
partial results and duplicates are handled, is in **[docs/design.md](docs/design.md)**. The REST and WebSocket
interfaces are in **[docs/api.md](docs/api.md)**.

## Run it

You need Node 22.18 or newer, pnpm, Docker and a [Sarvam API key](https://dashboard.sarvam.ai) (new accounts get ₹100
of credit, about three hours of audio).

```sh
cp .env.example .env        # then add your SARVAM_API_KEY
pnpm install
pnpm db:up                  # PostgreSQL in Docker, on port 5445
pnpm dev                    # http://localhost:5173
```

Or run the production container: `docker compose up --build`, then open http://localhost:4000.

Every setting is listed in [.env.example](.env.example).

## Tests

```sh
pnpm typecheck
pnpm test                                # needs pnpm db:up
pnpm exec playwright install chromium    # once
pnpm test:e2e
```

None of these call Sarvam. They run the real client code against a stand-in server that speaks Sarvam's protocol and
copies what the live API was observed to do, including dropped connections and refused keys.

## Benchmark

29 short clips of human speech, streamed to `saaras:v4` at speaking speed on 8 December 2026. Run it with `pnpm evaluate`;
dataset, scoring and limits are described in [evaluation/README.md](evaluation/README.md).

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

## Deploy

[vaani.harshringsia.me](https://vaani.harshringsia.me) runs on an Oracle Cloud VM in Mumbai (Arm, 1 OCPU, 6 GB, Ubuntu
24.04). Docker Compose runs the app and PostgreSQL. Both listen only on the VM itself; the internet reaches the app
through [Caddy](https://caddyserver.com), which provides the HTTPS that browsers require for microphone access.

```text
Browser ── HTTPS, WebSocket ──> Caddy ──> Vaani (Node.js) ──> PostgreSQL
                                                └── WebSocket ──> Sarvam
```

### On a server of your own

[docker-compose.yml](docker-compose.yml) runs the app, the database and Caddy, which gets and renews the certificate.

1. Point a domain name at the server, and open ports 80 and 443.
2. Install Docker, clone this repository and create `.env`:

   ```sh
   SARVAM_API_KEY=your-key
   DOMAIN=vaani.example.com
   TRUSTED_PROXY_HOPS=1
   ```

3. Run `docker compose --profile https up -d --build`. Migrations run at startup.
4. Check that `https://your-domain/ready` answers `{"status":"ready"}`.

To update, run `git pull` and the command from step 3 again. Recordings are kept in a Docker volume.

### Behind a web server you already have

The live site is set up this way, because its VM also hosts another app whose Caddy uses ports 80 and 443.

1. Create `.env` as above, without `DOMAIN`, and run `docker compose up -d --build`, without the `https` profile.
2. Forward your domain to `localhost:4000`. The proxy must pass on WebSockets, the `Host` header and `X-Forwarded-For`,
   which Caddy does by default.

If the proxy runs in Docker, it cannot reach the server's `localhost`. Let the app join its network with a
`docker-compose.override.yml`, then forward to `vaani-app:4000`:

```yaml
services:
  app:
    networks:
      default:
      proxy:
        aliases: [vaani-app]
networks:
  proxy:
    name: name-of-the-proxy-network
    external: true
```

### On Render

[render.yaml](render.yaml) describes a free web service built from the Dockerfile. It is an untested alternative; the
live site does not use it.

1. Create a PostgreSQL 16 database, for example on [Neon](https://neon.tech), and copy its direct connection string.
   Turn connection pooling off first: migrations hold a session lock, which Neon's pooler does not support.
2. In Render, choose New, then Blueprint, and select this repository. Enter `DATABASE_URL` and `SARVAM_API_KEY`.
3. Open the site. Migrations run at startup.
4. Check `remoteAddress` in the logs. If it is not your own address, adjust `TRUSTED_PROXY_HOPS`.

### Cost

A public demo can spend at most 30 minutes of audio a day and 150 in 30 days (about ₹15 and ₹74), whoever uses it. Change
this with `GLOBAL_DAILY_MINUTES` and `GLOBAL_MONTHLY_MINUTES`.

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
