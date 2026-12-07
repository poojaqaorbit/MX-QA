import { createHash } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { test as base } from '../fixtures/native-quarantine.js';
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

// SHA-256 of the SVG path in Canopy's rate_review_24dp_FILL0_wght400_opsz24.svg.
// The path also matches Google's Material Symbols Outlined 24 px asset.
const rateReviewOutlinePathHash =
  '772556e8d8a4139e9b339d6a5383b72c69861981c66fcc32b7a8404f05096555';
const interactiveSecondary = 'rgb(85, 95, 109)'; // Canopy #555F6D

const emptyActiveFeedback = { items: [], totalCount: 0, skip: 0, take: 20 };

function isActiveFeedbackPreviewRead(url: URL) {
  return (
    url.origin === 'https://qa-dev.panviva.io' &&
    url.pathname === '/api/v1/collaboration/feedback/active' &&
    url.searchParams.get('take') === '20'
  );
}

async function blockFeedbackSubmissions(viewer: Page) {
  let attempts = 0;
  await viewer.route(
    (url) =>
      url.origin === 'https://qa-dev.panviva.io' &&
      /^\/api\/v1\/(?:viewer\/commands\/feedback|collaboration\/feedback)\/?$/.test(
        url.pathname,
      ),
    async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      attempts++;
      await route.abort();
    },
  );
  return () => attempts;
}

test(
  'C18022365 · PANV-63279 AC1 · open feedback and return to the document',
  { tag: '@C18022365' },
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

test(
  'C18022374 · PANV-63279 AC1 edge · Escape restores focus in a 420 px Viewer',
  { tag: '@C18022374' },
  async ({ feedbackDocument }) => {
    const { viewer, feedbackEntry, preview } = feedbackDocument;
    await viewer.setViewportSize({ width: 420, height: 800 });
    expect(await viewer.evaluate(() => innerWidth)).toBe(420);

    await feedbackEntry.focus();
    await expect(feedbackEntry).toBeFocused();
    await feedbackEntry.hover();
    await expect(viewer.getByRole('tooltip')).toBeInViewport({ ratio: 1 });
    await expect(preview).toBeInViewport({ ratio: 1 });

    const addNew = preview.getByRole('button', {
      name: 'Add New Feedback',
      exact: true,
    });
    await addNew.focus();
    await expect(addNew).toBeFocused();
    await viewer.keyboard.press('Escape');
    await expect(preview).toBeHidden();
    await expect(feedbackEntry).toBeFocused();
  },
);

test(
  'C18022367 · PANV-63279 AC3 · both entry actions open feedback for the current document',
  { tag: '@C18022367' },
  async ({ feedbackDocument }) => {
    const { viewer, article, feedbackEntry, preview } = feedbackDocument;
    const form = viewer.getByRole('dialog', {
      name: 'Submit feedback Close feedback',
      exact: true,
    });
    const verifyContextThenCancel = async () => {
      await expect(form).toBeVisible();
      await expect(
        form.getByText(`About: ${documentTitle}`, { exact: true }),
      ).toBeVisible();
      await form.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(form).toBeHidden();
    };

    await test.step('Open the document-scoped form from Add New Feedback in the preview', async () => {
      await feedbackEntry.hover();
      await preview
        .getByRole('button', { name: 'Add New Feedback', exact: true })
        .click();
      await verifyContextThenCancel();
    });

    await test.step('Open the same document-scoped form from Submit feedback in the article', async () => {
      await article
        .getByRole('button', { name: 'Submit feedback', exact: true })
        .click();
      await verifyContextThenCancel();
    });
  },
);

test(
  'C18022368 · PANV-63279 AC4 · show loading, retry a failed read, and show empty feedback',
  { tag: '@C18022368' },
  async ({ feedbackDocument }) => {
    const { viewer, feedbackEntry, preview } = feedbackDocument;
    const active = preview.getByRole('region', {
      name: 'Active feedback',
      exact: true,
    });
    const status = active.getByRole('status');
    const error = active.getByRole('alert');

    let releaseFailure!: () => void;
    const pendingRead = new Promise<void>((resolve) => {
      releaseFailure = resolve;
    });
    let reads = 0;
    // Control only the preview's read in this Viewer page. The badge uses a separate read.
    await viewer.route(isActiveFeedbackPreviewRead, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      if (++reads === 1) {
        await pendingRead;
        await route.fulfill({ status: 503 });
        return;
      }
      await route.fulfill({ json: emptyActiveFeedback });
    });

    try {
      await test.step('Show loading while the feedback read is pending', async () => {
        await feedbackEntry.hover();
        await expect(preview).toBeVisible();
        await expect(
          status.getByText('Loading feedback…', { exact: true }),
        ).toBeVisible();
        await expect.poll(() => reads).toBe(1);
      });

      await test.step('Offer Retry when the feedback read fails', async () => {
        releaseFailure();
        await expect(
          error.getByText('Unable to load feedback for this document.', {
            exact: true,
          }),
        ).toBeVisible();
        const retry = error.getByRole('button', { name: 'Retry', exact: true });
        await expect(retry).toBeVisible();
        await retry.click();
        await expect.poll(() => reads).toBe(2);
      });

      await test.step('Show the empty state and Add New Feedback after a successful retry', async () => {
        await expect(
          status.getByText('No active feedback for this document.', {
            exact: true,
          }),
        ).toBeVisible();
        await expect(error).toBeHidden();
        const addNew = preview.getByRole('button', {
          name: 'Add New Feedback',
          exact: true,
        });
        await expect(addNew).toBeVisible();
        await expect(addNew).toBeEnabled();
      });
    } finally {
      releaseFailure();
    }
  },
);

test(
  'C18022378 · PANV-63279 AC3 edge · repeated activation opens only one document-scoped form',
  { tag: '@C18022378' },
  async ({ feedbackDocument }) => {
    const { viewer, article, feedbackEntry, preview } = feedbackDocument;
    const submissionAttempts = await blockFeedbackSubmissions(viewer);
    const form = viewer.getByRole('dialog', {
      name: 'Submit feedback Close feedback',
      exact: true,
    });
    const addNew = preview.getByRole('button', {
      name: 'Add New Feedback',
      exact: true,
    });
    const submit = article.getByRole('button', {
      name: 'Submit feedback',
      exact: true,
    });

    for (const entry of [addNew, submit, addNew, submit]) {
      if (entry === addNew) await feedbackEntry.hover();
      await entry.dblclick();
      await expect(form).toHaveCount(1);
      await expect(
        form.getByText(`About: ${documentTitle}`, { exact: true }),
      ).toBeVisible();
      await form.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(form).toBeHidden();
    }
    expect(
      submissionAttempts(),
      'Opening and cancelling the form must never submit feedback',
    ).toBe(0);
  },
);

test(
  'C18022379 · PANV-63279 AC4 negative · failed reload hides prior feedback and retry creates no item',
  { tag: '@C18022379' },
  async ({ feedbackDocument }) => {
    const { viewer, documentHeading, feedbackEntry, preview } =
      feedbackDocument;
    const submissionAttempts = await blockFeedbackSubmissions(viewer);
    const active = preview.getByRole('region', {
      name: 'Active feedback',
      exact: true,
    });
    const staleLabel = 'Synthetic prior feedback for retry validation';
    const staleRow = active.getByRole('button', {
      name: /Synthetic prior feedback for retry validation/,
    });
    let reads = 0;
    await viewer.route(isActiveFeedbackPreviewRead, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      if (++reads === 1) {
        const targetId = new URL(route.request().url()).searchParams.get(
          'targetId',
        );
        const timestamp = '2026-12-02T00:00:00Z';
        return route.fulfill({
          json: {
            ...emptyActiveFeedback,
            totalCount: 1,
            items: [
              {
                threadId: '74e12e16-b1f2-4b85-8d92-4a3b67c76fb1',
                targetId,
                sectionId: null,
                body: staleLabel,
                feedbackType: 'ContentIssue',
                statusLabel: 'New',
                createdAt: timestamp,
                updatedAt: timestamp,
              },
            ],
          },
        });
      }
      if (reads === 2) return route.fulfill({ status: 503 });
      await route.fulfill({ json: emptyActiveFeedback });
    });

    await feedbackEntry.hover();
    await expect(staleRow).toBeVisible();
    await viewer.keyboard.press('Escape');
    await expect(preview).toBeHidden();
    await documentHeading.hover();
    await feedbackEntry.hover();

    const alert = active.getByRole('alert');
    await expect(
      alert.getByText('Unable to load feedback for this document.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(staleRow).toBeHidden();
    await alert.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect.poll(() => reads).toBe(3);
    await expect(
      active.getByText('No active feedback for this document.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(staleRow).toBeHidden();
    expect(submissionAttempts(), 'Retry must not submit feedback').toBe(0);
  },
);

test(
  'C18022380 · PANV-63279 AC4 edge · empty feedback has no loading or pagination controls',
  { tag: '@C18022380' },
  async ({ feedbackDocument }) => {
    const { viewer, feedbackEntry, preview } = feedbackDocument;
    await viewer.route(isActiveFeedbackPreviewRead, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      await route.fulfill({ json: emptyActiveFeedback });
    });

    await feedbackEntry.hover();
    const active = preview.getByRole('region', {
      name: 'Active feedback',
      exact: true,
    });
    await expect(
      active
        .getByRole('status')
        .getByText('No active feedback for this document.', { exact: true }),
    ).toBeVisible();
    await expect(
      preview.getByRole('button', { name: 'Add New Feedback', exact: true }),
    ).toBeVisible();
    await expect(
      active.getByText('Loading feedback…', { exact: true }),
    ).toBeHidden();
    await expect(
      preview.getByRole('button', { name: 'Load more feedback', exact: true }),
    ).toBeHidden();
  },
);

test(
  'C18022369 · PANV-63279 AC5 · close or cancel feedback and return to reading without submitting',
  { tag: '@C18022369' },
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

test(
  'C18022371 · PANV-63279 AC7 · show the approved Submit feedback icon in the title bar',
  { tag: '@C18022371' },
  async ({ feedbackDocument }) => {
    const { article, documentHeading } = feedbackDocument;
    const submit = article.getByRole('button', {
      name: 'Submit feedback',
      exact: true,
    });
    await expect(submit).toBeVisible();
    await documentHeading.hover();

    const icon = submit.locator('svg[aria-hidden="true"]');
    await expect(icon).toBeVisible();
    await expect(icon).toHaveAttribute('viewBox', '0 -960 960 960');
    const glyph = icon.locator('path');
    await expect(glyph).toHaveCount(1);
    await expect
      .poll(
        async () =>
          createHash('sha256')
            .update((await glyph.getAttribute('d')) ?? '')
            .digest('hex'),
        {
          message:
            'Render the Material Symbols Outlined rate_review path with fill 0 and weight 400',
        },
      )
      .toBe(rateReviewOutlinePathHash);

    await expect(icon).toHaveCSS('width', '24px');
    await expect(icon).toHaveCSS('height', '24px');
    await expect(icon).toHaveCSS('color', interactiveSecondary);
    await expect(glyph).toHaveCSS('fill', interactiveSecondary);
  },
);
