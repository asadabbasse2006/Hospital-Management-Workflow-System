
"use strict";

const API_BASE = "http://127.0.0.1:8000/api/v1";
const LOGIN_PAGE = "../../login/index.html";

const state = {
    csrfToken: null,
    user: null,
};

const alertElement = document.getElementById("dashboardAlert");
const refreshButton = document.getElementById("refreshBtn");
const logoutButton = document.getElementById("logoutBtn");

const metricConfig = {
    items_awaiting_collection: {
        elementId: "itemsAwaitingCollection",
        label: "Items Awaiting Collection",
        roles: ["Lab Assistant"],
    },
    items_specimen_collected: {
        elementId: "itemsSpecimenCollected",
        label: "Specimens Collected",
        roles: ["Lab Assistant"],
    },
    items_pending_verification: {
        elementId: "itemsPendingVerification",
        label: "Items Pending Verification",
        roles: ["Pathologist"],
    },
    items_reverification_requested: {
        elementId: "itemsReverificationRequested",
        label: "Reverification Requested",
        roles: ["Lab Assistant", "Pathologist"],
    },
    items_finalized: {
        elementId: "itemsFinalized",
        label: "Finalized Items",
        roles: ["Pathologist"],
    },
    outstanding_correction_requests: {
        elementId: "outstandingCorrections",
        label: "Outstanding Correction Requests",
        roles: ["Pathologist"],
    },
    completed_correction_requests: {
        elementId: "completedCorrections",
        label: "Completed Correction Requests",
        roles: ["Pathologist"],
    },
};

function showAlert(message, type = "danger") {
    alertElement.textContent = message;
    alertElement.className = `alert alert-${type}`;
}

function hideAlert() {
    alertElement.textContent = "";
    alertElement.className = "alert d-none";
}

async function apiRequest(path, options = {}) {
    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {}),
    };

    if (options.method && options.method !== "GET") {
        if (!state.csrfToken) {
            throw new Error("CSRF token is not available. Please refresh.");
        }

        headers["X-CSRF-Token"] = state.csrfToken;
    }

    const response = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
        credentials: "include",
    });

    if (response.status === 401) {
        window.location.href = LOGIN_PAGE;
        throw new Error("Your session has expired. Please log in again.");
    }

    if (!response.ok) {
        let message = `Request failed (${response.status}).`;

        try {
            const data = await response.json();

            if (data.detail) {
                message = typeof data.detail === "string"
                    ? data.detail
                    : JSON.stringify(data.detail);
            }
        } catch {
            // Keep the default error message.
        }

        throw new Error(message);
    }

    if (response.status === 204) {
        return null;
    }

    return response.json();
}

function redirectForRole(role) {
    const dashboardPages = {
        Admin: "../admin/index.html",
        Receptionist: "../receptionist/index.html",
        Doctor: "../doctor/index.html",
        "Pharmacy Assistant": "../pharmacy/index.html",
    };

    const destination = dashboardPages[role];

    if (destination) {
        window.location.href = destination;
    } else {
        window.location.href = LOGIN_PAGE;
    }
}

async function loadCurrentUser() {
    const user = await apiRequest("/auth/me");

    if (!["Lab Assistant", "Pathologist"].includes(user.role)) {
        redirectForRole(user.role);
        return null;
    }

    state.user = user;

    const displayName = user.full_name || user.username || "Laboratory Staff";

    document.getElementById("userName").textContent = displayName;
    document.getElementById("userRole").textContent = user.role;
    document.getElementById("welcomeName").textContent = displayName;

    const isLabAssistant = user.role === "Lab Assistant";

    document.getElementById("dashboardSubtitle").textContent =
        isLabAssistant
            ? "Department specimen collection and processing overview."
            : "Laboratory verification and correction overview.";

    document.getElementById("welcomeDescription").textContent =
        isLabAssistant
            ? "Review specimens awaiting collection and your department workload."
            : "Review verification tasks and laboratory correction requests.";

    document.getElementById("metricsHeading").textContent =
        isLabAssistant ? "Specimen Collection Workload" : "Verification Workload";

    document.getElementById("metricsDescription").textContent =
        isLabAssistant
            ? "Department-specific collection and specimen status counts."
            : "Verification, finalization, and correction request counts.";

    document.getElementById("summaryDescription").textContent =
        isLabAssistant
            ? "Your department's specimen collection workload."
            : "Your laboratory verification and correction workload.";

    return user;
}

async function loadCsrfToken() {
    const data = await apiRequest("/auth/csrf");
    state.csrfToken = data.csrf_token;
}

function setMetric(elementId, value) {
    document.getElementById(elementId).textContent =
        Number(value ?? 0).toLocaleString();
}

function createSummaryRow(label, value) {
    const row = document.createElement("div");
    row.className = "summary-row";

    const labelElement = document.createElement("span");
    labelElement.textContent = label;

    const valueElement = document.createElement("strong");
    valueElement.textContent = Number(value ?? 0).toLocaleString();

    row.append(labelElement, valueElement);

    return row;
}

function renderDashboard(data) {
    const role = state.user.role;
    const summaryRows = document.getElementById("summaryRows");

    summaryRows.replaceChildren();

    for (const [field, config] of Object.entries(metricConfig)) {
        const card = document.querySelector(`[data-metric="${field}"]`);
        const shouldDisplay = config.roles.includes(role);

        card.classList.toggle("d-none", !shouldDisplay);

        if (!shouldDisplay) {
            continue;
        }

        const value = data[field] ?? 0;

        setMetric(config.elementId, value);
        summaryRows.appendChild(createSummaryRow(config.label, value));
    }
}

async function loadDashboard() {
    hideAlert();

    refreshButton.disabled = true;
    refreshButton.innerHTML =
        '<span class="spinner-border spinner-border-sm" role="status"></span>';

    try {
        const data = await apiRequest("/dashboard/laboratory");
        renderDashboard(data);
    } catch (error) {
        showAlert(error.message || "Unable to load Laboratory Dashboard.");
    } finally {
        refreshButton.disabled = false;
        refreshButton.innerHTML =
            '<i class="bi bi-arrow-clockwise"></i>';
    }
}

function setTodayDate() {
    document.getElementById("todayDate").textContent =
        new Date().toLocaleDateString("en-PK", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
        });
}

async function logout() {
    logoutButton.disabled = true;

    try {
        await apiRequest("/auth/logout", {
            method: "POST",
        });
    } catch (error) {
        console.error("Logout request failed:", error);
    } finally {
        window.location.href = LOGIN_PAGE;
    }
}

async function initializeDashboard() {
    setTodayDate();

    try {
        const user = await loadCurrentUser();

        if (!user) {
            return;
        }

        await loadCsrfToken();
        await loadDashboard();
    } catch (error) {
        showAlert(error.message || "Unable to initialize Laboratory Dashboard.");
    }
}

refreshButton.addEventListener("click", loadDashboard);
logoutButton.addEventListener("click", logout);

initializeDashboard();
