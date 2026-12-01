/* =========================================================
   HWMS central configuration.
   Change API_BASE_URL here; no other file hardcodes it.
   Load this file first on every page.
   ========================================================= */
(function (global) {
    "use strict";

    // Frontend root URL, derived from this script's own location so that
    // links work from any page depth (and from file:// or http://).
    var script = document.currentScript;
    var root = script && script.src
        ? script.src.replace(/shared\/js\/config\.js(\?.*)?$/, "")
        : "/";

    global.HWMS_CONFIG = Object.freeze({
        API_BASE_URL: "http://127.0.0.1:8000/api/v1",
        APP_NAME: "Al-Shifa",
        APP_SUBTITLE: "Hospital Workflow System",
        ROOT_URL: root,
        LOGIN_PAGE: "login/index.html",

        // Home dashboard for every known role (paths relative to ROOT_URL).
        ROLE_HOME: Object.freeze({
            "Admin": "dashboard/admin/index.html",
            "Receptionist": "dashboard/receptionist/index.html",
            "Doctor": "dashboard/doctor/index.html",
            "Lab Assistant": "dashboard/laboratory/index.html",
            "Pathologist": "dashboard/laboratory/index.html",
            "Pharmacy Assistant": "dashboard/pharmacy/index.html",
            "Printing Assistant": "dashboard/printing/index.html"
        }),

        // Navigation. Items only appear for the listed roles. This is for
        // user experience only; the backend remains the authority.
        // Patients and Appointments role lists mirror the checks already
        // present in the uploaded pages (backend confirmation recommended).
        NAV: Object.freeze([
            { key: "dashboard", label: "Dashboard", icon: "bi-grid-1x2", group: "Workspace", home: true },
            { key: "patients", label: "Patients", icon: "bi-person-vcard", group: "Workspace",
              href: "patients/index.html", roles: ["Admin", "Receptionist", "Doctor"] },
            { key: "appointments", label: "Appointments", icon: "bi-calendar2-check", group: "Workspace",
              href: "appointments/index.html", roles: ["Admin", "Receptionist", "Doctor"] },
            { key: "users", label: "User Management", icon: "bi-people", group: "Administration",
              href: "users/index.html", roles: ["Admin"] },
            { key: "departments", label: "Departments", icon: "bi-diagram-3", group: "Administration",
              href: "departments/index.html", roles: ["Admin"] }
        ])
    });
})(window);
