import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { StatusBadge, statusKey } from './status-badge'

describe('statusKey', () => {
  it('normalizes backend status strings to kebab-case keys', () => {
    expect(statusKey('Partially Dispensed')).toBe('partially-dispensed')
    expect(statusKey('  With Doctor  ')).toBe('with-doctor')
    expect(statusKey('pending_verification')).toBe('pending-verification')
  })
})

describe('StatusBadge', () => {
  it('renders the status label', () => {
    render(<StatusBadge status="Completed" />)
    expect(screen.getByText('Completed')).toBeInTheDocument()
  })

  it('applies the matching status token classes', () => {
    render(<StatusBadge status="Completed" />)
    const badge = screen.getByText('Completed')
    expect(badge.className).toContain('text-status-completed')
    expect(badge.className).toContain('bg-status-completed/10')
  })

  it('is case- and separator-insensitive', () => {
    render(<StatusBadge status="partially_dispensed" />)
    expect(screen.getByText('partially_dispensed').className).toContain(
      'text-status-partially-dispensed',
    )
  })

  it('falls back to neutral styles for unknown statuses', () => {
    render(<StatusBadge status="Quantum Teleportation" />)
    const badge = screen.getByText('Quantum Teleportation')
    expect(badge.className).toContain('text-muted-foreground')
    expect(badge.className).not.toContain('text-status-')
  })
})
