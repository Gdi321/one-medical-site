import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const seo = readFileSync(new URL('../api/seo.js', import.meta.url), 'utf8');

test('customer and admin assistants have separate UI modes and message histories', () => {
  assert.match(main, /assistantMessages = \{ admin: \[\], customer: \[\] \}/);
  assert.match(main, /data-ai-mode="admin"/);
  assert.match(main, /data-ai-mode="customer"/);
  assert.match(main, /id="admin-ai-messages"/);
  assert.match(main, /id="customer-ai-messages"/);
});

test('customer assistant is present on the public site and starts hidden', () => {
  assert.match(main, /customer-ai-launcher/);
  assert.match(main, /id="customer-ai-widget"[^>]*aria-hidden="true" hidden/);
  assert.match(main, /data-action="customer-chat-open"/);
  assert.match(main, /data-action="customer-chat-close"/);
});

test('admin login is not inside the three-dot menu', () => {
  assert.doesNotMatch(main, /<div class="site-more-menu">\s*<button data-action="admin-open">/);
  assert.match(main, /admin-login-shortcut/);
  assert.match(main, /<button class="text-link" data-action="admin-open">دخول الإدارة/);
});

test('assistant submit selects mode from its own form and only admin mode requests a session token', () => {
  assert.match(main, /const mode = form\.dataset\.aiMode === 'customer' \? 'customer' : 'admin'/);
  assert.match(main, /if \(mode === 'admin'\) \{\s*const \{ data \} = await supabase\.auth\.getSession\(\)/);
  assert.match(main, /JSON\.stringify\(\{\s*mode,\s*messages:/);
});

test('customer and admin chat layouts have narrow-screen responsive rules', () => {
  assert.match(styles, /\.customer-ai-widget/);
  assert.match(styles, /@media \(max-width: 700px\)[\s\S]*\.customer-ai-widget/);
  assert.match(styles, /#admin-panel \.ai-chat-form input \{ min-height: 42px; font-size: 16px; \}/);
  assert.match(styles, /Global responsive safety rails/);
  assert.match(styles, /\.table-wrap, \.table-scroll/);
});

test('product and category SEO pages also show customer chat and keep admin outside the three-dot menu', () => {
  assert.match(seo, /customer-ai-launcher/);
  assert.match(seo, /id="customer-ai-widget"/);
  assert.doesNotMatch(seo, /<details class="site-more">[\s\S]*?دخول الإدارة/);
  assert.match(seo, /admin-login-shortcut/);
  assert.match(main, /if \(routeParts\.length === 2 && \['product','category'\]\.includes\(routeParts\[0\]\)\) \{\s*setupSiteEvents\(\);/);
});


test('AI assistant branding, opposite-side controls, draggable WhatsApp and admin welcome entry', () => {
  assert.match(main, /اسأل One Medical AI/);
  assert.match(main, /header-whatsapp/);
  assert.match(main, /installFloatingWhatsAppDrag/);
  assert.match(main, /one-medical-whatsapp-position/);
  assert.match(main, /admin-ai-open/);
  assert.doesNotMatch(main, /\['ai','مساعد الإدارة','ai\.access'\]/);
  assert.match(main, /One Medical في خدمتك في الإدارة/);
  assert.match(styles, /\.customer-ai-launcher[\s\S]*inset-inline-end/);
  assert.match(styles, /\.floating-whatsapp \{ left: 18px/);
  assert.match(seo, /اسأل One Medical AI/);
});


test('customer assistant retries an interrupted stream using a complete non-streaming response', () => {
  assert.match(main, /sendAssistantRequest/);
  assert.match(main, /sendAssistantRequest\(false\)/);
  assert.match(main, /النموذج البديل لم يُرجع ردًا مكتملًا/);
  assert.match(main, /الاتصال اتقطع، والرد المعروض هو الجزء الذي وصل فقط/);
});
