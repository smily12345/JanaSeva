# Janaseva grievance API

Standalone Express API for the supplied workspace. No frontend files were present when this backend was created, so its HTTP contract is documented below for integration.

## Requirements and setup

- Node.js 20 or newer
- No database server required; SQLite is stored locally in `prisma/dev.db` by default.

```powershell
cd backend
Copy-Item .env.example .env
# Set DATABASE_URL and a random JWT_SECRET in .env
npm install
npx prisma generate
npx prisma db push
npm run db:seed
npm run dev
```

The schema is managed with `npx prisma db push`; PostgreSQL migrations are not used. The seed only creates department/category examples and baseline SLA configurations; it creates no users or sample citizen grievances.

The default server listens on `http://localhost:4000`; health check is `GET /health`. This is a liveness check and does not verify database connectivity. Configure `CORS_ORIGINS` as a comma-separated list of exact frontend origins. Public registration always creates Citizen accounts. Administrators provision staff through `POST /api/users` with `role` set to `DEPARTMENT_OFFICER` or `ADMINISTRATOR`; officer provisioning requires `departmentId`. No public endpoint can self-assign a privileged role. `GET /api/users` is administrator-only.

For a fresh database, set `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` (10+ characters), and `BOOTSTRAP_ADMIN_NAME` in the private `.env`, then run `npm run db:bootstrap-admin` once. The command refuses to create another bootstrap account after an administrator exists. Remove these bootstrap variables after use.

## Authentication and response shape

Send `Authorization: Bearer <token>` on protected routes. Responses use `{ "success": true, "data": ... }`; errors use `{ "success": false, "error": { "message": ..., "details": [...] } }`. List endpoints provide `data.items` and pagination metadata. Logout is stateless: `POST /api/auth/logout` acknowledges the request but does not revoke the JWT. Clients must discard it; a copied token remains usable until expiry or account deactivation. Server-side revocation would require a token-version or denylist feature, which is not currently implemented.

## API overview

| Method and path | Access | Purpose |
|---|---|---|
| `POST /api/auth/register` | Public | Create citizen (`email`, `password`, `fullName`, optional `phone`) |
| `POST /api/auth/login` | Public | Login; returns bearer token and user |
| `POST /api/auth/logout` | Any signed in | Stateless logout acknowledgement |
| `POST /api/transcription` | Citizen (JWT required) | Transcribe multipart `audio` recording; optional `language` is `auto`, `en`, `te`, or `hi` |
| `GET /api/users`, `POST /api/users` | Admin | List/provision administrator or department officer accounts |
| `GET /api/auth/me`, `PATCH /api/auth/me` | Any signed in | Read/update own profile |
| `POST /api/grievances` | Citizen | Submit title, description, categoryId, location |
| `POST /api/grievances/:id/attachments` | Owner/assigned officer/Admin | Upload multipart field `files` (up to 8 PDF/JPEG/PNG files) |
| `GET /api/grievances/:id/attachments/:attachmentId` | Owner/assigned officer/Admin | Download a protected attachment |
| `GET /api/grievances` | Signed in | Citizen sees own records; staff can filter with `status`, `categoryId`, `departmentId`, `search`, `page`, `limit`, and sort with `sortBy`/`sortOrder` |
| `GET /api/grievances/:id` | Signed in | Read accessible grievance and history |
| `GET /api/grievances/track/:trackingId` | Citizen/Admin | Minimal tracking details; requires login |
| `PATCH /api/grievances/:id` | Assigned officer/Admin | Change status/priority; accepts optional `resolutionNote` |
| `DELETE /api/grievances/:id` | Admin | Soft archive, retains history |
| `POST /api/grievances/:id/classify` | Officer/Admin | Save configured provider classification suggestion |
| `POST /api/grievances/:id/detect-duplicates` | Officer/Admin | Compare and persist possible duplicate suggestions |
| `GET /api/grievances/:id/analysis` | Officer/Admin | Read AI suggestions |
| `POST /api/ai/classify` | Officer/Admin | Classify supplied `{text}` through configured provider |
| `POST /api/ai/detect-duplicates` | Officer/Admin | Similarity suggestions for supplied description |
| `GET /api/ai/analysis/:grievanceId` | Officer/Admin | Read saved AI suggestions |
| `GET /api/assignments` | Officer/Admin | Read assignment history (officers see own assignments) |
| `POST /api/assignments`, `PATCH /api/assignments/:id` | Admin | Create/reassign; each change is an appended assignment record |
| `GET /api/departments`, `GET /api/departments/:id` | Signed in | List department routing information |
| `POST /api/departments` | Admin | Create a department |
| `PATCH /api/departments/:id`, `DELETE /api/departments/:id` | Admin | Update a department or deactivate it without deleting related data |
| `GET /api/categories`, `GET /api/categories/:id` | Signed in | List or read active grievance categories |
| `POST /api/categories`, `PATCH /api/categories/:id`, `DELETE /api/categories/:id` | Admin | Create, update, or deactivate a category |
| `GET /api/audit-logs` | Admin | Read paginated audit events; supports action/entity/actor/grievance filters |
| `GET /api/dashboard/overview`, `/departments`, `/categories`, `/trends` | Admin | Database-derived statistics; overview includes status and people/department counts |
| `POST /api/feedback` | Citizen | Rate own resolved grievance from 1 to 5 |
| `GET /api/feedback/:grievanceId` | Owner/Admin/Officer | Read feedback; citizen data access is scoped |
| `GET /api/sla`, `GET /api/sla/overdue` | Signed in / Officer/Admin | Read policies and overdue records |
| `POST /api/sla` | Admin | Configure an SLA priority target in hours |

Attachments are stored locally under `UPLOAD_DIR` with random storage names. The upload path allows PDF/JPEG/PNG only, limits file size, and checks file signatures as well as declared MIME type. Keep `UPLOAD_DIR` outside the web root and use encrypted object storage plus malware scanning for a multi-instance production deployment.

## AI and routing

`AI_CLASSIFIER_URL` may point to a trusted model service. It receives JSON `{ "text": "..." }` and should return `{ "category": "...", "department": "...", "keywords": [], "priority": "LOW|MEDIUM|HIGH|CRITICAL", "rationale": "...", "confidence": 0.0 }`. This API stores provider output as a suggestion; it does not change the citizen's description, reject a grievance, or resolve it. With no URL configured, classification says that no prediction was generated. Similarity currently uses transparent token Jaccard overlap over at most 500 recent records and presents candidates only; it is not a semantic model and has no claimed accuracy. Dataset ingestion is not enabled; no dataset/license has been asserted.

Categories can be associated with departments to drive deterministic routing. Seed entries are examples for local demonstration and should be replaced with the jurisdiction's verified department taxonomy. SLA values are configurable; a missing policy means no due date is set.

## Security and operational notes

Passwords use bcrypt cost 12. JWT_SECRET must be a random secret of 32+ characters and must not be committed. Prisma parameterizes database access. Requests are JSON limited to 1 MB, rate limited, validated with Zod, and protected with Helmet and exact-origin CORS. Citizen access is restricted to owned records; tracking still requires login. User deletion is soft and historical references use nullable/retained relations. Configure TLS, backups, log retention, secrets management, and upload scanning before production deployment.

## Tests

Run `npm test` for the local test suite. Database operations use the SQLite file configured by `DATABASE_URL`. Existing PostgreSQL data is not copied automatically; export it separately and import it into a compatible SQLite schema before switching any deployment that needs to retain that data.
# Teammate AI and duplicate integration

The backend uses a local Naive Bayes classifier trained from the teammate AI Complaint ZIP's 400-row synthetic starter dataset. The dataset and generated model/report are in `ai/`; regenerate them with `npm run ai:train`. The held-out synthetic metrics are recorded in `ai/evaluation_report.json` (department accuracy 82.5%; subcategory accuracy 43.75%). These figures are only a development baseline and are not evidence of real-world accuracy. Suggestions include a confidence and review flag. A transparent, separately identified rule set flags configured urgency terms.

Voice recordings are transcribed by the OpenAI Audio Transcriptions API from the protected `POST /api/transcription` endpoint. Set `OPENAI_API_KEY` in the backend `.env`; optional settings are `OPENAI_TRANSCRIPTION_MODEL` (defaults to `gpt-transcribe`), `OPENAI_TRANSCRIPTION_TIMEOUT_MS` (defaults to 60000), and `MAX_TRANSCRIPTION_BYTES` (defaults to 20 MiB). Audio is held in memory for the request and is not written to the SQLite database or upload directory. The browser only uploads a recording after the citizen explicitly chooses Transcribe. Without an API key, the endpoint returns HTTP 503 with a configuration message and does not return a fabricated transcript. Auto detection is the default; English, Telugu, and Hindi language hints are supported.

Transcription errors include a safe `error.code`: invalid audio/request (400), invalid API key or project access (502), usage/rate limit (429), provider outage (503), or timeout (504). Backend diagnostics record only upstream HTTP status and sanitized provider code/type; they never log credentials, audio, or transcript text.

When `AI_CLASSIFIER_URL` is unset, grievance classification uses this local model. Set `AI_CLASSIFIER_URL` only to a trusted service implementing the documented JSON response contract in `src/services/ai.js`; optionally set `AI_CLASSIFIER_API_KEY`. Duplicate suggestions compare text tokens and can boost an exact location/category match within seven days. They never merge or delete grievances.

## Frontend integration

The companion React app lives in `../frontend`. Copy `.env.example` to `.env`, keep `VITE_USE_MOCKS=false`, and set `VITE_API_BASE_URL=http://localhost:4000`. The frontend includes citizen registration/login and attaches its session bearer token to protected routes. Run it with `npm install` and `npm run dev`. Backend users must be provisioned as officers or administrators by an administrator; registration creates citizen users only.
