export class UsersPage {
  constructor(page) {
    this.page = page;
    this.addUserButton = page.locator('#add_user');
    this.emailInput = page.locator('#email');
    this.passwordInput = page.locator('#password');
    this.firstNameInput = page.locator('#first_name');
    this.lastNameInput = page.locator('#last_name');
    this.phoneInput = page.locator('#phone');
    this.saveButton = page.getByRole('button', { name: 'Save' });
    this.cancelButton = page.getByRole('button', { name: 'Cancel' });
  }

  async goto() {
    await this.page.goto('/users');
  }

  async fillAddForm({ email, password, firstName, lastName, phone }) {
    if (email !== undefined) await this.emailInput.fill(email);
    if (password !== undefined) await this.passwordInput.fill(password);
    if (firstName !== undefined) await this.firstNameInput.fill(firstName);
    if (lastName !== undefined) await this.lastNameInput.fill(lastName);
    if (phone !== undefined) await this.phoneInput.fill(phone);
  }

  userRow(email) {
    return this.page.locator('tr').filter({ hasText: email });
  }

  editButton(userId) {
    return this.page.locator(`#edit_${userId}`);
  }

  toggleButton(userId) {
    return this.page.locator(`#toggle_${userId}`);
  }
}
