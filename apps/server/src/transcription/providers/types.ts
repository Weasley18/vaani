import type { LanguageCode, TranscriptionMode } from '@vaani/shared';

/**
 * A provider turns one contiguous run of audio into utterances. It knows nothing about recordings,
 * browsers or the database. Pausing, reconnecting and ordering are handled above this interface,
 * by opening another stream.
 */
export interface TranscriptionProvider {
  readonly name: string;
  readonly model: string;
  /** Resolves once the engine is ready for audio. Rejects with a ProviderError. */
  openStream(options: StreamOptions, events: StreamEvents): Promise<ProviderStream>;
}

export interface StreamOptions {
  mode: TranscriptionMode;
  language: LanguageCode;
}

export interface ProviderStream {
  readonly requestId: string | null;
  /** Bytes accepted by send() that have not reached the network yet. */
  readonly queuedBytes: number;
  send(pcm: Uint8Array): void;
  /** Takes effect from the next utterance; confirmed through events.modeChanged. */
  setMode(mode: TranscriptionMode): void;
  /** Finalises pending speech and closes. Resolves false if the engine did not finish cleanly. */
  end(): Promise<boolean>;
  abort(): void;
}

/** Utterance numbers increase within a stream and restart with each new one. Times are stream-relative. */
export interface StreamEvents {
  speechStarted(utterance: number): void;
  speechEnded(utterance: number): void;
  partial(update: { utterance: number; text: string; language: string | null }): void;
  final(result: FinalResult): void;
  modeChanged(mode: TranscriptionMode): void;
  /** The stream broke while it was still in use. Not called after end() or abort(). */
  failed(error: ProviderError): void;
}

export interface FinalResult {
  utterance: number;
  text: string;
  language: string | null;
  startMs: number | null;
  endMs: number | null;
}

export type ProviderErrorKind = 'auth' | 'quota' | 'rate_limited' | 'unavailable' | 'rejected';

export class ProviderError extends Error {
  override readonly name = 'ProviderError';
  readonly kind: ProviderErrorKind;

  constructor(kind: ProviderErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }

  get retryable() {
    return this.kind === 'unavailable' || this.kind === 'rate_limited';
  }
}
