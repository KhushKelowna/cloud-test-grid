# syntax=docker/dockerfile:1
# REQ-RUN-001: the Lambda runner image. Build from the repo root after `npm run build:runner`,
# with the suite checked out at the commit in suite.json into ./suite:
#   docker build -f runner/Dockerfile --build-arg PLAYWRIGHT_VERSION=1.66.0 -t cloud-test-grid-runner .
ARG PLAYWRIGHT_VERSION=1.66.0

# aws-lambda-ric compiles a native module, so it is built in its own stage.
FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble AS runtime-deps
RUN apt-get update \
  && apt-get install -y --no-install-recommends g++ make cmake autoconf automake libtool python3 xz-utils \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY runner/package.json runner/package-lock.json ./
# The optional `ca` secret is only for builds behind a TLS-inspecting proxy; CI has none.
RUN --mount=type=secret,id=ca,required=false NODE_EXTRA_CA_CERTS=/run/secrets/ca npm ci --omit=dev

FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble
ENV LAMBDA_TASK_ROOT=/var/task \
    SUITE_DIR=/var/task/suite \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    CI=1
WORKDIR /var/task

# The suite at its pinned commit, with its own dependencies.
COPY suite/package.json suite/package-lock.json suite/
RUN --mount=type=secret,id=ca,required=false cd suite && NODE_EXTRA_CA_CERTS=/run/secrets/ca npm ci --ignore-scripts && npm cache clean --force
COPY suite/ suite/
COPY runner/grid.config.ts suite/grid.config.ts

COPY --from=runtime-deps /build/node_modules node_modules/
COPY runner/package.json package.json
COPY dist/ dist/

# Lambda runs the image as a random non-root user with a read-only /var/task.
RUN chmod -R a+rX /var/task
ENTRYPOINT ["node", "/var/task/node_modules/aws-lambda-ric/index.mjs"]
CMD ["dist/runner/handler.handler"]
