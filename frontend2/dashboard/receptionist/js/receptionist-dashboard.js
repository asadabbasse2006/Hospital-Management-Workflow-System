
"use strict";

const API_BASE = "http://127.0.0.1:8000/api/v1";
const LOGIN_PAGE = "../../login/index.html";

const state = {
    csrfToken: null,
    user: null,
};

const elements = {
    alert: document.getElementById("dashboardAlert"),
    userName: document.getElementById("userName"),
    userRole: document.getElementById("userRole"),
    welcomeName: document.getElementById("welcomeName"),
    todayDate: document.getElementById("todayDate"),
    refreshBtn: document.getElementById("refreshBtn"),
    logoutBtn: document.getElementById("logoutBtn"),
};

function showAlert(message, type = "danger") {
    elements.alert.textContent = message;
    elements.alert.className = `alert alert-${type}`;
}

function hideAlert() {
    elements.alert.textContent = "";
    elements.alert.className = "alert d-none";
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
            // Keep the default error message if response is not JSON.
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

    if (user.role === "Admin") {
        window.location.href = "../admin/index.html";
        return null;
    }

    if (user.role !== "Receptionist") {
        window.location.href = LOGIN_PAGE;
        return null;
    }

    state.user = user;

    const displayName = user.full_name || user.username || "Receptionist";

    elements.userName.textContent = displayName;
    elements.userRole.textContent = user.role;
    elements.welcomeName.textContent = displayName;

    return user;
}

async function loadCsrfToken() {
    const data = await apiRequest("/auth/csrf");
    state.csrfToken = data.csrf_token;
}

function setMetric(id, value) {
    const element = document.getElementById(id);
    element.textContent = Number(value ?? 0).toLocaleString();
}

function renderDashboard(data) {
    setMetric("todayAppointments", data.today_appointments);
    setMetric("arrivedAppointments", data.arrived_appointments);
    setMetric("pendingAppointments", data.pending_appointments);
    setMetric("waitingVisits", data.waiting_visits);
    setMetric("activeVisits", data.active_visits);
    setMetric("completedToday", data.completed_visits_today);

    setMetric("overviewArrived", data.arrived_appointments);
    setMetric("overviewPending", data.pending_appointments);
    setMetric("overviewWaiting", data.waiting_visits);
    setMetric("overviewCompleted", data.completed_visits_today);
}

async function loadDashboard() {
    hideAlert();

    elements.refreshBtn.disabled = true;
    elements.refreshBtn.innerHTML =
        '<span class="spinner-border spinner-border-sm" role="status"></span>';

    try {
        const data = await apiRequest("/dashboard/receptionist");
        renderDashboard(data);
    } catch (error) {
        showAlert(error.message || "Unable to load dashboard data.");
    } finally {
        elements.refreshBtn.disabled = false;
        elements.refreshBtn.innerHTML =
            '<i class="bi bi-arrow-clockwise"></i>';
    }
}

function setTodayDate() {
    const today = new Date();

    elements.todayDate.textContent = today.toLocaleDateString("en-PK", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
    });
}

async function logout() {
    elements.logoutBtn.disabled = true;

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
        showAlert(error.message || "Unable to initialize dashboard.");
    }
}

elements.refreshBtn.addEventListener("click", loadDashboard);
elements.logoutBtn.addEventListener("click", logout);

initializeDashboard();
