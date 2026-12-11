export const THEMES = ['dark', 'light', 'system'] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_KEY = 'vs_theme';

/** The installer's default from config/deploy.json: dark unless set. */
export function defaultTheme(config: Record<string, unknown>): Theme {
  const t = config.theme ?? 'dark';
  if (!THEMES.includes(t as Theme)) throw new Error(`config/deploy.json: "theme" must be one of ${THEMES.join(', ')}`);
  return t as Theme;
}

/** theme.js: runs before the page renders, so there's no flash of the wrong theme. */
export const themeScript = (fallback: Theme) => `(function(){
var d=${JSON.stringify(fallback)},t;try{t=localStorage.getItem(${JSON.stringify(THEME_KEY)})}catch(e){}
if(t!=="dark"&&t!=="light"&&t!=="system")t=d;
var m=window.matchMedia("(prefers-color-scheme: dark)");
function apply(){document.documentElement.dataset.theme=t==="system"?(m.matches?"dark":"light"):t}
apply();if(t==="system")m.addEventListener("change",apply);
window.__vsDefaultTheme=d;})();
`;
