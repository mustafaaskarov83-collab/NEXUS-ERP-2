(() => {
  const cfg = window.NEXUS_CONFIG || {};
  const client = window.supabase && cfg.supabaseUrl && cfg.supabaseAnonKey
    ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  const $ = id => document.getElementById(id);
  const form = $("candidate-form");
  const message = $("candidate-message");
  const submit = $("candidate-submit");
  const success = $("candidate-success");
  const accessToken = new URLSearchParams(location.hash.slice(1)).get("access");
  const statuses = {
    submitted: ["Отримана", "Заявку отримано та передано до відділу кадрів."],
    in_review: ["На розгляді", "Фахівець відділу кадрів розглядає вашу заявку."],
    documents_requested: ["Потрібні додаткові документи", "Будь ласка, ознайомтеся з повідомленням фахівця відділу кадрів."],
    approved: ["Схвалена", "Вашу заявку схвалено. З вами зв’яжуться для подальшого оформлення."],
    rejected: ["Розгляд завершено", "За вашою заявкою ухвалено рішення. За потреби зв’яжіться з компанією."]
  };
  const templateHtml = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><title>Заява про прийняття на роботу</title><style>body{font:16px Arial,sans-serif;line-height:1.7;max-width:800px;margin:50px auto;padding:20px;color:#111}.to{text-align:right;margin-bottom:40px}.center{text-align:center;font-weight:bold;margin:45px 0}.sign{margin-top:55px}@media print{body{margin:20mm auto}}</style></head><body><p class="to">Керівнику ______________________________<br>від ____________________________________</p><h2 class="center">ЗАЯВА</h2><p>Прошу прийняти мене на роботу до ______________________________ на посаду ______________________________ з «___» ____________ 20___ року.</p><p>З умовами праці та посадовими обов’язками ознайомлений(а).</p><p class="sign">«___» ____________ 20___ року<br><br>Підпис: __________________</p></body></html>`;
  function downloadTemplate() {
    const blob = new Blob(["\\ufeff", templateHtml], {type:"text/html;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href=url; a.download="Zayava_pro_pryiniattia_na_robotu.html"; a.click();
    URL.revokeObjectURL(url);
  }
  function printTemplate() {
    const win = window.open("", "_blank", "width=850,height=700");
    if (!win) { alert("Дозвольте відкриття нового вікна для друку зразка."); return; }
    win.document.open(); win.document.write(templateHtml); win.document.close();
    win.onload = () => { win.focus(); win.print(); };
  }
  $("download-candidate-template")?.addEventListener("click", downloadTemplate);
  $("print-candidate-template")?.addEventListener("click", printTemplate);

  const documentInputs = Array.from(document.querySelectorAll(".candidate-document-input"));
  const documentNames = {
    resume: "Резюме",
    signed_application: "Підписана заява",
    identity_document: "Документ, що посвідчує особу",
    tax_number: "РНОКПП",
    education: "Документи про освіту",
    work_experience: "Документи про досвід роботи"
  };
  documentInputs.forEach(input => input.addEventListener("change", () => {
    const label = document.querySelector('[data-file-label="' + input.dataset.documentType + '"]');
    if (label) label.textContent = input.files?.[0]?.name || "Файл не вибрано";
  }));
  if (!client) {
    message.textContent = "Портал тимчасово недоступний: не налаштовано підключення.";
    submit.disabled = true;
    return;
  }

  async function loadStatus() {
    $("candidate-submit-view").hidden = true;
    $("candidate-status-view").hidden = false;
    const target = $("candidate-status-result");
    target.textContent = "Перевіряємо статус…";
    const { data, error } = await client.functions.invoke("candidate-portal", { body: { action: "status", access_token: accessToken } });
    if (error || !data?.success) {
      target.className = "candidate-status-result rejected";
      target.textContent = data?.error || "Не вдалося перевірити заявку. Скористайтеся повним індивідуальним посиланням.";
      return;
    }
    const app = data.application;
    const status = statuses[app.status] || ["Статус оновлюється", "Будь ласка, перевірте пізніше."];
    target.className = "candidate-status-result" + (app.status === "rejected" ? " rejected" : app.status === "submitted" ? " pending" : "");
    target.innerHTML = "<strong>" + status[0] + "</strong><div>Номер заявки: " + escapeHtml(app.application_number) + "</div><div>" + escapeHtml(app.public_status_message || status[1]) + "</div><small>Последнее обновление: " + escapeHtml(new Date(app.updated_at).toLocaleString("ru-RU")) + "</small>";
  }
  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  }
  if (accessToken) {
    void loadStatus();
    $("candidate-refresh").addEventListener("click", loadStatus);
    return;
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    message.textContent = "";
    success.hidden = true;
    const selectedDocuments = documentInputs
      .filter(input => input.files && input.files.length)
      .map(input => ({ document_type: input.dataset.documentType, file: input.files[0] }));
    const selectedTypes = new Set(selectedDocuments.map(item => item.document_type));
    if (!selectedTypes.has("resume") || !selectedTypes.has("signed_application")) {
      message.textContent = "Додайте обидва обов’язкові документи: резюме та підписану заяву.";
      document.querySelector(".candidate-docs-panel")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (selectedDocuments.length > 7) { message.textContent = "Можна додати не більше семи файлів."; return; }
    for (const item of selectedDocuments) {
      if (item.file.size > 2 * 1024 * 1024) { message.textContent = "Розмір кожного файлу не повинен перевищувати 2 МБ."; return; }
      if (!["application/pdf","image/jpeg","image/png"].includes(item.file.type)) { message.textContent = "Дозволені лише PDF, JPG та PNG."; return; }
    }
    const filePayload = await Promise.all(selectedDocuments.map(({document_type,file}) => new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ document_type, file_name:file.name, mime_type:file.type, data_base64:String(reader.result).split(",")[1] || "" });
      reader.onerror = reject;
      reader.readAsDataURL(file);
    })));
    const data = new FormData(form);
    const body = {
      action:"submit",
      family_name:data.get("family_name"),
      given_name:data.get("given_name"),
      middle_name:data.get("middle_name"),
      contact_email:data.get("contact_email"),
      contact_phone:data.get("contact_phone"),
      personal_data:{
        birth_date:data.get("birth_date")||null,
        tax_id:data.get("tax_id")||null,
        gender:data.get("gender")||null,
        id_document_type:data.get("id_document_type")||null,
        id_document_series:data.get("id_document_series")||null,
        id_document_number:data.get("id_document_number")||null,
        id_document_issuer:data.get("id_document_issuer")||null,
        id_document_issue_date:data.get("id_document_issue_date")||null,
        phone_primary:data.get("contact_phone")||null,
        phone_additional:data.get("phone_additional")||null,
        email:data.get("contact_email")||null,
        registration_address:data.get("registration_address")||null,
        actual_address:data.get("actual_address")||null
      },
      desired_position:data.get("desired_position"),
      message:data.get("message"),
      military_registration_category:data.get("military_registration_category") || "unknown",
      military_registration_status:data.get("military_registration_status") || "unknown",
      website:data.get("website"),
      consent:$("consent").checked,
      files:filePayload
    };
    submit.disabled = true;
    submit.textContent = "Надсилання…";
    try {
      const { data: result, error } = await client.functions.invoke("candidate-portal", { body });
      if (error || !result?.success) throw new Error(result?.error || "Не вдалося надіслати заявку.");
      const link = location.origin + location.pathname + "#access=" + encodeURIComponent(result.access_token);
      history.replaceState({}, "", link);
      form.hidden = true;
      success.hidden = false;
      success.innerHTML = "<strong>Заявка принята.</strong><p>Номер заявки: <b>" + escapeHtml(result.application_number) + "</b></p><p>Сохраните индивидуальную ссылку. Она понадобится для повторной проверки статуса, а восстановить её без подтверждения электронной почты пока нельзя.</p><p><a href=\"" + link + "\">Открыть статус заявки</a></p><button type=\"button\" class=\"logout\" id=\"copy-candidate-link\">Скопировать индивидуальную ссылку</button>" + (result.upload_warning ? "<p>Внимание: не все вложения удалось загрузить. Сообщите об этом HR при тестировании.</p>" : "");
      $("copy-candidate-link").addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(link); $("copy-candidate-link").textContent = "Посилання скопійовано"; }
        catch { $("copy-candidate-link").textContent = "Скопіюйте посилання з адресного рядка"; }
      });
    } catch (error) {
      let readableError = error?.message || "Помилка надсилання.";
      if (error?.context && typeof error.context.json === "function") {
        try {
          const serverError = await error.context.json();
          if (serverError?.error) readableError = serverError.error;
          if (serverError?.error_code) readableError += " (" + serverError.error_code + ")";
        } catch {}
      }
      message.textContent = readableError;
      submit.disabled = false;
      submit.textContent = "Надіслати заявку";
    }
  });
})();