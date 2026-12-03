import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react'

import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

type ControlProps = {
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false'
  'aria-required'?: boolean | 'true' | 'false'
}

export interface FormFieldProps {
  /** Visible label text for the control. */
  label: string
  /**
   * `id` applied to the control and used for the label's `htmlFor`.
   * Automatically injected into a single element child when it has no id.
   */
  htmlFor: string
  required?: boolean
  helperText?: string
  /** Validation message; renders in destructive styling with role="alert". */
  error?: string
  /** A single form control element (Input, Select trigger, Textarea…). */
  children: ReactNode
  className?: string
}

/**
 * Accessible form-field composition: label, control, helper text, and
 * validation error. Wires `htmlFor`/`id`, `aria-describedby`, `aria-invalid`,
 * and `aria-required` onto a single element child automatically.
 */
export function FormField({
  label,
  htmlFor,
  required = false,
  helperText,
  error,
  children,
  className,
}: FormFieldProps) {
  // Helper text is suppressed while an error is shown, so only reference
  // ids that are actually rendered.
  const helperId = helperText && !error ? `${htmlFor}-helper` : undefined
  const errorId = error ? `${htmlFor}-error` : undefined

  const control = isValidElement<ControlProps>(children)
    ? cloneElement(children as ReactElement<ControlProps>, {
        id: children.props.id ?? htmlFor,
        'aria-describedby':
          [children.props['aria-describedby'], helperId, errorId]
            .filter(Boolean)
            .join(' ') || undefined,
        'aria-invalid': error ? true : children.props['aria-invalid'],
        'aria-required': required || undefined,
      })
    : children

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {required && (
          <>
            <span aria-hidden="true" className="text-destructive">
              {' '}
              *
            </span>
            <span className="sr-only"> (required)</span>
          </>
        )}
      </Label>
      {control}
      {helperText && !error && (
        <p id={helperId} className="text-helper text-muted-foreground">
          {helperText}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          role="alert"
          className="text-helper text-destructive"
        >
          {error}
        </p>
      )}
    </div>
  )
}
