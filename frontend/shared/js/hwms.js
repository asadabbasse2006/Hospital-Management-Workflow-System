/* =========================================================
   HWMS shared runtime: API client, authentication, app shell.
   Requires config.js. Exposes window.HWMS.
   - Session cookies only (credentials: "include"); nothing secret
     is written to localStorage or sessionStorage.
   - The CSRF token lives in memory and is re-fetched after reload.
   ========================================================= */
(function (global) {
    "use strict";

    var CFG = global.HWMS_CONFIG;
    var csrfToken = null;
    var csrfPending = null;
    var menuBound = false;

    /* ---------------- helpers ---------------- */
    function url(relativePath) {
        return CFG.ROOT_URL + relativePath;
    }

    function escapeHtml(value) {
        return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }

    function describeError(data, status) {
        var message = "Request failed (" + status + ").";
        if (data && typeof data === "object") {
            if (Array.isArray(data.detail)) {
                message = data.detail.map(function (item) {
                    var loc = item && item.loc ? item.loc.slice(1).join(".") : "";
                    return (loc || "Field") + ": " + (item && item.msg ? item.msg : "invalid");
                }).join(" ");
            } else if (typeof data.detail === "string") {
                message = data.detail;
            } else if (typeof data.message === "string") {
                message = data.message;
            }
        }
        return message;
    }

    function redirectingError(message) {
        var error = new Error(message);
        error.redirecting = true;
        return error;
    }

    /* ---------------- API client ---------------- */
    async function request(path, options) {
        options = options || {};
        var method = (options.method || "GET").toUpperCase();
        var headers = Object.assign({ "Accept": "application/json" }, options.headers || {});
        var body = options.body;

        if (body !== undefined && body !== null && typeof body !== "string" && !(body instanceof FormData)) {
            body = JSON.stringify(body);
        }
        if (body !== undefined && !(body instanceof FormData)) {
            headers["Content-Type"] = "application/json";
        }
        if (method !== "GET" && method !== "HEAD" && !options.skipCsrf) {
            headers["X-CSRF-Token"] = await loadCsrf();
        }

        var response;
        try {
            response = await fetch(CFG.API_BASE_URL + path, {
                method: method,
                headers: headers,
                body: body,
                credentials: "include"
            });
        } catch (networkError) {
            throw new Error("Unable to connect to the server. Check that the backend is running.");
        }

        if (response.status === 401 && !options.skipAuthRedirect) {
            csrfToken = null;
            auth.redirectToLogin("expired");
            throw redirectingError("Your session has expired. Please sign in again.");
        }

        var data = null;
        if (response.status !== 204) {
            var type = response.headers.get("content-type") || "";
            data = type.indexOf("application/json") !== -1
                ? await response.json().catch(function () { return null; })
                : await response.text();
        }

        if (!response.ok) {
            if (response.status === 403) {
                csrfToken = null; // force a fresh token on the next write
            }
            var message = describeError(data, response.status);
            if (response.status === 403 && message.indexOf("Request failed") === 0) {
                message = "Access denied. Your account may not have permission to perform this action.";
            }
            var failure = new Error(message);
            failure.status = response.status;
            throw failure;
        }
        return data;
    }

    async function loadCsrf(force) {
        if (csrfToken && !force) return csrfToken;
        if (!csrfPending) {
            csrfPending = request("/auth/csrf", { skipCsrf: true })
                .then(function (data) {
                    if (!data || !data.csrf_token) throw new Error("The server did not return a security token.");
                    csrfToken = data.csrf_token;
                    return csrfToken;
                })
                .finally(function () { csrfPending = null; });
        }
        return csrfPending;
    }

    var api = {
        request: request,
        loadCsrf: loadCsrf,
        setCsrf: function (token) { csrfToken = token || null; },
        get: function (path) { return request(path); },
        post: function (path, body) { return request(path, { method: "POST", body: body }); },
        put: function (path, body) { return request(path, { method: "PUT", body: body }); },
        patch: function (path, body) { return request(path, { method: "PATCH", body: body }); }
    };

    /* ---------------- authentication ---------------- */
    var auth = {
        homeFor: function (role) {
            var home = CFG.ROLE_HOME[role];
            return home ? url(home) : null;
        },

        redirectToLogin: function (reason) {
            var target = url(CFG.LOGIN_PAGE) + (reason ? "?reason=" + encodeURIComponent(reason) : "");
            global.location.replace(target);
        },

        // Loads /auth/me, enforces the page's allowed roles and renders the
        // shell. Roles outside the list are sent to their own dashboard.
        requireUser: async function (allowedRoles, activeKey) {
            var user = await request("/auth/me");
            if (allowedRoles && allowedRoles.indexOf(user.role) === -1) {
                var home = auth.homeFor(user.role);
                if (home) {
                    global.location.replace(home);
                } else {
                    auth.redirectToLogin("unauthorized");
                }
                throw redirectingError("Redirecting to your workspace...");
            }
            await loadCsrf();
            shell.render(user, activeKey);
            return user;
        },

        logout: async function () {
            try {
                await request("/auth/logout", { method: "POST" });
            } catch (error) {
                if (error.redirecting) return;
                ui.toast(error.message || "Logout failed. Please try again.", "danger");
                return false;
            }
            csrfToken = null;
            auth.redirectToLogin("logout");
            return true;
        }
    };

    /* ---------------- UI helpers ---------------- */
    var ui = {
        escapeHtml: escapeHtml,

        formatNumber: function (value) {
            return Number(value == null ? 0 : value).toLocaleString();
        },

        toast: function (message, type) {
            var host = document.getElementById("hwToasts");
            if (!host) {
                host = document.createElement("div");
                host.id = "hwToasts";
                host.className = "hw-toasts";
                host.setAttribute("role", "status");
                host.setAttribute("aria-live", "polite");
                document.body.appendChild(host);
            }
            var item = document.createElement("div");
            item.className = "alert alert-" + (type || "info") + " hw-toast";
            item.textContent = message;
            host.appendChild(item);
            setTimeout(function () { item.remove(); }, 6000);
        }
    };

    /* ---------------- app shell (sidebar + mobile menu) ---------------- */
    var shell = {
        render: function (user, activeKey) {
            var sidebar = document.getElementById("appSidebar");
            if (!sidebar) return;

            var groups = {};
            CFG.NAV.forEach(function (item) {
                var allowed = item.home || (item.roles && item.roles.indexOf(user.role) !== -1);
                if (!allowed) return;
                var href = item.home ? auth.homeFor(user.role) : url(item.href);
                if (!href) return;
                (groups[item.group] = groups[item.group] || []).push({ item: item, href: href });
            });

            var links = Object.keys(groups).map(function (group) {
                return '<div class="hw-nav-label">' + escapeHtml(group) + "</div>" +
                    groups[group].map(function (entry) {
                        var current = entry.item.key === activeKey ? ' aria-current="page"' : "";
                        return '<a href="' + escapeHtml(entry.href) + '"' + current + '><i class="bi ' +
                            entry.item.icon + '" aria-hidden="true"></i><span>' +
                            escapeHtml(entry.item.label) + "</span></a>";
                    }).join("");
            }).join("");

            var name = user.full_name || user.username || "User";
            sidebar.innerHTML =
                '<div class="hw-brand"><span class="hw-logo"><i class="bi bi-hospital" aria-hidden="true"></i></span>' +
                "<div><strong>" + escapeHtml(CFG.APP_NAME) + "</strong><small>" + escapeHtml(CFG.APP_SUBTITLE) + "</small></div></div>" +
                '<nav class="hw-nav" aria-label="Main navigation">' + links + "</nav>" +
                '<div class="hw-user"><span class="hw-avatar" aria-hidden="true">' + escapeHtml(name.charAt(0).toUpperCase()) + "</span>" +
                '<div class="hw-user-text"><strong>' + escapeHtml(name) + "</strong><small>" + escapeHtml(user.role) + "</small></div>" +
                '<button type="button" class="hw-icon-btn" id="hwLogout" title="Sign out" aria-label="Sign out"><i class="bi bi-box-arrow-right" aria-hidden="true"></i></button></div>';

            var logoutButton = document.getElementById("hwLogout");
            logoutButton.addEventListener("click", async function () {
                logoutButton.disabled = true;
                var done = await auth.logout();
                if (done === false) logoutButton.disabled = false;
            });

            shell.bindMenu(sidebar);
        },

        bindMenu: function (sidebar) {
            var topbar = document.querySelector(".hw-topbar");
            if (topbar && !document.getElementById("hwMenuToggle")) {
                var toggle = document.createElement("button");
                toggle.type = "button";
                toggle.id = "hwMenuToggle";
                toggle.className = "hw-icon-btn hw-menu-toggle";
                toggle.setAttribute("aria-label", "Open menu");
                toggle.innerHTML = '<i class="bi bi-list" aria-hidden="true"></i>';
                topbar.insertBefore(toggle, topbar.firstChild);
            }
            var button = document.getElementById("hwMenuToggle");
            if (!button || menuBound) return;
            menuBound = true;

            function setOpen(open) {
                sidebar.classList.toggle("show", open);
                document.body.classList.toggle("hw-menu-open", open);
                button.setAttribute("aria-expanded", String(open));
            }
            button.addEventListener("click", function (event) {
                event.stopPropagation();
                setOpen(!sidebar.classList.contains("show"));
            });
            document.addEventListener("click", function (event) {
                if (sidebar.classList.contains("show") && !sidebar.contains(event.target)) setOpen(false);
            });
            document.addEventListener("keydown", function (event) {
                if (event.key === "Escape") setOpen(false);
            });
        }
    };

    global.HWMS = { config: CFG, api: api, auth: auth, ui: ui, shell: shell, url: url };
})(window);
