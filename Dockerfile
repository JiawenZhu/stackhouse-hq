# Multi-stage Node 24 Cloud Run container for `stackhouse-hq-api`
FROM node:24-slim AS builder
WORKDIR /app
ENV npm_config_onnxruntime_node_install_cuda=skip
COPY .npmrc package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY scripts ./scripts
COPY shared ./shared
COPY server ./server
RUN node scripts/build-server.mjs

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    npm_config_onnxruntime_node_install_cuda=skip \
    SWARM_DEMO=1 \
    SWARM_HOME=/tmp/swarm-home \
    FIREBASE_PROJECT_ID=stackhouse-hybrid-2026 \
    ENABLE_FIRESTORE_SYNC=1

COPY .npmrc package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=builder /app/dist-server ./dist-server
COPY building.config.example.json ./building.config.example.json

EXPOSE 8080
CMD ["node", "dist-server/index.js", "--demo"]
