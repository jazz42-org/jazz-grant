# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Node 24 single process (API JSON + static files), SQLite via `node:sqlite`, React 19 + Vite 8. Self-hosted with Docker (one container, data in a volume) or hosted by Jazz42, one container per organisation; can also run locally (`npm run dev`, `avvia.cmd`).

## Users

Europrogettisti and grant writers of small organisations (associations, NGOs, cooperatives, SMEs), in Italy first and in Europe. An organisation installs it (or asks Jazz42 to host it), connects its own AI, mailbox and channels, and invites its team with roles admin, membro, lettore. They work from a desktop for long sessions, often on several organisations; a reader (lettore) only looks.

## Product Purpose

One open source tool for the whole grant cycle: find a call (EU and Italian: Erasmus+, Europa creativa, LIFE, regions, chambers of commerce, Invitalia, foundations), understand whether it fits the organisation (rule-based score plus the organisation's brain), write the application section by section with an evaluator on the 2027 criteria, then deadlines, partners and final reporting. Success: a europrogettista goes from "which calls fit us" to a scored draft without leaving the app.

## Positioning

Free and open source (MIT) alternative to paid call aggregators and grant-writing tools. Calls are collected every day from official sources, and the official source always prevails. AI (any provider: Claude, OpenAI, Gemini, OpenRouter, or OpenAI-compatible) helps but is optional: everything works without it.

## Operating Context

- Main path: Bandi (filters, scheda) → fit for the organisation (punteggio, Alert, brain) → Progetti (editor per sezione, valutatore, budget) → Scadenze (calendar + ICS) → Partner → Rendiconto.
- Data per organisation; the active organisation is chosen in the sidebar.
- Roles: admin (everything), membro (writes on assigned organisations), lettore (read-only; must never see write actions).

## Capabilities and Constraints

- About 900 open calls, 2.500+ partners from the Erasmus+ Project Results Platform.
- Filters live in the URL. Every data area has loading, empty, error and full states.
- Terminology (Italian source; English, French, Spanish, Portuguese, German in lingue/): bando, scadenza, candidatura, progetto, sezione, valutatore, partner, rendiconto, organizzazione, brain.
- No AI key configured yet in some installs: AI actions answer with a clear message.

## Brand Commitments

- Name: JazzGrant, catalogue number JAZZ 003 of the Jazz family.
- Visual identity: the shared Jazz family system in DESIGN.md v2, "Notte, solchi e copertine" (owner decision 2026-12-18): blu Notte sidebar with grooves, the disc, Instrument Sans + IBM Plex Mono, one blue, light default and dark option, cover with European stars, seal and folder. DESIGN.md is shared with the other Jazz apps and is not changed from here.

## Evidence on Hand

No customers, testimonials or pricing exist; do not invent them. Real data of organisations stays in `dati/` (git-ignored).

## Product Principles

1. The official source prevails: show it, link it.
2. Next deadline first: what expires soon is always visible.
3. Works without AI.
4. Dense but calm, like Notion: lots of data, little chrome.
5. A reader never sees an action they cannot do.

## Accessibility & Inclusion

Italian, English, French, Spanish, Portuguese and German UI (lingue/*.json, checked by npm test). Keyboard navigable, visible focus, readable contrast in both themes, usable at 420px.
