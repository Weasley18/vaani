import { Check, ChevronDown } from 'lucide-react';
import { Select as Primitive } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface Option<T extends string> {
  value: T;
  label: string;
  description?: ReactNode;
}

interface SelectProps<T extends string> {
  label: string;
  value: T;
  options: Array<Option<T>>;
  onChange(value: T): void;
  disabled?: boolean;
  className?: string;
}

export function Select<T extends string>({ label, value, options, onChange, disabled, className }: SelectProps<T>) {
  return (
    <Primitive.Root value={value} onValueChange={(next) => onChange(next as T)} disabled={disabled}>
      <Primitive.Trigger
        aria-label={label}
        className={cn(
          'inline-flex h-9 items-center justify-between gap-2 rounded-lg border border-line bg-sheet px-3 text-left whitespace-nowrap transition-colors duration-150 hover:bg-raised max-sm:h-11 disabled:opacity-45',
          className,
        )}
      >
        <span className="truncate">{options.find((option) => option.value === value)?.label}</span>
        <Primitive.Icon>
          <ChevronDown className="size-4 text-muted" />
        </Primitive.Icon>
      </Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content
          position="popper"
          sideOffset={6}
          className="z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-hidden rounded-xl border border-line bg-sheet shadow-lg"
        >
          <Primitive.Viewport className="p-1">
            {options.map((option) => (
              <Primitive.Item
                key={option.value}
                value={option.value}
                className="relative rounded-lg py-1.5 pr-9 pl-3 outline-none select-none data-highlighted:bg-raised"
              >
                <Primitive.ItemText>{option.label}</Primitive.ItemText>
                {option.description && <div className="text-sm text-muted">{option.description}</div>}
                <Primitive.ItemIndicator className="absolute top-2 right-3">
                  <Check className="size-4 text-action" />
                </Primitive.ItemIndicator>
              </Primitive.Item>
            ))}
          </Primitive.Viewport>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
