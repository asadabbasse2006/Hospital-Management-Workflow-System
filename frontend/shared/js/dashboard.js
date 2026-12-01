/* =========================================================
   HWMS shared dashboard runtime (Doctor, Receptionist,
   Pharmacy, Laboratory). Requires hwms.js.
   Expected page elements: #dashboardAlert, #refreshBtn,
   #todayDate, #welcomeName (all optional).
   ========================================================= */
(function (global) {
    "use strict";

    var HWMS = global.HWMS;
    var REFRESH_ICON = '<i class="bi bi-arrow-clockwise" aria-hidden="true"></i>';
    var SPINNER = '<span class="spinner-border spinner-border-sm" role="status" aria-label="Loading"></span>';

    function byId(id) { return document.getElementById(id); }

    function setMetric(id, value) {
        var element = byId(id);
        if (element) element.textContent = HWMS.ui.formatNumber(value);
    }

    // options: roles, endpoint, label, render(data, user), onUser(user)
    async function init(options) {
        var alertBox = byId("dashboardAlert");
        var refreshButton = byId("refreshBtn");
        var user = null;

        function showAlert(message) {
            if (!alertBox) return;
            alertBox.textContent = message;
            alertBox.className = "alert alert-danger";
        }
        function hideAlert() {
            if (!alertBox) return;
            alertBox.textContent = "";
            alertBox.className = "alert d-none";
        }

        var today = byId("todayDate");
        if (today) {
            today.textContent = new Date().toLocaleDateString("en-PK", {
                weekday: "long", day: "numeric", month: "long", year: "numeric"
            });
        }

        async function load() {
            hideAlert();
            if (refreshButton) { refreshButton.disabled = true; refreshButton.innerHTML = SPINNER; }
            try {
                var data = await HWMS.api.get(options.endpoint);
                options.render(data, user);
            } catch (error) {
                if (!error.redirecting) showAlert(error.message || "Unable to load " + options.label + ".");
            } finally {
                if (refreshButton) { refreshButton.disabled = false; refreshButton.innerHTML = REFRESH_ICON; }
            }
        }

        try {
            user = await HWMS.auth.requireUser(options.roles, "dashboard");
        } catch (error) {
            if (!error.redirecting) showAlert(error.message || "Unable to initialize " + options.label + ".");
            return;
        }

        var welcome = byId("welcomeName");
        if (welcome) welcome.textContent = user.full_name || user.username || user.role;
        if (options.onUser) options.onUser(user);

        if (refreshButton) refreshButton.addEventListener("click", load);
        await load();
    }

    HWMS.dashboard = { init: init, setMetric: setMetric };
})(window);
