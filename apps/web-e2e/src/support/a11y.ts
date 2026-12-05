import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Prüft eine Seite mit axe auf WCAG 2.1 A/AA; schwere Verstöße lassen den Test scheitern. */
export async function expectNoSeriousViolations(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = result.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(serious.map((v) => `${v.id}: ${v.help} (${v.nodes.length}×)`)).toEqual(
    [],
  );
}
