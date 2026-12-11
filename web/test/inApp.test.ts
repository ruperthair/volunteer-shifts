import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromeIntent, inAppBrowser, isAndroid, takeJoinParam } from '../src/inApp.ts';

const UA = {
  instagramAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 360.0.0.30.109 Android',
  facebookIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/490.0.0.38.109;FBBV/1]',
  androidWebView: 'Mozilla/5.0 (Linux; Android 13; SM-S911B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  safariIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  firefoxDesktop: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
};

test('recognises in-app browsers and leaves normal browsers alone', () => {
  assert.equal(inAppBrowser(UA.instagramAndroid), 'Instagram');
  assert.equal(inAppBrowser(UA.facebookIos), 'Facebook');
  assert.equal(inAppBrowser(UA.androidWebView), 'an app');
  for (const ua of [UA.chromeAndroid, UA.safariIos, UA.firefoxDesktop]) assert.equal(inAppBrowser(ua), null);
  assert.equal(isAndroid(UA.instagramAndroid), true);
  assert.equal(isAndroid(UA.facebookIos), false);
});

test('the Chrome intent carries the token in ?join=, and the app moves it back into the fragment', () => {
  const intent = chromeIntent('shifts.example.org', 'abc_DEF-123');
  assert.equal(intent, 'intent://shifts.example.org/?join=abc_DEF-123#Intent;scheme=https;package=com.android.chrome;end');
  let url = '';
  takeJoinParam({ search: '?join=abc_DEF-123', hash: '' }, (u) => { url = u; });
  assert.equal(url, '/#/join/abc_DEF-123');
  url = '';
  takeJoinParam({ search: '?join=<script>', hash: '' }, (u) => { url = u; });
  assert.equal(url, '');
});
