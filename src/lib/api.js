import { requireSupabase } from './supabase.js';

export async function loadSettings() {
  const { data, error } = await requireSupabase().from('site_public_settings').select('*').eq('id', 1).single();
  if (error) throw error;
  return data;
}

export async function loadCategories() {
  const { data, error } = await requireSupabase().from('categories').select('id,name_ar,description_ar,seo_title,seo_description,is_active').eq('is_active', true).order('sort_order').order('name_ar');
  if (error) throw error;
  return data || [];
}

export async function listAdminCategories() {
  const { data, error } = await requireSupabase().from('categories').select('id,name_ar,description_ar,seo_title,seo_description,is_active,sort_order').order('sort_order').order('name_ar');
  if (error) throw error;
  return data || [];
}

export async function searchProducts(query, options = {}) {
  const { data, error } = await requireSupabase().rpc('search_products', {
    p_query_text: String(query || '').slice(0, 100),
    p_category_id: options.categoryId || null,
    p_max_price: Number.isFinite(options.maxPrice) && options.maxPrice < 50000 ? options.maxPrice : null,
    p_only_available: Boolean(options.onlyAvailable),
    p_only_discounted: Boolean(options.onlyDiscounted),
    p_limit: Math.min(Math.max(Number(options.limit || 48), 1), 100),
    p_offset: Math.max(Number(options.offset || 0), 0),
  });
  if (error) throw error;
  return data || [];
}

export async function searchAllProducts(query, options = {}) {
  const rows = [];
  for (let offset = 0; ; offset += 100) {
    const page = await searchProducts(query, { ...options, limit: 100, offset });
    rows.push(...page);
    if (page.length < 100) break;
  }
  return rows;
}

export async function createOrder(order) {
  const { data, error } = await requireSupabase().rpc('submit_customer_order', { p_order: order });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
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

async function edgeFunctionErrorMessage(error, data, fallback) {
  let message = data?.error || error?.message || fallback;
  try {
    const payload = await error?.context?.clone?.().json();
    message = payload?.error || message;
  } catch {}
  return message;
}

export async function requestPhoneSignupOtp(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!/^01[0125]\d{8}$/.test(digits)) throw new Error('رقم الهاتف المصري غير صحيح.');
  const { data, error } = await requireSupabase().functions.invoke('phone-signup-otp', {
    body: { action: 'send', phone: digits },
  });
  if (error) throw new Error(await edgeFunctionErrorMessage(error, data, 'تعذر إرسال رمز التحقق.'));
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function verifyPhoneSignupOtp(phone, token, password, profile = {}) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!/^01[0125]\d{8}$/.test(digits)) throw new Error('رقم الهاتف غير صحيح.');
  if (!/^\d{6}$/.test(String(token || '').trim())) throw new Error('أدخل رمز التحقق المكوّن من 6 أرقام.');
  if (String(password || '').length < 8) throw new Error('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
  const { data, error } = await requireSupabase().functions.invoke('phone-signup-otp', {
    body: {
      action: 'verify',
      phone: digits,
      token: String(token || '').trim(),
      password,
      profile: {
        full_name: String(profile.full_name || '').trim(),
        organization_name: String(profile.organization_name || '').trim(),
        organization_type: ['pharmacy', 'distributor'].includes(profile.organization_type) ? profile.organization_type : '',
        email: String(profile.email || '').trim(),
      },
    },
  });
  if (error) throw new Error(await edgeFunctionErrorMessage(error, data, 'تعذر تأكيد رمز الهاتف.'));
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function sendPasswordReset(email) {
  const { error } = await requireSupabase().auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/` });
  if (error) throw error;
}

export async function signOut() {
  const { error } = await requireSupabase().auth.signOut();
  if (error) throw error;
}

export async function getProfile(userId) {
  const { data, error } = await requireSupabase().from('profiles').select('id,full_name,organization_name,organization_type,phone,business_verified,role,staff_permissions').eq('id', userId).single();
  if (error) throw error;
  return data;
}

export function imageUrl(path) {
  if (String(path || '').startsWith('https://') || String(path || '').startsWith('http://')) return path;
  const { data } = requireSupabase().storage.from('product-assets').getPublicUrl(path);
  return data.publicUrl;
}

export function companyLogoUrl(path) {
  if (!path) return '/images/one-medical-logo.jpg';
  if (String(path).startsWith('https://') || String(path).startsWith('http://')) return path;
  const { data } = requireSupabase().storage.from('company-assets').getPublicUrl(path);
  return data.publicUrl;
}

export async function uploadProductImage(file) {
  const client = requireSupabase();
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) throw new Error('صيغة الصورة يجب أن تكون JPG أو PNG أو WebP.');
  if (file.size > 4 * 1024 * 1024) throw new Error('حجم الصورة يتجاوز 4MB.');
  const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[file.type];
  const path = `${crypto.randomUUID()}.${ext}`;
  const { error } = await client.storage.from('product-assets').upload(path, file, { contentType: file.type, upsert: false, cacheControl: '3600' });
  if (error) throw error;
  return path;
}

function withCategory(row) {
  const { categories, ...rest } = row;
  return { ...rest, category_name: categories?.name_ar || null };
}

export async function uploadCompanyLogo(file) {
  const client = requireSupabase();
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) throw new Error('صيغة الشعار يجب أن تكون JPG أو PNG أو WebP.');
  if (file.size > 4 * 1024 * 1024) throw new Error('حجم الشعار يتجاوز 4MB.');
  const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[file.type];
  const path = 'logo/' + crypto.randomUUID() + '.' + ext;
  const { error } = await client.storage.from('company-assets').upload(path, file, { contentType: file.type, upsert: false, cacheControl: '3600' });
  if (error) throw error;
  return path;
}

export async function listAdminProducts() {
  const { data, error } = await requireSupabase().from('products').select('*,categories(name_ar)').order('sort_order').order('name_ar').limit(1000);
  if (error) throw error;
  return (data || []).map(withCategory);
}

export async function activateHiddenCatalogProducts(expectedCount = 650) {
  const client = requireSupabase();
  const { data: hiddenRows, error: listError } = await client.from('products')
    .select('id').eq('is_active', false).limit(expectedCount + 1);
  if (listError) throw listError;
  const hiddenIds = (hiddenRows || []).map((row) => row.id);
  if (hiddenIds.length !== expectedCount) {
    throw new Error(`عدد المنتجات المخفية الحالي ${hiddenIds.length}، وليس ${expectedCount}. لم يتم تغيير أي منتج.`);
  }
  const { data: updatedRows, error: updateError } = await client.from('products')
    .update({ is_active: true }).in('id', hiddenIds).eq('is_active', false).select('id');
  if (updateError) throw updateError;
  if ((updatedRows || []).length !== expectedCount) {
    throw new Error(`تم إظهار ${(updatedRows || []).length} من أصل ${expectedCount} فقط. راجع حالة المنتجات من الإدارة.`);
  }
  return updatedRows.length;
}

export async function saveProduct(product, id = null) {
  const client = requireSupabase();
  const query = id ? client.from('products').update(product).eq('id', id) : client.from('products').insert(product);
  const { error } = await query;
  if (error) throw error;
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

export async function deleteProduct(product) {
  const client = requireSupabase();
  const { error } = await client.from('products').delete().eq('id', product.id);
  if (error) throw error;
  if (product.image_path) {
    const { error: imageError } = await client.storage.from('product-assets').remove([product.image_path]);
    if (imageError) throw new Error(`تم حذف المنتج، لكن تعذّر حذف صورته: ${imageError.message}`);
  }
}

export async function listInventoryMovements() {
  const { data, error } = await requireSupabase().from('inventory_movements')
    .select('id,product_id,actor_id,old_stock,new_stock,reason,created_at,products(name_ar)')
    .order('created_at', { ascending: false }).limit(50);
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
    let query = client.from('orders').select('*,order_items(id,product_id,product_name,product_code,quantity,unit_price,line_total)');
    if (startIso) query = query.gte('created_at', startIso).lt('created_at', endIso);
    const { data, error } = await query.order('created_at', { ascending: false }).range(offset, offset + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

export async function changeOrderStatus(orderId, status, internalNote = null) {
  const { error } = await requireSupabase().rpc('admin_update_order_status', { p_order_id: orderId, p_new_status: status, p_internal_note: internalNote || null });
  if (error) throw error;
}

export async function replaceOrderItems(orderId, lines) {
  const { data, error } = await requireSupabase().rpc('admin_replace_order_items', { p_order_id: orderId, p_lines: lines });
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
  const { data, error } = await requireSupabase().from('orders')
    .select('id,status,total_amount,delivery_fee,delivery_mode,created_at,order_items(product_name,quantity,unit_price)')
    .order('created_at', { ascending: false }).limit(30);
  if (error) throw error;
  return data || [];
}

export async function saveSettings(settings) {
  const { error } = await requireSupabase().from('company_settings').update(settings).eq('id', 1);
  if (error) throw error;
}

export async function listProfiles() {
  const { data, error } = await requireSupabase().from('profiles').select('id,full_name,organization_name,organization_type,phone,business_verified,role,staff_permissions,created_at').order('created_at', { ascending: false }).limit(300);
  if (error) throw error;
  return data || [];
}

export async function setStaffPermissions(userId, role, permissions) {
  const { error } = await requireSupabase().rpc('set_staff_permissions', { p_target_user_id: userId, p_role: role, p_permissions: permissions });
  if (error) throw error;
}

export async function setBusinessVerification(userId, verified) {
  const { error } = await requireSupabase().rpc('set_customer_business_verification', { p_target_user_id: userId, p_verified: verified });
  if (error) throw error;
}

export async function createCategory(category) {
  const { error } = await requireSupabase().from('categories').insert(category);
  if (error) throw error;
}

export async function saveCategory(category, id = null) {
  const client = requireSupabase();
  const query = id ? client.from('categories').update(category).eq('id', id) : client.from('categories').insert(category);
  const { error } = await query;
  if (error) throw error;
}

export async function setCategoryActive(id, active) {
  const { error } = await requireSupabase().from('categories').update({ is_active: active }).eq('id', id);
  if (error) throw error;
}

export async function submitStaffAccessRequest(message = '') {
  const { data, error } = await requireSupabase().rpc('submit_staff_access_request', { p_message: String(message || '').slice(0, 1000) });
  if (error) throw error;
  return data;
}

export async function listStaffAccessRequests() {
  const { data, error } = await requireSupabase().from('staff_access_requests')
    .select('id,user_id,email,full_name,phone,message,status,created_at,reviewed_at')
    .order('created_at', { ascending: false }).limit(100);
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
