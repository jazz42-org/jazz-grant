# Sicurezza

Se trovi un problema di sicurezza non aprire una issue pubblica: scrivi a info@jazz42.org con i passi per riprodurlo. Rispondiamo entro una settimana.

Ogni installazione è responsabile dei propri dati: aggiorna spesso (`git pull && docker compose up -d --build`) e tieni le chiavi solo nel file `.env` o in Impostazioni, Integrazioni.

Per un'installazione raggiungibile da internet:

- usa `docker compose` (o `npm start`): il login è sempre attivo. `npm run dev` e `avvia.cmd` sono senza login e rispondono solo da questo computer;
- metti JazzGrant dietro un proxy con HTTPS (il tunnel Cloudflare del compose, Traefik, Caddy): la porta 5190 non va aperta direttamente, perché il limite ai tentativi di accesso si basa sull'indirizzo che il proxy inoltra.
