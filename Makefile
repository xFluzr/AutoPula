.PHONY: web tidy test local local-up local-app local-logs local-reset local-down local-status scenario

web:
	npm run dev

test:
	npm test

# --- Lokalne środowisko testowe (Docker + Supabase CLI), patrz README ---
# Wszystko w Dockerze: Supabase + aplikacja → http://localhost:3000
local:
	scripts/local.sh all

# Sam Supabase (aplikacja z hosta: npm run dev)
local-up:
	scripts/local.sh up

local-app:
	scripts/local.sh app

local-logs:
	scripts/local.sh logs

local-reset:
	scripts/local.sh reset

local-down:
	scripts/local.sh down

local-status:
	scripts/local.sh status

# make scenario S=odbior [U=piotr]
scenario:
	scripts/local.sh scenario $(S) $(or $(U),anna)
