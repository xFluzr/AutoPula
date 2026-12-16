// Testy reguł biznesowych wymuszanych w bazie (wymagania 1, 3, 4, 5, 7 + godziny wydawania aut).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, test } from "node:test";
import {
  ADMIN,
  ANNA,
  CAR,
  CAR2,
  PIOTR,
  applyMigrations,
  as,
  createTestDb,
  errorCode,
  hoursFromNow,
} from "./setup.mjs";

// Ewa S. z seeda: druga osoba z autem, gdy cała flota ma być zajęta (jedna osoba = jedno auto).
const EWA = "11111111-0000-0000-0000-000000000006";

let db;

beforeEach(async () => {
  db = await createTestDb();
});

async function reserve(userId, vehicleId, startH, endH, extra = {}) {
  const { rows } = await as(
    db,
    userId,
    `INSERT INTO reservations (vehicle_id, user_id, purpose, planned_start, planned_end, type)
     VALUES ($1, $2, 'Klient', $3, $4, $5) RETURNING id`,
    [vehicleId, userId, hoursFromNow(startH), hoursFromNow(endH), extra.type ?? "trip"],
  );
  return rows[0].id;
}

describe("3. Rezerwacje bez nakładania się (wymuszone w bazie)", () => {
  test("nakładająca się rezerwacja tego samego auta jest odrzucona", async () => {
    await reserve(ANNA, CAR, 1, 3);
    assert.equal(await errorCode(reserve(PIOTR, CAR, 2, 4)), "23P01");
  });

  test("styk przedziałów [od, do) jest dozwolony", async () => {
    await reserve(ANNA, CAR, 1, 3);
    await reserve(PIOTR, CAR, 3, 5);
  });

  test("inne auto w tym samym czasie jest dozwolone", async () => {
    await reserve(ANNA, CAR, 1, 3);
    await reserve(PIOTR, CAR2, 1, 3);
  });

  test("rezerwacja kilkudniowa blokuje cały zakres", async () => {
    await reserve(ANNA, CAR, 1, 72);
    assert.equal(await errorCode(reserve(PIOTR, CAR, 30, 31)), "23P01");
  });

  test("anulowana rezerwacja nie blokuje terminu", async () => {
    const id = await reserve(ANNA, CAR, 1, 3);
    await as(db, ANNA, "SELECT cancel_reservation($1, 'zmiana planów')", [id]);
    await reserve(PIOTR, CAR, 1, 3);
  });

  test("koniec przed początkiem jest odrzucony", async () => {
    assert.equal(await errorCode(reserve(ANNA, CAR, 3, 1)), "23514");
  });

  test("serwis admina blokuje auto dla pracowników", async () => {
    await reserve(ADMIN, CAR, 0, 48, { type: "maintenance" });
    assert.equal(await errorCode(reserve(ANNA, CAR, 5, 6)), "23P01");
  });

  test("pracownik nie może oznaczyć serwisu ani rezerwować za kogoś", async () => {
    assert.equal(await errorCode(reserve(ANNA, CAR, 1, 2, { type: "maintenance" })), "42501");
    const insertForOther = as(
      db,
      ANNA,
      `INSERT INTO reservations (vehicle_id, user_id, purpose, planned_start, planned_end)
       VALUES ($1, $2, 'x', $3, $4)`,
      [CAR, PIOTR, hoursFromNow(1), hoursFromNow(2)],
    );
    assert.equal(await errorCode(insertForOther), "42501");
  });

  test("przedłużenie kolidujące z kolejną rezerwacją jest odrzucone", async () => {
    const id = await reserve(ANNA, CAR, 1, 2);
    await reserve(PIOTR, CAR, 2.5, 4);
    assert.equal(await errorCode(as(db, ANNA, "SELECT extend_reservation($1, 60)", [id])), "23P01");
    await as(db, ANNA, "SELECT extend_reservation($1, 30)", [id]);
  });

  test("tylko admin anuluje cudzą rezerwację", async () => {
    const id = await reserve(ANNA, CAR, 1, 2);
    assert.equal(await errorCode(as(db, PIOTR, "SELECT cancel_reservation($1, 'x')", [id])), "42501");
    await as(db, ADMIN, "SELECT cancel_reservation($1, 'awaria auta')", [id]);
    const { rows } = await db.query(
      "SELECT status, cancelled_by, cancel_reason FROM reservations WHERE id = $1",
      [id],
    );
    assert.deepEqual(rows[0], { status: "cancelled", cancelled_by: ADMIN, cancel_reason: "awaria auta" });
  });
});

describe("4. Wydanie i zwrot auta, licznik", () => {
  async function odometer(vehicleId) {
    const { rows } = await db.query("SELECT current_odometer_km FROM vehicles WHERE id = $1", [vehicleId]);
    return rows[0].current_odometer_km;
  }

  test("pełny cykl: wydanie, zwrot, aktualizacja licznika auta", async () => {
    const start = await odometer(CAR);
    const id = await reserve(ANNA, CAR, 0, 3);
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [id, start]);
    await as(db, ANNA, "SELECT return_vehicle($1, $2)", [id, start + 120]);
    assert.equal(await odometer(CAR), start + 120);
    const { rows } = await db.query("SELECT distance_km FROM trip_logs WHERE reservation_id = $1", [id]);
    assert.equal(rows[0].distance_km, 120);
  });

  test("wcześniejszy zwrot od razu zwalnia auto dla innych", async () => {
    const start = await odometer(CAR);
    const id = await reserve(ANNA, CAR, 0, 8);
    assert.equal(await errorCode(reserve(PIOTR, CAR, 0.5, 2)), "23P01");
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [id, start]);
    await as(db, ANNA, "SELECT return_vehicle($1, $2)", [id, start + 15]);
    const { rows } = await db.query(
      "SELECT status, effective_end <= now() AS freed FROM reservations WHERE id = $1",
      [id],
    );
    assert.deepEqual(rows[0], { status: "completed", freed: true });
    await reserve(PIOTR, CAR, 0.5, 2);
  });

  test("licznik przy wydaniu nie może być niższy niż przy poprzednim zwrocie", async () => {
    const start = await odometer(CAR);
    const first = await reserve(ANNA, CAR, 0, 1);
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [first, start]);
    await as(db, ANNA, "SELECT return_vehicle($1, $2)", [first, start + 50]);

    // Start za ~1 min: odbiór mieści się w oknie 15 min przed startem.
    const second = await reserve(PIOTR, CAR, 0.02, 2);
    assert.equal(
      await errorCode(as(db, PIOTR, "SELECT pickup_vehicle($1, $2)", [second, start + 49])),
      "23514",
    );
    await as(db, PIOTR, "SELECT pickup_vehicle($1, $2)", [second, start + 50]);
  });

  test("licznik przy zwrocie nie może być niższy niż przy wydaniu", async () => {
    const start = await odometer(CAR);
    const id = await reserve(ANNA, CAR, 0, 1);
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [id, start + 10]);
    assert.equal(
      await errorCode(as(db, ANNA, "SELECT return_vehicle($1, $2)", [id, start + 5])),
      "23514",
    );
  });

  test("licznika auta nie da się cofnąć ręczną edycją", async () => {
    const start = await odometer(CAR);
    assert.equal(
      await errorCode(db.query("UPDATE vehicles SET current_odometer_km = $1 WHERE id = $2", [start - 1, CAR])),
      "23514",
    );
  });

  test("nie można odebrać cudzego auta ani zwrócić nieodebranego", async () => {
    const start = await odometer(CAR);
    const id = await reserve(ANNA, CAR, 0, 1);
    assert.equal(await errorCode(as(db, PIOTR, "SELECT pickup_vehicle($1, $2)", [id, start])), "42501");
    assert.equal(await errorCode(as(db, ANNA, "SELECT return_vehicle($1, $2)", [id, start])), "23514");
  });
});

describe("5. Row Level Security", () => {
  test("każdy widzi zajętość aut, ale przebiegi tylko swoje; admin wszystko", async () => {
    const start = (await db.query("SELECT current_odometer_km FROM vehicles WHERE id = $1", [CAR])).rows[0]
      .current_odometer_km;
    const id = await reserve(ANNA, CAR, 0, 1);
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [id, start]);

    const count = async (userId, sql) => Number((await as(db, userId, sql)).rows[0].n);
    assert.equal(await count(PIOTR, "SELECT count(*) n FROM reservations"), 1);
    assert.equal(await count(PIOTR, "SELECT count(*) n FROM trip_logs"), 0);
    assert.equal(await count(ANNA, "SELECT count(*) n FROM trip_logs"), 1);
    assert.equal(await count(ADMIN, "SELECT count(*) n FROM trip_logs"), 1);
  });

  test("stan licznika auta widzi tylko admin i osoba z aktywną rezerwacją", async () => {
    assert.equal(
      await errorCode(as(db, PIOTR, "SELECT current_odometer_km FROM vehicles")),
      "42501",
    );
    await as(db, PIOTR, "SELECT id, name, plate_number, is_active FROM vehicles");

    await reserve(ANNA, CAR, 1, 2);
    const visible = async (userId) =>
      (await as(db, userId, "SELECT vehicle_id FROM vehicle_odometers()")).rows.map((r) => r.vehicle_id);
    assert.deepEqual(await visible(ANNA), [CAR]);
    assert.deepEqual(await visible(PIOTR), []);
    assert.equal((await visible(ADMIN)).length, 3);
  });

  test("pracownik nie nada sobie roli admina", async () => {
    // Bezpośredni UPDATE profili jest odebrany (migracja 0015), rola tylko przez set_user_role.
    assert.equal(await errorCode(as(db, ANNA, "UPDATE profiles SET role = 'admin' WHERE id = $1", [ANNA])), "42501");
    assert.equal(await errorCode(as(db, ANNA, "SELECT set_user_role($1, 'admin')", [ANNA])), "42501");
    const { rows } = await db.query("SELECT role FROM profiles WHERE id = $1", [ANNA]);
    assert.equal(rows[0].role, "employee");
  });

  test("raport miesięczny tylko dla admina", async () => {
    assert.equal(await errorCode(as(db, ANNA, "SELECT monthly_report(current_date)")), "42501");
    const { rows } = await as(db, ADMIN, "SELECT monthly_report(current_date) AS r");
    assert.ok(rows[0].r.kpis);
    assert.equal(rows[0].r.by_vehicle.length, 3);
  });
});

describe("1. Dostęp tylko z domeny firmowej", () => {
  test("konto spoza domeny nie zostanie utworzone", async () => {
    const code = await errorCode(
      db.query("INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), 'ktos@gmail.com')"),
    );
    assert.equal(code, "42501");
  });

  test("konto z domeny dostaje profil pracownika", async () => {
    const { rows } = await db.query("SELECT full_name, role FROM profiles WHERE id = $1", [ANNA]);
    assert.deepEqual(rows[0], { full_name: "Anna K.", role: "employee" });
  });

  test("nowy pracownik z domeny jest rejestrowany przy pierwszym logowaniu", async () => {
    await db.query(
      "INSERT INTO auth.users (id, email) VALUES ('22222222-0000-0000-0000-000000000001', 'JanKowalski@Firma.pl')",
    );
    const { rows } = await db.query(
      "SELECT email, full_name, role FROM profiles WHERE id = '22222222-0000-0000-0000-000000000001'",
    );
    assert.deepEqual(rows[0], { email: "jankowalski@firma.pl", full_name: "jankowalski", role: "employee" });
  });

  test("kilka domen naraz (np. firma + tymczasowo gmail.com), lista jest zastępowana", async () => {
    await db.query("SELECT set_allowed_email_domain($1)", [" Cepixel.com , @gmail.com"]);
    await db.query("INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), 'michal.s@cepixel.com')");
    await db.query("INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), 'ja@gmail.com')");
    const { rows } = await db.query("SELECT count(*)::int AS n FROM profiles WHERE email IN ('michal.s@cepixel.com', 'ja@gmail.com')");
    assert.equal(rows[0].n, 2);

    // Koniec prac: zostaje tylko domena firmy, gmail.com przestaje być wpuszczany.
    await db.query("SELECT set_allowed_email_domain('cepixel.com')");
    assert.equal(
      await errorCode(db.query("INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), 'ktos@gmail.com')")),
      "42501",
    );
    assert.equal(await errorCode(db.query("SELECT set_allowed_email_domain('zla domena, ok.pl')")), "23514");
    assert.equal(await errorCode(db.query("SELECT set_allowed_email_domain(' , ')")), "23514");
  });

  test("zwykły użytkownik nie zmieni dozwolonej domeny", async () => {
    assert.equal(
      await errorCode(as(db, ANNA, "SELECT set_allowed_email_domain('gmail.com')")),
      "42501",
    );
  });
});

describe("7. Migracje odtwarzają bazę od zera i są idempotentne", () => {
  test("ponowne uruchomienie migracji i seeda nie zmienia danych", async () => {
    await applyMigrations(db);
    const { rows } = await db.query("SELECT count(*)::int AS n FROM vehicles");
    assert.equal(rows[0].n, 3);
  });
});

describe("Seed: konta demo i historia tygodnia 16–20.11", () => {
  test("konta demo mają profile, admin@firma.pl jest adminem, bez haseł", async () => {
    const hdb = await createTestDb({ history: true });
    const { rows } = await hdb.query(
      "SELECT p.email, p.role, u.encrypted_password, u.raw_app_meta_data->>'provider' AS provider FROM profiles p JOIN auth.users u USING (id) ORDER BY p.email",
    );
    assert.equal(rows.length, 7);
    assert.ok(rows.every((r) => r.encrypted_password === "" && r.provider === "google"));
    assert.deepEqual(
      rows.filter((r) => r.role === "admin").map((r) => r.email),
      ["admin@firma.pl"],
    );
  });

  test("historia z analizy: 12 wyjazdów, 96 h zarezerwowane, 1521 km, liczniki końcowe", async () => {
    const hdb = await createTestDb({ history: true });
    const { rows: odo } = await hdb.query(
      "SELECT current_odometer_km AS km FROM vehicles ORDER BY id",
    );
    assert.deepEqual(odo.map((r) => r.km), [46380, 62488, 89223]);
    const { rows } = await as(hdb, ADMIN, "SELECT monthly_report('2026-11-01') AS r");
    const byVehicle = rows[0].r.by_vehicle;
    const sum = (key) => byVehicle.reduce((acc, v) => acc + Number(v[key]), 0);
    assert.equal(sum("distance_km"), 1521);
    assert.equal(sum("reserved_hours"), 96);
    assert.ok(Math.abs(sum("actual_hours") - 64.4) < 0.11);
  });

  test("tydzień 14–18.12: 12 zaplanowanych wyjazdów w układzie z listopada", async () => {
    const hdb = await createTestDb({ history: true });
    const { rows } = await hdb.query(`
      SELECT count(*)::int AS n,
             count(*) FILTER (WHERE status IN ('booked', 'expired'))::int AS booked,
             sum(extract(epoch FROM planned_end - planned_start) / 3600)::int AS hours
        FROM reservations
       WHERE planned_start >= '2026-12-14' AND planned_start < '2026-12-19'`);
    assert.deepEqual(rows[0], { n: 12, booked: 12, hours: 96 });
  });

  test("4 nieobsłużone prośby z czatu (17 i 19.11) jako wygasła lista oczekujących, 14 h popytu", async () => {
    const hdb = await createTestDb({ history: true });
    const { rows } = await hdb.query(`
      SELECT count(*)::int AS n,
             count(*) FILTER (WHERE status = 'expired' AND reservation_id IS NULL)::int AS unserved,
             sum(extract(epoch FROM wanted_end - wanted_start) / 3600)::int AS hours
        FROM waitlist`);
    // ANALIZA.md: nieobsłużony popyt z czatu = wt 3 h + 3 h, czw 6 h + 2 h.
    assert.deepEqual(rows[0], { n: 4, unserved: 4, hours: 14 });
  });

  test("raport floty: tydzień 16–22.11 = cały tydzień z analizy (42,9%, 1521 km, 4 prośby)", async () => {
    const hdb = await createTestDb({ history: true });
    // Dowolny dzień tygodnia wskazuje ten sam tydzień (od poniedziałku).
    const [mon, sun] = await Promise.all(
      ["2026-11-16", "2026-11-22"].map(async (d) => {
        const { rows } = await as(hdb, ADMIN, `SELECT fleet_report('week', '${d}') AS r`);
        return rows[0].r;
      }),
    );
    assert.deepEqual(mon, sun);
    assert.deepEqual(mon.period, {
      kind: "week", start: "2026-11-16", end: "2026-11-22", workdays: 5, capacity_hours: 150,
    });
    assert.equal(mon.kpis.total_distance_km, 1521);
    assert.equal(mon.kpis.trips, 12);
    assert.equal(mon.kpis.utilization_pct, 42.9); // ANALIZA.md: 64 h 25 m / 150 h
    assert.equal(mon.kpis.unserved_requests, 4);
    assert.equal(mon.kpis.unserved_hours, 14);
    // Wykorzystanie per auto liczone od 50 h (5 dni × 10 h); średnia = wykorzystanie floty.
    const avg = mon.by_vehicle.reduce((a, v) => a + Number(v.utilization_pct), 0) / mon.by_vehicle.length;
    assert.ok(Math.abs(avg - 42.9) < 0.1);
    assert.equal(mon.by_vehicle.reduce((a, v) => a + v.trips, 0), 12);
  });

  test("raport floty: sąsiedni tydzień pusty, rok i miesiąc liczą ten sam listopad", async () => {
    const hdb = await createTestDb({ history: true });
    const report = async (kind, d) =>
      (await as(hdb, ADMIN, `SELECT fleet_report('${kind}', '${d}') AS r`)).rows[0].r;
    const prev = await report("week", "2026-11-13");
    assert.equal(prev.kpis.trips, 0);
    assert.equal(prev.kpis.utilization_pct, 0);
    const month = await report("month", "2026-11-30");
    const year = await report("year", "2026-03-01");
    assert.deepEqual([month.period.start, month.period.end, month.period.workdays], ["2026-11-01", "2026-11-30", 21]);
    assert.deepEqual([year.period.start, year.period.end, year.period.workdays], ["2026-01-01", "2026-12-31", 261]);
    assert.equal(month.kpis.total_distance_km, 1521);
    assert.equal(year.kpis.total_distance_km, 1521);
    // monthly_report zostaje dla zgodności i zwraca to samo.
    const legacy = (await as(hdb, ADMIN, "SELECT monthly_report('2026-11-01') AS r")).rows[0].r;
    assert.deepEqual(legacy, month);
  });

  test("raport floty: wyjazd kilkudniowy liczy tylko godziny pracy, bez nocy i weekendu", async () => {
    const trip = (car, s, e) =>
      db.query(
        `INSERT INTO reservations (vehicle_id, user_id, purpose, status, planned_start, planned_end, actual_start, actual_end)
         VALUES ($1, $2, 'Delegacja', 'completed', $3, $4, $3, $4)`,
        [car, ANNA, s, e],
      );
    await trip(CAR, "2030-01-07 08:00+01", "2030-01-11 18:00+01"); // pn–pt: 5 × 10 h
    await trip(CAR2, "2030-01-11 12:00+01", "2030-01-14 10:00+01"); // pt 12 – pn 10: 6 h + 2 h
    const report = async (d) =>
      (await as(db, ADMIN, "SELECT fleet_report('week', $1) AS r", [d])).rows[0].r;
    const car = (r, id) => r.by_vehicle.find((v) => v.vehicle_id === id);
    const first = car(await report("2030-01-07"), CAR);
    assert.equal(first.actual_hours, 50);
    assert.equal(first.utilization_pct, 100);
    assert.equal(car(await report("2030-01-14"), CAR2).actual_hours, 8);
  });

  test("raport floty: tylko admin, okres week/month/year", async () => {
    const hdb = await createTestDb({ history: true });
    assert.equal(await errorCode(as(hdb, ANNA, "SELECT fleet_report('week', '2026-11-16')")), "42501");
    assert.equal(await errorCode(as(hdb, ADMIN, "SELECT fleet_report('day', '2026-11-16')")), "22023");
  });

  test("ponowny seed nie dubluje kont ani historii", async () => {
    const hdb = await createTestDb({ history: true });
    await applyMigrations(hdb);
    const { rows } = await hdb.query(
      "SELECT (SELECT count(*) FROM auth.users)::int AS users, (SELECT count(*) FROM reservations)::int AS res, (SELECT count(*) FROM waitlist)::int AS wait, (SELECT count(*) FROM allowed_email_domains WHERE domain = 'firma.pl')::int AS dom",
    );
    assert.deepEqual(rows[0], { users: 7, res: 24, wait: 4, dom: 1 });
  });
});

describe("Godziny wydawania aut: pn–pt 8:00–18:00 (Europe/Warsaw)", () => {
  // Stałe daty w przyszłości: 7.01.2030 to poniedziałek, w styczniu Polska ma UTC+1.
  async function reserveAt(userId, start, end, type = "trip") {
    const hoursDb = await createTestDb({ tripHours: true });
    return errorCode(
      as(
        hoursDb,
        userId,
        `INSERT INTO reservations (vehicle_id, user_id, purpose, planned_start, planned_end, type)
         VALUES ($1, $2, 'Klient', $3, $4, $5)`,
        [CAR, userId, start, end, type],
      ),
    );
  }

  test("pełny dzień pracy 8:00–18:00 jest dozwolony", async () => {
    assert.equal(await reserveAt(ANNA, "2030-01-07 08:00+01", "2030-01-07 18:00+01"), null);
  });

  test("rezerwacja kilkudniowa pn 8:00 – śr 18:00 jest dozwolona", async () => {
    assert.equal(await reserveAt(ANNA, "2030-01-07 08:00+01", "2030-01-09 18:00+01"), null);
  });

  test("start przed 8:00 albo koniec po 18:00 jest odrzucony", async () => {
    assert.equal(await reserveAt(ANNA, "2030-01-07 07:30+01", "2030-01-07 10:00+01"), "23514");
    assert.equal(await reserveAt(ANNA, "2030-01-07 16:00+01", "2030-01-07 18:30+01"), "23514");
  });

  test("weekend jest odrzucony", async () => {
    assert.equal(await reserveAt(ANNA, "2030-01-12 09:00+01", "2030-01-12 11:00+01"), "23514");
  });

  test("strefa czasowa: 17:30 UTC to 18:30 w Polsce, więc odrzucone", async () => {
    assert.equal(await reserveAt(ANNA, "2030-01-07 12:00Z", "2030-01-07 17:30Z"), "23514");
  });

  test("serwis admina nie podlega godzinom", async () => {
    assert.equal(
      await reserveAt(ADMIN, "2030-01-12 00:00+01", "2030-01-13 23:00+01", "maintenance"),
      null,
    );
  });
});

describe("8. Rezerwacja bez odbioru wygasa po 30 min (no-show)", () => {
  const status = async (id) =>
    (await db.query("SELECT status FROM reservations WHERE id = $1", [id])).rows[0].status;
  const odometer = async () =>
    (await db.query("SELECT current_odometer_km FROM vehicles WHERE id = $1", [CAR])).rows[0]
      .current_odometer_km;

  test("odbiór w oknie 30 min jest dozwolony, a slot pozostaje zajęty", async () => {
    const id = await reserve(ANNA, CAR, -0.33, 3);
    assert.equal(await errorCode(reserve(PIOTR, CAR, 0, 2)), "23P01");
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [id, await odometer()]);
    assert.equal(await status(id), "in_progress");
  });

  test("odbiór po 30 min jest odrzucony", async () => {
    const id = await reserve(ANNA, CAR, -0.6, 3);
    assert.equal(
      await errorCode(as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [id, await odometer()])),
      "23514",
    );
  });

  test("nowa rezerwacja przejmuje slot wygasłej rezerwacji", async () => {
    const stale = await reserve(ANNA, CAR, -1, 3);
    await reserve(PIOTR, CAR, 0, 2);
    assert.equal(await status(stale), "expired");
  });

  test("wygasłej rezerwacji nie da się przedłużyć", async () => {
    const id = await reserve(ANNA, CAR, -1, 3);
    assert.equal(
      await errorCode(as(db, ANNA, "SELECT extend_reservation($1, 30)", [id])),
      "23514",
    );
  });

  test("expire_no_shows() nie rusza wyjazdów w trasie, przyszłych ani serwisu", async () => {
    const driving = await reserve(PIOTR, CAR2, -1, 3);
    await db.query(
      "UPDATE reservations SET status = 'in_progress', actual_start = planned_start WHERE id = $1",
      [driving],
    );
    const future = await reserve(PIOTR, CAR, 4, 5);
    const car3 = (
      await db.query("SELECT id FROM vehicles WHERE id NOT IN ($1, $2) LIMIT 1", [CAR, CAR2])
    ).rows[0].id;
    const service = await reserve(ADMIN, car3, 5, 48, { type: "maintenance" });
    await db.query("UPDATE reservations SET planned_start = now() - interval '2 hours' WHERE id = $1", [service]);
    // Ostatnia: trigger przy INSERT działa przed wstawieniem, więc ta zostaje 'booked'.
    const stale = await reserve(ANNA, CAR, -1, 3);

    const { rows } = await as(db, ANNA, "SELECT expire_no_shows() AS n");
    assert.equal(rows[0].n, 1);
    assert.equal(await status(stale), "expired");
    assert.equal(await status(driving), "in_progress");
    assert.equal(await status(future), "booked");
    assert.equal(await status(service), "booked");
  });

  test("niezalogowany nie wywoła expire_no_shows()", async () => {
    await db.exec("SET ROLE anon");
    try {
      assert.equal(await errorCode(db.query("SELECT expire_no_shows()")), "42501");
    } finally {
      await db.exec("RESET ROLE");
    }
  });
});

describe("9. Odbiór najwcześniej 15 min przed startem", () => {
  const odometer = async () =>
    (await db.query("SELECT current_odometer_km FROM vehicles WHERE id = $1", [CAR])).rows[0]
      .current_odometer_km;

  test("rezerwację na później można założyć teraz, ale nie można jeszcze odebrać auta", async () => {
    const id = await reserve(ANNA, CAR, 24, 26);
    assert.equal(
      await errorCode(as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [id, await odometer()])),
      "23514",
    );
  });

  test("odbiór 10 min przed startem jest dozwolony", async () => {
    const id = await reserve(ANNA, CAR, 0.17, 2);
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [id, await odometer()]);
  });

  test("nie da się odebrać auta wcześniej i wejść w cudzą rezerwację", async () => {
    await reserve(PIOTR, CAR, 0, 2);
    const later = await reserve(ANNA, CAR, 2, 4);
    assert.equal(
      await errorCode(as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [later, await odometer()])),
      "23514",
    );
  });
});

describe("10. Serwis anuluje kolidujące rezerwacje", () => {
  const row = async (id) =>
    (await db.query("SELECT status, cancelled_by, cancel_reason FROM reservations WHERE id = $1", [id]))
      .rows[0];

  test("zaplanowane wyjazdy w przedziale serwisu są anulowane z powodem i autorem", async () => {
    const anna = await reserve(ANNA, CAR, 2, 4);
    const piotr = await reserve(PIOTR, CAR, 20, 30);
    await reserve(ADMIN, CAR, 3, 24, { type: "maintenance" });

    for (const id of [anna, piotr]) {
      const r = await row(id);
      assert.equal(r.status, "cancelled");
      assert.equal(r.cancelled_by, ADMIN);
      assert.match(r.cancel_reason, /^Auto w serwisie /);
    }
  });

  test("rezerwacje poza przedziałem, na styku i na innym aucie zostają", async () => {
    // Stałe godziny: hoursFromNow() przy każdym wywołaniu bierze inne "teraz", a tu liczy się styk co do ms.
    const at = (h) => new Date(Date.UTC(2030, 0, 7, h)).toISOString();
    const insert = (user, car, s, e, type = "trip") =>
      as(
        db,
        user,
        `INSERT INTO reservations (vehicle_id, user_id, purpose, planned_start, planned_end, type)
         VALUES ($1, $2, 'x', $3, $4, $5) RETURNING id`,
        [car, user, at(s), at(e), type],
      ).then((r) => r.rows[0].id);
    const before = await insert(ANNA, CAR, 8, 10);
    const after = await insert(PIOTR, CAR, 14, 16);
    const otherCar = await insert(ANNA, CAR2, 11, 13);
    await insert(ADMIN, CAR, 10, 14, "maintenance");

    assert.equal((await row(before)).status, "booked");
    assert.equal((await row(after)).status, "booked");
    assert.equal((await row(otherCar)).status, "booked");
  });

  test("wyjazd w trasie blokuje serwis i nie jest anulowany", async () => {
    const driving = await reserve(ANNA, CAR, 1, 5);
    await db.query(
      "UPDATE reservations SET status = 'in_progress', actual_start = now() WHERE id = $1",
      [driving],
    );
    const booked = await reserve(PIOTR, CAR, 6, 8);

    assert.equal(await errorCode(reserve(ADMIN, CAR, 2, 10, { type: "maintenance" })), "23514");
    assert.equal((await row(driving)).status, "in_progress");
    // Cała operacja wycofana — późniejsza rezerwacja też nietknięta.
    assert.equal((await row(booked)).status, "booked");
  });

  test("wydłużenie serwisu anuluje wyjazdy w nowym zakresie", async () => {
    const service = await reserve(ADMIN, CAR, 1, 3, { type: "maintenance" });
    const trip = await reserve(ANNA, CAR, 4, 6);
    await as(db, ADMIN, "UPDATE reservations SET planned_end = planned_end + interval '4 hours' WHERE id = $1", [
      service,
    ]);
    assert.equal((await row(trip)).status, "cancelled");
  });

  test("serwis nie anuluje innego serwisu — kolizja dalej odrzucona", async () => {
    await reserve(ADMIN, CAR, 1, 5, { type: "maintenance" });
    assert.equal(await errorCode(reserve(ADMIN, CAR, 3, 8, { type: "maintenance" })), "23P01");
  });

  test("pracownik nie wywoła funkcji triggera bezpośrednio", async () => {
    assert.equal(
      await errorCode(as(db, ANNA, "SELECT maintenance_cancels_trips()")),
      "42501",
    );
  });
});

describe("Dane demo dla produkcji (supabase/demo/produkcja.sql)", () => {
  const script = readFileSync(new URL("../../supabase/demo/produkcja.sql", import.meta.url), "utf8");
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  const warsaw = (s) => `${s} Europe/Warsaw`;

  test("usuwa konta firma.pl, zakłada demo bez admina, nie rusza prawdziwych danych; idempotentny", async () => {
    // Stan jak na produkcji: seed bez historii, prawdziwy admin, auta już jeździły,
    // prawdziwa rezerwacja na Octavię 15.12 (koliduje z demo).
    await db.query("UPDATE auth.users SET email = 'szef@jakubjaszcz.pl' WHERE id = $1", [ADMIN]);
    await db.query("UPDATE profiles SET email = 'szef@jakubjaszcz.pl' WHERE id = $1", [ADMIN]);
    await db.query("UPDATE vehicles SET current_odometer_km = 47000 WHERE id = $1", [CAR]);
    const real = (
      await db.query(
        // W trasie, nie „booked”: zaplanowana wygasłaby jako no-show po 15.12 9:30.
        `INSERT INTO reservations (vehicle_id, user_id, purpose, planned_start, planned_end, status)
         VALUES ($1, $2, 'Prawdziwy wyjazd', $3, $4, 'in_progress') RETURNING id`,
        [CAR, ADMIN, warsaw("2026-12-15 09:00"), warsaw("2026-12-15 11:00")],
      )
    ).rows[0].id;
    // Domeny jak na produkcji (bez firma.pl) — skrypt ma ich nie zmienić.
    await db.query("SELECT set_allowed_email_domain('jakubjaszcz.pl')");
    const domains = await one("SELECT array_agg(domain ORDER BY domain) AS d FROM allowed_email_domains");

    await db.exec(script);
    await db.exec(script);

    assert.equal((await one("SELECT count(*)::int AS n FROM profiles WHERE email LIKE '%@firma.pl'")).n, 0);
    assert.equal((await one("SELECT count(*)::int AS n FROM auth.users WHERE email LIKE '%@firma.pl'")).n, 0);
    const demo = await one(
      "SELECT count(*)::int AS n, count(*) FILTER (WHERE role = 'admin')::int AS admins FROM profiles WHERE email LIKE 'demo.%'",
    );
    assert.deepEqual(demo, { n: 6, admins: 0 });
    assert.equal((await one("SELECT role FROM profiles WHERE id = $1", [ADMIN])).role, "admin");
    // Konta demo w domenie firmy, w auth.users i w profilu.
    const onDomain = await one(
      `SELECT count(*)::int AS n FROM profiles p JOIN auth.users u USING (id)
        WHERE p.email LIKE 'demo.%@jakubjaszcz.pl' AND u.email = p.email`,
    );
    assert.equal(onDomain.n, 6);

    // Listopad z zadania: 12 wyjazdów, 1521 km.
    const nov = await one(
      `SELECT count(*)::int AS n, sum(t.distance_km)::int AS km FROM trip_logs t
         JOIN reservations r ON r.id = t.reservation_id
        WHERE r.actual_end >= '2026-11-01' AND r.actual_end < '2026-12-01'`,
    );
    assert.deepEqual(nov, { n: 12, km: 1521 });

    // Prośby z czatu: 4 wygasłe wpisy listy oczekujących na kontach demo.
    const asks = await one(
      `SELECT count(*)::int AS n, count(*) FILTER (WHERE p.email LIKE 'demo.%')::int AS demo
         FROM waitlist w JOIN profiles p ON p.id = w.user_id
        WHERE w.status = 'expired' AND w.wanted_start < '2026-12-01'`,
    );
    assert.deepEqual(asks, { n: 4, demo: 4 });

    // Grudzień: wszystkie stany do przetestowania.
    const dec = (
      await db.query(
        `SELECT type, status, count(*)::int AS n FROM reservations
          WHERE id::text LIKE 'dddddddd-0000-0000-0001-%' AND planned_start >= '2026-12-01'
          GROUP BY type, status ORDER BY type, status`,
      )
    ).rows;
    // Zaplanowane demo, których start minął (+30 min), wygasają jako no-show przy kolejnym
    // INSERT-cie (0009) — wynik zależy od dnia uruchomienia testu (tydzień 14–18.12).
    const overdue = (
      await one(
        `SELECT count(*)::int AS n FROM reservations
          WHERE id::text LIKE 'dddddddd-0000-0000-0001-%' AND type = 'trip'
            AND planned_start >= '2026-12-14' AND status IN ('booked', 'expired')
            AND planned_start + no_show_grace() < now()`,
      )
    ).n;
    assert.deepEqual(
      dec.filter((r) => r.n > 0),
      [
        { type: "maintenance", status: "booked", n: 2 },
        // 13 zaplanowanych minus kolizja z prawdziwą rezerwacją, minus te po terminie.
        { type: "trip", status: "booked", n: 12 - overdue },
        { type: "trip", status: "cancelled", n: 1 },
        { type: "trip", status: "completed", n: 9 },
        { type: "trip", status: "expired", n: 1 + overdue },
      ].filter((r) => r.n > 0),
    );

    // Prawdziwa rezerwacja nietknięta, demo z nią kolidujące pominięte.
    assert.equal((await one("SELECT status FROM reservations WHERE id = $1", [real])).status, "in_progress");

    // Liczniki: Octavia już ponad demo (47000) — bez zmian; pozostałe podniesione do stanu po demo.
    const km = (await db.query("SELECT id, current_odometer_km AS km FROM vehicles ORDER BY id")).rows;
    assert.deepEqual(
      km.map((v) => v.km),
      [47000, 63020, 89578],
    );

    assert.deepEqual(
      (await one("SELECT array_agg(domain ORDER BY domain) AS d FROM allowed_email_domains")).d,
      domains.d,
    );
    assert.equal(
      (await one("SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_trip_logs_odometer_start'")).tgenabled,
      "O",
    );
  });

  test("tydzien.sql: plan odbiorów/zwrotów tygodnia 14–18.12 i demo.tick() bez błędów", async () => {
    await db.query("SELECT set_allowed_email_domain('jakubjaszcz.pl')");
    await db.exec(script);
    const week = readFileSync(new URL("../../supabase/demo/tydzien.sql", import.meta.url), "utf8");
    await db.exec(week);
    await db.exec(week); // idempotentny
    const plan = await one(
      `SELECT count(*)::int AS n,
              count(*) FILTER (WHERE action = 'pickup')::int AS pickups,
              count(*) FILTER (WHERE action = 'cancel')::int AS cancels
         FROM demo.plan`,
    );
    assert.deepEqual(plan, { n: 23, pickups: 11, cancels: 1 });
    // Wynik zależy od daty uruchomienia testu; wymagamy tylko, że tick nie rzuca
    // i każdy zaległy krok jest rozliczony (wykonany albo z zapisanym błędem).
    await db.query("SELECT demo.tick()");
    const pending = await one("SELECT count(*)::int AS n FROM demo.plan WHERE at <= now() AND done_at IS NULL");
    assert.equal(pending.n, 0);
  });

  test("konta demo z poprzedniej domeny (cepixel/jobiren) przechodzą na nową z całą historią", async () => {
    await db.query("SELECT set_allowed_email_domain('jakubjaszcz.pl')");
    // Stan po starej wersji skryptu: te same id, adresy w innej domenie.
    await db.exec(script.replaceAll("jakubjaszcz.pl", "cepixel.com"));
    const before = await one(
      `SELECT count(*)::int AS res FROM reservations WHERE user_id::text LIKE '22222222-%'`,
    );
    assert.ok(before.res > 0);

    await db.exec(script);

    const after = await one(
      `SELECT (SELECT count(*)::int FROM auth.users WHERE id::text LIKE '22222222-%') AS users,
              (SELECT count(*)::int FROM profiles WHERE email LIKE 'demo.%@cepixel.com') AS old_profiles,
              (SELECT count(*)::int FROM auth.users WHERE email LIKE 'demo.%@cepixel.com') AS old_auth,
              (SELECT count(*)::int FROM profiles WHERE email LIKE 'demo.%@jakubjaszcz.pl') AS new_profiles,
              (SELECT count(*)::int FROM reservations WHERE user_id::text LIKE '22222222-%') AS res`,
    );
    assert.deepEqual(after, { users: 6, old_profiles: 0, old_auth: 0, new_profiles: 6, res: before.res });
    assert.deepEqual(
      (await one("SELECT array_agg(domain ORDER BY domain) AS d FROM allowed_email_domains")).d,
      ["jakubjaszcz.pl"],
    );
  });
});

describe("11. Historia zmian rezerwacji", () => {
  const events = async (id) =>
    (
      await db.query(
        "SELECT action, actor_id, actor_role, details FROM reservation_events WHERE reservation_id = $1 ORDER BY id",
        [id],
      )
    ).rows;
  const odometer = async () =>
    (await db.query("SELECT current_odometer_km FROM vehicles WHERE id = $1", [CAR])).rows[0]
      .current_odometer_km;

  test("pełny cykl: utworzenie, przedłużenie, odbiór, zwrot — z autorem", async () => {
    const id = await reserve(ANNA, CAR, 0, 2);
    const km = await odometer();
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [id, km]);
    await as(db, ANNA, "SELECT extend_reservation($1, 30)", [id]);
    await as(db, ANNA, "SELECT return_vehicle($1, $2)", [id, km + 42]);

    const log = await events(id);
    assert.deepEqual(
      log.map((e) => e.action),
      ["created", "picked_up", "extended", "returned"],
    );
    for (const e of log) {
      assert.equal(e.actor_id, ANNA);
      assert.equal(e.actor_role, "employee");
    }
    assert.equal(log[1].details.odometer_start_km, km);
    assert.equal(log[3].details.odometer_end_km, km + 42);
  });

  test("anulowanie przez admina zapisuje admina i powód", async () => {
    const id = await reserve(ANNA, CAR, 2, 4);
    await as(db, ADMIN, "SELECT cancel_reservation($1, 'auto potrzebne zarządowi')", [id]);
    const last = (await events(id)).at(-1);
    assert.equal(last.action, "cancelled");
    assert.equal(last.actor_id, ADMIN);
    assert.equal(last.actor_role, "admin");
    assert.equal(last.details.reason, "auto potrzebne zarządowi");
  });

  test("anulowanie przez serwis trafia do historii jako zmiana admina", async () => {
    const id = await reserve(ANNA, CAR, 2, 4);
    await reserve(ADMIN, CAR, 1, 5, { type: "maintenance" });
    const last = (await events(id)).at(-1);
    assert.equal(last.action, "cancelled");
    assert.equal(last.actor_id, ADMIN);
    assert.match(last.details.reason, /^Auto w serwisie /);
  });

  test("wygaśnięcie no-show to zmiana systemowa, a rezerwacja w tym samym INSERT ma autora", async () => {
    const stale = await reserve(ANNA, CAR, -1, 3);
    // Ten INSERT uruchamia expire_no_shows() w triggerze przed wstawieniem.
    const fresh = await reserve(PIOTR, CAR2, 1, 2);

    const expired = (await events(stale)).at(-1);
    assert.equal(expired.action, "expired");
    assert.equal(expired.actor_id, null);
    assert.equal(expired.actor_role, "system");

    const created = (await events(fresh))[0];
    assert.equal(created.actor_id, PIOTR);
    assert.equal(created.actor_role, "employee");
  });

  test("historię widzi właściciel i admin, inny pracownik nie", async () => {
    const id = await reserve(ANNA, CAR, 1, 2);
    const count = async (user) =>
      (await as(db, user, "SELECT count(*)::int AS n FROM reservation_events WHERE reservation_id = $1", [id]))
        .rows[0].n;
    assert.equal(await count(ANNA), 1);
    assert.equal(await count(ADMIN), 1);
    assert.equal(await count(PIOTR), 0);
  });

  test("klient nie dopisze ani nie zmieni historii", async () => {
    const id = await reserve(ANNA, CAR, 1, 2);
    assert.equal(
      await errorCode(
        as(
          db,
          ANNA,
          "INSERT INTO reservation_events (reservation_id, actor_role, action) VALUES ($1, 'employee', 'created')",
          [id],
        ),
      ),
      "42501",
    );
    assert.equal(
      await errorCode(as(db, ADMIN, "DELETE FROM reservation_events WHERE reservation_id = $1", [id])),
      "42501",
    );
  });
});

describe("12. Lista oczekujących i powiadomienia", () => {
  const CAR3 = "cccccccc-cccc-cccc-cccc-cccccccccccc";
  const S = "2030-01-07 10:00+01";
  const E = "2030-01-07 12:00+01";
  const book = async (user, car, s = S, e = E) =>
    (
      await as(
        db,
        user,
        `INSERT INTO reservations (vehicle_id, user_id, purpose, planned_start, planned_end)
         VALUES ($1, $2, 'Klient', $3, $4) RETURNING id`,
        [car, user, s, e],
      )
    ).rows[0].id;
  const join = (user, car = null, s = S, e = E) =>
    as(db, user, "SELECT join_waitlist($1, $2, $3, 'Klient w Tarnowie') AS id", [car, s, e]).then(
      (r) => r.rows[0].id,
    );
  const notifications = async (user) =>
    // Tylko lista oczekujących; powiadomienia dla wszystkich (vehicle_freed) — sekcja 15.
    (
      await as(
        db,
        user,
        "SELECT title, body, waitlist_id, read_at FROM notifications WHERE kind = 'slot_free' ORDER BY created_at",
      )
    ).rows;
  const entry = async (id) => (await db.query("SELECT * FROM waitlist WHERE id = $1", [id])).rows[0];

  // Wszystkie trzy auta zajęte w terminie S–E przez Piotra i admina.
  async function fleetFull() {
    return {
      a: await book(PIOTR, CAR),
      b: await book(EWA, CAR2, "2030-01-07 08:00+01", "2030-01-07 18:00+01"),
      c: await book(ADMIN, CAR3),
    };
  }

  test("zapis tylko, gdy nie ma wolnego auta; bez duplikatów i poza godzinami", async () => {
    await book(PIOTR, CAR);
    await book(EWA, CAR2);
    assert.equal(await errorCode(join(ANNA)), "23514"); // Transporter wolny → rezerwuj
    await book(ADMIN, CAR3);
    assert.ok(await join(ANNA));
    assert.equal(await errorCode(join(ANNA)), "23514"); // już czeka
    assert.equal(await errorCode(join(ANNA, null, "2030-01-07 17:00+01", "2030-01-07 19:00+01")), "23514");
    assert.equal(await errorCode(join(ANNA, null, "2030-01-05 10:00+01", "2030-01-05 12:00+01")), "23514"); // sobota
  });

  test("anulowanie zwalnia auto → powiadomienie tylko dla czekającego", async () => {
    const { a } = await fleetFull();
    const wid = await join(ANNA);
    assert.equal((await notifications(ANNA)).length, 0);

    await as(db, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [a]);

    const list = await notifications(ANNA);
    assert.equal(list.length, 1);
    assert.equal(list[0].waitlist_id, wid);
    assert.match(list[0].title, /Škoda Octavia/);
    assert.equal((await notifications(PIOTR)).length, 0);
    assert.ok((await entry(wid)).notified_at);
  });

  test("zwolnienie części terminu albo innego auta nie powiadamia", async () => {
    const { b } = await fleetFull();
    // Anna czeka konkretnie na Octavię; zwalnia się Corolla.
    await join(ANNA, CAR);
    await as(db, EWA, "SELECT cancel_reservation($1, 'nie jadę')", [b]);
    assert.equal((await notifications(ANNA)).length, 0);
  });

  test("auto wciąż zajęte inną rezerwacją → brak powiadomienia", async () => {
    await fleetFull();
    // Anulowanie zwalnia Octavię 8–9, ale 10–12 nadal zajmuje Piotr.
    const first = await book(ANNA, CAR, "2030-01-07 08:00+01", "2030-01-07 09:00+01");
    await join(ANNA);
    await as(db, ANNA, "SELECT cancel_reservation($1, 'zmiana')", [first]); // zwalnia 8–9, nie 10–12
    assert.equal((await notifications(ANNA)).length, 0);
  });

  test("wcześniejszy zwrot zwalnia auto → powiadomienie", async () => {
    // Termin względem "teraz": wpis wstawiamy bezpośrednio (join sprawdza godziny 8–18).
    // Start 15 min temu: odbiór jeszcze w oknie (no-show wygasza po 30 min).
    const trip = await reserve(PIOTR, CAR, -0.25, 5);
    await reserve(EWA, CAR2, -0.25, 5);
    await reserve(ADMIN, CAR3, -0.25, 5, { type: "maintenance" });
    await db.query(
      `INSERT INTO waitlist (user_id, wanted_start, wanted_end, purpose)
       VALUES ($1, now() + interval '2 hours', now() + interval '4 hours', 'Klient')`,
      [ANNA],
    );
    const km = (await db.query("SELECT current_odometer_km FROM vehicles WHERE id = $1", [CAR])).rows[0]
      .current_odometer_km;
    await as(db, PIOTR, "SELECT pickup_vehicle($1, $2)", [trip, km]);
    await as(db, PIOTR, "SELECT return_vehicle($1, $2)", [trip, km + 10]);
    assert.equal((await notifications(ANNA)).length, 1);
  });

  test("rezerwacja z powiadomienia jednym dotknięciem; drugi w kolejce dostaje czytelny błąd", async () => {
    const { a } = await fleetFull();
    const annaWait = await join(ANNA);
    const kasiaId = "11111111-0000-0000-0000-000000000007";
    const kasiaWait = await join(kasiaId);
    await as(db, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [a]);
    assert.equal((await notifications(kasiaId)).length, 0); // kolejka: auto czeka na Annę (0020)

    const resId = (await as(db, ANNA, "SELECT claim_waitlist($1) AS id", [annaWait])).rows[0].id;
    const res = (await db.query("SELECT user_id, vehicle_id, status FROM reservations WHERE id = $1", [resId]))
      .rows[0];
    assert.deepEqual(res, { user_id: ANNA, vehicle_id: CAR, status: "booked" });
    assert.equal((await entry(annaWait)).status, "booked");
    assert.equal((await entry(annaWait)).reservation_id, resId);

    assert.equal(await errorCode(as(db, kasiaId, "SELECT claim_waitlist($1)", [kasiaWait])), "23514");
    assert.equal((await entry(kasiaWait)).status, "waiting");
  });

  test("samodzielna rezerwacja w formularzu zamyka wpis na liście", async () => {
    const { a } = await fleetFull();
    const wid = await join(ANNA);
    await as(db, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [a]);
    await book(ANNA, CAR);
    assert.equal((await entry(wid)).status, "booked");
  });

  test("cudze wpisy: niewidoczne, nie do odebrania ani anulowania; admin widzi listę", async () => {
    await fleetFull();
    const wid = await join(ANNA);
    const visible = async (user) =>
      (await as(db, user, "SELECT count(*)::int AS n FROM waitlist")).rows[0].n;
    assert.equal(await visible(ANNA), 1);
    assert.equal(await visible(PIOTR), 0);
    assert.equal(await visible(ADMIN), 1);
    assert.equal(await errorCode(as(db, PIOTR, "SELECT claim_waitlist($1)", [wid])), "42501");
    assert.equal(await errorCode(as(db, PIOTR, "SELECT leave_waitlist($1)", [wid])), "42501");
    assert.equal(
      await errorCode(as(db, ANNA, "INSERT INTO waitlist (user_id, wanted_start, wanted_end, purpose) VALUES ($1, now(), now() + interval '1 hour', 'x')", [ANNA])),
      "42501",
    );
    await as(db, ANNA, "SELECT leave_waitlist($1)", [wid]);
    assert.equal((await entry(wid)).status, "cancelled");
  });

  test("wygasły wpis nie dostaje powiadomień; odczytanie powiadomień", async () => {
    const { a } = await fleetFull();
    const wid = await join(ANNA);
    await db.query(
      "UPDATE waitlist SET wanted_start = now() - interval '3 hours', wanted_end = now() - interval '1 hour' WHERE id = $1",
      [wid],
    );
    await as(db, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [a]);
    assert.equal((await entry(wid)).status, "expired");
    assert.equal((await notifications(ANNA)).length, 0);

    await db.query(
      "INSERT INTO notifications (user_id, kind, title, body) VALUES ($1, 'slot_free', 't', 'b')",
      [ANNA],
    );
    await as(db, ANNA, "SELECT mark_notifications_read()");
    assert.ok((await notifications(ANNA))[0].read_at);
  });
});

describe("13. Role administratora", () => {
  const role = async (id) => (await db.query("SELECT role FROM profiles WHERE id = $1", [id])).rows[0].role;

  test("admin nadaje i odbiera rolę; zapisuje się kto i kiedy", async () => {
    await as(db, ADMIN, "SELECT set_user_role($1, 'admin')", [ANNA]);
    assert.equal(await role(ANNA), "admin");
    const { rows } = await db.query("SELECT role_changed_by, role_changed_at FROM profiles WHERE id = $1", [ANNA]);
    assert.equal(rows[0].role_changed_by, ADMIN);
    assert.ok(rows[0].role_changed_at);

    // Nowy admin ma pełne uprawnienia, w tym nadawanie ról.
    await as(db, ANNA, "SELECT set_user_role($1, 'admin')", [PIOTR]);
    assert.equal(await role(PIOTR), "admin");
    await as(db, ANNA, "SELECT set_user_role($1, 'employee')", [PIOTR]);
    assert.equal(await role(PIOTR), "employee");
    // Ponowne ustawienie tej samej roli nic nie robi (bez błędu).
    await as(db, ADMIN, "SELECT set_user_role($1, 'admin')", [ANNA]);
  });

  test("admin nie odbierze roli sobie, więc w bazie zawsze zostaje admin", async () => {
    assert.equal(await errorCode(as(db, ADMIN, "SELECT set_user_role($1, 'employee')", [ADMIN])), "23514");
    assert.equal(await role(ADMIN), "admin");
    // Dwóch adminów: każdy może odebrać rolę drugiemu, ale nie sobie.
    await as(db, ADMIN, "SELECT set_user_role($1, 'admin')", [ANNA]);
    await as(db, ANNA, "SELECT set_user_role($1, 'employee')", [ADMIN]);
    assert.equal(await role(ADMIN), "employee");
    assert.equal(await errorCode(as(db, ANNA, "SELECT set_user_role($1, 'employee')", [ANNA])), "23514");
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM profiles WHERE role = 'admin'")).rows[0].n,
      1,
    );
    // Były admin nie ma już uprawnień.
    assert.equal(await errorCode(as(db, ADMIN, "SELECT set_user_role($1, 'admin')", [ADMIN])), "42501");
  });

  test("konto demo nie zostanie adminem; zła rola i brak konta odrzucone", async () => {
    await db.query("UPDATE profiles SET email = 'demo.piotr@jakubjaszcz.pl' WHERE id = $1", [PIOTR]);
    assert.equal(await errorCode(as(db, ADMIN, "SELECT set_user_role($1, 'admin')", [PIOTR])), "23514");
    assert.equal(await role(PIOTR), "employee");
    assert.equal(await errorCode(as(db, ADMIN, "SELECT set_user_role($1, 'owner')", [ANNA])), "22023");
    assert.equal(
      await errorCode(as(db, ADMIN, "SELECT set_user_role('00000000-0000-0000-0000-000000000099', 'admin')")),
      "P0002",
    );
  });
});

describe("14. Domena wymuszana w bazie dla istniejących kont", () => {
  const state = async (id) =>
    (
      await db.query(
        `SELECT u.banned_until IS NOT NULL AS banned,
                (SELECT count(*)::int FROM auth.sessions s WHERE s.user_id = u.id) AS sessions,
                (SELECT count(*)::int FROM auth.refresh_tokens t WHERE t.user_id = u.id::text) AS tokens
           FROM auth.users u WHERE u.id = $1`,
        [id],
      )
    ).rows[0];
  const login = async (id) => {
    const sid = (await db.query("SELECT gen_random_uuid() AS id")).rows[0].id;
    await db.query("INSERT INTO auth.sessions (id, user_id) VALUES ($1, $2)", [sid, id]);
    await db.query("INSERT INTO auth.refresh_tokens (token, user_id, session_id) VALUES ('t', $1, $2)", [id, sid]);
  };

  test("zmiana domeny blokuje konta spoza niej i kasuje ich sesje; powrót domeny zdejmuje blokadę", async () => {
    await login(ANNA);
    assert.deepEqual(await state(ANNA), { banned: false, sessions: 1, tokens: 1 });

    await db.query("SELECT set_allowed_email_domain('jakubjaszcz.pl')");
    assert.deepEqual(await state(ANNA), { banned: true, sessions: 0, tokens: 0 });
    // Dane zostają.
    assert.equal((await db.query("SELECT count(*)::int AS n FROM profiles WHERE id = $1", [ANNA])).rows[0].n, 1);

    await db.query("SELECT set_allowed_email_domain('firma.pl,jakubjaszcz.pl')");
    assert.deepEqual(await state(ANNA), { banned: false, sessions: 0, tokens: 0 });
  });

  test("blokada nałożona ręcznie (panel Supabase) zostaje po powrocie domeny", async () => {
    await db.query("UPDATE auth.users SET banned_until = '2030-01-01' WHERE id = $1", [PIOTR]);
    await db.query("SELECT set_allowed_email_domain('jakubjaszcz.pl')");
    await db.query("SELECT set_allowed_email_domain('firma.pl')");
    assert.equal((await state(PIOTR)).banned, true);
    assert.equal((await state(ANNA)).banned, false);
  });

  test("admin spoza domeny traci uprawnienia od razu (bez czekania na wygaśnięcie tokenu)", async () => {
    assert.equal((await as(db, ADMIN, "SELECT is_admin() AS a")).rows[0].a, true);
    await db.query("SELECT set_allowed_email_domain('jakubjaszcz.pl')");
    assert.equal((await as(db, ADMIN, "SELECT is_admin() AS a")).rows[0].a, false);
    assert.equal(await errorCode(as(db, ADMIN, "SELECT fleet_report('week', '2026-11-16')")), "42501");
    assert.equal(await errorCode(as(db, ADMIN, "SELECT set_user_role($1, 'admin')", [ANNA])), "42501");
  });

  test("przeniesienie konta na dozwoloną domenę zdejmuje blokadę; admin tylko z domeny", async () => {
    await db.query("SELECT set_allowed_email_domain('jakubjaszcz.pl')");
    assert.equal((await state(ANNA)).banned, true);
    await db.query("UPDATE auth.users SET email = 'anna@jakubjaszcz.pl' WHERE id = $1", [ANNA]);
    await db.query("UPDATE profiles SET email = 'anna@jakubjaszcz.pl' WHERE id = $1", [ANNA]);
    assert.equal((await state(ANNA)).banned, false);

    // Admin z domeny nie nada roli kontu spoza niej.
    await db.query("UPDATE auth.users SET email = 'szef@jakubjaszcz.pl' WHERE id = $1", [ADMIN]);
    await db.query("UPDATE profiles SET email = 'szef@jakubjaszcz.pl' WHERE id = $1", [ADMIN]);
    assert.equal(await errorCode(as(db, ADMIN, "SELECT set_user_role($1, 'admin')", [PIOTR])), "23514");
    await as(db, ADMIN, "SELECT set_user_role($1, 'admin')", [ANNA]);
    assert.equal((await db.query("SELECT role FROM profiles WHERE id = $1", [ANNA])).rows[0].role, "admin");
  });
});

describe("15. Zmiana terminu rezerwacji przez pracownika", () => {
  const CAR3 = "cccccccc-cccc-cccc-cccc-cccccccccccc";
  const book = async (user, car, s, e, d = db) =>
    (
      await as(
        d,
        user,
        `INSERT INTO reservations (vehicle_id, user_id, purpose, planned_start, planned_end)
         VALUES ($1, $2, 'Klient', $3, $4) RETURNING id`,
        [car, user, s, e],
      )
    ).rows[0].id;
  const move = (user, id, s, e, car = null, d = db) =>
    as(d, user, "SELECT reschedule_reservation($1, $2, $3, $4)", [id, s, e, car]);
  const row = async (id) =>
    (await db.query("SELECT vehicle_id, planned_start, planned_end, status FROM reservations WHERE id = $1", [id])).rows[0];

  test("właściciel przesuwa termin na wolny; historia zapisuje 'rescheduled'", async () => {
    const id = await book(ANNA, CAR, "2030-01-07 10:00+01", "2030-01-07 12:00+01");
    await move(ANNA, id, "2030-01-07 13:00+01", "2030-01-07 15:00+01");
    const r = await row(id);
    assert.equal(r.planned_start.toISOString(), "2030-01-07T12:00:00.000Z");
    assert.equal(r.planned_end.toISOString(), "2030-01-07T14:00:00.000Z");
    const ev = (
      await db.query("SELECT action, actor_id FROM reservation_events WHERE reservation_id = $1 ORDER BY id", [id])
    ).rows;
    assert.deepEqual(ev.at(-1), { action: "rescheduled", actor_id: ANNA });
  });

  test("termin zajęty → 23P01 i rezerwacja bez zmian; na inne wolne auto można", async () => {
    const mine = await book(ANNA, CAR, "2030-01-07 08:00+01", "2030-01-07 10:00+01");
    await book(PIOTR, CAR, "2030-01-07 12:00+01", "2030-01-07 14:00+01");
    assert.equal(await errorCode(move(ANNA, mine, "2030-01-07 11:00+01", "2030-01-07 13:00+01")), "23P01");
    assert.equal((await row(mine)).planned_start.toISOString(), "2030-01-07T07:00:00.000Z");
    // Wydłużenie w obrębie własnej rezerwacji nie koliduje samo ze sobą.
    await move(ANNA, mine, "2030-01-07 08:00+01", "2030-01-07 11:30+01");
    // Inne auto w zajętym dla Octavii czasie.
    await move(ANNA, mine, "2030-01-07 11:00+01", "2030-01-07 13:00+01", CAR2);
    assert.equal((await row(mine)).vehicle_id, CAR2);
  });

  test("tylko właściciel lub admin, tylko przed odbiorem, nie w przeszłość, w godzinach 8–18", async () => {
    const id = await book(ANNA, CAR, "2030-01-07 10:00+01", "2030-01-07 12:00+01");
    assert.equal(await errorCode(move(PIOTR, id, "2030-01-07 13:00+01", "2030-01-07 14:00+01")), "42501");
    await move(ADMIN, id, "2030-01-07 13:00+01", "2030-01-07 14:00+01");
    assert.equal(await errorCode(move(ANNA, id, "2020-01-06 10:00+01", "2020-01-06 12:00+01")), "23514");
    assert.equal(await errorCode(move(ANNA, id, "2030-01-07 14:00+01", "2030-01-07 13:00+01")), "23514");

    const running = await reserve(ANNA, CAR3, -0.25, 2);
    const km = (await db.query("SELECT current_odometer_km AS km FROM vehicles WHERE id = $1", [CAR3])).rows[0].km;
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [running, km]);
    assert.equal(await errorCode(move(ANNA, running, "2030-01-08 10:00+01", "2030-01-08 12:00+01")), "23514");

    const hdb = await createTestDb({ tripHours: true });
    const h = await book(ANNA, CAR, "2030-01-07 10:00+01", "2030-01-07 12:00+01", hdb);
    assert.equal(
      await errorCode(move(ANNA, h, "2030-01-05 10:00+01", "2030-01-05 12:00+01", null, hdb)),
      "23514", // sobota
    );
  });

  test("zwolniony stary termin powiadamia listę oczekujących; nowy zamyka własny wpis", async () => {
    const S = "2030-01-07 10:00+01";
    const E = "2030-01-07 12:00+01";
    const a = await book(PIOTR, CAR, S, E);
    await book(EWA, CAR2, S, E);
    await book(ADMIN, CAR3, S, E);
    await as(db, ANNA, "SELECT join_waitlist(NULL, $1, $2, 'Klient')", [S, E]);
    await move(PIOTR, a, "2030-01-07 14:00+01", "2030-01-07 16:00+01");
    const n = (await as(db, ANNA, "SELECT count(*)::int AS n FROM notifications WHERE kind = 'slot_free'")).rows[0].n;
    assert.equal(n, 1);

    // Piotr czeka na 15–17, a przesuwa swoją rezerwację na ten termin → wpis zamknięty.
    const b = await book(PIOTR, CAR2, "2030-01-08 08:00+01", "2030-01-08 09:00+01");
    await book(ADMIN, CAR, "2030-01-08 15:00+01", "2030-01-08 17:00+01");
    await book(ANNA, CAR3, "2030-01-08 15:00+01", "2030-01-08 17:00+01");
    await book(EWA, CAR2, "2030-01-08 15:00+01", "2030-01-08 17:00+01");
    const w = (await as(db, PIOTR, "SELECT join_waitlist(NULL, '2030-01-08 15:00+01', '2030-01-08 17:00+01', 'X') AS id")).rows[0].id;
    await db.query("DELETE FROM reservations WHERE vehicle_id = $1 AND planned_start = '2030-01-08 15:00+01'", [CAR2]);
    await move(PIOTR, b, "2030-01-08 15:00+01", "2030-01-08 17:00+01");
    assert.equal((await db.query("SELECT status FROM waitlist WHERE id = $1", [w])).rows[0].status, "booked");
  });
});

describe("16. Anulowanie → powiadomienie dla wszystkich", () => {
  const CAR3 = "cccccccc-cccc-cccc-cccc-cccccccccccc";
  const KASIA = "11111111-0000-0000-0000-000000000007";
  const freed = async (user) =>
    (
      await as(db, user, "SELECT title, body, vehicle_id FROM notifications WHERE kind = 'vehicle_freed'")
    ).rows;
  // Rezerwacja sprzed godziny: świeżo utworzona i anulowana to „Cofnij” (bez powiadomień).
  const book = async (user, car, s = "2030-01-07 10:00+01", e = "2030-01-07 12:00+01") => {
    const { rows } = await as(
      db,
      user,
      `INSERT INTO reservations (vehicle_id, user_id, purpose, planned_start, planned_end)
       VALUES ($1, $2, 'Klient', $3, $4) RETURNING id`,
      [car, user, s, e],
    );
    await db.query("UPDATE reservation_events SET at = now() - interval '1 hour' WHERE reservation_id = $1", [
      rows[0].id,
    ]);
    return rows[0].id;
  };

  test("pracownik anuluje → dostają wszyscy poza nim (także admin)", async () => {
    const id = await book(PIOTR, CAR);
    await as(db, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [id]);
    const [n] = await freed(ANNA);
    assert.equal(n.vehicle_id, CAR);
    assert.match(n.title, /Škoda Octavia/);
    assert.match(n.body, /07\.01 10:00–12:00/);
    assert.equal((await freed(KASIA)).length, 1);
    assert.equal((await freed(ADMIN)).length, 1);
    assert.equal((await freed(PIOTR)).length, 0);
  });

  test("admin anuluje cudzą → bez powiadomienia dla admina i właściciela", async () => {
    const id = await book(PIOTR, CAR);
    await as(db, ADMIN, "SELECT cancel_reservation($1, 'auto potrzebne')", [id]);
    assert.equal((await freed(ADMIN)).length, 0);
    assert.equal((await freed(PIOTR)).length, 0);
    assert.equal((await freed(ANNA)).length, 1);
  });

  test("czekający dostaje jedno powiadomienie (z listy), nie dwa", async () => {
    await book(EWA, CAR2);
    await book(ADMIN, CAR3);
    const a = await book(PIOTR, CAR);
    await as(db, ANNA, "SELECT join_waitlist(NULL, '2030-01-07 10:00+01', '2030-01-07 12:00+01', 'Klient')");
    await as(db, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [a]);
    const all = (await as(db, ANNA, "SELECT kind FROM notifications")).rows.map((r) => r.kind);
    assert.deepEqual(all, ["slot_free"]);
    // Auto czeka 10 min na Annę z kolejki (0020) — nie jest wolne dla wszystkich.
    assert.equal((await freed(KASIA)).length, 0);
  });

  test("serwis anulujący wyjazd nie ogłasza wolnego auta", async () => {
    await book(PIOTR, CAR);
    await as(
      db,
      ADMIN,
      `INSERT INTO reservations (vehicle_id, user_id, type, purpose, planned_start, planned_end)
       VALUES ($1, $2, 'maintenance', 'Przegląd', '2030-01-07 08:00+01', '2030-01-07 18:00+01')`,
      [CAR, ADMIN],
    );
    assert.equal((await freed(ANNA)).length, 0);
  });

  test("cofnięcie zaraz po rezerwacji nie powiadamia; po czasie już tak", async () => {
    const hdb = await createTestDb({ history: true });
    const mk = async () =>
      (
        await as(
          hdb,
          PIOTR,
          `INSERT INTO reservations (vehicle_id, user_id, purpose, planned_start, planned_end)
           VALUES ($1, $2, 'Klient', $3, $4) RETURNING id`,
          // Stała data: rezerwacje z seeda (14–18.12) nie mogą kolidować zależnie od pory.
          [CAR, PIOTR, "2030-01-07 10:00+01", "2030-01-07 12:00+01"],
        )
      ).rows[0].id;
    const count = async () =>
      (await as(hdb, ANNA, "SELECT count(*)::int AS n FROM notifications WHERE kind = 'vehicle_freed'")).rows[0].n;

    const quick = await mk();
    await as(hdb, PIOTR, "SELECT cancel_reservation($1, 'Cofnięte zaraz po rezerwacji')", [quick]);
    assert.equal(await count(), 0);

    const old = await mk();
    await hdb.query("UPDATE reservation_events SET at = now() - interval '1 hour' WHERE reservation_id = $1", [old]);
    await as(hdb, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [old]);
    assert.equal(await count(), 1);
  });

  test("anulowanie przeszłego terminu nie powiadamia", async () => {
    const id = await reserve(PIOTR, CAR, 1, 3);
    // Termin minął, a rezerwacja wciąż „booked” (np. nikt nie odświeżył no-show).
    await db.query(
      "UPDATE reservations SET planned_start = now() - interval '3 hours', planned_end = now() - interval '1 hour' WHERE id = $1",
      [id],
    );
    await as(db, ADMIN, "SELECT cancel_reservation($1, 'porządki')", [id]);
    assert.equal((await freed(ANNA)).length, 0);
  });
});

describe("17. Lista oczekujących jako kolejka (10 min dla pierwszej osoby)", () => {
  const CAR3 = "cccccccc-cccc-cccc-cccc-cccccccccccc";
  const KASIA = "11111111-0000-0000-0000-000000000007";
  const DAY_S = "2030-01-07 08:00+01";
  const DAY_E = "2030-01-07 18:00+01";
  const S = "2030-01-07 10:00+01";
  const E = "2030-01-07 12:00+01";
  const book = async (user, car, s = S, e = E) =>
    (
      await as(
        db,
        user,
        `INSERT INTO reservations (vehicle_id, user_id, purpose, planned_start, planned_end)
         VALUES ($1, $2, 'Klient', $3, $4) RETURNING id`,
        [car, user, s, e],
      )
    ).rows[0].id;
  const join = async (user, s = S, e = E) =>
    (await as(db, user, "SELECT join_waitlist(NULL, $1, $2, 'Klient') AS id", [s, e])).rows[0].id;
  const entry = async (id) => (await db.query("SELECT * FROM waitlist WHERE id = $1", [id])).rows[0];
  const offers = async (user) =>
    (await as(db, user, "SELECT title FROM notifications WHERE kind = 'slot_free' ORDER BY created_at")).rows;
  const lapse = (id) =>
    db.query("UPDATE waitlist SET offer_expires_at = now() - interval '1 second' WHERE id = $1", [id]);

  // Cały dzień zajęty; zwalnia się Octavia (anulowanie Piotra).
  async function fullDay() {
    const a = await book(PIOTR, CAR, DAY_S, DAY_E);
    await book(EWA, CAR2, DAY_S, DAY_E);
    await book(ADMIN, CAR3, DAY_S, DAY_E);
    return a;
  }

  test("dwie osoby na ten sam termin: auto czeka na pierwszą, inni go nie zajmą", async () => {
    const a = await fullDay();
    const anna = await join(ANNA);
    const kasia = await join(KASIA);
    await as(db, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [a]);

    assert.equal((await offers(ANNA)).length, 1);
    assert.match((await offers(ANNA))[0].title, /czeka na Ciebie do \d\d:\d\d: Škoda Octavia/);
    assert.equal((await entry(anna)).offered_vehicle_id, CAR);
    assert.equal((await offers(KASIA)).length, 0);

    // Kasia ani nikt inny nie zarezerwuje Octavii w tym terminie — ani z listy, ani z formularza.
    assert.equal(await errorCode(as(db, KASIA, "SELECT claim_waitlist($1)", [kasia])), "23514");
    assert.equal(await errorCode(book(KASIA, CAR)), "23514");
    assert.equal(await errorCode(book(PIOTR, CAR, "2030-01-07 11:00+01", "2030-01-07 13:00+01")), "23514");
    // Poza terminem z oferty auto jest normalnie wolne.
    await book(PIOTR, CAR, "2030-01-07 14:00+01", "2030-01-07 15:00+01");

    const resId = (await as(db, ANNA, "SELECT claim_waitlist($1) AS id", [anna])).rows[0].id;
    const res = (await db.query("SELECT vehicle_id, status FROM reservations WHERE id = $1", [resId])).rows[0];
    assert.deepEqual(res, { vehicle_id: CAR, status: "booked" });
    assert.equal((await entry(kasia)).status, "waiting");
  });

  test("niewykorzystana oferta po 10 min przechodzi dalej, a spóźniony trafia na koniec kolejki", async () => {
    const a = await fullDay();
    const anna = await join(ANNA);
    const kasia = await join(KASIA);
    await as(db, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [a]);

    await lapse(anna);
    await as(db, KASIA, "SELECT expire_waitlist()"); // aplikacja woła to przy odświeżaniu
    assert.equal((await entry(kasia)).offered_vehicle_id, CAR);
    assert.equal((await offers(KASIA)).length, 1);
    const annaNow = await entry(anna);
    assert.equal(annaNow.status, "waiting");
    assert.equal(annaNow.offered_vehicle_id, null);

    // Kasia też nie skorzystała → wraca do Anny (kolejka po queued_at).
    await lapse(kasia);
    await as(db, ANNA, "SELECT expire_waitlist()");
    assert.equal((await entry(anna)).offered_vehicle_id, CAR);
    assert.equal((await offers(ANNA)).length, 2);
  });

  test("wygasła oferta nie blokuje auta, nawet zanim ktoś posprząta", async () => {
    const a = await fullDay();
    const anna = await join(ANNA);
    await as(db, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [a]);
    await lapse(anna);
    await book(PIOTR, CAR); // bez expire_waitlist: blokada porównuje z now()
  });

  test("rezygnacja z oferty od razu daje auto następnej osobie", async () => {
    const a = await fullDay();
    const anna = await join(ANNA);
    const kasia = await join(KASIA);
    await as(db, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [a]);
    await as(db, ANNA, "SELECT leave_waitlist($1)", [anna]);
    assert.equal((await entry(kasia)).offered_vehicle_id, CAR);
    assert.equal((await offers(KASIA)).length, 1);
  });

  test("rozłączne terminy: zwolnione auto dostaje każda z osób", async () => {
    const a = await fullDay();
    const anna = await join(ANNA);
    const kasia = await join(KASIA, "2030-01-07 14:00+01", "2030-01-07 16:00+01");
    await as(db, PIOTR, "SELECT cancel_reservation($1, 'nie jadę')", [a]);
    assert.equal((await entry(anna)).offered_vehicle_id, CAR);
    assert.equal((await entry(kasia)).offered_vehicle_id, CAR);
  });
});

describe("18. Spóźniony zwrot: inne auto albo blokada odbioru", () => {
  const CAR3 = "cccccccc-cccc-cccc-cccc-cccccccccccc";
  const km = async (car) =>
    (await db.query("SELECT current_odometer_km FROM vehicles WHERE id = $1", [car])).rows[0].current_odometer_km;
  const prepare = async (user, id) =>
    (await as(db, user, "SELECT prepare_pickup($1) AS r", [id])).rows[0].r;
  const kinds = async (user, kind) =>
    (await as(db, user, "SELECT title, body FROM notifications WHERE kind = $1", [kind])).rows;
  // Rezerwacja wstawiona bez RLS (start w przeszłości), np. Anny od 5 min temu.
  const raw = async (user, car, startMin, endMin, type = "trip") =>
    (
      await db.query(
        `INSERT INTO reservations (vehicle_id, user_id, type, purpose, planned_start, planned_end)
         VALUES ($1, $2, $3, 'Klient', now() + make_interval(mins => $4), now() + make_interval(mins => $5))
         RETURNING id`,
        [car, user, type, startMin, endMin],
      )
    ).rows[0].id;

  // Piotr odebrał Octavię i miał ją oddać 10 min temu; Anna ma ją od 5 min temu.
  async function piotrLate() {
    const trip = await reserve(PIOTR, CAR, -0.25, 1);
    await as(db, PIOTR, "SELECT pickup_vehicle($1, $2)", [trip, await km(CAR)]);
    await db.query("UPDATE reservations SET planned_end = now() - interval '10 minutes' WHERE id = $1", [trip]);
    const anna = await raw(ANNA, CAR, -5, 120);
    return { trip, anna };
  }

  test("inne auto wolne → system sam przenosi rezerwację, odbiór idzie dalej", async () => {
    const { anna } = await piotrLate();
    const r = await prepare(ANNA, anna);
    assert.equal(r.status, "moved");
    assert.equal(r.from_vehicle, "Škoda Octavia");
    assert.equal(r.vehicle_id, CAR2);
    assert.ok(r.plate_number);
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [anna, await km(CAR2)]);
    const res = (await db.query("SELECT vehicle_id, status FROM reservations WHERE id = $1", [anna])).rows[0];
    assert.deepEqual(res, { vehicle_id: CAR2, status: "in_progress" });
  });

  test("brak wolnego auta → blokada, powiadomienie dla spóźnionego i admina; po zwrocie „Auto wróciło”", async () => {
    const { trip, anna } = await piotrLate();
    await raw(ADMIN, CAR2, -60, 240, "maintenance");
    await raw(ADMIN, CAR3, -60, 240, "maintenance");

    const r = await prepare(ANNA, anna);
    assert.equal(r.status, "blocked");
    assert.match(r.message, /Škoda Octavia jeszcze nie wróciło \(Piotr M\., planowo do \d\d:\d\d\)/);
    await prepare(ANNA, anna); // ponowne naciśnięcie nie dubluje powiadomień
    assert.equal((await kinds(PIOTR, "late_return")).length, 1);
    assert.match((await kinds(PIOTR, "late_return"))[0].title, /Ktoś czeka na Škoda Octavia/);
    assert.match((await kinds(PIOTR, "late_return"))[0].body, /„Zwrot kluczyków”/);
    assert.equal((await kinds(ADMIN, "late_return")).length, 1);
    assert.equal((await kinds(ANNA, "late_return")).length, 0);

    // Ominięcie kroku przygotowania też nie pozwoli odebrać auta w trasie.
    assert.equal(await errorCode(as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [anna, await km(CAR)])), "23514");

    await as(db, PIOTR, "SELECT return_vehicle($1, $2)", [trip, (await km(CAR)) + 40]);
    assert.equal((await kinds(ANNA, "vehicle_back")).length, 1);
    assert.equal((await prepare(ANNA, anna)).status, "ok");
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [anna, await km(CAR)]);
  });

  test("odbiór przed czasem, gdy poprzedni kierowca nie jest jeszcze spóźniony → „poczekaj”", async () => {
    const trip = await reserve(PIOTR, CAR, -0.25, 1);
    await as(db, PIOTR, "SELECT pickup_vehicle($1, $2)", [trip, await km(CAR)]);
    await db.query("UPDATE reservations SET planned_end = now() + interval '10 minutes' WHERE id = $1", [trip]);
    const anna = await raw(ANNA, CAR, 10, 120);
    const r = await prepare(ANNA, anna);
    assert.equal(r.status, "wait");
    assert.equal((await db.query("SELECT vehicle_id FROM reservations WHERE id = $1", [anna])).rows[0].vehicle_id, CAR);
  });

  test("spóźnione auto nie jest oferowane jako wolne w najbliższych 2 h", async () => {
    const trip = await reserve(PIOTR, CAR, -0.25, 1);
    await as(db, PIOTR, "SELECT pickup_vehicle($1, $2)", [trip, await km(CAR)]);
    await db.query("UPDATE reservations SET planned_end = now() - interval '10 minutes' WHERE id = $1", [trip]);
    const free = async (fromMin, toMin) =>
      (
        await db.query(
          "SELECT vehicle_is_free($1, now() + make_interval(mins => $2), now() + make_interval(mins => $3)) AS f",
          [CAR, fromMin, toMin],
        )
      ).rows[0].f;
    assert.equal(await free(30, 60), false); // nie wiadomo, kiedy wróci
    assert.equal(await free(180, 240), true); // dalszy termin normalnie wolny
  });
});

describe("19. Wcześniejszy zwrot → auto wolne i powiadomienie dla wszystkich", () => {
  const km = async (car) =>
    (await db.query("SELECT current_odometer_km FROM vehicles WHERE id = $1", [car])).rows[0].current_odometer_km;
  const freed = async (user) =>
    (await as(db, user, "SELECT title, body FROM notifications WHERE kind = 'vehicle_freed'")).rows;
  // Piotr odebrał Octavię na 3 h.
  async function piotrDriving(endH = 3) {
    const trip = await reserve(PIOTR, CAR, -0.25, endH);
    await as(db, PIOTR, "SELECT pickup_vehicle($1, $2)", [trip, await km(CAR)]);
    return trip;
  }

  // Wpis wprost do tabeli: join_waitlist sprawdza godziny 8–18, a ten test liczy czas od „teraz”.
  const annaWaits = () =>
    db.query(
      "INSERT INTO waitlist (user_id, vehicle_id, wanted_start, wanted_end, purpose) VALUES ($1, $2, $3, $4, 'Klient')",
      [ANNA, CAR, hoursFromNow(1), hoursFromNow(2)],
    );

  test("oddanie przed czasem zwalnia auto i powiadamia wszystkich poza oddającym", async () => {
    const trip = await piotrDriving();
    await as(db, PIOTR, "SELECT return_vehicle($1, $2)", [trip, (await km(CAR)) + 20]);

    // Reszta terminu Piotra jest od razu do wzięcia.
    await reserve(ANNA, CAR, 0.5, 2.5);
    const [n] = await freed(ANNA);
    assert.match(n.title, /Zwolniło się auto: Škoda Octavia/);
    assert.match(n.body, /ktoś oddał auto wcześniej/);
    assert.equal((await freed(ADMIN)).length, 1);
    assert.equal((await freed(PIOTR)).length, 0);
  });

  test("czekający z listy dostaje ofertę (10 min), a nie ogłoszenie dla wszystkich", async () => {
    const trip = await piotrDriving();
    await annaWaits();
    await as(db, PIOTR, "SELECT return_vehicle($1, $2)", [trip, (await km(CAR)) + 20]);
    const all = (await as(db, ANNA, "SELECT kind FROM notifications")).rows.map((r) => r.kind);
    assert.deepEqual(all, ["slot_free"]);
    assert.equal((await freed(ADMIN)).length, 0);
  });

  test("blokada dla osoby z listy jest widoczna dla innych (bez danych osoby), a dla niej nie", async () => {
    const trip = await piotrDriving();
    await annaWaits();
    await as(db, PIOTR, "SELECT return_vehicle($1, $2)", [trip, (await km(CAR)) + 20]);
    const seen = (await as(db, PIOTR, "SELECT * FROM waitlist_holds()")).rows;
    assert.equal(seen.length, 1);
    assert.equal(seen[0].vehicle_id, CAR);
    assert.ok(seen[0].held_until > new Date());
    assert.deepEqual(Object.keys(seen[0]).sort(), ["held_until", "id", "vehicle_id", "wanted_end", "wanted_start"]);
    assert.equal((await as(db, ANNA, "SELECT * FROM waitlist_holds()")).rows.length, 0);
  });

  test("zwrot w ostatnich 15 min albo po czasie nie powiadamia", async () => {
    const trip = await piotrDriving(0.2);
    await as(db, PIOTR, "SELECT return_vehicle($1, $2)", [trip, (await km(CAR)) + 5]);
    assert.equal((await freed(ANNA)).length, 0);
  });
});

describe("20. Usuwanie powiadomień", () => {
  const count = async (user) =>
    (await as(db, user, "SELECT count(*)::int AS n FROM notifications")).rows[0].n;
  const notify = (user, title) =>
    db.query("INSERT INTO notifications (user_id, kind, title, body) VALUES ($1, 'vehicle_freed', $2, '')", [
      user,
      title,
    ]);

  test("pracownik usuwa własne (pojedynczo i wszystkie), cudzych nie ruszy", async () => {
    await notify(ANNA, "a1");
    await notify(ANNA, "a2");
    await notify(PIOTR, "p1");
    await as(db, ANNA, "DELETE FROM notifications WHERE title = 'a1'");
    assert.equal(await count(ANNA), 1);
    // „Usuń wszystkie” bez warunku na użytkownika: RLS zawęża do własnych.
    await as(db, ANNA, "DELETE FROM notifications");
    assert.equal(await count(ANNA), 0);
    assert.equal(await count(PIOTR), 1);
  });
});

describe("21. Jedna osoba = jedno auto w danym czasie", () => {
  const S = "2030-01-07 10:00+01";
  const E = "2030-01-07 12:00+01";
  const book = async (user, car, s = S, e = E) =>
    (
      await as(
        db,
        user,
        `INSERT INTO reservations (vehicle_id, user_id, purpose, planned_start, planned_end)
         VALUES ($1, $2, 'Klient', $3, $4) RETURNING id`,
        [car, user, s, e],
      )
    ).rows[0].id;

  test("drugie auto w tym samym czasie odrzucone z komunikatem, także dla admina", async () => {
    await book(ANNA, CAR);
    await assert.rejects(book(ANNA, CAR2, "2030-01-07 11:00+01", "2030-01-07 13:00+01"), (e) => {
      assert.equal(e.code, "23514");
      assert.match(e.message, /^one_car: .*Škoda Octavia, 07\.01 10:00–07\.01 12:00/);
      return true;
    });
    await book(ADMIN, CAR2);
    assert.equal(await errorCode(book(ADMIN, "cccccccc-cccc-cccc-cccc-cccccccccccc")), "23514");
  });

  test("styk terminów i termin po anulowaniu są dozwolone", async () => {
    const id = await book(ANNA, CAR);
    await book(ANNA, CAR2, E, "2030-01-07 14:00+01");
    await as(db, ANNA, "SELECT cancel_reservation($1, 'nie jadę')", [id]);
    await book(ANNA, CAR2);
  });

  test("zmiana terminu i przedłużenie nie wejdą na własną rezerwację innego auta", async () => {
    const first = await book(ANNA, CAR);
    const second = await book(ANNA, CAR2, E, "2030-01-07 14:00+01");
    assert.equal(await errorCode(as(db, ANNA, "SELECT extend_reservation($1, 30)", [first])), "23514");
    const move = (s, e) => as(db, ANNA, "SELECT reschedule_reservation($1, $2, $3)", [second, s, e]);
    assert.equal(await errorCode(move("2030-01-07 11:00+01", "2030-01-07 13:00+01")), "23514");
    await move("2030-01-07 13:00+01", "2030-01-07 15:00+01");
  });

  test("admin może oddać do serwisu kilka aut naraz", async () => {
    await reserve(ADMIN, CAR, 1, 5, { type: "maintenance" });
    await reserve(ADMIN, CAR2, 1, 5, { type: "maintenance" });
  });

  test("nie można czekać na auto w czasie własnego wyjazdu", async () => {
    await book(ANNA, CAR);
    await book(PIOTR, CAR2);
    await book(EWA, "cccccccc-cccc-cccc-cccc-cccccccccccc");
    await assert.rejects(as(db, ANNA, "SELECT join_waitlist(NULL, $1, $2, 'Klient')", [S, E]), /one_car:/);
  });

  test("podwójna rezerwacja sprzed reguły: można ją odebrać i oddać", async () => {
    const a = await reserve(ANNA, CAR, 0, 2);
    await db.exec("ALTER TABLE reservations DISABLE TRIGGER trg_reservations_one_car");
    await reserve(ANNA, CAR2, 0, 2);
    await db.exec("ALTER TABLE reservations ENABLE TRIGGER trg_reservations_one_car");
    const km = (await db.query("SELECT current_odometer_km AS km FROM vehicles WHERE id = $1", [CAR])).rows[0].km;
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [a, km]);
    await as(db, ANNA, "SELECT return_vehicle($1, $2)", [a, km + 5]);
  });
});

describe("22. Firmy i auta dodawane przez administratora", () => {
  const COMPANY = "eeeeeeee-0000-0000-0000-000000000002";
  const companyOf = async (user, car) =>
    (await as(db, user, "SELECT c.name FROM vehicles v LEFT JOIN companies c ON c.id = v.company_id WHERE v.id = $1", [car]))
      .rows[0].name;
  const addCar = (user, name, plate, km = 100) =>
    as(
      db,
      user,
      "INSERT INTO vehicles (name, plate_number, current_odometer_km, company_id) VALUES ($1, $2, $3, $4) RETURNING id",
      [name, plate, km, COMPANY],
    );

  test("pracownik widzi firmę auta, ale jej nie zmieni", async () => {
    assert.equal(await companyOf(ANNA, CAR), "Firma Rzeszów");
    await as(db, ANNA, "UPDATE vehicles SET company_id = $1 WHERE id = $2", [COMPANY, CAR]);
    assert.equal(await companyOf(ANNA, CAR), "Firma Rzeszów");
    assert.equal(await errorCode(as(db, ANNA, "INSERT INTO companies (name) VALUES ('Moja')")), "42501");
  });

  test("admin zmienia przypisanie, także na nową firmę i na brak firmy", async () => {
    await as(db, ADMIN, "UPDATE vehicles SET company_id = $1 WHERE id = $2", [COMPANY, CAR]);
    assert.equal(await companyOf(ANNA, CAR), "Firma Krosno");
    const { rows } = await as(db, ADMIN, "INSERT INTO companies (name) VALUES ('Firma Tarnów') RETURNING id");
    await as(db, ADMIN, "UPDATE vehicles SET company_id = $1 WHERE id = $2", [rows[0].id, CAR]);
    assert.equal(await companyOf(ANNA, CAR), "Firma Tarnów");
    await as(db, ADMIN, "UPDATE vehicles SET company_id = NULL WHERE id = $1", [CAR]);
    assert.equal(await companyOf(ANNA, CAR), null);
  });

  test("ta sama nazwa firmy inną wielkością liter jest odrzucona", async () => {
    assert.equal(await errorCode(as(db, ADMIN, "INSERT INTO companies (name) VALUES ('FIRMA krosno')")), "23505");
  });

  test("auto dodaje tylko admin, a pracownik może je od razu zarezerwować", async () => {
    assert.equal(await errorCode(addCar(ANNA, "Fiat Ducato", "RZ 12345")), "42501");
    const { rows } = await addCar(ADMIN, "  Fiat   Ducato ", " rz  12345 ");
    const car = (await as(db, ANNA, "SELECT name, plate_number FROM vehicles WHERE id = $1", [rows[0].id])).rows[0];
    assert.deepEqual(car, { name: "Fiat Ducato", plate_number: "RZ 12345" });
    await reserve(ANNA, rows[0].id, 1, 3);
  });

  test("powtórzona albo błędna rejestracja i pusta nazwa są odrzucone", async () => {
    assert.equal(await errorCode(addCar(ADMIN, "Kopia", "rze1a2b")), "23505");
    assert.equal(await errorCode(addCar(ADMIN, "Auto", "???")), "23514");
    assert.equal(await errorCode(addCar(ADMIN, "   ", "RZ 12345")), "23514");
    assert.equal(await errorCode(addCar(ADMIN, "Auto", "RZ 12345", -1)), "23514");
  });

  test("licznik nowego auta nadal ukryty przed pracownikiem", async () => {
    await addCar(ADMIN, "Fiat Ducato", "RZ 12345");
    assert.equal(await errorCode(as(db, ANNA, "SELECT current_odometer_km FROM vehicles")), "42501");
  });

  test("zdjęcia zapisuje i usuwa tylko admin, tylko w buckecie vehicles", async () => {
    const put = (user, bucket) =>
      as(db, user, "INSERT INTO storage.objects (bucket_id, name) VALUES ($1, 'a.jpg')", [bucket]);
    assert.equal(await errorCode(put(ANNA, "vehicles")), "42501");
    await put(ADMIN, "vehicles");
    await db.exec("INSERT INTO storage.buckets (id, name) VALUES ('inny', 'inny')");
    assert.equal(await errorCode(put(ADMIN, "inny")), "42501");
    const del = async (user) => (await as(db, user, "DELETE FROM storage.objects RETURNING id")).rows.length;
    assert.equal(await del(ANNA), 0);
    assert.equal(await del(ADMIN), 1);
  });

  test("nowe auto nie zmienia raportów sprzed dodania, a liczy się od dnia wejścia", async () => {
    const hdb = await createTestDb({ history: true });
    const report = async (day) =>
      (await as(hdb, ADMIN, "SELECT fleet_report('week', $1) AS r", [day])).rows[0].r;
    const before = await report("2026-11-16");
    // Środa 2030-01-09: w tym tygodniu zostają 3 dni robocze.
    await hdb.exec(
      "INSERT INTO vehicles (name, plate_number, in_fleet_since) VALUES ('Fiat Ducato', 'RZ 12345', '2030-01-09')",
    );
    assert.deepEqual(await report("2026-11-16"), before);
    assert.equal(Number(before.kpis.utilization_pct), 42.9);
    assert.equal((await report("2030-01-09")).period.capacity_hours, 3 * 50 + 30);
    assert.equal((await report("2030-01-14")).period.capacity_hours, 4 * 50);
  });
});

describe("23. Pracownicy firm, usuwanie firm i aut", () => {
  const KROSNO = "eeeeeeee-0000-0000-0000-000000000002";
  const car = async (id) =>
    (await db.query("SELECT is_active, company_id FROM vehicles WHERE id = $1", [id])).rows[0];
  const remove = async (user, id) =>
    (await as(db, user, "SELECT remove_vehicle($1) AS r", [id])).rows[0].r;

  test("pracownika do firmy przypisuje tylko admin", async () => {
    const set = (user) => as(db, user, "SELECT set_user_company($1, $2)", [ANNA, KROSNO]);
    assert.equal(await errorCode(set(ANNA)), "42501");
    await set(ADMIN);
    const { rows } = await as(
      db, ANNA,
      "SELECT c.name FROM profiles p JOIN companies c ON c.id = p.company_id WHERE p.id = $1", [ANNA],
    );
    assert.equal(rows[0].name, "Firma Krosno");
  });

  test("usunięcie firmy zostawia auta i ludzi bez firmy; pracownik jej nie usunie", async () => {
    const VAN = "cccccccc-cccc-cccc-cccc-cccccccccccc";
    await as(db, ADMIN, "SELECT set_user_company($1, $2)", [ANNA, KROSNO]);
    const del = async (user) =>
      (await as(db, user, "DELETE FROM companies WHERE id = $1 RETURNING id", [KROSNO])).rows.length;
    assert.equal(await del(ANNA), 0);
    assert.equal(await del(ADMIN), 1);
    assert.deepEqual(await car(VAN), { is_active: true, company_id: null });
    const { rows } = await db.query("SELECT company_id FROM profiles WHERE id = $1", [ANNA]);
    assert.equal(rows[0].company_id, null);
  });

  test("auto bez historii znika, auto z rezerwacją jest wycofane, a rezerwacja anulowana", async () => {
    const { rows } = await as(
      db, ADMIN, "INSERT INTO vehicles (name, plate_number) VALUES ('Fiat Ducato', 'RZ 12345') RETURNING id",
    );
    assert.equal(await errorCode(remove(ANNA, rows[0].id)), "42501");
    assert.equal(await remove(ADMIN, rows[0].id), "deleted");
    assert.equal(await car(rows[0].id), undefined);

    const id = await reserve(ANNA, CAR, 1, 3);
    assert.equal(await remove(ADMIN, CAR), "retired");
    assert.equal((await car(CAR)).is_active, false);
    const r = (await db.query("SELECT status, cancel_reason FROM reservations WHERE id = $1", [id])).rows[0];
    assert.deepEqual(r, { status: "cancelled", cancel_reason: "Auto wycofane z floty" });
    const n = await db.query("SELECT count(*)::int AS n FROM notifications WHERE kind = 'vehicle_freed'");
    assert.equal(n.rows[0].n, 0);
  });

  test("auta w trasie nie da się usunąć", async () => {
    const id = await reserve(ANNA, CAR, 0, 2);
    const km = (await db.query("SELECT current_odometer_km AS km FROM vehicles WHERE id = $1", [CAR])).rows[0].km;
    await as(db, ANNA, "SELECT pickup_vehicle($1, $2)", [id, km]);
    await assert.rejects(remove(ADMIN, CAR), /w trasie/);
  });

  test("wycofanie auta nie zmienia starych raportów, a raport podaje firmę auta", async () => {
    const hdb = await createTestDb({ history: true });
    const report = async () =>
      (await as(hdb, ADMIN, "SELECT fleet_report('week', '2026-11-16') AS r")).rows[0].r;
    const before = await report();
    await hdb.query("UPDATE vehicles SET is_active = false, out_of_fleet_since = '2026-12-01' WHERE id = $1", [CAR]);
    assert.deepEqual(await report(), before);
    const row = before.by_vehicle.find((v) => v.vehicle_id === CAR);
    assert.equal(row.company_name, "Firma Rzeszów");
    assert.equal(row.capacity_hours, 50);
  });

  test("dane firmy widzi i zapisuje tylko admin", async () => {
    const save = (user, nip) =>
      as(db, user, "INSERT INTO company_details (company_id, brand, tax_id) VALUES ($1, 'Marka', $2)", [KROSNO, nip]);
    assert.equal(await errorCode(save(ANNA, "1234567890")), "42501");
    assert.equal(await errorCode(save(ADMIN, "123")), "23514");
    await save(ADMIN, "1234567890");
    const seen = async (user) => (await as(db, user, "SELECT brand FROM company_details")).rows.length;
    assert.equal(await seen(ANNA), 0);
    assert.equal(await seen(ADMIN), 1);
  });
});
