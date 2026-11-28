import type { Page } from '@playwright/test';
// Small interaction object for the LOCAL fixture. No MX selectors have been guessed.
export class FeedbackFixture {
  constructor(readonly page: Page) {}
  async submit(details: string) {
    await this.page.getByLabel('Details', { exact: true }).fill(details);
    await this.page
      .getByRole('button', { name: 'Submit feedback', exact: true })
      .click();
  }
}
