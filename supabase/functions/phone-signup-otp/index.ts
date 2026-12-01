import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const encoder = new TextEncoder();

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function normalizePhone(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!/^01[0125]\d{8}$/.test(digits)) return null;
  return { digits, e164: `+20${digits.slice(1)}` };
}
async function hashOtp(phone: string, code: string) {
  const secret = Deno.env.get("OTP_HASH_SECRET");
  if (!secret || secret.length < 32) throw new Error("OTP_HASH_SECRET is not configured.");
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`${phone}:${code}`));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function randomOtp() {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return String(value[0] % 1_000_000).padStart(6, "0");
}
function metadataFrom(value: unknown) {
  const p = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return {
    full_name: String(p.full_name ?? "").trim().slice(0, 120),
    organization_name: String(p.organization_name ?? "").trim().slice(0, 120),
    organization_type: ["pharmacy","distributor"].includes(String(p.organization_type)) ? String(p.organization_type) : "",
    email_contact: String(p.email ?? "").trim().slice(0, 254),
  };
}
async function sendSms(phone: string, code: string) {
  const sid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const token = Deno.env.get("TWILIO_AUTH_TOKEN");
  const serviceSid = Deno.env.get("TWILIO_MESSAGE_SERVICE_SID");
  if (!sid || !token || !serviceSid) throw new Error("Twilio Edge Function secrets are not configured.");
  const form = new URLSearchParams({
    To: phone,
    MessagingServiceSid: serviceSid,
    Body: `رمز تأكيد حسابك في One Medical هو: ${code}. صالح لمدة 5 دقائق. لا تشاركه مع أي شخص.`,
  });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  if (!response.ok) {
    const details = await response.text();
    console.error("Twilio SMS delivery failed", response.status);
    throw new Error("تعذر إرسال رسالة التحقق. راجع إعدادات خدمة الرسائل وحاول مرة أخرى.");
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const secretKeysValue = Deno.env.get("SUPABASE_SECRET_KEYS");
    const secretKeys = secretKeysValue ? JSON.parse(secretKeysValue) : null;
    const serviceKey = secretKeys?.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("Supabase server secrets are not configured.");
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const body = await request.json();
    const phone = normalizePhone(body.phone);
    if (!phone) return json({ error: "رقم الهاتف المصري غير صحيح." }, 400);

    if (body.action === "send") {
      const code = randomOtp();
      const candidateHash = await hashOtp(phone.e164, code);
      const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip") ?? "";
      const ipHash = ip ? await hashOtp("ip", ip) : null;
      const { data: reservation, error } = await admin.rpc("reserve_phone_signup_otp", {
        p_phone: phone.e164,
        p_otp_hash: candidateHash,
        p_expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        p_ip_hash: ipHash,
      });
      if (error) throw error;
      if (reservation?.status === "locked") return json({ error: "تم إيقاف التحقق مؤقتًا بعد 4 محاولات خاطئة. حاول مجددًا بعد 10 دقائق." }, 429);
      if (reservation?.status === "cooldown") return json({ error: "انتظر دقيقة قبل طلب رمز جديد." }, 429);
      if (reservation?.status === "send_limit") return json({ error: "وصلت للحد المسموح لرسائل التحقق. حاول مرة أخرى بعد 30 دقيقة." }, 429);
      if (reservation?.status === "ip_limit") return json({ error: "طلبات كثيرة من هذا الاتصال. حاول مرة أخرى بعد ساعة." }, 429);
      await sendSms(phone.e164, code);
      return json({ ok: true, message: "تم إرسال رمز التحقق إلى هاتفك." });
    }

    if (body.action === "verify") {
      const code = String(body.token ?? "").trim();
      const password = String(body.password ?? "");
      if (!/^\d{6}$/.test(code)) return json({ error: "أدخل رمز التحقق المكوّن من 6 أرقام." }, 400);
      if (password.length < 8 || password.length > 72) return json({ error: "كلمة المرور يجب أن تكون 8 أحرف على الأقل." }, 400);
      const { data: result, error } = await admin.rpc("check_phone_signup_otp", {
        p_phone: phone.e164,
        p_candidate_hash: await hashOtp(phone.e164, code),
      });
      if (error) throw error;
      if (result?.status === "locked") return json({ error: "لقد أدخلت الرمز خطأ 4 مرات. تم إيقاف التحقق لمدة 10 دقائق. حاول مجددًا بعد انتهاء المهلة." }, 429);
      if (result?.status === "invalid") return json({ error: `الرمز غير صحيح. متبقي ${result.attempts_remaining} محاولات.` }, 400);
      if (result?.status === "expired") return json({ error: "انتهت صلاحية الرمز. اطلب رمزًا جديدًا." }, 400);
      if (result?.status !== "verified") return json({ error: "لا يوجد رمز تحقق صالح لهذا الرقم. اطلب رمزًا جديدًا." }, 400);

      const metadata = metadataFrom(body.profile);
      if (!metadata.full_name) return json({ error: "اكتب الاسم بالكامل." }, 400);
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        phone: phone.e164,
        password,
        phone_confirm: true,
        user_metadata: { ...metadata, phone: phone.digits },
      });
      if (createError) {
        console.error("Verified phone account creation failed", createError.message);
        return json({ error: "تعذر إنشاء الحساب. قد يكون رقم الهاتف مسجلًا بالفعل." }, 409);
      }
      return json({ ok: true, message: "تم تأكيد الهاتف وإنشاء الحساب." });
    }
    return json({ error: "Unsupported action." }, 400);
  } catch (error) {
    console.error("phone-signup-otp error", error instanceof Error ? error.message : String(error));
    return json({ error: error instanceof Error ? error.message : "تعذر إكمال العملية." }, 500);
  }
});
