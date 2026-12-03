import { expect, test } from './fixtures.js';
import { LoginPage } from './pages/LoginPage.js';
import { RegisterPage } from './pages/RegisterPage.js';
import { random } from './random.js';

const MAILPIT_BASE = 'http://localhost:8025';

const randomUser = () => ({
  email: random.email(),
  password: 'Secure123!',
  firstName: random.name(),
  lastName: random.name(),
  phone: random.phone(),
});

test.describe('Register screen', () => {
  let registerPage;

  test.beforeEach(async ({ page }) => {
    registerPage = new RegisterPage(page);
    await registerPage.goto();
  });

  test('shows a login link that navigates to the login page', async ({ page }) => {
    await expect(registerPage.loginLink).toBeVisible();
    await registerPage.loginLink.click();
    await expect(page).toHaveURL('/account/login');
  });

  test('submits the form with correct payload on register', async ({ page, request }) => {
    const user = randomUser();

    // Clean up any prior Mailpit messages for this email
    const prior = await request.get(`${MAILPIT_BASE}/api/v1/search?query=to:${encodeURIComponent(user.email)}`);
    if (prior.ok()) {
      const { messages } = await prior.json();
      if (messages?.length) {
        await request.delete(`${MAILPIT_BASE}/api/v1/messages`, {
          data: { IDs: messages.map(m => m.ID) },
        });
      }
    }

    await registerPage.fill(user);
    await registerPage.register();

    // Poll Mailpit until the verification email arrives (up to 10 s)
    let verifyPath = null;
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(500);
      const mailRes = await request.get(`${MAILPIT_BASE}/api/v1/search?query=to:${encodeURIComponent(user.email)}`);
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

    expect(verifyPath, 'Expected a verify email link in the email body').toBeTruthy();

    // Navigate to the verify email link and assert success
    await page.goto(verifyPath);
    await expect(page.locator('.card')).toContainText('successfully verified');

    // Login
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.fill({ email: user.email, password: user.password });
    await loginPage.login();

    await expect(page).toHaveURL(/\/account\/account\//);
  });
});
