import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ConfirmDialog } from './confirm-dialog'

describe('ConfirmDialog', () => {
  it('renders title, description, and action labels when open', () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Cancel appointment?"
        description="The slot will become available again."
        confirmLabel="Yes, cancel"
        cancelLabel="Keep it"
        onConfirm={() => {}}
      />,
    )
    expect(screen.getByText('Cancel appointment?')).toBeInTheDocument()
    expect(
      screen.getByText('The slot will become available again.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Yes, cancel' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Keep it' })).toBeInTheDocument()
  })

  it('calls onConfirm when the confirm action is clicked', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Deactivate?"
        onConfirm={onConfirm}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('calls onOpenChange(false) when cancel is clicked', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Deactivate?"
        onConfirm={() => {}}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('disables both actions while loading', () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Deactivate?"
        onConfirm={() => {}}
        isLoading
      />,
    )
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  })
})
