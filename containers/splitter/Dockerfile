# Splits a PDF into one PDF per page, for uploads too large to split in the Worker's 128 MB.
# Uses pdf-lib, the same library the Worker uses, so page files are the same either way.
# Pinned by digest so a rebuild gets the same image; Dependabot bumps it.
FROM public.ecr.aws/docker/library/node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
WORKDIR /app
COPY package.json package-lock.json server.mjs ./
RUN npm ci --omit=dev --no-audit --no-fund
# The node image's unprivileged user. The server only reads /app and listens on 8080.
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
