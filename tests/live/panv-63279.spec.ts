import { expect, test as base, type Locator } from '@playwright/test';
import {
  documentTitle,
  openFeedbackDocument,
  viewerScreen,
} from '../fixtures/viewer-document.js';

const test = base.extend<{
  feedbackDocument: Awaited<ReturnType<typeof openFeedbackDocument>>;
}>({
  feedbackDocument: async ({ page }, use) => {
    await use(await openFeedbackDocument(page));
  },
});

test.use({ screen: viewerScreen });
test.describe.configure({ timeout: 60_000 });

function readingPosition(section: Locator, scrollToSection = false) {
  return section.evaluate((marker, shouldScroll) => {
    if (shouldScroll)
      marker.scrollIntoView({ block: 'start', behavior: 'instant' });
    let ancestor = marker.parentElement;
    while (ancestor) {
      if (
        ancestor.scrollHeight > ancestor.clientHeight &&
        /^(auto|scroll)$/.test(getComputedStyle(ancestor).overflowY)
      ) {
        return ancestor.scrollTop;
      }
      ancestor = ancestor.parentElement;
    }
    return window.scrollY;
  }, scrollToSection);
}

test.skip(
  'C18022365 · PANV-63279 AC1 · open feedback and return to the document',
  {
    tag: '@C18022365',
    annotation: {
      type: 'quarantine',
      description:
        'Active feedback fails to load and the count is missing. https://uplandsoftware.atlassian.net/browse/PANV-63840',
    },
  },
  async ({ feedbackDocument }) => {
    const { viewer, documentHeading, article, feedbackEntry, preview } =
      feedbackDocument;
    const documentUrl = viewer.url();

    await test.step('Show the icon, count, count-aware tooltip, and document preview', async () => {
      await expect(
        feedbackEntry.locator('svg[aria-hidden="true"]'),
      ).toBeVisible();
      await feedbackEntry.hover();
      await expect(preview).toBeVisible();
      await expect(
        preview.getByText(`About: ${documentTitle}`, { exact: true }),
      ).toBeVisible();

      const activeFeedback = preview.getByRole('region', {
        name: 'Active feedback',
        exact: true,
      });
      await expect(
        activeFeedback.getByText('Loading feedback…', { exact: true }),
      ).toBeHidden();
      await expect
        .soft(activeFeedback.getByRole('alert'), 'The feedback count must load')
        .toBeHidden();
      await expect
        .soft(feedbackEntry, 'The title bar must display a feedback count')
        .toHaveText(/^\d+$/);
      const count = (await feedbackEntry.innerText()).trim();
      const countInTooltip = /^\d+$/.test(count)
        ? new RegExp(`\\b${count}\\b`)
        : /\b\d+\b/;
      await expect
        .soft(
          viewer.getByRole('tooltip'),
          'The tooltip must include the feedback count',
        )
        .toHaveText(countInTooltip);
    });

    await test.step('Dismiss the preview on pointer exit and Escape', async () => {
      await preview
        .getByRole('button', { name: 'Add New Feedback', exact: true })
        .hover();
      await expect(preview).toBeVisible();
      await documentHeading.hover();
      await expect(preview).toBeHidden();

      await feedbackEntry.hover();
      await expect(preview).toBeVisible();
      await viewer.keyboard.press('Escape');
      await expect(preview).toBeHidden();
    });

    await test.step('Open document-scoped feedback and cancel back to the same reading position', async () => {
      const section = article.getByRole('button', {
        name: 'Feedback on this section: Tasks',
        exact: true,
      });
      const position = await readingPosition(section, true);
      await expect(section).toBeInViewport();
      expect(
        position,
        'Exercise returning to a scrolled document',
      ).toBeGreaterThan(0);

      await article
        .getByRole('button', { name: 'Submit feedback', exact: true })
        .click();
      const form = viewer.getByRole('dialog', {
        name: 'Submit feedback Close feedback',
        exact: true,
      });
      await expect(form).toBeVisible();
      await expect(
        form.getByText(`About: ${documentTitle}`, { exact: true }),
      ).toBeVisible();
      await expect(article).toBeAttached();
      await expect(viewer).toHaveURL(documentUrl);

      await form.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(form).toBeHidden();
      await expect(viewer).toHaveURL(documentUrl);
      await expect(section).toBeInViewport();
      await expect.poll(() => readingPosition(section)).toBe(position);
    });
  },
);

test.skip(
  'C18022369 · PANV-63279 AC5 · close or cancel feedback and return to reading without submitting',
  {
    tag: '@C18022369',
    annotation: {
      type: 'quarantine',
      description:
        'Dismissing feedback intermittently restores the wrong scroll position. https://uplandsoftware.atlassian.net/browse/PANV-63861',
    },
  },
  async ({ feedbackDocument }) => {
    const { viewer, article } = feedbackDocument;
    const documentUrl = viewer.url();
    const section = article.getByRole('button', {
      name: 'Feedback on this section: Tasks',
      exact: true,
    });
    const form = viewer.getByRole('dialog', {
      name: 'Submit feedback Close feedback',
      exact: true,
    });

    let attemptedSubmissions = 0;
    // Fail on an attempted submit while protecting the QA fixture from a write.
    await viewer.route(
      (url) =>
        url.origin === new URL(documentUrl).origin &&
        /^\/api\/v1\/(?:viewer\/commands\/feedback|collaboration\/feedback)\/?$/.test(
          url.pathname,
        ),
      async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        attemptedSubmissions++;
        await route.abort();
      },
    );

    for (const action of ['Cancel', 'Close feedback']) {
      await test.step(`Use ${action} and return to the same section and position`, async () => {
        const position = await readingPosition(section, true);
        await expect(section).toBeInViewport();
        expect(
          position,
          'Start from a scrolled document section',
        ).toBeGreaterThan(0);

        await article
          .getByRole('button', { name: 'Submit feedback', exact: true })
          .click();
        await expect(
          form.getByText(`About: ${documentTitle}`, { exact: true }),
        ).toBeVisible();
        await form.getByRole('button', { name: action, exact: true }).click();

        await expect(form).toBeHidden();
        await expect(viewer).toHaveURL(documentUrl);
        await expect(section).toBeInViewport();
        await expect.poll(() => readingPosition(section)).toBe(position);
        expect(
          attemptedSubmissions,
          'Leaving the form must not submit feedback',
        ).toBe(0);
      });
    }
  },
);
