let activeRecognition = null;
let activeButton = null;

function voiceStatus(button, message) {
  const root = button?.closest('.ai-chat, .customer-ai-widget');
  const note = root?.querySelector('.ai-chat-note');
  if (note && message) note.textContent = message;
}

function finishVoice() {
  activeButton?.classList.remove('is-recording');
  activeButton?.setAttribute('aria-pressed', 'false');
  if (activeButton) activeButton.title = 'إملاء صوتي';
  activeRecognition = null;
  activeButton = null;
}

export function startAssistantVoice(input, button) {
  if (activeRecognition) {
    if (activeButton === button) {
      try {
        activeRecognition.stop();
      } catch {}
      return;
    }
    try {
      activeRecognition.abort();
    } catch {}
    finishVoice();
  }

  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    voiceStatus(
      button,
      'الإملاء الصوتي غير مدعوم في هذا المتصفح. افتح الموقع في Chrome أو Edge واسمح باستخدام الميكروفون.',
    );
    return;
  }
  if (!window.isSecureContext && !['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    voiceStatus(button, 'يلزم فتح الموقع عبر اتصال HTTPS حتى يعمل الميكروفون.');
    return;
  }
  if (!input) {
    voiceStatus(button, 'خانة الكتابة غير متاحة حاليًا. أغلق المساعد وافتحه مرة أخرى.');
    return;
  }

  const recognition = new Recognition();
  activeRecognition = recognition;
  activeButton = button;
  recognition.lang = 'ar-EG';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  let finalText = '';
  const baseText = String(input.value || '').trim();

  button?.classList.add('is-recording');
  button?.setAttribute('aria-pressed', 'true');
  if (button) button.title = 'إيقاف التسجيل';
  voiceStatus(button, 'اتكلم الآن… اضغط على الميكروفون مرة أخرى لإيقاف التسجيل.');

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const transcript = event.results[i]?.[0]?.transcript || '';
      if (event.results[i].isFinal) finalText += transcript;
      else interim += transcript;
    }
    const preview = [finalText, interim].filter(Boolean).join(' ').trim();
    if (preview) {
      input.value = [baseText, preview].filter(Boolean).join(' ').trim();
      if (interim) input.dataset.voiceInterim = preview;
      else delete input.dataset.voiceInterim;
    }
  };
  recognition.onerror = (event) => {
    const messages = {
      'not-allowed': 'إذن الميكروفون مرفوض. افتح إعدادات الموقع بجوار العنوان واسمح بالميكروفون.',
      'service-not-allowed': 'خدمة الإملاء الصوتي محظورة من المتصفح أو الجهاز.',
      'audio-capture': 'لم يتم العثور على ميكروفون متاح. تحقق من توصيله وإعدادات الصوت.',
      'no-speech': 'لم نلتقط صوتًا. قرّب الميكروفون وتحدث بوضوح ثم حاول مرة أخرى.',
      network: 'تعذر الاتصال بخدمة التعرف على الصوت. تحقق من الإنترنت وحاول مجددًا.',
      aborted: 'تم إيقاف التسجيل.',
    };
    voiceStatus(
      button,
      messages[event.error] || 'تعذر تشغيل الميكروفون. تحقق من إذن المتصفح ثم حاول مرة أخرى.',
    );
  };
  recognition.onend = () => {
    if (activeRecognition === recognition) finishVoice();
    if (finalText.trim())
      voiceStatus(button, 'تم إدراج الكلام في خانة الرسالة. راجعه ثم اضغط إرسال.');
  };
  try {
    recognition.start();
  } catch {
    finishVoice();
    voiceStatus(button, 'المتصفح لم يبدأ التسجيل. انتظر لحظة ثم حاول مرة أخرى.');
  }
}

// Handle the admin assistant controls before the older delegated handler.
document.addEventListener(
  'click',
  (event) => {
    const button = event.target.closest?.(
      '[data-action="ai-voice"], [data-action="ai-expand-toggle"], [data-action="ai-collapse-toggle"]',
    );
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();

    if (button.dataset.action === 'ai-voice') {
      const input = button
        .closest('.ai-chat')
        ?.querySelector('input[name="message"], textarea[name="message"]');
      startAssistantVoice(input, button);
      return;
    }

    const panel = button.closest('.ai-chat');
    if (!panel) return;
    if (button.dataset.action === 'ai-expand-toggle') {
      const expanded = panel.classList.toggle('ai-chat-expanded');
      panel.classList.remove('ai-chat-collapsed');
      button.setAttribute('aria-label', expanded ? 'تصغير المحادثة' : 'تكبير المحادثة');
      button.setAttribute('aria-pressed', String(expanded));
      const collapse = panel.querySelector('[data-action="ai-collapse-toggle"]');
      if (collapse) collapse.setAttribute('aria-label', 'تصغير محتوى المحادثة');
    } else {
      const collapsed = panel.classList.toggle('ai-chat-collapsed');
      button.setAttribute('aria-label', collapsed ? 'استعادة المحادثة' : 'تصغير المحادثة');
      button.setAttribute('aria-pressed', String(collapsed));
    }
  },
  true,
);
