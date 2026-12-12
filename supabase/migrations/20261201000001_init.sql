-- AutoPula — schema MVP (PostgreSQL)
-- Reguły: brak nakładania rezerwacji (EXCLUDE gist), licznik nie cofa się, role employee/admin.
-- Idempotentna: można uruchomić ponownie bez błędów.

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS profiles (
  id          uuid PRIMARY KEY,
  email       text NOT NULL UNIQUE,
  full_name   text NOT NULL,
  role        text NOT NULL DEFAULT 'employee'
              CHECK (role IN ('employee', 'admin')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vehicles (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  text NOT NULL,
  plate_number          text NOT NULL UNIQUE,
  current_odometer_km   integer NOT NULL DEFAULT 0 CHECK (current_odometer_km >= 0),
  is_active             boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS reservations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id     uuid NOT NULL REFERENCES vehicles(id),
  user_id        uuid NOT NULL REFERENCES profiles(id),
  type           text NOT NULL DEFAULT 'trip'
                 CHECK (type IN ('trip', 'maintenance')),
  status         text NOT NULL DEFAULT 'booked'
                 CHECK (status IN ('booked', 'in_progress', 'completed', 'cancelled')),
  purpose        text NOT NULL,
  planned_start  timestamptz NOT NULL,
  planned_end    timestamptz NOT NULL CHECK (planned_end > planned_start),
  actual_start   timestamptz NULL,
  actual_end     timestamptz NULL CHECK (actual_end IS NULL OR actual_start IS NULL OR actual_end >= actual_start),
  effective_end  timestamptz GENERATED ALWAYS AS (COALESCE(actual_end, planned_end)) STORED,
  cancelled_by   uuid NULL REFERENCES profiles(id),
  cancel_reason  text NULL
);

-- Zakaz nakładania aktywnych rezerwacji tego samego auta (wymuszane w DB, nie tylko w UI).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'no_overlapping_reservations'
  ) THEN
    ALTER TABLE reservations
      ADD CONSTRAINT no_overlapping_reservations
      EXCLUDE USING gist (
        vehicle_id WITH =,
        tstzrange(planned_start, effective_end, '[)') WITH &&
      )
      WHERE (status IN ('booked', 'in_progress'));
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS trip_logs (
  reservation_id     uuid PRIMARY KEY REFERENCES reservations(id),
  user_id            uuid NOT NULL REFERENCES profiles(id),
  vehicle_id         uuid NOT NULL REFERENCES vehicles(id),
  odometer_start_km  integer NOT NULL CHECK (odometer_start_km >= 0),
  odometer_end_km    integer NULL CHECK (odometer_end_km IS NULL OR odometer_end_km >= odometer_start_km),
  distance_km        integer GENERATED ALWAYS AS (
                       CASE WHEN odometer_end_km IS NULL THEN NULL
                            ELSE odometer_end_km - odometer_start_km END
                     ) STORED
);

-- Licznik nie może być niższy niż current_odometer_km pojazdu przy starcie.
-- FOR UPDATE blokuje wiersz auta, żeby dwa równoległe wydania nie ominęły sprawdzenia.
CREATE OR REPLACE FUNCTION check_odometer_start()
RETURNS trigger AS $$
DECLARE
  current_km integer;
BEGIN
  SELECT current_odometer_km INTO current_km
    FROM vehicles WHERE id = NEW.vehicle_id
    FOR UPDATE;
  IF NEW.odometer_start_km < current_km THEN
    RAISE EXCEPTION 'odometer_start_km (%) cannot be below vehicle current_odometer_km (%)',
      NEW.odometer_start_km, current_km
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_trip_logs_odometer_start ON trip_logs;
CREATE TRIGGER trg_trip_logs_odometer_start
  BEFORE INSERT OR UPDATE OF odometer_start_km ON trip_logs
  FOR EACH ROW EXECUTE FUNCTION check_odometer_start();

-- Po zwrocie aktualizuj stan licznika auta.
CREATE OR REPLACE FUNCTION update_vehicle_odometer_on_return()
RETURNS trigger AS $$
BEGIN
  IF NEW.odometer_end_km IS NOT NULL AND (OLD.odometer_end_km IS DISTINCT FROM NEW.odometer_end_km) THEN
    UPDATE vehicles
       SET current_odometer_km = NEW.odometer_end_km
     WHERE id = NEW.vehicle_id
       AND current_odometer_km <= NEW.odometer_end_km;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_trip_logs_odometer_end ON trip_logs;
CREATE TRIGGER trg_trip_logs_odometer_end
  AFTER UPDATE OF odometer_end_km ON trip_logs
  FOR EACH ROW EXECUTE FUNCTION update_vehicle_odometer_on_return();

CREATE INDEX IF NOT EXISTS idx_reservations_vehicle_time ON reservations (vehicle_id, planned_start, planned_end);
CREATE INDEX IF NOT EXISTS idx_reservations_user ON reservations (user_id);
