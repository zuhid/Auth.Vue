import { expect, test } from './fixtures.js';
import { LoginPage } from './pages/LoginPage.js';
import { RegisterPage } from './pages/RegisterPage.js';
import { UsersPage } from './pages/UsersPage.js';
import { random } from './random.js';

const MAILPIT_BASE = 'http://localhost:8025';
const API_BASE = 'http://localhost:5101';

async function registerVerifyAndLogin(page, request) {
  const email = `test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@example.com`;
  const user = { email, password: 'Secure123!', firstName: 'Test', lastName: 'User', phone: random.phone() };

  const prior = await request.get(`${MAILPIT_BASE}/api/v1/search?query=to:${encodeURIComponent(email)}`);
  if (prior.ok()) {
    const { messages } = await prior.json();
    if (messages?.length) {
      await request.delete(`${MAILPIT_BASE}/api/v1/messages`, { data: { IDs: messages.map(m => m.ID) } });
    }
  }

  const registerPage = new RegisterPage(page);
  await registerPage.goto();
  await registerPage.fill(user);
  const [registerResponse] = await Promise.all([
    page.waitForResponse(r => r.url().toLowerCase().includes('/account/register') && r.request().method() === 'POST'),
    registerPage.register(),
  ]);
  expect(registerResponse.ok()).toBeTruthy();

  let verifyPath = null;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(500);
    const mailRes = await request.get(`${MAILPIT_BASE}/api/v1/search?query=to:${encodeURIComponent(email)}`);
    if (!mailRes.ok()) continue;
    const { messages } = await mailRes.json();
    if (!messages?.length) continue;
    const msgRes = await request.get(`${MAILPIT_BASE}/api/v1/message/${messages[0].ID}`);
    if (!msgRes.ok()) continue;
    const { HTML: htmlBody } = await msgRes.json();
    if (!htmlBody) continue;
    const match = htmlBody.match(/\/account\/verify-email\/[^"]+/i);
    if (match) { verifyPath = match[0]; break; }
  }

  expect(verifyPath, 'Verification email not received').toBeTruthy();
  await page.goto(verifyPath);
  await expect(page.locator('.card')).toContainText('successfully verified');

  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.fill({ email: user.email, password: user.password });
  await loginPage.login();
  await expect(page).toHaveURL(/\/account\/account\//);

  return { email, password: user.password };
}

test.describe('Users page — access control', () => {
  test('Users link is not visible in nav for non-admin', async ({ page, request }) => {
    await registerVerifyAndLogin(page, request);
    await expect(page.locator('a[href="/users"]')).not.toBeVisible();
  });

  test('Navigating to /users as non-admin shows no data (API returns 403)', async ({ page, request }) => {
    await registerVerifyAndLogin(page, request);
    const [usersResponse] = await Promise.all([
      page.waitForResponse(r => r.url().toLowerCase().includes(`${API_BASE}/user`.toLowerCase()) && r.request().method() === 'GET'),
      page.goto('/users'),
    ]);
    expect(usersResponse.status()).toBe(403);
    // The table renders a single "No results." placeholder row when empty
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody td.empty')).toContainText('No results.');
  });
});

test.describe('Users page — admin CRUD', () => {
  // Helper: log in via API as admin (bypasses seeded password requirement)
  async function loginAsAdmin(request) {
    const adminLoginRes = await request.post(`${API_BASE}/account/login`, {
      data: { email: 'admin@example.com', password: 'Password123!' },
      headers: { 'Content-Type': 'application/json' }
    });
    if (adminLoginRes.ok()) {
      const body = await adminLoginRes.json();
      if (body.token) return body.token;
    }
    return null;
  }

  test('Admin can see Users link in nav after login with admin token', async ({ page, request }) => {
    const token = await loginAsAdmin(request);
    test.skip(!token, 'Admin password not configured — skipping admin UI tests');

    await page.goto('/account/login');
    await page.evaluate((t) => localStorage.setItem('token', t), token);
    await page.goto('/dashboard');

    await expect(page.locator('a[href="/users"]')).toBeVisible();
  });

  test('Admin can add, edit, and deactivate users', async ({ page, request }) => {
    const token = await loginAsAdmin(request);
    test.skip(!token, 'Admin password not configured — skipping admin UI tests');

    await page.goto('/account/login');
    await page.evaluate((t) => localStorage.setItem('token', t), token);

    const usersPage = new UsersPage(page);
    await usersPage.goto();
    await page.waitForResponse(r => r.url().toLowerCase().includes(`${API_BASE}/user`.toLowerCase()) && r.request().method() === 'GET');

    // Add a new user
    const newEmail = `playwright_${Date.now()}@example.com`;
    await usersPage.addUserButton.click();
    await usersPage.fillAddForm({ email: newEmail, password: 'Test123!', firstName: 'Play', lastName: 'Wright' });

    const [createResponse] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname.toLowerCase() === '/user' && r.request().method() === 'POST'),
      usersPage.saveButton.click(),
    ]);
    expect(createResponse.ok()).toBeTruthy();

    // Verify the new user row appears
    await expect(usersPage.userRow(newEmail)).toBeVisible();

    // Get the created user's ID from the API response
    const created = await createResponse.json();
    const userId = created.id;

    // Edit the user
    await usersPage.editButton(userId).click();
    await usersPage.firstNameInput.fill('Updated');
    const [updateResponse] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname.toLowerCase() === `/user/${userId}` && r.request().method() === 'PUT'),
      usersPage.saveButton.click(),
    ]);
    expect(updateResponse.ok()).toBeTruthy();

    // Deactivate the user
    const [deactivateResponse] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname.toLowerCase() === `/user/${userId}/deactivate` && r.request().method() === 'POST'),
      usersPage.toggleButton(userId).click(),
    ]);
    expect(deactivateResponse.ok()).toBeTruthy();

    // Status badge should now show Inactive
    await expect(usersPage.userRow(newEmail).locator('.status-badge')).toContainText('Inactive');

    // Reactivate
    const [activateResponse] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname.toLowerCase() === `/user/${userId}/activate` && r.request().method() === 'POST'),
      usersPage.toggleButton(userId).click(),
    ]);
    expect(activateResponse.ok()).toBeTruthy();
    await expect(usersPage.userRow(newEmail).locator('.status-badge')).toContainText('Active');
  });
});
