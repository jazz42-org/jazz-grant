---
name: Jazz
description: Una famiglia di app open source sotto un'etichetta sola. App di lavoro calme e ordinate come Notion; il jazz vive nel blu Notte, nei solchi del vinile e nelle copertine anni '50.
colors:
  blu: "#13284a"
  blu-notte: "#0b1a33"
  blu-tinta: "#e8ecf3"
  blu-filo: "#c6cfdd"
  su-tinta: "#13284a"
  azione: "#13284a"
  su-blu: "#ffffff"
  su-blu-2: "#a9b6cc"
  fuoco-su-blu: "#f0b323"
  senape: "#d9a62e"
  crema: "#f4efe3"
  bianco: "#ffffff"
  carta: "#f7f7f5"
  inchiostro: "#1f1f1d"
  inchiostro-2: "#6b6a66"
  inchiostro-3: "#9b9a97"
  filetto: "#ebebe9"
  filetto-2: "#dcdcd9"
  hover: "#f1f1ef"
  urgente: "#b3261e"
  urgente-fondo: "#fbeceb"
  attenzione: "#9a5b00"
  attenzione-fondo: "#fdf1dc"
  fatto: "#1f7a4d"
  fatto-fondo: "#e6f3ec"
  scuro-bianco: "#0a0f19"
  scuro-carta: "#101826"
  scuro-inchiostro: "#e7eaf0"
  scuro-inchiostro-2: "#a3acbb"
  scuro-filetto: "#212d42"
  scuro-filetto-2: "#2d3b54"
  scuro-tinta: "#1b2b47"
  scuro-su-tinta: "#c9d7ef"
  scuro-azione: "#3a68b0"
typography:
  pagina:
    fontFamily: "Instrument Sans, system-ui, sans-serif"
    fontSize: "2.125rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Instrument Sans, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Instrument Sans, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 500
    lineHeight: 1.35
  body:
    fontFamily: "Instrument Sans, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "tnum"
  body-small:
    fontFamily: "Instrument Sans, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "Instrument Sans, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.4
  catalogo:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.3
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  pill: "999px"
  disco: "50%"
spacing:
  s1: "4px"
  s2: "8px"
  s3: "12px"
  s4: "16px"
  s5: "24px"
  s6: "32px"
  s7: "44px"
  barra: "240px"
  voce: "30px"
  riga: "38px"
  copertina: "150px"
  peek: "380px"
components:
  barra-laterale:
    backgroundColor: "{colors.blu}"
    textColor: "{colors.su-blu}"
    width: "{spacing.barra}"
  voce-barra:
    textColor: "{colors.su-blu}"
    rounded: "{rounded.sm}"
    height: "{spacing.voce}"
    padding: "0 8px"
  voce-barra-attiva:
    backgroundColor: "rgba(255,255,255,.12)"
    textColor: "{colors.su-blu}"
  disco:
    backgroundColor: "{colors.blu-notte}"
    textColor: "{colors.blu}"
    rounded: "{rounded.disco}"
  copertina-pagina:
    backgroundColor: "{colors.blu}"
    height: "{spacing.copertina}"
  primario:
    backgroundColor: "{colors.azione}"
    textColor: "{colors.su-blu}"
    rounded: "{rounded.sm}"
    height: "32px"
    padding: "0 12px"
  fantasma:
    textColor: "{colors.inchiostro-2}"
    rounded: "{rounded.sm}"
    height: "28px"
    padding: "0 8px"
  scheda-vista:
    textColor: "{colors.inchiostro-2}"
    typography: "{typography.label}"
    height: "34px"
  scheda-vista-attiva:
    textColor: "{colors.inchiostro}"
  filtro-pillola:
    backgroundColor: "{colors.blu-tinta}"
    textColor: "{colors.su-tinta}"
    rounded: "{rounded.pill}"
    height: "26px"
    padding: "0 10px"
  proprieta-select:
    backgroundColor: "{colors.blu-tinta}"
    textColor: "{colors.su-tinta}"
    rounded: "{rounded.xs}"
    padding: "0 7px"
  riga:
    backgroundColor: "{colors.bianco}"
    textColor: "{colors.inchiostro}"
    height: "{spacing.riga}"
  riga-selezionata:
    backgroundColor: "{colors.blu-tinta}"
  peek:
    backgroundColor: "{colors.bianco}"
    width: "{spacing.peek}"
  stato-urgente:
    backgroundColor: "{colors.urgente-fondo}"
    textColor: "{colors.urgente}"
    rounded: "{rounded.xs}"
    padding: "1px 8px"
  stato-attenzione:
    backgroundColor: "{colors.attenzione-fondo}"
    textColor: "{colors.attenzione}"
    rounded: "{rounded.xs}"
    padding: "1px 8px"
  stato-fatto:
    backgroundColor: "{colors.fatto-fondo}"
    textColor: "{colors.fatto}"
    rounded: "{rounded.xs}"
    padding: "1px 8px"
---

# Design System: Jazz

Questo file è lo stesso in ogni app della famiglia Jazz (JazzBandoUniversitario, JazzCRM, JazzGrant e le prossime). Si cambia in un posto e si copia negli altri. Le differenze tra app stanno solo nella sezione "Una app, un numero" in fondo.

Versione 2 (2026-12-18): blu Notte al posto del blu Blue Note, texture dei solchi, disco come vero vinile, struttura alla Notion, tema scuro, copertine anni '50.

**Eccezioni di JazzGrant (2026-12-19), prevalgono sul resto del documento:**
- Niente copertina e niente disco in cima alle pagine: la pagina comincia dal titolo. La copertina resta nella pagina di accesso e nella landing.
- Niente interruttore del tema nella barra alta: è un bottone sole/luna in Impostazioni, Tema e preferenze.
- "Fonti e licenze" sta nelle Impostazioni, non nella barra laterale.
- Nessun testo di esempio dentro i campi: etichetta sopra e, se serve, una riga di aiuto sotto.

## Overview

**Creative North Star: "Notte, solchi e copertine"**

Ogni app Jazz è un disco della stessa etichetta, con il suo numero di catalogo: JAZZ 001 è Bando Universitario, JAZZ 002 è CRM, JAZZ 003 è Grant. Cambia il contenuto; cornice, texture e copertine restano riconoscibili.

Sono app di lavoro, calme e ordinate come Notion: barra laterale con le app e le viste salvate, pagina con copertina e titolo grande, schede di vista sopra i dati, dettaglio che si apre di lato. Il jazz sta nella cornice: il blu Notte, i solchi del vinile, il disco e le copertine illustrate anni '50. Sotto i dati, solo bianco pulito.

**Caratteristiche chiave:**
- Barra laterale blu Notte con la texture dei solchi, sempre a sinistra.
- Fondo bianco, testo quasi nero caldo, filetti grigi sottili, come Notion.
- Il disco (vinile nero, etichetta crema, centro blu) come marchio, uguale in ogni app.
- Una copertina illustrata anni '50 per app, in cima alle pagine e nelle landing.
- Tema chiaro di default, tema scuro a scelta.

## Colors

### Primary
- **Blu Notte** (`#13284a`): il blu di un disco jazz di notte, più scuro del Blue Note. Fondo della barra laterale, delle copertine e delle intestazioni; nel tema chiaro anche il colore dell'azione principale.
- **Blu notte profondo** (`#0b1a33`): pressione e hover sul blu, il nero del vinile nel disco.
- **Tinta** (`#e8ecf3`) e **filo** (`#c6cfdd`): riga selezionata, filtri attivi, proprietà di tipo; il testo sopra è blu Notte.
- **Senape** (`#d9a62e`): l'unico accento caldo, solo nelle copertine illustrate e nei segnaposto numerati delle guide. Mai nei controlli.
- **Crema** (`#f4efe3`): l'etichetta al centro del disco e la carta delle copertine.

### Neutral
- **Bianco** (`#ffffff`) e **carta** (`#f7f7f5`): fondo del lavoro e pannelli, con il grigio caldo di Notion.
- **Inchiostro** (`#1f1f1d`), **inchiostro 2** (`#6b6a66`), **inchiostro 3** (`#9b9a97`): testo principale, secondario, icone delle proprietà.
- **Filetto** (`#ebebe9`), **filetto 2** (`#dcdcd9`), **hover** (`#f1f1ef`): righe, bordi, passaggio del mouse.

### Stati
- **Urgente** (`#b3261e` su `#fbeceb`): scadenza entro 7 giorni, errore che blocca, lead perso.
- **Attenzione** (`#9a5b00` su `#fdf1dc`): in ritardo, da controllare, dato mancante.
- **Fatto** (`#1f7a4d` su `#e6f3ec`): vinto, inviato, completato.
- **Fuoco su blu** (`#f0b323`): anello di fuoco sopra le superfici blu.

### Tema scuro
Ogni app e ogni landing ha il tema scuro. **Il default è sempre il chiaro**, non quello del sistema operativo; un interruttore Chiaro/Scuro lo cambia e la scelta resta salvata (`localStorage`, chiave `jazz-tema`, condivisa tra le app sullo stesso dominio).

| Ruolo | Chiaro | Scuro |
|---|---|---|
| Fondo | `#ffffff` | `#0a0f19` |
| Carta | `#f7f7f5` | `#101826` |
| Inchiostro / 2 | `#1f1f1d` / `#6b6a66` | `#e7eaf0` / `#a3acbb` |
| Filetto / 2 | `#ebebe9` / `#dcdcd9` | `#212d42` / `#2d3b54` |
| Cornice (barra, copertina) | `#13284a` | `#13284a` |
| Azione principale | `#13284a` | `#3a68b0` |
| Tinta / testo sopra | `#e8ecf3` / `#13284a` | `#1b2b47` / `#c9d7ef` |
| Urgente | `#b3261e` su `#fbeceb` | `#ff8f86` su `#3b1715` |
| Attenzione | `#9a5b00` su `#fdf1dc` | `#f4bd5f` su `#35260d` |
| Fatto | `#1f7a4d` su `#e6f3ec` | `#74d39e` su `#10301f` |

Nello scuro la cornice resta blu Notte, così si distingue dal fondo quasi nero; i bottoni passano al blu medio perché il Notte su nero non si leggerebbe.

### Named Rules
**La regola del blu solo.** Un solo blu di marchio in tutte le app. Niente secondi accenti, viola, gradienti decorativi. Le proprietà di tipo possono avere tinte tenui diverse (come i select di Notion), mai sature.

**La regola degli stati.** Rosso, ambra e verde dicono uno stato e nient'altro, sempre con la parola accanto.

## Texture: i solchi

La texture del marchio sono i solchi del vinile visti da vicino: cerchi concentrici sottilissimi (1px ogni 4px) con il centro fuori dall'angolo in alto a destra, più una grana leggera di carta stampata. È puro CSS, senza immagini:

```css
--solchi-chiari: repeating-radial-gradient(circle at 105% -10%, rgba(255,255,255,.055) 0 1px, transparent 1px 4px);
--solchi-scuri: repeating-radial-gradient(circle at 105% -10%, rgba(19,40,74,.06) 0 1px, transparent 1px 4px);
--grana: url("data:image/svg+xml,...feTurbulence baseFrequency .85, alpha .09...");
```

- **Piena sul blu:** barra laterale, copertine delle pagine, apertura delle landing, slide, social.
- **Leggera sulla carta:** stati vuoti, schermate di caricamento, pannelli di benvenuto.
- **Appena accennata sul bianco:** solo dietro titoli grandi delle landing.
- **Mai sotto i dati:** tabelle, moduli e testo lungo stanno su bianco pulito.

## Copertine anni '50

Ogni app ha una copertina illustrata nello stile delle copertine jazz di metà Novecento: forme geometriche astratte, silhouette degli oggetti del servizio, mezzitoni di stampa, grana di carta, blu Notte e crema con un solo punto senape. Sono originali, generate con Gemini e scelte dal proprietario; non si imitano copertine vere, non hanno testo.

| Dove | Cosa |
|---|---|
| Copertina della pagina (150px) | ritaglio orizzontale della copertina dell'app, velata di blu al 25% |
| Landing | copertina intera nell'apertura, accanto al titolo |
| Social, slide, README | copertina intera |

Soggetti: famiglia = contrabbasso e tromba; Bando = tocco di laurea, libro, colonna d'ateneo; CRM = schede contatto, telefono, strette di mano; Grant = stelle europee, sigillo, cartella di progetto. I file stanno in `assets/copertine/` di ogni app.

## Typography

**UI:** Instrument Sans (licenza OFL), pesi 400, 500, 600 e 700.
**Catalogo:** IBM Plex Mono (licenza OFL), peso 500, solo per numeri di catalogo, identificativi, codici e date ISO.

Due famiglie, nessuna terza; font ospitati in `assets/fonts/`.

### Hierarchy
- **Pagina** (700, 2.125rem, -0.02em): il titolo della pagina sotto la copertina, uno per schermata.
- **Headline** (700, 1.375rem): il titolo nel dettaglio di lato.
- **Title** (500, 0.9375rem): il titolo di una riga.
- **Body** (400, 0.9375rem, numeri tabellari): celle e campi.
- **Body small** (400, 0.8125rem): testo secondario, intestazioni di colonna, percorso.
- **Label** (500, 0.8125rem): schede di vista, etichette. Mai tutto maiuscolo, mai spaziato.
- **Catalogo** (Plex Mono 500, 0.75rem): `JAZZ 001`, `GIUR-06/A`, `2026-12-16`.

## Layout (struttura alla Notion)

- **Barra laterale (240px), dall'alto:** il cambio di spazio (disco + "Jazz" + freccia), Cerca con `Ctrl K`, In scadenza; gruppo **App** con le tre app e sotto quella aperta le sue **viste salvate**; gruppo **Preferiti**; in fondo Fonti e licenze, Codice su GitHub. Voci da 30px, icone a sinistra, conteggi e numeri di catalogo a destra in inchiostro chiaro.
- **Barra alta (44px):** percorso `Jazz / App / Vista` a sinistra; a destra l'ora dell'ultimo aggiornamento, l'interruttore del tema e le azioni fantasma (Condividi, ···).
- **Pagina:** copertina di 150px, il disco come icona di pagina (72px) a cavallo della copertina, titolo, una riga di descrizione.
- **Sopra i dati:** le schede di vista (Tabella, Schede, Calendario, Mappa) su un filetto, a destra Filtra, Cerca e il bottone primario; sotto, i filtri attivi come pillole leggibili come una frase ("Tipo: Dottorato ×") e "+ Filtro".
- **Dati:** tabella con colonne separate da filetti verticali, intestazioni con l'icona della proprietà; righe da 38px; al passaggio del mouse compare "Apri".
- **Dettaglio:** si apre di lato (380px) senza lasciare la lista, con le proprietà in due colonne (icona + nome, valore) e il bottone principale sotto; "Apri a tutta pagina" in alto.
- **Ctrl K:** una ricerca sola per tutte le app, a gruppi (risultati per app, viste, comandi).
- **Mobile, sotto 900px:** la barra laterale diventa una striscia blu in alto con il disco, il nome dell'app e il menu; la pagina tiene copertina (70px) e titolo; il dettaglio apre a pagina intera.

## Elevation & Depth

Piatto come Notion: filetti e fondi tonali. Ombre solo per ciò che sta sopra il resto: il dettaglio di lato, i menu, Ctrl K, le finestre di dialogo.

## Shapes

Raggi 4px per stati e proprietà, 6px per bottoni e voci, 8px per campi, 12px per finestre e pannelli; pillole per i filtri. Il cerchio è del disco.

## Components

### Il disco
Un vinile visto dall'alto: disco blu notte profondo con due solchi chiari, etichetta crema, centro blu dell'app, foro crema. SVG unico condiviso. È il marchio, l'icona di pagina e il segno del cambio di spazio.

### Pulsanti
- **Primario:** pieno in colore azione, testo bianco, 32px. Uno per vista.
- **Fantasma:** solo testo inchiostro 2, fondo hover al passaggio. È il bottone di default, come in Notion.
- **Fuoco:** anello di 2px a 2px di distanza, istantaneo; giallo fuoco sulle superfici blu.

### Interruttore del tema
Due voci, Chiaro e Scuro, in una pillola nella barra alta (o in alto a destra nelle landing). Chiaro è attivo al primo ingresso.

## Do's and Don'ts

### Do:
- **Do** tenere barra laterale, disco, solchi e cambio app identici in ogni app.
- **Do** dare a ogni app il suo numero di catalogo e la sua copertina.
- **Do** partire sempre dal tema chiaro e offrire lo scuro.
- **Do** tenere i dati su bianco pulito, senza texture sotto.
- **Do** verificare il contrasto in entrambi i temi (bianco su Notte 14:1, bianco su azione scura 5,5:1).

### Don't:
- **Don't** mettere la texture o le copertine sotto tabelle, moduli o testo lungo.
- **Don't** usare il senape nei controlli: è solo delle illustrazioni.
- **Don't** imitare copertine vere o mettere testo nelle copertine.
- **Don't** usare etichette tutte maiuscole o spaziate.
- **Don't** aggiungere un terzo font o un secondo blu di marchio.

## Una app, un numero

| Numero | App | Cosa la distingue (entro le regole sopra) |
|---|---|---|
| JAZZ 001 | JazzBandoUniversitario | Copertina: tocco, libro, colonna. Viste: tabella dei bandi, mappa d'Italia per regione (scala di blu dalla tinta al Notte); urgente solo per scadenze entro 7 giorni; sito statico, senza account. |
| JAZZ 002 | JazzCRM | Copertina: schede contatto, telefono, strette di mano. Righe dense da 34px; stati vinto (fatto), perso (urgente), in ritardo (attenzione); vista a colonne (board) per la pipeline. |
| JAZZ 003 | JazzGrant | Copertina: stelle europee, sigillo, cartella. Bandi europei, scadenze e partner; urgente per scadenze vicine, attenzione per documenti mancanti; vista calendario. |

Una nuova app prende il numero libero successivo (JAZZ 004), una copertina e una riga in questa tabella.
