// Central configuration. Change the API address via VITE_API_BASE_URL.
// Production builds default to same-origin "/api/v1"; local dev/tests default to 127.0.0.1:8000.
export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.PROD ? "/api/v1" : "http://127.0.0.1:8000/api/v1");

export const APP_NAME = "Al-Shifa";
export const APP_SUBTITLE = "Hospital Workflow System";

export const ROLES = {
  ADMIN: "Admin",
  RECEPTIONIST: "Receptionist",
  DOCTOR: "Doctor",
  LAB_ASSISTANT: "Lab Assistant",
  PATHOLOGIST: "Pathologist",
  PHARMACY: "Pharmacy Assistant",
  PRINTING: "Printing Assistant",
};

export const ALL_ROLES = Object.values(ROLES);
const CLINICAL_FRONT_DESK = [ROLES.ADMIN, ROLES.RECEPTIONIST, ROLES.DOCTOR];
const BILLING_ROLES = [ROLES.ADMIN, ROLES.RECEPTIONIST];
const LAB_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.LAB_ASSISTANT, ROLES.PATHOLOGIST];
const PHARMACY_ROLES = [ROLES.ADMIN, ROLES.PHARMACY];

export const VISIT_TRANSITIONS = {
  Receptionist: {
    [ROLES.RECEPTIONIST]: ["With Doctor"],
  },
  Visits: {
    [ROLES.RECEPTIONIST]: ["With Doctor"],
  },
  "With Doctor": {
    [ROLES.DOCTOR]: ["Lab Tests", "Pharmacy", "Printing"],
  },
  "Lab Tests": {
    [ROLES.LAB_ASSISTANT]: ["With Doctor"],
    [ROLES.PATHOLOGIST]: ["With Doctor"],
  },
  Pharmacy: {
    [ROLES.PHARMACY]: ["Printing", "Completed"],
  },
  Printing: {
    [ROLES.PRINTING]: ["Completed"],
  },
  Completed: {},
};

export function allowedVisitTransitions(currentStatus, role) {
  return VISIT_TRANSITIONS[currentStatus]?.[role] || [];
}

// Navigation is for user experience only; the backend enforces permissions.
export const NAV = [
  { key: "dashboard", label: "Dashboard", icon: "bi-grid-1x2", to: "/dashboard", roles: ALL_ROLES, group: "Workspace" },
  { key: "patients", label: "Patients", icon: "bi-person-vcard", to: "/patients", roles: CLINICAL_FRONT_DESK, group: "Workspace" },
  { key: "appointments", label: "Appointments", icon: "bi-calendar2-check", to: "/appointments", roles: CLINICAL_FRONT_DESK, group: "Workspace" },
  { key: "visits", label: "Visits", icon: "bi-clipboard2-pulse", to: "/visits", roles: ALL_ROLES, group: "Workspace" },
  { key: "billing", label: "Billing", icon: "bi-receipt-cutoff", to: "/billing", roles: BILLING_ROLES, group: "Workspace" },

  { key: "consultations", label: "Consultations", icon: "bi-file-medical", to: "/consultations", roles: [ROLES.DOCTOR], group: "Clinical" },
  { key: "prescriptions", label: "Prescriptions", icon: "bi-prescription2", to: "/prescriptions", roles: [ROLES.DOCTOR], group: "Clinical" },
  { key: "laboratory", label: "Laboratory", icon: "bi-eyedropper", to: "/laboratory", roles: LAB_ROLES, group: "Diagnostics & Pharmacy" },
  { key: "pharmacy", label: "Pharmacy", icon: "bi-capsule", to: "/pharmacy", roles: PHARMACY_ROLES, group: "Diagnostics & Pharmacy" },
  { key: "printing", label: "Printing Queue", icon: "bi-printer", to: "/printing", roles: [ROLES.PRINTING], group: "Diagnostics & Pharmacy" },

  { key: "users", label: "User Management", icon: "bi-people", to: "/users", roles: [ROLES.ADMIN], group: "Administration" },
  { key: "doctors", label: "Doctors & Fees", icon: "bi-person-badge", to: "/doctors", roles: [ROLES.ADMIN], group: "Administration" },
  { key: "departments", label: "Departments", icon: "bi-diagram-3", to: "/departments", roles: [ROLES.ADMIN], group: "Administration" },
  { key: "audit", label: "Audit Logs", icon: "bi-shield-check", to: "/audit", roles: [ROLES.ADMIN], group: "Administration" },

  { key: "profile", label: "My Profile", icon: "bi-person-circle", to: "/profile", roles: ALL_ROLES, group: "Account" },
];

export const ROUTE_ROLES = {
  patients: CLINICAL_FRONT_DESK,
  appointments: CLINICAL_FRONT_DESK,
  visits: ALL_ROLES,
  billing: BILLING_ROLES,
  consultations: [ROLES.DOCTOR],
  prescriptions: [ROLES.DOCTOR],
  laboratory: LAB_ROLES,
  pharmacy: PHARMACY_ROLES,
  printing: [ROLES.PRINTING],
  users: [ROLES.ADMIN],
  doctors: [ROLES.ADMIN],
  departments: [ROLES.ADMIN],
  audit: [ROLES.ADMIN],
  profile: ALL_ROLES,
};
