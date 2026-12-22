# Contribuire

Grazie. Le regole sono poche:

1. Apri una issue prima di un cambiamento grande, per non lavorare a vuoto.
2. Codice e commenti in italiano, come il resto. I testi nuovi dell'interfaccia vanno tradotti in `lingue/en.json`, `fr.json`, `es.json`, `pt.json` e `de.json`: `npm test` ti dice quali mancano.
3. `npm test` e `npm run build` devono passare. Ogni azione che scrive nell'interfaccia va protetta per chi ha la sola lettura (`server/interfaccia-permessi.test.mjs` lo controlla).
4. Niente dati veri di organizzazioni o persone, niente chiavi, nei commit e nelle issue.
5. Le fonti dei bandi si leggono con educazione: niente aggiramento di blocchi o captcha, e i testi di chi vieta l'uso con l'AI non vanno all'AI.

Contribuendo accetti che il tuo codice esca con licenza MIT.
