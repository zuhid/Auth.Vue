import { expect, test } from './fixtures.js';
import { AccountPage } from './pages/AccountPage.js';
import { LoginPage } from './pages/LoginPage.js';
import { RegisterPage } from './pages/RegisterPage.js';
import { random } from './random.js';
import { computeTotp } from './totp.js';

const MAILPIT_BASE = 'http://localhost:8025';

// Register, verify email, login, enable 2FA, then clear token to simulate logout.
// Returns { email, password, sharedKey } so the caller can re-login with 2FA.
async function registerEnableAndLogout(page, request) {
  const email = `test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@example.com`;
  const password = 'Secure123!';
  const user = { email, password, firstName: 'Test', lastName: 'User', phone: random.phone() };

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
  expect(registerResponse.ok(), 'Register API call failed').toBeTruthy();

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
  expect(verifyPath, 'Verification email not received in Mailpit').toBeTruthy();
  await page.goto(verifyPath);
  await expect(page.locator('.card')).toContainText('successfully verified');

  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.fill({ email, password });
  await loginPage.login();
  await expect(page).toHaveURL(/\/account\/account\//);

  const accountPage = new AccountPage(page);
  await accountPage.enableAuthenticatorButton.click();
  const sharedKey = await accountPage.getSharedKey();
  const setupCode = computeTotp(sharedKey);
  await accountPage.verificationCodeInput.fill(setupCode);
  await accountPage.verifyAndEnableButton.click();
  await expect(accountPage.twoFactorEnabledMessage).toBeVisible();

  await page.evaluate(() => localStorage.clear());

  return { email, password, sharedKey };
}

test.describe('Navigation and logout', () => {
  test('logout button clears session and redirects to login', async ({ page, request }) => {
    const email = `test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}@example.com`;
    const password = 'Secure123!';
    const user = { email, password, firstName: 'Nav', lastName: 'Test', phone: random.phone() };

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
    await Promise.all([
      page.waitForResponse(r => r.url().toLowerCase().includes('/account/register') && r.request().method() === 'POST'),
      registerPage.register(),
    ]);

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
    expect(verifyPath, 'Verification email not received in Mailpit').toBeTruthy();
    await page.goto(verifyPath);
    await expect(page.locator('.card')).toContainText('successfully verified');

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.fill({ email, password });
    await loginPage.login();
    await expect(page).toHaveURL(/\/account\/account\//);

    // Logout lives in the user dropdown — open it first
    await page.locator('#user-menu-btn').click();
    const logoutButton = page.locator('#logout');
    await expect(logoutButton).toBeVisible();
    await logoutButton.click();

    await expect(page).toHaveURL(/\/account\/login/);
    const token = await page.evaluate(() => localStorage.getItem('token'));
    expect(token).toBeNull();
  });
});

test.describe('2FA Login', () => {
  test('provider selection appears after login when 2FA is enabled', async ({ page, request }) => {
    const { email, password } = await registerEnableAndLogout(page, request);

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.fill({ email, password });

    const [loginResponse] = await Promise.all([
      page.waitForResponse(r => r.url().toLowerCase().includes('/account/login') && r.request().method() === 'POST'),
      loginPage.login(),
    ]);
    expect(loginResponse.ok()).toBeTruthy();
    const loginData = await loginResponse.json();
    expect(loginData.requiresTwoFactor).toBe(true);

    await expect(page.locator('#authenticator_app')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Email' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Text Message' })).toBeVisible();
  });

  test('can complete 2FA login with authenticator app', async ({ page, request }) => {
    const { email, password, sharedKey } = await registerEnableAndLogout(page, request);

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.fill({ email, password });
    await loginPage.login();

    await expect(page.locator('#authenticator_app')).toBeVisible();
    await page.locator('#authenticator_app').click();

    await expect(page.locator('#verification_code')).toBeVisible();

    const loginCode = computeTotp(sharedKey);
    await page.locator('#verification_code').fill(loginCode);

    const [twoFactorResponse] = await Promise.all([
      page.waitForResponse(r => r.url().toLowerCase().includes('/account/logintwofactor') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Verify' }).click(),
    ]);
    expect(twoFactorResponse.ok()).toBeTruthy();
    await expect(page).toHaveURL(/\/account\/account\//);
  });

  test('can complete 2FA login with email code', async ({ page, request }) => {
    const { email, password } = await registerEnableAndLogout(page, request);

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.fill({ email, password });
    await loginPage.login();

    await expect(page.getByRole('button', { name: 'Email' })).toBeVisible();

    const [sendResponse] = await Promise.all([
      page.waitForResponse(r => r.url().toLowerCase().includes('/account/sendtwofactortoken') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Email' }).click(),
    ]);
    expect(sendResponse.ok()).toBeTruthy();

    await expect(page.locator('#verification_code')).toBeVisible();

    // Retrieve code from Mailpit
    let code = null;
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(500);
      const mailRes = await request.get(`${MAILPIT_BASE}/api/v1/search?query=to:${encodeURIComponent(email)}`);
      if (!mailRes.ok()) continue;
      const { messages } = await mailRes.json();
      if (!messages?.length) continue;
      for (const msg of messages) {
        const msgRes = await request.get(`${MAILPIT_BASE}/api/v1/message/${msg.ID}`);
        if (!msgRes.ok()) continue;
        const { Text: body } = await msgRes.json();
        const match = body?.match(/code is: (\d+)/);
        if (match) { code = match[1]; break; }
      }
      if (code) break;
    }
    expect(code, '2FA email code not received in Mailpit').toBeTruthy();

    await page.locator('#verification_code').fill(code);

    const [twoFactorResponse] = await Promise.all([
      page.waitForResponse(r => r.url().toLowerCase().includes('/account/logintwofactor') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Verify' }).click(),
    ]);
    expect(twoFactorResponse.ok()).toBeTruthy();
    await expect(page).toHaveURL(/\/account\/account\//);
  });

  test('can complete 2FA login with phone (text message) code', async ({ page, request }) => {
    const { email, password } = await registerEnableAndLogout(page, request);

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.fill({ email, password });
    await loginPage.login();

    await expect(loginPage.phoneButton).toBeVisible();

    // Clear any existing SMS messages for phone@test.com before requesting a new one
    const phoneEmail = 'phone@test.com';
    const priorSms = await request.get(`${MAILPIT_BASE}/api/v1/search?query=to:${encodeURIComponent(phoneEmail)}`);
    if (priorSms.ok()) {
      const { messages } = await priorSms.json();
      if (messages?.length) {
        await request.delete(`${MAILPIT_BASE}/api/v1/messages`, { data: { IDs: messages.map(m => m.ID) } });
      }
    }

    const [sendResponse] = await Promise.all([
      page.waitForResponse(r => r.url().toLowerCase().includes('/account/sendtwofactortoken') && r.request().method() === 'POST'),
      loginPage.phoneButton.click(),
    ]);
    expect(sendResponse.ok()).toBeTruthy();

    await expect(loginPage.verificationCodeInput).toBeVisible();

    // Retrieve code from Mailpit (SMS routed to phone@test.com)
    let code = null;
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(500);
      const mailRes = await request.get(`${MAILPIT_BASE}/api/v1/search?query=to:${encodeURIComponent(phoneEmail)}`);
      if (!mailRes.ok()) continue;
      const { messages } = await mailRes.json();
      if (!messages?.length) continue;
      const msgRes = await request.get(`${MAILPIT_BASE}/api/v1/message/${messages[0].ID}`);
      if (!msgRes.ok()) continue;
      const { Text: body } = await msgRes.json();
      const match = body?.match(/code is: (\d+)/);
      if (match) { code = match[1]; break; }
    }
    expect(code, '2FA SMS code not received in Mailpit').toBeTruthy();

    await loginPage.verificationCodeInput.fill(code);

    const [twoFactorResponse] = await Promise.all([
      page.waitForResponse(r => r.url().toLowerCase().includes('/account/logintwofactor') && r.request().method() === 'POST'),
      loginPage.verifyButton.click(),
    ]);
    expect(twoFactorResponse.ok()).toBeTruthy();
    await expect(page).toHaveURL(/\/account\/account\//);
  });
});
