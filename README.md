<p align="center"><img src="assets/copertine/copertina-grant.png" width="220" alt="Copertina di JazzGrant"></p>

# JazzGrant

**[English](README.en.md)** · Parte di [Jazz42](https://jazz42.org), strumenti open source per il terzo settore. Catalogo: JAZZ 003.

JazzGrant è lo strumento open source per l'europrogettazione e i bandi: trova i bandi adatti alla tua organizzazione, ti avvisa quando ne esce uno, tiene la memoria dei tuoi documenti, aiuta a scrivere la candidatura con l'AI e segue partner, scadenze, PIF e rendiconto. Prima Erasmus+, poi gli altri fondi UE, poi i bandi italiani.

Un'installazione serve una o più organizzazioni: le aggiungi, passi dall'una all'altra, le archivi o le elimini. Ogni organizzazione collega i suoi servizi: AI, Google Drive, Gmail o Outlook, PEC, Google Calendar, Telegram, WhatsApp, Slack, email in uscita.

![JazzGrant appena installato: la pagina Primi passi](docs/primi-passi-it.webp)

## Due modi per usarlo

| | Fai da te | La ospitiamo noi |
|---|---|---|
| Per chi | chi ha un computer o un server con Docker | chi non vuole installare niente |
| Costo | gratis, tutte le funzioni | il servizio (ospitalità, configurazione, assistenza) |
| Indirizzo | il tuo | `nome-ente.jazz42.org` |
| Come | [Installazione](#installazione) qui sotto | [scrivici](https://jazz42.org/chiamata.html) |

Il codice è lo stesso: non esiste una versione "pro".

## Installazione

Serve [Docker](https://docs.docker.com/get-docker/) con Docker Compose.

```bash
git clone https://github.com/jazz42-org/jazz-grant.git
cd jazz-grant
cp .env.example .env      # facoltativo: le chiavi si possono mettere anche dall'interfaccia
docker compose up -d      # la prima volta costruisce l'immagine: qualche minuto
docker compose logs jazzgrant | grep amministratore
```

L'ultima riga stampa il codice per creare l'amministratore. Apri http://localhost:5190, scegli la lingua (italiano, inglese, francese, spagnolo, portoghese o tedesco), inserisci il codice e crea il tuo account. Da lì la pagina **Primi passi** ti accompagna:

1. collegare un'AI (Claude, OpenAI, Gemini, OpenRouter o un servizio compatibile, anche locale come Ollama);
2. creare l'organizzazione e completare l'anagrafica;
3. caricare i documenti o collegare Google Drive;
4. impostare le email in uscita e invitare le persone, ognuna con il suo ruolo;
5. collegare la casella email e i canali per gli avvisi;
6. scegliere i bandi da seguire, segnare le scadenze, preparare il PIF.

Ogni passo si spunta da solo quando è fatto. Senza AI bandi, partner e scadenze funzionano lo stesso.

### Metterlo online

- **Con un dominio e HTTPS senza aprire porte:** crea un tunnel su Cloudflare (Zero Trust, Networks, Tunnels) che punti a `http://jazzgrant:5190`, metti il suo token in `.env` come `CLOUDFLARE_TUNNEL_TOKEN` e `JG_URL=https://tuo-dominio`, poi `docker compose --profile tunnel up -d`.
- **Dietro un proxy che hai già** (Traefik, Caddy, nginx): il proxy deve passare `X-Forwarded-Proto`, così il cookie di sessione diventa sicuro. Imposta `JG_URL` con l'indirizzo pubblico: serve ai link nelle email e al calendario. Se il proxy arriva da un indirizzo pubblico aggiungi `JG_PROXY=on`, altrimenti il limite ai tentativi di accesso vede tutti con lo stesso indirizzo.
- Google (Drive, Gmail, Calendar) chiede un client OAuth tuo: le istruzioni sono in Impostazioni, Integrazioni.
- Outlook (Outlook.com e Microsoft 365) chiede un'app registrata in Microsoft Entra, gratuita: le istruzioni sono nello stesso posto.
- La PEC si collega con indirizzo e password, in Impostazioni, Collegamenti: Aruba e Legalmail sono già pronti, per gli altri gestori servono i due server scritti nell'email di attivazione.

### Aggiornare

```bash
git pull && docker compose up -d --build
```

I dati stanno nel volume `jazzgrant-dati` e non si toccano. Per una copia: `docker compose cp jazzgrant:/app/dati ./copia-dati`.

### Sviluppo

Serve Node 22.13 o più recente.

```bash
npm install
npm run dev        # http://localhost:5190, senza login (JG_AUTH=on nel .env per provarlo)
npm test           # comprende il controllo delle traduzioni
```

## Lingue

Il codice si scrive in italiano, senza funzioni di traduzione: durante la build `lingue/testi.mjs` trova i testi e li sostituisce con quelli di `lingue/<lingua>.json` (en, fr, es, pt, de). Un testo nuovo senza traduzione fa fallire `npm test`, con l'elenco. Le email, i messaggi di Jazz e i testi che l'AI scrive da sola seguono la lingua scelta dall'amministratore. Per aggiungere una lingua: un file `lingue/<codice>.json` e una riga in `app/src/lingua.js` e `server/lingua.mjs`.

## Fonti dei bandi

EU Funding & Tenders Portal, Guida al programma Erasmus+ e agenzie nazionali, open data Incentivi Italia (CC BY 4.0), portali delle regioni e delle fondazioni. L'elenco completo con le licenze è nell'app, in Impostazioni, Fonti e licenze. La fonte ufficiale vince sempre: ogni bando la linka.

## Dati e privacy

Tutto sta nella tua installazione: database SQLite e documenti in `dati/` (nel volume Docker). Le chiavi restano sul server e non si rileggono dall'interfaccia. Nessuna email, candidatura o messaggio parte senza il clic di una persona; l'unica eccezione è la risposta automatica, spenta finché qualcuno non la accende.

## Contribuire

Vedi [CONTRIBUTING.md](CONTRIBUTING.md). Per segnalare un problema di sicurezza: [SECURITY.md](SECURITY.md).

## Licenza

[MIT](LICENSE).

JazzGrant è un progetto indipendente: non è affiliato con la Commissione europea né con le Agenzie nazionali Erasmus+, e non è approvato da loro. Le stelle nella copertina sono solo un richiamo grafico.
