export const THEMES = ['dark', 'light', 'system'] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_KEY = 'vs_theme';

/** The installer's default from config/deploy.json: dark unless set. */
export function defaultTheme(config: Record<string, unknown>): Theme {
  const t = config.theme ?? 'dark';
  if (!THEMES.includes(t as Theme)) throw new Error(`config/deploy.json: "theme" must be one of ${THEMES.join(', ')}`);
  return t as Theme;
}

/**
 * theme.js: runs before the page renders, so there's no flash of the wrong theme. It always follows device changes
 * while "system" is chosen, and exposes the current choice and a setter for the pickers.
 */
export const themeScript = (fallback: Theme) => `(function(){
var d=${JSON.stringify(fallback)},k=${JSON.stringify(THEME_KEY)},t;try{t=localStorage.getItem(k)}catch(e){}
if(t!=="dark"&&t!=="light"&&t!=="system")t=d;
var m=window.matchMedia("(prefers-color-scheme: dark)");
function apply(){document.documentElement.dataset.theme=t==="system"?(m.matches?"dark":"light"):t;window.__vsTheme=t}
apply();m.addEventListener("change",apply);
window.__vsSetTheme=function(x){t=x;try{localStorage.setItem(k,x)}catch(e){}apply()};
window.__vsDefaultTheme=d;})();
`;
