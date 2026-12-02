// Central configuration. Change the API address here or via VITE_API_BASE_URL.
export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000/api/v1";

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

// Navigation is for user experience only; the backend enforces permissions.
// Patients/Appointments role lists mirror the checks in the original pages
// (backend confirmation recommended).
export const NAV = [
  { key: "dashboard", label: "Dashboard", icon: "bi-grid-1x2", to: "/dashboard", roles: ALL_ROLES, group: "Workspace" },
  { key: "patients", label: "Patients", icon: "bi-person-vcard", to: "/patients", roles: CLINICAL_FRONT_DESK, group: "Workspace" },
  { key: "appointments", label: "Appointments", icon: "bi-calendar2-check", to: "/appointments", roles: CLINICAL_FRONT_DESK, group: "Workspace" },
  { key: "users", label: "User Management", icon: "bi-people", to: "/users", roles: [ROLES.ADMIN], group: "Administration" },
  { key: "departments", label: "Departments", icon: "bi-diagram-3", to: "/departments", roles: [ROLES.ADMIN], group: "Administration" },
    {
  key: "consultations",
  label: "Consultations",
  icon: "bi-file-medical",
  to: "/consultations",
  roles: [ROLES.DOCTOR],
  group: "Clinical",
},
];

export const ROUTE_ROLES = {
  patients: CLINICAL_FRONT_DESK,
  appointments: CLINICAL_FRONT_DESK,
  users: [ROLES.ADMIN],
  departments: [ROLES.ADMIN],
  consultations: [ROLES.DOCTOR],
};
