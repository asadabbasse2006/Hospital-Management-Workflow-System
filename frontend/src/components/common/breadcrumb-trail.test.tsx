import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { BreadcrumbTrail } from './breadcrumb-trail'

function renderTrail(crumbs: Parameters<typeof BreadcrumbTrail>[0]['crumbs'], opts?: { mobile?: boolean }) {
  return render(
    <MemoryRouter>
      <BreadcrumbTrail crumbs={crumbs} mobileCurrentOnly={opts?.mobile} />
    </MemoryRouter>,
  )
}

describe('BreadcrumbTrail', () => {
  it('renders the breadcrumb navigation landmark', () => {
    renderTrail([{ label: 'Patients' }])
    expect(
      screen.getByRole('navigation', { name: 'breadcrumb' }),
    ).toBeInTheDocument()
  })

  it('renders linked ancestors and marks the last crumb as current page', () => {
    renderTrail([
      { label: 'Patient Services' },
      { label: 'Patients', to: '/patients' },
      { label: 'Edit' },
    ])
    const link = screen.getByRole('link', { name: 'Patients' })
    expect(link).toHaveAttribute('href', '/patients')
    const current = screen.getByText('Edit')
    expect(current).toHaveAttribute('aria-current', 'page')
  })

  it('renders plain text for middle crumbs without a target', () => {
    renderTrail([
      { label: 'Patient Services' },
      { label: 'Patients' },
    ])
    // Middle crumb is text, not a link
    expect(screen.queryByRole('link', { name: 'Patient Services' })).not.toBeInTheDocument()
    expect(screen.getByText('Patient Services')).toBeInTheDocument()
  })

  it('applies mobile-hiding classes to ancestors and separators when mobileCurrentOnly', () => {
    const { container } = renderTrail(
      [
        { label: 'Clinical' },
        { label: 'Laboratory' },
      ],
      { mobile: true },
    )
    // Ancestor crumb wrapper is hidden below sm
    const ancestor = screen.getByText('Clinical').closest('span.contents')
    expect(ancestor?.className).toContain('max-sm:hidden')
    // Separators are hidden on mobile too (no leading chevron)
    const separators = container.querySelectorAll(
      '[data-slot="breadcrumb-separator"]',
    )
    expect(separators.length).toBeGreaterThan(0)
    separators.forEach((sep) =>
      expect(sep.className).toContain('max-sm:hidden'),
    )
  })
})
