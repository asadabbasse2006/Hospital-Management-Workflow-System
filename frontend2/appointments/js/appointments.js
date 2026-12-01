
const CONFIG = {
    API_BASE_URL: "http://127.0.0.1:8000/api/v1",
    LOGIN_PAGE: "../login/index.html",
    PAGE_SIZE: 10
};

const state = {
    user: null,
    csrfToken: null,
    appointments: [],
    filteredAppointments: [],
    doctors: [],
    selectedPatient: null,
    page: 1,
    editingId: null
};

const appointmentModal = new bootstrap.Modal(
    document.getElementById("appointmentModal")
);
const arrivalModal = new bootstrap.Modal(
    document.getElementById("arrivalModal")
);

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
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

async function apiRequest(endpoint, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {})
    };

    if (method !== "GET") {
        if (!state.csrfToken) {
            throw new Error("Your security session has expired. Please refresh the page.");
        }
        headers["X-CSRF-Token"] = state.csrfToken;
    }

    const response = await fetch(
        `${CONFIG.API_BASE_URL}${endpoint}`,
        {
            ...options,
            method,
            headers,
            credentials: "include"
        }
    );

    if (response.status === 401) {
        window.location.replace(CONFIG.LOGIN_PAGE);
        throw new Error("Your session has expired.");
    }

    const data = response.status === 204
        ? null
        : await response.json().catch(() => null);

    if (!response.ok) {
        const message = data?.detail || "The request could not be completed.";
        throw new Error(
            typeof message === "string" ? message : JSON.stringify(message)
        );
    }

    return data;
}

async function loadCurrentUser() {
    state.user = await apiRequest("/auth/me");

    if (!["Admin", "Receptionist", "Doctor"].includes(state.user.role)) {
        window.location.replace(CONFIG.LOGIN_PAGE);
        throw new Error("You do not have permission to access appointments.");
    }

    $("sidebarName").textContent = state.user.full_name;
    $("sidebarRole").textContent = state.user.role;
    $("sidebarAvatar").textContent =
        state.user.full_name.charAt(0).toUpperCase();

    document.querySelectorAll("[data-admin-only]").forEach(link => {
        link.classList.toggle("d-none", state.user.role !== "Admin");
    });

    if (state.user.role === "Doctor") {
        $("newAppointmentBtn").textContent = "New Appointment";
        $("appointmentStatus").value = "Pending";
        $("appointmentStatus").disabled = true;
    }
}

async function loadCsrfToken() {
    const data = await apiRequest("/auth/csrf");
    state.csrfToken = data.csrf_token;
}

async function loadDoctors() {
    if (state.user.role === "Doctor") {
        state.doctors = [{
            id: state.user.id,
            full_name: state.user.full_name,
            department: null
        }];
    } else {
        state.doctors = await apiRequest("/doctors?is_active=true&offset=0&limit=100");
    }

    const select = $("doctorSelect");
    select.innerHTML = '<option value="">Select doctor</option>';

    state.doctors.forEach(doctor => {
        const option = document.createElement("option");
        option.value = doctor.id;
        option.textContent = doctor.department
            ? `${doctor.full_name} — ${doctor.department}`
            : doctor.full_name;
        select.appendChild(option);
    });
}

async function loadAppointments() {
    const rows = await apiRequest("/appointments?offset=0&limit=100");
    state.appointments = rows || [];
    applyFilters();
}

function formatDate(value) {
    if (!value) return "—";
    return new Date(value).toLocaleDateString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function formatDateTime(value) {
    if (!value) return "—";
    return new Date(value).toLocaleString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function statusClass(status) {
    return {
        Pending: "status-pending",
        Booked: "status-booked",
        Arrived: "status-arrived",
        Completed: "status-completed"
    }[status] || "status-completed";
}

function renderSummary() {
    const rows = state.appointments;

    $("totalCount").textContent = rows.length;
    $("pendingCount").textContent =
        rows.filter(a => a.status === "Pending").length;
    $("bookedCount").textContent =
        rows.filter(a => a.status === "Booked").length;
    $("arrivedCount").textContent =
        rows.filter(a => a.status === "Arrived").length;
}

function applyFilters() {
    const query = $("searchInput").value.trim().toLowerCase();
    const status = $("statusFilter").value;
    const date = $("dateFilter").value;

    state.filteredAppointments = state.appointments.filter(a => {
        const searchable = [
            a.patient_name,
            a.patient_business_id,
            a.patient_phone,
            a.doctor_name,
            String(a.id)
        ].join(" ").toLowerCase();

        const matchesSearch = !query || searchable.includes(query);
        const matchesStatus = !status || a.status === status;
        const matchesDate = !date ||
            String(a.appointment_datetime).slice(0, 10) === date;

        return matchesSearch && matchesStatus && matchesDate;
    });

    state.page = 1;
    renderAppointments();
    renderSummary();
}

function renderAppointments() {
    const rows = state.filteredAppointments;
    const start = (state.page - 1) * CONFIG.PAGE_SIZE;
    const pageRows = rows.slice(start, start + CONFIG.PAGE_SIZE);

    $("recordCount").textContent = `${rows.length} records`;
    $("paginationInfo").textContent = rows.length
        ? `Showing ${start + 1}–${Math.min(start + CONFIG.PAGE_SIZE, rows.length)} of ${rows.length}`
        : "Showing 0 records";

    $("previousPageBtn").disabled = state.page <= 1;
    $("nextPageBtn").disabled = start + CONFIG.PAGE_SIZE >= rows.length;

    if (!pageRows.length) {
        $("appointmentsTableBody").innerHTML = `
            <tr><td colspan="6" class="empty-state">
                No appointments found.
            </td></tr>`;
        return;
    }

    $("appointmentsTableBody").innerHTML = pageRows.map(a => {
        const canEdit = a.status !== "Completed";
        const canConfirm =
            a.status === "Pending" && state.user.role !== "Doctor";
        const canArrive =
            ["Pending", "Booked"].includes(a.status) &&
            ["Admin", "Receptionist"].includes(state.user.role);

        return `
        <tr>
            <td>
                <strong>#${a.id}</strong>
                <span class="secondary-text">${escapeHtml(a.patient_business_id)}</span>
            </td>
            <td>
                <span class="patient-name">${escapeHtml(a.patient_name)}</span>
                <span class="secondary-text">${escapeHtml(a.patient_phone || "No phone")}</span>
            </td>
            <td><span class="doctor-name">${escapeHtml(a.doctor_name)}</span></td>
            <td>${escapeHtml(formatDateTime(a.appointment_datetime))}</td>
            <td>
                <span class="status-badge ${statusClass(a.status)}">
                    ${escapeHtml(a.status)}
                </span>
            </td>
            <td>
                <div class="action-group">
                    ${canEdit ? `
                    <button class="action-button" title="Edit"
                        data-action="edit" data-id="${a.id}">
                        <i class="bi bi-pencil"></i>
                    </button>` : ""}
                    ${canConfirm ? `
                    <button class="action-button" title="Confirm booking"
                        data-action="confirm" data-id="${a.id}">
                        <i class="bi bi-check2-circle"></i>
                    </button>` : ""}
                    ${canArrive ? `
                    <button class="action-button" title="Register arrival"
                        data-action="arrive" data-id="${a.id}">
                        <i class="bi bi-person-check"></i>
                    </button>` : ""}
                </div>
            </td>
        </tr>`;
    }).join("");
}

async function searchPatients(query) {
    if (query.trim().length < 2) {
        $("patientResults").classList.add("d-none");
        return;
    }

    try {
        const patients = await apiRequest(
            `/patients/search?query=${encodeURIComponent(query.trim())}`
        );

        const results = $("patientResults");

        if (!patients.length) {
            results.innerHTML = `
                <div class="p-3 text-muted small">No matching patients found.</div>`;
        } else {
            results.innerHTML = patients.map(patient => `
                <button type="button" class="patient-result"
                    data-patient-id="${patient.id}">
                    <strong>${escapeHtml(patient.patient_name)}</strong>
                    <span class="secondary-text">
                        ${escapeHtml(patient.patient_id)}
                        · ${escapeHtml(patient.phone || patient.cnic || "No contact")}
                    </span>
                </button>
            `).join("");
        }

        results.classList.remove("d-none");
    } catch (error) {
        showAlert("formAlert", error.message);
    }
}

function selectPatient(patient) {
    state.selectedPatient = patient;
    $("patientSearch").value = patient.patient_name;
    $("selectedPatient").innerHTML = `
        <strong>${escapeHtml(patient.patient_name)}</strong>
        <span class="secondary-text">
            Patient ID: ${escapeHtml(patient.patient_id)}
        </span>`;
    $("selectedPatient").classList.remove("d-none");
    $("patientResults").classList.add("d-none");
}

function openCreateModal() {
    state.editingId = null;
    state.selectedPatient = null;

    $("appointmentForm").reset();
    $("appointmentId").value = "";
    $("appointmentModalTitle").textContent = "New Appointment";
    $("appointmentStatus").disabled = state.user.role === "Doctor";
    $("appointmentStatus").value = "Pending";
    $("patientSearch").disabled = false;
    $("doctorSelect").disabled = false;
    $("selectedPatient").classList.add("d-none");
    $("statusField").classList.remove("d-none");
    $("saveAppointmentBtn").textContent = "Save Appointment";
    hideAlert("formAlert");

    if (state.user.role === "Doctor") {
        $("doctorSelect").value = String(state.user.id);
    }

    appointmentModal.show();
}

function openEditModal(appointment) {
    state.editingId = appointment.id;
    state.selectedPatient = {
        id: appointment.patient_id,
        patient_id: appointment.patient_business_id,
        patient_name: appointment.patient_name
    };

    $("appointmentForm").reset();
    $("appointmentModalTitle").textContent = "Edit Appointment";
    $("appointmentId").value = appointment.id;
    $("patientSearch").value = appointment.patient_name;
    $("patientSearch").disabled = true;
    $("selectedPatient").textContent =
        `${appointment.patient_name} — ${appointment.patient_business_id}`;
    $("selectedPatient").classList.remove("d-none");
    $("doctorSelect").value = appointment.doctor_id;
    $("doctorSelect").disabled = state.user.role === "Doctor";
    $("appointmentDateTime").value =
        toLocalDateTimeInput(appointment.appointment_datetime);
    $("appointmentNotes").value = appointment.notes || "";
    $("statusField").classList.add("d-none");
    $("saveAppointmentBtn").textContent = "Save Changes";

    hideAlert("formAlert");
    appointmentModal.show();
}

function toLocalDateTimeInput(value) {
    const date = new Date(value);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
}

async function saveAppointment(event) {
    event.preventDefault();
    hideAlert("formAlert");

    const doctorId = Number($("doctorSelect").value);
    const appointmentDateTime = $("appointmentDateTime").value;
    const notes = $("appointmentNotes").value.trim();

    if (!doctorId || !appointmentDateTime) {
        showAlert("formAlert", "Please complete all required fields.");
        return;
    }

    const payload = {
        doctor_id: doctorId,
        appointment_datetime: new Date(appointmentDateTime).toISOString(),
        notes: notes || null
    };

    const button = $("saveAppointmentBtn");
    button.disabled = true;

    try {
        if (state.editingId) {
            await apiRequest(`/appointments/${state.editingId}`, {
                method: "PATCH",
                body: JSON.stringify(payload)
            });
        } else {
            if (!state.selectedPatient) {
                throw new Error("Please select a patient.");
            }

            payload.patient_id = state.selectedPatient.id;
            payload.status = state.user.role === "Doctor"
                ? "Pending"
                : $("appointmentStatus").value;

            await apiRequest("/appointments", {
                method: "POST",
                body: JSON.stringify(payload)
            });
        }

        appointmentModal.hide();
        await loadAppointments();
        showAlert("pageAlert", "Appointment saved successfully.", "success");
    } catch (error) {
        showAlert("formAlert", error.message);
    } finally {
        button.disabled = false;
    }
}

async function confirmAppointment(id) {
    if (!confirm("Confirm this appointment booking?")) return;

    try {
        await apiRequest(`/appointments/${id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ status: "Booked" })
        });

        await loadAppointments();
        showAlert("pageAlert", "Appointment confirmed successfully.", "success");
    } catch (error) {
        showAlert("pageAlert", error.message);
    }
}

async function registerArrival(id) {
    if (!confirm("Register patient arrival and create a linked Visit?")) return;

    try {
        const result = await apiRequest(`/appointments/${id}/arrive`, {
            method: "POST"
        });

        $("arrivalVisitId").textContent = result.visit.visit_id;
        $("arrivalVisitStatus").textContent = result.visit.status;
        arrivalModal.show();

        await loadAppointments();
    } catch (error) {
        showAlert("pageAlert", error.message);
    }
}

async function handleTableAction(event) {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    const id = Number(button.dataset.id);
    const appointment = state.appointments.find(a => a.id === id);

    if (button.dataset.action === "edit" && appointment) {
        openEditModal(appointment);
    } else if (button.dataset.action === "confirm") {
        await confirmAppointment(id);
    } else if (button.dataset.action === "arrive") {
        await registerArrival(id);
    }
}

async function logout() {
    try {
        await apiRequest("/auth/logout", { method: "POST" });
    } finally {
        window.location.replace(CONFIG.LOGIN_PAGE);
    }
}

function bindEvents() {
    $("newAppointmentBtn").addEventListener("click", openCreateModal);
    $("appointmentForm").addEventListener("submit", saveAppointment);
    $("appointmentsTableBody").addEventListener("click", handleTableAction);

    $("searchInput").addEventListener("input", applyFilters);
    $("statusFilter").addEventListener("change", applyFilters);
    $("dateFilter").addEventListener("change", applyFilters);

    $("clearFiltersBtn").addEventListener("click", () => {
        $("searchInput").value = "";
        $("statusFilter").value = "";
        $("dateFilter").value = "";
        applyFilters();
    });

    $("refreshBtn").addEventListener("click", initializePage);
    $("logoutBtn").addEventListener("click", logout);

    $("previousPageBtn").addEventListener("click", () => {
        if (state.page > 1) {
            state.page--;
            renderAppointments();
        }
    });

    $("nextPageBtn").addEventListener("click", () => {
        if (state.page * CONFIG.PAGE_SIZE < state.filteredAppointments.length) {
            state.page++;
            renderAppointments();
        }
    });

    let searchTimer;
    $("patientSearch").addEventListener("input", event => {
        state.selectedPatient = null;
        $("selectedPatient").classList.add("d-none");
        clearTimeout(searchTimer);
        searchTimer = setTimeout(
            () => searchPatients(event.target.value),
            300
        );
    });

    $("patientResults").addEventListener("click", event => {
        const button = event.target.closest("[data-patient-id]");
        if (!button) return;

        const patient = window._appointmentSearchResults?.find(
            p => p.id === Number(button.dataset.patientId)
        );

        if (patient) selectPatient(patient);
    });

    $("menuToggle").addEventListener("click", () => {
        $("sidebar").classList.toggle("show");
    });
}

// Keep the actual search results available for patient selection.
const originalSearchPatients = searchPatients;
searchPatients = async function(query) {
    if (query.trim().length < 2) {
        $("patientResults").classList.add("d-none");
        return;
    }

    try {
        const patients = await apiRequest(
            `/patients/search?query=${encodeURIComponent(query.trim())}`
        );

        window._appointmentSearchResults = patients || [];
        const results = $("patientResults");

        results.innerHTML = patients.length
            ? patients.map(patient => `
                <button type="button" class="patient-result"
                    data-patient-id="${patient.id}">
                    <strong>${escapeHtml(patient.patient_name)}</strong>
                    <span class="secondary-text">
                        ${escapeHtml(patient.patient_id)}
                        · ${escapeHtml(patient.phone || patient.cnic || "No contact")}
                    </span>
                </button>`).join("")
            : '<div class="p-3 text-muted small">No matching patients found.</div>';

        results.classList.remove("d-none");
    } catch (error) {
        showAlert("formAlert", error.message);
    }
};

async function initializePage() {
    try {
        hideAlert("pageAlert");
        await loadCurrentUser();
        await loadCsrfToken();
        await loadDoctors();
        await loadAppointments();
    } catch (error) {
        showAlert("pageAlert", error.message);
    }
}

bindEvents();
initializePage();
