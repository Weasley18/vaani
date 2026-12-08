import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

const VARIANTS = {
  primary: 'bg-action text-on-action hover:bg-[color-mix(in_srgb,var(--action)_88%,var(--ink))]',
  secondary: 'border border-line bg-sheet text-ink hover:bg-raised',
  ghost: 'text-muted hover:bg-raised hover:text-ink',
  danger: 'bg-danger text-on-action hover:bg-[color-mix(in_srgb,var(--danger)_88%,var(--ink))]',
};

const SIZES = {
  md: 'h-9 gap-2 px-3.5 max-sm:h-11',
  icon: 'size-9 justify-center max-sm:size-11',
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
        'inline-flex shrink-0 items-center rounded-lg font-medium whitespace-nowrap transition-colors duration-150 active:opacity-80 disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
}
