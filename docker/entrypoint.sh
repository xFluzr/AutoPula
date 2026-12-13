#!/bin/sh
# Start aplikacji w kontenerze: najpierw tunel do Supabase, potem next dev.
set -e
: "${SUPABASE_UPSTREAM:=supabase_kong_autopula:8000}"
socat TCP-LISTEN:54321,fork,reuseaddr,bind=127.0.0.1 "TCP:${SUPABASE_UPSTREAM}" &
exec npx next dev --hostname 0.0.0.0 --port 3000
