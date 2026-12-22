#!/bin/sh
# Crea .env con password casuali (una volta sola) e stampa le due righe da mettere nelle variabili di JazzGrant.
# Uso: JAZZ_URL=https://... RETE_APP=nome-rete-docker ./prepara.sh
set -eu
cd "$(dirname "$0")"
[ -e .env ] && { echo ".env esiste già: non lo tocco" >&2; exit 1; }
umask 077
JWT_SECRET=$(openssl rand -hex 32)
printf 'POSTGRES_PASSWORD=%s\nJWT_SECRET=%s\nJAZZ_URL=%s\nRETE_APP=%s\n' "$(openssl rand -hex 24)" "$JWT_SECRET" "${JAZZ_URL:?}" "${RETE_APP:?}" > .env
b64() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
T=$(printf '{"alg":"HS256","typ":"JWT"}' | b64).$(printf '{"role":"service_role","iss":"supabase","iat":%s,"exp":%s}' "$(date +%s)" "$(($(date +%s) + 315360000))" | b64)
echo "SUPABASE_AUTH_URL=http://jazz-account-auth:9999"
echo "SUPABASE_SERVICE_KEY=$T.$(printf '%s' "$T" | openssl dgst -sha256 -hmac "$JWT_SECRET" -binary | b64)"
