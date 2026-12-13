export type Role = "employee" | "admin";

export type ReservationStatus =
  | "booked"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "expired";

export type ReservationType = "trip" | "maintenance";

export type VehicleAvailabilityStatus =
  | "available"
  | "in_use"
  | "maintenance";

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  created_at: string;
}

export interface Vehicle {
  id: string;
  name: string;
  plate_number: string;
  /** null, gdy użytkownik nie ma prawa widzieć licznika (RLS / vehicle_odometers). */
  current_odometer_km: number | null;
  is_active: boolean;
}

export interface Reservation {
  id: string;
  vehicle_id: string;
  user_id: string;
  type: ReservationType;
  status: ReservationStatus;
  purpose: string;
  planned_start: string;
  planned_end: string;
  actual_start: string | null;
  actual_end: string | null;
  effective_end: string;
  cancelled_by: string | null;
  cancel_reason: string | null;
}

export interface TripLog {
  reservation_id: string;
  user_id: string;
  vehicle_id: string;
  odometer_start_km: number;
  odometer_end_km: number | null;
  distance_km: number | null;
}

export interface ReservationWithMeta extends Reservation {
  vehicle?: Vehicle;
  user?: Profile;
  trip_log?: TripLog | null;
}

export interface VehicleWithStatus extends Vehicle {
  availability: VehicleAvailabilityStatus;
  status_label: string;
  busy_until?: string | null;
}

export interface MonthlyReportKpis {
  total_distance_km: number;
  utilization_pct: number;
  empty_blocks_pct: number;
}

export interface MonthlyVehicleSummary {
  vehicle_id: string;
  vehicle_name: string;
  distance_km: number;
  reserved_hours: number;
  actual_hours: number;
}

export interface MonthlyUserSummary {
  user_id: string;
  full_name: string;
  distance_km: number;
  reserved_hours: number;
  actual_hours: number;
}
