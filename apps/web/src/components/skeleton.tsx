import { cn } from '@/lib/cn';

/** Placeholder lines in the shape of what is loading. Not announced; the content that follows is. */
export const Skeleton = ({ className }: { className?: string }) => (
  <div aria-hidden="true" className={cn('animate-skeleton h-4 rounded-sm bg-raised', className)} />
);
