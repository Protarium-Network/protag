FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl fontconfig ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci
COPY . .
# Baked into the pages: rebuild when the address changes
ARG BASE_URL
ENV NEXT_PUBLIC_BASE_URL=$BASE_URL NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate && npm run prod:build \
  && mkdir -p data/cache && mkdir -p data/cache mkdir -p data/cache data/gametdb && chown -R node data .next
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy && exec npx next start"]
