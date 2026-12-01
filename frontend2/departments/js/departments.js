
const CONFIG = {
    API_BASE_URL: "http://127.0.0.1:8000/api/v1",
    LOGIN_PAGE: "../login/index.html"
};

const state = {
    departments: [],
    csrfToken: null,
    editingDepartmentId: null,
    pendingStatusDepartment: null
};

const elements = {
    pageAlert: document.getElementById("pageAlert"),
    tableBody: document.getElementById("departmentsTableBody"),
    searchInput: document.getElementById("searchInput"),
    resultsCount: document.getElementById("resultsCount"),
    totalDepartments: document.getElementById("totalDepartments"),
    activeDepartments: document.getElementById("activeDepartments"),
    inactiveDepartments: document.getElementById("inactiveDepartments"),
    addButton: document.getElementById("addDepartmentButton"),
    refreshButton: document.getElementById("refreshButton"),
    logoutButton: document.getElementById("logoutButton"),
    menuToggle: document.getElementById("menuToggle"),
    sidebar: document.getElementById("sidebar"),
    sidebarUserName: document.getElementById("sidebarUserName"),
    sidebarUserRole: document.getElementById("sidebarUserRole"),
    departmentForm: document.getElementById("departmentForm"),
    departmentId: document.getElementById("departmentId"),
    departmentName: document.getElementById("departmentName"),
    modalTitle: document.getElementById("departmentModalTitle"),
    modalAlert: document.getElementById("modalAlert"),
    saveButton: document.getElementById("saveDepartmentButton"),
    statusModalTitle: document.getElementById("statusModalTitle"),
    statusModalMessage: document.getElementById("statusModalMessage"),
    confirmStatusButton: document.getElementById("confirmStatusButton")
};

const departmentModal = new bootstrap.Modal(
    document.getElementById("departmentModal")
);

const statusModal = new bootstrap.Modal(
    document.getElementById("statusModal")
);

function showPageAlert(message, type = "danger") {
    elements.pageAlert.textContent = message;
    elements.pageAlert.className = `alert alert-${type}`;
}

function hidePageAlert() {
    elements.pageAlert.classList.add("d-none");
}

function showModalAlert(message, type = "danger") {
    elements.modalAlert.textContent = message;
    elements.modalAlert.className = `alert alert-${type} mt-3 mb-0`;
}

function hideModalAlert() {
    elements.modalAlert.classList.add("d-none");
}

function redirectToLogin() {
    window.location.replace(CONFIG.LOGIN_PAGE);
}

async function apiRequest(endpoint, options = {}) {
    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {})
    };

    if (options.method && options.method !== "GET") {
        if (!state.csrfToken) {
            throw new Error("Your security token is unavailable. Please refresh the page.");
        }
        headers["X-CSRF-Token"] = state.csrfToken;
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
        redirectToLogin();
        throw new Error("Your session has expired.");
    }

    if (response.status === 403) {
        throw new Error("You do not have permission to perform this action.");
    }

    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
        ? await response.json()
        : null;

    if (!response.ok) {
        const detail = data?.detail;
        const message = Array.isArray(detail)
            ? detail.map(item => item.msg).join(", ")
            : typeof detail === "string"
                ? detail
                : "The request could not be completed.";

        throw new Error(message);
    }

    return data;
}

async function loadCurrentUser() {
    const user = await apiRequest("/auth/me");

    if (user.role !== "Admin") {
        redirectToLogin();
        throw new Error("Administrator access is required.");
    }

    elements.sidebarUserName.textContent = user.full_name;
    elements.sidebarUserRole.textContent = user.role;
}

async function loadCsrfToken() {
    const data = await apiRequest("/auth/csrf");
    state.csrfToken = data.csrf_token;
}

async function loadDepartments() {
    elements.tableBody.innerHTML = `
        <tr><td colspan="4" class="text-center py-5">Loading departments...</td></tr>
    `;

    const departments = await apiRequest("/departments?offset=0&limit=100");

    if (!Array.isArray(departments)) {
        throw new Error("Unexpected department response from the server.");
    }

    state.departments = departments;
    renderDepartments();
}

function renderDepartments() {
    const search = elements.searchInput.value.trim().toLowerCase();

    const filtered = state.departments.filter(department =>
        department.name.toLowerCase().includes(search)
    );

    const active = state.departments.filter(item => item.is_active).length;
    const inactive = state.departments.length - active;

    elements.totalDepartments.textContent = state.departments.length;
    elements.activeDepartments.textContent = active;
    elements.inactiveDepartments.textContent = inactive;
    elements.resultsCount.textContent =
        `${filtered.length} department${filtered.length === 1 ? "" : "s"}`;

    if (!filtered.length) {
        elements.tableBody.innerHTML = `
            <tr>
                <td colspan="4" class="text-center text-muted py-5">
                    No departments found.
                </td>
            </tr>
        `;
        return;
    }

    elements.tableBody.innerHTML = filtered.map(department => `
        <tr>
            <td>#${department.id}</td>
            <td class="department-name">${escapeHtml(department.name)}</td>
            <td>
                <span class="status-badge ${department.is_active ? "status-active" : "status-inactive"}">
                    ${department.is_active ? "Active" : "Inactive"}
                </span>
            </td>
            <td class="text-end">
                <button class="action-button" title="Edit"
                    data-action="edit" data-id="${department.id}">
                    <i class="bi bi-pencil-square"></i>
                </button>
                <button class="action-button" title="${department.is_active ? "Deactivate" : "Activate"}"
                    data-action="status" data-id="${department.id}">
                    <i class="bi ${department.is_active ? "bi-pause-circle" : "bi-check-circle"}"></i>
                </button>
            </td>
        </tr>
    `).join("");
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function openCreateModal() {
    state.editingDepartmentId = null;
    elements.departmentForm.reset();
    elements.departmentId.value = "";
    elements.modalTitle.textContent = "Add Department";
    elements.saveButton.textContent = "Save Department";
    hideModalAlert();
    departmentModal.show();
}

function openEditModal(departmentId) {
    const department = state.departments.find(
        item => item.id === departmentId
    );

    if (!department) return;

    state.editingDepartmentId = department.id;
    elements.departmentId.value = department.id;
    elements.departmentName.value = department.name;
    elements.modalTitle.textContent = "Edit Department";
    elements.saveButton.textContent = "Update Department";
    hideModalAlert();
    departmentModal.show();
}

async function saveDepartment(event) {
    event.preventDefault();

    const name = elements.departmentName.value.trim();

    if (name.length < 2) {
        showModalAlert("Department name must contain at least 2 characters.");
        return;
    }

    const isEditing = state.editingDepartmentId !== null;
    const endpoint = isEditing
        ? `/departments/${state.editingDepartmentId}`
        : "/departments";

    const originalButtonText = elements.saveButton.textContent;
    elements.saveButton.disabled = true;
    elements.saveButton.textContent = "Saving...";

    try {
        await apiRequest(endpoint, {
            method: isEditing ? "PATCH" : "POST",
            body: JSON.stringify({ name })
        });

        departmentModal.hide();
        await loadDepartments();
        showPageAlert(
            isEditing
                ? "Department updated successfully."
                : "Department created successfully.",
            "success"
        );
    } catch (error) {
        showModalAlert(error.message);
    } finally {
        elements.saveButton.disabled = false;
        elements.saveButton.textContent = originalButtonText;
    }
}

function openStatusConfirmation(departmentId) {
    const department = state.departments.find(
        item => item.id === departmentId
    );

    if (!department) return;

    state.pendingStatusDepartment = department;

    const action = department.is_active ? "Deactivate" : "Activate";

    elements.statusModalTitle.textContent = `${action} Department?`;
    elements.statusModalMessage.textContent =
        `Are you sure you want to ${action.toLowerCase()} "${department.name}"?`;

    elements.confirmStatusButton.textContent = action;
    statusModal.show();
}

async function changeDepartmentStatus() {
    const department = state.pendingStatusDepartment;
    if (!department) return;

    const newStatus = !department.is_active;

    elements.confirmStatusButton.disabled = true;
    elements.confirmStatusButton.textContent = "Processing...";

    try {
        await apiRequest(`/departments/${department.id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ is_active: newStatus })
        });

        statusModal.hide();
        state.pendingStatusDepartment = null;
        await loadDepartments();

        showPageAlert(
            `Department ${newStatus ? "activated" : "deactivated"} successfully.`,
            "success"
        );
    } catch (error) {
        statusModal.hide();
        showPageAlert(error.message);
    } finally {
        elements.confirmStatusButton.disabled = false;
        elements.confirmStatusButton.textContent = "Confirm";
    }
}

async function logout() {
    if (!confirm("Are you sure you want to log out?")) return;

    try {
        await apiRequest("/auth/logout", { method: "POST" });
    } catch (error) {
        console.error("Logout request failed:", error);
    } finally {
        redirectToLogin();
    }
}

function initializeNavigation() {
    elements.addButton.addEventListener("click", openCreateModal);
    elements.refreshButton.addEventListener("click", async () => {
        hidePageAlert();
        try {
            await loadDepartments();
        } catch (error) {
            showPageAlert(error.message);
        }
    });

    elements.logoutButton.addEventListener("click", logout);
    elements.searchInput.addEventListener("input", renderDepartments);
    elements.departmentForm.addEventListener("submit", saveDepartment);
    elements.confirmStatusButton.addEventListener("click", changeDepartmentStatus);

    elements.tableBody.addEventListener("click", event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;

        const departmentId = Number(button.dataset.id);

        if (button.dataset.action === "edit") {
            openEditModal(departmentId);
        } else if (button.dataset.action === "status") {
            openStatusConfirmation(departmentId);
        }
    });

    elements.menuToggle.addEventListener("click", () => {
        elements.sidebar.classList.toggle("show");
    });

    document.querySelectorAll("[data-feature]").forEach(link => {
        link.addEventListener("click", event => {
            event.preventDefault();
            alert(`${link.dataset.feature} will be connected in a later step.`);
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

async function initializePage() {
    initializeNavigation();

    try {
        await loadCurrentUser();
        await loadCsrfToken();
        await loadDepartments();
    } catch (error) {
        if (error.message !== "Administrator access is required.") {
            showPageAlert(error.message);
        }
    }
}

document.addEventListener("DOMContentLoaded", initializePage);
