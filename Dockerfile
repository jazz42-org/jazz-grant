# JazzGrant in produzione: build dell'interfaccia, venv dell'OCR a parte, poi un'immagine con solo ciò che serve.
# Base fissata su bookworm (Python 3.11): server/brain/ocr/requirements.txt è risolto per cp311, linux arm64 e amd64.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY vite.config.js ./
COPY app ./app
COPY server/html-email.mjs ./server/
COPY lingue ./lingue
RUN npm run build

# OCR delle scansioni: solo wheel già compilate (--only-binary), nessun compilatore; i modelli ONNX sono dentro rapidocr.
FROM node:24-bookworm-slim AS ocr
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/*
COPY server/brain/ocr/requirements.txt /tmp/ocr-requirements.txt
RUN python3 -m venv /opt/ocr \
 && /opt/ocr/bin/pip install --no-cache-dir --no-deps --only-binary=:all: -r /tmp/ocr-requirements.txt \
 && /opt/ocr/bin/pip uninstall -y pip

# LibreOffice (senza interfaccia) trasforma i documenti Office in pagine per l'anteprima.
FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=5190 PATH=/opt/ocr/bin:$PATH
RUN apt-get update && apt-get install -y --no-install-recommends python3 libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui fonts-liberation fonts-crosextra-carlito fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY --from=ocr /opt/ocr /opt/ocr
# Prova in fase di build: pacchetti e modelli si caricano su questa architettura, nessun download al primo avvio.
RUN python3 -c "import pymupdf; from rapidocr_onnxruntime import RapidOCR; RapidOCR(); print('ocr ok')"
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY riferimenti ./riferimenti
COPY lingue ./lingue
COPY --from=build /app/app/dist ./app/dist
RUN mkdir -p /app/dati && chown node:node /app/dati
USER node
VOLUME /app/dati
EXPOSE 5190
CMD ["node", "server/index.mjs", "--produzione"]
