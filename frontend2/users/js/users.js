
"use strict";

const CONFIG = {
    API_BASE_URL: "http://127.0.0.1:8000/api/v1",
    LOGIN_PAGE: "../login/index.html",
    PAGE_SIZE: 10,
    BATCH_SIZE: 100
};

const state = {
    csrfToken: null,
    currentUser: null,
    users: [],
    roles: [],
    departments: [],
    currentPage: 1,
    editingUserId: null,
    confirmCallback: null
};

const userModal = new bootstrap.Modal(document.getElementById("userModal"));
const confirmModal = new bootstrap.Modal(document.getElementById("confirmModal"));

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function showAlert(elementId, message, type = "danger") {
    const element = $(elementId);
    element.className = `alert alert-${type}`;
    element.textContent = message;
    element.classList.remove("d-none");
}

function hideAlert(elementId) {
    $(elementId).classList.add("d-none");
}

function redirectToLogin() {
    window.location.replace(CONFIG.LOGIN_PAGE);
}

async function apiRequest(endpoint, options = {}) {
    const headers = {
        "Accept": "application/json",
        ...(options.headers || {})
    };

    if (options.body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    if (options.method && options.method.toUpperCase() !== "GET") {
        if (!state.csrfToken) {
            throw new Error("Your security token is unavailable. Please refresh the page.");
        }
        headers["X-CSRF-Token"] = state.csrfToken;
    }

    let response;

    try {
        response = await fetch(`${CONFIG.API_BASE_URL}${endpoint}`, {
            ...options,
            headers,
            credentials: "include"
        });
    } catch {
        throw new Error("Unable to connect to the server. Check that the backend is running.");
    }

    if (response.status === 401) {
        redirectToLogin();
        throw new Error("Your session has expired. Please sign in again.");
    }

    if (response.status === 403) {
        throw new Error("Access denied. Your account may not have permission to perform this action.");
    }

    if (response.status === 204) return null;

    const contentType = response.headers.get("content-type") || "";
    let data = null;

    if (contentType.includes("application/json")) {
        data = await response.json();
    } else {
        data = await response.text();
    }

    if (!response.ok) {
        let message = `Request failed (${response.status}).`;

        if (data && typeof data === "object") {
            if (Array.isArray(data.detail)) {
                message = data.detail.map(item =>
                    `${item.loc?.slice(1).join(".") || "Field"}: ${item.msg}`
                ).join(" ");
            } else if (typeof data.detail === "string") {
                message = data.detail;
            } else if (typeof data.message === "string") {
                message = data.message;
            }
        }

        throw new Error(message);
    }

    return data;
}

async function initializePage() {
    try {
        const user = await apiRequest("/auth/me");

        if (user.role !== "Admin") {
            showAlert("pageAlert", "Administrator access is required.");
            setTimeout(redirectToLogin, 1200);
            return;
        }

        state.currentUser = user;
        renderProfile(user);

        const csrf = await apiRequest("/auth/csrf");
        state.csrfToken = csrf.csrf_token;

        await Promise.all([
            loadRoles(),
            loadDepartments()
        ]);

        await loadUsers();
    } catch (error) {
        showAlert("pageAlert", error.message);
    }
}

function renderProfile(user) {
    $("profileName").textContent = user.full_name || user.username;
    $("profileRole").textContent = user.role || "Admin";
    $("profileAvatar").textContent =
        (user.full_name || user.username || "A").trim().charAt(0).toUpperCase();
}

async function loadRoles() {
    state.roles = await apiRequest("/users/roles");

    const filter = $("roleFilter");
    const input = $("roleInput");

    filter.innerHTML = '<option value="">All roles</option>';
    input.innerHTML = '<option value="">Select a role</option>';

    state.roles.forEach(role => {
        const option1 = document.createElement("option");
        option1.value = role.id;
        option1.textContent = role.name;
        filter.appendChild(option1);

        const option2 = document.createElement("option");
        option2.value = role.id;
        option2.textContent = role.name;
        input.appendChild(option2);
    });

    $("totalRoles").textContent = state.roles.length;
}

async function loadDepartments() {
    // Fetch all departments in batches. The backend caps each request at 100.
    const departments = [];
    let offset = 0;

    while (true) {
        const batch = await apiRequest(
            `/departments?offset=${offset}&limit=${CONFIG.BATCH_SIZE}`
        );

        departments.push(...batch);
        if (batch.length < CONFIG.BATCH_SIZE) break;
        offset += CONFIG.BATCH_SIZE;
    }

    state.departments = departments;

    const filter = $("departmentFilter");
    const input = $("departmentInput");

    filter.innerHTML = `
        <option value="">All departments</option>
        <option value="none">No department</option>
    `;
    input.innerHTML = '<option value="">No department</option>';

    departments.forEach(department => {
        const option1 = document.createElement("option");
        option1.value = department.id;
        option1.textContent = department.name;
        filter.appendChild(option1);

        // Inactive departments remain visible for existing assignments,
        // but cannot be newly assigned through this form.
        if (department.is_active) {
            const option2 = document.createElement("option");
            option2.value = department.id;
            option2.textContent = department.name;
            input.appendChild(option2);
        }
    });
}

async function loadUsers() {
    $("refreshBtn").disabled = true;
    $("usersTableBody").innerHTML = `
        <tr><td colspan="6" class="text-center py-5">
            <div class="spinner-border spinner-border-sm text-primary"></div>
            <span class="ms-2">Loading users...</span>
        </td></tr>`;

    try {
        const users = [];
        let offset = 0;

        // The backend has no total-count response. Retrieve all records
        // in bounded batches so client-side pagination has an accurate total.
        while (true) {
            const batch = await apiRequest(
                `/users?offset=${offset}&limit=${CONFIG.BATCH_SIZE}`
            );

            users.push(...batch);

            if (batch.length < CONFIG.BATCH_SIZE) break;
            offset += CONFIG.BATCH_SIZE;
        }

        state.users = users;
        state.currentPage = 1;
        renderStats();
        renderUsers();
    } catch (error) {
        $("usersTableBody").innerHTML = `
            <tr><td colspan="6" class="text-center text-danger py-5">
                ${escapeHtml(error.message)}
            </td></tr>`;
    } finally {
        $("refreshBtn").disabled = false;
    }
}

function renderStats() {
    const active = state.users.filter(user => user.is_active).length;

    $("totalUsers").textContent = state.users.length;
    $("activeUsers").textContent = active;
    $("inactiveUsers").textContent = state.users.length - active;
    $("totalRoles").textContent = state.roles.length;
}

function getFilteredUsers() {
    const search = $("searchInput").value.trim().toLowerCase();
    const roleId = $("roleFilter").value;
    const status = $("statusFilter").value;
    const departmentId = $("departmentFilter").value;

    return state.users.filter(user => {
        const matchesSearch = !search ||
            user.full_name.toLowerCase().includes(search) ||
            user.username.toLowerCase().includes(search);

        const matchesRole = !roleId || String(user.role_id) === roleId;

        const matchesStatus = !status ||
            (status === "active" ? user.is_active : !user.is_active);

        let matchesDepartment = true;

        if (departmentId === "none") {
            matchesDepartment = user.department_id === null;
        } else if (departmentId) {
            matchesDepartment = String(user.department_id) === departmentId;
        }

        return matchesSearch && matchesRole && matchesStatus && matchesDepartment;
    });
}

function getDepartmentName(departmentId) {
    if (!departmentId) return "—";
    const department = state.departments.find(item => item.id === departmentId);
    return department ? department.name : "Unavailable";
}

function formatDate(value) {
    if (!value) return "—";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";

    return date.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric"
    });
}

function renderUsers() {
    const filtered = getFilteredUsers();
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / CONFIG.PAGE_SIZE));

    if (state.currentPage > totalPages) {
        state.currentPage = totalPages;
    }

    const startIndex = (state.currentPage - 1) * CONFIG.PAGE_SIZE;
    const pageUsers = filtered.slice(startIndex, startIndex + CONFIG.PAGE_SIZE);

    if (pageUsers.length === 0) {
        $("usersTableBody").innerHTML = `
            <tr><td colspan="6" class="text-center text-muted py-5">
                <i class="bi bi-people fs-3 d-block mb-2"></i>
                No users found.
            </td></tr>`;
    } else {
        $("usersTableBody").innerHTML = pageUsers.map(user => {
            const initials = (user.full_name || user.username || "?")
                .trim().split(/\s+/).slice(0, 2)
                .map(part => part.charAt(0)).join("").toUpperCase();

            const statusClass = user.is_active ? "status-active" : "status-inactive";
            const statusText = user.is_active ? "Active" : "Inactive";

            return `
                <tr>
                    <td>
                        <div class="staff-cell">
                            <div class="staff-avatar">${escapeHtml(initials)}</div>
                            <div>
                                <div class="staff-name">${escapeHtml(user.full_name)}</div>
                                <div class="staff-username">@${escapeHtml(user.username)}</div>
                            </div>
                        </div>
                    </td>
                    <td><span class="role-badge">${escapeHtml(user.role)}</span></td>
                    <td>${escapeHtml(getDepartmentName(user.department_id))}</td>
                    <td><span class="status-badge ${statusClass}">${statusText}</span></td>
                    <td>${escapeHtml(formatDate(user.created_at))}</td>
                    <td>
                        <div class="action-group">
                            <button class="action-btn" title="Edit user"
                                data-action="edit" data-id="${user.id}">
                                <i class="bi bi-pencil"></i>
                            </button>
                            <button class="action-btn ${user.is_active ? "danger" : ""}"
                                title="${user.is_active ? "Deactivate account" : "Activate account"}"
                                data-action="status" data-id="${user.id}">
                                <i class="bi ${user.is_active ? "bi-person-x" : "bi-person-check"}"></i>
                            </button>
                            <button class="action-btn" title="Unlock account"
                                data-action="unlock" data-id="${user.id}">
                                <i class="bi bi-unlock"></i>
                            </button>
                        </div>
                    </td>
                </tr>`;
        }).join("");
    }

    const first = total === 0 ? 0 : startIndex + 1;
    const last = Math.min(startIndex + CONFIG.PAGE_SIZE, total);

    $("tableSummary").textContent =
        `Showing ${first}–${last} of ${total} users`;

    $("pageIndicator").textContent = `Page ${state.currentPage} of ${totalPages}`;
    $("previousPageBtn").disabled = state.currentPage <= 1;
    $("nextPageBtn").disabled = state.currentPage >= totalPages;
}

function openCreateModal() {
    state.editingUserId = null;
    $("userForm").reset();
    hideAlert("formAlert");

    $("userModalTitle").textContent = "Create staff account";
    $("userModalSubtitle").textContent = "Add a new hospital staff member.";
    $("passwordField").classList.remove("d-none");
    $("passwordInput").required = true;
    $("saveUserBtn").textContent = "Create user";

    userModal.show();
}

function openEditModal(user) {
    state.editingUserId = user.id;
    $("userForm").reset();
    hideAlert("formAlert");

    $("userModalTitle").textContent = "Edit staff account";
    $("userModalSubtitle").textContent = `Update ${user.full_name}'s details.`;
    $("passwordField").classList.add("d-none");
    $("passwordInput").required = false;

    $("fullNameInput").value = user.full_name;
    $("usernameInput").value = user.username;
    $("roleInput").value = String(user.role_id);
    $("departmentInput").value = user.department_id
        ? String(user.department_id)
        : "";

    // If the user's current department has since become inactive,
    // add it as a temporary option so the existing assignment is visible.
    if (user.department_id &&
        !$("departmentInput").querySelector(`option[value="${user.department_id}"]`)) {
        const department = state.departments.find(item => item.id === user.department_id);
        if (department) {
            const option = document.createElement("option");
            option.value = department.id;
            option.textContent = `${department.name} (inactive)`;
            $("departmentInput").appendChild(option);
            $("departmentInput").value = String(department.id);
        }
    }

    $("saveUserBtn").textContent = "Save changes";
    userModal.show();
}

async function saveUser(event) {
    event.preventDefault();
    hideAlert("formAlert");

    const fullName = $("fullNameInput").value.trim();
    const username = $("usernameInput").value.trim().toLowerCase();
    const roleId = Number($("roleInput").value);
    const departmentValue = $("departmentInput").value;

    if (fullName.length < 2) {
        showAlert("formAlert", "Full name must contain at least 2 characters.");
        return;
    }

    if (username.length < 3) {
        showAlert("formAlert", "Username must contain at least 3 characters.");
        return;
    }

    if (!roleId) {
        showAlert("formAlert", "Please select a role.");
        return;
    }

    const payload = {
        full_name: fullName,
        username,
        role_id: roleId,
        department_id: departmentValue ? Number(departmentValue) : null
    };

    if (!state.editingUserId) {
        const password = $("passwordInput").value;

        if (password.length < 12) {
            showAlert("formAlert", "Password must contain at least 12 characters.");
            return;
        }

        payload.password = password;
    }

    const saveButton = $("saveUserBtn");
    saveButton.disabled = true;
    saveButton.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Saving...';

    try {
        if (state.editingUserId) {
            await apiRequest(`/users/${state.editingUserId}`, {
                method: "PATCH",
                body: JSON.stringify(payload)
            });
        } else {
            await apiRequest("/users", {
                method: "POST",
                body: JSON.stringify(payload)
            });
        }

        userModal.hide();
        await loadUsers();
        showAlert(
            "pageAlert",
            state.editingUserId ? "User updated successfully." : "User created successfully.",
            "success"
        );
    } catch (error) {
        showAlert("formAlert", error.message);
    } finally {
        saveButton.disabled = false;
        saveButton.textContent = state.editingUserId ? "Save changes" : "Create user";
    }
}

function askConfirmation(title, message, callback, buttonLabel = "Confirm") {
    $("confirmTitle").textContent = title;
    $("confirmMessage").textContent = message;
    $("confirmActionBtn").textContent = buttonLabel;
    state.confirmCallback = callback;
    confirmModal.show();
}

async function changeUserStatus(user) {
    const nextStatus = !user.is_active;
    const action = nextStatus ? "activate" : "deactivate";

    askConfirmation(
        `${action.charAt(0).toUpperCase()}${action.slice(1)} account`,
        `Are you sure you want to ${action} ${user.full_name}'s account?`,
        async () => {
            await apiRequest(`/users/${user.id}/status`, {
                method: "PATCH",
                body: JSON.stringify({ is_active: nextStatus })
            });

            await loadUsers();
            showAlert("pageAlert", `Account ${action}d successfully.`, "success");
        },
        nextStatus ? "Activate" : "Deactivate"
    );
}

async function unlockUser(user) {
    askConfirmation(
        "Unlock staff account",
        `Clear the failed-login lockout for ${user.full_name}?`,
        async () => {
            await apiRequest(`/users/${user.id}/unlock`, {
                method: "POST"
            });

            await loadUsers();
            showAlert("pageAlert", "Account lockout cleared successfully.", "success");
        },
        "Unlock account"
    );
}

async function runConfirmation() {
    const button = $("confirmActionBtn");
    if (!state.confirmCallback) return;

    button.disabled = true;
    button.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';

    try {
        await state.confirmCallback();
        confirmModal.hide();
    } catch (error) {
        confirmModal.hide();
        showAlert("pageAlert", error.message);
    } finally {
        button.disabled = false;
        button.textContent = "Confirm";
        state.confirmCallback = null;
    }
}

async function logout() {
    $("logoutBtn").disabled = true;

    try {
        await apiRequest("/auth/logout", { method: "POST" });
        redirectToLogin();
    } catch (error) {
        showAlert("pageAlert", error.message);
        $("logoutBtn").disabled = false;
    }
}

function attachEventListeners() {
    $("addUserBtn").addEventListener("click", openCreateModal);
    $("userForm").addEventListener("submit", saveUser);
    $("refreshBtn").addEventListener("click", loadUsers);
    $("logoutBtn").addEventListener("click", logout);
    $("confirmActionBtn").addEventListener("click", runConfirmation);

    ["searchInput", "roleFilter", "statusFilter", "departmentFilter"].forEach(id => {
        $(id).addEventListener(id === "searchInput" ? "input" : "change", () => {
            state.currentPage = 1;
            renderUsers();
        });
    });

    $("previousPageBtn").addEventListener("click", () => {
        if (state.currentPage > 1) {
            state.currentPage--;
            renderUsers();
        }
    });

    $("nextPageBtn").addEventListener("click", () => {
        const totalPages = Math.max(
            1,
            Math.ceil(getFilteredUsers().length / CONFIG.PAGE_SIZE)
        );

        if (state.currentPage < totalPages) {
            state.currentPage++;
            renderUsers();
        }
    });

    $("usersTableBody").addEventListener("click", event => {
        const button = event.target.closest("[data-action]");
        if (!button) return;

        const userId = Number(button.dataset.id);
        const user = state.users.find(item => item.id === userId);
        if (!user) return;

        if (button.dataset.action === "edit") {
            openEditModal(user);
        } else if (button.dataset.action === "status") {
            changeUserStatus(user);
        } else if (button.dataset.action === "unlock") {
            unlockUser(user);
        }
    });

    document.querySelectorAll("[data-placeholder]").forEach(link => {
        link.addEventListener("click", event => {
            event.preventDefault();
            alert(`${link.dataset.placeholder} frontend has not been implemented yet.`);
        });
    });
}

document.addEventListener("DOMContentLoaded", () => {
    attachEventListeners();
    initializePage();
});
