import { useState } from 'react';
import { THEME_KEY, THEMES, type Theme } from '../theme.ts';

declare global { interface Window { __vsDefaultTheme?: Theme } }

const media = () => window.matchMedia('(prefers-color-scheme: dark)');
const apply = (t: Theme) => { document.documentElement.dataset.theme = t === 'system' ? (media().matches ? 'dark' : 'light') : t; };
const LABELS: Record<Theme, string> = { dark: 'Dark', light: 'Light', system: 'Match device' };

export function ThemePicker() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem(THEME_KEY) as Theme | null;
    return saved && THEMES.includes(saved) ? saved : window.__vsDefaultTheme ?? 'dark';
  });
  const choose = (t: Theme) => {
    setTheme(t);
    localStorage.setItem(THEME_KEY, t);
    apply(t);
  };
  return (
    <label className="theme">
      Theme{' '}
      <select value={theme} onChange={(e) => choose(e.target.value as Theme)}>
        {THEMES.map((t) => <option key={t} value={t}>{LABELS[t]}</option>)}
      </select>
    </label>
  );
}
