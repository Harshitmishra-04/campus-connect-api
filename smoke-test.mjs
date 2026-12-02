// Smoke test for a deployed CampusConnect.
// Usage: node smoke-test.mjs API_URL ML_URL WEB_URL
const [API, ML, WEB] = process.argv.slice(2).map((url) => (
  url ? url.replace(/\/+$/, '') : url
));

if (!API || !ML || !WEB) {
  console.error('Usage: node smoke-test.mjs API_URL ML_URL WEB_URL');
  process.exit(1);
}

const WEB_ORIGIN = new URL(WEB).origin;
const GOOD = { cgpa: 8.2, internships: 2, projects: 4, coding_score: 75 };
let failed = 0;

async function call(url, options = {}) {
  return fetch(url, { signal: AbortSignal.timeout(90_000), ...options });
}

async function check(name, run) {
  const start = performance.now();
  try {
    const detail = await run();
    const elapsed = Math.round(performance.now() - start);
    console.log(`PASS ${name.padEnd(44)} ${String(elapsed).padStart(6)} ms ${detail || ''}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${name.padEnd(44)} ${error.message}`);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

console.log('Waking up the services (free hosting can need up to a minute)...\n');

await check('All three URLs use https', async () => {
  for (const url of [API, ML, WEB]) {
    const { protocol, hostname } = new URL(url);
    expect(protocol === 'https:' || hostname === 'localhost', `${url} is not https`);
  }
});

await check('API: /healthz is up', async () => {
  const response = await call(`${API}/healthz`);
  expect(response.status === 200, `status ${response.status}`);
});

await check('API: /health can reach the database', async () => {
  const response = await call(`${API}/health`);
  expect(response.status === 200, `status ${response.status} (check DATABASE_URL)`);
});

await check('API: GET /events returns JSON', async () => {
  const response = await call(`${API}/events`);
  expect(response.status === 200, `status ${response.status}`);
  await response.json();
});

await check('API: CORS allows your website', async () => {
  const response = await call(`${API}/healthz`, { headers: { Origin: WEB_ORIGIN } });
  const allowedOrigin = response.headers.get('access-control-allow-origin');
  expect(allowedOrigin === WEB_ORIGIN, `allow-origin is ${allowedOrigin} (check CORS_ORIGIN)`);
});

await check('API: CORS blocks other websites', async () => {
  const response = await call(`${API}/healthz`, {
    headers: { Origin: 'https://evil.example' },
  });
  expect(
    response.headers.get('access-control-allow-origin') === null,
    'an unconfigured website is allowed (check CORS_ORIGIN)'
  );
});

await check('ML: /health is up', async () => {
  const response = await call(`${ML}/health`);
  expect(response.status === 200, `status ${response.status}`);
  const body = await response.json();
  return `model ${body.model_version}`;
});

await check('ML: CORS allows your website', async () => {
  const response = await call(`${ML}/health`, { headers: { Origin: WEB_ORIGIN } });
  const allowedOrigin = response.headers.get('access-control-allow-origin');
  expect(allowedOrigin === WEB_ORIGIN, `allow-origin is ${allowedOrigin} (check CORS_ORIGINS)`);
});

await check('ML: /predict returns a probability', async () => {
  const response = await call(`${ML}/predict`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(GOOD),
  });
  expect(response.status === 200, `status ${response.status}`);
  const body = await response.json();
  expect(
    body.placed_probability >= 0 && body.placed_probability <= 1,
    'probability is not between 0 and 1'
  );
  return `probability ${body.placed_probability}`;
});

await check('ML: bad input is rejected with 422', async () => {
  const response = await call(`${ML}/predict`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...GOOD, cgpa: 15 }),
  });
  expect(response.status === 422, `status ${response.status}`);
});

await check('Website: home page loads', async () => {
  const response = await call(WEB);
  expect(response.status === 200, `status ${response.status}`);
  expect((await response.text()).includes('id="root"'), 'no React root element found');
});

await check('Website: refreshing a deep link works', async () => {
  const response = await call(`${WEB}/events`);
  expect(response.status === 200, `status ${response.status} (check the SPA rewrite rule)`);
});

console.log(failed === 0 ? '\nAll checks passed. Your app is live.' : `\n${failed} check(s) failed.`);
process.exitCode = failed === 0 ? 0 : 1;
