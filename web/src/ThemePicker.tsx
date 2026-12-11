import { useState } from 'react';
import { THEMES, type Theme } from '../theme.ts';

// Set by theme.js, which loads before the app.
declare global { interface Window { __vsTheme?: Theme; __vsSetTheme?: (t: Theme) => void } }

const LABELS: Record<Theme, string> = { dark: 'Dark', light: 'Light', system: 'Match device' };

export function ThemePicker() {
  const [theme, setTheme] = useState<Theme>(() => window.__vsTheme ?? 'dark');
  const choose = (t: Theme) => { setTheme(t); window.__vsSetTheme?.(t); };
  return (
    <label className="theme">
      Theme{' '}
      <select value={theme} onChange={(e) => choose(e.target.value as Theme)}>
        {THEMES.map((t) => <option key={t} value={t}>{LABELS[t]}</option>)}
      </select>
    </label>
  );
}
