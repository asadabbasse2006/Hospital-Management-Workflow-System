"use strict";

const $ = (id) => document.getElementById(id);

const elements = {
    loading: $("loadingState"),
    content: $("dashboardContent"),
    alert: $("dashboardAlert"),
    refreshButton: $("refreshButton"),
};

const REFRESH_ICON = '<i class="bi bi-arrow-clockwise" aria-hidden="true"></i>';

function formatCurrency(value) {
    return new Intl.NumberFormat("en-PK", {
        style: "currency",
        currency: "PKR",
        maximumFractionDigits: 2,
    }).format(Number(value ?? 0));
}

function updateMetric(id, value, formatter = HWMS.ui.formatNumber) {
    const element = $(id);
    if (element) element.textContent = formatter(value);
}

function showError(message) {
    elements.loading.classList.add("d-none");
    elements.alert.textContent = message;
    elements.alert.className = "alert alert-danger";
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
    updateMetric("paymentsReceived", data.total_payments_received, formatCurrency);
    updateMetric("outstandingBalance", data.outstanding_balance, formatCurrency);

    $("lastUpdated").textContent = `Updated at ${new Date().toLocaleTimeString()}`;
}

async function loadDashboardData() {
    renderDashboard(await HWMS.api.get("/dashboard/admin"));
}

async function refreshDashboard() {
    elements.alert.className = "alert d-none";
    elements.refreshButton.disabled = true;
    elements.refreshButton.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-label="Loading"></span>';

    try {
        await loadDashboardData();
    } catch (error) {
        if (!error.redirecting) showError(error.message);
    } finally {
        elements.refreshButton.disabled = false;
        elements.refreshButton.innerHTML = REFRESH_ICON;
    }
}

async function initializeDashboard() {
    $("dateDisplay").textContent = new Date().toLocaleDateString("en-PK", {
        weekday: "long", day: "numeric", month: "long", year: "numeric",
    });

    try {
        const user = await HWMS.auth.requireUser(["Admin"], "dashboard");
        $("welcomeName").textContent = user.full_name || user.username;

        await loadDashboardData();
        elements.loading.classList.add("d-none");
        elements.content.classList.remove("d-none");
    } catch (error) {
        if (!error.redirecting) {
            showError(error.message || "Unable to load the dashboard. Please try again.");
        }
    }
}

elements.refreshButton.addEventListener("click", refreshDashboard);
initializeDashboard();
