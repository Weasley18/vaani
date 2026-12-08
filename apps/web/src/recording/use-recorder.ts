import { useSyncExternalStore } from 'react';
import { Recorder } from './recorder.ts';

/** Lives outside React, so a recording continues while the user looks at other pages. */
export const recorder = new Recorder();

export const useRecorder = () => useSyncExternalStore(recorder.subscribe, recorder.getSnapshot);
