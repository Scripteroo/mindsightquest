import { describe, expect, it } from 'vitest';
import { randomId } from '../../../src/rng/ids';
import { parseRoute, routeHash, type Route } from '../../../src/ui/app/routes';
import { baselineText, percent, poolTitle } from '../../../src/ui/format';
import { poolFor } from '../../../src/modes/registry';
import { scriptedRandomSource } from '../../support/seeded-rng';

describe('routes', () => {
  it.each<Route>([
    { name: 'home' },
    { name: 'setup', modeId: 'colors' },
    { name: 'session' },
    { name: 'results', sessionId: 'a b/c' },
    { name: 'progress' },
  ])('round-trips %j', (route) => {
    expect(parseRoute(routeHash(route))).toEqual(route);
  });

  it.each(['', '#', '#/', '#/nope', '#/setup', '#/results'])('falls back to home for %j', (h) => {
    expect(parseRoute(h)).toEqual({ name: 'home' });
  });
});

describe('format', () => {
  it('formats percentages and baselines', () => {
    expect(percent(1 / 3)).toBe('33.3%');
    expect(percent(0.2)).toBe('20%');
    expect(percent(1)).toBe('100%');
    expect(baselineText(8)).toBe('12.5% (1 in 8)');
  });

  it('titles pools by mode and level', () => {
    expect(poolTitle(poolFor('colors', 'eight'))).toBe('Colors · Level 3 — Eight colors');
    expect(poolTitle(poolFor('zener', null))).toBe('Zener');
    expect(poolTitle({ modeId: 'legacy', levelId: 'four', targets: [] })).toBe('legacy · four');
  });
});

describe('randomId', () => {
  it('builds 32 hex digits from four draws', () => {
    const source = scriptedRandomSource([0, 1, 0xffffffff, 0xabc]);
    expect(randomId(source)).toBe('0000000000000001ffffffff00000abc');
    expect(source.consumed).toBe(4);
  });
});
