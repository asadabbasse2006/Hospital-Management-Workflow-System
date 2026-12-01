"use strict";

// Which dashboard fields each laboratory role sees.
const METRICS = {
    items_awaiting_collection: { elementId: "itemsAwaitingCollection", label: "Items Awaiting Collection", roles: ["Lab Assistant"] },
    items_specimen_collected: { elementId: "itemsSpecimenCollected", label: "Specimens Collected", roles: ["Lab Assistant"] },
    items_pending_verification: { elementId: "itemsPendingVerification", label: "Items Pending Verification", roles: ["Pathologist"] },
    items_reverification_requested: { elementId: "itemsReverificationRequested", label: "Reverification Requested", roles: ["Lab Assistant", "Pathologist"] },
    items_finalized: { elementId: "itemsFinalized", label: "Finalized Items", roles: ["Pathologist"] },
    outstanding_correction_requests: { elementId: "outstandingCorrections", label: "Outstanding Correction Requests", roles: ["Pathologist"] },
    completed_correction_requests: { elementId: "completedCorrections", label: "Completed Correction Requests", roles: ["Pathologist"] },
};

function createSummaryRow(label, value) {
    const row = document.createElement("div");
    row.className = "summary-row";

    const labelElement = document.createElement("span");
    labelElement.textContent = label;

    const valueElement = document.createElement("strong");
    valueElement.textContent = HWMS.ui.formatNumber(value);

    row.append(labelElement, valueElement);
    return row;
}

function applyRoleText(user) {
    const isLabAssistant = user.role === "Lab Assistant";
    const text = (id, assistantText, pathologistText) => {
        document.getElementById(id).textContent = isLabAssistant ? assistantText : pathologistText;
    };

    text("dashboardSubtitle",
        "Department specimen collection and processing overview.",
        "Laboratory verification and correction overview.");
    text("welcomeDescription",
        "Review specimens awaiting collection and your department workload.",
        "Review verification tasks and laboratory correction requests.");
    text("metricsHeading", "Specimen Collection Workload", "Verification Workload");
    text("metricsDescription",
        "Department-specific collection and specimen status counts.",
        "Verification, finalization, and correction request counts.");
    text("summaryDescription",
        "Your department's specimen collection workload.",
        "Your laboratory verification and correction workload.");
}

HWMS.dashboard.init({
    roles: ["Lab Assistant", "Pathologist"],
    endpoint: "/dashboard/laboratory",
    label: "Laboratory Dashboard",
    onUser: applyRoleText,
    render(data, user) {
        const summaryRows = document.getElementById("summaryRows");
        summaryRows.replaceChildren();

        for (const [field, config] of Object.entries(METRICS)) {
            const card = document.querySelector(`[data-metric="${field}"]`);
            const visible = config.roles.includes(user.role);
            card.classList.toggle("d-none", !visible);
            if (!visible) continue;

            const value = data[field] ?? 0;
            HWMS.dashboard.setMetric(config.elementId, value);
            summaryRows.appendChild(createSummaryRow(config.label, value));
        }
    },
});
