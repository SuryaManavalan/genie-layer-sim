# One image for every compose service. Only runtime deps ("dependencies") are installed;
# host-only packages (Agent SDK, console/React, types) are devDependencies.
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=2000
COPY . .
