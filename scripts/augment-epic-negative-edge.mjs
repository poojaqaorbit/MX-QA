import { readJSON } from '../dist/src/core.js';
import { mergeSupplementalCases, writeEpic } from '../dist/src/epic.js';

const directory = process.argv[2] || 'work/epic';
const epic = await readJSON(`${directory}/epic.json`);
let added = 0;
for (const [index, plan] of epic.plans.entries()) {
  const draft = await readJSON(
    `requirements/drafts/${plan.issueKey}.plan.json`,
  );
  const merged = mergeSupplementalCases(plan, draft);
  epic.plans[index] = merged;
  added += merged.cases.length - plan.cases.length;
}

console.log({ ...(await writeEpic(epic, directory)), added });
