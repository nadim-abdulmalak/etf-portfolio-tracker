import * as ToggleGroup from '@radix-ui/react-toggle-group';
import { cn } from '@/lib/utils';

/** One choice from a few, all visible at once. Announced as a radio group. */
export function Segmented({ value, onChange, options, className, itemClassName, ...props }) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      // Radix sends '' when the current choice is pressed again; there is always one.
      onValueChange={(v) => v && onChange(v)}
      className={cn('inline-flex rounded-lg bg-muted p-1', className)}
      {...props}
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          className={cn(
            'focus-ring h-10 min-w-[2.5rem] flex-auto whitespace-nowrap rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground md:h-8',
            'data-[state=on]:bg-raised data-[state=on]:text-foreground data-[state=on]:shadow-sm',
            itemClassName,
            o.className
          )}
        >
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
