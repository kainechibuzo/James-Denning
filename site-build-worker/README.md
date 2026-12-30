# JD site build and runtime worker

The worker supports two app delivery paths:

- Static HTML/CSS/JavaScript is validated and published by the existing site
  publisher.
- React/Vite projects are built into static output. Next.js, Nuxt, SvelteKit
  and Express projects run in dedicated Node containers managed by this worker.

The browser never installs packages or runs project commands. Runtime projects
use only the pinned framework/dependency contract in
`supabase/functions/_shared/jd-site-build-contract.mjs`; arbitrary packages,
languages, shell scripts and environment secrets are not supported. Builds
have no general network egress.

## Linux host prerequisites

- Linux with Docker Engine and permission to create containers and internal
  bridge networks. The Node runtime is not supported on Windows Docker hosts.
- A persistent writable data directory for runtime metadata and project files.
- A public HTTPS wildcard DNS/TLS name for apps, such as `apps.example.com`
  with `*.apps.example.com` covered by DNS and the certificate.
- A TLS reverse proxy that routes the wildcard app name to this worker. The
  worker matches the requested host to the active runtime and proxies to its
  loopback-published container port.
- A separate TLS reverse proxy/private network for the signed worker API.

No Supabase configuration, DNS, TLS, firewall or production deployment is
performed by this repository code. Until the wildcard runtime domain and
worker are deployed and configured, runtime builds/previews/publishing cannot
be verified end to end.

## Build and run

From the repository root, build the pinned image:

```sh
docker build -f site-build-worker/container/Dockerfile -t jd-site-builder:1 .
```

Run `node site-build-worker/server.mjs` on the Linux host with Docker available.
Set `JD_SITE_BUILD_WORKER_SECRET` to a random secret of at least 32 bytes and
keep the service behind TLS and a private network. The worker binds to
`127.0.0.1:8080` by default; configure `JD_SITE_BUILD_HOST` and `PORT` only
when the host topology requires it. `GET /healthz` is the readiness check.

Configure the same secret and the HTTPS worker URL as the Supabase Edge Function
secrets `JD_SITE_BUILD_WORKER_SECRET` and `JD_SITE_BUILD_WORKER_URL`. Configure
`JD_SITE_RUNTIME_PUBLIC_BASE_URL` to the wildcard HTTPS base (without a path,
query or fragment), and set `JD_SITE_RUNTIME_DATA_DIR` to persistent storage.
`JD_SITE_RUNTIME_MAX_APPS` and `JD_SITE_RUNTIME_MAX_PREVIEWS` control the
published and preview runtime caps.

The worker uses signed build/runtime requests; the signature binds the request
path. It runs each Node app in a separate container on its own Docker
`--internal` network, with CPU, memory and process limits, a read-only root
filesystem, dropped capabilities, and no-new-privileges. This is isolation
hardening, not a guarantee against every container escape or denial of service.
Run a single worker replica: replay protection, capacity tracking and routing
state are local to one process and shared coordination storage is not included.

## Framework runtime behavior and limits

The container image uses Node 24 and only the pinned dependencies listed in
`jd-site-build-contract.mjs`. Each runtime has a 1.5 GiB memory cap, one CPU,
64-process limit, a read-only root with a bounded temporary filesystem, and no
general outbound network access. The worker accepts at most 128 files,
1,000,000 characters total and 120,000 characters per file for a project.

Supported runnable Node profiles are Next.js, Nuxt, SvelteKit with
`@sveltejs/adapter-node`, and Express. Express uses the declared package main
entry, or `server.js`; a custom `start` script is not executed. The worker
builds the selected profile, starts its standard server on port 3000, and
proxies HTTP requests for the app's wildcard hostname. React/Vite produces
static output rather than a persistent app container. Do not include
`.env` files, credentials, private keys, binaries, or assumptions about
installing additional dependencies.

The preview runtime is temporary (30-minute lifetime) and has a cap of two by
default. Preview pages receive an in-memory JDApp mock and a restrictive CSP;
form submissions are simulated and never sent. Published apps receive the
workspace-backed JDApp script when configured; `data-jd-form` and
`data-jd-lead` forms submit through the existing lead endpoint. Node preview
and production runtime behavior requires the wildcard domain and live worker,
so successful source editing alone does not prove that the app runs.

Keep the image's pinned dependencies and lockfile in sync with
`jd-site-build-contract.mjs`. Apply the migration that adds runtime metadata
before deploying the updated `jd-site` Edge Function. Runtime DNS, TLS,
reverse-proxy routing, worker secrets and database migrations require explicit
deployment operations outside this worker.
