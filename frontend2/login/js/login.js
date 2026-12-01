
"use strict";

/* =========================================================
   CONFIGURATION
   ========================================================= */

const CONFIG = {
    // true  = simulated responses
    // false = real FastAPI requests
    SIMULATE: false,

    API_BASE_URL: "http://127.0.0.1:8000/api/v1",

    LOGIN_URL: "http://127.0.0.1:8000/api/v1/auth/login",

    // Backend endpoint not implemented yet.
    FORGOT_PASSWORD_URL:
        "http://127.0.0.1:8000/api/v1/auth/forgot-password",

    REMEMBER_KEY: "hwms_remembered_username",

    SIMULATED_DELAY_MS: 900
};


/* =========================================================
   ROLE-BASED DASHBOARD ROUTES
   ========================================================= */

// Paths are relative to frontend/login/index.html.
// Only the Admin dashboard is being implemented currently.

const DASHBOARD_ROUTES = {
    "Admin": "../dashboard/admin/index.html",

    "Receptionist": "../dashboard/receptionist/index.html",

    "Doctor": "../dashboard/doctor/index.html",

    "Pharmacy Assistant": "../dashboard/pharmacy/index.html",

    "Lab Assistant": "../dashboard/laboratory/index.html",

    "Pathologist": "../dashboard/laboratory/index.html"
};


/* =========================================================
   AUTHENTICATION STATE
   ========================================================= */

// Keep CSRF token in memory only.
// Never save it in localStorage or sessionStorage.

let csrfToken = null;

function getCsrfToken() {
    return csrfToken;
}


/* =========================================================
   API LAYER
   ========================================================= */

async function loginUser(username, password) {

    if (CONFIG.SIMULATE) {
        return simulateLogin(username, password);
    }

    try {
        const response = await fetch(CONFIG.LOGIN_URL, {
            method: "POST",

            credentials: "include",

            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json"
            },

            body: JSON.stringify({
                username: username,
                password: password
            })
        });


        // Invalid credentials or inactive/locked account.
        if (response.status === 401) {
            return {
                ok: false,
                type: "invalid",
                message: "Invalid username or password."
            };
        }


        // Other HTTP errors.
        if (!response.ok) {
            const errorText = await response.text();

            console.error("Login API Error:", {
                status: response.status,
                statusText: response.statusText,
                response: errorText
            });

            return {
                ok: false,
                type: "error",
                message:
                    `Login failed (${response.status}). ` +
                    "Please try again."
            };
        }


        // Parse successful response.
        const data = await response.json();


        // Validate expected FastAPI response.
        if (!data.csrf_token || !data.user) {

            console.error(
                "Unexpected login response:",
                data
            );

            return {
                ok: false,
                type: "error",
                message:
                    "The server returned an unexpected login response."
            };
        }


        // Save CSRF token in memory.
        csrfToken = data.csrf_token;


        // Make current user available to the page.
        window.currentUser = data.user;


        return {
            ok: true,
            type: "success",
            message: "Signed in successfully. Redirecting...",
            user: data.user
        };

    } catch (error) {

        console.error("Login Network Error:", error);

        return {
            ok: false,
            type: "network",
            message:
                "Cannot reach the server. Check your connection and try again."
        };
    }
}


/* =========================================================
   ROLE-BASED REDIRECTION
   ========================================================= */

function redirectUser(user) {

    if (!user || !user.role) {
        console.error("User role missing:", user);

        showAlert(
            el.alertBox,
            "error",
            "Unable to identify your account role. Contact the administrator."
        );

        return false;
    }

    const destination = DASHBOARD_ROUTES[user.role];


    // Unknown or unsupported role.
    if (!destination) {

        console.error("No dashboard configured for role:", user.role);

        showAlert(
            el.alertBox,
            "error",
            "No dashboard is currently configured for your account role."
        );

        return false;
    }


    // Navigate to the role-specific dashboard.
    const role = data.user.role;

    if (role === "Admin") {
        window.location.href = "../../dashboard/admin/index.html";
    } else if (role === "Receptionist") {
        window.location.href = "../../dashboard/receptionist/index.html";
    } else if (role === "Doctor") {
        window.location.href = "../../dashboard/doctor/index.html";
    } else if (role === "Pharmacy Assistant") {
        window.location.href = "../../dashboard/pharmacy/index.html";
    } else if (role === "Lab Assistant" || role === "Pathologist") {
        window.location.href = "../../dashboard/laboratory/index.html";
    } else {
        window.location.href = CONFIG.REDIRECT_AFTER_LOGIN;
    }

    return true;
}


/* =========================================================
   FORGOT PASSWORD
   ========================================================= */

async function requestPasswordReset(email) {

    if (CONFIG.SIMULATE) {

        await delay(CONFIG.SIMULATED_DELAY_MS);

        return {
            ok: true,
            type: "success",
            message: genericResetMessage()
        };
    }


    const headers = {
        "Content-Type": "application/json",
        "Accept": "application/json"
    };

    const csrf = getCsrfToken();

    if (csrf) {
        headers["X-CSRF-Token"] = csrf;
    }


    try {

        const response = await fetch(
            CONFIG.FORGOT_PASSWORD_URL,
            {
                method: "POST",
                credentials: "include",
                headers: headers,

                body: JSON.stringify({
                    email: email
                })
            }
        );


        if (response.ok) {

            return {
                ok: true,
                type: "success",
                message: genericResetMessage()
            };
        }


        console.error("Password Reset API Error:", {
            status: response.status,
            response: await response.text()
        });

        return {
            ok: false,
            type: "error",
            message:
                "Password reset is currently unavailable. Please contact the administrator."
        };

    } catch (error) {

        console.error(
            "Password Reset Network Error:",
            error
        );

        return {
            ok: false,
            type: "network",
            message:
                "Cannot reach the server. Check your connection and try again."
        };
    }
}


function genericResetMessage() {

    return (
        "If that email belongs to a staff account, " +
        "reset instructions have been sent. Check your inbox."
    );
}


/* =========================================================
   SIMULATION — TESTING ONLY
   ========================================================= */

async function simulateLogin(username, password) {

    await delay(CONFIG.SIMULATED_DELAY_MS);


    if (username.trim().toLowerCase() === "offline") {

        return {
            ok: false,
            type: "network",
            message:
                "Cannot reach the server. Check your connection and try again."
        };
    }


    if (password.length < 8) {

        return {
            ok: false,
            type: "invalid",
            message: "Invalid username or password."
        };
    }


    return {
        ok: true,
        type: "success",
        message:
            "Signed in successfully (simulated mode).",

        user: {
            username: username,
            full_name: "Demo Administrator",
            role: "Admin"
        }
    };
}


function delay(ms) {

    return new Promise(function (resolve) {
        setTimeout(resolve, ms);
    });
}


/* =========================================================
   UI ELEMENTS
   ========================================================= */

const el = {

    form: document.getElementById("loginForm"),

    username: document.getElementById("username"),

    password: document.getElementById("password"),

    remember: document.getElementById("rememberUsername"),


    toggleBtn: document.getElementById("togglePassword"),

    toggleIcon: document.getElementById("togglePasswordIcon"),


    alertBox: document.getElementById("loginAlert"),


    signInBtn: document.getElementById("signInBtn"),

    signInSpinner: document.getElementById("signInSpinner"),

    signInText: document.getElementById("signInText"),


    forgotModal: document.getElementById("forgotModal"),

    forgotForm: document.getElementById("forgotForm"),

    resetEmail: document.getElementById("resetEmail"),

    forgotAlert: document.getElementById("forgotAlert"),


    forgotBtn: document.getElementById("forgotSubmitBtn"),

    forgotSpinner: document.getElementById("forgotSpinner"),

    forgotText: document.getElementById("forgotSubmitText"),


    year: document.getElementById("year")
};


/* =========================================================
   ELEMENT VALIDATION
   ========================================================= */

function validateElements() {

    const missing = Object.entries(el)

        .filter(([key, value]) => !value)

        .map(([key]) => key);


    if (missing.length > 0) {

        console.error(
            "Missing HTML elements:",
            missing
        );

        return false;
    }

    return true;
}


/* =========================================================
   ALERT HANDLING
   ========================================================= */

function showAlert(container, type, message) {

    const bsType = {

        success: "success",

        invalid: "danger",

        network: "warning",

        error: "danger",

        info: "info"

    }[type] || "danger";


    const icon = {

        success: "check-circle-fill",

        info: "info-circle-fill"

    }[type] || "exclamation-triangle-fill";


    container.innerHTML = "";


    const div = document.createElement("div");

    div.className =
        "alert alert-" + bsType +
        " d-flex align-items-start gap-2 mb-3";


    const i = document.createElement("i");

    i.className = "bi bi-" + icon + " mt-1";

    i.setAttribute("aria-hidden", "true");


    const span = document.createElement("span");

    span.textContent = message;


    div.append(i, span);

    container.appendChild(div);
}


function clearAlert(container) {

    container.innerHTML = "";
}


/* =========================================================
   LOADING STATE
   ========================================================= */

function setLoading(
    isLoading,
    btn,
    spinner,
    textEl,
    loadingText,
    idleText
) {

    btn.disabled = isLoading;

    spinner.classList.toggle(
        "d-none",
        !isLoading
    );

    textEl.textContent = isLoading
        ? loadingText
        : idleText;

    btn.setAttribute(
        "aria-busy",
        String(isLoading)
    );
}


/* =========================================================
   REMEMBER USERNAME
   ========================================================= */

function loadRememberedUsername() {

    try {

        const saved = localStorage.getItem(
            CONFIG.REMEMBER_KEY
        );

        if (saved) {

            el.username.value = saved;

            el.remember.checked = true;
        }

    } catch (error) {

        console.warn(
            "Local storage unavailable:",
            error
        );
    }
}


function saveRememberedUsername(username) {

    try {

        if (el.remember.checked) {

            localStorage.setItem(
                CONFIG.REMEMBER_KEY,
                username
            );

        } else {

            localStorage.removeItem(
                CONFIG.REMEMBER_KEY
            );
        }

    } catch (error) {

        console.warn(
            "Unable to save remembered username:",
            error
        );
    }
}


/* =========================================================
   PASSWORD SHOW / HIDE
   ========================================================= */

el.toggleBtn.addEventListener("click", function () {

    const show = el.password.type === "password";


    el.password.type = show
        ? "text"
        : "password";


    el.toggleIcon.className = show
        ? "bi bi-eye-slash"
        : "bi bi-eye";


    el.toggleBtn.setAttribute(
        "aria-label",
        show ? "Hide password" : "Show password"
    );


    el.toggleBtn.setAttribute(
        "aria-pressed",
        String(show)
    );
});


/* =========================================================
   LOGIN FORM VALIDATION
   ========================================================= */

function validateLoginForm() {

    const userOk =
        el.username.value.trim() !== "";

    const passOk =
        el.password.value !== "";


    el.username.classList.toggle(
        "is-invalid",
        !userOk
    );

    el.password.classList.toggle(
        "is-invalid",
        !passOk
    );


    el.username.setAttribute(
        "aria-invalid",
        String(!userOk)
    );

    el.password.setAttribute(
        "aria-invalid",
        String(!passOk)
    );


    if (!userOk) {

        el.username.focus();

    } else if (!passOk) {

        el.password.focus();
    }


    return userOk && passOk;
}


/* =========================================================
   LOGIN SUBMISSION
   ========================================================= */

el.form.addEventListener("submit", async function (event) {

    event.preventDefault();


    clearAlert(el.alertBox);


    if (!validateLoginForm()) {
        return;
    }


    const username = el.username.value.trim();

    const password = el.password.value;


    setLoading(
        true,
        el.signInBtn,
        el.signInSpinner,
        el.signInText,
        "Signing in...",
        "Sign In"
    );


    try {

        const result = await loginUser(
            username,
            password
        );


        if (result.ok) {

            saveRememberedUsername(username);

            el.password.value = "";


            showAlert(
                el.alertBox,
                "success",
                result.message
            );


            if (!CONFIG.SIMULATE) {

                // Redirect according to the authenticated backend role.
                redirectUser(result.user);

                return;
            }


            // Simulation mode does not redirect.
            return;
        }


        showAlert(
            el.alertBox,
            result.type,
            result.message
        );


        el.password.value = "";

        el.password.focus();


    } catch (error) {

        console.error(
            "Unexpected login error:",
            error
        );


        showAlert(
            el.alertBox,
            "error",
            "An unexpected error occurred. Please try again."
        );

    } finally {

        // The browser will navigate after a successful real login.
        // Reset the button for failed or simulated login attempts.
        if (!window.currentUser || CONFIG.SIMULATE) {

            setLoading(
                false,
                el.signInBtn,
                el.signInSpinner,
                el.signInText,
                "Signing in...",
                "Sign In"
            );
        }
    }
});


/* =========================================================
   CLEAR VALIDATION ERRORS
   ========================================================= */

[el.username, el.password].forEach(function (input) {

    input.addEventListener("input", function () {

        input.classList.remove("is-invalid");

        input.removeAttribute("aria-invalid");
    });
});


/* =========================================================
   FORGOT PASSWORD FORM
   ========================================================= */

el.forgotForm.addEventListener("submit", async function (event) {

    event.preventDefault();


    clearAlert(el.forgotAlert);


    const email = el.resetEmail.value.trim();


    const valid =
        el.resetEmail.checkValidity() &&
        email !== "";


    el.resetEmail.classList.toggle(
        "is-invalid",
        !valid
    );


    el.resetEmail.setAttribute(
        "aria-invalid",
        String(!valid)
    );


    if (!valid) {

        el.resetEmail.focus();

        return;
    }


    setLoading(
        true,
        el.forgotBtn,
        el.forgotSpinner,
        el.forgotText,
        "Sending...",
        "Send reset link"
    );


    try {

        const result = await requestPasswordReset(email);


        showAlert(
            el.forgotAlert,
            result.ok ? "info" : result.type,
            result.message
        );


        if (result.ok) {

            el.resetEmail.value = "";
        }

    } catch (error) {

        console.error(
            "Unexpected password reset error:",
            error
        );


        showAlert(
            el.forgotAlert,
            "error",
            "An unexpected error occurred. Please try again."
        );

    } finally {

        setLoading(
            false,
            el.forgotBtn,
            el.forgotSpinner,
            el.forgotText,
            "Sending...",
            "Send reset link"
        );
    }
});


/* =========================================================
   FORGOT PASSWORD VALIDATION
   ========================================================= */

el.resetEmail.addEventListener("input", function () {

    el.resetEmail.classList.remove("is-invalid");

    el.resetEmail.removeAttribute("aria-invalid");
});


/* =========================================================
   FORGOT PASSWORD MODAL
   ========================================================= */

el.forgotModal.addEventListener(
    "hidden.bs.modal",
    function () {

        el.forgotForm.reset();

        el.resetEmail.classList.remove("is-invalid");

        clearAlert(el.forgotAlert);
    }
);


el.forgotModal.addEventListener(
    "shown.bs.modal",
    function () {

        el.resetEmail.focus();
    }
);


/* =========================================================
   INITIALIZATION
   ========================================================= */

if (validateElements()) {

    el.year.textContent = new Date().getFullYear();

    loadRememberedUsername();


    // Display a message if redirected after session expiry.
    const loginMessage = sessionStorage.getItem(
        "hwms_login_message"
    );

    if (loginMessage) {

        showAlert(
            el.alertBox,
            "info",
            loginMessage
        );

        sessionStorage.removeItem(
            "hwms_login_message"
        );
    }
}
