import { test as base } from '@playwright/test';
import {
  loadNativeQuarantines,
  quarantineDescription,
} from '../../src/native-quarantine.js';

const quarantines = loadNativeQuarantines();

export const test = base.extend<{ nativeQuarantine: void }>({
  nativeQuarantine: [
    async ({ browserName: _browserName }, use, info) => {
      for (const tag of info.tags) {
        const quarantine = quarantines.get(tag.slice(1));
        if (quarantine) {
          const description = quarantineDescription(quarantine);
          info.annotations.push({ type: 'quarantine', description });
          info.skip(true, description);
        }
      }
      await use();
    },
    { auto: true },
  ],
});
