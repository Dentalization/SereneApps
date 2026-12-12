# X-Core — Standalone Dental Clinical Imaging Workspace

Pure Rust + React/VTK.js standalone web application for dental radiography and CBCT clinical workflows.

## Architecture

```
XCore/
├── Cargo.toml                 # Pure Rust workspace (4 crates)
├── migrations/                # SQLx PostgreSQL 16 migrations (001–004)
├── crates/
│   ├── xcore-domain/          # Domain models, FDI tooth rules, annotation & RBAC policy
│   ├── xcore-imaging/         # DICOM & Morita parser, zlib VTI converter, mmap MPR slicer, DICOM SR
│   ├── xcore-report/          # Parallel pixel validation, canonical SHA-256 fingerprinting, A4 PDF generator
│   └── xcore-server/          # Axum HTTP/WebSocket API, Argon2/JWT auth, webhook outbox, SPA static server
├── frontend/                  # Standalone React + Vite + VTK.js workspace (dev port :5174)
├── docker-compose.yml         # Local PostgreSQL 16 (port 5433)
└── Dockerfile                 # Multi-stage production single-binary image
```

## Local Development

### 1. Start PostgreSQL 16
```bash
cp .env.example .env
docker compose up -d
```

### 2. Run Rust Backend (`:8080`)
```bash
DATABASE_URL="postgres://xcore:xcore_dev_password@localhost:5433/xcore" cargo run -p xcore-server
```
SQL migrations in `migrations/` run automatically on startup.

### 3. Run Frontend Dev Server (`:5174`)
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

### 4. Run Tests
```bash
DATABASE_URL="postgres://xcore:xcore_dev_password@localhost:5433/xcore" cargo test --workspace
```

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `8080` | HTTP/WebSocket bind port |
| `DATABASE_URL` | — | PostgreSQL 16 connection URI |
| `STORAGE_ROOT` | `./uploads` | Persistent directory for DICOM studies, VTI volumes, renders, and PDFs |
| `JWT_SECRET` | dev fallback | Signing secret for access & short-lived embed JWTs (32+ chars in prod) |
| `ALLOWED_ORIGINS` | `http://localhost:5174` | Comma-separated CORS origins |
| `EMBED_FRAME_ANCESTORS` | `'self'` | Space-separated origins placed in `Content-Security-Policy: frame-ancestors` |
| `FRONTEND_DIST_DIR` | *(unset)* | Optional directory for serving built `frontend/dist` SPA directly from `xcore-server` |
| `VITE_API_BASE_URL` | `http://localhost:8080` | Frontend build/dev API origin (leave empty for same-origin single-binary mode) |
| `VITE_WS_BASE_URL` | `ws://localhost:8080` | Frontend WebSocket origin for `/ws/conversion-status` |

## Iframe Embed Mode

1. Configure `EMBED_FRAME_ANCESTORS` with the trusted host EMR origin (e.g. `'self' https://emr.example.com`).
2. Mint a short-lived embed token (TTL 60–900s) from your backend:
   ```http
   POST /api/v1/auth/embed-token
   Authorization: Bearer <access_token>
   Content-Type: application/json

   {
     "ttl_seconds": 600,
     "external_patient_ref": "EMR-12345",
     "study_id": 42,
     "readonly": true
   }
   ```
3. Load the iframe URL:
   ```
   https://xcore.example.com/?embed=true&embed_token=<jwt>&study_id=42
   ```
   The frontend stores the embed token in `sessionStorage` (isolated from other tabs), strips `embed_token` from the URL via `history.replaceState`, and hides the outer navigation sidebar for frameless rendering.

## Webhooks & HMAC-SHA256 Verification

Register a subscription via `POST /api/v1/webhooks` for any combination of:
- `study.ready`
- `case.updated`
- `report.generated` (includes `external_patient_ref`, `patient_id`, `case_id`, `report_id`, `report_version`, `download_url`, and `sha256_checksum`)

Every delivery includes:
- `X-XCore-Event`: event name
- `X-XCore-Delivery-Id`: unique outbox UUID
- `X-XCore-Signature-256`: `sha256=<hex(HMAC_SHA256(secret_key, raw_body))>`

Verify in Node.js:
```js
import crypto from 'crypto';

const expected = 'sha256=' + crypto.createHmac('sha256', secretKey).update(rawBody).digest('hex');
const valid = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(req.headers['x-xcore-signature-256']));
```

Failed deliveries automatically retry with exponential backoff up to `max_attempts` before transitioning to `dead_letter`.

## Production Docker Build

```bash
docker build -t xcore-standalone:latest .
docker run -p 8080:8080 \
  -e DATABASE_URL="postgres://..." \
  -e JWT_SECRET="..." \
  -e EMBED_FRAME_ANCESTORS="'self' https://emr.example.com" \
  -v xcore_uploads:/data/uploads \
  xcore-standalone:latest
```

## Splitting into a Dedicated Git Repository

`XCore/` has zero external relative imports and can be split cleanly into its own repository at any time:

```bash
git subtree split --prefix=XCore -b xcore-standalone
git push git@github.com:<org>/xcore.git xcore-standalone:main
```
