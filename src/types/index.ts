export type Role = "employee" | "admin";

export type ReservationStatus =
  | "booked"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "expired";

export type ReservationType = "trip" | "maintenance";

export type ReservationEventAction =
  | "created"
  | "picked_up"
  | "returned"
  | "extended"
  | "rescheduled"
  | "cancelled"
  | "expired"
  | "changed";

export type WaitlistStatus = "waiting" | "booked" | "cancelled" | "expired";

/** Wpis na liście oczekujących (tabela waitlist). vehicle_id = null: dowolne auto. */
export interface WaitlistEntry {
  id: string;
  user_id: string;
  vehicle_id: string | null;
  wanted_start: string;
  wanted_end: string;
  purpose: string;
  status: WaitlistStatus;
  created_at: string;
  notified_at: string | null;
  reservation_id: string | null;
  /** Miejsce w kolejce: kto wcześniej, ten pierwszy dostaje zwolnione auto (0020). */
  queued_at: string;
  /** Auto czekające na tę osobę do offer_expires_at (10 min); potem przechodzi dalej. */
  offered_vehicle_id: string | null;
  offer_expires_at: string | null;
}

/**
 * Powiadomienie w aplikacji (tabela notifications):
 * slot_free — auto wolne w terminie, na który czekam (lista oczekujących);
 * vehicle_freed — ktoś anulował rezerwację (0019) albo oddał auto wcześniej (0022), auto wolne dla wszystkich;
 * late_return — spóźniony zwrot blokuje odbiór następnej osoby (dla spóźnionego i admina);
 * vehicle_back — spóźnione auto wróciło, można odbierać (0021).
 */
export interface AppNotification {
  id: string;
  user_id: string;
  created_at: string;
  kind: "slot_free" | "vehicle_freed" | "late_return" | "vehicle_back";
  title: string;
  body: string;
  waitlist_id: string | null;
  vehicle_id: string | null;
  reservation_id: string | null;
  read_at: string | null;
}

export type ReservationEventActorRole = "employee" | "admin" | "system";

/** Wpis historii rezerwacji (tabela reservation_events, zapisuje go trigger w bazie). */
export interface ReservationEvent {
  id: number;
  reservation_id: string;
  at: string;
  actor_id: string | null;
  actor_role: ReservationEventActorRole;
  action: ReservationEventAction;
  details: Record<string, unknown>;
  /** Imię i nazwisko autora — tylko gdy RLS pozwala odczytać jego profil (admin, sam autor). */
  actor_name: string | null;
}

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
  /** Ostatnia zmiana roli (set_user_role) — kiedy i przez kogo. */
  role_changed_at: string | null;
  role_changed_by: string | null;
  /** Firma pracownika (0030); null = nieprzypisany. */
  company_id: string | null;
}

export interface Company {
  id: string;
  name: string;
}

/** Marka i dane firmy — tylko dla admina (RLS, 0030). */
export interface CompanyDetails {
  company_id: string;
  brand: string;
  tax_id: string;
  address: string;
  email: string;
  phone: string;
  notes: string;
}

export interface Vehicle {
  id: string;
  name: string;
  plate_number: string;
  /** Firma, do której przypisane jest auto (0028); null = jeszcze nieprzypisane. */
  company: Company | null;
  /** Ścieżka zdjęcia w buckecie `vehicles`; null = zdjęcie z /public albo ikona. */
  photo_path: string | null;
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

/** Okres raportu (fleet_report): granice w czasie Europe/Warsaw, end włącznie. */
export interface ReportPeriodInfo {
  kind: "week" | "month" | "year";
  start: string;
  end: string;
  workdays: number;
  capacity_hours: number;
}

export interface ReportKpis {
  total_distance_km: number;
  trips: number;
  /** Faktyczne godziny jazdy / (aktywne auta × dni robocze × 10 h). */
  utilization_pct: number;
  empty_blocks_pct: number;
  /** Wpisy listy oczekujących, które wygasły bez rezerwacji. */
  unserved_requests: number;
  unserved_hours: number;
}

export interface ReportVehicleSummary {
  vehicle_id: string;
  vehicle_name: string;
  company_id: string | null;
  company_name: string | null;
  /** Godziny pracy w okresie, gdy auto było we flocie. */
  capacity_hours: number;
  distance_km: number;
  trips: number;
  reserved_hours: number;
  actual_hours: number;
  utilization_pct: number;
}

export interface ReportUserSummary {
  user_id: string;
  full_name: string;
  distance_km: number;
  trips: number;
  reserved_hours: number;
  actual_hours: number;
}
