# Works server

Fastify REST API for managing job listings. The jobs API is available at
`/api/v1/jobs`.

## Database

The API uses PostgreSQL and Drizzle ORM. Set `DATABASE_URL` before making
database-backed requests, then apply the initial migration:

```powershell
$env:DATABASE_URL = "postgres://user:password@localhost:5432/works"
psql $env:DATABASE_URL -f drizzle\0000_jobs.sql
psql $env:DATABASE_URL -f drizzle\0001_email_ingestion.sql
psql $env:DATABASE_URL -f drizzle\0002_email_ingestion_hardening.sql
psql $env:DATABASE_URL -f drizzle\0003_job_extraction.sql
psql $env:DATABASE_URL -f drizzle\0004_job_review_history.sql
psql $env:DATABASE_URL -f drizzle\0005_job_publication.sql
psql $env:DATABASE_URL -f drizzle\0006_job_tenant_and_review.sql
```

Email ingestion is provider-independent. Set `EMAIL_STORAGE_DIR` to a protected
directory for MIME and attachment files. The default is `storage/emails` under
the server working directory. Configure `EMAIL_MAX_MIME_BYTES` and
`EMAIL_MAX_ATTACHMENT_BYTES` to change the limits.

The current provider adapter is provider-independent webhook/forwarding ready:
configure `EMAIL_INGESTION_WEBHOOK_SECRET` and send `x-email-timestamp` as a Unix
seconds timestamp plus `x-email-signature` as `sha256=<HMAC>` over
`<timestamp>.<JSON request body>`. An external forwarding gateway may call the
same API with the timestamp and signature or be placed behind a signed proxy.

Configure `EMAIL_ALLOWED_MIME_TYPES` as a comma-separated allowlist; the default
is PDF, PNG, JPEG, and GIF. Configure `EMAIL_STORAGE_ENCRYPTION_KEY` as a
64-character hexadecimal AES-256 key to encrypt files at rest. Configure
`EMAIL_MALWARE_SCAN_COMMAND` and optional `EMAIL_MALWARE_SCAN_ARGS` to run a
scanner before storing attachments. The scanner command must return `0` for
clean, `1` for infected, and any other status for failure.

Set `EMAIL_RETENTION_ADMIN_SECRET` and call `POST /api/v1/emails/retention/purge`
with `{ "retentionDays": 365 }` and `x-admin-secret` to enforce a retention
policy. Raw MIME and attachments are deleted only for stored emails older than
the cutoff.

The connection pool is created on first database use and closed when Fastify
shuts down. Requests return `503 DATABASE_NOT_CONFIGURED` if `DATABASE_URL` is
missing.

## Monitoring and acceptance checks

`GET /healthz` reports API liveness and `GET /readyz` reports whether database
configuration is present. `GET /api/v1/monitoring/metrics` and
`GET /api/v1/monitoring/acceptance` require `x-admin-secret` and report
in-process HTTP/component metrics or the documented acceptance thresholds.
Request logs include only method, route, status, duration, and error codes;
email bodies and stored source content are not logged.

## Jobs API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/jobs` | List published, public jobs with filtering, search, and sorting |
| `GET` | `/api/v1/jobs/:id` | Get a published, public job |
| `GET` | `/api/v1/admin/jobs` | Administratively list jobs; requires `x-admin-secret` |
| `GET` | `/api/v1/admin/jobs/:id` | Administratively get a job; requires `x-admin-secret` |
| `POST` | `/api/v1/admin/jobs` | Create a job; requires `x-admin-secret` and `Idempotency-Key` |
| `PATCH` | `/api/v1/admin/jobs/:id` | Update supplied fields; requires `x-admin-secret` |
| `DELETE` | `/api/v1/admin/jobs/:id` | Permanently delete a job; requires `x-admin-secret` |
| `POST` | `/api/v1/admin/jobs/:id/status` | Execute an approved status transition |
| `GET` | `/api/v1/admin/jobs/:id/history` | Read job status and edit history |
| `POST` | `/api/v1/admin/jobs/:id/publish` | Publish an approved job to a selected visibility |
| `POST` | `/api/v1/admin/jobs/:id/unpublish` | Remove a published job and close it |

Jobs have separate public and administrative endpoints:

- `/api/v1/jobs` exposes only published, public jobs and is read-only.
- `/api/v1/admin/jobs` provides the administrative list and CRUD operations.
- Administrative endpoints require `x-admin-secret`; set `JOBS_ADMIN_SECRET`.
Optional `x-admin-role` values are `viewer`, `editor`, `operator`, `approver`,
and `manager`; the legacy default when the header is omitted is `manager`.
Send `x-admin-actor-id` to attribute edits and status changes in history and audit
logs. This header-based model is an MVP; it must be replaced or protected by a
real identity provider before deployment.

Status changes must use `POST /api/v1/admin/jobs/:id/status` with a JSON body
containing `status`. `PATCH /api/v1/admin/jobs/:id` rejects status fields.

Publication uses `POST /api/v1/admin/jobs/:id/publish` with `visibility`,
optional `hideCompanyName`, and `Idempotency-Key`. Only approved or already
published jobs can be published. `POST /api/v1/admin/jobs/:id/unpublish`
requires the same idempotency protection and closes the publication. Public
responses exclude internal notes, source metadata, audience IDs, and distribution
settings. Public direct access to `members` or `targeted` jobs returns `404`.

The jobs list accepts `category`, `subcategory`, `region`, `employmentScope`,
`salaryMin`, `salaryMax`, `experience`, `education`, `dateFrom`, and `dateTo`
filters in addition to status, visibility, search, paging, and sorting.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/v1/emails/sources` | Create an email source |
| `POST` | `/api/v1/emails` | Store an inbound MIME message; requires `Idempotency-Key` |
| `GET` | `/api/v1/emails` | List received emails |
| `GET` | `/api/v1/emails/:id` | Get an email and attachment metadata |
| `GET` | `/api/v1/emails/:id/raw-mime` | Download the original MIME |
| `GET` | `/api/v1/emails/attachments/:id/download` | Download an attachment |
| `POST` | `/api/v1/emails/:id/extract` | Run a provider-independent extraction attempt |
| `GET` | `/api/v1/emails/:id/extractions` | List extraction attempts and retry history |

Successful responses contain `data` and `requestId`; list responses also
contain `meta` with `total`, `limit`, and `offset`. Errors contain `error.code`,
`error.message`, optional `error.fieldErrors`, and `requestId`.

Job creation starts in `new` status. Status updates are restricted to the
transitions in the product specification. Visibility defaults to `members`.
The create idempotency key and response are persisted so a retry returns the
original result; reusing a key for a different request returns `409`.

## Architecture

- `src/routes/api/v1/jobs/` declares endpoints and JSON Schema validation.
- `src/controllers/` handles request validation results and HTTP responses.
- `src/servers/jobs.server.ts` coordinates job operations.
- `src/features/jobs/jobs.write.ts` contains feature-specific database writes.
- `src/services/db/write.service.ts` is the single shared transaction/write
  entry point; database connection setup lives in `database.service.ts`.
- `drizzle/0000_jobs.sql` creates the initial jobs and idempotency tables.

No identity provider or authentication mechanism is configured yet. The jobs
routes are therefore unauthenticated and must not be exposed to untrusted
clients until authentication and role checks are added.

## Section 9 product decisions

The closed MVP decisions are documented in
`docs/section-9-product-decisions.md`. Example API payloads are in
`docs/api-examples.json`. The protected
`GET /api/v1/product-policy/` endpoint requires `x-admin-secret` and returns
the runtime expiry overrides and documented provider, access, consent,
audience, translation, and retention policy.

## Development

```powershell
npm install
npm run build:ts
npm test
```
