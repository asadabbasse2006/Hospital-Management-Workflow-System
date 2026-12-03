import { useState } from 'react'
import { Moon, Sun } from 'lucide-react'

import { ConfirmDialog } from '@/components/common/confirm-dialog'
import type { DataTableColumn } from '@/components/common/data-table'
import { DataTable } from '@/components/common/data-table'
import { EmptyState } from '@/components/common/empty-state'
import { FormField } from '@/components/common/form-field'
import { LoadingState } from '@/components/common/loading-state'
import { PageHeader } from '@/components/common/page-header'
import { SearchInput } from '@/components/common/search-input'
import { StatusBadge } from '@/components/common/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useTheme } from '@/hooks/use-theme'

/**
 * Temporary design-system preview (Phase 2, Batch 1).
 *
 * Visual verification only — not a dashboard. Demonstrates the token
 * foundation: palette, type scale, controls, surfaces, and semantic
 * workflow-status badges in both light and dark themes.
 */

const PALETTE: { name: string; token: string; className: string }[] = [
  { name: 'Primary (navy)', token: '--primary', className: 'bg-primary' },
  { name: 'Background', token: '--background', className: 'bg-background ring-1 ring-border' },
  { name: 'Card', token: '--card', className: 'bg-card ring-1 ring-border' },
  { name: 'Muted', token: '--muted', className: 'bg-muted' },
  { name: 'Secondary', token: '--secondary', className: 'bg-secondary' },
  { name: 'Accent', token: '--accent', className: 'bg-accent' },
  { name: 'Success', token: '--success', className: 'bg-success' },
  { name: 'Warning', token: '--warning', className: 'bg-warning' },
  { name: 'Info', token: '--info', className: 'bg-info' },
  { name: 'Destructive', token: '--destructive', className: 'bg-destructive' },
]

const STATUSES = [
  'Pending',
  'Booked',
  'Arrived',
  'Completed',
  'In Progress',
  'Cancelled',
  'Active',
  'Inactive',
  'Draft',
  'Issued',
  'Partially Dispensed',
  'Paid',
  'Unpaid',
  'Received',
  'Finalized',
  'Ordered',
  'Emergency',
  'With Doctor',
  'Lab Tests',
  'Pharmacy',
  'Printing',
]

const BUTTON_VARIANTS = [
  'default',
  'secondary',
  'outline',
  'ghost',
  'destructive',
  'link',
] as const

const BUTTON_SIZES = ['default', 'sm', 'lg', 'icon'] as const

/** Fictional rows for the DataTable demo — not real records. */
interface DemoRow {
  id: string
  name: string
  department: string
  status: string
  scheduled: string
}

const DEMO_ROWS: DemoRow[] = [
  {
    id: 'demo-1',
    name: 'Ayesha Khan',
    department: 'Cardiology',
    status: 'Booked',
    scheduled: '09:30',
  },
  {
    id: 'demo-2',
    name: 'Bilal Ahmed',
    department: 'General Medicine',
    status: 'In Progress',
    scheduled: '10:15',
  },
  {
    id: 'demo-3',
    name: 'Sara Malik',
    department: 'Pediatrics',
    status: 'Completed',
    scheduled: '11:00',
  },
]

const DEMO_COLUMNS: DataTableColumn<DemoRow>[] = [
  { id: 'name', header: 'Name', cell: (row) => row.name },
  { id: 'department', header: 'Department', cell: (row) => row.department },
  {
    id: 'status',
    header: 'Status',
    cell: (row) => <StatusBadge status={row.status} />,
  },
  { id: 'scheduled', header: 'Scheduled', cell: (row) => row.scheduled },
]

export function DesignSystemPage() {
  const { isDark, toggle } = useTheme()
  const [search, setSearch] = useState('')
  const [tableMode, setTableMode] = useState<'data' | 'loading' | 'empty'>(
    'data',
  )
  const [dialogOpen, setDialogOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Design System"
        description="Token foundation and shared component preview — colors, type, controls, statuses, and common UI patterns. Not a functional dashboard."
        breadcrumbs={[
          { label: 'Dashboard', to: '/' },
          { label: 'Design System' },
        ]}
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggle}
            aria-label={
              isDark ? 'Switch to light theme' : 'Switch to dark theme'
            }
            aria-pressed={isDark}
          >
            {isDark ? <Sun /> : <Moon />}
            {isDark ? 'Light mode' : 'Dark mode'}
          </Button>
        }
      />

      {/* ---------- Color palette ---------- */}
      <section className="flex flex-col gap-3">
        <h2 className="text-section-title">Color palette</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {PALETTE.map((swatch) => (
            <div
              key={swatch.token}
              className="flex flex-col overflow-hidden rounded-lg border border-border bg-card"
            >
              <div className={`h-16 w-full ${swatch.className}`} />
              <div className="flex flex-col gap-0.5 px-3 py-2">
                <span className="text-label text-foreground">{swatch.name}</span>
                <code className="text-metadata text-muted-foreground">
                  {swatch.token}
                </code>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ---------- Typography ---------- */}
      <section className="flex flex-col gap-3">
        <h2 className="text-section-title">Typography</h2>
        <Card>
          <CardContent className="flex flex-col gap-3">
            <p className="text-page-title">Page title — text-page-title</p>
            <p className="text-section-title">Section heading — text-section-title</p>
            <p className="text-card-title">Card title — text-card-title</p>
            <p className="text-base">
              Body text — Tailwind <code>text-base</code>, the default reading
              size for clinical content.
            </p>
            <p className="text-sm">
              Small body / table content — <code>text-sm</code>.
            </p>
            <label className="text-label" htmlFor="typography-demo">
              Form label — text-label
            </label>
            <Input
              id="typography-demo"
              placeholder="Helper and placeholder text use muted foreground"
            />
            <p className="text-helper text-muted-foreground">
              Helper text — text-helper + muted-foreground.
            </p>
            <p className="text-metadata text-muted-foreground">
              Metadata — text-metadata + muted-foreground (timestamps, IDs,
              counts).
            </p>
          </CardContent>
        </Card>
      </section>

      {/* ---------- Buttons ---------- */}
      <section className="flex flex-col gap-3">
        <h2 className="text-section-title">Buttons</h2>
        <Card>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {BUTTON_VARIANTS.map((variant) => (
                <Button key={variant} variant={variant}>
                  {variant}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {BUTTON_SIZES.map((size) =>
                size === 'icon' ? (
                  <Button key={size} size={size} aria-label="Icon button">
                    <Sun />
                  </Button>
                ) : (
                  <Button key={size} size={size} variant="secondary">
                    {size}
                  </Button>
                ),
              )}
              <Button disabled>Disabled</Button>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* ---------- Inputs & cards ---------- */}
      <section className="grid gap-3 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h2 className="text-section-title">Inputs</h2>
          <Card>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="demo-name" className="text-label">
                  Full name
                </label>
                <Input id="demo-name" placeholder="e.g. Dr. Ayesha Khan" />
                <p className="text-helper text-muted-foreground">
                  Required field — helper text style.
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="demo-disabled" className="text-label">
                  Department
                </label>
                <Input
                  id="demo-disabled"
                  defaultValue="Cardiology"
                  disabled
                />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-3">
          <h2 className="text-section-title">Cards</h2>
          <Card>
            <CardHeader>
              <CardTitle>Visit summary</CardTitle>
              <CardDescription>
                Card description uses muted helper styling.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm">
                Cards are the primary surface for grouped clinical and
                administrative content.
              </p>
            </CardContent>
            <CardFooter className="gap-2">
              <Button size="sm">Primary action</Button>
              <Button size="sm" variant="outline">
                Secondary
              </Button>
            </CardFooter>
          </Card>
          <Card size="sm">
            <CardHeader>
              <CardTitle>Compact card</CardTitle>
              <CardDescription>size=&quot;sm&quot; variant.</CardDescription>
            </CardHeader>
          </Card>
        </div>
      </section>

      {/* ---------- Badges & statuses ---------- */}
      <section className="flex flex-col gap-3">
        <h2 className="text-section-title">Badges &amp; workflow statuses</h2>
        <Card>
          <CardContent className="flex flex-col gap-4">
            <div>
              <p className="text-label mb-2">Badge variants</p>
              <div className="flex flex-wrap gap-2">
                <Badge>Default</Badge>
                <Badge variant="secondary">Secondary</Badge>
                <Badge variant="outline">Outline</Badge>
                <Badge variant="destructive">Destructive</Badge>
                <Badge variant="ghost">Ghost</Badge>
                <Badge variant="link">Link</Badge>
              </div>
            </div>
            <div>
              <p className="text-label mb-2">Semantic workflow statuses</p>
              <div className="flex flex-wrap gap-2">
                {STATUSES.map((status) => (
                  <StatusBadge key={status} status={status} />
                ))}
                <StatusBadge status="Some Future Status" />
              </div>
              <p className="text-helper mt-2 text-muted-foreground">
                Unknown statuses render with a neutral fallback.
              </p>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* ---------- Common components ---------- */}
      <section className="flex flex-col gap-3">
        <h2 className="text-section-title">Common components</h2>

        {/* SearchInput + FormField */}
        <div className="grid gap-3 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Search input</CardTitle>
              <CardDescription>
                Controlled field with icon and clear action.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <SearchInput
                value={search}
                onValueChange={setSearch}
                placeholder="Search patients or staff…"
                aria-label="Search patients or staff"
              />
              <p className="text-metadata text-muted-foreground">
                Current value: {search || '(empty)'}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Form field — validation</CardTitle>
              <CardDescription>
                Label, required marker, helper text, and error wiring.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <FormField
                label="Patient ID"
                htmlFor="demo-patient-id"
                required
                helperText="Shown on printed reports."
                error="Patient ID is required."
              >
                <Input id="demo-patient-id" placeholder="e.g. PT-0001" />
              </FormField>
              <FormField
                label="Notes"
                htmlFor="demo-notes"
                helperText="Optional free-text notes."
              >
                <Input id="demo-notes" placeholder="Optional" />
              </FormField>
            </CardContent>
          </Card>
        </div>

        {/* DataTable */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>Data table</CardTitle>
              <CardDescription>
                Column definitions, loading skeletons, and empty state.
                Fictional sample rows.
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={tableMode === 'data' ? 'default' : 'outline'}
                onClick={() => setTableMode('data')}
              >
                Data
              </Button>
              <Button
                size="sm"
                variant={tableMode === 'loading' ? 'default' : 'outline'}
                onClick={() => setTableMode('loading')}
              >
                Loading
              </Button>
              <Button
                size="sm"
                variant={tableMode === 'empty' ? 'default' : 'outline'}
                onClick={() => setTableMode('empty')}
              >
                Empty
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <DataTable
              columns={DEMO_COLUMNS}
              data={tableMode === 'empty' ? [] : DEMO_ROWS}
              isLoading={tableMode === 'loading'}
              getRowKey={(row) => row.id}
              caption="Fictional appointment rows for design-system preview"
            />
          </CardContent>
        </Card>

        {/* EmptyState + LoadingState */}
        <div className="grid gap-3 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Empty state</CardTitle>
              <CardDescription>
                Centered placeholder with optional action.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <EmptyState
                title="No appointments found"
                description="Try adjusting your filters or search terms."
                action={
                  <Button size="sm" variant="outline">
                    Clear filters
                  </Button>
                }
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Loading state</CardTitle>
              <CardDescription>
                Spinner and skeleton patterns share one component.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <LoadingState label="Fetching records…" />
              <LoadingState label="Loading table rows" rows={3} columns={4} />
            </CardContent>
          </Card>
        </div>

        {/* Dialogs */}
        <Card>
          <CardHeader>
            <CardTitle>Dialogs</CardTitle>
            <CardDescription>
              Standard dialog and destructive-action confirmation.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="outline">Open dialog</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Visit notes</DialogTitle>
                  <DialogDescription>
                    Example informational dialog — replace with real content
                    per feature.
                  </DialogDescription>
                </DialogHeader>
                <p className="text-sm text-muted-foreground">
                  Dialogs trap focus, close on Escape/backdrop, and restore
                  focus to the trigger.
                </p>
                <DialogFooter>
                  <Button onClick={() => setDialogOpen(false)}>Done</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Button variant="destructive" onClick={() => setConfirmOpen(true)}>
              Deactivate staff…
            </Button>
            <ConfirmDialog
              open={confirmOpen}
              onOpenChange={setConfirmOpen}
              title="Deactivate staff account?"
              description="The staff member will lose access immediately. This action can be reversed by an administrator."
              confirmLabel="Deactivate"
              destructive
              onConfirm={() => setConfirmOpen(false)}
            />
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
