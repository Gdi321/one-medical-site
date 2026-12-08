import { isValidSignupEmail, isValidEgyptianPhone } from './signup-validation.js';
import { requireSupabase } from './supabase.js';

export async function loadSettings() {
  const { data, error } = await requireSupabase()
    .from('site_public_settings')
    .select('*')
    .eq('id', 1)
    .single();
  if (error) throw error;
  return data;
}

export async function loadCategories() {
  const { data, error } = await requireSupabase()
    .from('categories')
    .select('id,name_ar,description_ar,seo_title,seo_description,is_active')
    .eq('is_active', true)
    .order('sort_order')
    .order('name_ar');
  if (error) throw error;
  return data || [];
}

export async function listAdminCategories() {
  const { data, error } = await requireSupabase()
    .from('categories')
    .select('id,name_ar,description_ar,seo_title,seo_description,is_active,sort_order')
    .order('sort_order')
    .order('name_ar');
  if (error) throw error;
  return data || [];
}

export async function searchProducts(query, options = {}) {
  const { data, error } = await requireSupabase().rpc('search_products', {
    p_query_text: String(query || '').slice(0, 100),
    p_category_id: options.categoryId || null,
    p_max_price:
      Number.isFinite(options.maxPrice) && options.maxPrice < 50000 ? options.maxPrice : null,
    p_only_available: Boolean(options.onlyAvailable),
    p_only_discounted: Boolean(options.onlyDiscounted),
    p_limit: Math.min(Math.max(Number(options.limit || 48), 1), 100),
    p_offset: Math.max(Number(options.offset || 0), 0),
  });
  if (error) throw error;
  return data || [];
}

export async function searchAllProducts(query = '', options = {}) {
  const pageSize = 100;
  const allRows = [];
  for (let offset = 0; offset < 5000; offset += pageSize) {
    const rows = await searchProducts(query, { ...options, limit: pageSize, offset });
    allRows.push(...rows);
    if (rows.length < pageSize) return allRows;
  }
  throw new Error(
    'عدد نتائج البحث أكبر من الحد الآمن للعرض دفعة واحدة. استخدم البحث أو التصنيف لتضييق النتائج.',
  );
}

export async function createOrder(order) {
  const client = requireSupabase();
  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData.session?.access_token;
  const response = await fetch('/api/orders/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify({ order, turnstile_token: order.turnstile_token || '' }),
    credentials: 'same-origin',
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || 'تعذر إرسال الطلب حاليًا. حاول مرة أخرى.');
  if (result?.error) throw new Error(result.error);
  return result;
}

export async function signIn(identifier, password) {
  const value = String(identifier || '').trim();
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  let phone = value.replace(/[^\d+]/g, '');
  if (!isEmail) {
    if (phone.startsWith('00')) phone = `+${phone.slice(2)}`;
    else if (phone.startsWith('20')) phone = `+${phone}`;
    else if (phone.startsWith('0')) phone = `+20${phone.slice(1)}`;
    else if (!phone.startsWith('+')) phone = `+${phone}`;
  }
  const credentials = isEmail ? { email: value, password } : { phone, password };
  const { data, error } = await requireSupabase().auth.signInWithPassword(credentials);
  if (error) throw error;
  return data;
}

const AUTH_REDIRECT_URL = () => `${window.location.origin}/`;

export async function signUp(email, password, profile) {
  const value = String(email || '')
    .trim()
    .toLowerCase();
  if (!isValidSignupEmail(value)) throw new Error('البريد الإلكتروني غير صحيح.');
  const digits = String(profile.phone || '').replace(/\D/g, '');
  if (!isValidEgyptianPhone(digits)) throw new Error('رقم الهاتف يجب أن يتكون من 11 رقمًا.');
  if (!['pharmacy', 'distributor'].includes(profile.organization_type))
    throw new Error('نوع المنشأة غير صحيح.');
  const { data, error } = await requireSupabase().auth.signUp({
    email: value,
    password,
    options: {
      emailRedirectTo: AUTH_REDIRECT_URL(),
      data: {
        full_name: profile.full_name,
        organization_name: profile.organization_name || '',
        organization_type: profile.organization_type,
        phone: digits,
      },
    },
  });
  if (error) throw error;
  return data;
}

export async function signInWithOAuth(provider) {
  if (!['google', 'facebook'].includes(provider)) throw new Error('طريقة تسجيل الدخول غير مدعومة.');
  const { error } = await requireSupabase().auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: AUTH_REDIRECT_URL(),
      queryParams:
        provider === 'google' ? { access_type: 'online', prompt: 'select_account' } : undefined,
    },
  });
  if (error) throw error;
}

export async function completeCustomerProfile(profile) {
  const { error } = await requireSupabase().rpc('complete_customer_profile', {
    p_full_name: String(profile.full_name || '').trim(),
    p_phone: String(profile.phone || '').replace(/\D/g, ''),
    p_organization_name: String(profile.organization_name || '').trim(),
    p_organization_type: String(profile.organization_type || ''),
  });
  if (error) throw error;
}

export async function sendPasswordReset(email) {
  const { error } = await requireSupabase().auth.resetPasswordForEmail(email, {
    redirectTo: `${location.origin}/`,
  });
  if (error) throw error;
}

export async function signOut() {
  const { error } = await requireSupabase().auth.signOut();
  if (error) throw error;
}

export async function getProfile(userId) {
  const { data, error } = await requireSupabase()
    .from('profiles')
    .select(
      'id,full_name,organization_name,organization_type,phone,avatar_path,business_verified,role,staff_permissions',
    )
    .eq('id', userId)
    .single();
  if (error) throw error;
  return data;
}

export function imageUrl(path) {
  if (String(path || '').startsWith('https://') || String(path || '').startsWith('http://'))
    return path;
  const { data } = requireSupabase().storage.from('product-assets').getPublicUrl(path);
  return data.publicUrl;
}

export function companyLogoUrl(path) {
  if (!path) return '/images/one-medical-social.webp';
  if (String(path).startsWith('https://') || String(path).startsWith('http://')) return path;
  const { data } = requireSupabase().storage.from('company-assets').getPublicUrl(path);
  return data.publicUrl;
}

async function uploadValidatedImage(file, bucket) {
  if (!file || !Number.isFinite(file.size) || file.size < 1 || file.size > 4 * 1024 * 1024)
    throw new Error('حجم الصورة يجب أن يكون أكبر من صفر وبحد أقصى 4MB.');
  const client = requireSupabase();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error('سجّل الدخول قبل رفع الصور.');
  const response = await fetch('/api/uploads/image?bucket=' + encodeURIComponent(bucket), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/octet-stream' },
    body: file,
    credentials: 'same-origin',
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.path)
    throw new Error(result?.error || 'تعذر التحقق من الصورة أو حفظها.');
  return result.path;
}

export async function uploadProductImage(file) {
  return uploadValidatedImage(file, 'product-assets');
}

export async function uploadCompanyLogo(file) {
  return uploadValidatedImage(file, 'company-assets');
}

export async function uploadProfileAvatar(file) {
  return uploadValidatedImage(file, 'profile-avatars');
}

function withCategory(row) {
  const { categories, ...rest } = row;
  return { ...rest, category_name: categories?.name_ar || null };
}

export async function listFavoriteProducts(ids = []) {
  const safeIds = [...new Set(ids)].filter((id) => typeof id === 'string').slice(0, 500);
  if (!safeIds.length) return [];
  const { data, error } = await requireSupabase()
    .from('products')
    .select(
      'id,name_ar,code,manufacturer,description_ar,price,discount_price,discount_starts_at,discount_ends_at,stock,image_path,categories(name_ar)',
    )
    .in('id', safeIds)
    .eq('is_active', true);
  if (error) throw error;
  return (data || []).map(withCategory);
}

export async function listAdminProducts() {
  const { data, error } = await requireSupabase()
    .from('products')
    .select('*,categories(name_ar)')
    .order('sort_order')
    .order('name_ar')
    .limit(1000);
  if (error) throw error;
  return (data || []).map(withCategory);
}

export async function saveProduct(product, id = null) {
  const client = requireSupabase();
  const query = id
    ? client.from('products').update(product).eq('id', id)
    : client.from('products').insert(product);
  const { data, error } = await query.select('id,is_active,category_id').single();
  if (error) throw error;
  if (!data?.id) throw new Error('لم يتم حفظ المنتج أو لم تسمح صلاحيات الحساب بتحديثه.');
  return data;
}

export async function importProductsBatch(products) {
  const client = requireSupabase();
  const { error } = await client.from('products').insert(products);
  if (error) throw error;
}

export async function applyBulkDiscount(productIds, percentage, startsAt, endsAt) {
  const { data, error } = await requireSupabase().rpc('admin_apply_bulk_discount', {
    p_product_ids: productIds,
    p_discount_percent: percentage,
    p_starts_at: startsAt || null,
    p_ends_at: endsAt || null,
  });
  if (error) throw error;
  return Number(data || 0);
}

export async function deleteStoredImage(bucket, path) {
  if (!path) return;
  const client = requireSupabase();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error('سجّل الدخول قبل حذف الصور.');
  const response = await fetch('/api/uploads/delete', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ bucket, path }),
    credentials: 'same-origin',
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || 'تعذر حذف الصورة.');
}

export async function deleteProduct(product) {
  const client = requireSupabase();
  const { error } = await client.from('products').delete().eq('id', product.id);
  if (error) throw error;
  if (product.image_path) {
    try {
      await deleteStoredImage('product-assets', product.image_path);
    } catch (imageError) {
      console.warn(
        'Product image cleanup failed after product deletion:',
        imageError?.message || 'unknown',
      );
    }
  }
}

export async function listInventoryMovements() {
  const { data, error } = await requireSupabase()
    .from('inventory_movements')
    .select('id,product_id,actor_id,old_stock,new_stock,reason,created_at,products(name_ar)')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data || [];
}

export async function adjustProductStock(productId, newStock, reason) {
  const { data, error } = await requireSupabase().rpc('admin_adjust_inventory', {
    p_product_id: productId,
    p_new_stock: newStock,
    p_reason: reason,
  });
  if (error) throw error;
  return data;
}

export async function listOrders(month) {
  const client = requireSupabase();
  let startIso = null;
  let endIso = null;
  if (/^\d{4}-\d{2}$/.test(String(month || ''))) {
    const [year, monthNumber] = month.split('-').map(Number);
    const start = new Date(year, monthNumber - 1, 1);
    const end = new Date(year, monthNumber, 1);
    startIso = start.toISOString();
    endIso = end.toISOString();
  }
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    let query = client
      .from('orders')
      .select(
        '*,order_items(id,product_id,product_name,product_code,quantity,unit_price,line_total)',
      );
    if (startIso) query = query.gte('created_at', startIso).lt('created_at', endIso);
    const { data, error } = await query
      .order('created_at', { ascending: false })
      .range(offset, offset + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

export async function changeOrderStatus(orderId, status, internalNote = null) {
  const { error } = await requireSupabase().rpc('admin_update_order_status', {
    p_order_id: orderId,
    p_new_status: status,
    p_internal_note: internalNote || null,
  });
  if (error) throw error;
}

export async function replaceOrderItems(orderId, lines) {
  const { data, error } = await requireSupabase().rpc('admin_replace_order_items', {
    p_order_id: orderId,
    p_lines: lines,
  });
  if (error) throw error;
  return data;
}

export async function updateOrderDetails(orderId, details) {
  const { error } = await requireSupabase().rpc('admin_update_order_details', {
    p_order_id: orderId,
    p_organization_name: details.organization_name,
    p_phone: details.phone,
    p_address: details.address,
    p_customer_note: details.customer_note,
  });
  if (error) throw error;
}

export async function listCustomerOrders() {
  const { data, error } = await requireSupabase()
    .from('orders')
    .select(
      'id,status,total_amount,delivery_fee,delivery_mode,created_at,order_items(product_id,product_name,quantity,unit_price)',
    )
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) throw error;
  return data || [];
}

export async function listRecentActivity(limit = 40) {
  const client = requireSupabase();
  const [eventsResult, movementsResult] = await Promise.all([
    client
      .from('order_events')
      .select(
        'id,order_id,actor_id,event_type,old_status,new_status,details,created_at,orders(organization_name)',
      )
      .order('created_at', { ascending: false })
      .limit(limit),
    client
      .from('inventory_movements')
      .select('id,product_id,actor_id,old_stock,new_stock,reason,created_at,products(name_ar)')
      .order('created_at', { ascending: false })
      .limit(limit),
  ]);
  if (eventsResult.error) throw eventsResult.error;
  if (movementsResult.error) throw movementsResult.error;
  const events = (eventsResult.data || []).map((row) => ({
    id: row.id,
    actor_id: row.actor_id,
    created_at: row.created_at,
    kind: 'order',
    title: 'تحديث طلب',
    detail: `طلب ${row.orders?.organization_name || row.order_id?.slice(0, 8) || ''} · ${row.event_type}`,
  }));
  const movements = (movementsResult.data || []).map((row) => ({
    id: row.id,
    actor_id: row.actor_id,
    created_at: row.created_at,
    kind: 'inventory',
    title: 'تعديل مخزون',
    detail: `${row.products?.name_ar || 'منتج'} · ${row.old_stock} ← ${row.new_stock} · ${row.reason}`,
  }));
  return [...events, ...movements]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, limit);
}

export async function saveSettings(settings) {
  const { error } = await requireSupabase().from('company_settings').update(settings).eq('id', 1);
  if (error) throw error;
}

export async function listProfiles() {
  const { data, error } = await requireSupabase()
    .from('profiles')
    .select(
      'id,full_name,organization_name,organization_type,phone,business_verified,role,staff_permissions,created_at',
    )
    .order('created_at', { ascending: false })
    .limit(300);
  if (error) throw error;
  return data || [];
}

export async function setStaffPermissions(userId, role, permissions) {
  const { error } = await requireSupabase().rpc('set_staff_permissions', {
    p_target_user_id: userId,
    p_role: role,
    p_permissions: permissions,
  });
  if (error) throw error;
}

export async function setBusinessVerification(userId, verified) {
  const { error } = await requireSupabase().rpc('set_customer_business_verification', {
    p_target_user_id: userId,
    p_verified: verified,
  });
  if (error) throw error;
}

export async function createCategory(category) {
  const { error } = await requireSupabase().from('categories').insert(category);
  if (error) throw error;
}

export async function saveCategory(category, id = null) {
  const client = requireSupabase();
  const query = id
    ? client.from('categories').update(category).eq('id', id)
    : client.from('categories').insert(category);
  const { error } = await query;
  if (error) throw error;
}

export async function setCategoryActive(id, active) {
  const { error } = await requireSupabase()
    .from('categories')
    .update({ is_active: active })
    .eq('id', id);
  if (error) throw error;
}

export async function submitStaffAccessRequest(message = '') {
  const { data, error } = await requireSupabase().rpc('submit_staff_access_request', {
    p_message: String(message || '').slice(0, 1000),
  });
  if (error) throw error;
  return data;
}

export async function listStaffAccessRequests(userId = null) {
  let query = requireSupabase()
    .from('staff_access_requests')
    .select('id,user_id,email,full_name,phone,message,status,created_at,reviewed_at')
    .order('created_at', { ascending: false })
    .limit(100);
  // Customers may read only their own request; the owner view intentionally lists all requests.
  if (userId) query = query.eq('user_id', userId);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function reviewStaffAccessRequest(requestId, approved, permissions = []) {
  const { data, error } = await requireSupabase().rpc('review_staff_access_request', {
    p_request_id: requestId,
    p_approved: Boolean(approved),
    p_permissions: permissions,
  });
  if (error) throw error;
  return data;
}
