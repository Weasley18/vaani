import type { ReactNode } from 'react';

/** The instrument at the foot of the sheet. It starts, runs and finishes a recording, and plays one back. */
export const Dock = ({ children }: { children: ReactNode }) => (
  <div className="shrink-0 px-2.5 pb-2.5 md:px-5 md:pb-5">
    <div
      data-surface="ink"
      className="mx-auto w-full max-w-3xl rounded-2xl bg-frame px-4 py-4 shadow-[0_12px_32px_-12px_rgb(8_20_19/0.45)] sm:px-5 dark:border dark:border-line"
    >
      {children}
    </div>
  </div>
);
