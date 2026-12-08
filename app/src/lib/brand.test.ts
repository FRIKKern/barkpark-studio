import assert from 'node:assert/strict'
import {test} from 'node:test'
import {brandOf, brandStyle} from './brand.ts'

test('brand: no variables, no brand: the sign-in page keeps the neutral look', () => {
  const b = brandOf({})
  assert.deepEqual(brandStyle(b), {})
  assert.equal(b.logo, undefined)
  assert.equal(b.ssoProvider, undefined)
})

test('brand: a deployment names its logo, colours, fonts and SSO provider', () => {
  const b = brandOf({
    VITE_STUDIO_BRAND_LOGO: 'https://example.com/logo.svg',
    VITE_STUDIO_BRAND_NAME: 'Example',
    VITE_STUDIO_BRAND_INK: '#481125',
    VITE_STUDIO_BRAND_PAPER: '#fdf9f9',
    VITE_STUDIO_BRAND_FONT: '"PP Mori", system-ui, sans-serif',
    VITE_STUDIO_SSO_PROVIDER: 'Microsoft Entra ID',
    VITE_STUDIO_SSO_LOGO: 'microsoft',
  })
  assert.equal(b.logo, 'https://example.com/logo.svg')
  assert.equal(b.ssoLogo, 'microsoft')
  assert.equal(b.ssoProvider, 'Microsoft Entra ID')
  assert.deepEqual(brandStyle(b), {'--brand-ink': '#481125', '--brand-paper': '#fdf9f9', '--brand-font': '"PP Mori", system-ui, sans-serif'})
})

test('brand: a value that could break out of CSS or the URL is ignored', () => {
  const b = brandOf({
    VITE_STUDIO_BRAND_LOGO: 'javascript:alert(1)',
    VITE_STUDIO_BRAND_LOGO_DARK: 'https://x.test/a.svg) ; background:red',
    VITE_STUDIO_BRAND_INK: 'red; color: blue',
    VITE_STUDIO_BRAND_FONT: 'x; } body { display:none',
    VITE_STUDIO_SSO_LOGO: 'http://insecure.test/logo.svg',
  })
  assert.equal(b.logo, undefined)
  assert.equal(b.logoDark, undefined)
  assert.equal(b.ink, undefined)
  assert.equal(b.font, undefined)
  assert.equal(b.ssoLogo, undefined)
  assert.equal(brandOf({VITE_STUDIO_SSO_LOGO: '/brand/idp.svg'}).ssoLogo, '/brand/idp.svg')
})

test('brand: VITE_STUDIO_HIDE_CREDIT=1 drops the Barkpark Studio credit; unset or any other value keeps it', () => {
  assert.equal(brandOf({VITE_STUDIO_HIDE_CREDIT: '1'}).hideCredit, true)
  assert.equal(brandOf({}).hideCredit, false)
  assert.equal(brandOf({VITE_STUDIO_HIDE_CREDIT: 'yes'}).hideCredit, false)
})
