import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface NoticeProps {
  title: string;
  tone?: 'info' | 'warning' | 'problem';
  children?: ReactNode;
}

const TONES = {
  info: 'bg-blue-wash [&_h2]:text-blue',
  warning: 'bg-warn-wash [&_h2]:text-warn',
  problem: 'bg-live-wash [&_h2]:text-live',
};

export function Notice({ title, tone = 'info', children }: NoticeProps) {
  return (
    <section role={tone === 'info' ? 'status' : 'alert'} className={cn('rounded-lg px-4 py-3', TONES[tone])}>
      <h2 className="font-semibold">{title}</h2>
      {children && <div className="mt-0.5">{children}</div>}
    </section>
  );
}
