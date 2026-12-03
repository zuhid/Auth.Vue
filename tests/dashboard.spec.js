import { expect, test } from './fixtures.js';

const API_BASE = 'http://localhost:5101';

async function loginAsAdmin(request) {
  const res = await request.post(`${API_BASE}/account/login`, {
    data: { email: 'admin@example.com', password: 'Password123!' },
    headers: { 'Content-Type': 'application/json' },
  });
  if (res.ok()) {
    const body = await res.json();
    if (body.token) return body.token;
  }
  return null;
}

test.describe('Dashboard — user status pie chart', () => {
  test('Admin sees pie chart with active/inactive counts on dashboard', async ({ page, request }) => {
    const token = await loginAsAdmin(request);
    test.skip(!token, 'Admin password not configured — skipping admin dashboard tests');

    await page.goto('/account/login');
    await page.evaluate((t) => localStorage.setItem('token', t), token);

    const [statsResponse] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname.toLowerCase() === '/user/stats' && r.request().method() === 'GET'),
      page.goto('/dashboard'),
    ]);

    expect(statsResponse.ok()).toBeTruthy();
    const stats = await statsResponse.json();
    expect(typeof stats.active).toBe('number');
    expect(typeof stats.inactive).toBe('number');

    // Pie chart SVG should be visible
    const svg = page.locator('#user_status svg');
    await expect(svg).toBeVisible();

    // At least one pie slice path should be rendered (there is always at least 1 user)
    const paths = svg.locator('path');
    await expect(paths).not.toHaveCount(0);

    // Legend entries should show the correct counts
    const legend = page.locator('#user_status .legend');
    await expect(legend).toContainText(`Active`);
    await expect(legend).toContainText(`Inactive`);
    await expect(legend).toContainText(String(stats.active));
    await expect(legend).toContainText(String(stats.inactive));
  });

  test('Non-admin also sees dashboard (stats call returns 403, chart shows no data)', async ({ page, request }) => {
    const { registerVerifyAndLogin } = await import('./users.spec.js').catch(() => null) ?? {};

    // Log in via the register flow used in other specs
    const MAILPIT_BASE = 'http://localhost:8025';
    const email = `dash_test_${Date.now()}@example.com`;
    const password = 'Secure123!';

    // Register
    const registerRes = await request.post(`${API_BASE}/account/register`, {
      data: { email, password, firstName: 'Dash', lastName: 'Test', phone: '5550001234' },
      headers: { 'Content-Type': 'application/json' },
    });
    expect(registerRes.ok()).toBeTruthy();

    // Poll Mailpit for verification email
    let verifyPath = null;
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(500);
      const mailRes = await request.get(`${MAILPIT_BASE}/api/v1/search?query=to:${encodeURIComponent(email)}`);
      if (!mailRes.ok()) continue;
      const { messages } = await mailRes.json();
      if (!messages?.length) continue;
      const msgRes = await request.get(`${MAILPIT_BASE}/api/v1/message/${messages[0].ID}`);
      if (!msgRes.ok()) continue;
      const { HTML } = await msgRes.json();
      if (!HTML) continue;
      const match = HTML.match(/\/account\/verify-email\/[^"]+/i);
      if (match) { verifyPath = match[0]; break; }
    }
    expect(verifyPath, 'Verification email not received').toBeTruthy();
    await page.goto(verifyPath);
    await expect(page.locator('.card')).toContainText('successfully verified');

    // Login
    const loginRes = await request.post(`${API_BASE}/account/login`, {
      data: { email, password },
      headers: { 'Content-Type': 'application/json' },
    });
    const { token } = await loginRes.json();
    await page.goto('/account/login');
    await page.evaluate((t) => localStorage.setItem('token', t), token);

    // Non-admin navigating to /dashboard — stats returns 403, chart shows "No data"
    const [statsResponse] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname.toLowerCase() === '/user/stats' && r.request().method() === 'GET'),
      page.goto('/dashboard'),
    ]);
    expect(statsResponse.status()).toBe(403);

    await expect(page.locator('#user_status svg text')).toContainText('No data');
  });
});
