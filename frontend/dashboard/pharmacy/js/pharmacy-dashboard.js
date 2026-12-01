"use strict";

HWMS.dashboard.init({
    roles: ["Pharmacy Assistant"],
    endpoint: "/dashboard/pharmacy",
    label: "Pharmacy Dashboard",
    render(data) {
        const set = HWMS.dashboard.setMetric;
        set("lowStockMedicines", data.low_stock_medicines);
        set("nearExpiryMedicines", data.near_expiry_medicines);
        set("pendingPurchaseOrders", data.pending_purchase_orders);
        set("todayDispensing", data.today_dispensing_count);

        set("summaryLowStock", data.low_stock_medicines);
        set("summaryNearExpiry", data.near_expiry_medicines);
        set("summaryOrders", data.pending_purchase_orders);
        set("summaryDispensing", data.today_dispensing_count);
    },
});
