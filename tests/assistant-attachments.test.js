import assert from 'node:assert/strict';
import {
  buildAssistantMessageContent,
  limitAssistantHistoryImages,
} from '../src/lib/assistant-attachments.js';
const image = { kind: 'image', name: 'photo.jpg', dataUrl: 'data:image/jpeg;base64,AAAA' };
const textFile = { kind: 'text', name: 'notes.txt', text: 'معلومة مهمة' };
const content = buildAssistantMessageContent('حلل الصورة', [textFile, image]);
assert.equal(content[0].type, 'text');
assert.match(content[0].text, /محتوى الملف: notes.txt/);
assert.match(content[0].text, /معلومة مهمة/);
assert.ok(content[0].text.length <= 12000);
assert.equal(content[1].type, 'image_url');
assert.equal(content[1].image_url.url, image.dataUrl);
const history = limitAssistantHistoryImages([
  { role: 'user', content: [{ type: 'image_url', image_url: { url: 'one' } }] },
  { role: 'assistant', content: 'رد' },
  {
    role: 'user',
    content: [
      { type: 'image_url', image_url: { url: 'two' } },
      { type: 'text', text: 'سؤال' },
    ],
  },
  { role: 'user', content: [{ type: 'image_url', image_url: { url: 'three' } }] },
]);
assert.equal(
  history
    .filter((m) => Array.isArray(m.content))
    .flatMap((m) => m.content)
    .filter((p) => p.type === 'image_url').length,
  2,
);
assert.equal(history[1].content[1].type, 'text');
console.log('Assistant attachment preparation and bounded image history checks passed.');
