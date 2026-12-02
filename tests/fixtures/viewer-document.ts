import { expect, type Page } from '@playwright/test';

const viewerUrl = 'https://qa-dev.panviva.io/vivabank/';
export const documentTitle = 'Feedback Test';
// The Viewer sizes its popup using the screen dimensions.
export const viewerScreen = { width: 1280, height: 720 };

export async function openFeedbackDocument(launcher: Page) {
  if (!process.env.MX_STORAGE_STATE || !process.env.MX_BUILD) {
    throw new Error(
      'BLOCKED: authorized Viewer state and deployed MX_BUILD required.',
    );
  }

  const [viewer] = await Promise.all([
    launcher.waitForEvent('popup'),
    launcher.goto(viewerUrl, { waitUntil: 'domcontentloaded' }),
  ]);
  await expect(viewer).toHaveURL(
    (url) => url.origin === new URL(viewerUrl).origin,
  );
  await viewer
    .getByRole('combobox', { name: 'Search documents', exact: true })
    .fill(documentTitle);
  await viewer
    .getByRole('button', { name: 'Submit search', exact: true })
    .click();
  await viewer
    .getByRole('button', {
      name: 'Standard 19 June 2026 Feedback Test Tasks',
      exact: true,
    })
    .click();

  const heading = viewer.getByRole('heading', {
    name: documentTitle,
    exact: true,
    level: 1,
  });
  const article = viewer.getByRole('article').filter({ has: heading });
  const documentHeading = article.getByRole('heading', {
    name: documentTitle,
    exact: true,
    level: 1,
  });
  await expect(documentHeading).toBeVisible();

  const feedbackEntry = article.getByRole('button', {
    name: 'View feedback for this document',
    exact: true,
  });
  const preview = viewer.getByRole('dialog', {
    name: 'Feedback on this document',
    exact: true,
  });
  return { viewer, documentHeading, article, feedbackEntry, preview };
}
