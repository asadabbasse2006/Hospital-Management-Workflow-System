import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { DataTable, type DataTableColumn } from './data-table'

interface Row {
  id: string
  name: string
}

const columns: DataTableColumn<Row>[] = [
  { id: 'name', header: 'Name', cell: (row) => row.name },
  { id: 'id', header: 'ID', cell: (row) => row.id },
]

describe('DataTable', () => {
  it('renders column headers and data rows', () => {
    render(
      <DataTable
        columns={columns}
        data={[
          { id: '1', name: 'Alice' },
          { id: '2', name: 'Bob' },
        ]}
      />,
    )
    expect(screen.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'ID' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Alice' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Bob' })).toBeInTheDocument()
  })

  it('renders a loading skeleton instead of rows while loading', () => {
    render(
      <DataTable
        columns={columns}
        data={[{ id: '1', name: 'Alice' }]}
        isLoading
        loadingRows={3}
      />,
    )
    // Headers remain, data rows are replaced by skeleton placeholders
    expect(screen.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument()
    expect(screen.queryByRole('cell', { name: 'Alice' })).not.toBeInTheDocument()
    expect(document.querySelectorAll('.animate-pulse')).toHaveLength(6)
  })

  it('renders the default empty state when there is no data', () => {
    render(<DataTable columns={columns} data={[]} />)
    expect(screen.getByText('No records found')).toBeInTheDocument()
  })

  it('renders a custom empty state', () => {
    render(
      <DataTable
        columns={columns}
        data={[]}
        emptyState={<div>No patients match your search</div>}
      />,
    )
    expect(screen.getByText('No patients match your search')).toBeInTheDocument()
  })
})
