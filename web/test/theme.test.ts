import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultTheme, themeScript } from '../theme.ts';

const run = (fallback: 'dark' | 'light' | 'system', saved: string | null, deviceDark = false) => {
  const el = { dataset: {} as Record<string, string> };
  const win: any = { matchMedia: () => ({ matches: deviceDark, addEventListener() {} }) };
  new Function('window', 'document', 'localStorage', themeScript(fallback))(win, { documentElement: el }, { getItem: () => saved });
  return el.dataset.theme;
};

test('dark unless the installer sets a default', () => {
  assert.equal(defaultTheme({}), 'dark');
  assert.equal(defaultTheme({ theme: 'light' }), 'light');
  assert.throws(() => defaultTheme({ theme: 'blue' }), /"theme" must be one of dark, light, system/);
});

test('a saved choice beats the default, and "system" follows the device', () => {
  assert.equal(run('dark', null), 'dark');
  assert.equal(run('dark', 'light'), 'light');
  assert.equal(run('light', 'nonsense'), 'light');
  assert.equal(run('system', null, true), 'dark');
  assert.equal(run('dark', 'system', false), 'light');
});
