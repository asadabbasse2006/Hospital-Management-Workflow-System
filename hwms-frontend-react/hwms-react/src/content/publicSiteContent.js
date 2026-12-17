import { APP_NAME, APP_SUBTITLE } from "../config";

/**
 * Neutral public website content configuration.
 * Replace placeholder strings below with official hospital details when deploying
 * for a specific facility. No clinical facts, doctor names, addresses, or phone
 * numbers are fabricated here.
 */
export const PUBLIC_SITE_CONTENT = {
  brand: {
    name: APP_NAME,
    tagline: "Patient Care & Clinical Services",
    systemLabel: APP_SUBTITLE,
  },
  navLinks: [
    { id: "home", label: "Home", href: "#home" },
    { id: "about", label: "About", href: "#about" },
    { id: "services", label: "Services", href: "#services" },
    { id: "contact", label: "Contact", href: "#contact" },
  ],
  hero: {
    badge: "Coordinated Patient Care",
    heading: "Compassionate, Organized Healthcare for Every Visit",
    introduction:
      "Welcome to our hospital portal. We support patients and families with structured outpatient consultations, verified diagnostic services, and coordinated clinical care.",
    imageSrc: "/hospital-hero.svg",
    imageAlt: "Illustration of the hospital campus and patient care facility",
    highlights: [
      {
        icon: "bi-clipboard2-pulse",
        title: "Structured Care Workflow",
        text: "Coordinated patient journey from registration through consultation, diagnostics, and discharge.",
      },
      {
        icon: "bi-shield-check",
        title: "Protected Medical Records",
        text: "Role-based clinical access and audited health record handling for patient privacy.",
      },
    ],
  },
  about: {
    eyebrow: "About the Hospital",
    heading: "Designed Around Safe, Reliable Patient Care",
    summary:
      "Our facility brings front-desk reception, medical consultations, laboratory diagnostics, and pharmacy dispensing together in one coordinated clinical workflow so every visit stays clear and well-documented.",
    pillars: [
      {
        icon: "bi-person-hearts",
        title: "Patient-Centered Visits",
        description:
          "Clear arrival, appointment, and consultation steps designed to minimize confusion and support continuity of care.",
      },
      {
        icon: "bi-patch-check",
        title: "Verified Diagnostics",
        description:
          "Multi-step specimen tracking and pathologist verification before diagnostic reports are finalized for clinical review.",
      },
      {
        icon: "bi-lock",
        title: "Confidentiality & Accountability",
        description:
          "Strict staff authentication, session security, and audit controls safeguard clinical information at every stage.",
      },
    ],
  },
  services: {
    eyebrow: "Healthcare Services",
    heading: "Core Clinical & Patient Support Services",
    subtitle:
      "General healthcare services supported across our outpatient and diagnostic departments. Replace or expand this list with facility-specific specialties as needed.",
    items: [
      {
        icon: "bi-calendar2-check",
        title: "Patient Registration & Appointments",
        description:
          "Front-desk support for new patient registration, scheduled appointments, and arrival check-in.",
      },
      {
        icon: "bi-file-medical",
        title: "Outpatient Consultations",
        description:
          "Clinical evaluations, medical history review, treatment planning, and follow-up care coordination.",
      },
      {
        icon: "bi-eyedropper",
        title: "Diagnostic Laboratory",
        description:
          "Ordered laboratory testing with specimen collection tracking and verified diagnostic reporting.",
      },
      {
        icon: "bi-capsule",
        title: "Pharmacy & Dispensing",
        description:
          "In-house prescription review and medication dispensing aligned directly with clinical consultations.",
      },
      {
        icon: "bi-printer",
        title: "Clinical Summaries & Reports",
        description:
          "Printed prescriptions, visit slips, and finalized diagnostic reports for patients and referring clinicians.",
      },
      {
        icon: "bi-heart-pulse",
        title: "Continuity & Follow-Up Care",
        description:
          "Organized visit records that help care teams review prior consultations and support ongoing treatment.",
      },
    ],
  },
  contact: {
    eyebrow: "Contact & Visit Information",
    heading: "Reach Our Reception & Support Desk",
    subtitle:
      "Placeholder contact details are shown below for configuration. Update these fields with official hospital contact information prior to public launch.",
    cards: [
      {
        icon: "bi-geo-alt",
        label: "Hospital Location",
        value: "Main Hospital Campus (Address placeholder)",
        note: "Replace with official street address, city, and directions.",
      },
      {
        icon: "bi-telephone",
        label: "Reception & Appointments",
        value: "Reception phone number placeholder",
        note: "Replace with official main desk and appointment telephone lines.",
      },
      {
        icon: "bi-envelope",
        label: "General Inquiries",
        value: "info@example.org (Email placeholder)",
        note: "Replace with official public inquiry email address.",
      },
      {
        icon: "bi-clock",
        label: "Outpatient & Visiting Hours",
        value: "Outpatient schedule placeholder",
        note: "Replace with official clinic and visiting hours.",
      },
    ],
    emergencyNote:
      "For urgent or life-threatening medical emergencies, please proceed immediately to the nearest emergency medical department or contact local emergency services.",
  },
  footer: {
    notice:
      "Authorized physicians, nurses, laboratory staff, pharmacists, and administrators can access clinical workspaces via the Staff Login button.",
  },
};
