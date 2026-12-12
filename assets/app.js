(() => {
  const root = document.getElementById("app");
  const cfg = window.NEXUS_CONFIG || {};
  const configured = cfg.supabaseUrl && cfg.supabaseAnonKey && !cfg.supabaseAnonKey.includes("PASTE_");
  const client = configured && window.supabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  let renderSequence = 0;

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  async function getFunctionFailureMessage(error, data, fallback) {
    let payload = data && typeof data === "object" ? data : null;
    if ((!payload || !payload.error) && error?.context?.clone) {
      try { payload = await error.context.clone().json(); } catch { /* response body may not be JSON */ }
    }
    const reason = payload?.error || payload?.message || error?.message || fallback;
    const code = payload?.error_code || (error?.context?.status ? "HTTP " + error.context.status : "");
    const technical = payload?.technical_reason;
    return "Не удалось сохранить. Причина: " + String(reason).slice(0, 700)
      + (code ? " [" + String(code).slice(0, 80) + "]" : "")
      + (technical && technical !== reason ? "\nТехническая информация: " + String(technical).slice(0, 500) : "");
  }
  function renderLogin(message = "") {
    root.innerHTML = `
      <main class="auth-wrap"><section class="auth-card">
        <div class="auth-brand"><div class="brand-mark">N</div><div><h1>NEXUS ERP 2.0</h1><p>Корпоративная платформа управления</p></div></div>
        <h2>Вход в систему</h2><p class="sub">Используйте рабочую учётную запись NEXUS.</p>
        <form id="login-form">
          <div class="field"><label for="login">Электронная почта или логин</label><input id="login" name="login" type="text" autocomplete="username" placeholder="name@company.com или login" required></div>
          <div class="field"><label for="password">Пароль</label><input id="password" name="password" type="password" autocomplete="current-password" placeholder="Введите пароль" required></div>
          <button class="primary" type="submit" ${client ? "" : "disabled"}>Войти</button>
          <div class="message" id="login-message">${escapeHtml(message || (client ? "" : "Не настроен публичный ключ Supabase в config.js."))}</div>
        </form>
        <div class="auth-foot">Защищённый доступ · Nexus Group<br><a href="candidate.html" style="display:inline-block;margin-top:10px;color:#9bb4ff;text-decoration:none">Я хочу устроиться на работу →</a></div>
      </section></main>`;
    const form = document.getElementById("login-form");
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (!client) return;
      const button = form.querySelector("button");
      const msg = document.getElementById("login-message");
      button.disabled = true; button.textContent = "Проверка…"; msg.textContent = "";
      const data = new FormData(form);
      const identifier = String(data.get("login") || "").trim();
      const email = identifier.includes("@") ? identifier.toLowerCase() : `${identifier.toLowerCase()}@accounts.nexus.invalid`;
      const { error } = await client.auth.signInWithPassword({email, password:data.get("password")});
      if (error) { msg.textContent = "Не удалось войти. Проверьте почту и пароль."; button.disabled = false; button.textContent = "Войти"; }
    });
  }

  function renderPasswordChange(session) {
    root.innerHTML = `
      <main class="auth-wrap"><section class="auth-card">
        <div class="auth-brand"><div class="brand-mark">N</div><div><h1>NEXUS ERP 2.0</h1><p>Nexus Group</p></div></div>
        <h2>Смена временного пароля</h2><p class="sub">Перед первым входом установите свой постоянный пароль.</p>
        <form id="first-password-form">
          <div class="field"><label for="new-password">Новый пароль</label><input id="new-password" name="password" type="password" minlength="12" autocomplete="new-password" required></div>
          <div class="field"><label for="confirm-password">Повторите пароль</label><input id="confirm-password" name="confirm_password" type="password" minlength="12" autocomplete="new-password" required></div>
          <button class="primary" type="submit">Сохранить пароль</button>
          <div class="message" id="first-password-message"></div>
        </form>
      </section></main>`;
    document.getElementById("first-password-form").addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      const password = String(data.get("password") || "");
      const confirmation = String(data.get("confirm_password") || "");
      const message = document.getElementById("first-password-message");
      const button = form.querySelector("button");
      if (password.length < 12) { message.textContent = "Пароль должен содержать не менее 12 символов."; return; }
      if (password !== confirmation) { message.textContent = "Пароли не совпадают."; return; }
      button.disabled = true; button.textContent = "Сохранение…"; message.textContent = "";
      const { error } = await client.auth.updateUser({ password });
      if (error) { message.textContent = "Не удалось изменить пароль. Попробуйте ещё раз."; button.disabled = false; button.textContent = "Сохранить пароль"; return; }
      const { data: completed, error: completeError } = await client.functions.invoke("account-security", { body: { action: "complete" } });
      if (completeError || !completed?.completed) { message.textContent = "Пароль изменён, но не удалось завершить настройку. Обновите страницу."; button.disabled = false; button.textContent = "Сохранить пароль"; return; }
      const { data: current } = await client.auth.getSession();
      void renderSession(current.session || session);
    });
  }

  function renderLoading() {
    root.innerHTML = '<section class="loading-screen"><div class="brand-mark">N</div><p>Проверка доступа к Nexus Group…</p></section>';
  }

  function renderNoAccess(message) {
    root.innerHTML = `
      <main class="auth-wrap"><section class="auth-card">
        <div class="auth-brand"><div class="brand-mark">N</div><div><h1>NEXUS ERP 2.0</h1><p>Nexus Group</p></div></div>
        <h2>Доступ не настроен</h2><p class="sub">${escapeHtml(message)}</p>
        <button class="primary" id="signout">Выйти из учётной записи</button>
      </section></main>`;
    document.getElementById("signout").addEventListener("click", () => client.auth.signOut());
  }

  async function renderUsersPage(user, context) {
    const tenant = context.tenants[0];
    const rootContent = document.querySelector(".content");
    if (!rootContent) return;
    rootContent.innerHTML = `
      <div class="eyebrow">${escapeHtml(tenant.name)}</div>
      <div class="users-heading">
        <div><h1 class="page-title" id="users-page-title">Пользователи</h1><p class="page-desc" id="users-page-desc">Учётные записи и доступ к компаниям группы.</p></div>
        <div class="org-actions">
          <button class="primary invite-toggle" id="show-create-user" hidden>Создать по логину</button>
          <button class="primary invite-toggle" id="show-invite" hidden>Пригласить пользователя</button>
          <button class="primary invite-toggle" id="show-add-existing" hidden>Добавить пользователя группы</button>
        </div>
      </div>
      <section class="invite-panel" id="create-user-panel" hidden>
        <h2>Создание учётной записи</h2>
        <p class="page-desc">Сотрудник будет входить по логину и временному паролю. При первом входе система попросит сменить пароль.</p>
        <form id="create-user-form" class="org-form">
          <div class="field"><label for="create-login">Логин</label><input id="create-login" name="login_name" maxlength="32" pattern="[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]" required placeholder="ivan.petrov"></div>
          <div class="field"><label for="create-display-name">Имя пользователя</label><input id="create-display-name" name="display_name" maxlength="160" required placeholder="Иван Петров"></div>
          <div class="field"><label for="create-company">Компания</label><select id="create-company" name="company_id" required></select></div>
          <div class="field"><label for="create-employee">Сотрудник компании</label><select id="create-employee" name="employee_id" required><option value="">Сначала выберите компанию</option></select></div>
          <div class="field"><label for="create-role">Роль</label><select id="create-role" name="role_code"><option value="employee">Сотрудник</option><option value="company_admin">Администратор компании</option></select></div>
          <div class="org-actions"><button class="primary" type="submit" id="create-user-submit">Создать учётную запись</button><span class="message" id="create-user-message"></span></div>
        </form>
        <div id="create-user-result"></div>
      </section>
      <section class="invite-panel" id="invite-panel" hidden>
        <h2>Приглашение в группу</h2>
        <p class="page-desc">На указанный адрес будет отправлено приглашение для создания учётной записи.</p>
        <form id="invite-form" class="invite-form">
          <div class="field"><label for="invite-email">Рабочая электронная почта</label><input id="invite-email" name="email" type="email" placeholder="name@company.com" required></div>
          <button class="primary" type="submit">Отправить приглашение</button>
          <div class="message" id="invite-message"></div>
        </form>
      </section>
      <section class="invite-panel" id="existing-user-panel" hidden>
        <h2>Добавление существующего пользователя</h2>
        <p class="page-desc">Введите точный рабочий адрес. Поиск покажет только совпавшую учётную запись группы.</p>
        <form id="existing-user-form" class="org-form">
          <div class="field"><label for="existing-user-email">Электронная почта пользователя</label><input id="existing-user-email" name="email" type="email" required placeholder="name@company.com"></div>
          <div class="field"><label for="existing-company">Компания</label><select id="existing-company" name="company_id" required></select></div>
          <div class="field"><label for="existing-role">Роль</label><select id="existing-role" name="role_code"><option value="employee">Сотрудник</option><option value="company_admin">Администратор компании</option></select></div>
          <button class="primary" type="submit" id="existing-user-search">Найти пользователя</button>
          <div class="message" id="existing-user-message"></div>
          <div id="existing-user-result"></div>
        </form>
      </section>
      <section class="users-panel">
        <div class="users-toolbar"><h2 id="users-list-title">Пользователи</h2><button class="logout" id="refresh-users">Обновить</button></div>
        <div id="users-result" class="users-result"><p class="page-desc">Загрузка списка…</p></div>
      </section>`;
    const invitePanel = document.getElementById("invite-panel");
    const createUserPanel = document.getElementById("create-user-panel");
    const existingPanel = document.getElementById("existing-user-panel");
    document.getElementById("show-create-user").addEventListener("click", () => { createUserPanel.hidden = !createUserPanel.hidden; });
    document.getElementById("show-invite").addEventListener("click", () => { invitePanel.hidden = !invitePanel.hidden; });
    document.getElementById("show-add-existing").addEventListener("click", () => { existingPanel.hidden = !existingPanel.hidden; });
    let managementScope = "group";
    let managedCompanies = [];
    let linkableEmployees = [];
    const companySelect = document.getElementById("existing-company");
    const createCompanySelect = document.getElementById("create-company");
    const createEmployeeSelect = document.getElementById("create-employee");
    function refreshEmployeeOptions() {
      const companyId = createCompanySelect.value;
      const eligible = linkableEmployees.filter(employee =>
        (employee.employments || []).some(employment => employment.company_id === companyId && employment.status === "active")
      );
      createEmployeeSelect.innerHTML = eligible.length
        ? '<option value="">Выберите сотрудника</option>' + eligible.map(employee => {
            const fullName = [employee.family_name, employee.given_name, employee.middle_name].filter(Boolean).join(" ") || employee.display_name || "Без имени";
            const label = employee.employee_number ? fullName + " · № " + employee.employee_number : fullName;
            return '<option value="' + escapeHtml(employee.id) + '">' + escapeHtml(label) + '</option>';
          }).join("")
        : '<option value="">Нет доступных сотрудников</option>';
      createEmployeeSelect.disabled = eligible.length === 0;
      document.getElementById("create-user-submit").disabled = eligible.length === 0;
      document.getElementById("create-user-message").textContent = eligible.length
        ? ""
        : "В этой компании пока нет активных сотрудников без учётной записи. Сначала создайте карточку в разделе «Кадровый учёт».";
    }
    createCompanySelect.addEventListener("change", refreshEmployeeOptions);
    createEmployeeSelect.addEventListener("change", () => {
      const selected = linkableEmployees.find(employee => employee.id === createEmployeeSelect.value);
      if (!selected) return;
      const fullName = [selected.family_name, selected.given_name, selected.middle_name].filter(Boolean).join(" ") || selected.display_name || "";
      if (fullName) document.getElementById("create-display-name").value = fullName;
    });

    async function loadUsers(searchEmail = null) {
      const target = document.getElementById("users-result");
      const refresh = document.getElementById("refresh-users");
      target.innerHTML = '<p class="page-desc">Загрузка списка…</p>';
      if (refresh) refresh.disabled = true;
      const { data, error } = await client.functions.invoke("list-group-users", {
        body: { tenant_id: tenant.id, ...(searchEmail ? { search_email: searchEmail } : {}) }
      });
      if (refresh) refresh.disabled = false;
      if (error || !data?.success) {
        target.innerHTML = '<p class="page-desc">Не удалось загрузить список. Проверьте права доступа.</p>';
        return null;
      }
      managementScope = data.scope === "group" ? "group" : "company";
      managedCompanies = data.companies || [];
      document.getElementById("show-invite").hidden = managementScope !== "group";
      document.getElementById("show-create-user").hidden = managementScope !== "group";
      document.getElementById("show-add-existing").hidden = managementScope !== "company";
      createUserPanel.hidden = managementScope !== "group" || createUserPanel.hidden;
      invitePanel.hidden = managementScope !== "group" || invitePanel.hidden;
      document.getElementById("users-page-title").textContent = managementScope === "group" ? "Пользователи группы" : "Пользователи компании";
      document.getElementById("users-page-desc").textContent = managementScope === "group"
        ? "Учётные записи и доступ к компаниям группы."
        : "Пользователи только тех компаний, которыми вы уполномочены управлять.";
      document.getElementById("users-list-title").textContent = managementScope === "group" ? "Участники группы" : "Участники компании";
      companySelect.innerHTML = managedCompanies.map(company => `<option value="${escapeHtml(company.id)}">${escapeHtml(company.name)}</option>`).join("");
      document.getElementById("create-company").innerHTML = managedCompanies.map(company => `<option value="${escapeHtml(company.id)}">${escapeHtml(company.name)}</option>`).join("");
      const { data: employeeData, error: employeeError } = await client.functions.invoke("hr-employees", {
        body: { tenant_id: tenant.id, linkable_only: true }
      });
      linkableEmployees = !employeeError && employeeData?.success ? (employeeData.employees || []) : [];
      refreshEmployeeOptions();
      if (employeeError || !employeeData?.success) {
        document.getElementById("create-user-message").textContent = employeeData?.error || "Не удалось загрузить список сотрудников.";
        document.getElementById("create-user-submit").disabled = true;
      }
      const users = data.users || [];
      if (!users.length) {
        target.innerHTML = '<p class="page-desc">Пользователей пока нет.</p>';
      } else {
        target.innerHTML = `
          <div class="table-wrap"><table class="users-table">
            <thead><tr><th>Пользователь</th><th>Компании</th><th>Роли</th><th>Статус</th><th>Доступ</th></tr></thead>
            <tbody>${users.map(item => {
              const name = item.display_name || item.login_name || item.email || "Без имени";
              const subline = item.login_name ? `Логин: ${item.login_name}` : (item.email || "");
              const companies = (item.companies || []).map(c => c.company_name).join(", ") || "Не назначены";
              const roles = (item.roles || []).map(r => r.role_name).join(", ") || "Не назначена";
              const status = item.membership_status === "active" ? "Активен" : "Ожидает приглашения";
              const companyOptions = managedCompanies.map(company => `<option value="${escapeHtml(company.id)}">${escapeHtml(company.name)}</option>`).join("");
              const isSelf = item.user_id === user.id;
              const controls = item.membership_status !== "active" || isSelf || !managedCompanies.length
                ? '<small>Назначение недоступно</small>'
                : `<div class="access-controls"><select aria-label="Компания" data-company-for="${escapeHtml(item.user_id)}">${companyOptions}</select><select aria-label="Роль" data-role-for="${escapeHtml(item.user_id)}"><option value="employee">Сотрудник</option><option value="company_admin">Администратор компании</option></select><button class="logout assign-access" data-user-id="${escapeHtml(item.user_id)}">Назначить</button></div>`;
              return `<tr><td><strong>${escapeHtml(name)}</strong><small>${escapeHtml(subline)}</small></td><td>${escapeHtml(companies)}</td><td>${escapeHtml(roles)}</td><td><span class="state-pill ${item.membership_status === "active" ? "active" : "pending"}">${status}</span></td><td>${controls}</td></tr>`;
            }).join("")}</tbody>
          </table></div>`;
      }
      const candidates = data.candidates || [];
      const candidateTarget = document.getElementById("existing-user-result");
      if (searchEmail && candidateTarget) {
        if (!candidates.length) {
          candidateTarget.innerHTML = '<p class="page-desc">Активный пользователь с таким адресом не найден среди участников группы или он уже состоит в выбранной компании.</p>';
        } else {
          candidateTarget.innerHTML = candidates.map(candidate => `
            <div class="access-controls">
              <span><strong>${escapeHtml(candidate.display_name || candidate.email)}</strong><small>${escapeHtml(candidate.email)}</small></span>
              <button class="primary add-existing-user" data-user-id="${escapeHtml(candidate.user_id)}">Добавить в компанию</button>
            </div>`).join("");
        }
      }
      return data;
    }

    document.getElementById("refresh-users").addEventListener("click", () => loadUsers());
    document.getElementById("users-result").addEventListener("click", async event => {
      const button = event.target.closest(".assign-access");
      if (!button) return;
      const userId = button.dataset.userId;
      const companyId = document.querySelector(`[data-company-for="${CSS.escape(userId)}"]`)?.value;
      const roleCode = document.querySelector(`[data-role-for="${CSS.escape(userId)}"]`)?.value;
      if (!companyId || !roleCode) return;
      button.disabled = true; button.textContent = "Сохранение…";
      const membership = await client.functions.invoke("add-company-member", {
        body: { tenant_id: tenant.id, company_id: companyId, user_id: userId }
      });
      if (membership.error || !membership.data?.success) {
        button.disabled = false; button.textContent = "Назначить";
        alert(membership.data?.error || "Не удалось назначить компанию.");
        return;
      }
      const assignment = await client.functions.invoke("assign-company-role", {
        body: { tenant_id: tenant.id, company_id: companyId, user_id: userId, role_code: roleCode }
      });
      if (assignment.error || !assignment.data?.success) {
        button.disabled = false; button.textContent = "Назначить";
        alert(assignment.data?.error || "Компания назначена, но роль сохранить не удалось.");
        await loadUsers();
        return;
      }
      await loadUsers();
    });

    document.getElementById("existing-user-form").addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const email = String(new FormData(form).get("email") || "").trim();
      const message = document.getElementById("existing-user-message");
      const button = document.getElementById("existing-user-search");
      message.textContent = "";
      button.disabled = true; button.textContent = "Поиск…";
      await loadUsers(email);
      button.disabled = false; button.textContent = "Найти пользователя";
    });
    document.getElementById("existing-user-result").addEventListener("click", async event => {
      const button = event.target.closest(".add-existing-user");
      if (!button) return;
      const form = document.getElementById("existing-user-form");
      const formData = new FormData(form);
      const companyId = String(formData.get("company_id") || "");
      const roleCode = String(formData.get("role_code") || "employee");
      const userId = button.dataset.userId;
      if (!companyId) return;
      button.disabled = true; button.textContent = "Добавление…";
      const membership = await client.functions.invoke("add-company-member", {
        body: { tenant_id: tenant.id, company_id: companyId, user_id: userId }
      });
      if (membership.error || !membership.data?.success) {
        button.disabled = false; button.textContent = "Добавить в компанию";
        alert(membership.data?.error || "Не удалось добавить пользователя в компанию.");
        return;
      }
      const assignment = await client.functions.invoke("assign-company-role", {
        body: { tenant_id: tenant.id, company_id: companyId, user_id: userId, role_code: roleCode }
      });
      if (assignment.error || !assignment.data?.success) {
        alert(assignment.data?.error || "Пользователь добавлен, но роль назначить не удалось.");
      }
      document.getElementById("existing-user-result").innerHTML = "";
      form.reset();
      await loadUsers();
    });

    document.getElementById("invite-form").addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector("button");
      const msg = document.getElementById("invite-message");
      const email = new FormData(form).get("email");
      button.disabled = true; button.textContent = "Отправка…"; msg.textContent = "";
      const { data, error } = await client.functions.invoke("invite-group-user", { body: { email, tenant_id: tenant.id } });
      if (error || !data?.success) {
        msg.textContent = data?.error || "Не удалось отправить приглашение. Проверьте права и настройки почты.";
      } else {
        msg.textContent = "Приглашение отправлено. Пользователь добавлен со статусом ожидания.";
        form.reset();
        await loadUsers();
      }
      button.disabled = false; button.textContent = "Отправить приглашение";
    });
    document.getElementById("create-user-form").addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = document.getElementById("create-user-submit");
      const message = document.getElementById("create-user-message");
      const result = document.getElementById("create-user-result");
      const values = Object.fromEntries(new FormData(form).entries());
      button.disabled = true; button.textContent = "Создание…"; message.textContent = ""; result.innerHTML = "";
      const { data, error } = await client.functions.invoke("create-group-user", { body: { tenant_id: tenant.id, ...values } });
      if (error || !data?.success) {
        message.textContent = data?.error || "Не удалось создать учётную запись.";
      } else {
        result.innerHTML = `<div class="notice"><strong>Учётная запись создана</strong><p>Логин: <strong>${escapeHtml(data.login_name)}</strong></p><p>Связь с карточкой сотрудника: создана.</p><p>Временный пароль: <code>${escapeHtml(data.temporary_password)}</code></p><p>Сохраните пароль и передайте сотруднику. Повторно он не будет показан.</p></div>`;
        form.reset();
        await loadUsers();
      }
      button.disabled = !createEmployeeSelect.value; button.textContent = "Создать учётную запись";
    });
    await loadUsers();
  }

  async function renderOrgStructurePage(user, context) {
    const tenant = context.tenants[0];
    const companies = tenant.companies || [];
    const content = document.querySelector(".content");
    if (!content) return;
    content.innerHTML = `
      <div class="eyebrow">${escapeHtml(tenant.name)}</div>
      <div class="users-heading"><div><h1 class="page-title">Организационная структура</h1><p class="page-desc">Подразделения, должности и аналитические параметры группы.</p></div><div class="org-actions"><button class="logout" id="org-import-toggle">Импорт Excel</button><button class="primary invite-toggle" id="org-new">Добавить подразделение</button></div></div>
      <section class="invite-panel" id="org-editor" hidden>
        <h2 id="org-editor-title">Новое подразделение</h2>
        <form id="org-form" class="org-form">
          <input type="hidden" name="unit_id">
          <div class="field"><label for="org-name">Название</label><input id="org-name" name="name" maxlength="160" required placeholder="Например, Отдел кадров"></div>
          <div class="field"><label for="org-code">Код (латиница, цифры, _ или -)</label><input id="org-code" name="code" maxlength="80" pattern="[a-z0-9][a-z0-9_-]*" required placeholder="hr_department"></div>
          <div class="field"><label for="org-type">Тип подразделения</label><select id="org-type" name="unit_type_id" required></select></div>
          <div class="field"><label for="org-company">Компания</label><select id="org-company" name="company_id"><option value="">Общее подразделение группы</option>${companies.map(c=>`<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join("")}</select></div>
          <div class="field"><label for="org-parent">Родительское подразделение</label><select id="org-parent" name="parent_unit_id"><option value="">Без родителя — верхний уровень</option></select></div>
          <div class="org-actions"><button class="primary" type="submit" id="org-save">Сохранить</button><button class="logout" type="button" id="org-cancel">Отмена</button><span class="message" id="org-message"></span></div>
        </form>
      </section>
      <section class="invite-panel" id="org-import-panel" hidden>
        <h2>Импорт оргструктуры из Excel</h2>
        <p class="page-desc">Поддерживаются колонки «Посада», «Відділ», «Код відділу», «Проект», «Регіон», «Місто». Сначала появится предварительный просмотр. Карточки сотрудников не создаются.</p>
        <div class="org-form">
          <div class="field"><label for="org-import-company">Компания</label><select id="org-import-company" required><option value="">Выберите компанию</option></select></div>
          <div class="field"><label for="org-import-file">Файл Excel</label><input id="org-import-file" type="file" accept=".xlsx,.xls" /></div>
        </div>
        <div id="org-import-preview" class="users-result"><p class="page-desc">Выберите Excel-файл для проверки.</p></div>
        <div class="org-actions"><button class="primary" type="button" id="org-import-commit" disabled>Импортировать данные</button><button class="logout" type="button" id="org-import-cancel">Закрыть</button><span class="message" id="org-import-message"></span></div>
      </section>
      <section class="users-panel"><div class="users-toolbar"><h2>Подразделения</h2><button class="logout" id="org-refresh">Обновить</button></div><div id="org-result" class="users-result"><p class="page-desc">Загрузка…</p></div></section>`;
    const editor=document.getElementById("org-editor");
    const form=document.getElementById("org-form");
    let units=[], types=[];
    const showMessage=(message)=>{document.getElementById("org-message").textContent=message||"";};
    const resetEditor=()=>{form.reset();form.elements.unit_id.value="";document.getElementById("org-editor-title").textContent="Новое подразделение";showMessage("");};
    const openEditor=(unit=null)=>{
      resetEditor();
      document.getElementById("org-type").innerHTML=types.map(t=>`<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join("");
      document.getElementById("org-parent").innerHTML='<option value="">Без родителя — верхний уровень</option>'+units.filter(u=>u.status==="active"&&u.id!==unit?.id).map(u=>`<option value="${escapeHtml(u.id)}">${escapeHtml(u.name)}</option>`).join("");
      if(unit){
        document.getElementById("org-editor-title").textContent="Изменить подразделение";
        form.elements.unit_id.value=unit.id;form.elements.name.value=unit.name;form.elements.code.value=unit.code;
        form.elements.unit_type_id.value=unit.unit_type_id;form.elements.company_id.value=unit.company_id||"";
        form.elements.parent_unit_id.value=unit.parent_unit_id||"";
      }
      editor.hidden=false;editor.scrollIntoView({behavior:"smooth",block:"start"});
    };
    const callOrg=async(action,payload={})=>{
      const {data,error}=await client.functions.invoke("manage-org-structure",{body:{action,tenant_id:tenant.id,...payload}});
      if(error||!data?.success)throw new Error(data?.error||"Операция не выполнена");
      return data;
    };
    const importPanel=document.getElementById("org-import-panel");
    const importPreview=document.getElementById("org-import-preview");
    const importCommit=document.getElementById("org-import-commit");
    const importCompany=document.getElementById("org-import-company");
    importCompany.innerHTML='<option value="">Выберите компанию</option>'+companies.map(c=>'<option value="'+escapeHtml(c.id)+'">'+escapeHtml(c.name)+'</option>').join("");
    let importRows=[],importHash="",importFileName="";
    const normalizeImportHeader=value=>String(value??"").toLowerCase().replace(/[\s_().-]+/g," ").trim();
    const importAliases={
      position:["посада","должность","position"],
      department:["відділ","отдел","department"],
      turkish_department_code:["код відділу","код отдела","код отдела для турции","department code"],
      project_name:["проект","название проекта для турции","назва проекту","project"],
      region:["регіон","регион","region"],
      city:["місто","город","city"]
    };
    function previewOrgImport(rows){
      const departments=new Set(rows.map(r=>r.department).filter(Boolean));
      const positions=new Set(rows.map(r=>r.position).filter(Boolean));
      const mapped=rows.filter(r=>r.department&&r.position).length;
      const catalogOnly=rows.filter(r=>(r.department&&!r.position)||(!r.department&&r.position)).length;
      let html='<div class="notice">Строк: <strong>'+rows.length+'</strong> · Подразделений: <strong>'+departments.size+'</strong> · Должностей: <strong>'+positions.size+'</strong> · Связанных строк: <strong>'+mapped+'</strong> · Отдельных значений: <strong>'+catalogOnly+'</strong></div>';
      html+='<p class="page-desc">Пустой отдел или должность допустимы: такие строки пополняют соответствующий справочник. Штатные ставки и карточки сотрудников не создаются.</p>';
      html+='<div class="table-wrap"><table class="users-table"><thead><tr><th>Строка Excel</th><th>Отдел</th><th>Должность</th><th>Код отдела</th><th>Проект</th><th>Регион</th><th>Город</th></tr></thead><tbody>';
      rows.slice(0,20).forEach(r=>{html+='<tr><td>'+r.source_row_number+'</td><td>'+escapeHtml(r.department||"—")+'</td><td>'+escapeHtml(r.position||"—")+'</td><td>'+escapeHtml(r.turkish_department_code||"—")+'</td><td>'+escapeHtml(r.project_name||"—")+'</td><td>'+escapeHtml(r.region||"—")+'</td><td>'+escapeHtml(r.city||"—")+'</td></tr>';});
      html+='</tbody></table></div><p class="page-desc">Показаны первые '+Math.min(20,rows.length)+' строк. Пустые ячейки допустимы. Полностью одинаковые сочетания объединяются, разные аналитические значения сохраняются отдельно.</p>';
      importPreview.innerHTML=html;
      importCommit.disabled=!rows.length||!importCompany.value;
    }
    document.getElementById("org-import-toggle").addEventListener("click",()=>{importPanel.hidden=!importPanel.hidden;});
    document.getElementById("org-import-cancel").addEventListener("click",()=>{importPanel.hidden=true;});
    importCompany.addEventListener("change",()=>{if(importRows.length)previewOrgImport(importRows);});
    document.getElementById("org-import-file").addEventListener("change",async event=>{
      const file=event.target.files?.[0];importRows=[];importHash="";importFileName=file?.name||"";importCommit.disabled=true;
      if(!file){importPreview.innerHTML='<p class="page-desc">Выберите Excel-файл.</p>';return;}
      try{
        if(!window.XLSX)throw new Error("Не подключена библиотека чтения Excel.");
        const bytes=await file.arrayBuffer();
        const workbook=XLSX.read(bytes,{type:"array",cellDates:false});
        const sheet=workbook.Sheets[workbook.SheetNames[0]];
        if(!sheet)throw new Error("В файле не найден лист с данными.");
        const matrix=XLSX.utils.sheet_to_json(sheet,{header:1,defval:"",raw:false});
        let headerIndex=-1,map={};
        for(let i=0;i<Math.min(matrix.length,15);i++){
          const normalized=matrix[i].map(normalizeImportHeader),candidate={};
          Object.entries(importAliases).forEach(([field,aliases])=>{const index=normalized.findIndex(v=>aliases.includes(v));if(index>=0)candidate[field]=index;});
          if(candidate.position!==undefined&&candidate.department!==undefined){headerIndex=i;map=candidate;break;}
        }
        if(headerIndex<0)throw new Error("Не найдены обязательные колонки «Посада» и «Відділ».");
        importRows=matrix.slice(headerIndex+1).map((cells,index)=>({
          source_row_number:headerIndex+index+2,
          position:String(cells[map.position]??"").trim(),
          department:String(cells[map.department]??"").trim(),
          turkish_department_code:map.turkish_department_code===undefined?"":String(cells[map.turkish_department_code]??"").trim(),
          project_name:map.project_name===undefined?"":String(cells[map.project_name]??"").trim(),
          region:map.region===undefined?"":String(cells[map.region]??"").trim(),
          city:map.city===undefined?"":String(cells[map.city]??"").trim()
        })).filter(r=>(r.position||r.department||r.turkish_department_code||r.project_name||r.region||r.city)&&!(["отдел","відділ"].includes(r.department.toLowerCase())&&["должность","посада"].includes(r.position.toLowerCase())));
        const digest=await crypto.subtle.digest("SHA-256",bytes);
        importHash=Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,"0")).join("");
        if(!importRows.length)throw new Error("В файле нет строк с данными.");
        previewOrgImport(importRows);
        document.getElementById("org-import-message").textContent="Файл прочитан. Проверьте предварительный просмотр.";
      }catch(error){importPreview.innerHTML='<p class="message">'+escapeHtml(error.message)+'</p>';document.getElementById("org-import-message").textContent="";}
    });
    importCommit.addEventListener("click",async()=>{
      const companyId=importCompany.value;
      if(!companyId||!importRows.length||!importHash)return;
      importCommit.disabled=true;importCommit.textContent="Импорт…";
      document.getElementById("org-import-message").textContent="";
      try{
        const {data,error}=await client.functions.invoke("org-structure-import",{body:{tenant_id:tenant.id,company_id:companyId,file_name:importFileName,file_hash:importHash,rows:importRows}});
        if(error||!data?.success)throw new Error(data?.error||error?.message||"Импорт не выполнен.");
        const msg=data.already_imported
          ?"Этот файл уже импортировался ранее. Записей: "+data.imported_rows+"."
          :"Импорт завершён. Строк: "+data.imported_rows+"; создано отделов: "+data.departments_created+"; должностей: "+data.positions_created+"; вариантов связей: "+(data.options_created??data.options??0)+". Штатные ставки и карточки сотрудников не создавались.";
        document.getElementById("org-import-message").textContent=msg;
        await loadOrg();
      }catch(error){document.getElementById("org-import-message").textContent=error.message;}
      finally{importCommit.textContent="Импортировать данные";importCommit.disabled=false;}
    });
    const depthOf=(unit)=>{
      let depth=0,parent=unit.parent_unit_id,seen=new Set([unit.id]);
      while(parent&&depth<20&&!seen.has(parent)){seen.add(parent);const p=units.find(x=>x.id===parent);if(!p)break;depth++;parent=p.parent_unit_id;}
      return depth;
    };
    async function loadOrg(){
      const target=document.getElementById("org-result");target.innerHTML='<p class="page-desc">Загрузка…</p>';
      try{
        const data=await callOrg("list");units=data.units||[];types=data.types||[];
        document.getElementById("org-type").innerHTML=types.map(t=>`<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join("");
        const sorted=[...units].sort((a,b)=>depthOf(a)-depthOf(b)||a.name.localeCompare(b.name,"ru"));
        if(!sorted.length){target.innerHTML='<p class="page-desc">Подразделений пока нет. Создайте первое подразделение группы.</p>';return;}
        target.innerHTML=`<div class="table-wrap"><table class="users-table"><thead><tr><th>Подразделение</th><th>Тип</th><th>Компания</th><th>Код</th><th>Действия</th></tr></thead><tbody>${sorted.map(u=>`<tr><td><strong>${"　".repeat(Math.min(depthOf(u),8))}${depthOf(u)?"↳ ":""}${escapeHtml(u.name)}</strong></td><td>${escapeHtml(u.unit_type_name)}</td><td>${escapeHtml(u.company_name||"Вся группа")}</td><td>${escapeHtml(u.code)}</td><td><button class="logout org-edit" data-id="${escapeHtml(u.id)}">Изменить</button> <button class="logout org-archive" data-id="${escapeHtml(u.id)}">Архивировать</button></td></tr>`).join("")}</tbody></table></div>`;
      }catch(error){target.innerHTML=`<p class="page-desc">${escapeHtml(error.message)}</p>`;}
    }
    document.getElementById("org-new").addEventListener("click",()=>openEditor());
    document.getElementById("org-cancel").addEventListener("click",()=>{editor.hidden=true;});
    document.getElementById("org-refresh").addEventListener("click",loadOrg);
    document.getElementById("org-result").addEventListener("click",async event=>{
      const edit=event.target.closest(".org-edit"),archive=event.target.closest(".org-archive");
      if(edit){const unit=units.find(x=>x.id===edit.dataset.id);if(unit)openEditor(unit);}
      if(archive){const unit=units.find(x=>x.id===archive.dataset.id);if(!unit||!confirm(`Архивировать подразделение «${unit.name}»? Удаления данных не будет.`))return;
        archive.disabled=true;try{await callOrg("archive",{unit_id:unit.id});await loadOrg();}catch(error){alert(error.message);archive.disabled=false;}}
    });
    form.addEventListener("submit",async event=>{
      event.preventDefault();const button=document.getElementById("org-save");button.disabled=true;button.textContent="Сохранение…";showMessage("");
      const data=new FormData(form);const payload={unit_id:data.get("unit_id")||null,name:data.get("name"),code:data.get("code"),unit_type_id:data.get("unit_type_id"),company_id:data.get("company_id")||null,parent_unit_id:data.get("parent_unit_id")||null};
      try{await callOrg(payload.unit_id?"update":"create",payload);editor.hidden=true;resetEditor();await loadOrg();}
      catch(error){showMessage(error.message);}
      button.disabled=false;button.textContent="Сохранить";
    });
    await loadOrg();
  }

  async function renderHrEmployeesPage(user, context, candidatePrefill = null) {
    let candidatePrefillActive = !!candidatePrefill?.application;
    const tenant = context.tenants[0];
    const content = document.querySelector(".content");
    if (!content) return;
    content.innerHTML = `
      <div class="eyebrow">${escapeHtml(tenant.name)}</div>
      <div class="users-heading">
        <div><h1 class="page-title">Кадровый учёт</h1><p class="page-desc">Карточки сотрудников группы и их трудовые отношения.</p></div>
        <div class="org-actions"><button class="logout" id="hr-candidates">Заявки кандидатов</button><button class="logout" id="hr-staffing">Штатное расписание</button><button class="primary" id="hr-add">Добавить сотрудника</button><button class="logout" id="hr-refresh">Обновить</button></div>
      </div>
      <div class="notice" id="hr-success" hidden></div>
      <section class="invite-panel" id="hr-card-panel" hidden></section>
      <section class="invite-panel" id="hr-editor" hidden>
        <h2>Оформление нового сотрудника</h2>
        <p class="page-desc">Создаётся карточка сотрудника и первое трудоустройство. Приказ и договор сразу попадут в кадровую историю.</p>
        <form id="hr-form" class="org-form">
          <h3>Личные данные</h3>
          <div class="field"><label for="hr-family-name">Фамилия *</label><input id="hr-family-name" name="family_name" maxlength="160" autocomplete="family-name" required></div>
          <div class="field"><label for="hr-given-name">Имя *</label><input id="hr-given-name" name="given_name" maxlength="160" autocomplete="given-name" required></div>
          <div class="field"><label for="hr-middle-name">Отчество</label><input id="hr-middle-name" name="middle_name" maxlength="160"></div>
          <div class="field"><label for="hr-birth-date">Дата рождения</label><input id="hr-birth-date" name="birth_date" type="date"></div>
          <div class="field"><label for="hr-tax-id">РНОКПП / ИНН</label><input id="hr-tax-id" name="tax_id" type="text" inputmode="numeric" maxlength="32" autocomplete="off"></div>
          <div class="field"><label for="hr-gender">Пол</label><select id="hr-gender" name="gender"><option value="">Не указано</option><option value="female">Женский</option><option value="male">Мужской</option><option value="other">Другое</option></select></div>

          <h3>Документ, удостоверяющий личность</h3>
          <div class="field"><label for="hr-document-type">Тип документа</label><select id="hr-document-type" name="id_document_type"><option value="">Не указано</option><option value="id_card">ID-карта</option><option value="passport_booklet">Паспорт-книжечка</option><option value="international_passport">Заграничный паспорт</option><option value="other">Другой документ</option></select></div>
          <div class="field"><label for="hr-document-series">Серия</label><input id="hr-document-series" name="id_document_series" maxlength="32"></div>
          <div class="field"><label for="hr-document-number">Номер документа</label><input id="hr-document-number" name="id_document_number" maxlength="64"></div>
          <div class="field"><label for="hr-document-issuer">Кем выдан</label><input id="hr-document-issuer" name="id_document_issuer" maxlength="300"></div>
          <div class="field"><label for="hr-document-date">Дата выдачи</label><input id="hr-document-date" name="id_document_issue_date" type="date"></div>

          <h3>Контактные данные</h3>
          <div class="field"><label for="hr-phone-primary">Основной телефон</label><input id="hr-phone-primary" name="phone_primary" type="tel" maxlength="64" autocomplete="tel"></div>
          <div class="field"><label for="hr-phone-additional">Дополнительный телефон</label><input id="hr-phone-additional" name="phone_additional" type="tel" maxlength="64"></div>
          <div class="field"><label for="hr-email">Электронная почта</label><input id="hr-email" name="email" type="email" maxlength="254" autocomplete="email"></div>

          <h3>Адреса</h3>
          <div class="field"><label for="hr-registration-address">Адрес регистрации</label><textarea id="hr-registration-address" name="registration_address" rows="2" maxlength="1000"></textarea></div>
          <div class="field"><label for="hr-actual-address">Фактический адрес</label><textarea id="hr-actual-address" name="actual_address" rows="2" maxlength="1000"></textarea></div>
          <div class="field"><label for="hr-notes">Кадровые примечания</label><textarea id="hr-notes" name="notes" rows="2" maxlength="2000"></textarea></div>

          <h3>Первое трудоустройство</h3>
          <p class="page-desc">Если сотрудник работает в нескольких компаниях, дополнительные трудоустройства будут добавляться отдельно.</p>
          <div class="field"><label for="hr-company">Компания *</label><select id="hr-company" name="company_id" required>${(tenant.companies || []).map(c=>`<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join("")}</select></div>
          <div class="field"><label for="hr-start-date">Дата начала работы *</label><input id="hr-start-date" name="start_date" type="date" required></div>
          <div class="field"><label for="hr-employment-type">Тип занятости</label><select id="hr-employment-type" name="employment_type"><option value="primary">Основное место работы</option><option value="secondary">Совместительство</option><option value="temporary">Временная работа</option><option value="contract">Договор</option></select></div>
          <h3>Штатное назначение</h3>
          <div class="field"><label for="hr-hiring-staffing">Штатная позиция</label><select id="hr-hiring-staffing" name="staffing_position_id"><option value="">Без привязки к штатному расписанию</option></select><small class="page-desc">Показываются только активные позиции с доступными ставками.</small></div>
          <div class="field"><label>Подразделение и должность</label><div id="hr-hiring-staffing-details" class="page-desc">Сначала выберите штатную позицию.</div></div>
          <input type="hidden" name="organizational_unit_id" id="hr-hiring-unit">
          <input type="hidden" name="position_id" id="hr-hiring-position">
          <div class="field"><label for="hr-staffing-fraction">Доля штатной единицы</label><select id="hr-staffing-fraction" name="staffing_fraction"><option value="1">1,0 — полная ставка</option><option value="0.75">0,75</option><option value="0.5">0,5</option><option value="0.25">0,25</option></select></div>
          <h3>Приказ о приёме</h3>
          <div class="field"><label for="hr-hiring-order-number">Номер приказа</label><input id="hr-hiring-order-number" name="hiring_order_number" maxlength="100" placeholder="Например: 15-к"></div>
          <div class="field"><label for="hr-hiring-order-date">Дата приказа</label><input id="hr-hiring-order-date" name="hiring_order_date" type="date"></div>
          <h3>Трудовой договор</h3>
          <div class="field"><label for="hr-contract-number">Номер договора</label><input id="hr-contract-number" name="employment_contract_number" maxlength="100"></div>
          <div class="field"><label for="hr-contract-date">Дата договора</label><input id="hr-contract-date" name="employment_contract_date" type="date"></div>
          <div class="field"><label for="hr-contract-end-date">Договор действует до</label><input id="hr-contract-end-date" name="employment_contract_end_date" type="date"></div>
          <div class="field"><label for="hr-work-schedule">График работы</label><input id="hr-work-schedule" name="work_schedule" maxlength="300" placeholder="Например: Пн–Пт, 09:00–18:00"></div>
          <p class="page-desc">Табельный номер будет сформирован автоматически в формате NEX-000001. Номер не вводится вручную и не переиспользуется.</p>
          <div class="org-actions"><button class="primary" type="submit" id="hr-save">Сохранить сотрудника</button><button class="logout" type="button" id="hr-cancel">Отмена</button></div>
          <div class="message" id="hr-form-message"></div>
        </form>
      </section>
      <section class="users-panel">
        <div class="users-toolbar"><h2>Сотрудники</h2><div class="org-actions"><span class="page-desc" id="hr-count"></span><button type="button" class="logout" id="hr-export-all">Выгрузить список Excel</button></div></div>
        <div id="hr-result" class="users-result"><p class="page-desc">Загрузка…</p></div>
      </section>
      <div class="notice">Кадровые данные загружаются через защищённую серверную функцию. Персональные и паспортные сведения не выводятся в общий список сотрудников.</div>`;
    document.getElementById("hr-staffing").addEventListener("click",()=>renderHrStaffingPage(user,context));
    document.getElementById("hr-candidates").addEventListener("click",()=>renderHrCandidatesPage(user,context));
    const hiringCompany = document.getElementById("hr-company");
    const hiringStaffing = document.getElementById("hr-hiring-staffing");
    const hiringUnit = document.getElementById("hr-hiring-unit");
    const hiringPosition = document.getElementById("hr-hiring-position");
    const hiringDetails = document.getElementById("hr-hiring-staffing-details");
    let hiringStaffingRows = [];
    let employeesForExport = [];
    async function loadHiringStaffing() {
      const {data,error} = await client.functions.invoke("hr-staffing",{body:{action:"list",tenant_id:tenant.id}});
      if (error || !data?.success) {
        hiringDetails.textContent = "Не удалось загрузить штатные позиции. Приём без штатной привязки остаётся доступен.";
        return;
      }
      hiringStaffingRows = (data.staffing_positions || []).filter(row => row.status === "active" && Number(row.vacant_units) > 0);
      refreshHiringStaffing();
    }
    function refreshHiringStaffing() {
      const companyId = hiringCompany.value;
      const rows = hiringStaffingRows.filter(row => row.company_id === companyId);
      hiringStaffing.innerHTML = '<option value="">Без привязки к штатному расписанию</option>' + rows.map(row => {
        const label = [row.position_name,row.department_name,row.subdivision_name,row.turkish_department_code&&("Код: "+row.turkish_department_code),row.project_name,row.region,row.city,("свободно: "+row.vacant_units)].filter(Boolean).join(" · ");
        return '<option value="'+escapeHtml(row.id)+'">'+escapeHtml(label)+'</option>';
      }).join("");
      hiringUnit.value = "";
      hiringPosition.value = "";
      hiringDetails.textContent = rows.length ? "Выберите позицию — подразделение и должность подставятся автоматически." : "Для этой компании нет активных свободных штатных позиций.";
    }
    hiringCompany.addEventListener("change",refreshHiringStaffing);
    hiringStaffing.addEventListener("change",() => {
      const row = hiringStaffingRows.find(item => item.id === hiringStaffing.value);
      if (!row) {
        hiringUnit.value = "";
        hiringPosition.value = "";
        hiringDetails.textContent = "Сотрудник будет оформлен без привязки к штатному расписанию.";
        return;
      }
      hiringUnit.value = row.subdivision_unit_id || row.department_unit_id || "";
      hiringPosition.value = row.position_id || "";
      hiringDetails.textContent = [row.department_name,row.subdivision_name,row.position_name,row.turkish_department_code&&("Код отдела: "+row.turkish_department_code),row.project_name&&("Проект: "+row.project_name),row.region&&("Регион: "+row.region),row.city&&("Город: "+row.city)].filter(Boolean).join(" → ");
    });
    async function loadEmployees() {
      const target = document.getElementById("hr-result");
      const refresh = document.getElementById("hr-refresh");
      refresh.disabled = true;
      target.innerHTML = '<p class="page-desc">Загрузка сотрудников…</p>';
      const { data, error } = await client.functions.invoke("hr-employees", {
        body: { tenant_id: tenant.id }
      });
      refresh.disabled = false;
      if (error || !data?.success) {
        target.innerHTML = '<p class="page-desc">Не удалось загрузить список сотрудников. Проверьте права доступа.</p>';
        return;
      }
      const employees = data.employees || [];
      employeesForExport = employees;
      document.getElementById("hr-count").textContent = `Всего: ${employees.length}`;
      document.getElementById("hr-export-all").disabled = employees.length === 0;
      if (!employees.length) {
        target.innerHTML = '<p class="page-desc">Сотрудников пока нет. Карточки появятся здесь после добавления первых сотрудников.</p>';
        return;
      }
      target.innerHTML = `
        <div class="table-wrap"><table class="users-table">
          <thead><tr><th>Сотрудник</th><th>Табельный номер</th><th>Компания / подразделение</th><th>Должность</th><th>Статус</th><th>Карточка</th></tr></thead>
          <tbody>${employees.map(item => {
            const fullName = [item.family_name, item.given_name, item.middle_name].filter(Boolean).join(" ") || item.display_name || "Без имени";
            const employments = item.employments || [];
            const companies = [...new Set(employments.map(e => [e.company_name, e.organizational_unit_name].filter(Boolean).join(" / ")).filter(Boolean))].join(", ") || "Не назначена";
            const status = item.status === "active" ? "Активен" : item.status === "archived" ? "В архиве" : "Неактивен";
            return `<tr>
              <td><strong>${escapeHtml(fullName)}</strong></td>
              <td>${escapeHtml(item.employee_number || "—")}</td>
              <td>${escapeHtml(companies)}</td>
              <td>${escapeHtml(employments.map(e => e.position_name || "").filter(Boolean).join(", ") || "—")}</td>
              <td><span class="state-pill ${item.status === "active" ? "active" : "pending"}">${status}</span></td>
              <td><button type="button" class="logout hr-open-card" data-id="${escapeHtml(item.id)}">Открыть карточку</button></td>
            </tr>`;
          }).join("")}</tbody>
        </table></div>`;
    }
    const cardPanel = document.getElementById("hr-card-panel");
    const personalFields = [
      ["family_name","Фамилия","text"],["given_name","Имя","text"],["middle_name","Отчество","text"],
      ["birth_date","Дата рождения","date"],["tax_id","РНОКПП / ИНН","text"],
      ["id_document_type","Тип документа","select-doc"],["id_document_series","Серия","text"],
      ["id_document_number","Номер документа","text"],["id_document_issuer","Кем выдан","text"],
      ["id_document_issue_date","Дата выдачи","date"],["phone_primary","Основной телефон","tel"],
      ["phone_additional","Дополнительный телефон","tel"],["email","Электронная почта","email"],
      ["registration_address","Адрес регистрации","textarea"],["actual_address","Фактический адрес","textarea"],
      ["gender","Пол","select-gender"]
    ];
    const fieldLabel = Object.fromEntries(personalFields.map(([key,label])=>[key,label]));
    fieldLabel.notes = "Кадровые примечания";
    async function openEmployeeCard(employeeId) {
      cardPanel.hidden = false;
      cardPanel.innerHTML = '<p class="page-desc">Загрузка карточки сотрудника…</p>';
      cardPanel.scrollIntoView({behavior:"smooth",block:"start"});
      const {data,error}=await client.functions.invoke("hr-employee-card",{
        body:{action:"get",tenant_id:tenant.id,employee_id:employeeId}
      });
      if(error || !data?.success) {
        cardPanel.innerHTML=`<h2>Карточка сотрудника</h2><p class="message">${escapeHtml(data?.error || "Нет доступа к карточке или не удалось загрузить данные.")}</p><button type="button" class="logout" id="hr-card-close">Закрыть</button>`;
        document.getElementById("hr-card-close").addEventListener("click",()=>{cardPanel.hidden=true;});
        return;
      }
      const employee=data.employee, person=employee.person||{};
      const militaryResponse=await client.functions.invoke("hr-employee-card",{body:{action:"military_get",tenant_id:tenant.id,employee_id:employeeId}});
      const militaryAllowed=!militaryResponse.error&&militaryResponse.data?.success;
      const militaryData=militaryAllowed?militaryResponse.data:null;
      const militaryProfile=militaryData?.profile||{};
      const militaryChecks=militaryData?.checks||[];
      const militaryDocuments=militaryData?.documents||[];
      const militaryHtml=!militaryAllowed
        ? '<section class="invite-panel" style="margin-top:16px"><h3>Воинский учёт</h3><p class="page-desc">Раздел доступен только пользователям с отдельным правом просмотра.</p></section>'
        : `<section class="invite-panel" style="margin-top:16px">
          <h3>Воинский учёт</h3><p class="page-desc">Конфиденциальные сведения. Отсрочка и бронирование ведутся отдельно.</p>
          <form id="hr-military-profile-form" class="org-form">
            <h4>Общие сведения</h4>
            <div class="field"><label>Категория</label><select name="registration_category">
              <option value="unknown">Не указано</option><option value="conscript" ${militaryProfile.registration_category==="conscript"?"selected":""}>Призовник</option><option value="liable" ${militaryProfile.registration_category==="liable"?"selected":""}>Военнообязанный</option><option value="reservist" ${militaryProfile.registration_category==="reservist"?"selected":""}>Резервист</option><option value="excluded" ${militaryProfile.registration_category==="excluded"?"selected":""}>Исключён с учёта</option><option value="not_applicable" ${militaryProfile.registration_category==="not_applicable"?"selected":""}>Не применяется</option><option value="needs_clarification" ${militaryProfile.registration_category==="needs_clarification"?"selected":""}>Требует уточнения</option>
            </select></div>
            <div class="field"><label>Состояние учёта</label><select name="registration_status">
              <option value="unknown">Не указано</option><option value="registered" ${militaryProfile.registration_status==="registered"?"selected":""}>Состоит на учёте</option><option value="removed" ${militaryProfile.registration_status==="removed"?"selected":""}>Снят с учёта</option><option value="excluded" ${militaryProfile.registration_status==="excluded"?"selected":""}>Исключён с учёта</option><option value="not_registered" ${militaryProfile.registration_status==="not_registered"?"selected":""}>Не состоит на учёте</option><option value="needs_clarification" ${militaryProfile.registration_status==="needs_clarification"?"selected":""}>Требует уточнения</option>
            </select></div>
            <div class="field"><label>Орган учёта</label><select name="registration_body"><option value="">Не указано</option><option value="tcc" ${militaryProfile.registration_body==="tcc"?"selected":""}>ТЦК и СП</option><option value="sbu" ${militaryProfile.registration_body==="sbu"?"selected":""}>СБУ</option><option value="intelligence" ${militaryProfile.registration_body==="intelligence"?"selected":""}>Орган разведки</option><option value="other" ${militaryProfile.registration_body==="other"?"selected":""}>Другое</option></select></div>
            <h4>Отсрочка</h4><div class="field"><label>Статус</label><select name="deferment_status"><option value="unknown">Не указано</option><option value="none" ${militaryProfile.deferment_status==="none"?"selected":""}>Нет</option><option value="active" ${militaryProfile.deferment_status==="active"?"selected":""}>Действует</option><option value="expired" ${militaryProfile.deferment_status==="expired"?"selected":""}>Истекла</option></select></div>
            <div class="field"><label>Действует до</label><input name="deferment_valid_until" type="date" value="${escapeHtml(militaryProfile.deferment_valid_until||"")}"></div>
            <h4>Бронирование</h4><div class="field"><label>Статус</label><select name="reservation_status"><option value="unknown">Не указано</option><option value="none" ${militaryProfile.reservation_status==="none"?"selected":""}>Нет</option><option value="active" ${militaryProfile.reservation_status==="active"?"selected":""}>Действует</option><option value="expired" ${militaryProfile.reservation_status==="expired"?"selected":""}>Истекло</option></select></div>
            <div class="field"><label>Действует до</label><input name="reservation_valid_until" type="date" value="${escapeHtml(militaryProfile.reservation_valid_until||"")}"></div>
            <div class="field"><label>Примечание</label><textarea name="notes" rows="2" maxlength="500">${escapeHtml(militaryProfile.notes||"")}</textarea></div>
            <div class="field"><label>Причина изменения</label><input name="reason" maxlength="500"></div>
            <button class="primary" type="submit" ${militaryData.can_manage?"":"disabled"}>Сохранить сведения</button><div class="message" id="hr-military-profile-message"></div>
          </form>
          <h4>Проверка при трудоустройстве</h4>
          ${(employee.employments||[]).map(em=>{
            const c=militaryChecks.find(x=>x.employment_id===em.id)||{};
            return `<form class="org-form hr-military-check-form" data-employment-id="${escapeHtml(em.id)}" style="border-top:1px solid #d8e0ea;padding-top:12px;margin-top:12px">
              <strong>${escapeHtml(em.company_name||"Трудоустройство")} · ${escapeHtml(em.start_date||"")}</strong>
              <div class="field"><label>Форма документа</label><select name="document_form"><option value="">Не указано</option><option value="electronic" ${c.document_form==="electronic"?"selected":""}>Электронный</option><option value="paper" ${c.document_form==="paper"?"selected":""}>Бумажный</option></select></div>
              <div class="field"><label>Дата и время формирования</label><input name="document_generated_at" type="datetime-local" value="${c.document_generated_at?new Date(c.document_generated_at).toISOString().slice(0,16):""}"></div>
              <div class="field"><label>Дата и время проверки</label><input name="checked_at" type="datetime-local" value="${c.checked_at?new Date(c.checked_at).toISOString().slice(0,16):""}"></div>
              <div class="field"><label>Результат</label><select name="check_result"><option value="not_checked">Не проверено</option><option value="verified" ${c.check_result==="verified"?"selected":""}>Проверено</option><option value="discrepancy" ${c.check_result==="discrepancy"?"selected":""}>Есть расхождения</option><option value="needs_followup" ${c.check_result==="needs_followup"?"selected":""}>Нужно уточнение</option><option value="not_required" ${c.check_result==="not_required"?"selected":""}>Не требуется</option></select></div>
              <div class="field"><label>Способ проверки</label><select name="check_method"><option value="">Не указано</option><option value="qr_scan" ${c.check_method==="qr_scan"?"selected":""}>Сканирование QR</option><option value="registry_check" ${c.check_method==="registry_check"?"selected":""}>Сверка с реестром</option><option value="paper_review" ${c.check_method==="paper_review"?"selected":""}>Проверка бумажного документа</option></select></div>
              <div class="field"><label>Примечание</label><textarea name="notes" rows="2" maxlength="500">${escapeHtml(c.notes||"")}</textarea></div>
              <p class="page-desc">${c.fresh_for_hire?"Документ попадает в 72-часовое окно.":"Свежесть документа для даты приёма не подтверждена."}</p>
              <button class="primary" type="submit" ${militaryData.can_manage?"":"disabled"}>Сохранить проверку</button><div class="message hr-military-check-message"></div>
            </form>`;
          }).join("")||'<p class="page-desc">Нет трудоустройств.</p>'}
          <h4>Документы</h4>
          ${militaryDocuments.length?'<ul>'+militaryDocuments.map(d=>'<li>'+escapeHtml(d.file_name)+' · <a href="'+escapeHtml(d.url)+'" target="_blank" rel="noopener">Открыть</a></li>').join("")+'</ul>':'<p class="page-desc">Документы не загружены.</p>'}
          <h4>История изменений</h4>
          ${militaryData.history?.length?'<ul>'+militaryData.history.map(ev=>'<li>'+escapeHtml(new Date(ev.created_at).toLocaleString("ru-RU"))+' · '+escapeHtml(({profile_updated:"Изменены сведения",employment_check_updated:"Обновлена проверка",document_uploaded:"Загружен документ"}[ev.event_type]||ev.event_type))+' · '+escapeHtml(ev.reason||"")+'</li>').join("")+'</ul>':'<p class="page-desc">История пока пуста.</p>'}
          ${militaryData.can_manage?`<form id="hr-military-upload-form" class="org-form">
            <div class="field"><label>Тестовый файл (PDF/JPG/PNG, до 2 МБ)</label><input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" required></div>
            <div class="field"><label>Вид</label><select name="document_kind"><option value="e_vod">Электронный ВОД</option><option value="paper_vod">Бумажный ВОД</option><option value="other">Другой</option></select></div>
            <div class="field"><label>Форма</label><select name="document_form"><option value="electronic">Электронный</option><option value="paper">Бумажный</option></select></div>
            <div class="field"><label>Дата и время формирования</label><input name="document_generated_at" type="datetime-local"></div>
            <div class="field"><label>Трудоустройство</label><select name="employment_id"><option value="">Не привязывать</option>${(employee.employments||[]).map(em=>`<option value="${escapeHtml(em.id)}">${escapeHtml(em.company_name||"Компания")}</option>`).join("")}</select></div>
            <button class="primary" type="submit">Загрузить документ</button><div class="message" id="hr-military-upload-message"></div>
          </form>`:""}
        </section>`;
      const inputHtml=personalFields.map(([key,label,type])=>{
        const value=person[key]??"";
        const id="hr-card-"+key;
        if(type==="textarea") return `<div class="field"><label for="${id}">${label}</label><textarea id="${id}" name="${key}" rows="2">${escapeHtml(value)}</textarea></div>`;
        if(type==="select-doc") return `<div class="field"><label for="${id}">${label}</label><select id="${id}" name="${key}"><option value="">Не указано</option><option value="id_card" ${value==="id_card"?"selected":""}>ID-карта</option><option value="passport_booklet" ${value==="passport_booklet"?"selected":""}>Паспорт-книжечка</option><option value="international_passport" ${value==="international_passport"?"selected":""}>Заграничный паспорт</option><option value="other" ${value==="other"?"selected":""}>Другой документ</option></select></div>`;
        if(type==="select-gender") return `<div class="field"><label for="${id}">${label}</label><select id="${id}" name="${key}"><option value="">Не указано</option><option value="female" ${value==="female"?"selected":""}>Женский</option><option value="male" ${value==="male"?"selected":""}>Мужской</option><option value="other" ${value==="other"?"selected":""}>Другое</option></select></div>`;
        return `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${key}" type="${type}" value="${escapeHtml(value)}" maxlength="1000"></div>`;
      }).join("");
      const employmentOptions = employee.employment_options || {};
      const units = employmentOptions.organizational_units || [];
      const positions = employmentOptions.positions || [];
      const staffingPositions = employmentOptions.staffing_positions || [];
      const orgStructureOptions = employmentOptions.org_structure_options || [];
      const scopedOptions = (items, companyId, selectedId) => {
        const filtered = items.filter(item => !item.company_id || item.company_id === companyId);
        return '<option value="">Не выбрано</option>' + filtered.map(item => `<option value="${escapeHtml(item.id)}" ${selectedId === item.id ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("");
      };
      const employmentForms = (employee.employments || []).map(e => {
        const companyOptions = (tenant.companies || []).map(c => `<option value="${escapeHtml(c.id)}" ${e.company_id === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("");
        const unitOptions = scopedOptions(units, e.company_id, e.organizational_unit_id);
        const positionOptions = scopedOptions(positions, e.company_id, e.position_id);
        const orgOptionOptions = '<option value="">Не выбрано</option>' + orgStructureOptions
          .filter(option => option.company_id === e.company_id)
          .map(option => {
            const label = [option.department_name,option.position_name,option.turkish_department_code&&("Код: "+option.turkish_department_code),option.project_name,option.region,option.city].filter(Boolean).join(" · ");
            return '<option value="'+escapeHtml(option.id)+'" '+(e.org_structure_option_id===option.id?'selected':'')+'>'+escapeHtml(label||"Вариант оргструктуры")+'</option>';
          }).join("");
        const staffingOptions = '<option value="">Не привязано к штатному расписанию</option>' + staffingPositions
          .filter(sp => sp.company_id === e.company_id && (Number(sp.vacant_units) > 0 || sp.id === e.staffing_position_id))
          .map(sp => {
            const dept = units.find(u => u.id === sp.department_unit_id);
            const sub = units.find(u => u.id === sp.subdivision_unit_id);
            const label = [sp.position_name, dept?.name, sub?.name, sp.turkish_department_code&&("Код: "+sp.turkish_department_code),sp.project_name,sp.region,sp.city, `свободно: ${sp.vacant_units}`].filter(Boolean).join(" · ");
            return `<option value="${escapeHtml(sp.id)}" ${e.staffing_position_id === sp.id ? "selected" : ""}>${escapeHtml(label)}</option>`;
          }).join("");
        const typeOptions = [["primary","Основное место работы"],["secondary","Совместительство"],["temporary","Временная работа"],["contract","Договор"]].map(([v,l]) => `<option value="${v}" ${e.employment_type === v ? "selected" : ""}>${l}</option>`).join("");
        const statusOptions = [["planned","Запланировано"],["active","Активно"],["suspended","Приостановлено"],["ended","Завершено"]].map(([v,l]) => `<option value="${v}" ${e.status === v ? "selected" : ""}>${l}</option>`).join("");
        const currencyOptions = ["UAH","USD","EUR"].map(v => `<option value="${v}" ${(e.salary_currency || "UAH") === v ? "selected" : ""}>${v}</option>`).join("");
        const compensationFields = !employee.can_view_compensation
          ? '<p class="page-desc">Сведения об окладе скрыты: у вашей учётной записи нет соответствующего права.</p>'
          : employee.can_manage_compensation
            ? `<div class="field"><label>Оклад в месяц</label><input name="salary_amount" type="number" min="0" step="0.01" value="${escapeHtml(e.salary_amount ?? "")}"></div><div class="field"><label>Валюта</label><select name="salary_currency">${currencyOptions}</select></div>`
            : `<div class="field"><label>Оклад в месяц</label><input type="text" value="${escapeHtml(e.salary_amount ?? "Не указан")}" disabled></div><div class="field"><label>Валюта</label><input type="text" value="${escapeHtml(e.salary_currency || "—")}" disabled></div>`;
        return `
          <section class="invite-panel" style="margin-top:14px">
            <h4>${escapeHtml(e.company_name || "Трудоустройство")} · ${escapeHtml(employee.employee_number || "")}</h4>
            <form class="org-form hr-employment-form" data-employment-id="${escapeHtml(e.id)}">
              <div class="field"><label>Компания</label><select name="company_id" class="hr-employment-company" required>${companyOptions}</select></div>
              <div class="field"><label>Вариант оргструктуры и аналитики</label><select name="org_structure_option_id" class="hr-employment-org-option">${orgOptionOptions}</select><small class="page-desc">Выбор подставит подразделение и должность, а также сохранит код отдела, проект, регион и город.</small></div>
              <div class="field"><label>Подразделение</label><select name="organizational_unit_id" class="hr-employment-unit">${unitOptions}</select></div>
              <div class="field"><label>Должность</label><select name="position_id" class="hr-employment-position">${positionOptions}</select></div>
              <div class="field"><label>Штатная позиция</label><select name="staffing_position_id" class="hr-employment-staffing">${staffingOptions}</select><small class="page-desc">Выберите позицию из оргструктуры. Код отдела, проект, регион и город будут доступны здесь.</small><small class="page-desc hr-staffing-analytics"></small></div>
              <div class="field"><label>Доля штатной единицы</label><input name="staffing_fraction" type="number" min="0.25" max="1" step="0.25" value="${escapeHtml(e.staffing_fraction ?? 1)}" required></div>
              <div class="field"><label>Тип занятости</label><select name="employment_type">${typeOptions}</select></div>
              <div class="field"><label>Статус</label><select name="status">${statusOptions}</select></div>
              <div class="field"><label>Дата начала работы</label><input name="start_date" type="date" value="${escapeHtml(e.start_date || "")}" required></div>
              <div class="field"><label>Дата окончания работы</label><input name="end_date" type="date" value="${escapeHtml(e.end_date || "")}"></div>
              <h4>Приказ о приёме</h4>
              <div class="field"><label>Номер приказа</label><input name="hiring_order_number" maxlength="100" value="${escapeHtml(e.hiring_order_number || "")}"></div>
              <div class="field"><label>Дата приказа</label><input name="hiring_order_date" type="date" value="${escapeHtml(e.hiring_order_date || "")}"></div>
              <h4>Трудовой договор</h4>
              <div class="field"><label>Номер договора</label><input name="employment_contract_number" maxlength="100" value="${escapeHtml(e.employment_contract_number || "")}"></div>
              <div class="field"><label>Дата договора</label><input name="employment_contract_date" type="date" value="${escapeHtml(e.employment_contract_date || "")}"></div>
              <div class="field"><label>Договор действует до</label><input name="employment_contract_end_date" type="date" value="${escapeHtml(e.employment_contract_end_date || "")}"></div>
              <h4>Условия работы</h4>
              <div class="field"><label>График работы</label><input name="work_schedule" maxlength="300" value="${escapeHtml(e.work_schedule || "")}" placeholder="Например: Пн–Пт, 09:00–18:00"></div>
              ${compensationFields}
              <h4>История изменения</h4>
              <div class="field"><label>Дата, с которой действует изменение</label><input name="effective_date" type="date" value="${new Date().toISOString().slice(0,10)}" required></div>
              <div class="field"><label>Причина изменения</label><input name="reason" maxlength="500" required placeholder="Например: перевод на другую должность"></div>
              <div class="org-actions"><button class="primary" type="submit">Сохранить трудоустройство</button></div>
              <div class="message hr-employment-message"></div>
            </form>
            ${positions.length ? "" : '<p class="page-desc">Справочник должностей пока пуст. Должности добавим на следующем этапе.</p>'}
          </section>`;
      }).join("") || '<p class="page-desc">Трудоустройств пока нет.</p>';
      const employmentFieldLabels = {company_id:"Компания",organizational_unit_id:"Подразделение",position_id:"Должность",staffing_position_id:"Штатная позиция",staffing_fraction:"Доля ставки",employment_type:"Тип занятости",status:"Статус",start_date:"Дата начала",end_date:"Дата окончания",hiring_order_number:"Номер приказа",hiring_order_date:"Дата приказа",employment_contract_number:"Номер договора",employment_contract_date:"Дата договора",employment_contract_end_date:"Срок договора",work_schedule:"График работы",salary_amount:"Оклад",salary_currency:"Валюта"};
      const employmentEventLabels = {hired:"Приём",transferred:"Перевод",position_changed:"Изменение должности",status_changed:"Изменение статуса",terminated:"Увольнение",data_corrected:"Корректировка данных"};
      const employmentHistoryHtml = (employee.employment_history || []).map(ev => {
        const changed = Object.keys(ev.new_values || {}).map(k => employmentFieldLabels[k] || k).join(", ");
        return `<tr><td>${escapeHtml(ev.effective_date || "—")}</td><td>${escapeHtml(employmentEventLabels[ev.event_type] || ev.event_type)}</td><td>${escapeHtml(changed || "Изменения")}</td><td>${escapeHtml(ev.reason || "—")}</td></tr>`;
      }).join("") || '<tr><td colspan="4">История трудоустройства пока пуста.</td></tr>';
      const historyHtml=(employee.personal_history||[]).map(ev=>{
        const changed=Object.keys(ev.new_values||{}).map(k=>fieldLabel[k]||k).join(", ");
        return `<tr><td>${escapeHtml(new Date(ev.created_at).toLocaleString("ru-RU"))}</td><td>${escapeHtml(changed||"Изменения")}</td><td>${escapeHtml(ev.reason||"—")}</td></tr>`;
      }).join("")||'<tr><td colspan="3">Изменений пока нет.</td></tr>';
      cardPanel.innerHTML=`
        <div class="users-heading"><div><h2>Карточка сотрудника</h2><p class="page-desc">${escapeHtml([person.family_name,person.given_name,person.middle_name].filter(Boolean).join(" "))} · ${escapeHtml(employee.employee_number||"")}</p></div><div class="org-actions"><button type="button" class="logout" id="hr-export-card">Скачать Excel</button><button type="button" class="logout" id="hr-card-close">Закрыть карточку</button></div></div>
        <form id="hr-card-form" class="org-form">
          <h3>Личные данные</h3>${inputHtml}
          <h3>Кадровые примечания</h3><div class="field"><label for="hr-card-notes">Примечания</label><textarea id="hr-card-notes" name="notes" rows="3">${escapeHtml(employee.notes||"")}</textarea></div>
          <div class="field"><label for="hr-card-reason">Причина изменения (для истории)</label><input id="hr-card-reason" name="reason" maxlength="500" placeholder="Например: исправление по заявлению сотрудника"></div>
          <div class="org-actions"><button class="primary" type="submit" id="hr-card-save">Сохранить изменения</button></div>
          <div class="message" id="hr-card-message"></div>
        </form>
        <h3>Трудоустройства</h3>
        <p class="page-desc">Здесь хранятся условия работы, приказы и сведения о трудовом договоре. Изменения фиксируются в отдельной истории.</p>
        ${employmentForms}
        <h3>История трудоустройства</h3><div class="table-wrap"><table class="users-table"><thead><tr><th>Действует с</th><th>Событие</th><th>Изменённые поля</th><th>Причина</th></tr></thead><tbody>${employmentHistoryHtml}</tbody></table></div>
        <h3>История изменений личных данных</h3><div class="table-wrap"><table class="users-table"><thead><tr><th>Дата</th><th>Какие поля изменены</th><th>Причина</th></tr></thead><tbody>${historyHtml}</tbody></table></div>
        <p class="page-desc">Изменения сохраняются с предыдущими и новыми значениями в кадровой истории. Полная карточка доступна только сотрудникам с групповыми HR-правами.</p>`;
      cardPanel.insertAdjacentHTML("beforeend", militaryHtml);
      if (militaryAllowed) {
        const profileForm=document.getElementById("hr-military-profile-form");
        if(profileForm&&militaryData.can_manage) profileForm.addEventListener("submit",async event=>{
          event.preventDefault();
          const values=Object.fromEntries(new FormData(profileForm).entries()),reason=values.reason;delete values.reason;
          for(const k of Object.keys(values))if(values[k]==="")values[k]=null;
          const button=profileForm.querySelector('button[type="submit"]'),msg=document.getElementById("hr-military-profile-message");button.disabled=true;msg.textContent="Сохранение…";
          const r=await client.functions.invoke("hr-employee-card",{body:{action:"military_save_profile",tenant_id:tenant.id,employee_id:employeeId,profile:values,reason}});
          if(r.error||!r.data?.success){msg.textContent=r.data?.error||"Не удалось сохранить.";button.disabled=false;return;}await openEmployeeCard(employeeId);
        });
        cardPanel.querySelectorAll(".hr-military-check-form").forEach(form=>form.addEventListener("submit",async event=>{
          event.preventDefault();const values=Object.fromEntries(new FormData(form).entries());
          for(const k of ["document_generated_at","checked_at"])values[k]=values[k]?new Date(values[k]).toISOString():null;
          for(const k of Object.keys(values))if(values[k]==="")values[k]=null;
          const button=form.querySelector('button[type="submit"]'),msg=form.querySelector(".hr-military-check-message");button.disabled=true;msg.textContent="Сохранение…";
          const r=await client.functions.invoke("hr-employee-card",{body:{action:"military_save_check",tenant_id:tenant.id,employee_id:employeeId,employment_id:form.dataset.employmentId,check:values,reason:"Проверка военно-учётного документа"}});
          if(r.error||!r.data?.success){msg.textContent=r.data?.error||"Не удалось сохранить.";button.disabled=false;return;}await openEmployeeCard(employeeId);
        }));
        const uploadForm=document.getElementById("hr-military-upload-form");
        if(uploadForm)uploadForm.addEventListener("submit",async event=>{
          event.preventDefault();const file=uploadForm.elements.file.files?.[0];if(!file)return;
          const msg=document.getElementById("hr-military-upload-message"),button=uploadForm.querySelector('button[type="submit"]');
          if(file.size>2*1024*1024){msg.textContent="Максимальный размер — 2 МБ.";return;}
          if(!["application/pdf","image/jpeg","image/png"].includes(file.type)){msg.textContent="Разрешены PDF, JPG, PNG.";return;}
          button.disabled=true;button.textContent="Загрузка…";
          const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]||"");reader.onerror=reject;reader.readAsDataURL(file);});
          const v=Object.fromEntries(new FormData(uploadForm).entries());
          const r=await client.functions.invoke("hr-employee-card",{body:{action:"military_upload_document",tenant_id:tenant.id,employee_id:employeeId,file_name:file.name,mime_type:file.type,data_base64:base64,document_kind:v.document_kind,document_form:v.document_form,employment_id:v.employment_id||null,document_generated_at:v.document_generated_at?new Date(v.document_generated_at).toISOString():null}});
          if(r.error||!r.data?.success){msg.textContent=r.data?.error||"Не удалось загрузить.";button.disabled=false;button.textContent="Загрузить документ";return;}await openEmployeeCard(employeeId);
        });
      }
      document.getElementById("hr-card-close").addEventListener("click",()=>{cardPanel.hidden=true;});
      document.getElementById("hr-export-card").addEventListener("click",()=>exportEmployeeWorkbook(employee));
      document.getElementById("hr-card-form").addEventListener("submit",async event=>{
        event.preventDefault();
        const form=event.currentTarget,button=document.getElementById("hr-card-save"),message=document.getElementById("hr-card-message");
        const values=Object.fromEntries(new FormData(form).entries());
        const notes=values.notes,reason=values.reason;
        delete values.notes;delete values.reason;
        for(const key of Object.keys(values)) if(values[key]==="") values[key]=null;
        button.disabled=true;button.textContent="Сохранение…";message.textContent="";
        const result=await client.functions.invoke("hr-employee-card",{body:{action:"update",tenant_id:tenant.id,employee_id:employeeId,personal_data:values,notes,reason}});
        if(result.error||!result.data?.success){message.textContent=result.data?.error||"Не удалось сохранить изменения.";button.disabled=false;button.textContent="Сохранить изменения";return;}
        await loadEmployees();
        await openEmployeeCard(employeeId);
      });
      cardPanel.querySelectorAll(".hr-employment-company").forEach(companySelect => {
        companySelect.addEventListener("change", () => {
          const form = companySelect.closest(".hr-employment-form");
          const companyId = companySelect.value;
          form.querySelector(".hr-employment-unit").innerHTML = scopedOptions(units, companyId, "");
          form.querySelector(".hr-employment-position").innerHTML = scopedOptions(positions, companyId, "");
          const orgOptionSelect = form.querySelector(".hr-employment-org-option");
          orgOptionSelect.innerHTML = '<option value="">Не выбрано</option>' + orgStructureOptions
            .filter(option => option.company_id === companyId)
            .map(option => {
              const label = [option.department_name,option.position_name,option.turkish_department_code&&("Код: "+option.turkish_department_code),option.project_name,option.region,option.city].filter(Boolean).join(" · ");
              return '<option value="'+escapeHtml(option.id)+'">'+escapeHtml(label||"Вариант оргструктуры")+'</option>';
            }).join("");
          const staffingSelect = form.querySelector(".hr-employment-staffing");
          staffingSelect.innerHTML = '<option value="">Не привязано к штатному расписанию</option>' + staffingPositions
            .filter(sp => sp.company_id === companyId && Number(sp.vacant_units) > 0)
            .map(sp => {
              const dept = units.find(u => u.id === sp.department_unit_id);
              const sub = units.find(u => u.id === sp.subdivision_unit_id);
              return `<option value="${escapeHtml(sp.id)}">${escapeHtml([sp.position_name,dept?.name,sub?.name,sp.turkish_department_code&&("Код: "+sp.turkish_department_code),sp.project_name,sp.region,sp.city,`свободно: ${sp.vacant_units}`].filter(Boolean).join(" · "))}</option>`;
            }).join("");
        });
      });
      cardPanel.querySelectorAll(".hr-employment-org-option").forEach(optionSelect => {
        optionSelect.addEventListener("change", () => {
          const form = optionSelect.closest(".hr-employment-form");
          const selected = orgStructureOptions.find(option => option.id === optionSelect.value);
          if (!selected) {
            const analytics = form.querySelector(".hr-staffing-analytics");
            if (analytics) analytics.textContent = "";
            return;
          }
          if (selected.organizational_unit_id) form.querySelector(".hr-employment-unit").value = selected.organizational_unit_id;
          if (selected.position_id) form.querySelector(".hr-employment-position").value = selected.position_id;
          form.querySelector(".hr-employment-staffing").value = "";
          const analytics = form.querySelector(".hr-staffing-analytics");
          if (analytics) analytics.textContent = [selected.turkish_department_code&&("Код отдела: "+selected.turkish_department_code),selected.project_name&&("Проект: "+selected.project_name),selected.region&&("Регион: "+selected.region),selected.city&&("Город: "+selected.city)].filter(Boolean).join(" · ");
        });
      });
      cardPanel.querySelectorAll(".hr-employment-staffing").forEach(staffingSelect => {
        staffingSelect.addEventListener("change", () => {
          const form = staffingSelect.closest(".hr-employment-form");
          const selected = staffingPositions.find(sp => sp.id === staffingSelect.value);
          if (!selected) return;
          form.querySelector(".hr-employment-org-option").value = "";
          form.querySelector(".hr-employment-position").value = selected.position_id;
          form.querySelector(".hr-employment-unit").value = selected.subdivision_unit_id || selected.department_unit_id;
          const analytics=form.querySelector(".hr-staffing-analytics");
          if(analytics)analytics.textContent=[selected.turkish_department_code&&("Код отдела: "+selected.turkish_department_code),selected.project_name&&("Проект: "+selected.project_name),selected.region&&("Регион: "+selected.region),selected.city&&("Город: "+selected.city)].filter(Boolean).join(" · ");
        });
      });
      cardPanel.querySelectorAll(".hr-employment-form").forEach(form => {
        form.addEventListener("submit", async event => {
          event.preventDefault();
          const button = form.querySelector('button[type="submit"]');
          const message = form.querySelector(".hr-employment-message");
          const values = Object.fromEntries(new FormData(form).entries());
          const effectiveDate = values.effective_date;
          const reason = values.reason;
          delete values.effective_date;
          delete values.reason;
          for (const key of Object.keys(values)) if (values[key] === "") values[key] = null;
          values.salary_currency = values.salary_currency || "UAH";
          button.disabled = true;
          button.textContent = "Сохранение…";
          message.textContent = "";
          const result = await client.functions.invoke("hr-employee-card", {
            body: {
              action: "update_employment", tenant_id: tenant.id, employee_id: employeeId,
              employment_id: form.dataset.employmentId, employment_data: values,
              effective_date: effectiveDate, reason
            }
          });
          if (result.error || !result.data?.success) {
            message.textContent = result.data?.error || "Не удалось сохранить трудоустройство.";
            button.disabled = false;
            button.textContent = "Сохранить трудоустройство";
            return;
          }
          await loadEmployees();
          await openEmployeeCard(employeeId);
        });
      });
    }
    function ensureExcelLibrary() {
      if (!window.XLSX || !window.XLSX.utils) {
        alert("Компонент Excel не загрузился. Обновите страницу сочетанием Ctrl + F5.");
        return false;
      }
      return true;
    }
    const excelStyles = {
      title:{font:{name:"Arial",sz:16,bold:true,color:{rgb:"17365D"}},alignment:{vertical:"center"}},
      subtitle:{font:{name:"Arial",sz:10,color:{rgb:"666666"}},alignment:{vertical:"center"}},
      header:{font:{name:"Arial",sz:10,bold:true,color:{rgb:"FFFFFF"}},fill:{fgColor:{rgb:"24476B"}},alignment:{horizontal:"center",vertical:"center",wrapText:true},border:{top:{style:"thin",color:{rgb:"B7C9D6"}},bottom:{style:"thin",color:{rgb:"B7C9D6"}},left:{style:"thin",color:{rgb:"D7E0E7"}},right:{style:"thin",color:{rgb:"D7E0E7"}}}},
      cell:{font:{name:"Arial",sz:10,color:{rgb:"263445"}},alignment:{vertical:"top",wrapText:true},border:{bottom:{style:"hair",color:{rgb:"DCE4EA"}}}},
      alternate:{fill:{fgColor:{rgb:"F2F6F9"}}},
      label:{font:{name:"Arial",sz:10,bold:true,color:{rgb:"24476B"}},fill:{fgColor:{rgb:"EAF0F5"}},alignment:{vertical:"top",wrapText:true},border:{bottom:{style:"thin",color:{rgb:"D7E0E7"}}}}
    };
    function safeFilename(value) {
      return String(value || "employee").replace(/[\\/:*?"<>|]+/g,"_").replace(/\s+/g,"_").slice(0,80);
    }
    function excelDate(value) {
      if (!value) return "";
      const match=String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (match) return new Date(Number(match[1]),Number(match[2])-1,Number(match[3]));
      const date=new Date(value);
      return Number.isNaN(date.getTime()) ? String(value) : date;
    }
    function makeReportSheet(workbook, title, subtitle, headers, rows, widths, opts={}) {
      const xlsx=window.XLSX;
      const safeRows=rows.length?rows:[headers.map((_,i)=>i===0?"Нет данных":"")];
      const aoa=[[title],[subtitle],[],headers,...safeRows];
      const ws=xlsx.utils.aoa_to_sheet(aoa,{cellDates:true});
      const lastCol=Math.max(0,headers.length-1);
      ws["!merges"]=[{s:{r:0,c:0},e:{r:0,c:lastCol}},{s:{r:1,c:0},e:{r:1,c:lastCol}}];
      ws["!cols"]=widths.map(w=>({wch:w}));
      ws["!rows"]=[{hpt:28},{hpt:20},{hpt:8},{hpt:32},...safeRows.map(()=>({hpt:opts.rowHeight||30}))];
      ws["!autofilter"]={ref:xlsx.utils.encode_range({s:{r:3,c:0},e:{r:3+safeRows.length,c:lastCol}})};
      ws["!freeze"]={xSplit:0,ySplit:4,topLeftCell:"A5",activePane:"bottomLeft",state:"frozen"};
      ws["!pageSetup"]={orientation:headers.length>5?"landscape":"portrait",fitToWidth:1,fitToHeight:0,paperSize:9};
      ws["!margins"]={left:0.25,right:0.25,top:0.5,bottom:0.5,header:0.2,footer:0.2};
      const range=xlsx.utils.decode_range(ws["!ref"]);
      for(let c=0;c<=lastCol;c++){
        const cell=ws[xlsx.utils.encode_cell({r:0,c})]; if(cell) cell.s=excelStyles.title;
        const sub=ws[xlsx.utils.encode_cell({r:1,c})]; if(sub) sub.s=excelStyles.subtitle;
        const head=ws[xlsx.utils.encode_cell({r:3,c})]; if(head) head.s=excelStyles.header;
      }
      for(let r=4;r<=range.e.r;r++){
        for(let c=0;c<=lastCol;c++){
          const address=xlsx.utils.encode_cell({r,c}),cell=ws[address];
          if(!cell) continue;
          cell.s={...excelStyles.cell,...(r%2===1?excelStyles.alternate:{})};
          if(cell.t==="d") cell.z="dd.mm.yyyy";
          if(typeof cell.v==="number" && /(оклад|сумма|доля|ставк|количество)/i.test(String(headers[c]))) cell.z="#,##0.00";
        }
      }
      xlsx.utils.book_append_sheet(workbook,ws,opts.sheetName||"Отчёт");
      return ws;
    }
    function makeWorkbook() {
      const wb=window.XLSX.utils.book_new();
      wb.Props={Title:"Кадровый отчёт NEXUS ERP 2.0",Subject:"Кадровый учёт",Author:"NEXUS ERP 2.0",CreatedDate:new Date()};
      wb.Workbook={Views:[{RTL:false}]};
      return wb;
    }
    const employeeFieldLabels = {
      family_name:"Фамилия",given_name:"Имя",middle_name:"Отчество",birth_date:"Дата рождения",
      tax_id:"РНОКПП / ИНН",gender:"Пол",id_document_type:"Тип документа",
      id_document_series:"Серия документа",id_document_number:"Номер документа",
      id_document_issuer:"Кем выдан документ",id_document_issue_date:"Дата выдачи документа",
      phone_primary:"Основной телефон",phone_additional:"Дополнительный телефон",email:"Электронная почта",
      registration_address:"Адрес регистрации",actual_address:"Фактический адрес"
    };
    const employeeEventLabels={hired:"Приём",transferred:"Перевод",position_changed:"Изменение должности",status_changed:"Изменение статуса",terminated:"Увольнение",data_corrected:"Корректировка данных"};
    const employmentFieldLabels={company_id:"Компания",organizational_unit_id:"Подразделение",position_id:"Должность",staffing_position_id:"Штатная позиция",staffing_fraction:"Доля ставки",employment_type:"Тип занятости",status:"Статус",start_date:"Дата начала",end_date:"Дата окончания",hiring_order_number:"Номер приказа",hiring_order_date:"Дата приказа",employment_contract_number:"Номер договора",employment_contract_date:"Дата договора",employment_contract_end_date:"Срок договора",work_schedule:"График работы",salary_amount:"Оклад",salary_currency:"Валюта"};
    function translateFieldObject(values) {
      if(!values || typeof values!=="object") return "";
      return Object.entries(values).map(([key,value])=>(employmentFieldLabels[key]||employeeFieldLabels[key]||key)+": "+(value==null?"":typeof value==="object"?JSON.stringify(value):String(value))).join("\n");
    }
    function exportEmployeeWorkbook(employee) {
      if(!ensureExcelLibrary()) return;
      const person=employee.person||{};
      const workbook=makeWorkbook();
      const genderLabels={female:"Женский",male:"Мужской",other:"Другое"};
      const documentLabels={id_card:"ID-карта",passport_booklet:"Паспорт-книжечка",international_passport:"Заграничный паспорт",other:"Другой"};
      const profile=[
        ["Табельный номер",employee.employee_number||""],["Статус карточки",employee.status||""],
        ...Object.entries(employeeFieldLabels).map(([key,label])=>[label,
          key==="gender"?(genderLabels[person[key]]||person[key]||""):
          key==="id_document_type"?(documentLabels[person[key]]||person[key]||""):
          key.endsWith("_date")?excelDate(person[key]):(person[key]??"")]),
        ["Кадровые примечания",employee.notes||""],
        ["Дата создания карточки",excelDate(employee.created_at)],
        ["Последнее обновление",excelDate(employee.updated_at)]
      ];
      makeReportSheet(workbook,"КАРТОЧКА СОТРУДНИКА","NEXUS ERP 2.0 · Конфиденциальные кадровые сведения · Сформировано: "+new Date().toLocaleString("ru-RU"),["Поле","Значение"],profile,[32,72],{sheetName:"Карточка",rowHeight:24});
      const options=employee.employment_options||{};
      const units=options.organizational_units||[];
      const staffing=options.staffing_positions||[];
      const employments=(employee.employments||[]).map(e=>{
        const sp=staffing.find(x=>x.id===e.staffing_position_id);
        const unitName=e.organizational_unit_name||units.find(x=>x.id===e.organizational_unit_id)?.name||"";
        const staffingName=sp?[sp.position_name,units.find(x=>x.id===sp.department_unit_id)?.name,units.find(x=>x.id===sp.subdivision_unit_id)?.name].filter(Boolean).join(" / "):"";
        const canRead=employee.can_view_compensation && e.salary_amount!=null;
        return [e.company_name||"",unitName,e.position_name||"",staffingName,e.staffing_fraction??"",
          e.employment_type||"",e.status||"",excelDate(e.start_date),excelDate(e.end_date),
          e.hiring_order_number||"",excelDate(e.hiring_order_date),e.employment_contract_number||"",
          excelDate(e.employment_contract_date),excelDate(e.employment_contract_end_date),e.work_schedule||"",
          canRead?e.salary_amount:"",canRead?(e.salary_currency||""):""];
      });
      makeReportSheet(workbook,"ТРУДОУСТРОЙСТВА","Все трудоустройства, доступные в пределах ваших кадровых прав",["Компания","Подразделение","Должность","Штатная позиция","Доля ставки","Тип занятости","Статус","Дата начала","Дата окончания","Номер приказа","Дата приказа","Номер договора","Дата договора","Договор до","График работы","Оклад","Валюта"],employments,[24,26,24,36,12,18,16,14,14,18,14,20,14,14,26,14,10],{sheetName:"Трудоустройства",rowHeight:32});
      const workHistory=(employee.employment_history||[]).map(ev=>[
        excelDate(ev.effective_date),employeeEventLabels[ev.event_type]||ev.event_type||"",
        ev.reason||"",translateFieldObject(ev.previous_values),translateFieldObject(ev.new_values),excelDate(ev.created_at)
      ]);
      makeReportSheet(workbook,"ИСТОРИЯ ТРУДОУСТРОЙСТВА","Изменения условий работы и кадровые события",["Дата действия","Событие","Основание / причина","Предыдущие значения","Новые значения","Запись создана"],workHistory,[16,24,36,52,52,22],{sheetName:"История работы",rowHeight:52});
      const personalHistory=(employee.personal_history||[]).map(ev=>[
        excelDate(ev.created_at),ev.reason||"",translateFieldObject(ev.previous_values),translateFieldObject(ev.new_values)
      ]);
      makeReportSheet(workbook,"ИСТОРИЯ ЛИЧНЫХ ДАННЫХ","Журнал изменений личных сведений сотрудника",["Дата изменения","Причина","Предыдущие значения","Новые значения"],personalHistory,[22,36,58,58],{sheetName:"История личных данных",rowHeight:52});
      const name=[person.family_name,person.given_name,person.middle_name].filter(Boolean).join("_")||employee.employee_number||"employee";
      window.XLSX.writeFile(workbook,"NEXUS_Карточка_"+safeFilename(name)+".xlsx");
    }
    async function exportEmployeesWorkbook() {
      if(!ensureExcelLibrary()) return;
      const employees=employeesForExport||[];
      if(!employees.length) return;
      const button=document.getElementById("hr-export-all");
      const originalLabel=button.textContent;
      button.disabled=true;
      const workbook=makeWorkbook();
      const detailed=[];
      let completed=0, denied=0;
      button.textContent="Загрузка карточек 0/"+employees.length+"…";
      const concurrency=4;
      let cursor=0;
      async function worker(){
        while(cursor<employees.length){
          const index=cursor++;
          const item=employees[index];
          try{
            const {data,error}=await client.functions.invoke("hr-employee-card",{body:{action:"get",tenant_id:tenant.id,employee_id:item.id}});
            if(error||!data?.success||!data.employee){denied++;detailed[index]={summary:item,full:null};}
            else detailed[index]={summary:item,full:data.employee};
          }catch(_){denied++;detailed[index]={summary:item,full:null};}
          completed++;
          button.textContent="Загрузка карточек "+completed+"/"+employees.length+"…";
        }
      }
      await Promise.all(Array.from({length:Math.min(concurrency,employees.length)},()=>worker()));
      button.textContent="Формирование Excel…";
      const registerRows=detailed.map(record=>{
        const item=record.summary,full=record.full,person=full?.person||{};
        const emps=full?.employments||item.employments||[];
        return [item.employee_number||"",[person.family_name||item.family_name,person.given_name||item.given_name,person.middle_name||item.middle_name].filter(Boolean).join(" ")||item.display_name||"",
          item.status==="active"?"Активен":item.status==="archived"?"В архиве":"Неактивен",
          [...new Set(emps.map(e=>e.company_name).filter(Boolean))].join("; "),
          [...new Set(emps.map(e=>e.organizational_unit_name).filter(Boolean))].join("; "),
          [...new Set(emps.map(e=>e.position_name).filter(Boolean))].join("; "),
          emps.length,excelDate(item.created_at),excelDate(item.updated_at),full?"Полная карточка доступна":"Доступ к подробной карточке ограничен"];
      });
      makeReportSheet(workbook,"РЕЕСТР СОТРУДНИКОВ","Список сотрудников в пределах предоставленных прав · Сформировано: "+new Date().toLocaleString("ru-RU"),["Табельный номер","ФИО","Статус","Компании","Подразделения","Должности","Количество трудоустройств","Создан","Обновлён","Доступность данных"],registerRows,[18,34,16,34,34,34,22,16,16,34],{sheetName:"Реестр",rowHeight:30});
      const employmentRows=[],personalRows=[],historyRows=[],personalHistoryRows=[];
      for(const record of detailed){
        const item=record.summary,full=record.full,person=full?.person||{};
        const fullName=[person.family_name||item.family_name,person.given_name||item.given_name,person.middle_name||item.middle_name].filter(Boolean).join(" ")||item.display_name||"";
        if(full){
          personalRows.push([item.employee_number||"",fullName,excelDate(person.birth_date),person.tax_id||"",person.gender||"",person.id_document_type||"",person.id_document_series||"",person.id_document_number||"",person.id_document_issuer||"",excelDate(person.id_document_issue_date),person.phone_primary||"",person.phone_additional||"",person.email||"",person.registration_address||"",person.actual_address||"",full.notes||""]);
          for(const ev of(full.employment_history||[])){
            historyRows.push([item.employee_number||"",fullName,excelDate(ev.effective_date),employeeEventLabels[ev.event_type]||ev.event_type||"",ev.reason||"",translateFieldObject(ev.previous_values),translateFieldObject(ev.new_values),excelDate(ev.created_at)]);
          }
          for(const ev of(full.personal_history||[])){
            personalHistoryRows.push([item.employee_number||"",fullName,excelDate(ev.created_at),ev.reason||"",translateFieldObject(ev.previous_values),translateFieldObject(ev.new_values)]);
          }
        } else {
          personalRows.push([item.employee_number||"",fullName,"","","","","","","","","","","","","",""]);
        }
        for(const e of(full?.employments||item.employments||[])){
          const canRead=!!full?.can_view_compensation&&e.salary_amount!=null;
          employmentRows.push([item.employee_number||"",fullName,e.company_name||"",e.organizational_unit_name||"",e.position_name||"",
            e.staffing_position_id||"",e.staffing_fraction??"",e.employment_type||"",e.status||"",excelDate(e.start_date),excelDate(e.end_date),
            e.hiring_order_number||"",excelDate(e.hiring_order_date),e.employment_contract_number||"",excelDate(e.employment_contract_date),
            excelDate(e.employment_contract_end_date),e.work_schedule||"",canRead?e.salary_amount:"",canRead?(e.salary_currency||""):""]);
        }
      }
      makeReportSheet(workbook,"ЛИЧНЫЕ СВЕДЕНИЯ","Сведения выгружены только для сотрудников, чьи карточки доступны вашей учётной записи",["Табельный номер","ФИО","Дата рождения","РНОКПП / ИНН","Пол","Тип документа","Серия","Номер документа","Кем выдан","Дата выдачи","Телефон","Доп. телефон","Email","Адрес регистрации","Фактический адрес","Примечания"],personalRows,[18,32,16,18,12,20,14,18,32,16,20,20,28,42,42,42],{sheetName:"Личные сведения",rowHeight:40});
      makeReportSheet(workbook,"ДЕТАЛИ ТРУДОУСТРОЙСТВ","Строка соответствует отдельному трудоустройству; зарплата присутствует только при разрешении",["Табельный номер","ФИО","Компания","Подразделение","Должность","ID штатной позиции","Доля ставки","Тип занятости","Статус","Дата начала","Дата окончания","Номер приказа","Дата приказа","Номер договора","Дата договора","Договор до","График работы","Оклад","Валюта"],employmentRows,[18,32,28,28,28,38,12,18,16,16,16,20,16,20,16,16,26,14,10],{sheetName:"Трудоустройства",rowHeight:34});
      makeReportSheet(workbook,"ИСТОРИЯ РАБОТЫ","Кадровые события и история изменения условий",["Табельный номер","ФИО","Дата действия","Событие","Причина","Предыдущие значения","Новые значения","Дата записи"],historyRows,[18,32,16,24,36,52,52,22],{sheetName:"История работы",rowHeight:52});
      makeReportSheet(workbook,"ИСТОРИЯ ЛИЧНЫХ ДАННЫХ","Журнал изменений личных сведений по доступным карточкам",["Табельный номер","ФИО","Дата изменения","Причина","Предыдущие значения","Новые значения"],personalHistoryRows,[18,32,22,36,58,58],{sheetName:"История личных данных",rowHeight:52});
      window.XLSX.writeFile(workbook,"NEXUS_Полная_выгрузка_сотрудников.xlsx");
      button.disabled=false;
      button.textContent=originalLabel;
      if(denied) alert("Excel сформирован. Для "+denied+" сотрудника(ов) подробная карточка недоступна по текущим правам; в реестре сохранены доступные базовые сведения.");
    }
    document.getElementById("hr-export-all").addEventListener("click",exportEmployeesWorkbook);
    document.getElementById("hr-result").addEventListener("click",event=>{
      const button=event.target.closest(".hr-open-card");
      if(button) void openEmployeeCard(button.dataset.id);
    });
    document.getElementById("hr-refresh").addEventListener("click", loadEmployees);
    const editor = document.getElementById("hr-editor");
    const hrForm = document.getElementById("hr-form");
    if (candidatePrefill?.application) {
      const applicant = candidatePrefill.application;
      for (const [field, value] of Object.entries({
        family_name: applicant.family_name,
        given_name: applicant.given_name,
        middle_name: applicant.middle_name,
        email: applicant.contact_email,
        phone_primary: applicant.contact_phone
      })) {
        if (hrForm.elements[field] && value != null) hrForm.elements[field].value = value;
      }
      editor.hidden = false;
      document.getElementById("hr-success").hidden = true;
      const prefillNotice = document.createElement("div");
      prefillNotice.className = "notice";
      prefillNotice.textContent = "Данные перенесены из заявки " + (applicant.application_number || "") + ". Проверьте их и заполните недостающие сведения перед созданием карточки.";
      hrForm.prepend(prefillNotice);
      editor.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    document.getElementById("hr-add").addEventListener("click", () => {
      candidatePrefillActive = false;
      hrForm.querySelector(".notice")?.remove();
      hrForm.reset();
      refreshHiringStaffing();
      document.getElementById("hr-form-message").textContent = "";
      document.getElementById("hr-success").hidden = true;
      editor.hidden = false;
      editor.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    document.getElementById("hr-cancel").addEventListener("click", () => {
      editor.hidden = true;
      hrForm.reset();
      document.getElementById("hr-form-message").textContent = "";
    });
    hrForm.addEventListener("submit", async event => {
      event.preventDefault();
      const button = document.getElementById("hr-save");
      const message = document.getElementById("hr-form-message");
      const payload = Object.fromEntries(new FormData(hrForm).entries());
      if (candidatePrefillActive && candidatePrefill?.application?.application_number) {
        const sourceNote = "Источник: заявка кандидата " + candidatePrefill.application.application_number;
        payload.notes = [payload.notes, sourceNote].filter(Boolean).join("\n");
      }
      const selectedStaffing = hiringStaffingRows.find(item => item.id === payload.staffing_position_id);
      if (selectedStaffing && Number(payload.staffing_fraction) > Number(selectedStaffing.vacant_units)) {
        message.textContent = "Для выбранной позиции доступно только " + selectedStaffing.vacant_units + " ставки.";
        return;
      }
      button.disabled = true;
      button.textContent = "Сохранение…";
      message.textContent = "";
      const { data, error } = await client.functions.invoke("hr-create-employee", {
        body: {
          tenant_id: tenant.id,
          candidate_application_id: candidatePrefillActive ? candidatePrefill.application.id : null,
          ...payload
        }
      });
      if (error || !data?.success) {
        message.textContent = await getFunctionFailureMessage(error, data, "Не удалось сохранить карточку сотрудника.");
        button.disabled = false;
        button.textContent = "Сохранить сотрудника";
        return;
      }
      const militaryTransferMessage = candidatePrefillActive
        ? (data.military_profile_transferred
          ? " Предварительные сведения воинского учёта перенесены; документ и юридическую проверку нужно оформить отдельно."
          : " Карточка создана, но у вашей учётной записи нет права переноса воинских сведений. Их должен внести уполномоченный сотрудник.")
        : "";
      editor.hidden = true;
      hrForm.reset();
      button.disabled = false;
      button.textContent = "Сохранить сотрудника";
      const success = document.getElementById("hr-success");
      success.textContent = `Карточка создана. Табельный номер: ${data.employee_number || "присвоен системой"}.` + militaryTransferMessage;
      success.hidden = false;
      await loadEmployees();
    });
    await loadHiringStaffing();
    await loadEmployees();
  }


  async function renderHrCandidatesPage(user, context) {
    const tenant = context.tenants[0];
    const content = document.querySelector(".content");
    if (!content) return;
    content.innerHTML = `
      <div class="users-heading">
        <div><h1 class="page-title">Заявки кандидатов</h1><p class="page-desc">Входящие анкеты с публичного портала. На этом этапе данные ещё не являются карточками сотрудников.</p></div>
        <div class="org-actions"><button class="logout" id="candidate-back">Кадровый учёт</button><button class="primary" id="candidate-refresh">Обновить</button></div>
      </div>
      <div class="notice" id="candidate-admin-message" hidden></div>
      <section class="users-panel"><div class="users-toolbar"><h2>Входящие заявки</h2><span class="page-desc" id="candidate-count"></span></div><div id="candidate-list" class="users-result"><p class="page-desc">Загрузка…</p></div></section>
      <section class="invite-panel" id="candidate-detail" hidden></section>
      <div class="notice">Документы кандидатов хранятся в закрытом хранилище. Ссылки на файлы выдаются только сотрудникам с правом просмотра кадровых данных и действуют ограниченное время.</div>`;
    document.getElementById("candidate-back").addEventListener("click",()=>renderHrEmployeesPage(user,context));
    const notice=document.getElementById("candidate-admin-message");
    const list=document.getElementById("candidate-list");
    const detail=document.getElementById("candidate-detail");
    const labels={submitted:"Получена",in_review:"На рассмотрении",documents_requested:"Требуются документы",approved:"Одобрена",rejected:"Отклонена"};
    let applications=[];
    async function load() {
      list.innerHTML='<p class="page-desc">Загрузка заявок…</p>';
      const {data,error}=await client.functions.invoke("candidate-portal",{body:{action:"hr_list",tenant_id:tenant.id}});
      if(error||!data?.success){list.innerHTML='<p class="message">'+escapeHtml(data?.error||"Не удалось загрузить заявки.")+'</p>';return;}
      applications=data.applications||[];
      document.getElementById("candidate-count").textContent="Всего: "+applications.length;
      if(!applications.length){list.innerHTML='<p class="page-desc">Пока нет заявок. Новые заявки с портала появятся здесь.</p>';return;}
      list.innerHTML='<div class="table-wrap"><table class="users-table"><thead><tr><th>Номер</th><th>Кандидат</th><th>Желаемая должность</th><th>Статус</th><th>Дата</th><th></th></tr></thead><tbody>'+applications.map(a=>{
        const full=[a.family_name,a.given_name,a.middle_name].filter(Boolean).join(" ");
        const visibleStatus=a.linked_employee_id?"Оформлен · сотрудник создан":(labels[a.status]||a.status);
        return '<tr><td>'+escapeHtml(a.application_number)+'</td><td>'+escapeHtml(full)+'<br><small>'+escapeHtml(a.contact_email)+'</small></td><td>'+escapeHtml(a.desired_position||"—")+'</td><td>'+escapeHtml(visibleStatus)+'</td><td>'+escapeHtml(new Date(a.submitted_at).toLocaleDateString("ru-RU"))+'</td><td><button class="logout candidate-open" data-id="'+escapeHtml(a.id)+'">Открыть</button></td></tr>';
      }).join("")+'</tbody></table></div>';
      list.querySelectorAll(".candidate-open").forEach(button=>button.addEventListener("click",()=>openCandidate(button.dataset.id)));
    }
    async function openCandidate(id) {
      const a=applications.find(row=>row.id===id);
      if(!a)return;
      detail.hidden=false;
      detail.innerHTML='<h2>Заявка '+escapeHtml(a.application_number)+'</h2><p class="page-desc">Загружаем вложения…</p>';
      const [{data:filesData,error:filesError},{data:militaryData,error:militaryError}]=await Promise.all([
        client.functions.invoke("candidate-portal",{body:{action:"hr_files",tenant_id:tenant.id,application_id:id}}),
        client.functions.invoke("candidate-portal",{body:{action:"hr_military_data",tenant_id:tenant.id,application_id:id}})
      ]);
      const files=filesError?[]:(filesData?.files||[]);
      const militaryCategoryLabels={conscript:"Призовник",liable:"Военнообязанный",reservist:"Резервист",excluded:"Исключён с учёта",not_applicable:"Не применяется",needs_clarification:"Требует уточнения",unknown:"Не указано"};
      const militaryStatusLabels={registered:"Состоит на учёте",removed:"Снят с учёта",excluded:"Исключён с учёта",not_registered:"Не состоит на учёте",needs_clarification:"Требует уточнения",unknown:"Не указано"};
      detail.innerHTML=`
        <h2>Заявка ${escapeHtml(a.application_number)}</h2>
        <div class="candidate-admin-grid">
          <div><span class="page-desc">Фамилия</span><strong>${escapeHtml(a.family_name)}</strong></div>
          <div><span class="page-desc">Имя</span><strong>${escapeHtml(a.given_name)}</strong></div>
          <div><span class="page-desc">Отчество</span><strong>${escapeHtml(a.middle_name||"—")}</strong></div>
          <div><span class="page-desc">Электронная почта</span><strong>${escapeHtml(a.contact_email)}</strong></div>
          <div><span class="page-desc">Телефон</span><strong>${escapeHtml(a.contact_phone||"—")}</strong></div>
          <div><span class="page-desc">Желаемая должность</span><strong>${escapeHtml(a.desired_position||"—")}</strong></div>
        </div>
        <h3>Информация о себе</h3><p>${escapeHtml(a.message||"Не указана")}</p>
        <h3>Вложения</h3>
        ${filesError?'<p class="message">Не удалось загрузить список вложений.</p>':files.length?'<ul>'+files.map(file=>'<li><strong>'+escapeHtml(({resume:"Резюме",signed_application:"Підписана заява",identity_document:"Документ, що посвідчує особу",tax_number:"РНОКПП",education:"Освіта та кваліфікація",work_experience:"Досвід роботи",other:"Інший документ"}[file.document_type]||"Документ"))+'</strong>: <a href="'+escapeHtml(file.url)+'" target="_blank" rel="noopener">'+escapeHtml(file.file_name)+'</a> · '+Math.ceil(file.size_bytes/1024)+' КБ</li>').join("")+'</ul>':'<p class="page-desc">Файлы не приложены.</p>'}
        <h3>Сведения воинского учёта</h3>
        ${militaryError?'<p class="page-desc">Нет отдельного права просмотра воинского учёта или данные недоступны.</p>':`
          <div class="candidate-admin-grid">
            <div><span class="page-desc">Категория</span><strong>${escapeHtml(militaryCategoryLabels[militaryData.registration_category]||"Не указано")}</strong></div>
            <div><span class="page-desc">Состояние учёта</span><strong>${escapeHtml(militaryStatusLabels[militaryData.registration_status]||"Не указано")}</strong></div>
          </div>
          ${militaryData.files?.length?'<ul>'+militaryData.files.map(file=>'<li><strong>Военно-учётный документ</strong>: <a href="'+escapeHtml(file.url)+'" target="_blank" rel="noopener">'+escapeHtml(file.file_name)+'</a> · '+Math.ceil(file.size_bytes/1024)+' КБ</li>').join("")+'</ul>':'<p class="page-desc">Кандидат не приложил предварительный документ.</p>'}
          <p class="page-desc">Предварительная копия не подтверждает соответствие требованиям на дату трудоустройства. Перед оформлением требуется отдельная актуальная проверка документа.</p>
        `}
        ${a.linked_employee_id ? '<div class="notice">Заявка уже связана с созданной карточкой сотрудника. Повторное оформление заблокировано.</div>' : a.status === "approved" ? '<div class="org-actions"><button class="primary" type="button" id="candidate-start-onboarding">Перейти к оформлению сотрудника</button></div><p class="page-desc">Данные анкеты будут перенесены в форму. Создание карточки потребует отдельного подтверждения.</p>' : ''}
        <h3>Рассмотрение заявки</h3>
        <form id="candidate-review-form" class="org-form">
          <div class="field"><label for="candidate-review-status">Статус</label><select id="candidate-review-status" name="status">
            <option value="submitted">Получена</option><option value="in_review">На рассмотрении</option><option value="documents_requested">Требуются документы</option><option value="approved">Одобрена</option><option value="rejected">Отклонена</option>
          </select></div>
          <div class="field"><label for="candidate-public-message">Сообщение кандидату</label><textarea id="candidate-public-message" rows="3" maxlength="1000" placeholder="Текст, который кандидат увидит на странице статуса"></textarea></div>
          <div class="field"><label for="candidate-internal-note">Внутренняя заметка HR</label><textarea id="candidate-internal-note" rows="3" maxlength="2000" placeholder="Видно только сотрудникам HR"></textarea></div>
          <div class="org-actions"><button class="primary" type="submit">Сохранить решение</button><button class="logout" type="button" id="candidate-detail-close">Закрыть</button></div>
          <div class="message" id="candidate-review-message"></div>
        </form>`;
      const startOnboarding = document.getElementById("candidate-start-onboarding");
      if (startOnboarding) startOnboarding.addEventListener("click", async () => {
        if (a.status !== "approved") return;
        startOnboarding.disabled = true;
        startOnboarding.textContent = "Подготовка формы…";
        const safeMilitary = militaryError ? null : militaryData;
        await renderHrEmployeesPage(user, context, { application: a, militaryData: safeMilitary });
      });
      const reviewForm=document.getElementById("candidate-review-form");
      reviewForm.elements.status.value=a.status;
      document.getElementById("candidate-public-message").value=a.public_status_message||"";
      document.getElementById("candidate-internal-note").value=a.internal_note||"";
      document.getElementById("candidate-detail-close").addEventListener("click",()=>{detail.hidden=true;});
      reviewForm.addEventListener("submit",async event=>{
        event.preventDefault();
        const button=reviewForm.querySelector('button[type="submit"]'),msg=document.getElementById("candidate-review-message");
        button.disabled=true;button.textContent="Сохраняем…";msg.textContent="";
        const {data,error}=await client.functions.invoke("candidate-portal",{body:{
          action:"hr_update",tenant_id:tenant.id,application_id:id,status:reviewForm.elements.status.value,
          public_status_message:document.getElementById("candidate-public-message").value,
          internal_note:document.getElementById("candidate-internal-note").value
        }});
        if(error||!data?.success){msg.textContent=data?.error||"Не удалось сохранить статус.";button.disabled=false;button.textContent="Сохранить решение";return;}
        notice.textContent="Статус заявки сохранён.";notice.hidden=false;
        detail.hidden=true;await load();
      });
    }
    document.getElementById("candidate-refresh").addEventListener("click",load);
    await load();
  }

  async function renderHrStaffingPage(user, context) {
    const tenant = context.tenants[0];
    const content = document.querySelector(".content");
    if (!content) return;
    content.innerHTML = `
      <div class="users-heading">
        <div><h1 class="page-title">Штатное расписание</h1><p class="page-desc">Штатные единицы, занятость и вакансии по компаниям группы.</p></div>
        <div class="org-actions"><button class="logout" id="staffing-back">К кадровому учёту</button><button class="primary" id="staffing-add">Добавить штатную позицию</button></div>
      </div>
      <section class="invite-panel" id="staffing-editor" hidden>
        <h2 id="staffing-editor-title">Новая штатная позиция</h2>
        <form id="staffing-form" class="org-form">
          <div class="field"><label>Компания</label><select name="company_id" id="staffing-company" required></select></div>
          <div class="field"><label>Основное подразделение</label><select name="department_unit_id" id="staffing-department" required></select></div>
          <div class="field"><label>Вложенные подразделения (необязательно)</label><div id="staffing-hierarchy-levels"></div><div id="staffing-hierarchy-selection" class="page-desc" aria-live="polite">Вложенное подразделение не выбрано</div><input type="hidden" name="subdivision_unit_id" id="staffing-subdivision" value=""></div>
          <div class="field"><label>Должность</label><select name="position_id" id="staffing-position" required></select><button type="button" class="logout" id="staffing-add-position" style="margin-top:8px">Добавить должность в справочник</button></div>
          <div class="invite-panel" id="staffing-position-editor" hidden><h3>Новая должность</h3><div class="field"><label>Код должности</label><input id="staffing-position-code" maxlength="50"></div><div class="field"><label>Название должности</label><input id="staffing-position-name" maxlength="160"></div><button type="button" class="primary" id="staffing-position-create">Создать должность</button><div class="message" id="staffing-position-message"></div></div>
          <div class="field"><label>Количество штатных единиц</label><input name="approved_units" type="number" min="0.25" max="9999" step="0.25" required></div>
          <div class="field"><label>Оклад (необязательно, ориентир)</label><input name="reference_salary" type="number" min="0" step="0.01" placeholder="Не задан"></div>
          <div class="field"><label>Статус</label><select name="status"><option value="active">Активна</option><option value="closed">Закрыта</option></select></div>
          <div class="field"><label>Причина создания / изменения</label><input name="reason" maxlength="500" required placeholder="Например: утверждение штатного расписания"></div>
          <div class="org-actions"><button class="primary" type="submit" id="staffing-save">Сохранить</button><button class="logout" type="button" id="staffing-cancel">Отмена</button></div>
          <div class="message" id="staffing-message"></div>
        </form>
      </section>
      <section class="users-panel">
        <div class="users-toolbar"><h2>Штатные позиции</h2><button class="logout" id="staffing-refresh">Обновить</button></div>
        <div class="staffing-metrics" id="staffing-metrics"></div>
        <div class="staffing-filters">
          <input id="staffing-search" type="search" placeholder="Поиск: подразделение или должность">
          <select id="staffing-company-filter"><option value="">Все доступные компании</option></select>
          <select id="staffing-status-filter"><option value="">Все статусы</option><option value="active">Активные</option><option value="closed">Закрытые</option></select>
        </div>
        <div id="staffing-result" class="users-result"><p class="page-desc">Загрузка…</p></div>
      </section>
      <div class="notice">Занятые ставки рассчитываются по активным, запланированным и приостановленным трудоустройствам. Уменьшить штат ниже занятого количества нельзя.</div>`;
    const editor=document.getElementById("staffing-editor");
    const form=document.getElementById("staffing-form");
    const target=document.getElementById("staffing-result");
    let rows=[],options={companies:[],organizational_units:[],positions:[]},editingId=null;
    function fillSelect(select,items,placeholder,selected=""){
      select.innerHTML=`<option value="">${placeholder}</option>`+items.map(x=>`<option value="${escapeHtml(x.id)}" ${selected===x.id?"selected":""}>${escapeHtml(x.name)}${x.code?" · "+escapeHtml(x.code):""}</option>`).join("");
    }
    function refreshDepartments(selected=""){
      const companyId=String(document.getElementById("staffing-company").value||"");
      const items=options.organizational_units.filter(x=>!x.company_id||String(x.company_id)===companyId);
      const select=document.getElementById("staffing-department");
      fillSelect(select,items,"Выберите основное подразделение");
      if(selected)select.value=String(selected);
      refreshSubdivisions();
    }
    function getUnitPath(rootId,leafId){
      if(!rootId||!leafId||String(rootId)===String(leafId))return [];
      const byId=new Map(options.organizational_units.map(x=>[String(x.id),x]));
      const path=[];const seen=new Set();let current=byId.get(String(leafId));
      while(current&&String(current.id)!==String(rootId)&&!seen.has(String(current.id))){
        seen.add(String(current.id));path.unshift(String(current.id));
        current=byId.get(String(current.parent_unit_id||""));
      }
      return current&&String(current.id)===String(rootId)?path:[];
    }
    function getUnitPathLabel(rootId,leafId){
      return getUnitPath(rootId,leafId).map(id=>options.organizational_units.find(x=>String(x.id)===id)?.name||"").filter(Boolean).join(" → ")||"—";
    }
    function refreshSubdivisions(selected=""){
      const container=document.getElementById("staffing-hierarchy-levels");
      const hidden=document.getElementById("staffing-subdivision");
      const summary=document.getElementById("staffing-hierarchy-selection");
      const rootId=String(document.getElementById("staffing-department").value||"");
      const companyId=String(document.getElementById("staffing-company").value||"");
      container.innerHTML="";hidden.value="";
      function syncSelection(){
        const selectedUnits=Array.from(container.querySelectorAll("select"))
          .map(select=>String(select.value||"")).filter(Boolean);
        const leafId=selectedUnits.length?selectedUnits[selectedUnits.length-1]:"";
        hidden.value=leafId;
        const names=selectedUnits.map(id=>options.organizational_units.find(x=>String(x.id)===id)?.name||"").filter(Boolean);
        summary.textContent=names.length?"Выбрано: "+names.join(" → "):"Вложенное подразделение не выбрано";
      }
      if(!rootId){summary.textContent="Вложенное подразделение не выбрано";return;}
      const selectedPath=getUnitPath(rootId,String(selected||""));
      function appendLevel(parentId,path,level){
        const children=options.organizational_units.filter(x=>
          String(x.parent_unit_id||"")===String(parentId)&&(!x.company_id||String(x.company_id)===companyId)
        );
        if(!children.length)return;
        const select=document.createElement("select");
        select.setAttribute("aria-label","Вложенное подразделение, уровень "+(level+1));
        select.innerHTML='<option value="">Без дополнительного подразделения</option>'+children.map(x=>
          '<option value="'+escapeHtml(x.id)+'">'+escapeHtml(x.name)+(x.code?' · '+escapeHtml(x.code):'')+'</option>'
        ).join("");
        const selectedId=String(path[level]||"");
        if(selectedId&&children.some(x=>String(x.id)===selectedId))select.value=selectedId;
        container.appendChild(select);
        select.addEventListener("change",()=>{
          const selects=Array.from(container.querySelectorAll("select"));
          const index=selects.indexOf(select);
          selects.slice(index+1).forEach(node=>node.remove());
          syncSelection();
          if(select.value)appendLevel(String(select.value),[],0);
          syncSelection();
        });
        if(select.value)appendLevel(select.value,path,level+1);
      }
      appendLevel(rootId,selectedPath,0);
      syncSelection();
    }
    function refreshPositions(selected=""){
      const companyId=document.getElementById("staffing-company").value;
      const items=options.positions.filter(x=>!x.company_id||x.company_id===companyId);
      fillSelect(document.getElementById("staffing-position"),items,"Выберите должность",selected);
    }
    function renderStaffingRows(){
      const search=String(document.getElementById("staffing-search").value||"").trim().toLocaleLowerCase("ru");
      const companyId=document.getElementById("staffing-company-filter").value;
      const status=document.getElementById("staffing-status-filter").value;
      const filtered=rows.filter(x=>{
        const haystack=[x.company_name,x.department_code,x.department_name,getUnitPathLabel(x.department_unit_id,x.subdivision_unit_id),x.position_name,x.turkish_department_code,x.project_name,x.region,x.city].join(" ").toLocaleLowerCase("ru");
        return (!search||haystack.includes(search))&&(!companyId||String(x.company_id)===companyId)&&(!status||x.status===status);
      });
      if(!filtered.length){
        target.innerHTML='<p class="page-desc">'+(rows.length?'По заданным условиям штатные позиции не найдены.':'Штатных позиций пока нет. Добавьте первую позицию.')+'</p>';
        return;
      }
      target.innerHTML=`<div class="table-wrap"><table class="users-table">
        <thead><tr><th>Компания</th><th>Код орг. единицы</th><th>Основное подразделение</th><th>Вложенность подразделений</th><th>Должность</th><th>Код отдела / проект / регион / город</th><th>Утверждено</th><th>Занято</th><th>Свободно</th><th>Оклад</th><th>Статус</th><th>Действия</th></tr></thead>
        <tbody>${filtered.map(x=>`<tr>
          <td>${escapeHtml(x.company_name||"—")}</td><td>${escapeHtml(x.department_code||"—")}</td><td>${escapeHtml(x.department_name||"—")}</td>
          <td>${escapeHtml(getUnitPathLabel(x.department_unit_id,x.subdivision_unit_id))}</td><td>${escapeHtml(x.position_name||"—")}</td>
          <td>${escapeHtml([x.turkish_department_code,x.project_name,x.region,x.city].filter(Boolean).join(" · ")||"—")}</td>
          <td>${escapeHtml(x.approved_units)}</td><td>${escapeHtml(x.occupied_units)}</td><td><strong>${escapeHtml(x.vacant_units)}</strong></td>
          <td>${x.reference_salary==null?"—":escapeHtml(Number(x.reference_salary).toLocaleString("ru-RU"))}</td>
          <td>${x.status==="active"?"Активна":"Закрыта"}</td>
          <td><button class="logout staffing-edit" data-id="${escapeHtml(x.id)}">Изменить</button></td>
        </tr>`).join("")}</tbody></table></div>
        <h3>История изменений</h3><div class="table-wrap"><table class="users-table"><thead><tr><th>Штатная позиция</th><th>Дата</th><th>Событие</th><th>Причина</th></tr></thead><tbody>
        ${filtered.flatMap(x=>(x.history||[]).map(h=>`<tr><td>${escapeHtml(x.department_name+" · "+x.position_name)}</td><td>${escapeHtml(new Date(h.created_at).toLocaleString("ru-RU"))}</td><td>${escapeHtml(h.event_type)}</td><td>${escapeHtml(h.reason||"—")}</td></tr>`)).join("")||'<tr><td colspan="4">История пока пуста.</td></tr>'}
        </tbody></table></div>`;
      target.querySelectorAll(".staffing-edit").forEach(btn=>btn.addEventListener("click",()=>edit(rows.find(x=>x.id===btn.dataset.id))));
    }
    function renderStaffingMetrics(){
      const active=rows.filter(x=>x.status==="active");
      const sum=key=>active.reduce((total,x)=>total+(Number(x[key])||0),0);
      const cards=[
        ["Утверждено ставок",sum("approved_units")],
        ["Занято ставок",sum("occupied_units")],
        ["Свободно ставок",sum("vacant_units")],
        ["Открытые штатные позиции",active.length]
      ];
      document.getElementById("staffing-metrics").innerHTML=cards.map(([label,value])=>`<article class="staffing-metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(Number(value.toFixed?value.toFixed(2):value).toLocaleString("ru-RU"))}</strong></article>`).join("");
    }
    document.getElementById("staffing-search").addEventListener("input",renderStaffingRows);
    document.getElementById("staffing-company-filter").addEventListener("change",renderStaffingRows);
    document.getElementById("staffing-status-filter").addEventListener("change",renderStaffingRows);
    async function load(){
      document.getElementById("staffing-refresh").disabled=true;
      target.innerHTML='<p class="page-desc">Загрузка штатного расписания…</p>';
      const {data,error}=await client.functions.invoke("hr-staffing",{body:{action:"list",tenant_id:tenant.id}});
      document.getElementById("staffing-refresh").disabled=false;
      if(error||!data?.success){target.innerHTML=`<p class="message">${escapeHtml(data?.error||"Не удалось загрузить штатное расписание. Проверьте права доступа.")}</p>`;return;}
      rows=data.staffing_positions||[];
      options={companies:data.companies||[],organizational_units:data.organizational_units||[],positions:data.positions||[]};
      fillSelect(document.getElementById("staffing-company"),options.companies,"Выберите компанию");
      refreshDepartments();refreshPositions();
      const companyFilter=document.getElementById("staffing-company-filter");
      companyFilter.innerHTML='<option value="">Все доступные компании</option>'+options.companies.map(x=>'<option value="'+escapeHtml(x.id)+'">'+escapeHtml(x.name)+'</option>').join("");
      renderStaffingMetrics();
      renderStaffingRows();
    }
    function edit(item=null){
      editingId=item?.id||null;
      form.reset();
      document.getElementById("staffing-editor-title").textContent=item?"Изменение штатной позиции":"Новая штатная позиция";
      document.getElementById("staffing-company").value=item?.company_id||"";
      refreshDepartments(item?.department_unit_id||"");
      refreshSubdivisions(item?.subdivision_unit_id||"");
      refreshPositions(item?.position_id||"");
      form.elements.approved_units.value=item?.approved_units??1;
      form.elements.reference_salary.value=item?.reference_salary??"";
      form.elements.status.value=item?.status||"active";
      form.elements.reason.value="";
      editor.hidden=false;editor.scrollIntoView({behavior:"smooth",block:"start"});
    }
    document.getElementById("staffing-company").addEventListener("change",()=>{refreshDepartments();refreshPositions();});
    document.getElementById("staffing-department").addEventListener("change",()=>refreshSubdivisions());
    document.getElementById("staffing-add").addEventListener("click",()=>edit());
    document.getElementById("staffing-add-position").addEventListener("click",()=>{document.getElementById("staffing-position-editor").hidden=false;});
    document.getElementById("staffing-position-create").addEventListener("click",async()=>{
      const code=document.getElementById("staffing-position-code").value.trim();
      const name=document.getElementById("staffing-position-name").value.trim();
      const message=document.getElementById("staffing-position-message");
      const companyId=document.getElementById("staffing-company").value;
      if(!code||!name){message.textContent="Укажите код и название должности.";return;}
      const button=document.getElementById("staffing-position-create");button.disabled=true;message.textContent="";
      const result=await client.functions.invoke("hr-staffing",{body:{action:"create_position",tenant_id:tenant.id,company_id:companyId||null,code,name}});
      button.disabled=false;
      if(result.error||!result.data?.success){message.textContent=result.data?.error||"Не удалось создать должность.";return;}
      const refreshed=await client.functions.invoke("hr-staffing",{body:{action:"list",tenant_id:tenant.id}});
      if(refreshed.data?.success){options.positions=refreshed.data.positions||[];refreshPositions(result.data.position_id);}
      document.getElementById("staffing-position-editor").hidden=true;
      document.getElementById("staffing-position-code").value="";document.getElementById("staffing-position-name").value="";
    });
    document.getElementById("staffing-cancel").addEventListener("click",()=>{editor.hidden=true;});
    document.getElementById("staffing-back").addEventListener("click",()=>renderHrEmployeesPage(user,context));
    document.getElementById("staffing-refresh").addEventListener("click",load);
    form.addEventListener("submit",async event=>{
      event.preventDefault();
      const button=document.getElementById("staffing-save"),message=document.getElementById("staffing-message");
      const values=Object.fromEntries(new FormData(form).entries());
      if(!values.subdivision_unit_id) values.subdivision_unit_id=null;
      if(!values.reference_salary) values.reference_salary=null;
      button.disabled=true;button.textContent="Сохранение…";message.textContent="";
      const {data,error}=await client.functions.invoke("hr-staffing",{body:{action:"save",tenant_id:tenant.id,staffing_position_id:editingId,...values}});
      button.disabled=false;button.textContent="Сохранить";
      if(error||!data?.success){message.textContent=data?.error||"Не удалось сохранить штатную позицию.";return;}
      editor.hidden=true;await load();
    });
    await load();
  }

  function renderDashboard(user, context) {
    const email = escapeHtml(user?.user_metadata?.display_name || user?.email || "Пользователь");
    const initials = email.slice(0,1).toUpperCase();
    const tenant = context.tenants[0];
    const companies = tenant.companies || [];
    const companyNames = companies.map(company => escapeHtml(company.name)).join(", ") || "Нет назначенных компаний";
    root.innerHTML = `
      <div class="layout">
        <aside class="sidebar">
          <div class="brand"><div class="brand-mark">N</div><div><strong>NEXUS ERP 2.0</strong><small>NEXUS GROUP</small></div></div>
          <div class="nav-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
          <div class="nav-item active"><span class="nav-icon">⌂</span>Главная</div>
          <div class="nav-label">УПРАВЛЕНИЕ</div>
          <div class="nav-item"><span class="nav-icon">▦</span>Компании</div>
          <div class="nav-item" id="users-nav" role="button" tabindex="0"><span class="nav-icon">♙</span>Пользователи</div>
          <div class="nav-item" id="org-nav" role="button" tabindex="0"><span class="nav-icon">♧</span>Оргструктура</div>
          <div class="nav-item" id="hr-nav" role="button" tabindex="0"><span class="nav-icon">▤</span>Кадры</div>
          <div class="nav-item"><span class="nav-icon">⚙</span>Роли и права</div>
          <div class="sidebar-bottom"><div class="nav-item"><span class="nav-icon">◷</span>Журнал действий</div></div>
        </aside>
        <main class="main">
          <header class="topbar"><div class="crumb">${escapeHtml(tenant.name)} / Главная</div><div class="user-chip"><div class="avatar">${initials}</div><span>${email}</span><button class="logout" id="logout">Выйти</button></div></header>
          <section class="content">
            <div class="welcome"><div class="eyebrow">${escapeHtml(tenant.name)}</div><h2>Добро пожаловать в NEXUS ERP 2.0</h2><p>Компания: ${companyNames}</p></div>
            <div class="eyebrow">ОБЗОР СИСТЕМЫ</div><h1 class="page-title">Главная панель</h1><p class="page-desc">Рабочее пространство группы предприятий.</p>
            <h2 class="section-head">Основные разделы</h2>
            <div class="module-grid">
              <article class="module"><div class="module-symbol">▦</div><h3>Компании</h3><p>Компании и структура группы предприятий.</p></article>
              <article class="module"><div class="module-symbol">♙</div><h3>Пользователи</h3><p>Учётные записи и доступ к системе.</p></article>
              <article class="module"><div class="module-symbol">♧</div><h3>Организационная структура</h3><p>Подразделения и иерархия управления.</p></article>
              <article class="module"><div class="module-symbol">⚿</div><h3>Роли и права</h3><p>Назначение полномочий пользователям.</p></article>
              <article class="module" id="hr-module-card" role="button" tabindex="0"><div class="module-symbol">▤</div><h3>Кадры</h3><p>Сотрудники и трудовые отношения.</p></article>
              <article class="module"><div class="module-symbol">◷</div><h3>Аудит</h3><p>История важных действий в системе.</p></article>
            </div>
            <div class="notice">Данные группы и компаний загружены из CORE через защищённую Edge Function. Прямой доступ браузера к закрытым таблицам не используется.</div>
            <div class="status"><span class="dot"></span>Сеанс авторизован · ${companies.length} доступная компания</div>
          </section>
        </main>
      </div>`;
    document.getElementById("logout").addEventListener("click", () => client.auth.signOut());
    const orgNav = document.getElementById("org-nav");
    const openOrg = () => renderOrgStructurePage(user, context);
    orgNav.addEventListener("click", openOrg);
    orgNav.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openOrg(); } });
    const usersNav = document.getElementById("users-nav");
    const openUsers = () => renderUsersPage(user, context);
    usersNav.addEventListener("click", openUsers);
    usersNav.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openUsers(); } });
    const hrNav = document.getElementById("hr-nav");
    const openHr = () => renderHrEmployeesPage(user, context);
    hrNav.addEventListener("click", openHr);
    hrNav.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openHr(); } });
    const hrCard = document.getElementById("hr-module-card");
    hrCard.addEventListener("click", openHr);
    hrCard.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openHr(); } });
  }

  async function renderSession(session) {
    const sequence = ++renderSequence;
    if (!session?.user) { renderLogin(); return; }
    renderLoading();
    const { data: security, error: securityError } = await client.functions.invoke("account-security", { body: { action: "status" } });
    if (sequence !== renderSequence) return;
    if (securityError || !security?.success) { renderNoAccess("Не удалось проверить состояние безопасности учётной записи. Обновите страницу или обратитесь к администратору."); return; }
    if (security.must_change_password) { renderPasswordChange(session); return; }
    const { data, error } = await client.functions.invoke("get-core-context");
    if (sequence !== renderSequence) return;
    if (error || !data?.success || !data.context) {
      renderNoAccess(data?.error || "Не удалось загрузить профиль и членство. Обратитесь к администратору.");
      return;
    }
    renderDashboard(session.user, data.context);
  }

  if (!client) { renderLogin(); return; }
  client.auth.onAuthStateChange((_event, session) => { void renderSession(session); });
  client.auth.getSession().then(({data, error}) => {
    if (error) renderLogin("Не удалось проверить сессию. Обновите страницу.");
    else void renderSession(data.session);
  });
})();