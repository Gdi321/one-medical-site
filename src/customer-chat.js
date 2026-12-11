import {
  prepareAssistantAttachments,
  buildAssistantMessageContent,
  limitAssistantHistoryImages,
} from './lib/assistant-attachments.js';
import { startAssistantVoice } from './lib/assistant-voice.js';
export function createCustomerChat({
  esc,
  fmt,
  productImage,
  placeholder,
  whatsappUrl,
  supabase,
  isConfigured,
  icons,
}) {
  // Start a fresh context after the legacy v2 history; leave that session data untouched until the tab closes.
  const KEY = 'one-medical-customer-chat-v3',
    LIMIT = 8,
    GREETING =
      'أهلًا بيك في One Medical. اسألني عن المنتجات أو العروض أو طريقة الطلب، وهساعدك بالمعلومات المتاحة.',
    PROMPTS = [
      'إيه العروض الحالية؟',
      'عايز منتجات العناية بالبشرة',
      'إزاي أسجل صيدلية؟',
      'كام منتج متاح؟',
    ];
  const s = {
    messages: [],
    loaded: false,
    busy: false,
    open: false,
    controller: null,
    seq: 0,
    escape: false,
    attachments: [],
  };
  const list = () => document.getElementById('customer-ai-messages'),
    next = () => 'm' + Date.now().toString(36) + (s.seq++).toString(36);
  const luhn = (t) => {
    const runs = String(t || '').match(/(?:^|\D)(?:\d[ -]?){15,19}(?=\D|$)/g) || [];
    return runs.some((r) => {
      const d = r.replace(/\D/g, '');
      if (d.length < 15 || d.length > 19) return false;
      let sum = 0,
        alt = false;
      for (let i = d.length - 1; i >= 0; i--) {
        let n = Number(d[i]);
        if (alt) {
          n *= 2;
          if (n > 9) n -= 9;
        }
        sum += n;
        alt = !alt;
      }
      return sum % 10 === 0;
    });
  };
  const privateText = (t) =>
    luhn(t) ||
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(t) ||
    /(?:\+?20[\s-]?)?0?1[0125](?:[\s-]?\d){8}\b/.test(t) ||
    /\b\d{14}\b/.test(t) ||
    /(?:اسمي|my name is|عنواني|رقم قومي|كلمة المرور|كلمة السر|api[_ -]?key|bearer\s+)/i.test(t);
  const clean = (rows) =>
    Array.isArray(rows)
      ? rows
          .slice(0, 6)
          .filter((p) => p && typeof p.id === 'string')
          .map((p) => ({
            id: p.id,
            image_path: typeof p.image_path === 'string' ? p.image_path : null,
            name: String(p.name || 'منتج').slice(0, 180),
            price_egp: p.price_egp == null ? null : Number(p.price_egp),
            regular_price_egp: p.regular_price_egp == null ? null : Number(p.regular_price_egp),
            available_stock: Number(p.available_stock) || 0,
          }))
      : [];
  function load() {
    try {
      const v = JSON.parse(sessionStorage.getItem(KEY) || '[]');
      s.messages = Array.isArray(v)
        ? v
            .slice(-30)
            .filter(
              (m) =>
                m &&
                ['user', 'assistant', 'notice'].includes(m.role) &&
                typeof m.id === 'string' &&
                typeof m.content === 'string' &&
                !(m.role === 'user' && privateText(m.content)),
            )
            .map((m) => ({
              ...m,
              content: m.content.slice(0, 8000),
              products: clean(m.products),
              retryText: null,
            }))
        : [];
    } catch {
      s.messages = [];
    }
  }
  function persist() {
    try {
      sessionStorage.setItem(
        KEY,
        JSON.stringify(
          s.messages
            .filter((m) => !m.pending && !(m.role === 'user' && privateText(m.content)))
            .slice(-30)
            .map((m) => ({
              id: m.id,
              role: m.role,
              content: String(m.content || '').slice(0, 8000),
              products: clean(m.products),
              status: m.status || '',
            })),
        ),
      );
    } catch {}
  }
  function card(p) {
    if (!p || typeof p.id !== 'string') return '';
    const price = p.price_egp == null ? NaN : Number(p.price_egp),
      regular = p.regular_price_egp == null ? NaN : Number(p.regular_price_egp),
      href = '/product/' + encodeURIComponent(p.id);
    return (
      '<article class="cc-product"><a class="cc-product-img" href="' +
      href +
      '"><img src="' +
      esc(productImage(p)) +
      '" alt="" loading="lazy" onerror="this.src=\'' +
      placeholder +
      '\'"></a><div><a class="cc-product-name" href="' +
      href +
      '">' +
      esc(p.name) +
      '</a><div class="cc-product-price"><strong>' +
      (Number.isFinite(price) ? fmt(price) : 'السعر غير متاح') +
      '</strong>' +
      (Number.isFinite(regular) && regular > price ? '<del>' + fmt(regular) + '</del>' : '') +
      '</div><small class="' +
      (p.available_stock > 0 ? 'cc-in' : 'cc-out') +
      '">' +
      (p.available_stock > 0 ? 'متوفر' : 'التوافر يتأكد عند الطلب') +
      '</small></div><button class="cc-add" type="button" data-action="add-cart" data-id="' +
      esc(p.id) +
      '" aria-label="أضف ' +
      esc(p.name) +
      ' للطلب">＋</button></article>'
    );
  }
  function node(m) {
    let h =
      '<div class="ai-message ' +
      (m.role === 'user'
        ? 'ai-message-user'
        : m.role === 'notice'
          ? 'cc-notice'
          : 'ai-message-assistant') +
      (m.status === 'error' ? ' cc-error' : '') +
      (m.status === 'blocked' ? ' cc-blocked' : '') +
      '" data-chat-id="' +
      esc(m.id) +
      '">';
    if (m.pending && !m.content) h += '<span class="cc-typing"><i></i><i></i><i></i></span>';
    else {
      h +=
        '<div class="cc-text">' +
        esc(String(m.content || '').replace(/\\n/g, '\n')).replace(
          /\*\*([^*\n]{1,160})\*\*/g,
          '<strong>$1</strong>',
        ) +
        '</div>';
      if (m.products?.length)
        h += '<div class="cc-products">' + clean(m.products).map(card).join('') + '</div>';
      if (m.status === 'error') {
        const wa = whatsappUrl('مرحبًا، محتاج مساعدة من موظف في One Medical.');
        h += wa
          ? '<a class="cc-handoff" href="' +
            esc(wa) +
            '" target="_blank" rel="noopener noreferrer">تحويل لموظف عبر واتساب</a>'
          : '<a class="cc-handoff" href="#contact">تواصل مع فريق الشركة</a>';
        if (m.retryText)
          h +=
            '<button class="cc-retry" data-action="chat-retry" data-chat-id="' +
            esc(m.id) +
            '">إعادة المحاولة</button>';
      }
    }
    if (m.attachments?.length)
      h +=
        '<div class="cc-attachments">' +
        m.attachments
          .map((f) =>
            f.kind === 'image'
              ? '<img src="' + esc(f.dataUrl) + '" alt="صورة مرفقة">'
              : '<span>📄 ' + esc(f.name) + '</span>',
          )
          .join('') +
        '</div>';
    if (m.role === 'assistant' && !m.pending)
      h +=
        '<div class="ai-message-tools"><button type="button" data-action="chat-copy" data-chat-id="' +
        esc(m.id) +
        '">نسخ</button><button type="button" data-action="chat-speak" data-chat-id="' +
        esc(m.id) +
        '">استمع</button></div>';
    return h + '</div>';
  }
  function renderAttachmentPreview() {
    const el = document.getElementById('customer-ai-attachment-preview');
    if (!el) return;
    el.hidden = !s.attachments.length;
    el.innerHTML = s.attachments
      .map(
        (f, i) =>
          '<div class="ai-attachment-chip">' +
          (f.kind === 'image'
            ? '<img src="' + esc(f.dataUrl) + '" alt="معاينة">'
            : '<span>📄</span>') +
          '<span>' +
          esc(f.name) +
          '</span><button type="button" data-action="chat-attachment-remove" data-attachment-index="' +
          i +
          '" aria-label="إزالة المرفق">×</button></div>',
      )
      .join('');
  }
  function render() {
    const el = list();
    if (!el) return;
    const h = [
      node({ id: 'greeting', role: 'assistant', content: GREETING }),
      ...s.messages.map(node),
    ];
    if (!s.messages.some((m) => m.role === 'user'))
      h.push(
        '<div class="cc-chips">' +
          PROMPTS.map(
            (p) =>
              '<button class="cc-chip" data-action="chat-chip" data-prompt="' +
              esc(p) +
              '">' +
              esc(p) +
              '</button>',
          ).join('') +
          '</div>',
      );
    el.innerHTML = h.join('');
    el.scrollTop = el.scrollHeight;
    renderAttachmentPreview();
  }
  function setBusy(v) {
    s.busy = v;
    const f = document.querySelector('.customer-ai-form');
    if (f) {
      f.querySelector('[type=submit]').hidden = v;
      f.querySelector('.cc-stop').hidden = !v;
    }
    list()?.setAttribute('aria-busy', String(v));
  }
  function history() {
    const h = limitAssistantHistoryImages(
      s.messages
        .filter(
          (m) =>
            ['user', 'assistant'].includes(m.role) &&
            !m.pending &&
            !m.failed &&
            m.status !== 'error' &&
            String(m.content || '').trim(),
        )
        .map((m) => ({ role: m.role, content: m.apiContent || m.content.slice(0, 1200) })),
    ).slice(-LIMIT);
    while (h.length && h[0].role !== 'user') h.shift();
    return h;
  }
  async function request(messages, signal, onDelta) {
    const headers = { 'Content-Type': 'application/json' };
    if (isConfigured)
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token)
          headers.Authorization = 'Bearer ' + data.session.access_token;
      } catch {}
    const post = (stream) =>
      fetch('/api/ai/chat', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        signal,
        body: JSON.stringify({ mode: 'customer', messages, stream }),
      });
    let r = await post(true);
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      throw Object.assign(new Error(e.error || 'مش قادر أوصل للمساعد دلوقتي.'), {
        status: r.status,
      });
    }
    if (!(r.headers.get('content-type') || '').includes('text/event-stream')) {
      const j = await r.json();
      if (!j?.answer) throw Error('الرد مكتملش. جرّب تاني.');
      return { answer: j.answer, products: clean(j.products) };
    }
    const reader = r.body?.getReader();
    if (!reader) throw Error('المتصفح لم يستطع استقبال الرد.');
    const d = new TextDecoder();
    let buf = '',
      answer = '',
      cards = [],
      failed = false;
    const consume = (b) => {
      const line = b.split('\n').find((x) => x.startsWith('data:'));
      if (!line) return;
      const raw = line.slice(5).trim();
      if (!raw || raw === '[DONE]') return;
      try {
        const c = JSON.parse(raw);
        if (c.error) failed = true;
        if (typeof c.delta === 'string') {
          answer += c.delta;
          onDelta(answer);
        }
        if (Array.isArray(c.products)) cards = clean(c.products);
      } catch {}
    };
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += d.decode(value, { stream: true });
        const blocks = buf.split('\n\n');
        buf = blocks.pop() || '';
        blocks.forEach(consume);
      }
      buf += d.decode();
      if (buf.trim()) consume(buf);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      failed = true;
    }
    if (!failed && answer.trim()) return { answer: answer.trim(), products: cards };
    if (failed && answer.trim())
      return {
        answer: answer.trim() + '\n\nالاتصال اتقطع، والرد المعروض هو الجزء الذي وصل فقط.',
        products: cards,
      };
    r = await post(false);
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      throw Error(e.error || 'تعذر استكمال الرد.');
    }
    const j = await r.json();
    if (j?.answer) return { answer: j.answer, products: clean(j.products) };
    if (answer.trim())
      return {
        answer: answer + '\n\nالاتصال اتقطع، والرد المعروض هو الجزء الذي وصل فقط.',
        products: cards,
      };
    throw Error('الرد مكتملش. جرّب تاني.');
  }
  async function send(raw, attachments = []) {
    const text = String(raw || '')
      .trim()
      .slice(0, 1200);
    if ((!text && !attachments.length) || s.busy) return;
    const parts = buildAssistantMessageContent(text, attachments);
    const apiContent = attachments.length ? parts : text;
    const user = {
        id: next(),
        role: 'user',
        content: text || (attachments.some((f) => f.kind === 'image') ? 'صورة مرفقة' : 'ملف مرفق'),
        apiContent,
        attachments,
      },
      answer = { id: next(), role: 'assistant', content: '', pending: true };
    s.messages.push(user, answer);
    setBusy(true);
    render();
    const controller = new AbortController();
    s.controller = controller;
    try {
      const r = await request(history(), controller.signal, (p) => {
        answer.content = p;
        render();
      });
      Object.assign(answer, {
        content: r.answer,
        products: r.products,
        pending: false,
        status: 'ok',
      });
    } catch (e) {
      if (e.name === 'AbortError') {
        if (answer.content)
          Object.assign(answer, {
            pending: false,
            status: 'stopped',
            content: answer.content + '\n\n(تم إيقاف الرد)',
          });
        else {
          s.messages = s.messages.filter((m) => m.id !== answer.id);
          user.failed = true;
        }
      } else if (e.status === 422) {
        s.messages = s.messages.filter((m) => m.id !== answer.id);
        Object.assign(user, {
          content: 'تم إخفاء الرسالة لحماية خصوصيتك.',
          status: 'blocked',
          failed: true,
        });
        s.messages.push({ id: next(), role: 'notice', content: e.message });
      } else {
        s.messages = s.messages.filter((m) => m.id !== answer.id);
        user.failed = true;
        s.messages.push({
          id: next(),
          role: 'assistant',
          content: e.message || 'حصلت مشكلة بسيطة. جرّب تاني.',
          status: 'error',
          retryText: text,
          userId: user.id,
        });
      }
    } finally {
      s.controller = null;
      setBusy(false);
      persist();
      render();
    }
  }
  async function submit(form) {
    const input = form.elements.message,
      t = String(input.value || '').trim(),
      attachments = s.attachments.slice();
    if ((!t && !attachments.length) || s.busy) return;
    input.value = '';
    s.attachments = [];
    renderAttachmentPreview();
    await send(t, attachments);
    input.focus();
  }
  function open() {
    s.open = true;
    const w = document.getElementById('customer-ai-widget');
    if (w) {
      w.hidden = false;
      w.setAttribute('aria-hidden', 'false');
    }
    document.querySelector('.customer-ai-launcher')?.setAttribute('aria-expanded', 'true');
    document.getElementById('customer-ai-input')?.focus();
  }
  function close() {
    s.open = false;
    const w = document.getElementById('customer-ai-widget');
    if (w) {
      w.hidden = true;
      w.setAttribute('aria-hidden', 'true');
    }
    document.querySelector('.customer-ai-launcher')?.setAttribute('aria-expanded', 'false');
  }
  function reset() {
    s.controller?.abort();
    s.controller = null;
    s.messages = [];
    s.attachments = [];
    setBusy(false);
    try {
      sessionStorage.removeItem(KEY);
    } catch {}
    render();
  }
  function markup() {
    const wa = whatsappUrl('مرحبًا، محتاج مساعدة من فريق One Medical.');
    return (
      '<button class="customer-ai-launcher" type="button" data-action="customer-chat-open" aria-controls="customer-ai-widget" aria-expanded="false"><span class="ai-sparkle-icon">✦</span><span>اسأل One Medical AI</span></button><section class="customer-ai-widget" id="customer-ai-widget" role="dialog" aria-label="مساعد العملاء" aria-modal="false" aria-hidden="true" hidden><div class="customer-ai-head"><div><b>مساعد One Medical</b><small>اسأل عن المنتجات والعروض وطريقة الطلب</small></div><div class="cc-head-actions">' +
      (wa
        ? '<a class="cc-head-btn" href="' +
          esc(wa) +
          '" target="_blank" rel="noopener noreferrer" aria-label="واتساب">' +
          icons.whatsapp +
          '</a>'
        : '') +
      '<button class="cc-head-btn" data-action="chat-reset" aria-label="محادثة جديدة">↻</button><button class="cc-head-btn" data-action="chat-expand" aria-label="تكبير المحادثة">⛶</button><button class="close-button" data-action="customer-chat-close" aria-label="إغلاق المحادثة">×</button></div></div><div class="ai-chat-messages customer-ai-messages" id="customer-ai-messages" role="log" aria-live="polite"></div><div class="ai-attachment-preview" id="customer-ai-attachment-preview" hidden></div><form class="ai-chat-form customer-ai-form" data-ai-form data-ai-mode="customer"><label class="ai-tool-button ai-attach-label" aria-label="إرفاق صورة أو ملف نصي"><input id="customer-ai-attachments" type="file" accept="image/jpeg,image/png,image/webp,.txt,.md,.csv,.json,.log" hidden>📎</label><input id="customer-ai-input" name="message" type="text" dir="auto" maxlength="1200" autocomplete="off" placeholder="اسأل عن منتج أو خدمة..." aria-label="رسالتك لمساعد العملاء"><button class="ai-tool-button" type="button" data-action="chat-voice" aria-label="إملاء صوتي">🎙</button><button class="ai-send-button" type="submit" aria-label="إرسال الرسالة">➤</button><button class="button button-soft cc-stop" type="button" data-action="chat-stop" hidden>إيقاف</button></form><p class="ai-chat-note">المساعد للاستفسار عن المنتجات والطلبات فقط، ولا يقدّم تشخيصًا أو وصفة علاج. مساعد ذكاء اصطناعي، وقد يخطئ؛ يُرجى مراجعة المعلومات المهمة. لا تكتب كلمات مرور أو بيانات شخصية هنا.</p></section>'
    );
  }
  function init() {
    if (!s.loaded) {
      load();
      s.loaded = true;
    }
    const picker = document.getElementById('customer-ai-attachments');
    if (picker && !picker.dataset.bound) {
      picker.dataset.bound = 'true';
      picker.addEventListener('change', async () => {
        try {
          s.attachments.push(...(await prepareAssistantAttachments(picker.files)));
          renderAttachmentPreview();
        } catch (error) {
          const note = document.querySelector('.customer-ai-widget .ai-chat-note');
          if (note) note.textContent = error.message || 'تعذر تجهيز المرفق.';
        } finally {
          picker.value = '';
        }
      });
    }
    render();
    setBusy(s.busy);
    if (s.open) open();
    if (!s.escape) {
      s.escape = true;
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && s.open && !document.querySelector('dialog[open]')) close();
      });
    }
  }
  async function handleAction(a, b) {
    switch (a) {
      case 'customer-chat-open':
        open();
        return true;
      case 'customer-chat-close':
        close();
        return true;
      case 'chat-chip':
        await send(b.dataset.prompt);
        return true;
      case 'chat-stop':
        s.controller?.abort();
        return true;
      case 'chat-reset':
        reset();
        return true;
      case 'chat-attachment-remove':
        s.attachments.splice(Number(b.dataset.attachmentIndex), 1);
        renderAttachmentPreview();
        return true;
      case 'chat-voice':
        startAssistantVoice(document.getElementById('customer-ai-input'), b);
        return true;
      case 'chat-copy': {
        const m = s.messages.find((x) => x.id === b.dataset.chatId);
        if (m?.content)
          try {
            await navigator.clipboard.writeText(m.content);
          } catch {}
        return true;
      }
      case 'chat-speak': {
        const m = s.messages.find((x) => x.id === b.dataset.chatId);
        if (m?.content && 'speechSynthesis' in window) {
          speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(m.content.slice(0, 5000));
          u.lang = 'ar-EG';
          speechSynthesis.speak(u);
        }
        return true;
      }
      case 'chat-expand': {
        const w = document.getElementById('customer-ai-widget');
        const expanded = w?.classList.toggle('customer-ai-widget-expanded') || false;
        if (w) {
          const button = w.querySelector('[data-action="chat-expand"]');
          if (button) {
            button.setAttribute('aria-label', expanded ? 'تصغير المحادثة' : 'تكبير المحادثة');
            button.setAttribute('aria-pressed', String(expanded));
          }
        }
        return true;
      }
      case 'chat-retry': {
        const m = s.messages.find((x) => x.id === b.dataset.chatId);
        if (m?.retryText) {
          const t = m.retryText;
          s.messages = s.messages.filter((x) => x.id !== m.id && x.id !== m.userId);
          await send(t);
        }
        return true;
      }
      default:
        return false;
    }
  }
  return { markup, init, submit, handleAction, reset };
}
