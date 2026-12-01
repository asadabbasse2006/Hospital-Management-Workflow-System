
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
            // Use the default error message.
        }

        throw new Error(message);
    }

    if (response.status === 204) {
        return null;
    }

    return response.json();
}

async function loadCurrentUser() {
    const user = await apiRequest("/auth/me");

    if (user.role !== "Doctor") {
        if (user.role === "Admin") {
            window.location.href = "../admin/index.html";
        } else if (user.role === "Receptionist") {
            window.location.href = "../receptionist/index.html";
        } else {
            window.location.href = LOGIN_PAGE;
        }

        return null;
    }

    state.user = user;

    const displayName = user.full_name || user.username || "Doctor";

    document.getElementById("userName").textContent = displayName;
    document.getElementById("userRole").textContent = user.role;
    document.getElementById("welcomeName").textContent = displayName;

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

function renderDashboard(data) {
    setMetric("activeVisits", data.assigned_active_visits);
    setMetric("pendingConsultations", data.pending_consultations);
    setMetric("completedConsultations", data.completed_consultations);

    setMetric("summaryActive", data.assigned_active_visits);
    setMetric("summaryPending", data.pending_consultations);
    setMetric("summaryCompleted", data.completed_consultations);
}

async function loadDashboard() {
    hideAlert();

    refreshButton.disabled = true;
    refreshButton.innerHTML =
        '<span class="spinner-border spinner-border-sm" role="status"></span>';

    try {
        const data = await apiRequest("/dashboard/doctor");
        renderDashboard(data);
    } catch (error) {
        showAlert(error.message || "Unable to load Doctor Dashboard.");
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
        showAlert(error.message || "Unable to initialize Doctor Dashboard.");
    }
}

refreshButton.addEventListener("click", loadDashboard);
logoutButton.addEventListener("click", logout);

initializeDashboard();
