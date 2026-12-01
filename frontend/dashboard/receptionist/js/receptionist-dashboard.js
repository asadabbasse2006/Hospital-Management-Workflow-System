"use strict";

HWMS.dashboard.init({
    roles: ["Receptionist"],
    endpoint: "/dashboard/receptionist",
    label: "Receptionist Dashboard",
    render(data) {
        const set = HWMS.dashboard.setMetric;
        set("todayAppointments", data.today_appointments);
        set("arrivedAppointments", data.arrived_appointments);
        set("pendingAppointments", data.pending_appointments);
        set("waitingVisits", data.waiting_visits);
        set("activeVisits", data.active_visits);
        set("completedToday", data.completed_visits_today);

        set("overviewArrived", data.arrived_appointments);
        set("overviewPending", data.pending_appointments);
        set("overviewWaiting", data.waiting_visits);
        set("overviewCompleted", data.completed_visits_today);
    },
});
