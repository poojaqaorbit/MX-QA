import { readFileSync, writeFileSync } from 'node:fs';

const files = [
  'work/epic/epic.json',
  'work/epic/PANV-63274.reconciled-preview.json',
];

const definitions = {
  'PANV-63279:AC1': [
    [
      'Negative: unavailable document context',
      'Given the document context cannot be loaded',
      'When I select the document feedback entry point',
      'the feedback surface is not opened with stale or cross-document data; an accessible error or retry state is shown and no feedback record is created.',
    ],
    [
      'Edge: narrow viewport and Escape dismissal',
      'Given the Viewer is 420px wide and the feedback preview is open',
      'When I move focus through the entry point and press Escape',
      'the tooltip and preview remain unclipped, Escape dismisses the preview, and focus returns to the initiating control.',
    ],
  ],
  'PANV-63279:AC2': [
    [
      'Negative: unauthorized active items',
      'Given the document has feedback items the Viewer user cannot read',
      'When the active-feedback view loads',
      'unauthorized or manager-only fields and items are not displayed, and the response does not leak them.',
    ],
    [
      'Edge: pagination boundary',
      'Given the document has exactly a page boundary of active items',
      'When I navigate to the next and previous pages',
      'items are neither duplicated nor omitted, the final page disables further navigation, and Closed or archived items remain absent.',
    ],
  ],
  'PANV-63279:AC3': [
    [
      'Negative: Add New without valid context',
      'Given the document context is missing or no longer authorized',
      'When I select Add New Feedback',
      'the form does not open with an empty or foreign document context and the user receives actionable guidance.',
    ],
    [
      'Edge: repeated entry actions',
      'Given the document feedback view is open',
      'When I activate Add New Feedback and the title-bar Submit feedback action repeatedly',
      'only one form is opened with the same document context and no duplicate feedback item is created.',
    ],
  ],
  'PANV-63279:AC4': [
    [
      'Negative: feedback read failure',
      'Given the active-feedback request fails',
      'When I open the document feedback view',
      'an accessible error state with retry is shown, stale data is not presented as current, and retry does not create an item.',
    ],
    [
      'Edge: empty result',
      'Given the active-feedback request succeeds with zero readable items',
      'When the feedback view finishes loading',
      'the empty message and Add New Feedback action are shown without a misleading loading indicator or pagination control.',
    ],
  ],
  'PANV-63279:AC5': [
    [
      'Negative: cancel must not submit',
      'Given I opened document feedback and changed no submission fields',
      'When I close or cancel the surface',
      'no create or submit request is sent and the document feedback count is unchanged.',
    ],
    [
      'Edge: restore deep reading position',
      'Given I opened feedback from a nonzero section and scroll position',
      'When I close the surface after navigating within it',
      'the same document, section, scroll position, and focus target are restored.',
    ],
  ],
  'PANV-63279:AC6': [
    [
      'Negative: clipped or incorrect styling',
      'Given the feedback entry point is rendered at the supported narrow width',
      'When the tooltip and feedback view are displayed',
      'controls do not overlap or clip and a visible deviation from the approved prototype or token is reported rather than accepted.',
    ],
    [
      'Edge: responsive layout boundary',
      'Given the viewport is exactly 420px wide and then one pixel narrower',
      'When I open the entry point and active-feedback view',
      'the supported boundary remains usable and the unsupported width is handled without horizontal overflow or inaccessible controls.',
    ],
  ],
  'PANV-63279:AC7': [
    [
      'Negative: wrong icon presentation',
      'Given the Submit feedback title-bar button is rendered',
      'When its icon or computed style is inspected',
      'a filled, wrong-size, wrong-weight, or wrong-colour icon fails the assertion with evidence of the mismatch.',
    ],
    [
      'Edge: icon-only accessibility',
      'Given the title-bar button is displayed without visible text',
      'When I navigate to it by keyboard or assistive technology',
      'the button has an accessible name, a visible focus state, and the 24px outlined rate_review icon remains usable.',
    ],
  ],
  'PANV-63279:AC8': [
    [
      'Negative: obsolete menu icon or wording',
      'Given the More actions menu is open for an unfavourited document',
      'When its menu items are inspected',
      'items do not show obsolete icons, the favourite action says Add to favourites, and normal menu text colour is used.',
    ],
    [
      'Edge: favourite state transition',
      'Given the document is already favourited',
      'When I open the More actions menu and toggle the favourite action',
      'the wording changes to Remove from favourites or back to Add to favourites consistently without duplicate menu entries.',
    ],
  ],
  'PANV-63280:AC1': [
    [
      'Negative: editable source metadata',
      'Given the document feedback form is open',
      'When I inspect or attempt to edit the document context',
      'document identity is read-only, no editable source fields are offered, and tampered values are not accepted.',
    ],
    [
      'Edge: long document name',
      'Given the source document has a long name and version label',
      'When the form is displayed at the supported width',
      'the read-only context remains legible, accessible, and does not overlap the form controls.',
    ],
  ],
  'PANV-63280:AC2': [
    [
      'Negative: client-supplied identity',
      'Given the Viewer submits a document feedback item',
      'When a request attempts to supply a forged document name, version, or submitter identity',
      'the server ignores or rejects those values and records only authenticated system-derived metadata.',
    ],
    [
      'Edge: submission-time version change',
      'Given the document version changes after the form opens but before submission',
      'When the item is created',
      'the persisted snapshot follows the agreed submission-time contract and does not silently mix values from two versions.',
    ],
  ],
  'PANV-63280:AC3': [
    [
      'Negative: context leakage between documents',
      'Given I opened the form from document A',
      'When I switch to document B and reopen feedback',
      'document A identity, version, section, and reading context are not shown or submitted for document B.',
    ],
    [
      'Edge: rapid document switching',
      'Given two authorized documents are opened in quick succession',
      'When the second document form finishes loading',
      'only the latest document context is displayed and no late response from the first document overwrites it.',
    ],
  ],
  'PANV-63280:AC4': [
    [
      'Negative: cancel creates feedback',
      'Given the form was opened from a document',
      'When I cancel or close it',
      'no feedback create request is sent, no item is persisted, and the feedback count does not change.',
    ],
    [
      'Edge: restore section and scroll position',
      'Given the form was opened from a deep section at a nonzero scroll position',
      'When I cancel after a delayed load',
      'the original document, section, focus, and reading position are restored exactly once.',
    ],
  ],
  'PANV-63281:AC1': [
    [
      'Negative: missing section context',
      'Given the selected section cannot be resolved',
      'When I choose section feedback',
      'the form does not open with an empty or unrelated section and an actionable error is shown.',
    ],
    [
      'Edge: subsection or task target',
      'Given feedback is started from a subsection or task within a section',
      'When the form opens',
      'the selected document and section context remain read-only and the more specific subsection or task target is preserved.',
    ],
  ],
  'PANV-63281:AC2': [
    [
      'Negative: forged section identity',
      'Given section feedback is submitted',
      'When the client changes the document, version, section, or task identifiers',
      'the service rejects or ignores the tampered identity and records the authorized source context.',
    ],
    [
      'Edge: section without task',
      'Given the selected section has no subsection or task',
      'When the item is created',
      'document, version, and section identity are recorded while the optional task field is absent rather than populated with a false value.',
    ],
  ],
  'PANV-63281:AC3': [
    [
      'Negative: stale source link',
      'Given the source section is unavailable or unauthorized',
      'When I choose View document from saved feedback',
      'navigation does not open a different section and an actionable unavailable state is shown.',
    ],
    [
      'Edge: deep-link restoration',
      'Given the feedback originated from a nested section or task',
      'When I choose View document',
      'the Viewer opens the exact relevant section or task, not merely the document root.',
    ],
  ],
  'PANV-63281:AC4': [
    [
      'Negative: cancel creates section item',
      'Given section feedback form is open',
      'When I cancel',
      'no item is created and the same section remains selected.',
    ],
    [
      'Edge: cancel after context refresh',
      'Given the section refreshes while the form is open',
      'When I cancel',
      'the user returns to the original authorized section without losing focus or being moved to the document root.',
    ],
  ],
  'PANV-63282:AC1': [
    [
      'Negative: invalid or empty selection',
      'Given no valid text is selected or the selection contains unsupported content',
      'When I attempt to start feedback on the selection',
      'the action is not offered or is disabled and no feedback form or record is created.',
    ],
    [
      'Edge: keyboard activation',
      'Given a valid selection and the Feedback on selection action is visible',
      'When I focus and activate it with the keyboard',
      'the same selection context opens without requiring a mouse-only interaction.',
    ],
  ],
  'PANV-63282:AC2': [
    [
      'Negative: selected text cannot be trusted',
      'Given the selected passage is changed before the form opens',
      'When the form renders',
      'it does not display a different or unbounded passage and rejects stale selection data with clear guidance.',
    ],
    [
      'Edge: exactly three rendered lines',
      'Given the selected passage renders at exactly three lines',
      'When the form opens',
      'the boundary behavior is consistent with the approved rule and the captured passage and read-only context remain intact.',
    ],
  ],
  'PANV-63282:AC3': [
    [
      'Negative: preview mutates captured text',
      'Given a long selected passage is collapsed',
      'When I use Show more and Show less',
      'the full captured text remains unchanged and neither control edits, truncates, or reloads it incorrectly.',
    ],
    [
      'Edge: very long passage',
      'Given the selected passage is substantially longer than three rendered lines',
      'When I expand and collapse the preview repeatedly',
      'the control remains responsive, preserves the exact text, and does not cause layout overflow.',
    ],
  ],
  'PANV-63282:AC4': [
    [
      'Negative: cross-target selection offered',
      'Given the selection crosses a section or task boundary',
      'When I attempt to start feedback',
      'the Feedback on selection action is not offered and accessible guidance explains the supported selection boundary.',
    ],
    [
      'Edge: boundary-adjacent selection',
      'Given the selection ends exactly at a supported section or task boundary',
      'When I start feedback',
      'the system deterministically accepts a valid single-target selection or gives the boundary guidance without creating ambiguous context.',
    ],
  ],
  'PANV-63282:AC5': [
    [
      'Negative: cancel submits selected passage',
      'Given selected-passage feedback is open',
      'When I cancel',
      'no feedback request is sent, no item is created, and the document reading position and focus are restored.',
    ],
    [
      'Edge: saved passage and return link',
      'Given selected-passage feedback is submitted from a deep reading position',
      'When I open the saved item and choose its source link',
      'the exact selected text and relevant section link are retained and the Viewer returns to the correct reading place.',
    ],
  ],
  'PANV-63283:AC1': [
    [
      'Negative: feedback action without result',
      'Given Search has no usable result or the selected result is no longer available',
      'When I choose a result feedback action',
      'the result form does not open with a stale result and no record is created.',
    ],
    [
      'Edge: multiple similar results',
      'Given Search shows multiple results with similar titles',
      'When I choose one result feedback action',
      'the form carries the exact chosen result and does not use a neighboring result.',
    ],
  ],
  'PANV-63283:AC2': [
    [
      'Negative: editable or mismatched search context',
      'Given result feedback form is open',
      'When I attempt to change the query, title, or document ID context',
      'those fields remain read-only and the submitted item cannot be associated with a different result.',
    ],
    [
      'Edge: long query and title',
      'Given the query and result title are long or contain special characters',
      'When the form opens',
      'the complete read-only context remains accessible without truncation that changes meaning or layout overflow.',
    ],
  ],
  'PANV-63283:AC3': [
    [
      'Negative: missing-content form linked to a result',
      'Given Search returns no results',
      'When I choose the missing-content action',
      'the form is marked as missing-content feedback and has no result or document association.',
    ],
    [
      'Edge: empty query and transient no-results state',
      'Given the query is empty or results temporarily disappear during loading',
      'When the missing-content action is evaluated',
      'the action is shown only for the valid empty-search state and does not create a record from a transient loading state.',
    ],
  ],
  'PANV-63283:AC4': [
    [
      'Negative: scenarios become indistinguishable',
      'Given one result-feedback item and one missing-content item are submitted',
      'When their management and reporting data is inspected',
      'the two source scenarios remain distinguishable and missing-content data has no fabricated result or document ID.',
    ],
    [
      'Edge: duplicate titles and queries',
      'Given two result items share a title or two missing-content items share a query',
      'When the items are listed and reported',
      'their scenario and stable identifiers distinguish them without collapsing records.',
    ],
  ],
  'PANV-63283:AC5': [
    [
      'Negative: cancel creates Search feedback',
      'Given feedback was opened from a result or empty Search state',
      'When I cancel or close the form',
      'no rating, reaction, or feedback item is created and no submission request is sent.',
    ],
    [
      'Edge: restore paginated Search state',
      'Given Search has a query, result page, filters, and scroll position',
      'When I cancel from a result or empty state',
      'the same query, page, filters, results or empty state, focus, and reading position are restored.',
    ],
  ],
};

for (const file of files) {
  const plan = JSON.parse(readFileSync(file, 'utf8'));
  let added = 0;
  for (const story of plan.plans) {
    const preconditions =
      story.cases[0]?.preconditions ??
      'Authorized synthetic tenant/account and agreed test data; confirm deployed build and story-specific baseline.';
    for (const base of story.cases.filter((c) =>
      c.id.endsWith('-acceptance'),
    )) {
      const variants = definitions[`${story.issueKey}:${base.acIds[0]}`];
      if (!variants)
        throw new Error(
          `Missing negative/edge definitions for ${story.issueKey}:${base.acIds[0]}`,
        );
      for (const [title, given, when, then] of variants) {
        const id = `${base.id}-${title.startsWith('Negative') ? 'negative' : 'edge'}`;
        if (story.cases.some((c) => c.id === id)) continue;
        story.cases.push({
          id,
          title: `${story.issueKey}: ${base.acIds[0]} - ${title}`,
          acIds: [...base.acIds],
          preconditions,
          steps: [
            given,
            when,
            'Verify the expected denial or boundary behavior, capture evidence, and perform ownership-safe cleanup.',
          ],
          expected: `Given ${given.replace(/^Given /, '')}\n\nWhen ${when.replace(/^When /, '')}\n\nThen ${then}`,
          readiness: 'manual',
          reviewed: false,
        });
        added += 1;
      }
    }
  }
  writeFileSync(file, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  console.log(`${file}: added ${added} cases`);
}
