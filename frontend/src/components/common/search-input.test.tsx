import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { SearchInput } from './search-input'

function ControlledSearch(props: Partial<Parameters<typeof SearchInput>[0]>) {
  const [value, setValue] = useState('')
  return (
    <SearchInput
      {...props}
      value={value}
      onValueChange={(v) => {
        setValue(v)
        props.onValueChange?.(v)
      }}
    />
  )
}

describe('SearchInput', () => {
  it('renders with an accessible name', () => {
    render(<SearchInput value="" onValueChange={() => {}} aria-label="Find staff" />)
    expect(screen.getByLabelText('Find staff')).toBeInTheDocument()
  })

  it('calls onValueChange as the user types', async () => {
    const user = userEvent.setup()
    const onValueChange = vi.fn()
    render(<ControlledSearch onValueChange={onValueChange} />)

    const input = screen.getByRole('searchbox')
    await user.type(input, 'cardio')
    expect(onValueChange).toHaveBeenLastCalledWith('cardio')
    expect(input).toHaveValue('cardio')
  })

  it('shows a clear button only when there is a value and clears on click', async () => {
    const user = userEvent.setup()
    render(<ControlledSearch />)

    const input = screen.getByRole('searchbox')
    expect(
      screen.queryByRole('button', { name: 'Clear search' }),
    ).not.toBeInTheDocument()

    await user.type(input, 'lab')
    const clear = screen.getByRole('button', { name: 'Clear search' })
    await user.click(clear)
    expect(input).toHaveValue('')
  })

  it('hides the clear button when disabled', async () => {
    const user = userEvent.setup()
    render(<SearchInput value="abc" onValueChange={() => {}} disabled />)
    await user.type(screen.getByRole('searchbox'), 'x')
    expect(
      screen.queryByRole('button', { name: 'Clear search' }),
    ).not.toBeInTheDocument()
  })
})
