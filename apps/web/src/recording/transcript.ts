import { orderSegments, type Segment, type ServerMessage } from '@vaani/shared';

export interface InterimSegment {
  id: string;
  seq: number;
  text: string;
}

export interface LiveTranscript {
  segments: Segment[];
  interim: InterimSegment[];
}

export const EMPTY_TRANSCRIPT: LiveTranscript = { segments: [], interim: [] };

/** Applies a server event. Returns the same object when the event does not concern the transcript. */
export function updateTranscript(transcript: LiveTranscript, message: ServerMessage): LiveTranscript {
  const without = (id: string) => transcript.interim.filter((interim) => interim.id !== id);
  switch (message.type) {
    case 'session.started':
      // The stored transcript is authoritative, and interim text from before a reconnect may be stale.
      return { segments: orderSegments(message.segments), interim: [] };
    case 'transcript.partial': {
      const interim = { id: message.segmentId, seq: message.seq, text: message.text };
      return { ...transcript, interim: [...without(interim.id), interim].sort((a, b) => a.seq - b.seq) };
    }
    case 'transcript.final': {
      const others = transcript.segments.filter((segment) => segment.id !== message.segment.id);
      return { segments: orderSegments([...others, message.segment]), interim: without(message.segment.id) };
    }
    case 'transcript.discarded':
      return { ...transcript, interim: without(message.segmentId) };
    default:
      return transcript;
  }
}
