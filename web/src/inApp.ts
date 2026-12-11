// Spots chat and social apps' built-in browsers, whose cookies are separate from the phone's main browser.
const APPS: [RegExp, string][] = [
  [/Instagram/i, 'Instagram'],
  [/FBAN|FBAV|FB_IAB|FBIOS/i, 'Facebook'],
  [/Messenger|MessengerForiOS/i, 'Messenger'],
  [/WhatsApp/i, 'WhatsApp'],
  [/\bLine\//i, 'LINE'],
  [/Snapchat/i, 'Snapchat'],
  [/musical_ly|BytedanceWebview|TikTok/i, 'TikTok'],
  [/LinkedInApp/i, 'LinkedIn'],
  [/Twitter|TwitterAndroid/i, 'X'],
  [/; wv\)/, 'an app'], // generic Android WebView
];

/** The app whose browser this is, or null when it looks like a normal browser. */
export function inAppBrowser(ua: string): string | null {
  return APPS.find(([re]) => re.test(ua))?.[1] ?? null;
}

export const isAndroid = (ua: string) => /Android/i.test(ua);

/** Opens the invite in Chrome. intent:// links can't carry a fragment, so the token rides in ?join= for this hop. */
export const chromeIntent = (host: string, token: string) =>
  `intent://${host}/?join=${encodeURIComponent(token)}#Intent;scheme=https;package=com.android.chrome;end`;

/** Moves ?join=TOKEN back into the fragment, and out of the address bar and history. */
export function takeJoinParam(loc: { search: string; hash: string }, replace: (url: string) => void) {
  const token = new URLSearchParams(loc.search).get('join');
  if (token && /^[\w-]+$/.test(token)) replace(`/#/join/${token}`);
}
