import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** WCAG 2.0–2.2 A/AA rules plus axe best practices. */
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

export interface AxeFinding {
  readonly id: string;
  readonly impact: string;
  readonly help: string;
  readonly targets: readonly string[];
}

/** Runs axe on the whole page. Returns every violation, most severe first. */
export async function axeFindings(page: Page): Promise<AxeFinding[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const rank = ['critical', 'serious', 'moderate', 'minor'];
  return violations
    .map((v) => ({
      id: v.id,
      impact: v.impact ?? 'unknown',
      help: v.help,
      targets: v.nodes.map((n) => n.target.join(' ')),
    }))
    .sort((a, b) => rank.indexOf(a.impact) - rank.indexOf(b.impact));
}

export const isSerious = (f: AxeFinding): boolean =>
  f.impact === 'serious' || f.impact === 'critical';

export const describeFinding = (f: AxeFinding): string =>
  `${f.id} (${f.impact}): ${f.help} — ${f.targets.join(', ')}`;

/** Waits until no CSS transition or animation is running, so checks never see a mid-fade color. */
export async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().length === 0);
}

/** How far the page scrolls sideways (0 when it fits the viewport). */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/**
 * Interactive elements smaller than 44 × 44 CSS px. An input wrapped in a label is measured by
 * its label (the whole label is the tap target). Elements behind a modal (`inert`) and the
 * off-screen skip link are not tappable, so they are skipped.
 */
export async function smallTapTargets(page: Page, min = 44): Promise<string[]> {
  return page.evaluate((minSize) => {
    const selector =
      'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
    const small: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if (el.closest('[inert]') !== null) continue;
      const box = (el instanceof HTMLInputElement ? el.closest('label') : null) ?? el;
      const r = box.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.bottom + window.scrollY <= 0) continue; // parked off-screen (skip link)
      if (r.width < minSize - 0.01 || r.height < minSize - 0.01) {
        const name = (el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 40);
        small.push(
          `<${el.tagName.toLowerCase()} class="${el.className}"> "${name}" ${r.width.toFixed(1)}×${r.height.toFixed(1)}`,
        );
      }
    }
    return small;
  }, min);
}

/**
 * Text that is clipped or collides. For every rendered text node (outside visually hidden
 * helpers and inert content behind a modal):
 * - it must stay inside the viewport horizontally, unless it is in a region that scrolls
 *   sideways on its own (a wide table at large text sizes stays reachable that way);
 * - it must stay inside its nearest control or cell (button, link, label, summary, th, td);
 * - it must not overlap another text node. Line boxes of tightly set large type (line-height
 *   below the font's ascent + descent) touch by a few pixels without the glyphs meeting, so
 *   an overlap counts only when it covers more than a fifth of the smaller line's height;
 * - no ancestor may clip it with `overflow: hidden`/`clip`.
 */
export async function textProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const tol = 1;
    const label = (n: Node) => JSON.stringify((n.textContent ?? '').trim().slice(0, 30));
    const hidden = (el: Element) =>
      el.closest('.visually-hidden, [inert], .skip-link:not(:focus)') !== null;

    interface Item {
      node: Text;
      rects: DOMRect[];
    }
    const items: Item[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      const text = n as Text;
      const parent = text.parentElement;
      if (parent === null || text.textContent.trim() === '' || hidden(parent)) continue;
      if (parent.closest('script, style, noscript, title') !== null) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
      if (rects.length === 0) continue;
      items.push({ node: text, rects });
    }

    const vw = document.documentElement.clientWidth;
    for (const { node, rects } of items) {
      const parent = node.parentElement;
      if (parent === null) continue;
      for (const r of rects) {
        if (parent.closest('.table-scroll') !== null) break;
        if (r.left < -tol || r.right > vw + tol) {
          problems.push(
            `${label(node)} leaves the viewport (${r.left.toFixed(0)}–${r.right.toFixed(0)})`,
          );
          break;
        }
      }
      const box = parent.closest('button, a, label, summary, th, td');
      if (box !== null) {
        const b = box.getBoundingClientRect();
        for (const r of rects) {
          if (
            r.left < b.left - tol ||
            r.right > b.right + tol ||
            r.top < b.top - tol ||
            r.bottom > b.bottom + tol
          ) {
            problems.push(`${label(node)} spills out of its <${box.tagName.toLowerCase()}>`);
            break;
          }
        }
      }
      for (
        let a: HTMLElement | null = parent;
        a !== null && a !== document.body;
        a = a.parentElement
      ) {
        const s = getComputedStyle(a);
        const clips = (v: string) => v === 'hidden' || v === 'clip';
        if (
          (clips(s.overflowX) && a.scrollWidth > a.clientWidth + tol) ||
          (clips(s.overflowY) && a.scrollHeight > a.clientHeight + tol)
        ) {
          problems.push(
            `${label(node)} is clipped by <${a.tagName.toLowerCase()} class="${a.className}">`,
          );
          break;
        }
      }
    }

    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        if (a === undefined || b === undefined) continue;
        const hit = a.rects.some((p) =>
          b.rects.some((q) => {
            const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
            const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
            return w > tol && h > Math.max(tol, 0.2 * Math.min(p.height, q.height));
          }),
        );
        if (hit) problems.push(`${label(a.node)} overlaps ${label(b.node)}`);
      }
    }
    return problems;
  });
}

/** Elements that scroll sideways inside the page (such as a table region), with their overflow. */
export async function innerSidewaysScroll(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('main *')]
      .filter((el) => {
        const x = getComputedStyle(el).overflowX;
        return (x === 'auto' || x === 'scroll') && el.scrollWidth > el.clientWidth + 1;
      })
      .map(
        (el) =>
          `<${el.tagName.toLowerCase()} class="${el.className}"> +${String(el.scrollWidth - el.clientWidth)}px`,
      ),
  );
}

/** "Lock answer" (when on screen) can be scrolled to, is fully visible and is not covered. */
export async function expectLockReachable(page: Page): Promise<void> {
  const lock = page.getByRole('button', { name: 'Lock answer' });
  // Behind an open dialog, Lock is meant to be unreachable.
  if ((await lock.count()) === 0 || (await page.getByRole('alertdialog').count()) > 0) return;
  await lock.scrollIntoViewIfNeeded();
  await expect(lock).toBeInViewport({ ratio: 1 });
  const onTop = await lock.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && el.contains(hit);
  });
  expect(onTop, 'Lock answer is not covered by anything').toBe(true);
}
