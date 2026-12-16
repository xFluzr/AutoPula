// Typy schematu Supabase odpowiadające supabase/migrations/*.sql.
// Po zmianie schematu zaktualizuj ręcznie lub wygeneruj: `supabase gen types typescript`.

import type {
  AppNotification,
  Company,
  CompanyDetails,
  ReportKpis,
  ReportPeriodInfo,
  ReportUserSummary,
  ReportVehicleSummary,
  ReservationEventAction,
  ReservationEventActorRole,
  ReservationStatus,
  ReservationType,
  Role,
  WaitlistEntry,
} from "@/types";

type ProfileRow = {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  created_at: string;
  role_changed_at: string | null;
  role_changed_by: string | null;
  company_id: string | null;
};

type VehicleRow = {
  id: string;
  name: string;
  plate_number: string;
  current_odometer_km: number;
  is_active: boolean;
  company_id: string | null;
  photo_path: string | null;
  in_fleet_since: string | null;
  out_of_fleet_since: string | null;
};

type ReservationRow = {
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
};

type TripLogRow = {
  reservation_id: string;
  user_id: string;
  vehicle_id: string;
  odometer_start_km: number;
  odometer_end_km: number | null;
  distance_km: number | null;
};

type ReservationEventRow = {
  id: number;
  reservation_id: string;
  at: string;
  actor_id: string | null;
  actor_role: ReservationEventActorRole;
  action: ReservationEventAction;
  details: Record<string, unknown>;
};

// Interfejs → typ obiektowy: typy Supabase wymagają wierszy przypisywalnych do Record<string, unknown>.
type AsRow<T> = { [K in keyof T]: T[K] };

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: Omit<ProfileRow, "role" | "created_at" | "role_changed_at" | "role_changed_by" | "company_id"> &
          Partial<Pick<ProfileRow, "role" | "created_at" | "role_changed_at" | "role_changed_by" | "company_id">>;
        Update: Partial<ProfileRow>;
        Relationships: [];
      };
      vehicles: {
        Row: VehicleRow;
        Insert: Pick<VehicleRow, "name" | "plate_number"> & Partial<VehicleRow>;
        Update: Partial<VehicleRow>;
        Relationships: [
          {
            foreignKeyName: "vehicles_company_id_fkey";
            columns: ["company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["id"];
          },
        ];
      };
      companies: {
        Row: AsRow<Company>;
        Insert: { name: string };
        Update: never;
        Relationships: [];
      };
      reservations: {
        Row: ReservationRow;
        Insert: Pick<
          ReservationRow,
          "vehicle_id" | "user_id" | "purpose" | "planned_start" | "planned_end"
        > &
          Partial<
            Pick<
              ReservationRow,
              | "id"
              | "type"
              | "status"
              | "actual_start"
              | "actual_end"
              | "cancelled_by"
              | "cancel_reason"
            >
          >;
        Update: Partial<Omit<ReservationRow, "effective_end">>;
        Relationships: [
          {
            foreignKeyName: "reservations_vehicle_id_fkey";
            columns: ["vehicle_id"];
            isOneToOne: false;
            referencedRelation: "vehicles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservations_cancelled_by_fkey";
            columns: ["cancelled_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      company_details: {
        Row: AsRow<CompanyDetails>;
        Insert: AsRow<CompanyDetails>;
        Update: Partial<AsRow<CompanyDetails>>;
        Relationships: [];
      };
      trip_logs: {
        Row: TripLogRow;
        Insert: Omit<TripLogRow, "distance_km" | "odometer_end_km"> &
          Partial<Pick<TripLogRow, "odometer_end_km">>;
        Update: Partial<Omit<TripLogRow, "distance_km">>;
        Relationships: [
          {
            foreignKeyName: "trip_logs_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: true;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
        ];
      };
      reservation_events: {
        Row: ReservationEventRow;
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "reservation_events_reservation_id_fkey";
            columns: ["reservation_id"];
            isOneToOne: false;
            referencedRelation: "reservations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "reservation_events_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      waitlist: {
        Row: AsRow<WaitlistEntry>;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      notifications: {
        Row: AsRow<AppNotification>;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      allowed_email_domains: {
        Row: { domain: string };
        Insert: { domain: string };
        Update: { domain?: string };
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      is_admin: { Args: Record<never, never>; Returns: boolean };
      set_user_role: {
        Args: { p_user_id: string; p_role: "employee" | "admin" };
        Returns: undefined;
      };
      set_user_company: {
        Args: { p_user_id: string; p_company_id: string | null };
        Returns: undefined;
      };
      remove_vehicle: { Args: { p_vehicle_id: string }; Returns: string };
      expire_no_shows: {
        Args: Record<never, never>;
        Returns: number;
      };
      vehicle_odometers: {
        Args: Record<never, never>;
        Returns: { vehicle_id: string; current_odometer_km: number }[];
      };
      pickup_vehicle: {
        Args: { p_reservation_id: string; p_odometer_start_km: number };
        Returns: undefined;
      };
      return_vehicle: {
        Args: { p_reservation_id: string; p_odometer_end_km: number };
        Returns: undefined;
      };
      extend_reservation: {
        Args: { p_reservation_id: string; p_minutes: number };
        Returns: undefined;
      };
      reschedule_reservation: {
        Args: { p_reservation_id: string; p_start: string; p_end: string; p_vehicle_id: string | null };
        Returns: undefined;
      };
      cancel_reservation: {
        Args: { p_reservation_id: string; p_reason: string };
        Returns: undefined;
      };
      join_waitlist: {
        Args: { p_vehicle_id: string | null; p_start: string; p_end: string; p_purpose: string };
        Returns: string;
      };
      leave_waitlist: { Args: { p_waitlist_id: string }; Returns: undefined };
      claim_waitlist: { Args: { p_waitlist_id: string }; Returns: string };
      expire_waitlist: { Args: Record<never, never>; Returns: undefined };
      prepare_pickup: { Args: { p_reservation_id: string }; Returns: unknown };
      waitlist_holds: {
        Args: Record<never, never>;
        Returns: {
          id: string;
          vehicle_id: string;
          wanted_start: string;
          wanted_end: string;
          held_until: string;
        }[];
      };
      mark_notifications_read: { Args: Record<never, never>; Returns: undefined };
      fleet_report: {
        Args: { p_period: string; p_day: string };
        Returns: FleetReportJson;
      };
      monthly_report: {
        Args: { p_month: string };
        Returns: FleetReportJson;
      };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};

export type FleetReportJson = {
  period: AsRow<ReportPeriodInfo>;
  kpis: AsRow<ReportKpis>;
  by_vehicle: AsRow<ReportVehicleSummary>[];
  by_user: AsRow<ReportUserSummary>[];
};
