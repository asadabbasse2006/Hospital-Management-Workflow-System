"use strict";

HWMS.dashboard.init({
    roles: ["Doctor"],
    endpoint: "/dashboard/doctor",
    label: "Doctor Dashboard",
    render(data) {
        const set = HWMS.dashboard.setMetric;
        set("activeVisits", data.assigned_active_visits);
        set("pendingConsultations", data.pending_consultations);
        set("completedConsultations", data.completed_consultations);

        set("summaryActive", data.assigned_active_visits);
        set("summaryPending", data.pending_consultations);
        set("summaryCompleted", data.completed_consultations);
    },
});
