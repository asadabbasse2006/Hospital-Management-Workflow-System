import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { FormField } from './form-field'
import { Input } from '@/components/ui/input'

describe('FormField', () => {
  it('links the label to the control', () => {
    render(
      <FormField label="Full name" htmlFor="name">
        <Input placeholder="Name" />
      </FormField>,
    )
    expect(screen.getByLabelText('Full name')).toBeInTheDocument()
  })

  it('marks required fields and exposes aria-required on the control', () => {
    render(
      <FormField label="Email" htmlFor="email" required>
        <Input type="email" />
      </FormField>,
    )
    const input = screen.getByLabelText(/Email/)
    expect(input).toHaveAttribute('aria-required', 'true')
    expect(screen.getByText('(required)')).toBeInTheDocument()
  })

  it('renders helper text linked via aria-describedby', () => {
    render(
      <FormField label="Phone" htmlFor="phone" helperText="Include country code.">
        <Input />
      </FormField>,
    )
    const input = screen.getByLabelText('Phone')
    const helper = screen.getByText('Include country code.')
    expect(helper).toHaveAttribute('id', 'phone-helper')
    expect(input).toHaveAttribute('aria-describedby', 'phone-helper')
  })

  it('renders errors with role=alert, aria-invalid, and replaces helper text', async () => {
    const user = userEvent.setup()
    render(
      <FormField
        label="Age"
        htmlFor="age"
        helperText="Must be a positive number."
        error="Age is required."
      >
        <Input />
      </FormField>,
    )
    const input = screen.getByLabelText('Age')
    const error = screen.getByRole('alert')
    expect(error).toHaveTextContent('Age is required.')
    expect(error).toHaveAttribute('id', 'age-error')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAttribute('aria-describedby', 'age-error')
    // helper text is suppressed while an error is shown
    expect(screen.queryByText('Must be a positive number.')).not.toBeInTheDocument()
    await user.type(input, '30')
    expect(input).toHaveValue('30')
  })
})
