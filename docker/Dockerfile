# Aplikacja AutoPula do lokalnych testów (make local-app). Nie jest obrazem produkcyjnym:
# produkcja to Vercel. Działa w trybie `next dev` z kontami testowymi (hasło), połączona
# z lokalnym Supabase uruchomionym przez `make local-up`.
# glibc (bookworm), nie alpine: natywne paczki Next/Tailwind z package-lock.json są dla glibc.
FROM node:22-bookworm-slim

# socat: przekierowanie 127.0.0.1:54321 w kontenerze → Supabase (kong) w sieci Dockera,
# żeby przeglądarka i serwer Next używały tego samego adresu NEXT_PUBLIC_SUPABASE_URL.
RUN apt-get update \
 && apt-get install -y --no-install-recommends socat \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

ENV NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
EXPOSE 3000

COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
