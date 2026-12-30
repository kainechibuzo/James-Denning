import { test } from 'node:test';
import assert from 'node:assert';
import { checkSiteHtmlQuality, siteQualityRetryMessage } from '../supabase/functions/_shared/jd-site-quality.mjs';

test('quality check catches generic copy', () => {
  const html = `<!doctype html><html><head><title>Test</title><meta name="viewport" content="width=device-width"></head><body><header></header><main><section id="hero"><h1>Your Company</h1></section></main><footer></footer></body></html>`;
  const result = checkSiteHtmlQuality(html);
  assert.ok(result.failed.some(r => r.id === 'generic-copy'), 'Should catch "Your Company" placeholder');
});

test('quality check catches emoji icons', () => {
  const html = `<!doctype html><html><head><title>Test</title><meta name="viewport" content="width=device-width"></head><body><header></header><main><section id="hero"><h1>🎉 Welcome</h1><button>🚀 Get Started</button></section></main><footer></footer></body></html>`;
  const result = checkSiteHtmlQuality(html);
  assert.ok(result.failed.some(r => r.id === 'emoji-icons'), 'Should catch emoji in headings/buttons');
});

test('quality check catches gradient hero', () => {
  const html = `<!doctype html><html><head><title>Test</title><meta name="viewport" content="width=device-width"><style>section{background:linear-gradient(135deg,blue,purple)}</style></head><body><header></header><main><section id="hero"><h1>Hero</h1></section></main><footer></footer></body></html>`;
  const result = checkSiteHtmlQuality(html);
  assert.ok(result.failed.some(r => r.id === 'gradient-hero'), 'Should catch gradient background in hero');
});

test('quality check catches missing semantic structure', () => {
  const html = `<!doctype html><html><head><title>Test</title><meta name="viewport" content="width=device-width"></head><body><div><h1>Test</h1></div></body></html>`;
  const result = checkSiteHtmlQuality(html);
  assert.ok(result.failed.some(r => r.id === 'missing-semantic-structure'), 'Should catch missing header/main/section/footer');
});

test('quality check catches too many shadows', () => {
  const html = `<!doctype html><html><head><title>Test</title><meta name="viewport" content="width=device-width"><style>.a{box-shadow:0 1px 2px}.b{box-shadow:0 2px 4px}.c{box-shadow:0 3px 6px}</style></head><body><header></header><main><section id="hero"><div class="a">A</div><div class="b">B</div><div class="c">C</div></section></main><footer></footer></body></html>`;
  const result = checkSiteHtmlQuality(html);
  assert.ok(result.failed.some(r => r.id === 'too-many-shadows'), 'Should catch more than 2 shadow styles');
});

test('quality check passes good HTML', () => {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Good Site</title><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap" rel="stylesheet"><style>body{font-size:17px;line-height:1.6}h1{font-size:48px}h2{font-size:32px}p{font-size:18px}</style></head><body><header style="padding:20px"><h1>Good Company</h1></header><main><section id="hero" style="display:grid;grid-template-columns:1fr 1fr;padding:80px 32px"><h2 style="font-size:48px">Real Headline Here</h2><p style="font-size:20px">Real description of what we do.</p></section><section id="features" style="padding:80px 32px"><h3>Features</h3><ul><li>Feature A</li><li>Feature B</li></ul></section></main><footer style="padding:40px 32px;background:#111;color:#fff"><p>© 2026 Good Company</p></footer></body></html>`;
  const result = checkSiteHtmlQuality(html);
  assert.ok(result.ok, `Good HTML should pass. Failed: ${result.failed.map(r => r.id).join(', ')}`);
});

test('retry message includes all failed rules', () => {
  const failed = [
    { id: 'emoji-icons', label: 'uses emoji as icons' },
    { id: 'gradient-hero', label: 'hero uses a generic gradient background' }
  ];
  const message = siteQualityRetryMessage(failed);
  assert.ok(message.includes('emoji-icons'), 'Should mention emoji-icons');
  assert.ok(message.includes('gradient-hero'), 'Should mention gradient-hero');
});
