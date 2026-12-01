"use strict";

// The Printing Assistant role has no implemented screens yet. This page only
// confirms the session, shows the shared shell and lets the user sign out.
(async function init() {
    try {
        await HWMS.auth.requireUser(["Printing Assistant"], "dashboard");
    } catch (error) {
        if (error.redirecting) return;
        const box = document.getElementById("pageAlert");
        box.textContent = error.message;
        box.className = "alert alert-danger";
    }
})();
