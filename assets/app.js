(() => {
  const root = document.getElementById("app");
  const cfg = window.NEXUS_CONFIG || {};
  const configured = cfg.supabaseUrl && cfg.supabaseAnonKey && !cfg.supabaseAnonKey.includes("PASTE_");
  const client = configured && window.supabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  let renderSequence = 0;
  let currentUsers = [];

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
        <div class="org-actions user-add-actions">
          <div class="user-add-menu-wrap">
            <button class="primary invite-toggle" id="show-add-user" hidden>Добавить пользователя</button>
            <div class="user-add-menu" id="user-add-menu" hidden>
              <button class="logout" id="show-create-user">Создать по логину</button>
              <button class="logout" id="show-invite">Пригласить пользователя</button>
            </div>
          </div>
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
    document.getElementById("show-add-user").addEventListener("click", () => {
      const menu = document.getElementById("user-add-menu");
      menu.hidden = !menu.hidden;
    });
    document.getElementById("show-create-user").addEventListener("click", () => {
      document.getElementById("user-add-menu").hidden = true;
      invitePanel.hidden = true;
      createUserPanel.hidden = !createUserPanel.hidden;
    });
    document.getElementById("show-invite").addEventListener("click", () => {
      document.getElementById("user-add-menu").hidden = true;
      createUserPanel.hidden = true;
      invitePanel.hidden = !invitePanel.hidden;
    });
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
      document.getElementById("show-add-user").hidden = managementScope !== "group";
      document.getElementById("user-add-menu").hidden = true;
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
      currentUsers = users;
      if (!users.length) {
        target.innerHTML = '<p class="page-desc">Пользователей пока нет.</p>';
      } else {
        target.innerHTML = `
          <div class="table-wrap"><table class="users-table">
            <thead><tr><th>Пользователь</th><th>Компании</th><th>Роли</th><th>Статус</th><th>Действия</th></tr></thead>
            <tbody>${users.map(item => {
              const name = item.display_name || item.login_name || item.email || "Без имени";
              const subline = item.login_name ? `Логин: ${item.login_name}` : (item.email || "");
              const companyRows = (item.companies || []).map(company => {
                const label = company.status === "blocked" ? "Доступ закрыт" : company.status === "active" ? "Доступ есть" : company.status;
                return `<div><small>${escapeHtml(company.company_name)} — ${escapeHtml(label)}</small></div>`;
              }).join("");
              const roles = (item.roles || []).map(r => r.role_name).join(", ") || "Не назначена";
              const accountBlocked = item.account_status === "blocked";
              const status = accountBlocked ? "Заблокирован" : item.membership_status === "active" ? "Активен" : "Ожидает приглашения";
              const controls = `<button class="logout open-user-management" data-user-id="${escapeHtml(item.user_id)}">Управление</button>`;
              return `<tr><td><strong>${escapeHtml(name)}</strong><small>${escapeHtml(subline)}</small></td><td>${companyRows || "Не назначены"}</td><td>${escapeHtml(roles)}</td><td><span class="state-pill ${accountBlocked ? "pending" : item.membership_status === "active" ? "active" : "pending"}">${status}</span></td><td>${controls}</td></tr>`;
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
      const openManagement = event.target.closest(".open-user-management");
      if (openManagement) {
        const item = currentUsers.find(row => row.user_id === openManagement.dataset.userId);
        if (!item) return;
        const isSelf = item.user_id === user.id;
        const blocked = item.account_status === "blocked";
        const companyOptions = managedCompanies.map(company => `<option value="${escapeHtml(company.id)}">${escapeHtml(company.name)}</option>`).join("");
        const companyAccess = (item.companies || []).map(company => {
          const isBlocked = company.status === "blocked";
          const actionable = isBlocked || company.status === "active";
          return `<div class="user-modal-company"><div><strong>${escapeHtml(company.company_name)}</strong><small>${isBlocked ? "Доступ закрыт" : company.status === "active" ? "Доступ открыт" : escapeHtml(company.status)}</small></div><div class="user-modal-company-actions">${!isSelf && company.status === "active" ? `<button class="logout open-user-permissions" data-user-id="${escapeHtml(item.user_id)}" data-company-id="${escapeHtml(company.company_id)}">Дополнительные права</button>` : ""}${!isSelf && actionable ? `<button class="logout manage-user-access" data-action="${isBlocked ? "restore_company" : "revoke_company"}" data-user-id="${escapeHtml(item.user_id)}" data-company-id="${escapeHtml(company.company_id)}">${isBlocked ? "Восстановить" : "Отозвать доступ"}</button>` : ""}</div></div>`;
        }).join("");
        const groupActions = managementScope === "group" && !isSelf
          ? `<div class="user-modal-actions"><button class="logout manage-user-access" data-action="${blocked ? "unblock_group" : "block_group"}" data-user-id="${escapeHtml(item.user_id)}">${blocked ? "Разблокировать учётную запись" : "Заблокировать учётную запись"}</button><button class="logout show-access-history" data-user-id="${escapeHtml(item.user_id)}">История доступа</button></div>`
          : "";
        document.getElementById("user-management-modal")?.remove();
        document.getElementById("users-result").insertAdjacentHTML("beforeend", `
          <div class="user-modal-backdrop" id="user-management-modal">
            <section class="user-modal" role="dialog" aria-modal="true" aria-labelledby="user-modal-title">
              <div class="user-modal-head"><div><h2 id="user-modal-title">Управление пользователем</h2><p>${escapeHtml(item.display_name || item.login_name || item.email || "Пользователь")}</p></div><button class="logout" data-close-user-modal>Закрыть</button></div>
              <section class="user-modal-section"><h3>Доступ к компаниям</h3>
                ${companyAccess || '<p class="page-desc">Компании не назначены.</p>'}
                ${!isSelf && item.membership_status === "active" && managedCompanies.length ? `<div class="user-modal-assign"><label>Добавить или изменить доступ</label><div class="user-modal-assign-row"><select aria-label="Компания" data-company-for="${escapeHtml(item.user_id)}">${companyOptions}</select><select aria-label="Роль" data-role-for="${escapeHtml(item.user_id)}"><option value="employee">Сотрудник</option><option value="company_admin">Администратор компании</option></select><button class="primary assign-access" data-user-id="${escapeHtml(item.user_id)}">Назначить</button></div></div>` : ""}
              </section>
              <section id="user-modal-permissions" class="user-modal-section user-modal-permissions" hidden></section>
              ${groupActions}
              <div id="user-modal-history" class="user-modal-history" hidden></div>
            </section>
          </div>`);
        return;
      }
      if (event.target.closest("[data-close-user-modal]") || event.target.id === "user-management-modal") {
        document.getElementById("user-management-modal")?.remove();
        return;
      }
      const permissionsButton = event.target.closest(".open-user-permissions");
      if (permissionsButton) {
        const userId = permissionsButton.dataset.userId;
        const companyId = permissionsButton.dataset.companyId;
        const panel = document.getElementById("user-modal-permissions");
        if (!panel) return;
        permissionsButton.disabled = true;
        permissionsButton.textContent = "Загрузка…";
        const result = await client.functions.invoke("manage-user-permissions", {
          body: { tenant_id: tenant.id, user_id: userId, company_id: companyId, action: "list" }
        });
        permissionsButton.disabled = false;
        permissionsButton.textContent = "Дополнительные права";
        if (result.error || !result.data?.success) {
          alert(result.data?.error || "Не удалось загрузить дополнительные разрешения.");
          return;
        }
        const permissions = result.data.permissions || [];
        const permissionLabels = {
          "hr.compensation.manage": ["Изменение заработной платы", "Создание и изменение данных об оплате труда."],
          "hr.compensation.read": ["Просмотр заработной платы", "Просмотр сведений об оплате труда."],
          "hr.employees.archive": ["Архивирование сотрудников", "Перевод карточек сотрудников в архив."],
          "hr.employees.create": ["Создание сотрудников", "Создание новых карточек сотрудников."],
          "hr.employees.read": ["Просмотр сотрудников", "Просмотр карточек и данных сотрудников."],
          "hr.employees.update": ["Изменение данных сотрудников", "Редактирование карточек сотрудников."],
          "hr.employments.manage": ["Кадровые назначения и переводы", "Приём на работу, оформление и изменение трудоустройства, переводы."],
          "hr.employments.terminate": ["Увольнение сотрудников", "Оформление прекращения трудовых отношений."],
          "hr.history.read": ["Просмотр кадровой истории", "Просмотр истории кадровых событий и изменений."],
          "hr.military_records.manage": ["Ведение воинского учёта", "Добавление и изменение сведений воинского учёта."],
          "hr.military_records.read": ["Просмотр воинского учёта", "Просмотр сведений воинского учёта."],
          "hr.positions.manage": ["Управление должностями", "Создание и изменение справочника должностей."],
          "hr.staffing.manage": ["Управление штатным расписанием", "Изменение штатных нормативов и параметров."],
          "hr.staffing.read": ["Просмотр штатного расписания", "Просмотр штатных нормативов и фактической занятости."],
          "parties.manage": ["Управление общим справочником", "Создание и изменение общих записей о людях и организациях."]
        };
        panel.hidden = false;
        panel.dataset.userId = userId;
        panel.dataset.companyId = companyId;
        panel.innerHTML = `<h3>Дополнительные права · ${escapeHtml(permissionsButton.closest(".user-modal-company")?.querySelector("strong")?.textContent || "Компания")}</h3>
          <p class="page-desc">Включай только те полномочия, которые сотруднику нужны дополнительно к его основной роли. Выключение права не отменяет полномочия, которые уже входят в основную роль.</p>
          ${permissions.length ? permissions.map(permission => {
            const label = permissionLabels[permission.code] || [permission.code, permission.description || "Дополнительное разрешение."];
            return `<label class="user-permission-row"><span><strong>${escapeHtml(label[0])}</strong><small>${escapeHtml(label[1])}${permission.is_sensitive ? " · Доступ к конфиденциальным данным или важным операциям" : ""}</small></span><input type="checkbox" aria-label="${escapeHtml(label[0])}" data-permission-code="${escapeHtml(permission.code)}" ${permission.granted ? "checked" : ""}></label>`;
          }).join("") : '<p class="page-desc">Нет доступных дополнительных разрешений.</p>'}`;
        return;
      }
      const permissionToggle = event.target.closest("[data-permission-code]");
      if (permissionToggle) {
        const panel = document.getElementById("user-modal-permissions");
        const checkbox = permissionToggle;
        const permissionCode = checkbox.dataset.permissionCode;
        const action = checkbox.checked ? "grant" : "revoke";
        checkbox.disabled = true;
        const result = await client.functions.invoke("manage-user-permissions", {
          body: { tenant_id: tenant.id, user_id: panel.dataset.userId, company_id: panel.dataset.companyId, permission_code: permissionCode, action }
        });
        if (result.error || !result.data?.success) {
          checkbox.checked = !checkbox.checked;
          checkbox.disabled = false;
          alert(result.data?.error || "Не удалось изменить дополнительное разрешение.");
          return;
        }
        checkbox.disabled = false;
        return;
      }
      const manageButton = event.target.closest(".manage-user-access");
      if (manageButton) {
        const reason = prompt("Укажите причину изменения доступа:");
        if (!reason || !reason.trim()) return;
        manageButton.disabled = true;
        const { data, error } = await client.functions.invoke("manage-user-access", {
          body: { tenant_id: tenant.id, user_id: manageButton.dataset.userId,
            company_id: manageButton.dataset.companyId || null,
            action: manageButton.dataset.action, reason: reason.trim() }
        });
        if (error || !data?.success) {
          manageButton.disabled = false;
          alert(data?.error || "Не удалось изменить доступ.");
          return;
        }
        alert("Доступ обновлён.");
        await loadUsers();
        return;
      }
      const historyButton = event.target.closest(".show-access-history");
      if (historyButton) {
        historyButton.disabled = true;
        const { data, error } = await client.functions.invoke("manage-user-access", {
          body: { tenant_id: tenant.id, user_id: historyButton.dataset.userId, action: "history" }
        });
        historyButton.disabled = false;
        if (error || !data?.success) {
          alert(data?.error || "Не удалось загрузить историю.");
          return;
        }
        const events = data.events || [];
        const history = document.getElementById("user-modal-history");
        if (history) {
          history.hidden = false;
          history.innerHTML = `<h3>История доступа</h3>${events.length ? events.map(e => `<div class="user-modal-event"><strong>${escapeHtml(new Date(e.event_at).toLocaleString())}</strong><span>${escapeHtml(e.event_type)} · ${e.scope_type === "tenant" ? "вся группа" : "компания"}</span><small>Причина: ${escapeHtml(e.reason || "не указана")}</small></div>`).join("") : '<p class="page-desc">История изменений доступа пуста.</p>'}`;
        }
        return;
      }
      const button = event.target.closest(".assign-access");
      if (!button) return;
      const userId = button.dataset.userId;
      const companyId = document.querySelector(`[data-company-for="${CSS.escape(userId)}"]`)?.value;
      const roleCode = document.querySelector(`[data-role-for="${CSS.escape(userId)}"]`)?.value;
      if (!companyId || !roleCode) return;
      button.disabled = true; button.textContent = "Сохранение…";
      const assignment = await client.functions.invoke("assign-company-access", {
        body: { tenant_id: tenant.id, company_id: companyId, user_id: userId, role_code: roleCode }
      });
      if (assignment.error || !assignment.data?.success) {
        button.disabled = false; button.textContent = "Назначить";
        alert(assignment.data?.error || "Не удалось назначить компанию и роль. Изменения не сохранены.");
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
      const assignment = await client.functions.invoke("assign-company-access", {
        body: { tenant_id: tenant.id, company_id: companyId, user_id: userId, role_code: roleCode }
      });
      if (assignment.error || !assignment.data?.success) {
        button.disabled = false; button.textContent = "Добавить в компанию";
        alert(assignment.data?.error || "Не удалось назначить компанию и роль. Изменения не сохранены.");
        return;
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
    const contentRoot = document.querySelector(".content");
    if (!contentRoot) return;
    const fields = {
      department:{label:"Отделы"},
      position:{label:"Должности"},
      region:{label:"Регионы"},
      city:{label:"Города"},
      department_code:{label:"Коды отделов"},
      project:{label:"Проекты"}
    };
    let rows = [];
    let activeField = "department";
    let editingIndex = -1;
    let busy = false;
    contentRoot.innerHTML = `
      <div class="org-structure-page"><div class="eyebrow">${escapeHtml(tenant.name)}</div>
      <div class="users-heading">
        <div><h1 class="page-title">Оргструктура</h1><p class="page-desc">Шесть вкладок для управления значениями. Excel остаётся единым файлом с шестью колонками.</p></div>
        <div class="org-actions"><button class="primary" id="org-import-toggle">Загрузить Excel</button><button class="logout" id="org-refresh">Обновить</button></div>
      </div>
      <section class="invite-panel org-import-panel" id="org-import-panel" hidden>
        <h2>Загрузка Excel-файла</h2>
        <p class="page-desc">Один файл с колонками: Отдел, Должность, Регион, Город, Код отдела, Проект. Импорт обновит строки из Excel, но сохранит значения, добавленные или изменённые вручную.</p>
        <div class="field"><label for="org-import-file">Excel-файл</label><input id="org-import-file" type="file" accept=".xlsx,.xls"></div>
        <div id="org-import-preview" class="users-result"><p class="page-desc">Выберите Excel-файл.</p></div>
        <div class="org-actions"><button class="primary" id="org-import-commit" disabled>Загрузить файл</button><button class="logout" id="org-import-close">Закрыть</button><span class="message" id="org-import-message"></span></div>
      </section>
      <section class="users-panel org-structure-panel">
        <div class="users-toolbar"><h2>Справочники оргструктуры</h2><span class="badge" id="org-row-count">0 строк</span></div><div class="field" style="max-width:360px;margin:8px 0 12px"><label for="org-staffing-company">Компания для штатных нормативов</label><select id="org-staffing-company"><option value="">Загрузка компаний…</option></select></div>
        <div id="org-tabs" class="org-tabs"></div>
        <div id="org-tab-content" class="users-result org-tab-content"><p class="page-desc">Загрузка данных…</p></div>
      </section></div>`;
    const panel=document.getElementById("org-import-panel");
    const preview=document.getElementById("org-import-preview");
    const commit=document.getElementById("org-import-commit");
    const importMessage=document.getElementById("org-import-message");
    const tabBar=document.getElementById("org-tabs");
    const tabContent=document.getElementById("org-tab-content");
    let importRows=[],fileName="",staffingCompanyId="",staffingItems=[];
    const norm=value=>String(value??"").toLowerCase().replace(/[\\s_().-]+/g," ").trim();
    const aliases={
      department:["відділ","отдел","department"],
      position:["посада","должность","position"],
      region:["регіон","регион","region"],
      city:["місто","город","city"],
      department_code:["код відділу","код отдела","код отдела для турции","department code"],
      project:["проект","название проекта для турции","назва проекту","project"]
    };
    const valuesFor=field=>[...new Set(rows.map(row=>String(row[field]??"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ru"));
    function renderTabs(){
      tabBar.innerHTML=Object.entries(fields).map(([key,meta])=>{
        const count=valuesFor(key).length;
        return '<button type="button" class="'+(activeField===key?'primary':'logout')+'" data-field="'+key+'">'+meta.label+' ('+count+')</button>';
      }).join("");
      tabBar.querySelectorAll("[data-field]").forEach(button=>button.addEventListener("click",()=>{
        activeField=button.dataset.field;editingIndex=-1;renderTabs();renderTabContent();
      }));
    }
    function renderTabContent(){
      const values=valuesFor(activeField);
      const label=fields[activeField].label;
      const staffingFor=value=>staffingItems.find(item=>item.dimension===activeField&&item.value===value);
      const editRow=(value,index)=>{
        const metric=staffingFor(value)||{approved_units:null,actual_units:0,difference:null,has_norm:false};
        const normInput=metric.has_norm?Number(metric.approved_units).toFixed(2):"";
        const difference=metric.has_norm?Number(metric.difference).toFixed(2):"—";
        const normStatus=metric.has_norm?"":"<small class='page-desc' style='display:block;margin-top:4px'>Контроль не настроен — оформление разрешено с предупреждением.</small>";
        return '<tr><td>'+(index+1)+'</td><td>'+escapeHtml(value)+'</td><td><input type="number" min="0" max="100000" step="0.01" style="width:92px;padding:6px" data-norm-value="'+index+'" value="'+normInput+'" placeholder="Не задано">'+normStatus+'</td><td>'+Number(metric.actual_units||0).toFixed(2)+'</td><td>'+difference+'</td><td><button type="button" class="logout" data-save-norm="'+index+'">Сохранить норму</button></td><td><button type="button" class="logout" data-edit-index="'+index+'">Изменить</button></td></tr>';
      };
      const body=values.length?values.map(editRow).join(""):'<tr><td colspan="7" class="page-desc">В этом разделе пока нет значений.</td></tr>';
      tabContent.innerHTML=`
        <div class="users-toolbar"><h3>${label}</h3><span class="page-desc">Уникальных значений: ${values.length}</span></div>
        <form id="org-add-form" class="org-form org-add-form">
          <div class="field"><label for="org-new-value">Добавить значение в раздел «${label}»</label><input id="org-new-value" name="value" maxlength="250" required placeholder="Введите новое значение"></div>
          <div class="org-actions"><button class="primary" type="submit">Добавить</button><span class="message" id="org-edit-message"></span></div>
        </form>
        <div class="table-wrap"><table class="users-table"><thead><tr><th style="width:45px">№</th><th>Значение</th><th>Регламентировано</th><th>Фактически активно</th><th>Разница</th><th>Норма</th><th>Действие</th></tr></thead><tbody>${body}</tbody></table></div>
        <p class="page-desc" style="margin-top:12px">Изменение названия обновит это значение во всех строках Excel-таблицы и в карточках сотрудников, где оно уже выбрано.</p>`;
      document.getElementById("org-add-form").addEventListener("submit",event=>{
        event.preventDefault();void saveValue("add",null,document.getElementById("org-new-value").value);
      });
      tabContent.querySelectorAll("[data-save-norm]").forEach(button=>button.addEventListener("click",async()=>{
        const index=Number(button.dataset.saveNorm),value=values[index],input=tabContent.querySelector('[data-norm-value="'+index+'"]'),amount=Number(input?.value);
        if(!staffingCompanyId){alert("Сначала выберите компанию.");return;}
        if(!input||input.value.trim()===""){alert("Укажите регламентированное количество. Для нулевой нормы введите 0.");return;}
        if(!Number.isFinite(amount)||amount<0||amount>100000||Math.round(amount*100)!==amount*100){alert("Введите норму от 0 до 100000 с точностью до двух знаков.");return;}
        button.disabled=true;button.textContent="Сохранение…";
        try{
          const {data,error}=await client.functions.invoke("org-structure-import",{body:{action:"staffing_norm_set",tenant_id:tenant.id,company_id:staffingCompanyId,dimension:activeField,value,approved_units:amount}});
          if(error||!data?.success)throw new Error(data?.error||error?.message||"Не удалось сохранить норму.");
          await loadStaffingSummary();renderTabContent();
        }catch(error){alert(error.message);}
        finally{button.disabled=false;button.textContent="Сохранить норму";}
      }));
      tabContent.querySelectorAll("[data-edit-index]").forEach(button=>button.addEventListener("click",()=>{
        const index=Number(button.dataset.editIndex),oldValue=values[index];
        const next=window.prompt("Новое название для значения «"+oldValue+"»:",oldValue);
        if(next===null)return;
        void saveValue("rename",oldValue,next);
      }));
    }
    async function saveValue(operation,oldValue,newValue){
      const message=document.getElementById("org-edit-message");
      if(busy)return;
      if(!String(newValue??"").trim()){if(message)message.textContent="Введите значение.";return;}
      busy=true;
      if(message)message.textContent="Сохранение…";
      try{
        const {data,error}=await client.functions.invoke("org-structure-import",{body:{
          action:"manage",tenant_id:tenant.id,field:activeField,operation,old_value:oldValue,new_value:String(newValue).trim()
        }});
        if(error||!data?.success)throw new Error(data?.error||error?.message||"Не удалось сохранить значение.");
        await loadOrgData();
        const target=document.getElementById("org-edit-message");
        if(target)target.textContent=operation==="add"?"Значение добавлено.":"Изменение сохранено. Обновлено карточек сотрудников: "+(data.updated_employments||0)+".";
      }catch(error){if(message)message.textContent=error.message;else alert(error.message);}
      finally{busy=false;}
    }
    function renderImportPreview(){
      const headers=Object.entries(fields).map(([key,meta])=>'<th>'+({department:"Отдел",position:"Должность",region:"Регион",city:"Город",department_code:"Код отдела",project:"Проект"}[key])+'</th>').join("");
      const sample=importRows.slice(0,5).map(row=>'<tr>'+Object.keys(fields).map(key=>'<td>'+escapeHtml(row[key]||"")+'</td>').join("")+'</tr>').join("");
      preview.innerHTML='<p class="page-desc">Строк в Excel: <strong>'+importRows.length+'</strong>. Ниже показаны первые пять строк.</p><div class="table-wrap"><table class="users-table"><thead><tr>'+headers+'</tr></thead><tbody>'+sample+'</tbody></table></div>';
      commit.disabled=importRows.length===0;
    }
    async function loadStaffingSummary(){
      const {data,error}=await client.functions.invoke("org-structure-import",{body:{action:"staffing_summary",tenant_id:tenant.id,company_id:staffingCompanyId||null}});
      if(error||!data?.success)throw new Error(data?.error||error?.message||"Не удалось загрузить штатные показатели.");
      staffingItems=data.items||[];staffingCompanyId=data.company_id||"";
      const selector=document.getElementById("org-staffing-company"),companies=data.companies||[];
      if(selector){selector.innerHTML=companies.length?companies.map(company=>'<option value="'+escapeHtml(company.id)+'">'+escapeHtml(company.name)+'</option>').join(""):'<option value="">Нет активных компаний</option>';selector.value=staffingCompanyId;}
    }
    async function loadOrgData(){
      tabContent.innerHTML='<p class="page-desc">Загрузка данных…</p>';
      const {data,error}=await client.functions.invoke("org-structure-import",{body:{action:"list",tenant_id:tenant.id}});
      if(error||!data?.success){tabContent.innerHTML='<p class="message">'+escapeHtml(data?.error||error?.message||"Не удалось загрузить данные.")+'</p>';return;}
      rows=data.rows||[];
      const selector=document.getElementById("org-staffing-company");
      if(!staffingCompanyId&&selector?.value)staffingCompanyId=selector.value;
      try{await loadStaffingSummary();}catch(error){tabContent.innerHTML='<p class="message">'+escapeHtml(error.message)+'</p>';return;}
      const total=Object.keys(fields).reduce((sum,key)=>sum+valuesFor(key).length,0);
      document.getElementById("org-row-count").textContent=rows.length+" строк · "+total+" значений";
      renderTabs();renderTabContent();
    }
    document.getElementById("org-staffing-company").addEventListener("change",async event=>{
      staffingCompanyId=event.target.value;
      try{await loadStaffingSummary();renderTabContent();}catch(error){tabContent.innerHTML='<p class="message">'+escapeHtml(error.message)+'</p>';}
    });
    document.getElementById("org-import-toggle").addEventListener("click",()=>{panel.hidden=!panel.hidden;});
    document.getElementById("org-import-close").addEventListener("click",()=>{panel.hidden=true;});
    document.getElementById("org-refresh").addEventListener("click",loadOrgData);
    document.getElementById("org-import-file").addEventListener("change",async event=>{
      const file=event.target.files?.[0];importRows=[];fileName=file?.name||"";commit.disabled=true;
      if(!file){preview.innerHTML='<p class="page-desc">Выберите Excel-файл.</p>';return;}
      try{
        if(!window.XLSX)throw new Error("Не подключена библиотека чтения Excel.");
        const workbook=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:false});
        const sheet=workbook.Sheets[workbook.SheetNames[0]];
        if(!sheet)throw new Error("В файле не найден лист с данными.");
        const matrix=XLSX.utils.sheet_to_json(sheet,{header:1,defval:"",raw:false});
        let header=-1,map={};
        for(let i=0;i<Math.min(matrix.length,20);i++){
          const cells=matrix[i].map(norm),candidate={};
          Object.entries(aliases).forEach(([key,names])=>{const index=cells.findIndex(value=>names.includes(value));if(index>=0)candidate[key]=index;});
          if(Object.keys(fields).every(key=>candidate[key]!==undefined)){header=i;map=candidate;break;}
        }
        if(header<0)throw new Error("Не найдены все шесть заголовков: Отдел, Должность, Регион, Город, Код отдела, Проект.");
        importRows=matrix.slice(header+1).map(cells=>Object.fromEntries(Object.keys(fields).map(key=>[key,String(cells[map[key]]??"").trim()]))).filter(row=>Object.values(row).some(Boolean));
        if(!importRows.length)throw new Error("В файле нет строк с данными.");
        renderImportPreview();importMessage.textContent="Файл прочитан. Проверьте данные перед загрузкой.";
      }catch(error){preview.innerHTML='<p class="message">'+escapeHtml(error.message)+'</p>';importMessage.textContent="";}
    });
    commit.addEventListener("click",async()=>{
      if(!importRows.length)return;
      commit.disabled=true;commit.textContent="Загрузка…";importMessage.textContent="";
      try{
        const {data,error}=await client.functions.invoke("org-structure-import",{body:{tenant_id:tenant.id,file_name:fileName,rows:importRows}});
        if(error||!data?.success)throw new Error(data?.error||error?.message||"Импорт не выполнен.");
        importMessage.textContent="Excel загружен. Импортировано строк: "+data.stored_rows+". Ручные значения сохранены.";
        panel.hidden=true;await loadOrgData();
      }catch(error){importMessage.textContent=error.message;}
      finally{commit.textContent="Загрузить файл";commit.disabled=!importRows.length;}
    });
    await loadOrgData();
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
        <div class="org-actions"><button class="logout" id="hr-candidates">Заявки кандидатов</button><button class="primary" id="hr-add">Добавить сотрудника</button><button class="logout" id="hr-refresh">Обновить</button></div>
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
          <h3>Данные из справочников</h3><p class="page-desc">После создания карточки выберите отдел, должность, код отдела, проект, регион и город в разделе трудоустройства карточки сотрудника.</p>
          <h3>Приказ о приёме</h3>
          <div class="field"><label for="hr-hiring-order-number">Номер приказа</label><input id="hr-hiring-order-number" value="" readonly placeholder="Присваивается автоматически после сохранения"></div>
          <div class="field"><label for="hr-hiring-order-date">Дата приказа</label><input id="hr-hiring-order-date" name="hiring_order_date" type="date"></div>
          <h3>Трудовой договор</h3>
          <div class="field"><label for="hr-contract-number">Номер договора</label><input id="hr-contract-number" value="" readonly placeholder="Присваивается автоматически после сохранения"></div>
          <div class="field"><label for="hr-contract-date">Дата договора</label><input id="hr-contract-date" name="employment_contract_date" type="date"></div>
          <div class="field"><label for="hr-contract-end-date">Договор действует до</label><input id="hr-contract-end-date" name="employment_contract_end_date" type="date"></div>
          <div class="field"><label for="hr-work-schedule">График работы</label><input id="hr-work-schedule" name="work_schedule" maxlength="300" placeholder="Например: Пн–Пт, 09:00–18:00"></div>
          <p class="page-desc">Табельный номер, номер приказа (например, 15-к) и номер трудового договора (например, 15-ТД) система присваивает автоматически после сохранения. Номера не вводятся вручную и не переиспользуются.</p>
          <div class="org-actions"><button class="primary" type="submit" id="hr-save">Сохранить сотрудника</button><button class="logout" type="button" id="hr-cancel">Отмена</button></div>
          <div class="message" id="hr-form-message"></div>
        </form>
      </section>
      <section class="users-panel">
        <div class="users-toolbar"><h2>Сотрудники</h2><div class="org-actions"><span class="page-desc" id="hr-count"></span><button type="button" class="logout" id="hr-export-all">Выгрузить список Excel</button></div></div>
        <div id="hr-result" class="users-result"><p class="page-desc">Загрузка…</p></div>
      </section>
      <div class="notice">Кадровые данные загружаются через защищённую серверную функцию. Персональные и паспортные сведения не выводятся в общий список сотрудников.</div>`;
    document.getElementById("hr-candidates").addEventListener("click",()=>renderHrCandidatesPage(user,context));
    let employeesForExport = [];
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
          <thead><tr><th>Сотрудник</th><th>Табельный номер</th><th>Компания</th><th>Должность</th><th>Статус</th><th>Карточка</th></tr></thead>
          <tbody>${employees.map(item => {
            const fullName = [item.family_name, item.given_name, item.middle_name].filter(Boolean).join(" ") || item.display_name || "Без имени";
            const employments = item.employments || [];
            const companies = [...new Set(employments.map(e => e.company_name).filter(Boolean))].join(", ") || "Не назначена";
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
    async function openEmployeeCard(employeeId, options = {}) {
      const silentRefresh = options.silent === true;
      const previousPageScrollY = window.scrollY;
      const previousPanelScrollTop = cardPanel.scrollTop;
      cardPanel.hidden = false;
      if (!silentRefresh) {
        cardPanel.innerHTML = '<p class="page-desc">Загрузка карточки сотрудника…</p>';
        cardPanel.scrollIntoView({behavior:"smooth",block:"start"});
      }
      const {data,error}=await client.functions.invoke("hr-employee-card",{
        body:{action:"get",tenant_id:tenant.id,employee_id:employeeId}
      });
      if(error || !data?.success) {
        cardPanel.innerHTML=`<h2>Карточка сотрудника</h2><p class="message">${escapeHtml(data?.error || "Нет доступа к карточке или не удалось загрузить данные.")}</p><button type="button" class="logout" id="hr-card-close">Закрыть</button>`;
        document.getElementById("hr-card-close").addEventListener("click",()=>{cardPanel.hidden=true;});
        return;
      }
      const employee=data.employee, person=employee.person||{};
      const employeeDocuments=Array.isArray(employee.documents)?employee.documents:[];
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
      const departments = employmentOptions.departments || [];
      const positions = employmentOptions.positions || [];
      const regions = employmentOptions.regions || [];
      const cities = employmentOptions.cities || [];
      const departmentCodes = employmentOptions.department_codes || [];
      const projects = employmentOptions.projects || [];
      const catalogOptions = (items, selectedId, labelKey="name") =>
        '<option value="">Не выбрано</option>' + items.map(item =>
          `<option value="${escapeHtml(item.id)}" ${selectedId === item.id ? "selected" : ""}>${escapeHtml(item[labelKey])}</option>`
        ).join("");
      const employmentForms = (employee.employments || []).map(e => {
        const companyOptions = (tenant.companies || []).map(c => `<option value="${escapeHtml(c.id)}" ${e.company_id === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("");
        const departmentSelect = catalogOptions(departments,e.department_id);
        const positionSelect = catalogOptions(positions.filter(item=>!item.company_id||item.company_id===e.company_id),e.position_id);
        const regionSelect = catalogOptions(regions,e.region_id);
        const citySelect = catalogOptions(cities,e.city_id);
        const departmentCodeSelect = catalogOptions(departmentCodes,e.department_code_id,"value");
        const projectSelect = catalogOptions(projects,e.project_id);
        const typeOptions = [["primary","Основное место работы"],["secondary","Совместительство"],["temporary","Временная работа"],["contract","Договор"]].map(([v,l]) => `<option value="${v}" ${e.employment_type === v ? "selected" : ""}>${l}</option>`).join("");
        const statusOptions = [["planned","Запланировано"],["active","Активно"],["suspended","Приостановлено"],["ended","Завершено"]].map(([v,l]) => `<option value="${v}" ${e.status === v ? "selected" : ""}>${l}</option>`).join("");
        const currencyOptions = ["UAH","USD","EUR"].map(v => `<option value="${v}" ${(e.salary_currency || "UAH") === v ? "selected" : ""}>${v}</option>`).join("");
        const linkedEmploymentDocuments = employeeDocuments.filter(doc => doc.employment_id === e.id);
        const contractDocumentsHtml = linkedEmploymentDocuments.length
          ? `<div class="hr-contract-documents">${linkedEmploymentDocuments.map(doc => `
              <article class="hr-contract-document">
                <div class="hr-contract-document-title">${escapeHtml(doc.document_type_name || doc.title || "Документ")}</div>
                <div class="hr-contract-document-grid">
                  <div><span>Номер документа</span><strong>${escapeHtml(doc.document_number || "—")}</strong></div>
                  <div><span>Дата документа</span><strong>${escapeHtml(doc.issue_date || "—")}</strong></div>
                  <div><span>Действует с</span><strong>${escapeHtml(doc.effective_date || "—")}</strong></div>
                  <div><span>Действует до</span><strong>${escapeHtml(doc.expiry_date || "—")}</strong></div>
                </div>
                <div class="org-actions" style="margin-top:10px">
                  <button type="button" class="logout" data-hr-contract-preview="${escapeHtml(doc.id)}">Просмотреть для печати</button>
                  <button type="button" class="logout" data-hr-contract-download="${escapeHtml(doc.id)}">Скачать Word</button>
                  <button type="button" class="logout" data-hr-contract-signed-download="${escapeHtml(doc.id)}">Скачать подписанный скан</button>
                  <label class="logout" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">Прикрепить подписанный скан<input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" data-hr-contract-signed="${escapeHtml(doc.id)}" style="max-width:210px"></label>
                </div>
                <div class="message" data-hr-contract-file-status="${escapeHtml(doc.id)}" role="status"></div>
              </article>`).join("")}</div>`
          : `<div class="hr-contract-empty"><p>${e.employment_contract_number || e.employment_contract_date || e.employment_contract_end_date ? "Сведения из прежней кадровой записи (документ ещё не связан с реестром):" : "Договор пока не привязан к этому трудоустройству. Создайте его в разделе «Документы», выбрав сотрудника и это трудоустройство."}</p>
            <div class="hr-contract-legacy-grid">
              ${e.employment_contract_number ? `<div><span>Номер договора</span><strong>${escapeHtml(e.employment_contract_number)}</strong></div>` : ""}
              ${e.employment_contract_date ? `<div><span>Дата договора</span><strong>${escapeHtml(e.employment_contract_date)}</strong></div>` : ""}
              ${e.employment_contract_end_date ? `<div><span>Договор действует до</span><strong>${escapeHtml(e.employment_contract_end_date)}</strong></div>` : ""}
            </div></div>`;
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
              <h4>Данные из справочников Excel</h4>
              <div class="field"><label>Отдел</label><select name="department_id">${departmentSelect}</select></div>
              <div class="field"><label>Должность</label><select name="position_id">${positionSelect}</select></div>
              <div class="field"><label>Код отдела</label><select name="department_code_id">${departmentCodeSelect}</select></div>
              <div class="field"><label>Проект</label><select name="project_id">${projectSelect}</select></div>
              <div class="field"><label>Регион</label><select name="region_id">${regionSelect}</select></div>
              <div class="field"><label>Город</label><select name="city_id">${citySelect}</select></div>
              <div class="field"><label>Тип занятости</label><select name="employment_type">${typeOptions}</select></div>
              <div class="field"><label>Статус</label><select name="status">${statusOptions}</select></div>
              <div class="field"><label>Дата начала работы</label><input name="start_date" type="date" value="${escapeHtml(e.start_date || "")}" required></div>
              <div class="field"><label>Дата окончания работы</label><input name="end_date" type="date" value="${escapeHtml(e.end_date || "")}"></div>
              <h4>Приказ о приёме</h4>
              <div class="field"><label>Номер приказа</label><input value="${escapeHtml(e.hiring_order_number || "")}" readonly></div>
              <div class="field"><label>Дата приказа</label><input name="hiring_order_date" type="date" value="${escapeHtml(e.hiring_order_date || "")}"></div>
              <h4>Договоры и документы по этому трудоустройству</h4>
              ${contractDocumentsHtml}
              <div class="org-actions" style="margin:10px 0"><button type="button" class="primary hr-generate-contract" data-employment-id="${escapeHtml(e.id)}">Сформировать трудовой договор</button><span class="message hr-contract-message" role="status"></span></div>
              <div class="hr-contract-editor" data-contract-editor="${escapeHtml(e.id)}" hidden></div>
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
      const employmentFieldLabels = {company_id:"Компания",department_id:"Отдел",position_id:"Должность",department_code_id:"Код отдела",project_id:"Проект",region_id:"Регион",city_id:"Город",employment_type:"Тип занятости",status:"Статус",start_date:"Дата начала",end_date:"Дата окончания",hiring_order_number:"Номер приказа",hiring_order_date:"Дата приказа",employment_contract_number:"Номер договора",employment_contract_date:"Дата договора",employment_contract_end_date:"Срок договора",work_schedule:"График работы",salary_amount:"Оклад",salary_currency:"Валюта"};
      const employmentEventLabels = {hired:"Приём",transferred:"Перевод",position_changed:"Изменение должности",status_changed:"Изменение статуса",terminated:"Увольнение",data_corrected:"Корректировка данных"};
      const employmentHistoryHtml = (employee.employment_history || []).map(ev => {
        const changed = Object.keys(ev.new_values || {}).filter(k => !["organizational_unit_id","staffing_position_id","staffing_fraction"].includes(k)).map(k => employmentFieldLabels[k] || k).join(", ");
        return `<tr><td>${escapeHtml(ev.effective_date || "—")}</td><td>${escapeHtml(employmentEventLabels[ev.event_type] || ev.event_type)}</td><td>${escapeHtml(changed || "Изменения")}</td><td>${escapeHtml(ev.reason || "—")}</td></tr>`;
      }).join("") || '<tr><td colspan="4">История трудоустройства пока пуста.</td></tr>';
      const historyHtml=(employee.personal_history||[]).map(ev=>{
        const changed=Object.keys(ev.new_values||{}).map(k=>fieldLabel[k]||k).join(", ");
        return `<tr><td>${escapeHtml(new Date(ev.created_at).toLocaleString("ru-RU"))}</td><td>${escapeHtml(changed||"Изменения")}</td><td>${escapeHtml(ev.reason||"—")}</td></tr>`;
      }).join("")||'<tr><td colspan="3">Изменений пока нет.</td></tr>';
      cardPanel.innerHTML=`
        <div class="hr-card-header">
          <div class="hr-card-identity"><div class="hr-card-avatar">${escapeHtml(([person.family_name,person.given_name].filter(Boolean).map(x=>x[0]).join("")||"С").toUpperCase())}</div><div><h2>${escapeHtml([person.family_name,person.given_name,person.middle_name].filter(Boolean).join(" ")||"Карточка сотрудника")}</h2><p class="page-desc">Табельный № ${escapeHtml(employee.employee_number||"—")} · ${(employee.employments||[]).length} трудоустройств</p></div></div>
          <div class="hr-card-actions"><button type="button" class="logout" id="hr-export-card">Скачать Excel</button><button type="button" class="logout" id="hr-card-close">Закрыть</button></div>
        </div>
        <nav class="hr-card-tabs" aria-label="Разделы карточки сотрудника">
          <button type="button" class="active" data-hr-tab="personal">Личные данные</button>
          <button type="button" data-hr-tab="employment">Трудоустройства <span>${(employee.employments||[]).length}</span></button>
          <button type="button" data-hr-tab="documents">Документы <span>${employeeDocuments.length}</span></button>
          <button type="button" data-hr-tab="history">История</button>
          <button type="button" data-hr-tab="military">Воинский учёт</button>
        </nav>
        <section class="hr-card-tab-panel active" data-hr-panel="personal">
          <form id="hr-card-form" class="org-form hr-personal-form">
            <h3>Личные сведения</h3>${inputHtml}
            <h3>Кадровые примечания</h3><div class="field"><label for="hr-card-notes">Примечания</label><textarea id="hr-card-notes" name="notes" rows="3">${escapeHtml(employee.notes||"")}</textarea></div>
            <div class="field"><label for="hr-card-reason">Причина изменения</label><input id="hr-card-reason" name="reason" maxlength="500" placeholder="Например: исправление по заявлению сотрудника"></div>
            <div class="org-actions"><button class="primary" type="submit" id="hr-card-save">Сохранить изменения</button></div>
            <div class="message" id="hr-card-message"></div>
          </form>
        </section>
        <section class="hr-card-tab-panel" data-hr-panel="employment">
          <div class="hr-card-section-heading"><div><h3>Трудоустройства</h3><p class="page-desc">Условия работы и документы по каждой компании хранятся отдельно.</p></div></div>
          ${employmentForms}
        </section>
        <section class="hr-card-tab-panel" data-hr-panel="documents">
          <div class="hr-card-section-heading"><div><h3>Документы сотрудника</h3><p class="page-desc">Личные документы, заявления, приказы и договоры из единого реестра.</p></div><button type="button" class="logout" id="hr-open-documents">Открыть реестр</button></div>
          ${employee.documents_unavailable ? '<div class="hr-contract-empty"><p>Список документов недоступен: у вашей учётной записи нет права просмотра кадровых документов в реестре.</p></div>' : employeeDocuments.length ? `<div class="hr-employee-documents">${employeeDocuments.map(doc=>`
            <article class="hr-employee-document">
              <div class="hr-employee-document-main"><strong>${escapeHtml(doc.title||doc.document_type_name||"Документ")}</strong><small>${escapeHtml(doc.document_type_name||"Кадровый документ")} · ${escapeHtml(doc.document_number||"Номер не присвоен")}</small></div>
              <div class="hr-employee-document-meta"><span>Дата: ${escapeHtml(doc.issue_date||"—")}</span><span>Статус: ${escapeHtml(({draft:"Черновик",in_review:"На согласовании",approved:"Утверждён",signed:"Подписан",active:"Действует",rejected:"Отклонён",expired:"Истёк",archived:"В архиве",void:"Аннулирован"})[doc.status]||doc.status||"—")}</span><span>${escapeHtml((employee.employments||[]).find(em=>em.id===doc.employment_id)?.company_name||"Группа компаний")}</span></div>
            </article>`).join("")}</div>` : '<div class="hr-contract-empty"><p>Документы пока не зарегистрированы. Добавляйте заявления, приказы и договоры через единый реестр.</p></div>'}
        </section>
        <section class="hr-card-tab-panel" data-hr-panel="history">
          <h3>История трудоустройства</h3><div class="table-wrap"><table class="users-table"><thead><tr><th>Действует с</th><th>Событие</th><th>Изменённые поля</th><th>Причина</th></tr></thead><tbody>${employmentHistoryHtml}</tbody></table></div>
          <h3 class="hr-history-subtitle">Изменения личных данных</h3><div class="table-wrap"><table class="users-table"><thead><tr><th>Дата</th><th>Какие поля изменены</th><th>Причина</th></tr></thead><tbody>${historyHtml}</tbody></table></div>
          <p class="page-desc hr-history-note">История хранит события и изменения, а не только текущее состояние карточки.</p>
        </section>
        <section class="hr-card-tab-panel" data-hr-panel="military"><div class="hr-card-section-heading"><div><h3>Воинский учёт</h3><p class="page-desc">Доступен только при наличии отдельного разрешения.</p></div></div></section>`;
      cardPanel.querySelector('[data-hr-panel="military"]').insertAdjacentHTML("beforeend", militaryHtml);
      const contractFieldLabels = {
        "company.name":"Название компании","company.city":"Город компании",
        "company.representative_name":"Представитель компании","company.authority_document":"Документ полномочий",
        "employee.full_name":"ФИО сотрудника","employment.contract_date":"Дата договора",
        "employment.position":"Должность","employment.department":"Подразделение",
        "employment.workplace":"Место работы","employment.start_date":"Дата начала работы",
        "employment.salary":"Оплата труда","employment.work_schedule":"График работы",
        "employment.end_date":"Дата окончания договора"
      };
      const contractDate = value => value ? String(value).slice(0,10) : "";
      const contractBaseValues = employment => ({
        "company.name": employment.company_name || "",
        "company.city": "",
        "company.representative_name": "",
        "company.authority_document": "",
        "employee.full_name": [person.family_name,person.given_name,person.middle_name].filter(Boolean).join(" "),
        "employment.contract_date": contractDate(employment.employment_contract_date) || new Date().toISOString().slice(0,10),
        "employment.position": employment.position_name || "",
        "employment.department": employment.department_name || "",
        "employment.workplace": [employment.city_name,employment.region_name].filter(Boolean).join(", "),
        "employment.start_date": contractDate(employment.start_date),
        "employment.salary": employment.salary_amount == null ? "" : String(employment.salary_amount) + " " + (employment.salary_currency || "UAH"),
        "employment.work_schedule": employment.work_schedule || "",
        "employment.end_date": contractDate(employment.employment_contract_end_date || employment.end_date)
      });
      const renderContractPreview = (target, templateText, fields) => {
        const values = {};
        target.querySelectorAll("[data-contract-value]").forEach(input => values[input.dataset.contractValue] = input.value.trim());
        const preview = templateText.replace(/{{\s*([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*)\s*}}/g, (_,key) =>
          values[key] ? values[key] : "[НЕ ЗАПОЛНЕНО: " + key + "]"
        );
        const previewNode = target.querySelector("[data-contract-preview]");
        if (previewNode) previewNode.textContent = preview;
        const missing = fields.map(field => field.field_code).filter(key => !values[key]);
        const missingNode = target.querySelector("[data-contract-missing]");
        if (missingNode) missingNode.textContent = missing.length
          ? "Не заполнено: " + missing.map(key => contractFieldLabels[key] || key).join("; ")
          : "Все переменные заполнены. Проверьте текст перед формированием Word.";
        const submit = target.querySelector("[data-contract-submit]");
        if (submit) submit.disabled = missing.length > 0;
      };
      async function openContractTemplatePicker(employmentId, button) {
        const employment = (employee.employments || []).find(item => item.id === employmentId);
        const panel = cardPanel.querySelector('[data-contract-editor="' + employmentId + '"]');
        const message = button.closest(".invite-panel")?.querySelector(".hr-contract-message");
        if (!employment || !panel) return;
        button.disabled = true; button.textContent = "Загружаем шаблоны…";
        if (message) message.textContent = "";
        panel.hidden = false; panel.innerHTML = '<p class="page-desc">Поиск утверждённых шаблонов трудового договора…</p>';
        try {
          const listed = await client.functions.invoke("document-templates-api", { body:{tenant_id:tenant.id,action:"list"} });
          if (listed.error || !listed.data?.success) throw new Error(listed.data?.error || listed.error?.message || "Не удалось загрузить библиотеку шаблонов.");
          const templates = (listed.data.templates || []).filter(item =>
            item.status === "active" && item.document_type_code === "employment_contract" && item.active_version?.id
          );
          if (!templates.length) throw new Error("Нет утверждённого активного шаблона типа «Трудовой договор».");
          panel.innerHTML = '<h4>Выбор шаблона</h4><p class="page-desc">Будет использована только утверждённая активная версия.</p>' +
            '<div class="docs-form" data-contract-picker><div class="field"><label>Шаблон</label><select data-contract-template required>' +
            templates.map(item => '<option value="' + escapeHtml(item.id) + '">' + escapeHtml(item.name) + ' · версия ' + escapeHtml(item.active_version.version_number) + '</option>').join("") +
            '</select></div><div class="org-actions"><button class="primary" type="button" data-contract-continue>Продолжить</button><button class="logout" type="button" data-contract-cancel>Отмена</button></div><div class="message" data-contract-picker-message></div></div>';
          const pickerCancel=panel.querySelector("[data-contract-cancel]");
          const pickerForm=panel.querySelector("[data-contract-picker]");
          const pickerContinue=panel.querySelector("[data-contract-continue]");
          const pickerSelect=panel.querySelector("[data-contract-template]");
          if(!pickerCancel||!pickerForm||!pickerContinue||!pickerSelect) throw new Error("Не удалось создать элементы выбора шаблона.");
          pickerCancel.addEventListener("click",()=>{panel.hidden=true;});
          pickerContinue.addEventListener("click",async event=>{
            const picker=pickerForm, go=pickerContinue, status=picker.querySelector("[data-contract-picker-message]");
            const selected=templates.find(item=>item.id===pickerSelect.value);
            if(!selected)return;
            go.disabled=true;go.textContent="Открываем…";status.textContent="";
            try { await openContractTemplateEditor(employment,selected,panel,message); }
            catch(error){status.textContent=error.message||"Не удалось открыть шаблон.";go.disabled=false;go.textContent="Продолжить";}
          });
        } catch(error) {
          panel.innerHTML='<p class="message">'+escapeHtml(error.message||"Не удалось загрузить шаблоны.")+'</p>';
          if(message)message.textContent=error.message||"Не удалось загрузить шаблоны.";
        } finally { button.disabled=false;button.textContent="Сформировать трудовой договор"; }
      }
      async function openContractTemplateEditor(employment, template, panel, message) {
        const detail=await client.functions.invoke("document-templates-api",{body:{tenant_id:tenant.id,action:"get",template_id:template.id}});
        if(detail.error||!detail.data?.success)throw new Error(detail.data?.error||detail.error?.message||"Не удалось прочитать версию шаблона.");
        const versions=detail.data.versions||[];
        const version=versions.find(item=>item.status==="active");
        if(!version)throw new Error("У шаблона нет активной утверждённой версии.");
        const fields=version.fields||[];
        if(!fields.length)throw new Error("В активной версии шаблона не настроены переменные.");
        const inspected=await client.functions.invoke("document-template-render",{body:{
          action:"preview",tenant_id:tenant.id,template_id:template.id,version_id:version.id,values:{}
        }});
        if(inspected.error||!inspected.data?.success||typeof inspected.data.template_text!=="string")
          throw new Error(inspected.data?.error||inspected.error?.message||"Не удалось прочитать текст шаблона.");
        const templateText=inspected.data.template_text;
        const base=contractBaseValues(employment);
        const fieldsHtml=fields.map(field=>{
          const key=field.field_code;
          const value=base[key] ?? "";
          const label=contractFieldLabels[key]||field.label||key;
          const type=/date/i.test(key)?"date":"text";
          return '<div class="field"><label>'+escapeHtml(label)+' <small>('+escapeHtml(key)+')</small></label><input data-contract-value="'+escapeHtml(key)+'" type="'+type+'" value="'+escapeHtml(value)+'" '+(field.is_required?'required':'')+'></div>';
        }).join("");
        panel.innerHTML='<div class="users-toolbar"><div><h4>Предпросмотр трудового договора</h4><p class="page-desc">'+escapeHtml(template.name)+' · версия '+escapeHtml(version.version_number)+' · '+escapeHtml(employment.company_name||"Компания")+'</p></div><button type="button" class="logout" data-contract-cancel>Закрыть</button></div>'+
          '<p class="page-desc">Проверьте и заполните все значения. Данные берутся из сохранённой карточки трудоустройства; отсутствующие сведения нужно внести вручную.</p>'+
          '<div class="docs-form" data-contract-form><div class="docs-form-grid">'+fieldsHtml+'</div>'+
          '<div class="message" data-contract-missing></div><div class="field"><label>Текст документа (предпросмотр)</label><pre data-contract-preview style="white-space:pre-wrap;max-height:520px;overflow:auto;padding:14px;border:1px solid var(--line,#ddd);border-radius:10px;background:var(--surface,#fff);font:13px/1.5 inherit"></pre></div>'+
          '<div class="org-actions"><button class="primary" type="button" data-contract-submit>Сформировать Word и сохранить в карточке</button><span class="message" data-contract-status role="status"></span></div></div>';
        const editorCancel=panel.querySelector("[data-contract-cancel]");
        const form=panel.querySelector("[data-contract-form]");
        if(!editorCancel||!form) throw new Error("Не удалось создать редактор договора: отсутствует элемент интерфейса.");
        editorCancel.addEventListener("click",()=>{panel.hidden=true;});
        form.querySelectorAll("[data-contract-value]").forEach(input=>input.addEventListener("input",()=>renderContractPreview(panel,templateText,fields)));
        renderContractPreview(panel,templateText,fields);
        const contractSubmit=form.querySelector("[data-contract-submit]");
        if(!contractSubmit) throw new Error("Не найдена кнопка формирования Word.");
        contractSubmit.addEventListener("click",async event=>{
          const submit=contractSubmit,status=form.querySelector("[data-contract-status]");
          const values={};form.querySelectorAll("[data-contract-value]").forEach(input=>values[input.dataset.contractValue]=input.value.trim());
          const missing=fields.map(field=>field.field_code).filter(key=>!values[key]);
          if(missing.length){status.textContent="Заполните все переменные перед созданием документа.";return;}
          submit.disabled=true;submit.textContent="Формируем Word…";status.textContent="";
          let createdDocumentId=null;
          try{
            const rendered=await client.functions.invoke("document-template-render",{body:{
              action:"render",tenant_id:tenant.id,template_id:template.id,version_id:version.id,values
            }});
            if(rendered.error||!rendered.data?.success||!rendered.data?.file_base64)
              throw new Error(rendered.data?.error||rendered.error?.message||"Не удалось сформировать Word-файл.");
            const binary=atob(rendered.data.file_base64),bytes=new Uint8Array(binary.length);
            for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
            const fileName=rendered.data.file_name||"employment_contract.docx";
            const mime="application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            const file=new File([new Blob([bytes],{type:mime})],fileName,{type:mime});
            const contractDate=values["employment.contract_date"]||new Date().toISOString().slice(0,10);
            const startDate=values["employment.start_date"]||null;
            const endDate=values["employment.end_date"]||null;
            const created=await client.functions.invoke("documents-api",{body:{
              action:"create",tenant_id:tenant.id,company_id:employment.company_id,
              employee_id:employeeId,employment_id:employment.id,type_code:"employment_contract",
              title:"Трудовой договор — "+(values["employee.full_name"]||"сотрудник"),
              issue_date:contractDate,effective_date:startDate,expiry_date:endDate,
              metadata:{template_id:template.id,template_version_id:version.id,template_code:template.code,template_name:template.name,variables:values,generated_from_template:true}
            }});
            if(created.error||!created.data?.success||!created.data?.document_id)
              throw new Error(created.data?.error||created.error?.message||"Не удалось создать запись документа.");
            createdDocumentId=created.data.document_id;
            const prepared=await client.functions.invoke("documents-api",{body:{
              action:"prepare_upload",tenant_id:tenant.id,company_id:employment.company_id,
              employee_id:employeeId,employment_id:employment.id,document_id:createdDocumentId,
              file_name:file.name,mime_type:mime,size_bytes:file.size
            }});
            if(prepared.error||!prepared.data?.success)throw new Error(prepared.data?.error||prepared.error?.message||"Не удалось подготовить загрузку файла.");
            const uploaded=await client.storage.from(prepared.data.bucket).uploadToSignedUrl(prepared.data.path,prepared.data.token,file,{contentType:mime});
            if(uploaded.error)throw new Error(uploaded.error.message||"Не удалось загрузить Word-файл.");
            const finalized=await client.functions.invoke("documents-api",{body:{
              action:"finalize_upload",tenant_id:tenant.id,company_id:employment.company_id,
              employee_id:employeeId,employment_id:employment.id,document_id:createdDocumentId,
              storage_path:prepared.data.path,file_name:file.name,mime_type:mime,change_note:"Сформирован из утверждённого шаблона "+template.code
            }});
            if(finalized.error||!finalized.data?.success)throw new Error(finalized.data?.error||finalized.error?.message||"Файл загружен, но не зарегистрирован в реестре документов.");
            status.textContent="Готово. Документ № "+(created.data.document_number||"присвоен")+
              " сохранён в реестре и связан с выбранным сотрудником и трудоустройством. Откройте вкладку «Документы» карточки сотрудника.";
            submit.textContent="Документ сохранён";
            submit.disabled=true;
            if(message)message.textContent="Трудовой договор № "+(created.data.document_number||"")+
              " сформирован и сохранён. Обновите карточку, чтобы увидеть его в списке документов.";
            const tabs=cardPanel.querySelectorAll("[data-hr-tab]");
            tabs.forEach(tab=>tab.classList.toggle("active",tab.dataset.hrTab==="documents"));
            cardPanel.querySelectorAll("[data-hr-panel]").forEach(item=>item.classList.toggle("active",item.dataset.hrPanel==="documents"));
          }catch(error){
            status.textContent=(error.message||"Не удалось сформировать договор.")+
              (createdDocumentId?" Запись документа создана (ID: "+createdDocumentId+"), но файл мог не сохраниться; проверьте реестр документов.":"");
            submit.disabled=false;submit.textContent="Повторить формирование";
          }
        });
      }

      async function getContractDocument(documentId) {
        const result=await client.functions.invoke("documents-api",{body:{action:"get",tenant_id:tenant.id,document_id:documentId}});
        if(result.error||!result.data?.success||!result.data?.document) throw new Error(result.data?.error||result.error?.message||"Не удалось открыть запись договора.");
        return result.data.document;
      }
      async function downloadContractVersion(documentId, versionId, fileName) {
        const result=await client.functions.invoke("documents-api",{body:{action:"download",tenant_id:tenant.id,document_id:documentId,version_id:versionId}});
        if(result.error||!result.data?.success||!result.data?.signed_url) throw new Error(result.data?.error||result.error?.message||"Не удалось подготовить файл для скачивания.");
        const link=document.createElement("a");link.href=result.data.signed_url;link.target="_blank";link.rel="noopener";link.download=fileName||result.data.file_name||"";
        document.body.appendChild(link);link.click();link.remove();
      }
      cardPanel.querySelectorAll("[data-hr-contract-preview]").forEach(button=>button.addEventListener("click",async()=>{
        const popup=window.open("about:blank","_blank");
        if(!popup){alert("Разрешите всплывающие окна для просмотра договора.");return;}
        popup.document.write("<p style='font:16px Arial;padding:24px'>Подготавливаем предпросмотр договора…</p>");
        button.disabled=true;
        try{
          const d=await getContractDocument(button.dataset.hrContractPreview);
          const meta=d.metadata||{},templateId=meta.template_id,versionId=meta.template_version_id,values=meta.variables||{};
          if(!templateId||!versionId||!Object.keys(values).length) throw new Error("У документа нет сохранённых данных шаблона для предпросмотра. Скачайте исходный Word-файл.");
          const rendered=await client.functions.invoke("document-template-render",{body:{action:"preview",tenant_id:tenant.id,template_id:templateId,version_id:versionId,values}});
          if(rendered.error||!rendered.data?.success||typeof rendered.data.template_text!=="string") throw new Error(rendered.data?.error||rendered.error?.message||"Не удалось подготовить предпросмотр.");
          const text=rendered.data.template_text.replace(/{{\s*([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*)\s*}}/g,(_,key)=>values[key]||"[НЕ ЗАПОЛНЕНО]");
          const safeText=escapeHtml(text);
          popup.document.open();
          popup.document.write("<!doctype html><html lang='ru'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>"+escapeHtml(d.title||"Трудовой договор")+"</title><style>@page{size:A4;margin:22mm 20mm}body{font:12pt/1.55 'Times New Roman',serif;color:#111;background:#fff;margin:0}.toolbar{position:sticky;top:0;background:#f3f4f6;padding:12px 20px;text-align:right;font:14px Arial,sans-serif;border-bottom:1px solid #ddd}.toolbar button{padding:9px 16px;margin-left:8px;cursor:pointer}.paper{max-width:800px;margin:28px auto;padding:24px 36px;white-space:pre-wrap;overflow-wrap:anywhere}@media print{.toolbar{display:none}.paper{margin:0;padding:0;max-width:none}}</style></head><body><div class='toolbar'><strong>Предпросмотр для проверки · "+escapeHtml(d.document_number||"без номера")+"</strong><button onclick='window.print()'>Печать</button><button onclick='window.close()'>Закрыть</button></div><main class='paper'>"+safeText+"</main></body></html>");
          popup.document.close();
        }catch(error){popup.document.body.innerHTML="<p style='font:16px Arial;padding:24px;color:#a00'>"+escapeHtml(error.message||"Ошибка предпросмотра")+"</p>";}
        finally{button.disabled=false;}
      }));
      cardPanel.querySelectorAll("[data-hr-contract-download]").forEach(button=>button.addEventListener("click",async()=>{
        button.disabled=true;
        try{
          const d=await getContractDocument(button.dataset.hrContractDownload),versions=d.versions||[];
          if(!versions.length) throw new Error("В реестре нет загруженного файла договора.");
          const wordVersion=versions.filter(v=>/\\.docx?$/i.test(v.file_name||"")).sort((a,b)=>Number(b.version_number)-Number(a.version_number))[0];
          if(!wordVersion) throw new Error("Исходный Word-файл не найден среди версий договора.");
          await downloadContractVersion(d.id,wordVersion.id,wordVersion.file_name);
        }catch(error){alert(error.message||"Не удалось скачать Word-файл.");}
        finally{button.disabled=false;}
      }));
      cardPanel.querySelectorAll("[data-hr-contract-signed-download]").forEach(button=>button.addEventListener("click",async()=>{
        button.disabled=true;
        try{
          const d=await getContractDocument(button.dataset.hrContractSignedDownload),versions=d.versions||[];
          const signed=versions.filter(v=>/\\.(pdf|jpe?g|png)$/i.test(v.file_name||"")).sort((a,b)=>Number(b.version_number)-Number(a.version_number))[0];
          if(!signed) throw new Error("Подписанный скан ещё не прикреплён.");
          await downloadContractVersion(d.id,signed.id,signed.file_name);
        }catch(error){alert(error.message||"Не удалось скачать подписанный экземпляр.");}
        finally{button.disabled=false;}
      }));
      cardPanel.querySelectorAll("[data-hr-contract-signed]").forEach(input=>input.addEventListener("change",async()=>{
        const file=input.files?.[0];if(!file)return;
        const docId=input.dataset.hrContractSigned,status=cardPanel.querySelector('[data-hr-contract-file-status="'+docId+'"]');
        const employment=(employee.employments||[]).find(e=>(employeeDocuments||[]).some(d=>d.id===docId&&d.employment_id===e.id));
        if(!employment){if(status)status.textContent="Не удалось определить трудоустройство договора.";input.value="";return;}
        if(!["application/pdf","image/jpeg","image/png"].includes(file.type)){if(status)status.textContent="Поддерживаются только PDF, JPG и PNG.";input.value="";return;}
        if(file.size<1||file.size>20*1024*1024){if(status)status.textContent="Размер файла должен быть от 1 байта до 20 МБ.";input.value="";return;}
        input.disabled=true;if(status)status.textContent="Загружаем подписанный экземпляр…";
        try{
          const prepared=await client.functions.invoke("documents-api",{body:{action:"prepare_upload",tenant_id:tenant.id,company_id:employment.company_id,employee_id:employeeId,employment_id:employment.id,document_id:docId,file_name:file.name,mime_type:file.type,size_bytes:file.size}});
          if(prepared.error||!prepared.data?.success)throw new Error(prepared.data?.error||prepared.error?.message||"Не удалось подготовить загрузку.");
          const uploaded=await client.storage.from(prepared.data.bucket).uploadToSignedUrl(prepared.data.path,prepared.data.token,file,{contentType:file.type});
          if(uploaded.error)throw new Error(uploaded.error.message||"Не удалось загрузить файл.");
          const finalized=await client.functions.invoke("documents-api",{body:{action:"finalize_upload",tenant_id:tenant.id,company_id:employment.company_id,employee_id:employeeId,employment_id:employment.id,document_id:docId,storage_path:prepared.data.path,file_name:file.name,mime_type:file.type,change_note:"Подписанный экземпляр трудового договора"}});
          if(finalized.error||!finalized.data?.success)throw new Error(finalized.data?.error||finalized.error?.message||"Файл загружен, но не зарегистрирован.");
          if(status)status.textContent="Подписанный экземпляр сохранён отдельной версией договора. Обновите карточку, чтобы увидеть его в списке версий.";
          input.value="";
        }catch(error){if(status)status.textContent=error.message||"Не удалось прикрепить подписанный экземпляр.";}
        finally{input.disabled=false;}
      }));

      cardPanel.querySelectorAll(".hr-generate-contract").forEach(button=>button.addEventListener("click",()=>openContractTemplatePicker(button.dataset.employmentId,button)));
      cardPanel.querySelectorAll("[data-hr-tab]").forEach(tab=>tab.addEventListener("click",()=>{
        const selected=tab.dataset.hrTab;
        cardPanel.querySelectorAll("[data-hr-tab]").forEach(item=>item.classList.toggle("active",item===tab));
        cardPanel.querySelectorAll("[data-hr-panel]").forEach(panel=>panel.classList.toggle("active",panel.dataset.hrPanel===selected));
      }));
      document.getElementById("hr-open-documents")?.addEventListener("click",()=>document.getElementById("documents-nav")?.click());
      if (militaryAllowed) {
        const profileForm=document.getElementById("hr-military-profile-form");
        if(profileForm&&militaryData.can_manage) profileForm.addEventListener("submit",async event=>{
          event.preventDefault();
          const values=Object.fromEntries(new FormData(profileForm).entries()),reason=values.reason;delete values.reason;
          for(const k of Object.keys(values))if(values[k]==="")values[k]=null;
          const button=profileForm.querySelector('button[type="submit"]'),msg=document.getElementById("hr-military-profile-message");button.disabled=true;msg.textContent="Сохранение…";
          const r=await client.functions.invoke("hr-employee-card",{body:{action:"military_save_profile",tenant_id:tenant.id,employee_id:employeeId,profile:values,reason}});
          if(r.error||!r.data?.success){msg.textContent=r.data?.error||"Не удалось сохранить.";button.disabled=false;return;}await openEmployeeCard(employeeId,{silent:true});
        });
        cardPanel.querySelectorAll(".hr-military-check-form").forEach(form=>form.addEventListener("submit",async event=>{
          event.preventDefault();const values=Object.fromEntries(new FormData(form).entries());
          for(const k of ["document_generated_at","checked_at"])values[k]=values[k]?new Date(values[k]).toISOString():null;
          for(const k of Object.keys(values))if(values[k]==="")values[k]=null;
          const button=form.querySelector('button[type="submit"]'),msg=form.querySelector(".hr-military-check-message");button.disabled=true;msg.textContent="Сохранение…";
          const r=await client.functions.invoke("hr-employee-card",{body:{action:"military_save_check",tenant_id:tenant.id,employee_id:employeeId,employment_id:form.dataset.employmentId,check:values,reason:"Проверка военно-учётного документа"}});
          if(r.error||!r.data?.success){msg.textContent=r.data?.error||"Не удалось сохранить.";button.disabled=false;return;}await openEmployeeCard(employeeId,{silent:true});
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
          if(r.error||!r.data?.success){msg.textContent=r.data?.error||"Не удалось загрузить.";button.disabled=false;button.textContent="Загрузить документ";return;}await openEmployeeCard(employeeId,{silent:true});
        });
      }
      const closeCardButton=document.getElementById("hr-card-close");
      const exportCardButton=document.getElementById("hr-export-card");
      const personalCardForm=document.getElementById("hr-card-form");
      if(closeCardButton) closeCardButton.addEventListener("click",()=>{cardPanel.hidden=true;});
      if(exportCardButton) exportCardButton.addEventListener("click",()=>exportEmployeeWorkbook(employee));
      if(personalCardForm) personalCardForm.addEventListener("submit",async event=>{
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
        await openEmployeeCard(employeeId,{silent:true});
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
          await openEmployeeCard(employeeId,{silent:true});
          const warnings = Array.isArray(result.data?.capacity_warnings) ? result.data.capacity_warnings : [];
          const refreshedForm = cardPanel.querySelector('[data-employment-id="' + form.dataset.employmentId + '"]');
          const refreshedMessage = refreshedForm?.querySelector(".hr-employment-message");
          if (refreshedMessage) {
            refreshedMessage.textContent = warnings.length
              ? "Сохранено. Внимание: " + warnings.map(item => item.message).join(" ")
              : "Изменения сохранены.";
          }
        });
      });
      if (silentRefresh) {
        requestAnimationFrame(() => {
          window.scrollTo({top: previousPageScrollY, behavior: "instant"});
          cardPanel.scrollTop = previousPanelScrollTop;
        });
      }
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
    const employmentFieldLabels={company_id:"Компания",department_id:"Отдел",position_id:"Должность",department_code_id:"Код отдела",project_id:"Проект",region_id:"Регион",city_id:"Город",employment_type:"Тип занятости",status:"Статус",start_date:"Дата начала",end_date:"Дата окончания",hiring_order_number:"Номер приказа",hiring_order_date:"Дата приказа",employment_contract_number:"Номер договора",employment_contract_date:"Дата договора",employment_contract_end_date:"Срок договора",work_schedule:"График работы",salary_amount:"Оклад",salary_currency:"Валюта"};
    function translateFieldObject(values) {
      if(!values || typeof values!=="object") return "";
      return Object.entries(values).filter(([key])=>!["organizational_unit_id","staffing_position_id","staffing_fraction"].includes(key)).map(([key,value])=>(employmentFieldLabels[key]||employeeFieldLabels[key]||key)+": "+(value==null?"":typeof value==="object"?JSON.stringify(value):String(value))).join("\n");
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
      const employments=(employee.employments||[]).map(e=>{
        const canRead=employee.can_view_compensation && e.salary_amount!=null;
        return [e.company_name||"",e.department_name||"",e.position_name||"",e.department_code_value||"",
          e.project_name||"",e.region_name||"",e.city_name||"",e.employment_type||"",e.status||"",
          excelDate(e.start_date),excelDate(e.end_date),e.hiring_order_number||"",excelDate(e.hiring_order_date),
          e.employment_contract_number||"",excelDate(e.employment_contract_date),excelDate(e.employment_contract_end_date),
          e.work_schedule||"",canRead?e.salary_amount:"",canRead?(e.salary_currency||""):""];
      });
      makeReportSheet(workbook,"ТРУДОУСТРОЙСТВА","Все трудоустройства, доступные в пределах ваших кадровых прав",["Компания","Отдел","Должность","Код отдела","Проект","Регион","Город","Тип занятости","Статус","Дата начала","Дата окончания","Номер приказа","Дата приказа","Номер договора","Дата договора","Договор до","График работы","Оклад","Валюта"],employments,[24,26,24,18,24,20,20,18,16,14,14,18,14,20,14,14,26,14,10],{sheetName:"Трудоустройства",rowHeight:32});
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
          employmentRows.push([item.employee_number||"",fullName,e.company_name||"",e.department_name||"",e.position_name||"",
            e.department_code_value||"",e.project_name||"",e.region_name||"",e.city_name||"",e.employment_type||"",e.status||"",
            excelDate(e.start_date),excelDate(e.end_date),e.hiring_order_number||"",excelDate(e.hiring_order_date),
            e.employment_contract_number||"",excelDate(e.employment_contract_date),excelDate(e.employment_contract_end_date),
            e.work_schedule||"",canRead?e.salary_amount:"",canRead?(e.salary_currency||""):""]);
        }
      }
      makeReportSheet(workbook,"ЛИЧНЫЕ СВЕДЕНИЯ","Сведения выгружены только для сотрудников, чьи карточки доступны вашей учётной записи",["Табельный номер","ФИО","Дата рождения","РНОКПП / ИНН","Пол","Тип документа","Серия","Номер документа","Кем выдан","Дата выдачи","Телефон","Доп. телефон","Email","Адрес регистрации","Фактический адрес","Примечания"],personalRows,[18,32,16,18,12,20,14,18,32,16,20,20,28,42,42,42],{sheetName:"Личные сведения",rowHeight:40});
      makeReportSheet(workbook,"ДЕТАЛИ ТРУДОУСТРОЙСТВ","Строка соответствует отдельному трудоустройству; зарплата присутствует только при разрешении",["Табельный номер","ФИО","Компания","Отдел","Должность","Код отдела","Проект","Регион","Город","Тип занятости","Статус","Дата начала","Дата окончания","Номер приказа","Дата приказа","Номер договора","Дата договора","Договор до","График работы","Оклад","Валюта"],employmentRows,[18,32,28,28,28,38,12,18,16,16,16,20,16,20,16,16,26,14,10],{sheetName:"Трудоустройства",rowHeight:34});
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
      const applicantPersonalData = applicant.personal_data || {};
      for (const [field, value] of Object.entries({
        family_name: applicant.family_name,
        given_name: applicant.given_name,
        middle_name: applicant.middle_name,
        email: applicantPersonalData.email || applicant.contact_email,
        phone_primary: applicantPersonalData.phone_primary || applicant.contact_phone,
        birth_date: applicantPersonalData.birth_date,
        tax_id: applicantPersonalData.tax_id,
        gender: applicantPersonalData.gender,
        id_document_type: applicantPersonalData.id_document_type,
        id_document_series: applicantPersonalData.id_document_series,
        id_document_number: applicantPersonalData.id_document_number,
        id_document_issuer: applicantPersonalData.id_document_issuer,
        id_document_issue_date: applicantPersonalData.id_document_issue_date,
        phone_additional: applicantPersonalData.phone_additional,
        registration_address: applicantPersonalData.registration_address,
        actual_address: applicantPersonalData.actual_address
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
      let candidateDocumentsMessage = "";
      if (candidatePrefillActive) {
        if (data.employee_id && data.employment_id && payload.company_id) {
          const transfer = await client.functions.invoke("candidate-portal", { body: {
            action: "hr_transfer_documents",
            tenant_id: tenant.id,
            application_id: candidatePrefill.application.id,
            employee_id: data.employee_id,
            employment_id: data.employment_id,
            company_id: payload.company_id
          }});
          if (transfer.error || !transfer.data?.success) {
            const result = transfer.data;
            candidateDocumentsMessage = " Документы кандидата не перенесены полностью. " +
              (result?.transferred != null ? `Успешно: ${result.transferred}; ошибок: ${result.errors || 0}.` : (result?.error || "Перенос не завершён.")) +
              " Повторный перенос будет безопасен: уже перенесённые файлы не дублируются.";
          } else {
            candidateDocumentsMessage = ` Документы кандидата перенесены в личное дело: ${transfer.data.transferred} из ${transfer.data.total}.`;
            const failed = (transfer.data.results || []).filter(item => item.status === "error");
            if (failed.length) candidateDocumentsMessage += " Не перенесено: " + failed.map(item => item.file_name + " — " + item.reason).join("; ");
          }
        } else {
          candidateDocumentsMessage = " Карточка создана, но данные трудоустройства не вернулись полностью; автоматический перенос документов не запускался.";
        }
      }
      const militaryTransferMessage = candidatePrefillActive
        ? (data.military_profile_transferred
          ? " Предварительные сведения воинского учёта перенесены; документ и юридическую проверку нужно оформить отдельно."
          : " У вашей учётной записи нет права переноса воинских сведений. Их должен внести уполномоченный сотрудник.")
        : "";
      editor.hidden = true;
      hrForm.reset();
      button.disabled = false;
      button.textContent = "Сохранить сотрудника";
      const success = document.getElementById("hr-success");
      success.textContent = `Карточка создана. Табельный номер: ${data.employee_number || "присвоен системой"}.` + candidateDocumentsMessage + militaryTransferMessage;
      success.hidden = false;
      await loadEmployees();
    });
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
      const personalValueLabels={gender:{female:"Женский",male:"Мужской",other:"Другое"},id_document_type:{id_card:"ID-картка",passport_booklet:"Паспорт-книжечка",international_passport:"Заграничный паспорт",other:"Другой документ"}};
      const personalData=a.personal_data||{};
      const personalValue=(key)=>{const value=personalData[key];if(value===null||value===undefined||value==="") return "—";return personalValueLabels[key]?.[value]||value;};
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
        <h3>Личные данные из анкеты</h3>
        <div class="candidate-admin-grid">
          ${Object.entries({birth_date:"Дата рождения",gender:"Пол",tax_id:"РНОКПП / ИНН",id_document_type:"Тип документа",id_document_series:"Серия документа",id_document_number:"Номер документа",id_document_issuer:"Кем выдан",id_document_issue_date:"Дата выдачи",phone_additional:"Дополнительный телефон",registration_address:"Адрес регистрации",actual_address:"Фактический адрес"}).map(([key,label])=>'<div><span class="page-desc">'+label+'</span><strong>'+escapeHtml(personalValue(key))+'</strong></div>').join("")}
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
        ${a.linked_employee_id ? '<div class="notice">Кандидат уже оформлен и связан с карточкой сотрудника. Повторное оформление и перенос из этой заявки не запускаются.</div>' : a.status === "approved" ? '<div class="org-actions"><button class="primary" type="button" id="candidate-start-onboarding">Приступить к оформлению</button></div><p class="page-desc">Откроется форма оформления. После сохранения карточки сотрудника документы кандидата будут перенесены в его личное дело и центральный реестр.</p>' : ''}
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

  async function renderDocumentsPage(user, context) {
    const tenant = context.tenants[0];
    const content = document.querySelector(".content");
    if (!content) return;
    const crumb = document.querySelector(".crumb");
    if (crumb) crumb.textContent = tenant.name + " / Документы";
    document.querySelectorAll(".sidebar .nav-item").forEach(item => item.classList.remove("active"));
    document.getElementById("documents-nav")?.classList.add("active");
    const companies = tenant.companies || [];
    const defaultCompany = companies[0]?.id || "";
    content.innerHTML = `
      <div class="eyebrow">${escapeHtml(tenant.name)}</div>
      <div class="users-heading">
        <div><h1 class="page-title">Документы</h1><p class="page-desc">Единый реестр корпоративных и кадровых документов.</p></div>
        <div class="org-actions">
          <button class="logout" id="docs-back">На главную</button>
          <button class="logout" id="docs-refresh">Обновить</button>
          <button class="logout" id="docs-templates">Библиотека шаблонов</button>
          <button class="primary" id="docs-new">Создать документ</button>
        </div>
      </div>
      <div class="docs-toolbar docs-toolbar-expanded">
        <select id="docs-company" aria-label="Компания">
          <option value="">Вся группа</option>
          ${companies.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join("")}
        </select>
        <select id="docs-category" aria-label="Категория документа"><option value="">Все категории</option><option value="hr">Кадровые</option><option value="counterparty">Контрагенты</option><option value="internal">Внутренние</option><option value="project">Проекты</option><option value="general">Общие</option></select>
        <select id="docs-status" aria-label="Статус документа"><option value="">Все статусы</option><option value="draft">Черновик</option><option value="in_review">На согласовании</option><option value="approved">Утверждён</option><option value="signed">Подписан</option><option value="active">Действует</option><option value="rejected">Отклонён</option><option value="expired">Истёк</option><option value="archived">В архиве</option><option value="void">Аннулирован</option></select>
        <input id="docs-search" type="search" placeholder="Поиск по названию или номеру">
      </div>
      <div class="notice docs-notice">Файлы хранятся в закрытом хранилище. Загрузка и скачивание выполняются только после серверной проверки прав доступа.</div>
      <div class="message docs-message" id="docs-message" role="status"></div>
      <section class="invite-panel docs-editor" id="docs-editor" hidden></section>
      <section class="invite-panel docs-detail" id="docs-detail" hidden></section>
      <section class="users-panel">
        <div class="users-toolbar"><h2>Реестр документов</h2><span class="page-desc" id="docs-count"></span></div>
        <div class="users-result" id="docs-list"><p class="page-desc">Загрузка…</p></div>
      </section>`;

    document.getElementById("docs-back").addEventListener("click", () => renderDashboard(user, context));
    const companySelect = document.getElementById("docs-company");
    const searchInput = document.getElementById("docs-search");
    if (defaultCompany) companySelect.value = defaultCompany;
    const editor = document.getElementById("docs-editor");
    const detail = document.getElementById("docs-detail");
    const message = document.getElementById("docs-message");
    let types = [];
    let documents = [];
    let employees = [];
    let employeeCompanyLoaded = "";
    let searchTimer;

    const selectedCompany = () => companySelect.value || null;
    const callDocs = body => client.functions.invoke("documents-api", {
      body: { tenant_id: tenant.id, ...body }
    });
    const callTemplates = async body => {
      const result = await client.functions.invoke("document-templates-api", {
        body: { tenant_id: tenant.id, ...body }
      });
      if (result.error) {
        let details = null;
        try {
          const response = result.error.context;
          if (response && typeof response.clone === "function") {
            details = await response.clone().json();
          }
        } catch (_) {}
        return { ...result, data: details || result.data };
      }
      return result;
    };
    const showMessage = (text, isError = true) => {
      message.textContent = text || "";
      message.classList.toggle("docs-message-error", !!text && isError);
      message.classList.toggle("docs-message-success", !!text && !isError);
    };
    const dateLabel = value => value ? new Date(value + "T00:00:00").toLocaleDateString("ru-RU") : "—";
    const statusLabels = {
      draft: "Черновик", in_review: "На согласовании", approved: "Утверждён",
      signed: "Подписан", active: "Действует", rejected: "Отклонён",
      expired: "Истёк", archived: "В архиве", void: "Аннулирован"
    };
    const categoryLabels = {
      hr: "Кадровые", counterparty: "Контрагенты", internal: "Внутренние",
      project: "Проекты", general: "Общие"
    };

    async function loadEmployees() {
      const companyId = selectedCompany();
      if (!companyId) {
        employees = [];
        employeeCompanyLoaded = "";
        return;
      }
      if (employeeCompanyLoaded === companyId) return;
      const { data, error } = await client.functions.invoke("hr-employees", {
        body: { tenant_id: tenant.id, company_id: companyId }
      });
      if (error || !data?.success) {
        employees = [];
        employeeCompanyLoaded = "";
        throw new Error(data?.error || "Не удалось загрузить список сотрудников. Проверьте кадровые права.");
      }
      employees = data.employees || [];
      employeeCompanyLoaded = companyId;
    }

    function renderEmployeeOptions(employeeSelect, employmentSelect) {
      const companyId = selectedCompany();
      const eligible = employees.filter(e => (e.employments || []).some(em => em.company_id === companyId));
      employeeSelect.innerHTML = '<option value="">Выберите сотрудника</option>' + eligible.map(e => {
        const name = [e.family_name, e.given_name, e.middle_name].filter(Boolean).join(" ") || e.display_name || "Без имени";
        const activeNumber = e.employee_number ? " · № " + e.employee_number : "";
        return `<option value="${escapeHtml(e.id)}">${escapeHtml(name + activeNumber)}</option>`;
      }).join("");
      employeeSelect.disabled = !eligible.length;
      employmentSelect.innerHTML = '<option value="">Сначала выберите сотрудника</option>';
      employeeSelect.onchange = () => {
        const employee = eligible.find(e => e.id === employeeSelect.value);
        const employments = (employee?.employments || []).filter(em => em.company_id === companyId);
        employmentSelect.innerHTML = '<option value="">Не привязывать к конкретному трудоустройству</option>' + employments.map(em => {
          const label = [em.position_name, em.status, em.start_date].filter(Boolean).join(" · ");
          return `<option value="${escapeHtml(em.id)}">${escapeHtml(label || em.id)}</option>`;
        }).join("");
      };
    }

    async function loadTypesAndDocuments() {
      showMessage("");
      const companyId = selectedCompany();
      document.getElementById("docs-list").innerHTML = '<p class="page-desc">Загрузка реестра…</p>';
      const [typeResult, listResult] = await Promise.all([
        callDocs({ action: "list_types", company_id: companyId }),
        callDocs({ action: "list", company_id: companyId, search: searchInput.value.trim(), limit: 100, offset: 0 })
      ]);
      if (typeResult.error || !typeResult.data?.success) {
        types = [];
        const text = typeResult.data?.error || typeResult.error?.message || "Нет доступа к каталогу типов документов.";
        showMessage(text);
      } else {
        types = typeResult.data.types || [];
      }
      if (listResult.error || !listResult.data?.success) {
        documents = [];
        const text = listResult.data?.error || listResult.error?.message || "Нет доступа к реестру документов.";
        document.getElementById("docs-list").innerHTML = '<p class="page-desc">' + escapeHtml(text) + '</p>';
        document.getElementById("docs-count").textContent = "";
        return;
      }
      documents = listResult.data.documents || [];
      renderList();
    }

    function renderList() {
      const target = document.getElementById("docs-list");
      const categoryFilter=document.getElementById("docs-category")?.value||"";
      const statusFilter=document.getElementById("docs-status")?.value||"";
      const visibleDocuments=documents.filter(d=>(!categoryFilter||d.category===categoryFilter)&&(!statusFilter||d.status===statusFilter));
      document.getElementById("docs-count").textContent = "Найдено: " + visibleDocuments.length + " из " + documents.length;
      if (!visibleDocuments.length) {
        target.innerHTML = '<p class="page-desc">По выбранным фильтрам документы не найдены.</p>';
        return;
      }
      target.innerHTML = `
        <div class="table-wrap"><table class="users-table docs-table">
          <thead><tr><th>Название</th><th>Тип</th><th>Компания</th><th>Номер</th><th>Статус</th><th>Дата</th><th></th></tr></thead>
          <tbody>${visibleDocuments.map(d => {
            const company = companies.find(c => c.id === d.company_id)?.name || (d.company_id ? "Компания" : "Группа");
            return `<tr>
              <td><strong>${escapeHtml(d.title)}</strong><small>${escapeHtml(d.document_type_code || "")}</small></td>
              <td>${escapeHtml(d.document_type_name || categoryLabels[d.category] || "—")}</td>
              <td>${escapeHtml(company)}</td>
              <td>${escapeHtml(d.document_number || "—")}</td>
              <td><span class="state-pill ${d.status === "active" || d.status === "signed" ? "active" : d.status === "rejected" ? "pending" : ""}">${escapeHtml(statusLabels[d.status] || d.status)}</span></td>
              <td>${dateLabel(d.issue_date)}</td>
              <td><button class="logout" data-doc-open="${escapeHtml(d.id)}">Открыть</button></td>
            </tr>`;
          }).join("")}</tbody>
        </table></div>`;
      target.querySelectorAll("[data-doc-open]").forEach(button => {
        button.addEventListener("click", () => openDocument(button.dataset.docOpen));
      });
    }

    async function openDocument(id) {
      detail.hidden = false;
      detail.innerHTML = '<p class="page-desc">Загрузка карточки документа…</p>';
      detail.scrollIntoView({ behavior: "smooth", block: "start" });
      const { data, error } = await callDocs({ action: "get", document_id: id });
      if (error || !data?.success || !data.document) {
        detail.innerHTML = '<p class="message">' + escapeHtml(data?.error || error?.message || "Не удалось открыть документ.") + '</p>';
        return;
      }
      const d = data.document;
      const canEditStatus = ["draft", "rejected"].includes(d.status);
      detail.innerHTML = `
        <div class="users-toolbar"><div><h2>${escapeHtml(d.title)}</h2><p class="page-desc">${escapeHtml(d.document_type_name)} · ${escapeHtml(statusLabels[d.status] || d.status)}</p></div><button class="logout" id="docs-detail-close">Закрыть</button></div>
        <div class="docs-detail-grid">
          <div><small>Номер документа</small><strong>${escapeHtml(d.document_number || "—")}</strong></div>
          <div><small>Дата документа</small><strong>${dateLabel(d.issue_date)}</strong></div>
          <div><small>Действует с</small><strong>${dateLabel(d.effective_date)}</strong></div>
          <div><small>Действует до</small><strong>${dateLabel(d.expiry_date)}</strong></div>
          <div><small>Сотрудник</small><strong>${d.employee_id ? "Привязан" : "Не привязан"}</strong></div>
          <div><small>Трудоустройство</small><strong>${d.employment_id ? "Привязано" : "Не привязано"}</strong></div>
        </div>
        <div class="docs-version-block"><h3>Файлы и версии</h3>${(d.versions || []).length
          ? (d.versions || []).map(v => `<div class="docs-version-row"><strong>Версия ${v.version_number}</strong><span>${escapeHtml(v.file_name)} · ${Math.ceil(v.size_bytes / 1024)} КБ<br><small>${dateLabel((v.created_at || "").slice(0,10))} · Загрузил: ${escapeHtml(v.uploaded_by_name || "Пользователь")}${v.change_note ? " · " + escapeHtml(v.change_note) : ""}</small></span><button class="logout" type="button" data-doc-download="${escapeHtml(v.id)}">Скачать</button></div>`).join("")
          : '<p class="page-desc">Файлы пока не прикреплены.</p>'}</div>
        ${canEditStatus ? `
          <form id="docs-upload-form" class="docs-form">
            <h3>Загрузить файл или новую версию</h3>
            <div class="field"><label>Файл (PDF, JPG, PNG, Word, Excel или PowerPoint; до 20 МБ)</label><input type="file" name="document_file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx,.ppt,.pptx" required></div>
            <div class="field"><label>Комментарий к версии (необязательно)</label><input name="change_note" maxlength="500" placeholder="Например: исправлена дата или обновлена редакция"></div>
            <div class="org-actions"><button class="primary" type="submit">Загрузить файл</button><span class="message" id="docs-upload-message"></span></div>
          </form>` : ""}
        <div class="docs-version-block"><h3>Связи документа</h3><p class="page-desc">${(d.links || []).length ? (d.links || []).map(l => escapeHtml(l.entity_type + " · " + l.link_role)).join(" / ") : "Дополнительных связей нет."}</p></div>
        ${canEditStatus ? `
          <form id="docs-edit-form" class="docs-form">
            <h3>Изменить черновик</h3>
            <div class="field"><label>Название</label><input name="title" maxlength="500" required value="${escapeHtml(d.title)}"></div>
            <div class="field"><label>Номер документа (присвоен системой)</label><input name="document_number" value="${escapeHtml(d.document_number || "")}" readonly></div>
            <div class="docs-form-grid">
              <div class="field"><label>Дата документа</label><input type="date" name="issue_date" value="${escapeHtml(d.issue_date || "")}"></div>
              <div class="field"><label>Действует с</label><input type="date" name="effective_date" value="${escapeHtml(d.effective_date || "")}"></div>
              <div class="field"><label>Действует до</label><input type="date" name="expiry_date" value="${escapeHtml(d.expiry_date || "")}"></div>
            </div>
            <div class="field"><label>Дополнительные данные (JSON)</label><textarea name="metadata" rows="3">${escapeHtml(JSON.stringify(d.metadata || {}, null, 2))}</textarea></div>
            <div class="org-actions"><button class="primary" type="submit">Сохранить изменения</button><span class="message" id="docs-edit-message"></span></div>
          </form>` : ""}
      `;
      document.getElementById("docs-detail-close").addEventListener("click", () => { detail.hidden = true; });

      detail.querySelectorAll("[data-doc-download]").forEach(button => {
        button.addEventListener("click", async () => {
          button.disabled = true; button.textContent = "Готовим файл…";
          const result = await callDocs({ action: "download", document_id: d.id, version_id: button.dataset.docDownload });
          if (result.error || !result.data?.success || !result.data?.signed_url) {
            showMessage(result.data?.error || result.error?.message || "Не удалось подготовить скачивание.");
            button.disabled = false; button.textContent = "Скачать"; return;
          }
          const link = document.createElement("a");
          link.href = result.data.signed_url;
          link.target = "_blank";
          link.rel = "noopener";
          link.download = result.data.file_name || "";
          document.body.appendChild(link); link.click(); link.remove();
          button.disabled = false; button.textContent = "Скачать";
        });
      });

      const uploadForm = document.getElementById("docs-upload-form");
      if (uploadForm) uploadForm.addEventListener("submit", async event => {
        event.preventDefault();
        const button = uploadForm.querySelector('button[type="submit"]');
        const status = document.getElementById("docs-upload-message");
        const file = uploadForm.elements.document_file.files?.[0];
        if (!file) { status.textContent = "Выберите файл."; return; }
        if (file.size < 1 || file.size > 20 * 1024 * 1024) { status.textContent = "Размер файла должен быть от 1 байта до 20 МБ."; return; }
        const extension = file.name.split(".").pop().toLowerCase();
        const mimeByExtension = {
          pdf:"application/pdf",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",
          doc:"application/msword",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          xls:"application/vnd.ms-excel",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          ppt:"application/vnd.ms-powerpoint",pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation"
        };
        const mimeType = file.type || mimeByExtension[extension] || "";
        if (!mimeType) { status.textContent = "Не удалось определить формат файла. Выберите PDF, изображение или документ Office."; return; }
        button.disabled = true; button.textContent = "Загружаем…"; status.textContent = "";
        try {
          const prepared = await callDocs({
            action: "prepare_upload", document_id: d.id,
            file_name: file.name, mime_type: mimeType, size_bytes: file.size
          });
          if (prepared.error || !prepared.data?.success) throw new Error(prepared.data?.error || prepared.error?.message || "Не удалось подготовить загрузку.");
          const { error: uploadError } = await client.storage.from(prepared.data.bucket)
            .uploadToSignedUrl(prepared.data.path, prepared.data.token, file, { contentType: mimeType });
          if (uploadError) throw new Error(uploadError.message || "Ошибка передачи файла в хранилище.");
          const finalized = await callDocs({
            action: "finalize_upload", document_id: d.id,
            storage_path: prepared.data.path, file_name: file.name,
            mime_type: file.type, change_note: uploadForm.elements.change_note.value || null
          });
          if (finalized.error || !finalized.data?.success) throw new Error(finalized.data?.error || finalized.error?.message || "Файл загружен, но не удалось зарегистрировать версию.");
          showMessage("Файл загружен. Создана версия " + finalized.data.version_number + ".", false);
          await loadTypesAndDocuments();
          await openDocument(d.id);
        } catch (error) {
          status.textContent = error.message || "Не удалось загрузить файл.";
          button.disabled = false; button.textContent = "Загрузить файл";
        }
      });
      const editForm = document.getElementById("docs-edit-form");
      if (editForm) editForm.addEventListener("submit", async event => {
        event.preventDefault();
        const button = editForm.querySelector('button[type="submit"]');
        const status = document.getElementById("docs-edit-message");
        let metadata;
        try { metadata = JSON.parse(editForm.elements.metadata.value || "{}"); }
        catch { status.textContent = "Дополнительные данные содержат ошибку JSON."; return; }
        button.disabled = true; button.textContent = "Сохраняем…"; status.textContent = "";
        const form = editForm.elements;
        const result = await callDocs({
          action: "update", document_id: d.id, title: form.title.value,
          document_number: form.document_number.value || null,
          issue_date: form.issue_date.value || null,
          effective_date: form.effective_date.value || null,
          expiry_date: form.expiry_date.value || null, metadata
        });
        if (result.error || !result.data?.success) {
          status.textContent = result.data?.error || result.error?.message || "Не удалось сохранить изменения.";
          button.disabled = false; button.textContent = "Сохранить изменения"; return;
        }
        showMessage("Изменения сохранены.", false);
        await loadTypesAndDocuments();
        await openDocument(d.id);
      });
    }

    async function showCreateForm() {
      detail.hidden = true;
      editor.hidden = false;
      editor.innerHTML = `
        <div class="users-toolbar"><div><h2>Новый документ</h2><p class="page-desc">Создание записи в едином реестре.</p></div><button class="logout" id="docs-create-close">Закрыть</button></div>
        <form id="docs-create-form" class="docs-form">
          <div class="docs-form-grid">
            <div class="field"><label>Тип документа</label><select name="type_code" required><option value="">Выберите тип</option>${types.map(t => `<option value="${escapeHtml(t.code)}">${escapeHtml(t.name)} · ${escapeHtml(categoryLabels[t.category] || t.category)}</option>`).join("")}</select></div>
            <div class="field"><label>Нумерация</label><input value="Номер присвоится автоматически" readonly></div>
          </div>
          <div class="field"><label>Название документа</label><input name="title" maxlength="500" required placeholder="Например: Трудовой договор"></div>
          <div class="docs-form-grid">
            <div class="field"><label>Дата документа</label><input type="date" name="issue_date"></div>
            <div class="field"><label>Действует с</label><input type="date" name="effective_date"></div>
            <div class="field"><label>Действует до</label><input type="date" name="expiry_date"></div>
          </div>
          <div class="field docs-employee-field" id="docs-employee-wrap" hidden><label>Сотрудник</label><select name="employee_id"><option value="">Выберите сотрудника</option></select></div>
          <div class="field docs-employee-field" id="docs-employment-wrap" hidden><label>Трудоустройство (если документ относится к конкретному договору)</label><select name="employment_id"><option value="">Не привязывать к конкретному трудоустройству</option></select></div>
          <div class="field"><label>Дополнительные данные (JSON)</label><textarea name="metadata" rows="3">{}</textarea></div>
          <div class="org-actions"><button class="primary" type="submit">Создать документ</button><span class="message" id="docs-create-message"></span></div>
        </form>`;
      document.getElementById("docs-create-close").addEventListener("click", () => { editor.hidden = true; });
      const form = document.getElementById("docs-create-form");
      const employeeSelect = form.elements.employee_id;
      const employmentSelect = form.elements.employment_id;
      const typeSelect = form.elements.type_code;
      typeSelect.addEventListener("change", async () => {
        const type = types.find(t => t.code === typeSelect.value);
        const needsEmployee = !!type?.requires_employee;
        document.getElementById("docs-employee-wrap").hidden = !needsEmployee;
        document.getElementById("docs-employment-wrap").hidden = !needsEmployee;
        if (needsEmployee) {
          try { await loadEmployees(); renderEmployeeOptions(employeeSelect, employmentSelect); }
          catch (error) { document.getElementById("docs-create-message").textContent = error.message; }
        }
      });
      form.addEventListener("submit", async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        const status = document.getElementById("docs-create-message");
        let metadata;
        try { metadata = JSON.parse(form.elements.metadata.value || "{}"); }
        catch { status.textContent = "Дополнительные данные содержат ошибку JSON."; return; }
        const type = types.find(t => t.code === typeSelect.value);
        if (!type) { status.textContent = "Выберите тип документа."; return; }
        if (type.requires_employee && !employeeSelect.value) { status.textContent = "Для этого типа необходимо выбрать сотрудника."; return; }
        if (type.code === "employment_contract" && !employmentSelect.value) { status.textContent = "Для трудового договора обязательно выберите конкретное трудоустройство сотрудника."; return; }
        button.disabled = true; button.textContent = "Создаём…"; status.textContent = "";
        const result = await callDocs({
          action: "create", company_id: selectedCompany(), type_code: type.code,
          title: form.elements.title.value, document_number: null,
          issue_date: form.elements.issue_date.value || null,
          effective_date: form.elements.effective_date.value || null,
          expiry_date: form.elements.expiry_date.value || null,
          employee_id: type.requires_employee ? employeeSelect.value : null,
          employment_id: type.requires_employee ? (employmentSelect.value || null) : null,
          metadata
        });
        if (result.error || !result.data?.success) {
          status.textContent = result.data?.error || result.error?.message || "Не удалось создать документ.";
          button.disabled = false; button.textContent = "Создать документ"; return;
        }
        const assignedNumber = result.data.document_number || "номер присвоен системой";
        status.textContent = `Договор создан. Номер: ${assignedNumber}. Он уже сохранён и будет отображаться в карточке выбранного сотрудника.`;
        button.disabled = false; button.textContent = "Создать ещё";
        form.reset();
        typeSelect.dispatchEvent(new Event("change"));
        await loadTypesAndDocuments();
        if (result.data.document_id) await openDocument(result.data.document_id);
      });
    }


    async function renderTemplateLibrary() {
      const crumb = document.querySelector(".crumb");
      if (crumb) crumb.textContent = tenant.name + " / Документы / Библиотека шаблонов";
      content.innerHTML =
        '<div class="eyebrow">' + escapeHtml(tenant.name) + '</div>' +
        '<div class="users-heading"><div><h1 class="page-title">Библиотека шаблонов</h1>' +
        '<p class="page-desc">Общие шаблоны группы предприятий. Каждая утверждённая версия сохраняется отдельно.</p></div>' +
        '<div class="org-actions"><button class="logout" id="tpl-back">К реестру документов</button>' +
        '<button class="logout" id="tpl-refresh">Обновить</button><button class="logout" id="tpl-text-word">Создать Word из текста</button><button class="primary" id="tpl-create">Добавить шаблон</button></div></div>' +
        '<div class="notice docs-notice">На первом этапе поддерживаются исходные шаблоны DOCX до 20 МБ. Утверждённые версии нельзя незаметно заменить.</div>' +
        '<div class="message docs-message" id="tpl-message" role="status"></div>' +
        '<section class="invite-panel docs-editor" id="tpl-editor" hidden></section>' +
        '<section class="invite-panel docs-detail" id="tpl-detail" hidden></section>' +
        '<section class="users-panel"><div class="users-toolbar"><h2>Шаблоны группы</h2><span class="page-desc" id="tpl-count"></span></div>' +
        '<div class="users-result" id="tpl-list"><p class="page-desc">Загрузка…</p></div></section>';
      document.getElementById("tpl-back").addEventListener("click", () => renderDocumentsPage(user, context));
      const list = document.getElementById("tpl-list");
      const editorPanel = document.getElementById("tpl-editor");
      const detailPanel = document.getElementById("tpl-detail");
      const messagePanel = document.getElementById("tpl-message");
      const showTemplateMessage = (text, isError = true) => {
        messagePanel.textContent = text || "";
        messagePanel.classList.toggle("docs-message-error", !!text && isError);
        messagePanel.classList.toggle("docs-message-success", !!text && !isError);
      };
      const templateStatus = value => ({
        draft: "Черновик", active: "Активен", archived: "В архиве",
        pending_upload: "Ожидает загрузки", superseded: "Предыдущая версия"
      }[value] || value || "—");
      const docxMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      const dateText = value => value ? new Date(value).toLocaleDateString("ru-RU") : "—";

      async function loadTemplateList() {
        showTemplateMessage("");
        list.innerHTML = '<p class="page-desc">Загрузка библиотеки…</p>';
        const result = await callTemplates({ action: "list" });
        if (result.error || !result.data?.success) {
          const errorText = result.data?.error || result.error?.message || "Не удалось загрузить библиотеку шаблонов.";
          list.innerHTML = '<p class="message">' + escapeHtml(errorText) + '</p>';
          document.getElementById("tpl-count").textContent = "";
          return;
        }
        const templates = result.data.templates || [];
        document.getElementById("tpl-count").textContent = "Найдено: " + templates.length;
        if (!templates.length) {
          list.innerHTML = '<p class="page-desc">Шаблонов пока нет. Добавьте первый DOCX-шаблон.</p>';
          return;
        }
        list.innerHTML = '<div class="table-wrap"><table class="users-table docs-table"><thead><tr>' +
          '<th>Название</th><th>Тип документа</th><th>Код</th><th>Статус</th><th>Активная версия</th><th>Версий</th><th></th>' +
          '</tr></thead><tbody>' + templates.map(t =>
            '<tr><td><strong>' + escapeHtml(t.name) + '</strong><small>' + escapeHtml(t.description || "") + '</small></td>' +
            '<td>' + escapeHtml(t.document_type_name || "—") + '</td><td>' + escapeHtml(t.code) + '</td>' +
            '<td><span class="state-pill ' + (t.status === "active" ? "active" : "") + '">' + escapeHtml(templateStatus(t.status)) + '</span></td>' +
            '<td>' + (t.active_version ? "v" + escapeHtml(t.active_version.version_number) : "Не утверждена") + '</td>' +
            '<td>' + escapeHtml(t.version_count || 0) + '</td>' +
            '<td><button class="logout" type="button" data-template-open="' + escapeHtml(t.id) + '">Открыть</button></td></tr>'
          ).join("") + '</tbody></table></div>';
        list.querySelectorAll("[data-template-open]").forEach(button => {
          button.addEventListener("click", () => openTemplate(button.dataset.templateOpen));
        });
      }

      async function uploadTemplateVersion(templateId, file, changeNote) {
        if (!file || !/\.docx$/i.test(file.name) || file.size < 1 || file.size > 20 * 1024 * 1024) {
          throw new Error("Выберите DOCX-файл размером от 1 байта до 20 МБ.");
        }
        const prepared = await callTemplates({
          action: "prepare_upload", template_id: templateId,
          file_name: file.name, mime_type: docxMime, size_bytes: file.size,
          change_note: changeNote || null
        });
        if (prepared.error || !prepared.data?.success) {
          throw new Error(prepared.data?.error || prepared.error?.message || "Не удалось подготовить загрузку шаблона.");
        }
        const { error: uploadError } = await client.storage.from(prepared.data.bucket)
          .uploadToSignedUrl(prepared.data.path, prepared.data.token, file, { contentType: docxMime });
        if (uploadError) throw new Error(uploadError.message || "Не удалось передать файл в хранилище.");
        const finalized = await callTemplates({
          action: "finalize_upload", template_id: templateId,
          version_id: prepared.data.version_id, storage_path: prepared.data.path
        });
        if (finalized.error || !finalized.data?.success) {
          const failure = finalized.data || {};
          const reason = failure.error || finalized.error?.message || "Файл загружен, но не удалось зарегистрировать версию.";
          const technical = failure.technical_reason ? "\nТехническая причина: " + String(failure.technical_reason).slice(0, 700) : "";
          const code = failure.error_code ? "\nКод ошибки: " + String(failure.error_code).slice(0, 80) : "";
          throw new Error(reason + technical + code);
        }
        return { ...finalized.data, version_id: prepared.data.version_id, version_number: finalized.data.version_number || prepared.data.version_number };
      }

      async function showCreateTemplateForm() {
        if (!types.length) {
          showTemplateMessage("Нет доступных типов документов. Проверьте права на просмотр типов документов.");
          return;
        }
        detailPanel.hidden = true;
        editorPanel.hidden = false;
        editorPanel.innerHTML =
          '<div class="users-toolbar"><div><h2>Новый шаблон</h2><p class="page-desc">Создайте карточку и загрузите исходный DOCX-файл.</p></div>' +
          '<button class="logout" id="tpl-create-close">Закрыть</button></div>' +
          '<form id="tpl-create-form" class="docs-form">' +
          '<div class="docs-form-grid"><div class="field"><label>Тип документа</label><select name="document_type_id" required>' +
          '<option value="">Выберите тип</option>' + types.map(t =>
            '<option value="' + escapeHtml(t.id) + '">' + escapeHtml(t.name) + ' · ' + escapeHtml(categoryLabels[t.category] || t.category) + '</option>'
          ).join("") + '</select></div><div class="field"><label>Код шаблона</label><input name="code" maxlength="80" pattern="[a-z][a-z0-9_]{1,79}" placeholder="employment_contract" required></div></div>' +
          '<div class="field"><label>Название</label><input name="name" maxlength="200" required placeholder="Шаблон трудового договора"></div>' +
          '<div class="field"><label>Описание</label><textarea name="description" rows="2" maxlength="2000"></textarea></div>' +
          '<div class="field"><label>Исходный файл DOCX (до 20 МБ)</label><input type="file" name="template_file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required></div>' +
          '<div class="field"><label>Комментарий к версии</label><input name="change_note" maxlength="500" placeholder="Первоначальная версия"></div>' +
          '<div class="org-actions"><button class="primary" type="submit">Создать и загрузить</button><span class="message" id="tpl-create-message"></span></div></form>';
        document.getElementById("tpl-create-close").addEventListener("click", () => { editorPanel.hidden = true; });
        document.getElementById("tpl-create-form").addEventListener("submit", async event => {
          event.preventDefault();
          const form = event.currentTarget;
          const button = form.querySelector('button[type="submit"]');
          const status = document.getElementById("tpl-create-message");
          const file = form.elements.template_file.files?.[0];
          if (!file) { status.textContent = "Выберите DOCX-файл."; return; }
          button.disabled = true; button.textContent = "Создаём…"; status.textContent = "";
          try {
            const created = await callTemplates({
              action: "create", document_type_id: form.elements.document_type_id.value,
              code: form.elements.code.value.trim(), name: form.elements.name.value.trim(),
              description: form.elements.description.value.trim() || null
            });
            if (created.error || !created.data?.success) {
              throw new Error(created.data?.error || created.error?.message || "Не удалось создать шаблон.");
            }
            const uploaded = await uploadTemplateVersion(
              created.data.template_id, file, form.elements.change_note.value.trim()
            );
            showTemplateMessage("Шаблон создан. Загружена версия " + uploaded.version_number + ".", false);
            editorPanel.hidden = true;
            await loadTemplateList();
            await openTemplate(created.data.template_id);
          } catch (error) {
            status.textContent = error.message || "Не удалось создать шаблон.";
            button.disabled = false; button.textContent = "Создать и загрузить";
          }
        });
      }

      async function showTextToWordForm() {
        if (!types.length) {
          showTemplateMessage("Нет доступных типов документов. Проверьте права на просмотр типов документов.");
          return;
        }
        detailPanel.hidden = true;
        editorPanel.hidden = false;
        editorPanel.innerHTML =
          '<div class="users-toolbar"><div><h2>Сохранить текст как шаблон</h2><p class="page-desc">Создайте карточку шаблона. Переменные вида {{employee.full_name}} будут распознаны и сохранены вместе с черновой версией.</p></div>' +
          '<button class="logout" id="tpl-text-close" type="button">Закрыть</button></div>' +
          '<form id="tpl-text-form" class="docs-form">' +
          '<div class="docs-form-grid"><div class="field"><label>Тип документа</label><select name="document_type_id" required>' +
          '<option value="">Выберите тип</option>' + types.map(t =>
            '<option value="' + escapeHtml(t.id) + '">' + escapeHtml(t.name) + ' · ' + escapeHtml(categoryLabels[t.category] || t.category) + '</option>'
          ).join("") + '</select></div><div class="field"><label>Код шаблона</label><input name="code" maxlength="80" pattern="[a-z][a-z0-9_]{1,79}" placeholder="employment_contract" required></div></div>' +
          '<div class="field"><label>Название шаблона</label><input name="name" maxlength="200" value="Шаблон трудового договора" required></div>' +
          '<div class="field"><label>Описание</label><textarea name="description" rows="2" maxlength="2000" placeholder="Универсальный шаблон трудового договора"></textarea></div>' +
          '<div class="field"><label>Текст шаблона</label><textarea name="document_text" rows="22" maxlength="150000" style="min-height:420px;line-height:1.55;font-family:inherit;font-size:13px" placeholder="Вставьте полный текст договора с переменными вида {{employee.full_name}}…" required></textarea></div>' +
          '<div class="field"><label>Комментарий к первой версии</label><input name="change_note" maxlength="500" value="Первоначальный текстовый шаблон"></div>' +
          '<div class="org-actions"><button class="primary" type="submit">Сохранить как шаблон</button><span class="message" id="tpl-text-message" role="status"></span></div></form>';
        document.getElementById("tpl-text-close").addEventListener("click", () => { editorPanel.hidden = true; });
        document.getElementById("tpl-text-form").addEventListener("submit", async event => {
          event.preventDefault();
          const form = event.currentTarget;
          const button = form.querySelector('button[type="submit"]');
          const status = document.getElementById("tpl-text-message");
          const text = form.elements.document_text.value;
          const code = form.elements.code.value.trim();
          const name = form.elements.name.value.trim();
          const documentTypeId = form.elements.document_type_id.value;
          const changeNote = form.elements.change_note.value.trim();
          if (!text.trim()) { status.textContent = "Вставьте текст шаблона."; return; }
          const placeholderPattern = /{{\s*([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*)\s*}}/g;
          const fields = [];
          const seen = new Set();
          let match;
          while ((match = placeholderPattern.exec(text)) !== null) {
            const key = match[1];
            if (!seen.has(key)) {
              seen.add(key);
              fields.push({
                field_code: key, label: key, data_type: "text",
                source_key: key, is_required: false, format_options: {},
                sort_order: fields.length
              });
            }
          }
          if (fields.length > 100) {
            status.textContent = "В тексте найдено " + fields.length + " разных переменных. Максимум для одного шаблона — 100.";
            return;
          }
          if (/{{|}}/.test(text) && !fields.length) {
            status.textContent = "Не удалось распознать переменные. Используйте формат {{employee.full_name}}: латинские буквы, цифры, подчёркивания и точки.";
            return;
          }
          button.disabled = true; button.textContent = "Сохраняем шаблон…"; status.textContent = "";
          let createdTemplateId = null;
          try {
            const created = await callTemplates({
              action: "create", document_type_id: documentTypeId,
              code, name, description: form.elements.description.value.trim() || null
            });
            if (created.error || !created.data?.success || !created.data?.template_id) {
              throw new Error(created.data?.error || created.error?.message || "Не удалось создать карточку шаблона.");
            }
            createdTemplateId = created.data.template_id;
            const generated = await client.functions.invoke("text-to-docx", {
              body: { text, file_name: code + ".docx" }
            });
            if (generated.error || !generated.data?.success || !generated.data?.file_base64) {
              throw new Error(generated.data?.error || generated.error?.message || "Не удалось сформировать файл шаблона DOCX.");
            }
            const binary = atob(generated.data.file_base64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            const file = new File([new Blob([bytes], { type: docxMime })], generated.data.file_name || (code + ".docx"), { type: docxMime });
            const uploaded = await uploadTemplateVersion(createdTemplateId, file, changeNote || "Первоначальная версия");
            if (fields.length) {
              const saved = await callTemplates({
                action: "save_fields", template_id: createdTemplateId,
                version_id: uploaded.version_id, fields
              });
              if (saved.error || !saved.data?.success) {
                throw new Error("Файл шаблона сохранён, но список переменных не записан: " +
                  (saved.data?.error || saved.error?.message || "неизвестная ошибка") +
                  ". Откройте шаблон и сохраните переменные отдельно.");
              }
            }
            showTemplateMessage(
              "Шаблон сохранён как черновик. Версия " + uploaded.version_number +
              "; распознано переменных: " + fields.length + ". Его можно открыть и проверить.",
              false
            );
            editorPanel.hidden = true;
            await loadTemplateList();
            await openTemplate(createdTemplateId);
          } catch (error) {
            const suffix = createdTemplateId ? " Карточка шаблона уже создана; откройте её в библиотеке и завершите загрузку, если операция остановилась на этом этапе." : "";
            status.textContent = (error.message || "Не удалось сохранить шаблон.") + suffix;
            button.disabled = false; button.textContent = "Сохранить как шаблон";
            if (createdTemplateId) await loadTemplateList();
          }
        });
      }

      function fieldRowHtml(field, index) {
        field = field || {};
        return '<div class="docs-form-grid" data-template-field-row style="align-items:end;margin:10px 0;padding:10px;border:1px solid var(--line,#ddd);border-radius:10px">' +
          '<div class="field"><label>Код переменной</label><input name="field_code" maxlength="120" value="' + escapeHtml(field.field_code || "") + '" placeholder="employee.full_name" required></div>' +
          '<div class="field"><label>Название</label><input name="label" maxlength="200" value="' + escapeHtml(field.label || "") + '" placeholder="ФИО сотрудника" required></div>' +
          '<div class="field"><label>Тип данных</label><select name="data_type">' +
          ["text","date","number","money","boolean"].map(v => '<option value="' + v + '"' + ((field.data_type || "text") === v ? " selected" : "") + '>' + v + '</option>').join("") + '</select></div>' +
          '<div class="field"><label>Источник данных</label><input name="source_key" maxlength="120" value="' + escapeHtml(field.source_key || "") + '" placeholder="employee.full_name" required></div>' +
          '<div class="field"><label><input type="checkbox" name="is_required"' + (field.is_required ? " checked" : "") + '> Обязательное</label></div>' +
          '<div class="field"><button type="button" class="logout" data-template-field-remove>Удалить переменную</button></div></div>';
      }

      async function openTemplate(templateId) {
        editorPanel.hidden = true;
        detailPanel.hidden = false;
        detailPanel.innerHTML = '<p class="page-desc">Загрузка шаблона…</p>';
        detailPanel.scrollIntoView({ behavior: "smooth", block: "start" });
        const result = await callTemplates({ action: "get", template_id: templateId });
        if (result.error || !result.data?.success || !result.data.template) {
          detailPanel.innerHTML = '<p class="message">' + escapeHtml(result.data?.error || result.error?.message || "Не удалось открыть шаблон.") + '</p>';
          return;
        }
        const t = result.data.template;
        const versions = result.data.versions || [];
        const draftVersion = versions.find(v => v.status === "draft");
        const versionRows = versions.length ? versions.map(v =>
          '<div class="docs-version-row"><strong>Версия ' + escapeHtml(v.version_number) + '</strong>' +
          '<span>' + escapeHtml(v.file_name) + ' · ' + Math.ceil((v.size_bytes || 0) / 1024) + ' КБ<br><small>' +
          escapeHtml(templateStatus(v.status)) + ' · ' + dateText(v.created_at) +
          (v.checksum_sha256 ? ' · SHA-256: ' + escapeHtml(v.checksum_sha256.slice(0, 12)) + '…' : '') + '</small></span>' +
          (v.status !== "pending_upload" ? '<button type="button" class="logout" data-template-download="' + escapeHtml(v.id) + '">Скачать</button>' : '') +
          (v.status === "draft" ? '<button type="button" class="primary" data-template-activate="' + escapeHtml(v.id) + '">Утвердить</button>' : '') +
          '</div>'
        ).join("") : '<p class="page-desc">Версии ещё не загружены.</p>';
        detailPanel.innerHTML =
          '<div class="users-toolbar"><div><h2>' + escapeHtml(t.name) + '</h2><p class="page-desc">' +
          escapeHtml(t.document_type_name || "Тип документа") + ' · ' + escapeHtml(t.code) + ' · ' + escapeHtml(templateStatus(t.status)) +
          '</p></div><button class="logout" id="tpl-detail-close">Закрыть</button></div>' +
          '<p class="page-desc">' + escapeHtml(t.description || "Описание не указано.") + '</p>' +
          '<div class="docs-version-block"><h3>История версий</h3>' + versionRows + '</div>' +
          (t.status !== "archived" ?
            '<form id="tpl-version-form" class="docs-form"><h3>Загрузить новую версию DOCX</h3>' +
            '<div class="field"><label>Файл DOCX (до 20 МБ)</label><input type="file" name="template_file" accept=".docx" required></div>' +
            '<div class="field"><label>Причина изменения</label><input name="change_note" maxlength="500"></div>' +
            '<div class="org-actions"><button class="primary" type="submit">Загрузить версию</button><span class="message" id="tpl-version-message"></span></div></form>' : '') +
          (draftVersion ?
            '<div class="docs-version-block"><h3>Переменные версии ' + escapeHtml(draftVersion.version_number) + '</h3>' +
            '<p class="page-desc">Код переменной соответствует placeholder в DOCX без фигурных скобок. Например: employee.full_name для {{employee.full_name}}.</p>' +
            '<div id="tpl-fields-list">' + (draftVersion.fields || []).map(fieldRowHtml).join("") + '</div>' +
            '<div class="org-actions"><button type="button" class="logout" id="tpl-field-add">Добавить переменную</button>' +
            '<button type="button" class="primary" id="tpl-fields-save">Сохранить переменные</button><span class="message" id="tpl-fields-message"></span></div></div>' : '') +
          (t.status !== "archived" ? '<div class="org-actions"><button type="button" class="logout" id="tpl-archive">Архивировать шаблон</button></div>' : '');
        document.getElementById("tpl-detail-close").addEventListener("click", () => { detailPanel.hidden = true; });
        detailPanel.querySelectorAll("[data-template-download]").forEach(button => {
          button.addEventListener("click", async () => {
            button.disabled = true; button.textContent = "Готовим…";
            const downloaded = await callTemplates({ action: "download", template_id: t.id, version_id: button.dataset.templateDownload });
            if (downloaded.error || !downloaded.data?.success || !downloaded.data?.signed_url) {
              showTemplateMessage(downloaded.data?.error || downloaded.error?.message || "Не удалось скачать шаблон.");
              button.disabled = false; button.textContent = "Скачать"; return;
            }
            const link = document.createElement("a");
            link.href = downloaded.data.signed_url; link.target = "_blank"; link.rel = "noopener";
            link.download = downloaded.data.file_name || "";
            document.body.appendChild(link); link.click(); link.remove();
            button.disabled = false; button.textContent = "Скачать";
          });
        });
        detailPanel.querySelectorAll("[data-template-activate]").forEach(button => {
          button.addEventListener("click", async () => {
            if (!window.confirm("Утвердить эту версию? Предыдущая активная версия останется в истории.")) return;
            button.disabled = true;
            const activated = await callTemplates({ action: "activate", template_id: t.id, version_id: button.dataset.templateActivate });
            if (activated.error || !activated.data?.success) {
              showTemplateMessage(activated.data?.error || activated.error?.message || "Не удалось утвердить версию.");
              button.disabled = false; return;
            }
            showTemplateMessage("Версия шаблона утверждена.", false);
            await loadTemplateList(); await openTemplate(t.id);
          });
        });
        const versionForm = document.getElementById("tpl-version-form");
        if (versionForm) versionForm.addEventListener("submit", async event => {
          event.preventDefault();
          const button = versionForm.querySelector('button[type="submit"]');
          const status = document.getElementById("tpl-version-message");
          const file = versionForm.elements.template_file.files?.[0];
          button.disabled = true; button.textContent = "Загружаем…"; status.textContent = "";
          try {
            const uploaded = await uploadTemplateVersion(t.id, file, versionForm.elements.change_note.value.trim());
            showTemplateMessage("Загружена новая черновая версия " + uploaded.version_number + ".", false);
            await loadTemplateList(); await openTemplate(t.id);
          } catch (error) {
            status.textContent = error.message || "Не удалось загрузить версию.";
            button.disabled = false; button.textContent = "Загрузить версию";
          }
        });
        const addFieldButton = document.getElementById("tpl-field-add");
        if (addFieldButton) addFieldButton.addEventListener("click", () => {
          document.getElementById("tpl-fields-list").insertAdjacentHTML("beforeend", fieldRowHtml({}, 0));
          bindRemoveFieldButtons();
        });
        function bindRemoveFieldButtons() {
          detailPanel.querySelectorAll("[data-template-field-remove]").forEach(button => {
            button.onclick = () => button.closest("[data-template-field-row]")?.remove();
          });
        }
        bindRemoveFieldButtons();
        const saveFieldsButton = document.getElementById("tpl-fields-save");
        if (saveFieldsButton) saveFieldsButton.addEventListener("click", async () => {
          const status = document.getElementById("tpl-fields-message");
          const fields = Array.from(detailPanel.querySelectorAll("[data-template-field-row]")).map((row, index) => ({
            field_code: row.querySelector('[name="field_code"]').value.trim(),
            label: row.querySelector('[name="label"]').value.trim(),
            data_type: row.querySelector('[name="data_type"]').value,
            source_key: row.querySelector('[name="source_key"]').value.trim(),
            is_required: row.querySelector('[name="is_required"]').checked,
            format_options: {}, sort_order: index
          }));
          saveFieldsButton.disabled = true; status.textContent = "";
          const saved = await callTemplates({
            action: "save_fields", template_id: t.id, version_id: draftVersion.id, fields
          });
          if (saved.error || !saved.data?.success) {
            status.textContent = saved.data?.error || saved.error?.message || "Не удалось сохранить переменные.";
            saveFieldsButton.disabled = false; return;
          }
          showTemplateMessage("Переменные сохранены: " + saved.data.field_count + ".", false);
          await openTemplate(t.id);
        });
        const archiveButton = document.getElementById("tpl-archive");
        if (archiveButton) archiveButton.addEventListener("click", async () => {
          if (!window.confirm("Переместить шаблон и его версии в архив?")) return;
          archiveButton.disabled = true;
          const archived = await callTemplates({ action: "archive", template_id: t.id });
          if (archived.error || !archived.data?.success) {
            showTemplateMessage(archived.data?.error || archived.error?.message || "Не удалось архивировать шаблон.");
            archiveButton.disabled = false; return;
          }
          showTemplateMessage("Шаблон перемещён в архив.", false);
          await loadTemplateList(); await openTemplate(t.id);
        });
      }

      document.getElementById("tpl-text-word").addEventListener("click", showTextToWordForm);
      document.getElementById("tpl-create").addEventListener("click", showCreateTemplateForm);
      document.getElementById("tpl-refresh").addEventListener("click", loadTemplateList);
      await loadTemplateList();
    }

    document.getElementById("docs-templates").addEventListener("click", renderTemplateLibrary);
    document.getElementById("docs-new").addEventListener("click", async () => {
      if (!types.length) {
        showMessage("Нет доступных типов документов или отсутствуют права на создание.");
        return;
      }
      await showCreateForm();
    });
    document.getElementById("docs-refresh").addEventListener("click", loadTypesAndDocuments);
    companySelect.addEventListener("change", async () => {
      employeeCompanyLoaded = ""; employees = [];
      editor.hidden = true; detail.hidden = true;
      await loadTypesAndDocuments();
    });
    searchInput.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadTypesAndDocuments, 250);
    });
    document.getElementById("docs-category").addEventListener("change",renderList);
    document.getElementById("docs-status").addEventListener("change",renderList);
    await loadTypesAndDocuments();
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
          <div class="nav-item" id="documents-nav" role="button" tabindex="0"><span class="nav-icon">▧</span>Документы</div>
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
              <article class="module"><div class="module-symbol">♧</div><h3>Оргструктура</h3><p>Один Excel-файл с шестью колонками для выпадающих списков в карточках сотрудников.</p></article>
              <article class="module"><div class="module-symbol">⚿</div><h3>Роли и права</h3><p>Назначение полномочий пользователям.</p></article>
              <article class="module" id="hr-module-card" role="button" tabindex="0"><div class="module-symbol">▤</div><h3>Кадры</h3><p>Сотрудники и трудовые отношения.</p></article>
              <article class="module" id="documents-module-card" role="button" tabindex="0"><div class="module-symbol">▧</div><h3>Документы</h3><p>Единый реестр корпоративных и кадровых документов.</p></article>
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
    const documentsNav = document.getElementById("documents-nav");
    const openDocuments = () => renderDocumentsPage(user, context);
    documentsNav.addEventListener("click", openDocuments);
    documentsNav.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openDocuments(); } });
    const documentsCard = document.getElementById("documents-module-card");
    documentsCard.addEventListener("click", openDocuments);
    documentsCard.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openDocuments(); } });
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