"use strict";

const REMEMBER_KEY = "hwms_remembered_username"; // username only, never a secret

const el = {
    form: document.getElementById("loginForm"),
    username: document.getElementById("username"),
    password: document.getElementById("password"),
    remember: document.getElementById("rememberUsername"),
    alert: document.getElementById("loginAlert"),
    button: document.getElementById("signInBtn"),
    spinner: document.getElementById("signInSpinner"),
    text: document.getElementById("signInText"),
    toggle: document.getElementById("togglePassword"),
    toggleIcon: document.getElementById("togglePasswordIcon"),
};

const REASONS = {
    expired: ["Your session has expired. Please sign in again.", "warning"],
    logout: ["You have been signed out.", "info"],
    unauthorized: ["Your account cannot open that page. Please sign in with an authorized account.", "warning"],
};

function showAlert(message, type = "danger") {
    el.alert.className = `alert alert-${type}`;
    el.alert.textContent = message;
}

function clearAlert() {
    el.alert.className = "";
    el.alert.textContent = "";
}

function setBusy(busy) {
    el.button.disabled = busy;
    el.spinner.classList.toggle("d-none", !busy);
    el.text.textContent = busy ? "Signing in..." : "Sign In";
}

function goToWorkspace(user) {
    const home = HWMS.auth.homeFor(user.role);
    if (!home) {
        showAlert(`No workspace is configured for the role "${user.role}". Contact your administrator.`);
        return false;
    }
    window.location.replace(home);
    return true;
}

function validate() {
    const usernameOk = el.username.value.trim() !== "";
    const passwordOk = el.password.value !== "";
    el.username.classList.toggle("is-invalid", !usernameOk);
    el.password.classList.toggle("is-invalid", !passwordOk);
    if (!usernameOk) el.username.focus();
    else if (!passwordOk) el.password.focus();
    return usernameOk && passwordOk;
}

async function handleSubmit(event) {
    event.preventDefault();
    clearAlert();
    if (!validate()) return;

    const username = el.username.value.trim();
    setBusy(true);

    try {
        const data = await HWMS.api.request("/auth/login", {
            method: "POST",
            body: { username, password: el.password.value },
            skipCsrf: true,
            skipAuthRedirect: true,
        });

        if (!data || !data.user) {
            throw new Error("The server returned an unexpected login response.");
        }

        HWMS.api.setCsrf(data.csrf_token);
        saveRememberedUsername(username);
        el.password.value = "";

        if (goToWorkspace(data.user)) return;
    } catch (error) {
        showAlert(error.status === 401 ? "Invalid username or password." : error.message);
        el.password.value = "";
        el.password.focus();
    }

    setBusy(false);
}

function saveRememberedUsername(username) {
    try {
        if (el.remember.checked) localStorage.setItem(REMEMBER_KEY, username);
        else localStorage.removeItem(REMEMBER_KEY);
    } catch {
        // Storage can be unavailable (private mode); signing in still works.
    }
}

function restoreRememberedUsername() {
    try {
        const saved = localStorage.getItem(REMEMBER_KEY);
        if (saved) {
            el.username.value = saved;
            el.remember.checked = true;
        }
    } catch {
        // Ignore unavailable storage.
    }
}

function togglePassword() {
    const show = el.password.type === "password";
    el.password.type = show ? "text" : "password";
    el.toggleIcon.className = show ? "bi bi-eye-slash" : "bi bi-eye";
    el.toggle.setAttribute("aria-pressed", String(show));
    el.toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
}

function init() {
    document.getElementById("year").textContent = new Date().getFullYear();
    restoreRememberedUsername();

    const reason = new URLSearchParams(window.location.search).get("reason");
    if (REASONS[reason]) showAlert(...REASONS[reason]);

    el.form.addEventListener("submit", handleSubmit);
    el.toggle.addEventListener("click", togglePassword);
    [el.username, el.password].forEach(input =>
        input.addEventListener("input", () => input.classList.remove("is-invalid")));

    (el.username.value ? el.password : el.username).focus();
}

init();
