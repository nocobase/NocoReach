import { expect, type Page } from '@playwright/test';

// The signed-in account preference takes precedence over the browser locale.
export async function setEnglishPreference(page: Page, base: string) {
  const response = await page.request.put(
    `${base}/api/users/me/preferences/i18n.locale`,
    { headers: { origin: new URL(base).origin }, data: { value: 'en-US' } },
  );
  expect(response.ok()).toBe(true);
}
