import type { VisitStatusTransitionRequest } from './patient-service'

/**
 * Frontend mirror of app/modules/patients/workflow.py::ALLOWED_TRANSITIONS
 * — the backend matrix is authoritative; this exists ONLY to decide which
 * action buttons to render. The backend still validates every PATCH.
 *
 * Shape: current status → role → allowed destination statuses.
 * Verified facts:
 * - Admin has NO transitions (not present in the matrix).
 * - "Receptionist" and "Visits" are both current statuses a Receptionist
 *   can move to "With Doctor".
 * - Emergency priority does not affect permissions.
 * - "Completed" is terminal — no outgoing transitions.
 */
const ALLOWED_TRANSITIONS: Record<
  string,
  Partial<Record<string, readonly string[]>>
> = {
  Receptionist: { Receptionist: ['With Doctor'] },
  Visits: { Receptionist: ['With Doctor'] },
  'With Doctor': {
    Doctor: ['Lab Tests', 'Pharmacy', 'Printing'],
  },
  'Lab Tests': {
    'Lab Assistant': ['With Doctor'],
    Pathologist: ['With Doctor'],
  },
  Pharmacy: { 'Pharmacy Assistant': ['Printing', 'Completed'] },
  Printing: { 'Printing Assistant': ['Completed'] },
  Completed: {},
}

export type VisitTargetStatus = VisitStatusTransitionRequest['status']

/** Destination statuses the role may set on a visit currently in `status`. */
export function allowedTargets(
  currentStatus: string,
  role: string | undefined,
): VisitTargetStatus[] {
  if (!role) return []
  const targets = ALLOWED_TRANSITIONS[currentStatus]?.[role]
  if (!targets) return []
  // Narrow to the backend Literal — the matrix only contains valid targets.
  const valid = new Set<string>([
    'With Doctor',
    'Lab Tests',
    'Pharmacy',
    'Printing',
    'Completed',
  ])
  return targets.filter((t): t is VisitTargetStatus => valid.has(t))
}
