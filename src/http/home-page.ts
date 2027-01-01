const REPOSITORY = 'https://github.com/parakramchauhan98/cobalt-springs-member-ingest';

/** No scripts, no framing. Shared by the pages this service renders. */
export const STATIC_PAGE_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";

const ROUTES = [
  ['GET /healthz', 'none', 'The service is running'],
  ['GET /readyz', 'none', 'The database is ready'],
  ['GET /v1/care-managers', 'read', 'Care managers and how many members each can call'],
  ['GET /v1/care-managers/{name}/priority-list', 'read', 'The ranked call list'],
  ['GET /v1/care-managers/{name}/today?asOf=2026-12-28', 'read', 'Today’s 20, for any date'],
  ['GET /v1/members?careManager={name}', 'read', 'Search by care manager'],
  ['POST /v1/members/lookup', 'read', 'Look up a member by ID, sent in the body'],
  ['POST /v1/admin/ingest-runs', 'admin', 'Load an export. Safe to repeat'],
  ['GET /admin', 'admin', 'Status page. Enter the key as the password'],
] as const;

/** Public and static, so anyone can confirm the service is up. It holds no tenant data. */
export const HOME_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cobalt Springs member ingest</title>
<style>
  body { font: 16px/1.55 system-ui, sans-serif; max-width: 56rem; margin: 3rem auto; padding: 0 1rem; color: #1c2127; background: #fff; }
  h1 { font-size: 1.7rem; line-height: 1.2; } h2 { font-size: 1.15rem; margin-top: 2rem; }
  .scroll { overflow-x: auto; } table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: .5rem .9rem .5rem 0; border-bottom: 1px solid #d9dee3; vertical-align: top; }
  code, pre { font: .9em ui-monospace, monospace; } pre { background: #f3f5f7; padding: .9rem; overflow-x: auto; }
  a { color: #0b5cad; }
</style>
</head>
<body>
<h1>Cobalt Springs member ingest</h1>
<p>This service loads member exports, merges duplicates into one golden record per person, and serves each care manager a ranked call list. It is running.</p>
<p><a href="/readyz">Check readiness</a> · <a href="${REPOSITORY}#readme">README</a> · <a href="${REPOSITORY}">Source code</a></p>
<h2>Routes</h2>
<p>Routes that return member data need a key, because that data is treated as patient data even though it is synthetic.</p>
<div class="scroll"><table>
<thead><tr><th>Route</th><th>Key</th><th>Purpose</th></tr></thead>
<tbody>${ROUTES.map(([route, key, purpose]) => `<tr><td><code>${route}</code></td><td>${key}</td><td>${purpose}</td></tr>`).join('')}</tbody>
</table></div>
<h2>Try it</h2>
<pre>curl -H "Authorization: Bearer $KEY" \\
  "https://cobalt-springs-member-ingest-production.up.railway.app/v1/care-managers/ito-m/today?asOf=2026-12-28"</pre>
</body>
</html>`;
