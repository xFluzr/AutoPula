#!/usr/bin/env bash
# Lokalne środowisko testowe: Supabase w Dockerze + konta demo z hasłem + scenariusze,
# opcjonalnie aplikacja w kontenerze (docker-compose.yml).
# Użycie: scripts/local.sh up|app|all|reset|scenario <nazwa> [osoba]|status|logs|down
# Wymaga: Docker, Node (npx supabase z devDependencies). psql nie jest potrzebny.
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE=".env.development.local"   # next dev czyta go przed .env.local, build/produkcja — nie
SB="npx supabase"
DB_CONTAINER="supabase_db_autopula"   # project_id z supabase/config.jsonc

# Skrót osoby → konto testowe (case zamiast tablicy asocjacyjnej: działa też w bash 3 na macOS).
person_email() {
  case "$1" in
    anna) echo anna.k@firma.pl ;;     piotr) echo piotr.m@firma.pl ;;
    marek) echo marek.w@firma.pl ;;   tomasz) echo tomasz.r@firma.pl ;;
    ewa) echo ewa.s@firma.pl ;;       kasia) echo kasia.l@firma.pl ;;
    admin) echo admin@firma.pl ;;     *) echo "$1" ;;
  esac
}

need_docker() {
  if ! docker info >/dev/null 2>&1; then
    echo "Docker nie działa. Uruchom Docker (Docker Desktop albo usługę docker) i spróbuj ponownie." >&2
    exit 1
  fi
}

# Zmienne z `supabase status`; nazwy kluczy różnią się między wersjami CLI.
status_var() {
  $SB status -o env 2>/dev/null | grep -E "^($1)=" | head -1 | cut -d= -f2- | tr -d '"'
}

# SQL w lokalnym kontenerze bazy — nigdy przez URL, więc nie trafi na produkcję.
local_psql() {
  docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"
}

write_env() {
  local api key
  api=$(status_var "API_URL")
  key=$(status_var "ANON_KEY|PUBLISHABLE_KEY")
  cat > "$ENV_FILE" <<ENV
# Wygenerowane przez scripts/local.sh — lokalny Supabase. Usuń (make local-down), by wrócić do .env.local.
NEXT_PUBLIC_SUPABASE_URL=$api
NEXT_PUBLIC_SUPABASE_ANON_KEY=$key
ALLOWED_EMAIL_DOMAIN=firma.pl
NEXT_PUBLIC_DEV_LOGIN=1
ENV
  echo "Zapisano $ENV_FILE ($api)"
}

dev_sql() {
  local_psql -q < supabase/local/dev.sql >/dev/null
  echo "Konta testowe: anna.k@firma.pl, piotr.m@firma.pl, … admin@firma.pl — hasło test1234"
}

start_db() {
  need_docker
  $SB start
  write_env
  dev_sql
}

start_app() {
  need_docker
  [ -f "$ENV_FILE" ] || { echo "Najpierw: make local-up (brak $ENV_FILE)." >&2; exit 1; }
  docker compose up -d --build
  printf "Czekam na aplikację"
  for _ in $(seq 1 60); do
    if curl -fs -o /dev/null http://localhost:3000/login; then
      echo " — gotowe: http://localhost:3000"
      return
    fi
    printf "."; sleep 2
  done
  echo; echo "Aplikacja nie odpowiada. Logi: make local-logs" >&2; exit 1
}

case "${1:-}" in
  up)
    start_db
    echo
    echo "Gotowe. Aplikacja: npm run dev albo make local-app (w Dockerze) → http://localhost:3000"
    echo "Podgląd bazy (Studio): $(status_var 'STUDIO_URL')"
    ;;
  app)
    start_app
    ;;
  all)
    start_db
    start_app
    echo "Podgląd bazy (Studio): $(status_var 'STUDIO_URL')"
    ;;
  logs)
    docker compose logs -f app
    ;;
  reset)
    need_docker
    $SB db reset
    dev_sql
    echo "Baza od zera: migracje + seed + konta testowe."
    ;;
  scenario)
    name="${2:?Podaj scenariusz: odbior | w-trasie | spoznienie | noshow | zajete | jutro}"
    who="${3:-anna}"
    email=$(person_email "$who")
    local_psql -qtA -c "SELECT dev.scenario('$name', '$email')"
    echo "(dla $email — odśwież aplikację)"
    ;;
  status)
    $SB status
    ;;
  down)
    docker compose down 2>/dev/null || true
    $SB stop
    rm -f "$ENV_FILE"
    echo "Zatrzymano. Usunięto $ENV_FILE — npm run dev znowu używa .env.local."
    ;;
  *)
    echo "Użycie: $0 up | app | all | reset | scenario <nazwa> [osoba] | status | logs | down" >&2
    exit 1
    ;;
esac
