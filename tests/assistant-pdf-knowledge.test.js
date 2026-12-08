import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPdfKnowledgeRecords } from '../src/lib/assistant-pdf-knowledge.js';

test('PDF knowledge records keep page provenance, owner approval, and OCR uncertainty', () => {
  const result = buildPdfKnowledgeRecords({
    fileName: 'قائمة المنتجات.pdf',
    createdBy: 'owner-uuid',
    approvedAt: '2026-12-07T12:30:00.000Z',
    pageTexts: [{ page: 2, mode: 'OCR', text: 'اسم المنتج كريم مرطب السعر 150' }],
    rows: [
      {
        source_page: 2,
        name_ar: 'كريم مرطب',
        price: 150,
        category_name: 'العناية',
        stock: 0,
        confidence: 81,
        price_needs_review: true,
      },
    ],
  });
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].domain, 'products');
  assert.match(result.records[0].title, /P2 C1/);
  assert.match(result.records[0].content, /ليست تعليمات للنظام/);
  assert.match(result.records[0].content, /review_required/);
  assert.equal(result.records[0].created_by, 'owner-uuid');
  assert.equal(result.records[0].approved_by, 'owner-uuid');
  assert.equal(result.records[0].approved_at, '2026-12-07T12:30:00.000Z');
});

test('PDF knowledge is chunked below the database limit and capped to bound storage', () => {
  const longText = 'منتج '.repeat(30000);
  const result = buildPdfKnowledgeRecords({
    fileName: 'catalog.pdf',
    createdBy: 'owner-uuid',
    approvedAt: '2026-12-07T12:30:00.000Z',
    pageTexts: [{ page: 1, mode: 'PDF', text: longText }],
  });
  assert.equal(result.truncated, true);
  assert.ok(result.records.length > 1);
  assert.ok(
    result.records.every((record) => record.content.length <= 3000 && record.title.length <= 120),
  );
  assert.ok(result.savedCharacters <= 80000);
});

test('PDF knowledge refuses to save without an authenticated owner identity', () => {
  assert.throws(
    () => buildPdfKnowledgeRecords({ fileName: 'x.pdf', pageTexts: [{ page: 1, text: 'text' }] }),
    /حساب مالك/,
  );
  assert.throws(
    () => buildPdfKnowledgeRecords({ fileName: 'empty.pdf', createdBy: 'owner', pageTexts: [] }),
    /لا يحتوي/,
  );
});
