import { randomUUID } from 'node:crypto';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { getUserId } from '../ai/rate-limit.js';

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 6000;
const MAX_IMAGE_PIXELS = 20_000_000;
const ALLOWED_BUCKETS = new Set(['product-assets', 'company-assets', 'profile-avatars']);

function send(response, status, payload) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store, max-age=0');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(JSON.stringify(payload));
}

function invalidImage(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function jpegDimensions(buffer) {
  const startOfFrame = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  ]);
  let offset = 2;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (buffer[offset] === 0xff) offset += 1;
    const marker = buffer[offset++];
    if (
      marker === 0xd8 ||
      marker === 0xd9 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    )
      continue;
    if (offset + 2 > buffer.length) return null;
    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) return null;
    if (startOfFrame.has(marker)) {
      if (segmentLength < 7) return null;
      return {
        height: buffer.readUInt16BE(offset + 3),
        width: buffer.readUInt16BE(offset + 5),
      };
    }
    offset += segmentLength;
  }
  return null;
}

export function inspectImageBuffer(value) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value || []);
  if (buffer.length < 24) throw invalidImage('ملف الصورة غير مكتمل.');
  let mimeType;
  let dimensions;

  if (
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    mimeType = 'image/png';
    dimensions = {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
    };
  } else if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    mimeType = 'image/jpeg';
    dimensions = jpegDimensions(buffer);
  } else if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    mimeType = 'image/webp';
    const chunk = buffer.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buffer.length >= 30) {
      dimensions = {
        width: 1 + buffer.readUIntLE(24, 3),
        height: 1 + buffer.readUIntLE(27, 3),
      };
    } else if (chunk === 'VP8L' && buffer.length >= 25 && buffer[20] === 0x2f) {
      const b1 = buffer[21];
      const b2 = buffer[22];
      const b3 = buffer[23];
      const b4 = buffer[24];
      dimensions = {
        width: 1 + (((b2 & 0x3f) << 8) | b1),
        height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)),
      };
    } else if (
      chunk === 'VP8 ' &&
      buffer.length >= 30 &&
      buffer[23] === 0x9d &&
      buffer[24] === 0x01 &&
      buffer[25] === 0x2a
    ) {
      dimensions = {
        width: buffer.readUInt16LE(26) & 0x3fff,
        height: buffer.readUInt16LE(28) & 0x3fff,
      };
    }
  }

  if (!mimeType || !dimensions || !dimensions.width || !dimensions.height)
    throw invalidImage('صيغة الصورة غير مدعومة أو أن الملف تالف.');
  if (
    dimensions.width > MAX_IMAGE_DIMENSION ||
    dimensions.height > MAX_IMAGE_DIMENSION ||
    dimensions.width * dimensions.height > MAX_IMAGE_PIXELS
  )
    throw invalidImage('أبعاد الصورة أكبر من الحد الآمن المسموح.', 413);
  return { ...dimensions, mimeType };
}

async function readRequestBody(request) {
  if (Buffer.isBuffer(request.body) || request.body instanceof Uint8Array)
    return Buffer.from(request.body);
  if (typeof request.body === 'string') return Buffer.from(request.body);
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    const part = Buffer.from(chunk);
    size += part.length;
    if (size > MAX_UPLOAD_BYTES) throw invalidImage('حجم الصورة يتجاوز 4MB.', 413);
    chunks.push(part);
  }
  return Buffer.concat(chunks, size);
}

async function loadProfile(base, anonKey, token, userId) {
  const query = new URLSearchParams({
    select: 'id,role,staff_permissions',
    id: 'eq.' + userId,
    limit: '1',
  });
  const response = await fetch(
    base.replace(/\/$/, '') + '/rest/v1/profiles?' + query.toString(),
    {
      headers: { apikey: anonKey, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(6000),
    },
  );
  const rows = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(rows) || !rows[0])
    throw invalidImage('تعذر التحقق من صلاحيات الحساب.', 403);
  return rows[0];
}

function canUploadToBucket(profile, bucket) {
  if (bucket === 'profile-avatars') return true;
  if (profile.role === 'owner') return true;
  if (profile.role !== 'staff' || !Array.isArray(profile.staff_permissions)) return false;
  const requiredPermission =
    bucket === 'product-assets' ? 'products.manage' : 'settings.manage';
  return profile.staff_permissions.includes(requiredPermission);
}

function objectPath(bucket, userId) {
  const filename = randomUUID() + '.webp';
  if (bucket === 'profile-avatars') return userId + '/' + filename;
  if (bucket === 'company-assets') return 'logo/' + filename;
  return filename;
}

export const config = {
  api: { bodyParser: false },
  maxDuration: 30,
};

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return send(response, 405, { error: 'الطريقة دي مش مدعومة.' });
  }

  const base = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !anonKey || !serviceRoleKey)
    return send(response, 503, { error: 'خدمة رفع الصور غير مهيأة مؤقتًا.' });

  const url = new URL(request.url || '/', 'https://one-medical.invalid');
  const bucket = String(request.query?.bucket || url.searchParams.get('bucket') || '');
  if (!ALLOWED_BUCKETS.has(bucket))
    return send(response, 400, { error: 'وجهة رفع الصورة غير مسموح بها.' });

  const token = String(request.headers?.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return send(response, 401, { error: 'سجّل الدخول قبل رفع الصور.' });

  const userId = await getUserId(request, base, anonKey);
  if (!userId) return send(response, 401, { error: 'جلسة الحساب غير صالحة.' });

  try {
    const profile = await loadProfile(base, anonKey, token, userId);
    if (!canUploadToBucket(profile, bucket))
      return send(response, 403, { error: 'لا تملك صلاحية رفع صورة إلى هذا القسم.' });

    const declaredLength = Number(request.headers?.['content-length'] || 0);
    if (declaredLength > MAX_UPLOAD_BYTES)
      return send(response, 413, { error: 'حجم الصورة يتجاوز 4MB.' });

    const input = await readRequestBody(request);
    if (!input.length || input.length > MAX_UPLOAD_BYTES)
      return send(response, 413, { error: 'ملف الصورة فارغ أو أكبر من 4MB.' });

    const inspected = inspectImageBuffer(input);
    let decoded;
    try {
      decoded = await loadImage(input);
    } catch {
      return send(response, 400, { error: 'تعذر فك ملف الصورة. اختر صورة سليمة.' });
    }
    if (
      !decoded.width ||
      !decoded.height ||
      decoded.width > MAX_IMAGE_DIMENSION ||
      decoded.height > MAX_IMAGE_DIMENSION ||
      decoded.width * decoded.height > MAX_IMAGE_PIXELS
    )
      return send(response, 413, { error: 'أبعاد الصورة أكبر من الحد الآمن المسموح.' });

    const canvas = createCanvas(decoded.width, decoded.height);
    const context = canvas.getContext('2d');
    context.drawImage(decoded, 0, 0, decoded.width, decoded.height);
    const normalized = await canvas.encode('webp', 82);
    if (!normalized.length || normalized.length > MAX_UPLOAD_BYTES)
      return send(response, 413, { error: 'حجم الصورة بعد المعالجة يتجاوز الحد المسموح.' });

    const path = objectPath(bucket, userId);
    const storagePath = path.split('/').map(encodeURIComponent).join('/');
    const storage = await fetch(
      base.replace(/\/$/, '') + '/storage/v1/object/' + bucket + '/' + storagePath,
      {
        method: 'POST',
        headers: {
          apikey: serviceRoleKey,
          Authorization: 'Bearer ' + serviceRoleKey,
          'Content-Type': 'image/webp',
          'Cache-Control': 'max-age=3600',
          'x-upsert': 'false',
        },
        body: normalized,
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!storage.ok) {
      console.error('One Medical image storage rejected a normalized upload', storage.status);
      return send(response, 503, { error: 'تعذر حفظ الصورة حاليًا. حاول مرة أخرى.' });
    }
    return send(response, 201, {
      path,
      content_type: 'image/webp',
      original_type: inspected.mimeType,
    });
  } catch (error) {
    if (error?.status) return send(response, error.status, { error: error.message });
    console.error('One Medical image processing failed', error?.message || 'unknown');
    return send(response, 400, { error: 'تعذر التحقق من الصورة أو معالجتها.' });
  }
}
