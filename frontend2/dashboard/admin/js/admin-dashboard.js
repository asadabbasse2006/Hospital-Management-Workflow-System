
"use strict";

/*
 * HWMS Admin Dashboard
 *
 * The frontend is served through VS Code Live Server:
 * http://127.0.0.1:5500
 *
 * FastAPI backend:
 * http://127.0.0.1:8000
 */

const CONFIG = {
    API_BASE_URL: "http://127.0.0.1:8000/api/v1",
    LOGIN_PAGE: "../../login/index.html"
};

const elements = {
    loading: document.getElementById("loadingState"),
    content: document.getElementById("dashboardContent"),
    alert: document.getElementById("dashboardAlert"),
    adminName: document.getElementById("adminName"),
    welcomeName: document.getElementById("welcomeName"),
    adminRole: document.getElementById("adminRole"),
    refreshButton: document.getElementById("refreshButton"),
    logoutButton: document.getElementById("logoutButton"),
    menuToggle: document.getElementById("menuToggle"),
    sidebar: document.getElementById("sidebar")
};

let csrfToken = null;


/* -------------------------------------------------------
   API helper
------------------------------------------------------- */

async function apiRequest(endpoint, options = {}) {
    const headers = {
        "Accept": "application/json",
        ...(options.headers || {})
    };

    if (options.body && !headers["Content-Type"]) {
        headers["Content-Type"] = "application/json";
    }

    const response = await fetch(
        `${CONFIG.API_BASE_URL}${endpoint}`,
        {
            ...options,
            headers,
            credentials: "include"
        }
    );

    if (response.status === 401) {
        redirectToLogin("Your session has expired. Please sign in again.");
        throw new Error("Authentication required.");
    }

    if (response.status === 403) {
        throw new Error("You do not have permission to access this resource.");
    }

    if (!response.ok) {
        let detail = `Request failed (${response.status}).`;

        try {
            const data = await response.json();
            detail = data.detail || detail;
        } catch {
            // Keep the generic HTTP error.
        }

        throw new Error(detail);
    }

    if (response.status === 204) {
        return null;
    }

    return response.json();
}


/* -------------------------------------------------------
   Page states
------------------------------------------------------- */

function showLoading() {
    elements.loading.classList.remove("d-none");
    elements.content.classList.add("d-none");
    elements.alert.classList.add("d-none");
}

function showDashboard() {
    elements.loading.classList.add("d-none");
    elements.content.classList.remove("d-none");
}

function showError(message) {
    elements.loading.classList.add("d-none");
    elements.content.classList.add("d-none");

    elements.alert.textContent = message;
    elements.alert.className = "alert alert-danger";
}

function redirectToLogin(message) {
    if (message) {
        sessionStorage.setItem("hwms_login_message", message);
    }

    window.location.replace(CONFIG.LOGIN_PAGE);
}


/* -------------------------------------------------------
   Authentication and authorization
------------------------------------------------------- */

async function loadCurrentUser() {
    const user = await apiRequest("/auth/me");

    if (user.role !== "Admin") {
        window.location.replace("../../login/index.html");
        throw new Error("Administrator access is required.");
    }

    const displayName = user.full_name || user.username || "Administrator";

    elements.adminName.textContent = displayName;
    elements.welcomeName.textContent = displayName;
    elements.adminRole.textContent = user.role;

    return user;
}

async function loadCsrfToken() {
    const data = await apiRequest("/auth/csrf");
    csrfToken = data.csrf_token;
}


/* -------------------------------------------------------
   Dashboard data
------------------------------------------------------- */

function formatNumber(value) {
    return new Intl.NumberFormat("en-PK").format(value ?? 0);
}

function formatCurrency(value) {
    return new Intl.NumberFormat("en-PK", {
        style: "currency",
        currency: "PKR",
        maximumFractionDigits: 2
    }).format(Number(value ?? 0));
}

function updateMetric(id, value, formatter = formatNumber) {
    const element = document.getElementById(id);

    if (element) {
        element.textContent = formatter(value);
    }
}

function renderDashboard(data) {
    updateMetric("totalUsers", data.total_users);
    updateMetric("activeUsers", data.active_users);
    updateMetric("totalDepartments", data.total_departments);
    updateMetric("totalPatients", data.total_patients);

    updateMetric("totalAppointments", data.total_appointments);
    updateMetric("todayAppointments", data.today_appointments);

    updateMetric("totalVisits", data.total_visits);
    updateMetric("activeVisits", data.active_visits);
    updateMetric("completedVisits", data.completed_visits);

    updateMetric(
        "paymentsReceived",
        data.total_payments_received,
        formatCurrency
    );

    updateMetric(
        "outstandingBalance",
        data.outstanding_balance,
        formatCurrency
    );

    const now = new Date();

    document.getElementById("lastUpdated").textContent =
        `Updated at ${now.toLocaleTimeString()}`;
}

async function loadDashboardData() {
    const data = await apiRequest("/dashboard/admin");
    renderDashboard(data);
}


/* -------------------------------------------------------
   Dashboard initialization and refresh
------------------------------------------------------- */

async function initializeDashboard() {
    showLoading();

    try {
        await loadCurrentUser();
        await loadCsrfToken();
        await loadDashboardData();

        showDashboard();
    } catch (error) {
        console.error("Admin dashboard initialization failed:", error);

        if (
            error.message !== "Authentication required." &&
            error.message !== "Administrator access is required."
        ) {
            showError(
                error.message ||
                "Unable to load the dashboard. Please try again."
            );
        }
    }
}

async function refreshDashboard() {
    elements.refreshButton.disabled = true;
    elements.refreshButton.innerHTML =
        '<span class="spinner-border spinner-border-sm"></span>';

    try {
        await loadDashboardData();
    } catch (error) {
        console.error("Dashboard refresh failed:", error);
        showError(error.message);
    } finally {
        elements.refreshButton.disabled = false;
        elements.refreshButton.innerHTML =
            '<i class="bi bi-arrow-clockwise"></i>';
    }
}


/* -------------------------------------------------------
   Logout
------------------------------------------------------- */

async function logout() {
    elements.logoutButton.disabled = true;

    try {
        if (!csrfToken) {
            await loadCsrfToken();
        }

        await apiRequest("/auth/logout", {
            method: "POST",
            headers: {
                "X-CSRF-Token": csrfToken
            }
        });

        window.location.replace(CONFIG.LOGIN_PAGE);
    } catch (error) {
        console.error("Logout failed:", error);

        elements.logoutButton.disabled = false;

        showError(
            "Unable to log out securely. Please refresh and try again."
        );
    }
}


/* -------------------------------------------------------
   Navigation and page events
------------------------------------------------------- */

function initializeNavigation() {
    elements.refreshButton.addEventListener(
        "click",
        refreshDashboard
    );

    elements.logoutButton.addEventListener(
        "click",
        logout
    );

    elements.menuToggle.addEventListener("click", () => {
        elements.sidebar.classList.toggle("show");
    });

    document.querySelectorAll("[data-feature]").forEach(link => {
        link.addEventListener("click", event => {
            event.preventDefault();

            const feature = link.dataset.feature;

            alert(
                `${feature.charAt(0).toUpperCase() + feature.slice(1)} ` +
                "will be connected in the next implementation step."
            );
        });
    });

    document.addEventListener("click", event => {
        if (
            window.innerWidth <= 900 &&
            !elements.sidebar.contains(event.target) &&
            !elements.menuToggle.contains(event.target)
        ) {
            elements.sidebar.classList.remove("show");
        }
    });
}

function initializeDate() {
    const now = new Date();

    document.getElementById("currentDate").textContent =
        now.toLocaleDateString("en-PK", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric"
        });

    document.getElementById("dateDisplay").textContent =
        now.toLocaleDateString("en-PK", {
            day: "numeric",
            month: "long",
            year: "numeric"
        });
}


/* -------------------------------------------------------
   Start application
------------------------------------------------------- */

document.addEventListener("DOMContentLoaded", () => {
    initializeDate();
    initializeNavigation();
    initializeDashboard();
});
