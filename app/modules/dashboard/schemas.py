
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict


class DashboardBase(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class AdminDashboard(DashboardBase):
    total_users: int
    active_users: int
    total_departments: int
    total_patients: int
    total_visits: int
    active_visits: int
    completed_visits: int
    total_appointments: int
    today_appointments: int
    total_payments_received: Decimal
    outstanding_balance: Decimal


class ReceptionistDashboard(DashboardBase):
    today_appointments: int
    arrived_appointments: int
    pending_appointments: int
    waiting_visits: int
    active_visits: int
    completed_visits_today: int


class DoctorDashboard(DashboardBase):
    assigned_active_visits: int
    pending_consultations: int
    completed_consultations: int


class PharmacyDashboard(DashboardBase):
    low_stock_medicines: int
    near_expiry_medicines: int
    pending_purchase_orders: int
    today_dispensing_count: int


class LaboratoryDashboard(DashboardBase):
    items_awaiting_collection: int
    items_specimen_collected: int
    items_pending_verification: int
    items_reverification_requested: int
    items_finalized: int
    outstanding_correction_requests: int
    completed_correction_requests: int
