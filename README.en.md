<p align="center"><img src="assets/copertine/copertina-grant.png" width="220" alt="JazzGrant cover"></p>

# JazzGrant

**[Italiano](README.md)** · Part of [Jazz42](https://jazz42.org), open source tools for the non-profit sector. Catalogue: JAZZ 003.

JazzGrant is an open source tool for EU project design and grants: it finds the calls that fit your organisation, alerts you when a new one comes out, keeps the memory of your documents, helps you write the application with AI, and follows partners, deadlines, PIFs and reporting. Erasmus+ first, then the other EU funds, then Italian calls.

One installation serves one or more organisations: add them, switch between them, archive or delete them. Each organisation connects its own services: AI, Google Drive, Gmail or Outlook, Italian certified email (PEC), Google Calendar, Telegram, WhatsApp, Slack, outgoing email.

![JazzGrant right after installation: the First steps page](docs/primi-passi-en.webp)

## Two ways to use it

| | Self-hosted | Hosted by us |
|---|---|---|
| For | anyone with a computer or server running Docker | anyone who does not want to install anything |
| Cost | free, every feature | the service (hosting, setup, support) |
| Address | yours | `organisation-name.jazz42.org` |
| How | [Installation](#installation) below | [contact us](https://jazz42.org/chiamata.html) |

The code is the same: there is no "pro" edition.

## Installation

You need [Docker](https://docs.docker.com/get-docker/) with Docker Compose.

```bash
git clone https://github.com/jazz42-org/jazz-grant.git
cd jazz-grant
cp .env.example .env      # optional: keys can also be set from the interface
docker compose up -d      # the first time it builds the image: a few minutes
docker compose logs jazzgrant | grep amministratore
```

The last line prints the code to create the administrator. Open http://localhost:5190, choose the language (Italian, English, French, Spanish, Portuguese or German), enter the code and create your account. Then the **First steps** page guides you: connect an AI, create the organisation and its profile, upload documents or connect Google Drive, set up outgoing email and invite people, connect the mailbox and notification channels, choose the calls to follow, add deadlines, prepare the PIF. Each step ticks itself off when it is done. Calls, partners and deadlines work without AI too.

### Putting it online

- **With a domain and HTTPS, no open ports:** create a Cloudflare tunnel (Zero Trust, Networks, Tunnels) pointing to `http://jazzgrant:5190`, put its token in `.env` as `CLOUDFLARE_TUNNEL_TOKEN` along with `JG_URL=https://your-domain`, then run `docker compose --profile tunnel up -d`.
- **Behind your own proxy** (Traefik, Caddy, nginx): pass `X-Forwarded-Proto` so the session cookie becomes secure, and set `JG_URL` to the public address. If the proxy connects from a public address, add `JG_PROXY=on`, otherwise the login attempt limit sees everyone under the same address.
- Google (Drive, Gmail, Calendar) needs your own OAuth client: instructions are in Settings, Integrations.
- Outlook (Outlook.com and Microsoft 365) needs a free app registered in Microsoft Entra: instructions are in the same place.
- PEC (Italian certified email) connects with address and password in Settings, Connections: Aruba and Legalmail are preset, other providers need the two servers listed in their activation email.

### Updating

```bash
git pull && docker compose up -d --build
```

Data lives in the `jazzgrant-dati` volume and is not touched.

### Development

Node 22.13 or later: `npm install`, `npm run dev` (http://localhost:5190, no login), `npm test`.

## Languages

The code is written in Italian, with no translation calls: at build time `lingue/testi.mjs` finds the texts and replaces them with those in `lingue/<language>.json` (en, fr, es, pt, de). A new text without a translation makes `npm test` fail, with the list. Emails, Jazz messages and texts the AI writes on its own follow the language the administrator chooses.

## Licence

[MIT](LICENSE).

JazzGrant is an independent project: it is not affiliated with or endorsed by the European Commission or the Erasmus+ National Agencies. The stars on the cover are only a graphic reference.
