import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { PageHeader } from './page-header'

describe('PageHeader', () => {
  it('renders title and description', () => {
    render(
      <MemoryRouter>
        <PageHeader title="Patients" description="Manage patient records" />
      </MemoryRouter>,
    )
    expect(
      screen.getByRole('heading', { name: 'Patients' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Manage patient records')).toBeInTheDocument()
  })

  it('renders breadcrumb links and marks the last crumb as current page', () => {
    render(
      <MemoryRouter>
        <PageHeader
          title="Edit"
          breadcrumbs={[
            { label: 'Home', to: '/' },
            { label: 'Patients', to: '/patients' },
            { label: 'Edit' },
          ]}
        />
      </MemoryRouter>,
    )
    const home = screen.getByRole('link', { name: 'Home' })
    expect(home).toHaveAttribute('href', '/')
    const patients = screen.getByRole('link', { name: 'Patients' })
    expect(patients).toHaveAttribute('href', '/patients')
    // Last crumb renders as BreadcrumbPage (span), not a link
    expect(screen.getByText('Edit', { selector: 'span' })).toBeInTheDocument()
  })

  it('renders the actions slot', () => {
    render(
      <MemoryRouter>
        <PageHeader
          title="Patients"
          actions={<button type="button">Add patient</button>}
        />
      </MemoryRouter>,
    )
    expect(
      screen.getByRole('button', { name: 'Add patient' }),
    ).toBeInTheDocument()
  })
})
