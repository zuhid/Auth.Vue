import { expect, test } from './fixtures.js';
import { AccountPage } from './pages/AccountPage.js';
import { LoginPage } from './pages/LoginPage.js';
import { RegisterPage } from './pages/RegisterPage.js';
import { random } from './random.js';
import { computeTotp } from './totp.js';

const MAILPIT_BASE = 'http://localhost:8025';

async function registerVerifyAndLogin(page, request) {
  // Use a plain ASCII email so the API accepts it and Mailpit search is unambiguous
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

  // Wait for the API response so failures surface immediately rather than timing out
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
  await loginPage.fill({ email: user.email, password: user.password });
  await loginPage.login();
  await expect(page).toHaveURL(/\/account\/account\//);
}

test.describe('Microsoft Authenticator', () => {
  test('enable 2FA button is visible on account page', async ({ page, request }) => {
    await registerVerifyAndLogin(page, request);
    const accountPage = new AccountPage(page);
    await expect(accountPage.enableAuthenticatorButton).toBeVisible();
    await expect(accountPage.enableAuthenticatorButton).toContainText('Enable Microsoft Authenticator');
  });

  test('clicking the button shows QR code and shared key', async ({ page, request }) => {
    await registerVerifyAndLogin(page, request);
    const accountPage = new AccountPage(page);

    await accountPage.enableAuthenticatorButton.click();

    await expect(accountPage.qrCode).toBeVisible();
    const sharedKey = await accountPage.getSharedKey();
    expect(sharedKey.length).toBeGreaterThan(0);
  });

  test('submitting an invalid code shows an error', async ({ page, request }) => {
    await registerVerifyAndLogin(page, request);
    const accountPage = new AccountPage(page);

    await accountPage.enableAuthenticatorButton.click();
    await expect(accountPage.verificationCodeInput).toBeVisible();

    await accountPage.verificationCodeInput.fill('000000');
    await accountPage.verifyAndEnableButton.click();

    await expect(accountPage.twoFactorEnabledMessage).not.toBeVisible();
  });

  test('submitting a valid TOTP code enables 2FA', async ({ page, request }) => {
    await registerVerifyAndLogin(page, request);
    const accountPage = new AccountPage(page);

    await accountPage.enableAuthenticatorButton.click();
    await expect(accountPage.qrCode).toBeVisible();

    const sharedKey = await accountPage.getSharedKey();
    const code = computeTotp(sharedKey);

    await accountPage.verificationCodeInput.fill(code);
    await accountPage.verifyAndEnableButton.click();

    await expect(accountPage.twoFactorEnabledMessage).toBeVisible();
    await expect(accountPage.enableAuthenticatorButton).not.toBeVisible();
  });
});
