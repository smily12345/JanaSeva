# Janaseva frontend

React/Vite frontend connected to the existing Express API.

## Start

1. Install Node.js 18+.
2. Run `npm install` in this folder.
3. Copy `.env.example` to `.env` and keep `VITE_USE_MOCKS=false`.
4. Run `npm run dev`; the default API URL is `http://localhost:4000`.

The citizen registration and sign-in page uses `/api/auth/register` and `/api/auth/login`. The JWT is kept in `sessionStorage` and attached as a bearer token. Registration creates citizen accounts only. Officer/admin users must be provisioned by an administrator.

After citizen sign-in, `/citizen/dashboard` shows the signed-in profile and grievances returned by the authenticated, citizen-scoped `GET /api/grievances` API. Dashboard status counts are computed from all API pages; complaint details link to the owner-protected tracking route.

## Connected backend paths

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register`, `/api/auth/login` | Citizen registration and login |
| GET | `/api/auth/me`, POST | Session check and logout |
| GET | `/api/categories` | Live submission categories |
| POST | `/api/grievances` | Create a grievance; response includes potential duplicate tracking IDs and scores |
| GET | `/api/grievances/track/:trackingId` | Owner tracking summary |
| GET | `/api/grievances`, `/api/grievances/:id` | Authenticated list and detail |
| POST | `/api/grievances/:id/classify` | Officer/admin local AI analysis |
| POST | `/api/grievances/:id/detect-duplicates` | Officer/admin duplicate suggestions |
| PATCH | `/api/grievances/:id` | Officer/admin status and priority changes |
| GET | `/api/departments`, `/api/dashboard/overview`, `/api/dashboard/departments`, `/api/dashboard/trends`, `/api/sla` | Departments and administrator dashboard data |
| POST | `/api/assignments` | Administrator reassignment |

The map currently has no points because the backend grievance model does not store latitude/longitude. Voice recording transcription is not available: none of the supplied archives includes a usable speech model or the backend exposes a transcription API. The voice screen reports that limitation and requires text entry instead of presenting a fabricated transcript. The backend attachment API accepts JPEG, PNG, and PDF; the current submit UI supports JPEG and PNG images.

`npm run build` compiles the production bundle. The source retains the original visual layout and clearly displays unavailable data instead of demo KPIs in live mode.
