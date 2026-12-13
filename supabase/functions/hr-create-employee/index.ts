import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function textField(body: Record<string, unknown>, key: string, max: number): string | null {
  const value = String(body[key] ?? "").trim();
  return value ? value.slice(0, max) : null;
}
function dateField(value: unknown): string | null | false {
  const date = String(value ?? "").trim();
  if (!date) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date + "T00:00:00.000Z");
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return false;
  return date;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token || token === authHeader) return json({ error: "Authentication required" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Server configuration unavailable" }, 500);

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Invalid session" }, 401);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }

  const tenantId = String(body.tenant_id ?? "");
  const companyId = String(body.company_id ?? "");
  const familyName = textField(body, "family_name", 160);
  const givenName = textField(body, "given_name", 160);
  const middleName = textField(body, "middle_name", 160);
  const startDate = dateField(body.start_date);
  const birthDate = dateField(body.birth_date);
  const documentDate = dateField(body.id_document_issue_date);
  const hiringOrderDate = dateField(body.hiring_order_date);
  const contractDate = dateField(body.employment_contract_date);
  const contractEndDate = dateField(body.employment_contract_end_date);
  const employmentType = String(body.employment_type ?? "primary");
  // Legacy hierarchy fields are deliberately not used. Reference catalogs are assigned in the employee card.
  const documentType = textField(body, "id_document_type", 40);
  const gender = textField(body, "gender", 20);
  const email = textField(body, "email", 254);

  if (!uuidPattern.test(tenantId) || !uuidPattern.test(companyId))
    return json({ error: "Не выбрана корректная компания." }, 400);
  if (!familyName || !givenName)
    return json({ error: "Укажите фамилию и имя сотрудника." }, 400);
  if (!startDate)
    return json({ error: "Укажите корректную дату начала работы." }, 400);
  if (birthDate === false || documentDate === false || hiringOrderDate === false || contractDate === false || contractEndDate === false)
    return json({ error: "Проверьте формат дат." }, 400);
  if (birthDate && birthDate > new Date().toISOString().slice(0, 10))
    return json({ error: "Дата рождения не может быть в будущем." }, 400);
  if (documentDate && documentDate > new Date().toISOString().slice(0, 10))
    return json({ error: "Дата выдачи документа не может быть в будущем." }, 400);
  if (!["primary", "secondary", "temporary", "contract"].includes(employmentType))
    return json({ error: "Некорректный тип занятости." }, 400);
  if (documentType && !["id_card", "passport_booklet", "international_passport", "other"].includes(documentType))
    return json({ error: "Некорректный тип документа." }, 400);
  if (gender && !["female", "male", "other"].includes(gender))
    return json({ error: "Некорректное значение поля «Пол»." }, 400);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return json({ error: "Проверьте адрес электронной почты." }, 400);

  const candidateApplicationId = body.candidate_application_id ? String(body.candidate_application_id) : null;
  if (candidateApplicationId && !uuidPattern.test(candidateApplicationId))
    return json({ error: "Некорректная ссылка на заявку кандидата." }, 400);

  const rpcName = candidateApplicationId
    ? "nexus_hr_create_employee_from_candidate"
    : "nexus_hr_create_employee_onboarding";
  const rpcArgs = candidateApplicationId
    ? {
        p_tenant_id: tenantId,
        p_actor_user_id: authData.user.id,
        p_application_id: candidateApplicationId,
        p_payload: body,
      }
    : {
        p_tenant_id: tenantId,
        p_actor_user_id: authData.user.id,
        p_family_name: familyName,
        p_given_name: givenName,
        p_middle_name: middleName,
        p_company_id: companyId,
        p_start_date: startDate,
        p_employment_type: employmentType,
        p_birth_date: birthDate,
        p_tax_id: textField(body, "tax_id", 32),
        p_id_document_type: documentType,
        p_id_document_series: textField(body, "id_document_series", 32),
        p_id_document_number: textField(body, "id_document_number", 64),
        p_id_document_issuer: textField(body, "id_document_issuer", 300),
        p_id_document_issue_date: documentDate,
        p_phone_primary: textField(body, "phone_primary", 64),
        p_phone_additional: textField(body, "phone_additional", 64),
        p_email: email,
        p_registration_address: textField(body, "registration_address", 1000),
        p_actual_address: textField(body, "actual_address", 1000),
        p_gender: gender,
        p_notes: textField(body, "notes", 2000),
        p_hiring_order_number: textField(body, "hiring_order_number", 100),
        p_hiring_order_date: hiringOrderDate,
        p_contract_number: textField(body, "employment_contract_number", 100),
        p_contract_date: contractDate,
        p_contract_end_date: contractEndDate,
        p_work_schedule: textField(body, "work_schedule", 300),
        p_organizational_unit_id: null,
        p_position_id: null,
        p_staffing_position_id: null,
        p_staffing_fraction: 1,
      };
  const { data, error } = await admin.rpc(rpcName, rpcArgs);

  if (error) {
    const denied = error.code === "42501";
    const duplicate = error.code === "23505";
    const dbReason = String(error.message || "Неизвестная ошибка базы данных").replace(/[\\r\\n\\t]+/g, " ").slice(0, 400);
    let message;
    if (denied) message = "Недостаточно прав для оформления сотрудника. Проверьте разрешения HR в выбранной компании.";
    else if (duplicate && candidateApplicationId) message = "Эта заявка уже связана с карточкой сотрудника. Повторное оформление запрещено.";
    else if (duplicate) message = "Обнаружен повторяющийся номер или запись. Проверьте табельный номер и уникальные данные.";
    else if (error.message?.includes("Only approved applications")) message = "Оформлять можно только одобренную заявку кандидата.";
    else if (error.code === "23503") message = "Не найдена связанная запись. Проверьте компанию и обязательные данные сотрудника.";
    else if (error.code === "23502") message = "Не заполнено обязательное поле карточки сотрудника.";
    else if (error.code === "23514") message = "Значение не прошло проверку базы данных. Проверьте даты и выбранные значения.";
    else if (error.code === "22P02") message = "Некорректный формат одного из значений.";
    else message = "Ошибка базы данных: " + dbReason;
    return json({ error: message, error_code: error.code || "DATABASE_ERROR", technical_reason: dbReason }, denied ? 403 : duplicate ? 409 : 400);
  }
  return json(data ?? { success: true });
});