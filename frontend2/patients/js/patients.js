
const CONFIG = {
    API_BASE_URL: "http://127.0.0.1:8000/api/v1",
    LOGIN_PAGE: "../login/index.html"
};

const state = {
    user: null,
    csrfToken: null,
    patients: [],
    queue: [],
    doctors: [],
    selectedPatient: null
};

const $ = id => document.getElementById(id);

const modals = {
    register: new bootstrap.Modal($("registerModal")),
    edit: new bootstrap.Modal($("editModal")),
    visit: new bootstrap.Modal($("visitModal")),
    status: new bootstrap.Modal($("statusModal")),
    details: new bootstrap.Modal($("detailsModal"))
};

function showAlert(elementId, message, type = "danger") {
    const element = $(elementId);
    element.textContent = message;
    element.className = `alert alert-${type} mt-3`;
}

function hideAlert(elementId) {
    $(elementId).classList.add("d-none");
}

function redirectToLogin() {
    window.location.replace(CONFIG.LOGIN_PAGE);
}

async function apiRequest(endpoint, options = {}) {
    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {})
    };

    const method = (options.method || "GET").toUpperCase();

    if (method !== "GET") {
        if (!state.csrfToken) {
            throw new Error("Security token unavailable. Please refresh the page.");
        }
        headers["X-CSRF-Token"] = state.csrfToken;
    }

    const response = await fetch(`${CONFIG.API_BASE_URL}${endpoint}`, {
        ...options,
        method,
        headers,
        credentials: "include"
    });

    if (response.status === 401) {
        redirectToLogin();
        throw new Error("Your session has expired.");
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
                : `Request failed (${response.status}).`;

        throw new Error(message);
    }

    return data;
}

async function loadCurrentUser() {
    state.user = await apiRequest("/auth/me");

    const allowedRoles = ["Admin", "Receptionist", "Doctor"];

    if (!allowedRoles.includes(state.user.role)) {
        redirectToLogin();
        throw new Error("You do not have access to Patient Management.");
    }

    $("sidebarUserName").textContent = state.user.full_name;
    $("sidebarUserRole").textContent = state.user.role;
    $("userAvatar").textContent =
        (state.user.full_name || "U").charAt(0).toUpperCase();
    $("roleLabel").textContent = state.user.role;

    // Hide navigation items that are Admin-only.
    document.querySelectorAll("[data-role-link]").forEach(link => {
        const requiredRole = link.dataset.roleLink;
        link.classList.toggle("d-none", state.user.role !== requiredRole);
    });

    // Doctors cannot register patients or create visits through these endpoints.
    if (state.user.role === "Doctor") {
        $("registerButton").classList.add("d-none");
    }
}

async function loadCsrfToken() {
    const data = await apiRequest("/auth/csrf");
    state.csrfToken = data.csrf_token;
}

async function loadDoctors() {
    if (!["Admin", "Receptionist"].includes(state.user.role)) return;

    // This endpoint must allow both Admin and Receptionist.
    const doctors = await apiRequest("/doctors?is_active=true&offset=0&limit=100");

    state.doctors = Array.isArray(doctors) ? doctors : [];

    const options = state.doctors.map(doctor => {
        const id = doctor.id;
        const name =
            doctor.full_name ||
            doctor.doctor_name ||
            doctor.name ||
            `Doctor #${id}`;

        return `<option value="${Number(id)}">${escapeHtml(name)}</option>`;
    }).join("");

    $("regDoctor").insertAdjacentHTML("beforeend", options);
    $("visitDoctor").insertAdjacentHTML("beforeend", options);
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function formatDate(value) {
    if (!value) return "—";

    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? "—"
        : date.toLocaleDateString();
}

function formatDateInput(value) {
    return value ? String(value).slice(0, 10) : "";
}

function renderPatients(patients) {
    state.patients = patients;
    $("searchCount").textContent = patients.length;
    $("patientResultsLabel").textContent =
        `${patients.length} patient${patients.length === 1 ? "" : "s"} found`;

    if (!patients.length) {
        $("patientsTableBody").innerHTML = `
            <tr><td colspan="6" class="text-center text-muted py-5">
                No matching patients found.
            </td></tr>`;
        return;
    }

    $("patientsTableBody").innerHTML = patients.map((patient, index) => `
        <tr>
            <td><span class="patient-id">${escapeHtml(patient.patient_id)}</span></td>
            <td><strong>${escapeHtml(patient.patient_name)}</strong></td>
            <td>${escapeHtml(patient.cnic || "—")}</td>
            <td>${escapeHtml(patient.phone || "—")}</td>
            <td>${escapeHtml(patient.gender || "—")}</td>
            <td>
                <button class="action-button" title="View details"
                    data-patient-action="view" data-index="${index}">
                    <i class="bi bi-eye"></i>
                </button>
                <button class="action-button" title="Edit patient"
                    data-patient-action="edit" data-index="${index}">
                    <i class="bi bi-pencil-square"></i>
                </button>
                ${state.user.role !== "Doctor" ? `
                    <button class="action-button" title="Create visit"
                        data-patient-action="visit" data-index="${index}">
                        <i class="bi bi-plus-circle"></i>
                    </button>
                ` : ""}
            </td>
        </tr>
    `).join("");
}

async function searchPatients() {
    const query = $("patientSearch").value.trim();

    if (!query) {
        showAlert("pageAlert", "Enter a patient ID, name, CNIC or phone number to search.", "warning");
        return;
    }

    hideAlert("pageAlert");
    $("patientsTableBody").innerHTML = `
        <tr><td colspan="6" class="text-center py-5">Searching...</td></tr>`;

    try {
        const patients = await apiRequest(
            `/patients/search?query=${encodeURIComponent(query)}`
        );
        renderPatients(patients);
    } catch (error) {
        $("patientsTableBody").innerHTML = `
            <tr><td colspan="6" class="text-center text-danger py-5">
                ${escapeHtml(error.message)}
            </td></tr>`;
        showAlert("pageAlert", error.message);
    }
}

function renderPatientDetails(patient) {
    const fields = [
        ["Patient ID", patient.patient_id],
        ["Patient Name", patient.patient_name],
        ["CNIC", patient.cnic],
        ["Father / Husband Name", patient.father_or_husband_name],
        ["Phone", patient.phone],
        ["Date of Birth", formatDate(patient.date_of_birth)],
        ["Gender", patient.gender],
        ["Location", patient.location],
        ["Address", patient.address],
        ["Registered", formatDate(patient.created_at)]
    ];

    $("patientDetailsBody").innerHTML = `
        <div class="row g-3">
            ${fields.map(([label, value]) => `
                <div class="col-md-6">
                    <small class="text-muted">${escapeHtml(label)}</small>
                    <div class="fw-semibold">${escapeHtml(value || "—")}</div>
                </div>
            `).join("")}
        </div>
    `;

    modals.details.show();
}

function openEditPatient(patient) {
    $("editPatientId").value = patient.patient_id;
    $("editName").value = patient.patient_name || "";
    $("editFather").value = patient.father_or_husband_name || "";
    $("editPhone").value = patient.phone || "";
    $("editDob").value = formatDateInput(patient.date_of_birth);
    $("editGender").value = patient.gender || "";
    $("editLocation").value = patient.location || "";
    $("editAddress").value = patient.address || "";
    hideAlert("editAlert");
    modals.edit.show();
}

async function savePatient(event) {
    event.preventDefault();

    const patientId = $("editPatientId").value;

    // CNIC is intentionally omitted: the backend update schema does not allow it.
    const payload = {
        patient_name: $("editName").value.trim(),
        father_or_husband_name: $("editFather").value.trim() || null,
        phone: $("editPhone").value.trim() || null,
        date_of_birth: $("editDob").value || null,
        gender: $("editGender").value.trim() || null,
        location: $("editLocation").value.trim() || null,
        address: $("editAddress").value.trim() || null
    };

    const button = $("editSubmit");
    button.disabled = true;
    button.textContent = "Saving...";

    try {
        await apiRequest(`/patients/${encodeURIComponent(patientId)}`, {
            method: "PATCH",
            body: JSON.stringify(payload)
        });

        modals.edit.hide();
        showAlert("pageAlert", "Patient information updated successfully.", "success");
        await searchPatients();
    } catch (error) {
        showAlert("editAlert", error.message);
    } finally {
        button.disabled = false;
        button.textContent = "Save Changes";
    }
}

function resetRegisterForm() {
    $("registerForm").reset();
    hideAlert("registerAlert");
}

async function registerPatient(event) {
    event.preventDefault();

    const cnic = $("regCnic").value.trim();
    const phone = $("regPhone").value.trim();

    if (!cnic && !phone) {
        showAlert("registerAlert", "Enter either a CNIC or a phone number.");
        return;
    }

    const payload = {
        patient_name: $("regName").value.trim(),
        cnic: cnic || null,
        father_or_husband_name: $("regFather").value.trim() || null,
        location: $("regLocation").value.trim() || null,
        phone: phone || null,
        date_of_birth: $("regDob").value || null,
        gender: $("regGender").value || null,
        address: $("regAddress").value.trim() || null,
        doctor_id: Number($("regDoctor").value),
        priority: $("regPriority").value
    };

    if (!payload.doctor_id) {
        showAlert("registerAlert", "Please select a doctor.");
        return;
    }

    const button = $("registerSubmit");
    button.disabled = true;
    button.textContent = "Registering...";

    try {
        const result = await apiRequest("/patients/register-with-visit", {
            method: "POST",
            body: JSON.stringify(payload)
        });

        modals.register.hide();
        resetRegisterForm();

        showAlert(
            "pageAlert",
            `Patient ${result.patient.patient_id} registered. First visit ${result.visit.visit_id} created.`,
            "success"
        );

        $("patientSearch").value = result.patient.patient_id;
        await searchPatients();
        await loadQueue();
    } catch (error) {
        showAlert("registerAlert", error.message);
    } finally {
        button.disabled = false;
        button.textContent = "Register Patient";
    }
}

function openCreateVisit(patient) {
    $("visitPatientId").value = patient.patient_id;
    $("visitPatientLabel").textContent =
        `${patient.patient_name} (${patient.patient_id})`;
    $("visitForm").reset();
    $("visitPatientId").value = patient.patient_id;
    hideAlert("visitAlert");
    modals.visit.show();
}

async function createVisit(event) {
    event.preventDefault();

    const patientId = $("visitPatientId").value;
    const doctorId = Number($("visitDoctor").value);

    if (!doctorId) {
        showAlert("visitAlert", "Please select a doctor.");
        return;
    }

    const button = $("visitSubmit");
    button.disabled = true;
    button.textContent = "Creating...";

    try {
        const result = await apiRequest(
            `/patients/${encodeURIComponent(patientId)}/visits`,
            {
                method: "POST",
                body: JSON.stringify({
                    doctor_id: doctorId,
                    priority: $("visitPriority").value
                })
            }
        );

        modals.visit.hide();
        showAlert(
            "pageAlert",
            `New visit ${result.visit.visit_id} created for ${result.patient.patient_name}.`,
            "success"
        );
        await loadQueue();
    } catch (error) {
        showAlert("visitAlert", error.message);
    } finally {
        button.disabled = false;
        button.textContent = "Create Visit";
    }
}

function renderQueue(queue) {
    state.queue = queue;
    $("queueCount").textContent = queue.length;

    if (!queue.length) {
        $("queueTableBody").innerHTML = `
            <tr><td colspan="7" class="text-center text-muted py-5">
                No visits in the current queue.
            </td></tr>`;
        return;
    }

    $("queueTableBody").innerHTML = queue.map((visit, index) => `
        <tr>
            <td><span class="patient-id">${escapeHtml(visit.visit_id)}</span></td>
            <td>${escapeHtml(visit.patient_name)}</td>
            <td>${escapeHtml(visit.doctor_id)}</td>
            <td>
                <span class="priority-badge ${visit.priority === "Emergency" ? "priority-emergency" : "priority-normal"}">
                    ${escapeHtml(visit.priority)}
                </span>
            </td>
            <td><span class="visit-status">${escapeHtml(visit.status)}</span></td>
            <td>${formatDate(visit.created_at)}</td>
            <td>
                <button class="action-button" title="Update status"
                    data-queue-action="status" data-index="${index}">
                    <i class="bi bi-arrow-left-right"></i>
                </button>
            </td>
        </tr>
    `).join("");
}

async function loadQueue() {
    $("queueTableBody").innerHTML = `
        <tr><td colspan="7" class="text-center py-5">Loading queue...</td></tr>`;

    try {
        const queue = await apiRequest("/patients/visits/queue");
        renderQueue(queue);
    } catch (error) {
        $("queueTableBody").innerHTML = `
            <tr><td colspan="7" class="text-center text-danger py-5">
                ${escapeHtml(error.message)}
            </td></tr>`;
    }
}

function openStatusModal(visit) {
    $("statusVisitId").value = visit.visit_id;
    $("statusReason").value = "";
    $("newVisitStatus").value = "With Doctor";
    hideAlert("statusAlert");
    modals.status.show();
}

async function updateVisitStatus(event) {
    event.preventDefault();

    const visitId = $("statusVisitId").value;
    const button = $("statusSubmit");

    button.disabled = true;
    button.textContent = "Updating...";

    try {
        await apiRequest(
            `/patients/visits/${encodeURIComponent(visitId)}/status`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    status: $("newVisitStatus").value,
                    reason: $("statusReason").value.trim() || null
                })
            }
        );

        modals.status.hide();
        showAlert("pageAlert", "Visit status updated successfully.", "success");
        await loadQueue();
    } catch (error) {
        showAlert("statusAlert", error.message);
    } finally {
        button.disabled = false;
        button.textContent = "Update Status";
    }
}

function initializeEvents() {
    $("searchButton").addEventListener("click", searchPatients);

    $("patientSearch").addEventListener("keydown", event => {
        if (event.key === "Enter") searchPatients();
    });

    $("registerButton").addEventListener("click", () => {
        resetRegisterForm();
        modals.register.show();
    });

    $("registerForm").addEventListener("submit", registerPatient);
    $("editForm").addEventListener("submit", savePatient);
    $("visitForm").addEventListener("submit", createVisit);
    $("statusForm").addEventListener("submit", updateVisitStatus);

    $("refreshQueueButton").addEventListener("click", loadQueue);

    $("patientsTableBody").addEventListener("click", event => {
        const button = event.target.closest("[data-patient-action]");
        if (!button) return;

        const patient = state.patients[Number(button.dataset.index)];
        if (!patient) return;

        switch (button.dataset.patientAction) {
            case "view":
                renderPatientDetails(patient);
                break;
            case "edit":
                openEditPatient(patient);
                break;
            case "visit":
                openCreateVisit(patient);
                break;
        }
    });

    $("queueTableBody").addEventListener("click", event => {
        const button = event.target.closest("[data-queue-action]");
        if (!button) return;

        const visit = state.queue[Number(button.dataset.index)];
        if (visit) openStatusModal(visit);
    });

    $("logoutButton").addEventListener("click", async () => {
        if (!confirm("Are you sure you want to log out?")) return;

        try {
            await apiRequest("/auth/logout", { method: "POST" });
        } catch (error) {
            console.error("Logout request failed:", error);
        } finally {
            redirectToLogin();
        }
    });

    $("menuToggle").addEventListener("click", () => {
        $("sidebar").classList.toggle("show");
    });

    document.querySelectorAll("[data-feature]").forEach(link => {
        link.addEventListener("click", event => {
            event.preventDefault();
            alert(`${link.dataset.feature} will be connected in a later implementation step.`);
        });
    });

    document.addEventListener("click", event => {
        if (
            window.innerWidth <= 900 &&
            !$("sidebar").contains(event.target) &&
            !$("menuToggle").contains(event.target)
        ) {
            $("sidebar").classList.remove("show");
        }
    });
}

async function initializePage() {
    initializeEvents();

    try {
        await loadCurrentUser();
        await loadCsrfToken();
        await loadDoctors();
        await loadQueue();
    } catch (error) {
        if (!error.message.includes("access to Patient Management")) {
            showAlert("pageAlert", error.message);
        }
    }
}

document.addEventListener("DOMContentLoaded", initializePage);
