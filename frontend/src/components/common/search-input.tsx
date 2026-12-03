import { Search, X } from 'lucide-react'
import type { ComponentProps } from 'react'

import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export interface SearchInputProps
  extends Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> {
  value: string
  /** Called with the new string value on every edit and on clear. */
  onValueChange: (value: string) => void
}

/**
 * Controlled search field with a leading search icon and a clear button.
 * Pass `aria-label` (or associate a visible label via `id` + `<Label>`)
 * so the field has an accessible name.
 */
export function SearchInput({
  value,
  onValueChange,
  placeholder = 'Search…',
  disabled,
  className,
  ...props
}: SearchInputProps) {
  return (
    <div className={cn('relative', className)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        aria-label="Search"
        className="pl-8 pr-8 [&::-webkit-search-cancel-button]:appearance-none"
        onChange={(event) => onValueChange(event.target.value)}
        {...props}
      />
      {value && !disabled && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onValueChange('')}
          className="absolute right-1.5 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      )}
    </div>
  )
}
