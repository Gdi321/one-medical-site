import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const customerChat = readFileSync(new URL('../src/customer-chat.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const chatStyles = readFileSync(new URL('../src/customer-chat.css', import.meta.url), 'utf8');
const seo = readFileSync(new URL('../api/seo.js', import.meta.url), 'utf8');

test('customer and admin assistants have separate UI modes and message histories', () => {
  assert.match(main, /assistantMessages = \{ admin: \[\], customer: \[\] \}/);
  assert.match(main, /data-ai-mode="admin"/);
  assert.match(customerChat, /data-ai-mode="customer"/);
  assert.match(main, /id="admin-ai-messages"/);
  assert.match(customerChat, /customer-ai-messages/);
});

test('customer assistant is present on the public site and starts hidden', () => {
  assert.match(customerChat, /customer-ai-launcher/);
  assert.match(customerChat, /id="customer-ai-widget"/);
  assert.match(customerChat, /aria-hidden="true" hidden/);
  assert.match(customerChat, /data-action="customer-chat-open"/);
  assert.match(customerChat, /data-action="customer-chat-close"/);
});

test('admin login is not inside the three-dot menu', () => {
  assert.doesNotMatch(main, /<div class="site-more-menu">\s*<button data-action="admin-open">/);
  assert.match(main, /admin-login-shortcut/);
  assert.match(main, /<button class="text-link" data-action="admin-open">دخول الإدارة/);
});

test('assistant submit selects mode from its own form and only admin mode requests a session token', () => {
  assert.match(main, /const mode = form\.dataset\.aiMode === 'customer' \? 'customer' : 'admin'/);
  assert.match(
    main,
    /if \(mode === 'customer'\)\s*\{\s*await customerChat\.submit\(form\);\s*return;\s*\}/,
  );
  assert.match(
    main,
    /if \(mode === 'admin'\) \{\s*const \{ data \} = await supabase\.auth\.getSession\(\)/,
  );
  assert.match(main, /JSON\.stringify\(\{\s*mode,\s*messages:/);
});

test('customer and admin chat layouts have narrow-screen responsive rules', () => {
  assert.match(styles, /\.customer-ai-widget/);
  assert.match(styles, /@media \(max-width: 700px\)[\s\S]*\.customer-ai-widget/);
  assert.match(
    styles,
    /#admin-panel \.ai-chat-form input\s*\{\s*min-height:\s*42px;\s*font-size:\s*16px;\s*\}/,
  );
  assert.match(styles, /Global responsive safety rails/);
  assert.match(styles, /\.table-wrap\s*,\s*\.table-scroll/);
  assert.match(chatStyles, /\.cc-products/);
});

test('product and category SEO pages also show customer chat and keep admin outside the three-dot menu', () => {
  assert.match(seo, /customer-ai-launcher/);
  assert.match(seo, /id="customer-ai-widget"/);
  assert.doesNotMatch(seo, /<details class="site-more">[\s\S]*?دخول الإدارة/);
  assert.match(seo, /admin-login-shortcut/);
  assert.match(
    main,
    /if \(routeParts\.length === 2 && \['product',\s*'category'\]\.includes\(routeParts\[0\]\)\) \{\s*setupSiteEvents\(\);\s*customerChat\.init\(\);/,
  );
});

test('AI assistant branding, WhatsApp handoff, cart cards, privacy storage and admin welcome entry', () => {
  assert.match(customerChat, /اسأل One Medical AI/);
  assert.match(customerChat, /sessionStorage/);
  assert.match(main, /if \(event === 'SIGNED_IN'\) customerChat\.reset\(\);/);
  assert.match(customerChat, /data-action="add-cart"/);
  assert.match(customerChat, /تحويل لموظف عبر واتساب/);
  assert.match(main, /header-whatsapp/);
  assert.match(main, /installFloatingWhatsAppDrag/);
  assert.match(main, /one-medical-whatsapp-position/);
  assert.match(main, /admin-ai-open/);
  assert.doesNotMatch(main, /\['ai','مساعد الإدارة','ai\.access'\]/);
  assert.match(main, /One Medical في خدمتك في الإدارة/);
  assert.match(styles, /\.customer-ai-launcher[\s\S]*inset-inline-end/);
  assert.match(styles, /\.floating-whatsapp\s*\{\s*left:\s*18px/);
  assert.match(seo, /اسأل One Medical AI/);
});

test('customer assistant handles JSON fast paths and recovers interrupted streams', () => {
  assert.match(customerChat, /text\/event-stream/);
  assert.match(customerChat, /post\(false\)/);
  assert.match(customerChat, /الاتصال اتقطع، والرد المعروض هو الجزء الذي وصل فقط/);
});

test('both assistants use reliable Arabic speech input and accessible expand controls', async () => {
  const voice = readFileSync(new URL('../src/lib/assistant-voice.js', import.meta.url), 'utf8');
  assert.match(
    customerChat,
    /startAssistantVoice\(document\.getElementById\('customer-ai-input'\),\s*b\)/,
  );
  assert.match(voice, /SpeechRecognition \|\| window\.webkitSpeechRecognition/);
  assert.match(voice, /recognition\.lang = 'ar-EG'/);
  assert.match(voice, /recognition\.onerror/);
  assert.match(voice, /not-allowed/);
  assert.match(voice, /audio-capture/);
  assert.match(voice, /data-action="ai-expand-toggle"/);
  assert.match(voice, /ai-chat-expanded/);
  assert.match(customerChat, /aria-pressed/);
});

test('legacy customer chat history is not reused and admin voice handlers are centralized', () => {
  assert.match(customerChat, /one-medical-customer-chat-v3/);
  assert.doesNotMatch(customerChat, /one-medical-customer-chat-v2/);
  assert.doesNotMatch(main, /function startAssistantVoice\(/);
  assert.doesNotMatch(main, /data-action === 'ai-voice'/);
  assert.doesNotMatch(main, /data-action === 'ai-expand-toggle'/);
  assert.doesNotMatch(main, /data-action === 'ai-collapse-toggle'/);
});

test('assistant mobile viewport controls and Google/Facebook identity styling are present', () => {
  assert.match(chatStyles, /safe-area-inset-top/);
  assert.match(chatStyles, /100dvh|76dvh/);
  assert.match(
    chatStyles,
    /customer-ai-widget\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/,
  );
  assert.match(chatStyles, /social-auth-button\[data-provider=['"]google['"]\]/);
  assert.match(chatStyles, /conic-gradient/);
  assert.match(chatStyles, /social-auth-button\[data-provider=['"]facebook['"]\]/);
  assert.match(chatStyles, /#1877f2/);
  assert.match(chatStyles, /ai-attach-label::before/);
  assert.match(chatStyles, /ai-spinner/);
});

test('completed customer orders prompt customers to rate purchased products', () => {
  assert.ok(main.includes('data-action="review-product"'));
  assert.ok(main.includes('طلبك اكتمل. افتح «طلباتي»'));
  assert.ok(main.includes("payload.new.status === 'completed'"));
});

test(
  'owner PDF import refreshes the authenticated profile before enforcing owner-only access',
  () => {
    assert.ok(main.includes('profile = await getProfile(session.user.id)'));
    assert.ok(main.includes("profile?.role !== 'owner'"));
  },
);

test(
  'customer order notifications subscribe after session restore and sign-in, then clean up on sign-out',
  () => {
    assert.ok(
      main.includes(
        'profile = await getProfile(session.user.id);\n        subscribeToCustomerOrderUpdates();',
      ),
    );
    assert.ok(
      main.includes(
        'profile = await getProfile(nextSession.user.id);\n      subscribeToCustomerOrderUpdates();',
      ),
    );
    assert.ok(main.includes('unsubscribeFromCustomerOrderUpdates();\n    profile = null;'));
  },
);
