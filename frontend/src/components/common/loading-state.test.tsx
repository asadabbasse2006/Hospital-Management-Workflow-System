import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { LoadingState } from './loading-state'

describe('LoadingState', () => {
  it('renders a labelled status region for the spinner variant', () => {
    render(<LoadingState label="Fetching patients…" />)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Fetching patients…')
  })

  it('renders skeleton rows when rows/columns are provided', () => {
    const { container } = render(
      <LoadingState label="Loading rows" rows={3} columns={4} />,
    )
    expect(screen.getByRole('status')).toHaveAccessibleName('Loading rows')
    expect(container.querySelectorAll('.animate-pulse')).toHaveLength(12)
  })
})
