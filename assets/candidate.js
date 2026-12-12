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
    submitted: ["Получена", "Заявка поступила в HR и ожидает рассмотрения."],
    in_review: ["На рассмотрении", "Кадровый специалист рассматривает вашу заявку."],
    documents_requested: ["Требуются дополнительные документы", "Пожалуйста, ознакомьтесь с сообщением кадрового специалиста."],
    approved: ["Одобрена", "Ваша заявка одобрена. С вами свяжутся для дальнейшего оформления."],
    rejected: ["Рассмотрение завершено", "По вашей заявке принято решение. При необходимости свяжитесь с компанией."]
  };
  if (!client) {
    message.textContent = "Портал временно недоступен: не настроено подключение.";
    submit.disabled = true;
    return;
  }

  async function loadStatus() {
    $("candidate-submit-view").hidden = true;
    $("candidate-status-view").hidden = false;
    const target = $("candidate-status-result");
    target.textContent = "Проверяем статус…";
    const { data, error } = await client.functions.invoke("candidate-portal", { body: { action: "status", access_token: accessToken } });
    if (error || !data?.success) {
      target.className = "candidate-status-result rejected";
      target.textContent = data?.error || "Не удалось проверить заявку. Используйте полную индивидуальную ссылку.";
      return;
    }
    const app = data.application;
    const status = statuses[app.status] || ["Статус обновляется", "Пожалуйста, проверьте позже."];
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
    const files = Array.from($("candidate-files").files || []);
    if (files.length > 3) { message.textContent = "Можно прикрепить не более трёх файлов."; return; }
    for (const file of files) {
      if (file.size > 2 * 1024 * 1024) { message.textContent = "Каждый файл должен быть не больше 2 МБ."; return; }
      if (!["application/pdf","image/jpeg","image/png"].includes(file.type)) { message.textContent = "Разрешены только PDF, JPG и PNG."; return; }
    }
    const filePayload = await Promise.all(files.map(file => new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ file_name:file.name, mime_type:file.type, data_base64:String(reader.result).split(",")[1] || "" });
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
      desired_position:data.get("desired_position"),
      message:data.get("message"),
      website:data.get("website"),
      consent:$("consent").checked,
      files:filePayload
    };
    submit.disabled = true;
    submit.textContent = "Отправка…";
    try {
      const { data: result, error } = await client.functions.invoke("candidate-portal", { body });
      if (error || !result?.success) throw new Error(result?.error || "Не удалось отправить заявку.");
      const link = location.origin + location.pathname + "#access=" + encodeURIComponent(result.access_token);
      history.replaceState({}, "", link);
      form.hidden = true;
      success.hidden = false;
      success.innerHTML = "<strong>Заявка принята.</strong><p>Номер заявки: <b>" + escapeHtml(result.application_number) + "</b></p><p>Сохраните индивидуальную ссылку. Она понадобится для повторной проверки статуса, а восстановить её без подтверждения электронной почты пока нельзя.</p><p><a href=\"" + link + "\">Открыть статус заявки</a></p><button type=\"button\" class=\"logout\" id=\"copy-candidate-link\">Скопировать индивидуальную ссылку</button>" + (result.upload_warning ? "<p>Внимание: не все вложения удалось загрузить. Сообщите об этом HR при тестировании.</p>" : "");
      $("copy-candidate-link").addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(link); $("copy-candidate-link").textContent = "Ссылка скопирована"; }
        catch { $("copy-candidate-link").textContent = "Скопируйте ссылку из адресной строки"; }
      });
    } catch (error) {
      message.textContent = error.message || "Ошибка отправки.";
      submit.disabled = false;
      submit.textContent = "Отправить заявку";
    }
  });
})();