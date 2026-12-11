import { ThemePicker } from './ThemePicker.tsx';

export const Footer = () => (
  <footer className="muted">
    <a href="/privacy.html">Privacy policy</a> · <a href="/terms.html">Terms of use</a>
    <ThemePicker />
  </footer>
);
