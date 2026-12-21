# Works client

React and Vite client for browsing jobs from the Works API.

## Development

Run the API server on `http://localhost:3000`, then start the client:

```powershell
npm install
npm run dev
```

Vite proxies `/api` requests to the local API server. To use a different API
base URL, set `VITE_API_BASE_URL` (the default is `/api/v1`).

## Jobs API

The jobs list is loaded through `src/api/jobs.ts`, which owns client requests
and response types. The list request uses the API's `limit`, `offset`, `sortBy`,
and `sortOrder` query parameters and retrieves every page (the server allows
up to 100 jobs per request). Components consume the typed job data instead of
making direct server requests.

The jobs page also sends category, region, employment scope, salary, experience,
education, and publication-date filters to the jobs API.

```powershell
npm run build
npm run lint
```
