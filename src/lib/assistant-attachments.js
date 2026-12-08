const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const TEXT_EXTENSIONS = new Set(['txt', 'md', 'csv', 'json', 'log']);
const MAX_TEXT_BYTES = 180 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_DATA_URL_LENGTH = 1_350_000;

function readAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('تعذر قراءة الصورة.'));
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
    reader.readAsDataURL(blob);
  });
}

async function imageToDataUrl(file) {
  if (!IMAGE_TYPES.has(file.type) || file.size > MAX_IMAGE_BYTES)
    throw new Error('الصورة يجب أن تكون JPG أو PNG أو WebP وأقل من 10MB.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    const original = await readAsDataUrl(file);
    if (original.length > MAX_IMAGE_DATA_URL_LENGTH)
      throw new Error('حجم الصورة كبير. اختر صورة أصغر.');
    return original;
  }
  try {
    const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('المتصفح لا يدعم تجهيز الصورة.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.78));
    if (!blob) throw new Error('تعذر ضغط الصورة.');
    const dataUrl = await readAsDataUrl(blob);
    if (dataUrl.length > MAX_IMAGE_DATA_URL_LENGTH)
      throw new Error('الصورة ما زالت كبيرة بعد الضغط. اختر صورة أصغر.');
    return dataUrl;
  } finally {
    bitmap.close?.();
  }
}

export async function prepareAssistantAttachments(files = []) {
  const list = Array.from(files || []);
  if (list.length > 4) throw new Error('يمكن إرفاق 4 ملفات كحد أقصى في الرسالة.');
  const prepared = [];
  for (const file of list) {
    if (IMAGE_TYPES.has(file.type)) {
      prepared.push({
        kind: 'image',
        name: String(file.name || 'image').slice(0, 120),
        dataUrl: await imageToDataUrl(file),
      });
      continue;
    }
    const extension = String(file.name || '')
      .split('.')
      .pop()
      .toLowerCase();
    if (!TEXT_EXTENSIONS.has(extension) || file.size > MAX_TEXT_BYTES) {
      throw new Error('المرفقات المدعومة: صور JPG/PNG/WebP وملفات TXT/MD/CSV/JSON/LOG حتى 180KB.');
    }
    const text = await file.text();
    if (!text.trim()) throw new Error('الملف النصي فارغ.');
    prepared.push({
      kind: 'text',
      name: String(file.name || 'file').slice(0, 120),
      text: text.slice(0, 12000),
    });
  }
  return prepared;
}

export function buildAssistantMessageContent(message, attachments = []) {
  const textFiles = attachments
    .filter((item) => item.kind === 'text')
    .map((item) => '\n\n[محتوى الملف: ' + item.name + ']\n' + item.text + '\n[نهاية الملف]');
  const combinedText = [String(message || '').trim(), ...textFiles].filter(Boolean).join('');
  const text =
    combinedText.length > 12000
      ? combinedText.slice(0, 11950) + '\n[تم اختصار محتوى المرفقات لتناسب حد الرسالة]'
      : combinedText;
  const images = attachments.filter((item) => item.kind === 'image').slice(0, 2);
  return [
    ...(text ? [{ type: 'text', text }] : []),
    ...images.map((item) => ({
      type: 'image_url',
      image_url: { url: item.dataUrl, detail: 'auto' },
    })),
  ];
}

export function limitAssistantHistoryImages(messages = [], maxImages = 2) {
  const result = messages.map((message) => ({ ...message }));
  let remaining = Math.max(0, Math.min(2, Number(maxImages) || 0));
  for (let index = result.length - 1; index >= 0; index -= 1) {
    const message = result[index];
    if (!Array.isArray(message.content)) continue;
    message.content = message.content.filter((part) => {
      if (part?.type !== 'image_url') return true;
      if (remaining <= 0) return false;
      remaining -= 1;
      return true;
    });
  }
  return result.filter(
    (message) =>
      typeof message.content === 'string' ||
      (Array.isArray(message.content) && message.content.length > 0),
  );
}
