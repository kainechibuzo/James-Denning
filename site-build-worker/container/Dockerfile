FROM node:24-bookworm-slim

WORKDIR /opt/jd-site-builder
COPY site-build-worker/container/package.json site-build-worker/container/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --fund=false
COPY supabase/functions/_shared/jd-site-build-contract.mjs ./jd-site-build-contract.mjs
COPY site-build-worker/container/build.mjs ./build.mjs
COPY site-build-worker/container/runtime-app.mjs ./runtime-app.mjs
RUN chown -R node:node /opt/jd-site-builder

USER node
ENTRYPOINT ["node", "/opt/jd-site-builder/build.mjs"]
