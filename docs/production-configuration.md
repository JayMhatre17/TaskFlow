# Production configuration

This document describes the configuration boundary for TaskFlow production deployments. Do not put real credentials in source files, Docker build arguments, or this document. Supply secrets through the hosting provider's secret environment configuration.

## Web build

`Dockerfile.web` requires the build argument `TASKFLOW_API_ORIGIN`. It is consumed by the Next.js server rewrite for `/api/:path*`; it is not a `NEXT_PUBLIC_*` variable and is not sent to browser code. For a Docker Compose build, the production Compose file uses the private `api` service address. For a hosted Next.js deployment, set the Render API origin in the Next.js build environment. Keep frontend API paths same-origin (`/api/...`).

Local development continues to use `NEXT_PUBLIC_API_URL` and the existing `docker-compose.dev.yml` workflow.

## API runtime

Production API startup requires:

- `NODE_ENV=production`
- `WEB_ORIGIN`: the HTTPS origin of the public TaskFlow web application, with no path.
- `DATABASE_URL`: the API runtime PostgreSQL connection.
- `TASKFLOW_STORAGE_PROVIDER`: explicitly choose `r2` or `tigris` for Render, or `local` only when the API host provides a durable filesystem.
- `TASKFLOW_STORAGE_DIR`: an explicitly mounted durable directory while the local image-storage adapter is in use.
- `PORT`: use the assigned platform port when provided; the API defaults to 4000 for Docker Compose.

The API validates production configuration before it mounts routes. Missing or invalid required settings fail startup without displaying their values. CORS allows only the configured web origin and credentials. The session cookie remains `HttpOnly`, `Secure` in production, `SameSite=Lax`, path `/`, and expires after seven days.

### First Master Admin bootstrap

Before opening an empty TaskFlow deployment to its operator, configure the server-only API environment variable `TASKFLOW_INITIAL_SETUP_SECRET`. It is optional at API startup so already-initialized deployments continue running, but the initial setup endpoint rejects every request when it is missing. If configured, it must contain at least 32 UTF-8 bytes. The setup-status response does not reveal whether this variable is configured.

Generate a cryptographically random value with Node.js:

```sh
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url') + '\n')"
```

For local development, set it only in the API process environment or the API's private local environment configuration. In production, add it to the API host's secret environment settings. Do not put it in a web environment file, source code, Docker build arguments, or any `NEXT_PUBLIC_*` variable. The setup form sends it in a request header; production setup must be performed over HTTPS. Do not log request headers. Clear/unset the secret after the first Master Admin is created. Any User row permanently closes setup, even if this secret remains configured. A failed or lost setup response can be resolved by rechecking setup status and signing in with the account credentials.

`DATABASE_URL_UNPOOLED` is for Prisma migration tooling, not the running API. A production migration job must provide it explicitly and run the reviewed migration workflow against the intended database. Do not give migration credentials to the API runtime unless the platform requires a shared environment group.

The API requires `TASKFLOW_STORAGE_PROVIDER` explicitly in production and accepts `local`, `r2`, or `tigris`; it never silently chooses a production provider. Select R2 or Tigris for a Render deployment because Render Free filesystems are ephemeral and do not support persistent disks. Local storage is appropriate only on a host with a durable filesystem. `TASKFLOW_STORAGE_DIR` applies only to local storage and is required in production when local is selected, but configuring a path alone does not guarantee durability. The `docker-compose.prod.yml` example uses a pre-existing external volume named `taskflow-image-data`; ensure the volume is actually durable and back it up with the database. Development defaults to local storage, and test mode always forces local storage regardless of R2 or Tigris settings.

## Docker Compose production example

`docker-compose.prod.yml` is a self-hosted container example, separate from the existing development Compose configuration. It exposes only the web port, bound to loopback for a host TLS reverse proxy. The API has no published host port. PostgreSQL is external to this file and is reached by the API using `DATABASE_URL`; use a provider-controlled private/TLS connection. The development Compose file and its external `taskflow-db-data` volume are unchanged.

The external image volume must already exist. This audit/implementation does not create it, start containers, inspect databases, or migrate data. The Compose example is not the deployment mechanism for Vercel/Render/Neon.

## Zero-budget hosted target limitations

Free tiers are quota-limited and can change. Check the linked provider limits and billing page before deployment, configure usage alerts/limits where available, and do not assume that ₹0 is guaranteed.

- **Vercel Hobby:** intended for personal, non-commercial usage. It has monthly resource caps; Hobby usage generally pauses when a cap is reached. Function, build, request, and bandwidth allowances are limited. See [Hobby plan limits](https://vercel.com/docs/plans/hobby) and [platform limits](https://vercel.com/docs/limits).
- **Render Free API:** free web services spin down after 15 minutes without inbound traffic and can take about a minute to start again. Their filesystems are ephemeral, free services cannot attach persistent disks, and free instance hours/bandwidth/build usage are capped. Render advises against using free instances for production applications. This means the current local image adapter is not suitable for production attachment persistence on Render Free. See [Render free service limitations](https://render.com/docs/free).
- **Neon Free PostgreSQL:** compute and storage are capped and compute can scale to zero while idle. Expect a cold database wake-up and verify the current included usage, backup/restore window, and overage policy. See [Neon pricing and included usage](https://neon.com/pricing).
- **Cloudflare R2:** the free allowance applies to standard storage and has storage and Class A/B request quotas; usage beyond included limits can incur charges. Egress is currently free. TaskFlow includes an R2 adapter, but no account, bucket, or credentials are configured by this repository change. See [R2 pricing and free tier](https://developers.cloudflare.com/r2/pricing/).

Provider free plans are appropriate only for private, low-availability evaluation with usage monitoring. They do not provide a production availability guarantee. Do not route production attachments to the local adapter on an ephemeral filesystem. The API has no attachment feature flag; select and validate R2 before deploying the API to an ephemeral host.

## Private Cloudflare R2 setup

Create a bucket in Cloudflare R2 and leave public access disabled. Do not enable a custom public domain or the `r2.dev` public development URL. Create an R2 S3 API token with Object Read & Write permissions restricted to this bucket. Store its credentials only in the API host's secret environment configuration.

Select R2 using `TASKFLOW_STORAGE_PROVIDER=r2` and configure these API environment variable names:

- `TASKFLOW_R2_ACCOUNT_ID`
- `TASKFLOW_R2_BUCKET_NAME`
- `TASKFLOW_R2_ACCESS_KEY_ID`
- `TASKFLOW_R2_SECRET_ACCESS_KEY`
- `TASKFLOW_R2_ENDPOINT` (optional; when omitted, the API derives the account endpoint)

`TASKFLOW_STORAGE_DIR` applies only to local storage. The API uses the R2 S3 endpoint for server-to-server object operations. It does not send bucket URLs, signed URLs, or credentials to the frontend. Images continue to be retrieved only through authenticated TaskFlow API routes, which re-check task and project access. These instructions do not create a bucket, token, or provider configuration.

Cloudflare documents that R2 buckets are private by default, supports the AWS JavaScript S3 client with region `auto` and the account endpoint, and recommends bucket-scoped Object Read & Write API tokens: [R2 S3 setup](https://developers.cloudflare.com/r2/get-started/s3/), [bucket creation and privacy](https://developers.cloudflare.com/r2/buckets/create-buckets/), and [public access settings](https://developers.cloudflare.com/r2/buckets/public-buckets/).

## Private Tigris setup

Keep the Tigris bucket private. Create an access key restricted to the production bucket with only the object permissions required by TaskFlow: PutObject, GetObject, HeadObject, and DeleteObject. Configure these API environment variable names in the backend host's secret environment settings:

- `TASKFLOW_STORAGE_PROVIDER` — `tigris`
- `TASKFLOW_TIGRIS_BUCKET_NAME` — the Tigris bucket name
- `TASKFLOW_TIGRIS_ENDPOINT` — the S3 endpoint, for example `https://t3.storage.dev`
- `TASKFLOW_TIGRIS_REGION` — Tigris's S3 region value, `auto`
- `TASKFLOW_TIGRIS_ACCESS_KEY_ID`
- `TASKFLOW_TIGRIS_SECRET_ACCESS_KEY`

Do not put the Tigris credentials in frontend configuration, source files, or logs. TaskFlow uses the AWS S3 SDK server-side; objects remain private and are retrieved through authenticated TaskFlow API endpoints. The API does not expose object URLs or storage keys. Tigris documents the endpoint, `auto` region, AWS SDK compatibility, and virtual-host addressing in its [S3 integration guide](https://www.tigrisdata.com/docs/sdks/s3.md). These instructions do not create or access a Tigris bucket or credentials.

## Proxy and rate limiting

The API does not enable Express `trust proxy`. Do not enable it as a blanket setting. Before deploying behind a proxy, establish the provider's trusted proxy chain and configure Express for only that trusted hop/source, or enforce login abuse controls at a provider edge with a trusted client IP. The current login limiter uses in-memory per-process state, so it is not a shared quota across API replicas or restarts.

With the same-origin web proxy, configure `WEB_ORIGIN` to the browser-visible HTTPS application origin. Verify login/logout and cookie forwarding through the proxy in staging. The API remains the authorization boundary.

## Release checks

Before public launch, verify the API and web build, database migration preflight against the explicit production target, backups and restore, readiness health checks, login/cookie behavior through the proxy, rate limiting from the actual client IP, attachment persistence, and rollback. Database migration status and provider connectivity are not asserted by this document.
