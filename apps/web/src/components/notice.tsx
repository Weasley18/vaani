import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface NoticeProps {
  title: string;
  tone?: 'info' | 'warning' | 'problem';
  children?: ReactNode;
}

const TONES = {
  info: 'bg-action-wash [&_h2]:text-action',
  warning: 'bg-warn-wash [&_h2]:text-warn',
  problem: 'bg-danger-wash [&_h2]:text-danger',
};

export function Notice({ title, tone = 'info', children }: NoticeProps) {
  return (
    <section role={tone === 'info' ? 'status' : 'alert'} className={cn('rounded-xl px-4 py-3', TONES[tone])}>
      <h2 className="font-semibold">{title}</h2>
      {children && <div className="mt-0.5">{children}</div>}
    </section>
  );
}
