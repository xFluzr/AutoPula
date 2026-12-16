import type { PostgrestError } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { VEHICLE_PHOTO_BUCKET, preparePhoto } from "@/lib/vehicle-images";
import type {
  Company,
  CompanyDetails,
  ReportKpis,
  ReportPeriodInfo,
  ReportUserSummary,
  ReportVehicleSummary,
  Profile,
  ReservationEvent,
  AppNotification,
  ReservationWithMeta,
  Vehicle,
  WaitlistEntry,
  VehicleWithStatus,
} from "@/types";

export type Result = { ok: true } | { ok: false; error: string };

// Licznik auta (current_odometer_km) nie jest dostępny przez SELECT — tylko przez RPC vehicle_odometers.
const VEHICLE_COLUMNS =
  "id, name, plate_number, is_active, photo_path, company:companies(id, name)" as const;
const RESERVATION_WITH_META =
  "*, vehicle:vehicles(id, name, plate_number, is_active, photo_path, company:companies(id, name)), user:profiles!reservations_user_id_fkey(*), trip_log:trip_logs(*)" as const;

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
      // Reguły z triggerów i RPC (godziny, serwis, lista oczekujących) — komunikat po polsku z bazy.
      for (const prefix of ["trip_hours:", "maintenance:", "waitlist_hold:", "waitlist:", "late_return:", "one_car:", "vehicle:"]) {
        if (error.message.startsWith(prefix)) {
          return error.message.slice(prefix.length).trim();
        }
      }
      if (error.message.includes("odometer")) {
        return "Stan licznika nie może być niższy niż poprzedni.";
      }
      if (error.message.includes("tax_id")) return "NIP musi mieć 10 cyfr.";
      if (error.message.includes("planned_end")) {
        return "Koniec musi być późniejszy niż początek.";
      }
      return error.message;
    case "23505":
      if (error.message.includes("plate")) return "Auto z tą rejestracją jest już we flocie.";
      if (error.message.includes("companies")) return "Taka firma jest już na liście.";
      return "Taki wpis już istnieje.";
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

/** Wszyscy użytkownicy (RLS: tylko admin widzi cudze profile), alfabetycznie. */
export async function fetchUsers(): Promise<Profile[]> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("profiles")
    .select("*")
    .order("full_name");
  return unwrap(data, error);
}

/** Nadanie / odebranie roli admina. Zasady (nie sobie, nie kontu demo) pilnuje baza. */
export async function setUserRole(userId: string, role: "employee" | "admin"): Promise<Result> {
  const { error } = await getSupabaseBrowserClient().rpc("set_user_role", {
    p_user_id: userId,
    p_role: role,
  });
  return error ? fail(error) : { ok: true };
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

export async function fetchCompanies(): Promise<Company[]> {
  const { data, error } = await getSupabaseBrowserClient().from("companies").select("id, name").order("name");
  return unwrap(data, error);
}

export async function createCompany(
  name: string,
): Promise<{ ok: true; company: Company } | { ok: false; error: string }> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("companies")
    .insert({ name: name.trim() })
    .select("id, name")
    .single();
  return error ? fail(error) : { ok: true, company: data };
}

/** Usuwa firmę; jej auta i pracownicy zostają bez firmy (0030). */
export async function deleteCompany(id: string): Promise<Result> {
  const { error } = await getSupabaseBrowserClient().from("companies").delete().eq("id", id).select("id").single();
  return error ? fail(error) : { ok: true };
}

/** Marka i dane firm (RLS: tylko admin). */
export async function fetchCompanyDetails(): Promise<CompanyDetails[]> {
  const { data, error } = await getSupabaseBrowserClient().from("company_details").select("*");
  return unwrap(data, error);
}

export async function saveCompanyDetails(details: CompanyDetails): Promise<Result> {
  const { error } = await getSupabaseBrowserClient().from("company_details").upsert(details);
  return error ? fail(error) : { ok: true };
}

export async function setUserCompany(userId: string, companyId: string | null): Promise<Result> {
  const { error } = await getSupabaseBrowserClient().rpc("set_user_company", {
    p_user_id: userId,
    p_company_id: companyId,
  });
  return error ? fail(error) : { ok: true };
}

/** Auta wycofane z floty (mają historię, więc nie znikają z bazy). */
export async function fetchRetiredVehicles(): Promise<Vehicle[]> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("vehicles")
    .select(VEHICLE_COLUMNS)
    .eq("is_active", false)
    .order("name");
  return unwrap(data, error).map((v) => ({ ...v, current_odometer_km: null }));
}

/** Usuwa auto bez historii, a auto z przejazdami wycofuje i anuluje jego rezerwacje. */
export async function removeVehicle(
  vehicle: Pick<Vehicle, "id" | "photo_path">,
): Promise<{ ok: true; retired: boolean } | { ok: false; error: string }> {
  const supabase = getSupabaseBrowserClient();
  const { data, error } = await supabase.rpc("remove_vehicle", { p_vehicle_id: vehicle.id });
  if (error) return fail(error);
  const retired = data === "retired";
  if (!retired && vehicle.photo_path) {
    await supabase.storage.from(VEHICLE_PHOTO_BUCKET).remove([vehicle.photo_path]);
  }
  return { ok: true, retired };
}

export async function restoreVehicle(id: string): Promise<Result> {
  const { error } = await getSupabaseBrowserClient()
    .from("vehicles")
    .update({ is_active: true, out_of_fleet_since: null })
    .eq("id", id)
    .select("id")
    .single();
  return error ? fail(error) : { ok: true };
}

export async function removeVehiclePhoto(vehicleId: string, path: string): Promise<Result> {
  const supabase = getSupabaseBrowserClient();
  const { error } = await supabase.from("vehicles").update({ photo_path: null }).eq("id", vehicleId);
  if (error) return fail(error);
  await supabase.storage.from(VEHICLE_PHOTO_BUCKET).remove([path]);
  return { ok: true };
}

/**
 * Nowe auto albo zmiana danych istniejącego (RLS: tylko admin). Licznik podaje się tylko przy
 * dodaniu — później zmieniają go wyłącznie odbiory i zwroty.
 */
export async function saveVehicle(input: {
  id: string | null;
  name: string;
  plate_number: string;
  company_id: string | null;
  odometerKm: number;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { id, odometerKm, ...fields } = input;
  const table = getSupabaseBrowserClient().from("vehicles");
  const { data, error } = await (id
    ? table.update(fields).eq("id", id)
    : table.insert({ ...fields, current_odometer_km: odometerKm })
  )
    .select("id")
    .single();
  return error ? fail(error) : { ok: true, id: data.id };
}

/** Zapisuje zdjęcie auta w Storage i usuwa poprzednie. Nowa nazwa pliku omija pamięć podręczną. */
export async function setVehiclePhoto(
  vehicleId: string,
  file: File,
  previousPath: string | null,
): Promise<Result> {
  const photo = await preparePhoto(file);
  if (!photo) return { ok: false, error: "Nie można odczytać zdjęcia. Wybierz plik JPG, PNG albo WebP." };
  const supabase = getSupabaseBrowserClient();
  const bucket = supabase.storage.from(VEHICLE_PHOTO_BUCKET);
  const path = `${vehicleId}/${Date.now()}.jpg`;
  const { error: uploadError } = await bucket.upload(path, photo, { contentType: "image/jpeg" });
  if (uploadError) return { ok: false, error: "Nie udało się wysłać zdjęcia. Spróbuj ponownie." };
  const { error } = await supabase.from("vehicles").update({ photo_path: path }).eq("id", vehicleId);
  if (error) {
    await bucket.remove([path]);
    return fail(error);
  }
  if (previousPath) await bucket.remove([previousPath]);
  return { ok: true };
}

/**
 * Oznacza jako wygasłe rezerwacje nieodebrane 30 min po starcie (reguła w bazie).
 * Wołane przed odczytem, żeby dostępność aut nie pokazywała martwych rezerwacji.
 * Błąd nie blokuje odczytu: przy następnej rezerwacji wygasza je trigger w bazie.
 */
export async function expireNoShows(): Promise<void> {
  await getSupabaseBrowserClient().rpc("expire_no_shows");
}

function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
}

export async function fetchVehiclesWithStatus(): Promise<VehicleWithStatus[]> {
  const supabase = getSupabaseBrowserClient();
  const now = new Date().toISOString();
  const [vehicles, active, holds] = await Promise.all([
    fetchVehicles(),
    supabase
      .from("reservations")
      .select("vehicle_id, type, effective_end")
      .in("status", ["booked", "in_progress"])
      .lte("planned_start", now)
      .gt("effective_end", now),
    fetchHoldSlots(),
  ]);
  const busy = unwrap(active.data, active.error);
  const nowMs = Date.now();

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
      const until = formatClock(trip.effective_end);
      return {
        ...v,
        availability: "in_use" as const,
        status_label: `W trasie do ${until}`,
        busy_until: trip.effective_end,
      };
    }
    // Auto czeka teraz na osobę z listy oczekujących — dla innych zajęte do końca blokady.
    const hold = holds.find(
      (h) =>
        h.vehicle_id === v.id &&
        new Date(h.planned_start).getTime() <= nowMs &&
        new Date(h.effective_end).getTime() > nowMs,
    );
    if (hold?.held_until) {
      return {
        ...v,
        availability: "in_use" as const,
        status_label: `Czeka na osobę z listy do ${formatClock(hold.held_until)}`,
        busy_until: hold.held_until,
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
    // Wyjazd w trasie zostaje aktywny do zwrotu, także po planowanym końcu — inaczej
    // spóźniony kierowca nie miałby przycisku „Zwrot kluczyków”.
    .or(`status.eq.in_progress,and(status.eq.booked,effective_end.gt."${since}")`)
    // W trasie przed zaplanowanymi ("in_progress" > "booked"): najpierw zwrot, potem kolejny odbiór.
    .order("status", { ascending: false })
    .order("planned_start", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(toMessage(error));
  return data ? withMeta(data, await fetchOdometers()) : null;
}

export type BusySlot = {
  id: string;
  /** Czyja rezerwacja (blokada z listy oczekujących nie zdradza osoby). */
  user_id?: string;
  vehicle_id: string;
  /** hold — auto czeka na osobę z listy oczekujących (0020), do `held_until`. */
  type: "trip" | "maintenance" | "hold";
  planned_start: string;
  effective_end: string;
  held_until?: string;
};

/** Cudze blokady z listy oczekujących (10 min na pierwszą osobę z kolejki) jako zajętość. */
async function fetchHoldSlots(): Promise<BusySlot[]> {
  const { data, error } = await getSupabaseBrowserClient().rpc("waitlist_holds");
  return unwrap(data, error).map((h) => ({
    id: h.id,
    vehicle_id: h.vehicle_id,
    type: "hold" as const,
    planned_start: h.wanted_start,
    effective_end: h.wanted_end,
    held_until: h.held_until,
  }));
}

/** Aktywne rezerwacje i blokady z listy wszystkich aut w przedziale — które auto jest wolne. */
export async function fetchBusySlots(fromIso: string, toIso: string): Promise<BusySlot[]> {
  const [res, holds] = await Promise.all([
    getSupabaseBrowserClient()
      .from("reservations")
      .select("id, user_id, vehicle_id, type, planned_start, effective_end")
      .in("status", ["booked", "in_progress"])
      .lt("planned_start", toIso)
      .gt("effective_end", fromIso)
      .order("planned_start"),
    fetchHoldSlots(),
  ]);
  const from = new Date(fromIso).getTime();
  const to = new Date(toIso).getTime();
  return [
    ...unwrap(res.data, res.error),
    ...holds.filter(
      (h) => new Date(h.planned_start).getTime() < to && new Date(h.effective_end).getTime() > from,
    ),
  ];
}

export type ReportTrip = {
  id: string;
  user_id: string;
  user_name: string;
  user_company_id: string | null;
  vehicle_name: string;
  plate_number: string;
  purpose: string;
  actual_start: string;
  actual_end: string;
  odometer_start_km: number;
  odometer_end_km: number;
  distance_km: number;
};

/**
 * Zakończone wyjazdy z okresu [from, to) (wg daty zwrotu, jak fleet_report) i liczba
 * nieodebranych rezerwacji na osobę. Admin widzi wszystkich, pracownik — RLS — tylko siebie.
 */
export async function fetchReportTrips(
  fromDate: Date,
  toDate: Date,
): Promise<{
  trips: ReportTrip[];
  noShows: Record<string, number>;
}> {
  const from = fromDate.toISOString();
  const to = toDate.toISOString();
  const supabase = getSupabaseBrowserClient();
  const [done, expired] = await Promise.all([
    supabase
      .from("reservations")
      .select(RESERVATION_WITH_META)
      .eq("type", "trip")
      .eq("status", "completed")
      .gte("actual_end", from)
      .lt("actual_end", to)
      .order("actual_start"),
    supabase
      .from("reservations")
      .select("user_id")
      .eq("type", "trip")
      .eq("status", "expired")
      .gte("planned_start", from)
      .lt("planned_start", to),
  ]);
  const trips: ReportTrip[] = unwrap(done.data, done.error).flatMap((row) => {
    const r = withMeta(row);
    const log = r.trip_log;
    if (!log || log.odometer_end_km == null || !r.actual_start || !r.actual_end) return [];
    return [
      {
        id: r.id,
        user_id: r.user_id,
        user_name: r.user?.full_name ?? "—",
        user_company_id: r.user?.company_id ?? null,
        vehicle_name: r.vehicle?.name ?? "—",
        plate_number: r.vehicle?.plate_number ?? "",
        purpose: r.purpose,
        actual_start: r.actual_start,
        actual_end: r.actual_end,
        odometer_start_km: log.odometer_start_km,
        odometer_end_km: log.odometer_end_km,
        distance_km: log.distance_km ?? log.odometer_end_km - log.odometer_start_km,
      },
    ];
  });
  const noShows: Record<string, number> = {};
  for (const row of unwrap(expired.data, expired.error)) {
    noShows[row.user_id] = (noShows[row.user_id] ?? 0) + 1;
  }
  return { trips, noShows };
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

/**
 * Zmiana terminu (i opcjonalnie auta) zaplanowanej rezerwacji — właściciel albo admin.
 * Kolizję (23P01), godziny 8–18 i historię pilnuje baza.
 */
export async function rescheduleReservation(input: {
  id: string;
  planned_start: string;
  planned_end: string;
  vehicle_id: string;
}): Promise<Result> {
  if (new Date(input.planned_end) <= new Date(input.planned_start)) {
    return { ok: false, error: "Koniec musi być późniejszy niż początek." };
  }
  const { error } = await getSupabaseBrowserClient().rpc("reschedule_reservation", {
    p_reservation_id: input.id,
    p_start: input.planned_start,
    p_end: input.planned_end,
    p_vehicle_id: input.vehicle_id,
  });
  return error ? fail(error) : { ok: true };
}

export type PickupCheck =
  | { status: "ok" }
  | { status: "moved"; from_vehicle: string; vehicle_id: string; vehicle_name: string; plate_number: string }
  | { status: "wait" | "blocked"; message: string };

/**
 * Krok przed odbiorem (0021): auto jeszcze w trasie po terminie → baza sama przenosi
 * rezerwację na inne wolne auto albo zwraca powód blokady (i powiadamia spóźnionego oraz admina).
 */
export async function preparePickup(reservationId: string): Promise<PickupCheck> {
  const { data, error } = await getSupabaseBrowserClient().rpc("prepare_pickup", {
    p_reservation_id: reservationId,
  });
  if (error) return { status: "blocked", message: toMessage(error) };
  return data as PickupCheck;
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

/**
 * Aktywne wyjazdy auta nachodzące na przedział serwisu — podgląd dla admina przed zapisem.
 * Zaplanowane (booked) baza anuluje przy zapisie serwisu; trwający (in_progress) blokuje zapis.
 */
export async function fetchMaintenanceConflicts(
  vehicleId: string,
  fromIso: string,
  toIso: string,
): Promise<ReservationWithMeta[]> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("reservations")
    .select(RESERVATION_WITH_META)
    .eq("vehicle_id", vehicleId)
    .eq("type", "trip")
    .in("status", ["booked", "in_progress"])
    .lt("planned_start", toIso)
    .gt("effective_end", fromIso)
    .order("planned_start");
  return unwrap(data, error).map((r) => withMeta(r));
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

/** Historia zmian rezerwacji (od najstarszej). RLS: właściciel rezerwacji i admin. */
export async function fetchReservationHistory(
  reservationId: string,
): Promise<ReservationEvent[]> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("reservation_events")
    .select("*, actor:profiles(full_name)")
    .eq("reservation_id", reservationId)
    .order("at")
    .order("id");
  return unwrap(data, error).map(({ actor, ...e }) => ({
    ...e,
    actor_name: actor?.full_name ?? null,
  }));
}

/** Moje aktywne wpisy na liście oczekujących (termin jeszcze nie minął). */
export async function fetchMyWaitlist(userId: string): Promise<WaitlistEntry[]> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("waitlist")
    .select("*")
    .eq("user_id", userId)
    .eq("status", "waiting")
    .gt("wanted_end", new Date().toISOString())
    .order("wanted_start");
  return unwrap(data, error);
}

/** Zapis na listę: baza odrzuci, jeśli w tym terminie jest wolne auto albo już czekasz. */
export async function joinWaitlist(input: {
  vehicle_id: string | null;
  start: string;
  end: string;
  purpose: string;
}): Promise<Result> {
  const { error } = await getSupabaseBrowserClient().rpc("join_waitlist", {
    p_vehicle_id: input.vehicle_id,
    p_start: input.start,
    p_end: input.end,
    p_purpose: input.purpose,
  });
  return error ? fail(error) : { ok: true };
}

export async function leaveWaitlist(waitlistId: string): Promise<Result> {
  const { error } = await getSupabaseBrowserClient().rpc("leave_waitlist", {
    p_waitlist_id: waitlistId,
  });
  return error ? fail(error) : { ok: true };
}

/** Rezerwacja z listy jednym dotknięciem (pierwsze wolne auto w terminie wpisu). */
/** Porządki listy: minione wpisy wygasają, niewykorzystana oferta (10 min) przechodzi na następną osobę. */
export async function expireWaitlist(): Promise<void> {
  await getSupabaseBrowserClient().rpc("expire_waitlist");
}

export async function claimWaitlist(waitlistId: string): Promise<Result> {
  const { error } = await getSupabaseBrowserClient().rpc("claim_waitlist", {
    p_waitlist_id: waitlistId,
  });
  return error ? fail(error) : { ok: true };
}

export async function fetchNotifications(): Promise<AppNotification[]> {
  const { data, error } = await getSupabaseBrowserClient()
    .from("notifications")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(30);
  return unwrap(data, error);
}

export async function markNotificationsRead(): Promise<void> {
  await getSupabaseBrowserClient().rpc("mark_notifications_read");
}

/** Usuwa moje powiadomienia (RLS pilnuje, że tylko własne); bez `ids` — wszystkie. */
export async function deleteNotifications(ids?: string[]): Promise<Result> {
  const supabase = getSupabaseBrowserClient();
  const query = supabase.from("notifications").delete();
  const { error } = ids ? await query.in("id", ids) : await query.not("id", "is", null);
  return error ? { ok: false, error: toMessage(error) } : { ok: true };
}

/** Raport floty za tydzień / miesiąc / rok zawierający dzień `day` (yyyy-MM-dd). */
export async function fetchFleetReport(
  period: "week" | "month" | "year",
  day: string,
): Promise<{
  period: ReportPeriodInfo;
  kpis: ReportKpis;
  byVehicle: ReportVehicleSummary[];
  byUser: ReportUserSummary[];
}> {
  const { data, error } = await getSupabaseBrowserClient().rpc("fleet_report", {
    p_period: period,
    p_day: day,
  });
  const report = unwrap(data, error);
  return {
    period: report.period,
    kpis: report.kpis,
    byVehicle: report.by_vehicle,
    byUser: report.by_user,
  };
}
