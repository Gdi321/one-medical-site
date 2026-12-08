import * as pdfjs from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createWorker } from 'tesseract.js';

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const digitMap = Object.fromEntries(
  '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.split('').map((digit, index) => [digit, String(index % 10)]),
);
const cleanDigits = (value) => String(value || '').replace(/[٠-٩۰-۹]/g, (digit) => digitMap[digit]);
const normalizeArabic = (value) =>
  String(value || '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();

function tokenCenter(word) {
  return { x: (word.x0 + word.x1) / 2, y: (word.y0 + word.y1) / 2 };
}

function isNumberToken(value) {
  const token = cleanDigits(value).replace(/[^\d.,٫٬]/g, '');
  return /^[\d]+(?:[.,٫٬][\d]+)*$/.test(token);
}

function parsePrice(value) {
  let token = cleanDigits(value).replace(/[^\d.,٫٬]/g, '');
  if (!token) return null;
  token = token.replace(/٬/g, ',').replace(/٫/g, '.');
  const lastComma = token.lastIndexOf(',');
  const lastDot = token.lastIndexOf('.');
  if (lastComma > lastDot) {
    const decimals = token.length - lastComma - 1;
    token =
      decimals > 0 && decimals <= 2
        ? `${token.slice(0, lastComma).replace(/[,.]/g, '')}.${token.slice(lastComma + 1)}`
        : token.replace(/,/g, '');
  } else if (lastDot >= 0) {
    token = token.slice(0, lastDot).replace(/[,.]/g, '') + token.slice(lastDot);
  } else token = token.replace(/,/g, '');
  const price = Number(token);
  return Number.isFinite(price) && price > 0 && price <= 10000000 ? price : null;
}

function createNativeWords(items, viewport) {
  const words = [];
  for (const item of items) {
    const text = String(item.str || '').trim();
    if (!text) continue;
    const [x, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const height = Math.max(Number(item.height) || Math.abs(Number(item.transform[3])) || 7, 5);
    words.push({
      text,
      x0: x,
      x1: x + Math.max(Number(item.width) || 1, 1),
      y0: baseline - height,
      y1: baseline,
      confidence: 99,
      source: 'pdf-text',
    });
  }
  return words;
}

function inferCategory(name, categories) {
  const value = normalizeArabic(name).toLowerCase();
  const rules = [
    {
      test: /طبي|الحقن|حقنه|سرنج|جوانتي|كمام|شاش|ضماد|جهاز|سكر|ترمومتر|قياس|ميزان|مطهر|كحول|محلول|مستلزمات|حجامه|انفيه|نيزل|شفاط|مشرط|اختبار حمل|مكركروم|ملح انجليزي|ينسون|يانسون/,
      category: /طبي|مستلزمات/,
    },
    {
      test: /كريم|شعر|شامبو|غسول|مرطب|واقي|جل|زيت|سيروم|صابون|لوشن|بلسم|بشرة|عناية|فازلين|ورنيش|نيفيا|هير/,
      category: /بشرة|عناية|شعر|skin/,
    },
  ];
  const rule = rules.find((candidate) => candidate.test.test(value));
  if (rule) {
    const match = categories.find((category) =>
      rule.category.test(normalizeArabic(category.name_ar)),
    );
    if (match) return match.name_ar;
  }
  const beauty = categories.find((category) =>
    /تجميل|عطور|beauty/.test(normalizeArabic(category.name_ar)),
  );
  return beauty?.name_ar || categories[0]?.name_ar || '';
}

function detectHeaders(words, width, height) {
  const headers = [];
  for (const word of words) {
    const text = normalizeArabic(word.text);
    if (!/مستهلك/.test(text)) continue;
    const center = tokenCenter(word);
    if (center.y > height * 0.48) continue;
    const side = center.x < width / 2 ? 'left' : 'right';
    const halfStart = side === 'left' ? 0 : width / 2;
    const halfEnd = side === 'left' ? width / 2 : width;
    const nameHeader = words
      .filter((candidate) => {
        const candidateText = normalizeArabic(candidate.text);
        const candidateCenter = tokenCenter(candidate);
        return (
          candidateCenter.x >= halfStart &&
          candidateCenter.x < halfEnd &&
          candidateCenter.y <= height * 0.48 &&
          /اسم|الصنف|المنتج/.test(candidateText)
        );
      })
      .sort(
        (a, b) => Math.abs(tokenCenter(a).y - center.y) - Math.abs(tokenCenter(b).y - center.y),
      )[0];
    headers.push({
      side,
      priceX: center.x,
      y: center.y,
      nameX: nameHeader ? nameHeader.x0 - 4 : null,
    });
  }
  return headers;
}

function detectTwoColumnCatalog(words, width, height, headers, layoutHints) {
  const numericFloor = height * 0.15;
  const sideEvidence = ['left', 'right'].map((side) => {
    const detected = headers.find((header) => header.side === side);
    const hint = detected || layoutHints[side];
    const priceX = hint?.priceX ?? (side === 'left' ? width * 0.134 : width * 0.592);
    const nameFloor = side === 'left' ? width * 0.22 : width * 0.69;
    const nameCeiling = side === 'left' ? width / 2 : width;
    const nameCount = words.filter((word) => {
      const point = tokenCenter(word);
      return (
        point.y > numericFloor &&
        point.x >= nameFloor &&
        point.x < nameCeiling &&
        /[\u0600-\u06FFa-z]/i.test(word.text) &&
        !isNumberToken(word.text)
      );
    }).length;
    const priceCount = words.filter((word) => {
      const point = tokenCenter(word);
      return (
        point.y > numericFloor &&
        Math.abs(point.x - priceX) <= Math.max(10, width * 0.03) &&
        isNumberToken(word.text)
      );
    }).length;
    return { nameCount, priceCount };
  });
  const bothNameColumns = sideEvidence.every(({ nameCount }) => nameCount >= 4);
  const bothPriceColumns = sideEvidence.every(({ priceCount }) => priceCount >= 3);
  return (
    bothNameColumns &&
    (bothPriceColumns ||
      headers.length > 0 ||
      sideEvidence.every(({ nameCount }) => nameCount >= 10))
  );
}

async function recognizePriceCell(pageCanvas, worker, layout, centerY, viewport, scale) {
  if (!pageCanvas || !worker || !Number.isFinite(layout.priceX))
    return { price: null, confidence: 0 };
  const sourceWidth = Math.max(18, Math.ceil(viewport.width * 0.052 * scale));
  const sourceHeight = Math.max(16, Math.ceil(viewport.height * 0.018 * scale));
  const targetScale = 3;
  const crop = document.createElement('canvas');
  crop.width = sourceWidth * targetScale;
  crop.height = sourceHeight * targetScale;
  const context = crop.getContext('2d', { willReadFrequently: true });
  const sourceX = Math.max(
    0,
    Math.min(pageCanvas.width - sourceWidth, Math.round(layout.priceX * scale - sourceWidth / 2)),
  );
  const sourceY = Math.max(
    0,
    Math.min(pageCanvas.height - sourceHeight, Math.round(centerY * scale - sourceHeight / 2)),
  );
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(
    pageCanvas,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    crop.width,
    crop.height,
  );
  try {
    const result = await worker.recognize(
      crop,
      {
        tessedit_pageseg_mode: '7',
        tessedit_char_whitelist: '0123456789.,',
        user_defined_dpi: '300',
      },
      { text: true },
    );
    const token = cleanDigits(result.data.text).replace(/[^\d.,]/g, '');
    return { price: parsePrice(token), confidence: Number(result.data.confidence) || 0 };
  } finally {
    crop.width = 0;
    crop.height = 0;
  }
}

async function extractRows(
  words,
  width,
  height,
  pageNumber,
  categories,
  layoutHints = {},
  options = {},
) {
  const headers = detectHeaders(words, width, height);
  const hasTwoColumns = detectTwoColumnCatalog(words, width, height, headers, layoutHints);
  const headerSides = new Set(headers.map((header) => header.side));
  const sides = hasTwoColumns || headers.length !== 1 ? ['left', 'right'] : [headers[0].side];
  const singleSide = !hasTwoColumns && sides.length === 1;
  const sideLayouts = sides.map((side) => {
    const detectedHeader = headers.find((item) => item.side === side) || null;
    const header = detectedHeader || layoutHints[side] || null;
    const leftSide = side === 'left';
    return {
      side,
      header,
      confirmed: Boolean(detectedHeader),
      halfStart: singleSide ? 0 : leftSide ? 0 : width / 2,
      halfEnd: singleSide ? width : leftSide ? width / 2 : width,
      priceX: header?.priceX ?? (leftSide ? width * 0.134 : width * 0.592),
      nameX: header?.nameX ?? (leftSide ? width * 0.195 : width * 0.665),
      headerY: header?.y ?? height * 0.1,
    };
  });
  const rows = [];
  for (const layout of sideLayouts) {
    const priceTolerance = Math.max(8, width * 0.019);
    const contentStartY = layout.confirmed
      ? layout.headerY + Math.max(4, height * 0.005)
      : height * 0.14;
    const nameWordsForSide = words.filter((word) => {
      const { x, y } = tokenCenter(word);
      const value = normalizeArabic(word.text);
      return (
        x >= layout.nameX &&
        x < layout.halfEnd &&
        y > contentStartY &&
        y < height * 0.94 &&
        /[\u0600-\u06FFa-z]/i.test(value) &&
        !/مستهلك|الخصم|الصنف|اسم|السعر|سعر|خصم/.test(value) &&
        !/^dl$/i.test(value)
      );
    });
    const priceWords = words
      .filter((word) => {
        const { x, y } = tokenCenter(word);
        return (
          x >= layout.halfStart &&
          x < layout.halfEnd &&
          y > contentStartY &&
          Math.abs(x - layout.priceX) <= priceTolerance &&
          isNumberToken(word.text)
        );
      })
      .sort((a, b) => tokenCenter(a).y - tokenCenter(b).y);
    const rowTolerance = Math.max(6, height * 0.009);
    const nameClusters = [];
    for (const word of [...nameWordsForSide].sort(
      (a, b) => tokenCenter(a).y - tokenCenter(b).y || tokenCenter(b).x - tokenCenter(a).x,
    )) {
      const point = tokenCenter(word);
      let cluster = nameClusters[nameClusters.length - 1];
      if (!cluster || Math.abs(point.y - cluster.centerY) > rowTolerance) {
        cluster = { words: [], centerY: point.y };
        nameClusters.push(cluster);
      }
      cluster.words.push(word);
      cluster.centerY =
        cluster.words.reduce((sum, item) => sum + tokenCenter(item).y, 0) / cluster.words.length;
    }

    const rowCandidates = nameClusters.map((cluster) => ({
      centerY: cluster.centerY,
      nameWords: cluster.words,
    }));
    for (const priceWord of priceWords) {
      const y = tokenCenter(priceWord).y;
      const matching = rowCandidates.reduce((best, candidate) => {
        const distance = Math.abs(candidate.centerY - y);
        return distance <= rowTolerance && (!best || distance < best.distance)
          ? { candidate, distance }
          : best;
      }, null);
      if (matching) {
        matching.candidate.priceWord = priceWord;
      } else if (y > height * 0.14) rowCandidates.push({ centerY: y, nameWords: [], priceWord });
    }

    rowCandidates.sort((a, b) => a.centerY - b.centerY);
    for (const [index, candidate] of rowCandidates.entries()) {
      if (options.onProgress && (index % 5 === 0 || index === rowCandidates.length - 1))
        options.onProgress(index + 1, rowCandidates.length);
      const nameTokens = candidate.nameWords
        .filter(
          (word) =>
            !isNumberToken(word.text) ||
            Math.abs(tokenCenter(word).x - layout.priceX) > priceTolerance,
        )
        .sort((a, b) => tokenCenter(b).x - tokenCenter(a).x);
      const name = [...new Set(nameTokens.map((word) => word.text.trim()).filter(Boolean))]
        .join(' ')
        .replace(/\s+/g, ' ')
        .replace(/^[،,.;:_-]+|[،,.;:_-]+$/g, '')
        .trim();
      const pagePrice = candidate.priceWord ? parsePrice(candidate.priceWord.text) : null;
      const cellResult = await recognizePriceCell(
        options.pageCanvas,
        options.worker,
        layout,
        candidate.centerY,
        { width, height },
        options.scale,
      );
      const price = cellResult.price || pagePrice || null;
      const priceConfidence = cellResult.price
        ? cellResult.confidence || 85
        : Number(candidate.priceWord?.confidence) || 0;
      if (!name && !price && !candidate.priceWord) continue;
      const confidenceParts = [
        ...nameTokens.map((word) => Number(word.confidence) || 0),
        priceConfidence,
      ].filter((value) => value > 0);
      const confidence = confidenceParts.length
        ? Math.round(
            confidenceParts.reduce((sum, value) => sum + value, 0) / confidenceParts.length,
          )
        : 0;
      rows.push({
        name_ar: name,
        price: price || '',
        category_name: inferCategory(name, categories),
        stock: 0,
        source_page: pageNumber,
        source_y: candidate.centerY,
        source_side: layout.side,
        source_row: index + 1,
        selected: false,
        name_missing: !name,
        name_needs_review: true,
        price_needs_review: !layout.confirmed || !price || priceConfidence < 75,
        price_missing: !price,
        confidence,
        source_mode:
          (candidate.priceWord?.source || nameTokens[0]?.source) === 'pdf-text' ? 'نص PDF' : 'OCR',
        consumer_header_detected: layout.confirmed,
      });
    }
  }
  return { rows, headers, hasTwoColumns, headerSides: [...headerSides] };
}

function parseTesseractTsv(tsv, scale) {
  return String(tsv || '')
    .split(/\r?\n/)
    .slice(1)
    .flatMap((line) => {
      const columns = line.split('\t');
      if (columns[0] !== '5' || columns.length < 12) return [];
      const [left, top, width, height, confidence] = columns.slice(6, 11).map(Number);
      const text = columns.slice(11).join('\t').trim();
      if (!text || ![left, top, width, height].every(Number.isFinite)) return [];
      return [
        {
          text,
          x0: left / scale,
          y0: top / scale,
          x1: (left + width) / scale,
          y1: (top + height) / scale,
          confidence: Number(confidence) || 0,
          source: 'ocr',
        },
      ];
    });
}

function renderCanvasPage(page, viewport) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return page.render({ canvasContext: context, viewport }).promise.then(() => canvas);
}

export async function extractProductRowsFromPdf(file, categories, onProgress = () => {}) {
  if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')))
    throw new Error('اختر ملف PDF صالحًا.');
  if (file.size > 35 * 1024 * 1024) throw new Error('حجم الملف أكبر من 35 ميجابايت.');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
  });
  const pdf = await loadingTask.promise;
  if (pdf.numPages > 50) {
    await loadingTask.destroy();
    throw new Error('الملف يتجاوز 50 صفحة. قسّمه إلى ملفات أصغر ثم ارفع كل ملف على حدة.');
  }
  const rows = [];
  const pageTexts = [];
  const pageCount = pdf.numPages;
  const layoutHints = {};
  let worker = null;
  let pageOcrActive = false;
  let scannedPages = 0;
  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();
      const nativeText = textContent.items
        .map((item) => String(item.str || ''))
        .join(' ')
        .trim();
      const readableNativeCharacters = (nativeText.match(/[\u0600-\u06FF\d]/g) || []).length;
      const nativeControlCharacters = (nativeText.match(/[\u0000-\u001F\u007F-\u009F]/g) || [])
        .length;
      const meaningfulNativeText =
        readableNativeCharacters >= 18 &&
        nativeControlCharacters <= Math.max(1, nativeText.length * 0.003);
      let ocrCanvas = null;
      let ocrScale = 1;
      let words;
      let mode;
      let fullText = nativeText;
      if (meaningfulNativeText) {
        words = createNativeWords(textContent.items, viewport);
        mode = 'نص PDF';
      } else {
        if (!worker) {
          onProgress({
            stage: 'ocr',
            page: pageNumber,
            total: pdf.numPages,
            message: 'تحميل محرك قراءة العربية لأول مرة…',
          });
          worker = await createWorker(
            'ara+eng',
            1,
            {
              workerPath: new URL('/ocr/worker.min.js', window.location.origin).href,
              workerBlobURL: false,
              corePath: new URL('/ocr/tesseract-core-lstm.wasm.js', window.location.origin).href,
              logger: (message) => {
                if (pageOcrActive && message.status === 'recognizing text')
                  onProgress({
                    stage: 'ocr',
                    page: pageNumber,
                    total: pdf.numPages,
                    progress: message.progress,
                    message: `قراءة الصفحة ${pageNumber} من ${pdf.numPages}…`,
                  });
                else if (message.status?.includes('loading'))
                  onProgress({
                    stage: 'ocr',
                    page: pageNumber,
                    total: pdf.numPages,
                    message: 'تحميل ملفات OCR العربية…',
                  });
              },
            },
            { preserve_interword_spaces: '1' },
          );
        }
        ocrScale = Math.min(2.5, Math.max(2, 1800 / viewport.height));
        const scaledViewport = page.getViewport({ scale: ocrScale });
        ocrCanvas = await renderCanvasPage(page, scaledViewport);
        pageOcrActive = true;
        const result = await worker.recognize(
          ocrCanvas,
          { tessedit_pageseg_mode: '3', user_defined_dpi: '300' },
          { text: true, tsv: true },
        );
        pageOcrActive = false;
        words = parseTesseractTsv(result.data.tsv, ocrScale);
        fullText = String(result.data.text || '');
        mode = 'OCR';
        scannedPages += 1;
      }
      const parsed = await extractRows(
        words,
        viewport.width,
        viewport.height,
        pageNumber,
        categories,
        layoutHints,
        {
          pageCanvas: ocrCanvas,
          scale: ocrScale,
          worker,
          onProgress: (rowIndex, rowTotal) =>
            onProgress({
              stage: 'ocr',
              page: pageNumber,
              total: pdf.numPages,
              progress: 0.995 + (0.004 * rowIndex) / Math.max(rowTotal, 1),
              message: `مراجعة سعر الصنف ${rowIndex} من ${rowTotal} · الصفحة ${pageNumber}`,
            }),
        },
      );
      if (ocrCanvas) {
        ocrCanvas.width = 0;
        ocrCanvas.height = 0;
        ocrCanvas = null;
      }
      parsed.headers.forEach((header) => {
        layoutHints[header.side] = header;
      });
      rows.push(...parsed.rows);
      pageTexts.push({ page: pageNumber, mode, text: fullText.slice(0, 6000) });
      onProgress({
        stage: 'page',
        page: pageNumber,
        total: pdf.numPages,
        rows: rows.length,
        message: `تمت قراءة الصفحة ${pageNumber} من ${pdf.numPages} · ${rows.length} منتج مبدئي`,
      });
      page.cleanup();
    }
  } finally {
    if (worker) await worker.terminate();
    await loadingTask.destroy();
  }
  const sortedRows = rows.sort(
    (a, b) =>
      a.source_page - b.source_page ||
      a.source_y - b.source_y ||
      (a.source_side === 'left' ? 0 : 1) - (b.source_side === 'left' ? 0 : 1),
  );
  return {
    rows: sortedRows,
    pageCount,
    scannedPages,
    pageTexts,
    warnings: sortedRows.some((row) => row.price_needs_review)
      ? ['لم يتم التأكد من عنوان عمود المستهلك في كل الصفحات؛ راجع السعر قبل الاستيراد.']
      : [],
  };
}
