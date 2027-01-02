FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS dependencies
COPY package.json package-lock.json ./
RUN --mount=type=tmpfs,target=/root/.npm npm ci --no-audit --no-fund --ignore-scripts && \
    mkdir /native && mv node_modules/@anthropic-ai/claude-agent-sdk-linux-$(node -p process.arch) /native/

FROM dependencies AS build
COPY next.config.mjs tsconfig.json proxy.ts ./
COPY app/ app/
COPY components/ components/
COPY lib/ lib/
COPY public/ public/
COPY scripts/catalog.ts scripts/
ARG REVISION
ENV PN_STANDALONE=1 NEXT_DEPLOYMENT_ID=$REVISION
RUN --mount=type=tmpfs,target=/app/.next \
    npm run build && \
    cp -a .next/standalone /output && cp -a .next/static /output/.next/ && \
    ./node_modules/.bin/esbuild scripts/catalog.ts --bundle --platform=node --target=node24 \
        --external:mongodb --outfile=/output/catalog.cjs && \
    test ! -f /output/.env

FROM base AS server
ARG REVISION
LABEL org.opencontainers.image.source="https://github.com/nourmedini1/planet_nostalgia" \
      org.opencontainers.image.revision=$REVISION
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 HOME=/tmp
COPY --from=build /output/ ./
COPY --from=dependencies /native/ ./node_modules/@anthropic-ai/
COPY public/ public/
COPY deploy/runtime.cjs ./
# Keep each image paired with exactly the runtime configuration tested in CI.
COPY compose.yaml compose.azure.yaml /release/
COPY deploy/ /release/deploy/
COPY scripts/compose-check.sh /release/scripts/
USER node
ENTRYPOINT ["node", "--require", "./runtime.cjs"]
CMD ["server.js"]
