import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

const VARIANTS = {
  primary: 'bg-blue text-on-blue hover:opacity-90',
  secondary: 'border border-line bg-sheet hover:bg-hover',
  ghost: 'text-pencil hover:bg-hover hover:text-ink',
  danger: 'bg-live text-on-blue hover:opacity-90',
};

const SIZES = {
  md: 'h-9 gap-2 px-3.5',
  icon: 'size-9 justify-center',
};

interface ButtonProps extends ComponentProps<'button'> {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
}

export function Button({ variant = 'secondary', size = 'md', className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 items-center rounded-md font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
}
