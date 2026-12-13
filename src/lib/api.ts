import type { PostgrestError } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  MonthlyReportKpis,
  MonthlyUserSummary,
  MonthlyVehicleSummary,
  Profile,
  ReservationWithMeta,
  Vehicle,
  VehicleWithStatus,
} from "@/types";

export type Result = { ok: true } | { ok: false; error: string };

// Licznik auta (current_odometer_km) nie jest dostępny przez SELECT — tylko przez RPC vehicle_odometers.
const VEHICLE_COLUMNS = "id, name, plate_number, is_active" as const;
const RESERVATION_WITH_META =
  "*, vehicle:vehicles(id, name, plate_number, is_active), user:profiles!reservations_user_id_fkey(*), trip_log:trip_logs(*)" as const;

type VehiclePublic = Omit<Vehicle, "current_odometer_km">;

// Tłumaczy błędy PostgreSQL/PostgREST na komunikaty dla użytkownika.
function toMessage(error: PostgrestError): string {
  switch (error.code) {
    case "23P01":
      return "Ten termin koliduje z inną rezerwacją tego auta. Wybierz inny przedział.";
    case "42501":
      return error.message.includes("row-level security")
        ? "Brak uprawnień do tej operacji."
        : error.message;
    case "23514":
      // Reguła godzin z triggera enforce_trip_hours (komunikat po polsku z bazy).
      if (error.message.startsWith("trip_hours:")) {
        return error.message.slice("trip_hours:".length).trim();
      }
      if (error.message.includes("odometer")) {
        return "Stan licznika nie może być niższy niż poprzedni.";
      }
      if (error.message.includes("planned_end")) {
        return "Koniec musi być późniejszy niż początek.";
      }
      return error.message;
    case "P0002":
      return error.message;
    case "PGRST301":
    case "PGRST303":
      return "Sesja wygasła — zaloguj się ponownie.";
    default:
      if (/permission denied|forbidden/i.test(error.message ?? "")) {
        return "Brak dostępu do danych (RLS/GRANT). Uruchom migrację profiles w Supabase.";
      }
      return "Nie udało się zapisać zmian. Spróbuj ponownie.";
  }
}

function fail(error: PostgrestError): { ok: false; error: string } {
  return { ok: false, error: toMessage(error) };
}

function unwrap<T>(data: T | null, error: PostgrestError | null): T {
  if (error) throw new Error(toMessage(error));
  if (data === null) throw new Error("Brak danych.");
  return data;
}

type ReservationRowWithMeta = Omit<
  ReservationWithMeta,
  "vehicle" | "user" | "trip_log"
> & {
  vehicle: VehiclePublic | null;
  user: Profile | null;
  trip_log: ReservationWithMeta["trip_log"];
};

/** Stany liczników widoczne dla bieżącego użytkownika (admin: wszystkie, pracownik: auta z jego aktywnych rezerwacji). */
async function fetchOdometers(): Promise<Map<string, number>> {
  const { data, error } = await getSupabaseBrowserClient().rpc("vehicle_odometers");
  const rows = unwrap(data, error);
  return new Map(rows.map((r) => [r.vehicle_id, r.current_odometer_km]));
}

function withOdometer(v: VehiclePublic, odometers: Map<string, number>): Vehicle {
  return { ...v, current_odometer_km: odometers.get(v.id) ?? null };
}

function withMeta(
  row: ReservationRowWithMeta,
  odometers: Map<string, number> = new Map(),
): ReservationWithMeta {
  return {
    ...row,
    vehicle: row.vehicle ? withOdometer(row.vehicle, odometers) : undefined,
    user: row.user ?? undefined,
    trip_log: row.trip_log ?? null,
  };
}

export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(toMessage(error));
  return data;
}

export async function fetchVehicles(): Promise<Vehicle[]> {
  const [vehicles, odometers] = await Promise.all([
    getSupabaseBrowserClient()
      .from("vehicles")
      .select(VEHICLE_COLUMNS)
      .eq("is_active", true)
      .order("name"),
    fetchOdometers(),
  ]);
  return unwrap(vehicles.data, vehicles.error).map((v) => withOdometer(v, odometers));
}

/**
 * Oznacza jako wygasłe rezerwacje nieodebrane 30 min po starcie (reguła w bazie).
 * Wołane przed odczytem, żeby dostępność aut nie pokazywała martwych rezerwacji.
 * Błąd nie blokuje odczytu: przy następnej rezerwacji wygasza je trigger w bazie.
 */
export async function expireNoShows(): Promise<void> {
  await getSupabaseBrowserClient().rpc("expire_no_shows");
}

export async function fetchVehiclesWithStatus(): Promise<VehicleWithStatus[]> {
  const supabase = getSupabaseBrowserClient();
  const now = new Date().toISOString();
  const [vehicles, active] = await Promise.all([
    fetchVehicles(),
    supabase
      .from("reservations")
      .select("vehicle_id, type, effective_end")
      .in("status", ["booked", "in_progress"])
      .lte("planned_start", now)
      .gt("effective_end", now),
  ]);
  const busy = unwrap(active.data, active.error);

  return vehicles.map((v) => {
    const current = busy.filter((r) => r.vehicle_id === v.id);
    const maint = current.find((r) => r.type === "maintenance");
    if (maint) {
      return {
        ...v,
        availability: "maintenance" as const,
        status_label: "W serwisie",
        busy_until: maint.effective_end,
      };
    }
    const trip = current.find((r) => r.type === "trip");
    if (trip) {
      const until = new Date(trip.effective_end).toLocaleTimeString("pl-PL", {
        hour: "2-digit",
        minute: "2-digit",
      });
      return {
        ...v,
        availability: "in_use" as const,
        status_label: `W trasie do ${until}`,
        busy_until: trip.effective_end,
      };
    }
    return {
      ...v,
      availability: "available" as const,
      status_label: "Wolne teraz",
      busy_until: null,
    };
  });
}

export async function fetchReservations(): Promise<ReservationWithMeta[]> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("reservations")
    .select(RESERVATION_WITH_META)
    .order("planned_start", { ascending: true });
  return unwrap(data, error).map((r) => withMeta(r));
}

export async function fetchMyReservations(
  userId: string,
): Promise<ReservationWithMeta[]> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("reservations")
    .select(RESERVATION_WITH_META)
    .eq("user_id", userId)
    .order("planned_start", { ascending: false });
  return unwrap(data, error).map((r) => withMeta(r));
}

export async function fetchActiveReservation(
  userId: string,
): Promise<ReservationWithMeta | null> {
  const since = new Date(Date.now() - 60_000).toISOString();
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("reservations")
    .select(RESERVATION_WITH_META)
    .eq("user_id", userId)
    .eq("type", "trip")
    .in("status", ["booked", "in_progress"])
    .gt("effective_end", since)
    .order("planned_start", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(toMessage(error));
  return data ? withMeta(data, await fetchOdometers()) : null;
}

export async function createReservation(input: {
  vehicle_id: string;
  user_id: string;
  purpose: string;
  planned_start: string;
  planned_end: string;
  type?: "trip" | "maintenance";
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (new Date(input.planned_end) <= new Date(input.planned_start)) {
    return { ok: false, error: "Koniec musi być późniejszy niż początek." };
  }
  const { data, error } = await getSupabaseBrowserClient()
    .from("reservations")
    .insert({ ...input, type: input.type ?? "trip" })
    .select("id")
    .single();
  if (error) return fail(error);
  return { ok: true, id: data.id };
}

/** Rezerwacja od zaraz + odbiór z licznikiem (prosty flow pracownika). */
export async function startTripNow(input: {
  vehicle_id: string;
  user_id: string;
  purpose: string;
  planned_start: string;
  planned_end: string;
  odometer_km: number;
}): Promise<Result> {
  const created = await createReservation({
    vehicle_id: input.vehicle_id,
    user_id: input.user_id,
    purpose: input.purpose,
    planned_start: input.planned_start,
    planned_end: input.planned_end,
  });
  if (!created.ok) return created;
  const picked = await pickupVehicle(created.id, input.odometer_km);
  if (!picked.ok) return picked;
  return { ok: true };
}

export async function pickupVehicle(
  reservationId: string,
  odometerStart: number,
): Promise<Result> {
  const { error } = await getSupabaseBrowserClient().rpc("pickup_vehicle", {
    p_reservation_id: reservationId,
    p_odometer_start_km: odometerStart,
  });
  return error ? fail(error) : { ok: true };
}

export async function returnVehicle(
  reservationId: string,
  odometerEnd: number,
): Promise<Result> {
  const { error } = await getSupabaseBrowserClient().rpc("return_vehicle", {
    p_reservation_id: reservationId,
    p_odometer_end_km: odometerEnd,
  });
  return error ? fail(error) : { ok: true };
}

export async function extendReservation(
  reservationId: string,
  minutes: 30 | 60,
): Promise<Result> {
  const { error } = await getSupabaseBrowserClient().rpc("extend_reservation", {
    p_reservation_id: reservationId,
    p_minutes: minutes,
  });
  if (error?.code === "23P01") {
    return {
      ok: false,
      error: "Nie można przedłużyć — następna rezerwacja blokuje termin.",
    };
  }
  return error ? fail(error) : { ok: true };
}

export async function cancelReservation(
  reservationId: string,
  reason: string,
): Promise<Result> {
  if (!reason.trim()) return { ok: false, error: "Podaj powód anulowania." };
  const { error } = await getSupabaseBrowserClient().rpc("cancel_reservation", {
    p_reservation_id: reservationId,
    p_reason: reason.trim(),
  });
  return error ? fail(error) : { ok: true };
}

export async function setVehicleMaintenance(input: {
  vehicle_id: string;
  admin_id: string;
  start: string;
  end: string;
}): Promise<Result> {
  return createReservation({
    vehicle_id: input.vehicle_id,
    user_id: input.admin_id,
    purpose: "Serwis",
    planned_start: input.start,
    planned_end: input.end,
    type: "maintenance",
  });
}

/** @param month w formacie `yyyy-MM` */
export async function fetchMonthlyReport(month: string): Promise<{
  kpis: MonthlyReportKpis;
  byVehicle: MonthlyVehicleSummary[];
  byUser: MonthlyUserSummary[];
}> {
  const { data, error } = await getSupabaseBrowserClient().rpc(
    "monthly_report",
    { p_month: `${month}-01` },
  );
  const report = unwrap(data, error);
  return {
    kpis: report.kpis,
    byVehicle: report.by_vehicle,
    byUser: report.by_user,
  };
}
