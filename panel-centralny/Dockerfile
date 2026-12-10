FROM node:22-bookworm-slim
WORKDIR /app
# Chromium do plików PDF tworzonych przez asystenta (bez pobierania przeglądarki przez npm)
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
ENV CHROMIUM_PATH=/usr/bin/chromium PUPPETEER_SKIP_DOWNLOAD=1
ENV NODE_ENV=production DATA_DIR=/data PORT=3000
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .
VOLUME /data
EXPOSE 3000
CMD ["node", "server.js"]
