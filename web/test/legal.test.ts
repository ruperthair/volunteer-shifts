import assert from 'node:assert/strict';
import { test } from 'node:test';
import { legalPages } from '../legal.ts';

const config = { organisationName: 'Example <Volunteers>', contactEmail: 'shifts@example.org', region: 'eu-west-2' };

test('both pages are filled in, escaped, with no placeholder left', () => {
  const pages = legalPages(config);
  for (const html of Object.values(pages)) {
    assert.doesNotMatch(html, /\{\{/);
    assert.match(html, /Example &#60;Volunteers&#62;/);
    assert.match(html, /mailto:shifts@example\.org/);
  }
  assert.match(pages['privacy.html'], /London \(UK\)/);
  assert.match(pages['privacy.html'], /calendar invites/);
});

test('a missing organisation or contact email stops the build', () => {
  assert.throws(() => legalPages({ ...config, organisationName: '' }), /organisationName/);
  assert.throws(() => legalPages({ ...config, contactEmail: undefined }), /contactEmail/);
});
