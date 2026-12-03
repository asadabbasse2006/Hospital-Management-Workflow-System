import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { EmptyState } from './empty-state'

describe('EmptyState', () => {
  it('renders default title', () => {
    render(<EmptyState />)
    expect(screen.getByText('No records found')).toBeInTheDocument()
  })

  it('renders custom title, description, and action', () => {
    render(
      <EmptyState
        title="No lab orders"
        description="Orders appear here once tests are prescribed."
        action={<button type="button">New order</button>}
      />,
    )
    expect(screen.getByText('No lab orders')).toBeInTheDocument()
    expect(
      screen.getByText('Orders appear here once tests are prescribed.'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'New order' }),
    ).toBeInTheDocument()
  })
})
