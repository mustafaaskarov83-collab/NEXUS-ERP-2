(() => {
  const root = document.getElementById("app");
  const cfg = window.NEXUS_CONFIG || {};
  const configured = cfg.supabaseUrl && cfg.supabaseAnonKey && !cfg.supabaseAnonKey.includes("PASTE_");
  const client = configured && window.supabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  let renderSequence = 0;

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function renderLogin(message = "") {
    root.innerHTML = `
      <main class="auth-wrap"><section class="auth-card">
        <div class="auth-brand"><div class="brand-mark">N</div><div><h1>NEXUS ERP 2.0</h1><p>Корпоративная платформа управления</p></div></div>
        <h2>Вход в систему</h2><p class="sub">Используйте рабочую учётную запись NEXUS.</p>
        <form id="login-form">
          <div class="field"><label for="email">Электронная почта</label><input id="email" name="email" type="email" autocomplete="username" placeholder="name@company.com" required></div>
          <div class="field"><label for="password">Пароль</label><input id="password" name="password" type="password" autocomplete="current-password" placeholder="Введите пароль" required></div>
          <button class="primary" type="submit" ${client ? "" : "disabled"}>Войти</button>
          <div class="message" id="login-message">${escapeHtml(message || (client ? "" : "Не настроен публичный ключ Supabase в config.js."))}</div>
        </form>
        <div class="auth-foot">Защищённый доступ · Nexus Group</div>
      </section></main>`;
    const form = document.getElementById("login-form");
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (!client) return;
      const button = form.querySelector("button");
      const msg = document.getElementById("login-message");
      button.disabled = true; button.textContent = "Проверка…"; msg.textContent = "";
      const data = new FormData(form);
      const { error } = await client.auth.signInWithPassword({email:data.get("email"), password:data.get("password")});
      if (error) { msg.textContent = "Не удалось войти. Проверьте почту и пароль."; button.disabled = false; button.textContent = "Войти"; }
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
    const companiesList = tenant.companies || [];
    const rootContent = document.querySelector(".content");
    if (!rootContent) return;
    rootContent.innerHTML = `
      <div class="eyebrow">${escapeHtml(tenant.name)}</div>
      <div class="users-heading"><div><h1 class="page-title">Пользователи</h1><p class="page-desc">Учётные записи и членство в группе предприятий.</p></div><button class="primary invite-toggle" id="show-invite">Пригласить пользователя</button></div>
      <section class="invite-panel" id="invite-panel" hidden>
        <h2>Приглашение в группу</h2>
        <p class="page-desc">На указанный адрес будет отправлено приглашение для создания учётной записи.</p>
        <form id="invite-form" class="invite-form">
          <div class="field"><label for="invite-email">Рабочая электронная почта</label><input id="invite-email" name="email" type="email" placeholder="name@company.com" required></div>
          <button class="primary" type="submit">Отправить приглашение</button>
          <div class="message" id="invite-message"></div>
        </form>
      </section>
      <section class="users-panel">
        <div class="users-toolbar"><h2>Участники группы</h2><button class="logout" id="refresh-users">Обновить</button></div>
        <div id="users-result" class="users-result"><p class="page-desc">Загрузка списка…</p></div>
      </section>`;
    const invitePanel = document.getElementById("invite-panel");
    document.getElementById("show-invite").addEventListener("click", () => { invitePanel.hidden = !invitePanel.hidden; });
    async function loadUsers() {
      const target = document.getElementById("users-result");
      target.innerHTML = '<p class="page-desc">Загрузка списка…</p>';
      const { data, error } = await client.functions.invoke("list-group-users", { body: { tenant_id: tenant.id } });
      if (error || !data?.success) {
        target.innerHTML = '<p class="page-desc">Не удалось загрузить список. Проверьте права доступа.</p>';
        return;
      }
      const users = data.users || [];
      if (!users.length) {
        target.innerHTML = '<p class="page-desc">В группе пока нет пользователей.</p>';
        return;
      }
      target.innerHTML = `
        <div class="table-wrap"><table class="users-table">
          <thead><tr><th>Пользователь</th><th>Компании</th><th>Роли</th><th>Статус</th><th>Доступ</th></tr></thead>
          <tbody>${users.map(item => {
            const name = item.display_name || item.email || "Без имени";
            const companies = (item.companies || []).map(c => c.company_name).join(", ") || "Не назначены";
            const roles = (item.roles || []).map(r => r.role_name).join(", ") || "Не назначена";
            const status = item.membership_status === "active" ? "Активен" : "Ожидает приглашения";
            const companyOptions = companiesList.map(company => `<option value="${escapeHtml(company.id)}">${escapeHtml(company.name)}</option>`).join("");
            const isSelf = item.user_id === user.id;
            const controls = item.membership_status !== "active" || isSelf
              ? '<small>Назначение недоступно</small>'
              : `<div class="access-controls"><select aria-label="Компания" data-company-for="${escapeHtml(item.user_id)}">${companyOptions}</select><select aria-label="Роль" data-role-for="${escapeHtml(item.user_id)}"><option value="employee">Сотрудник</option><option value="company_admin">Администратор компании</option></select><button class="logout assign-access" data-user-id="${escapeHtml(item.user_id)}">Назначить</button></div>`;
            return `<tr><td><strong>${escapeHtml(name)}</strong><small>${escapeHtml(item.email || "")}</small></td><td>${escapeHtml(companies)}</td><td>${escapeHtml(roles)}</td><td><span class="state-pill ${item.membership_status === "active" ? "active" : "pending"}">${status}</span></td><td>${controls}</td></tr>`;
          }).join("")}</tbody>
        </table></div>`;
    }
    document.getElementById("refresh-users").addEventListener("click", loadUsers);
    document.getElementById("users-result").addEventListener("click", async event => {
      const button = event.target.closest(".assign-access");
      if (!button) return;
      const userId = button.dataset.userId;
      const companySelect = document.querySelector(`[data-company-for="${CSS.escape(userId)}"]`);
      const roleSelect = document.querySelector(`[data-role-for="${CSS.escape(userId)}"]`);
      const companyId = companySelect?.value;
      const roleCode = roleSelect?.value;
      if (!companyId || !roleCode) return;
      button.disabled = true;
      button.textContent = "Сохранение…";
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
        alert(assignment.data?.error || "Компания назначена, но роль сохранить не удалось. Повторите назначение роли.");
        await loadUsers();
        return;
      }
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
    await loadUsers();
  }

  function renderDashboard(user, context) {
    const email = escapeHtml(user?.email || "Пользователь");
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
          <div class="nav-item"><span class="nav-icon">♧</span>Оргструктура</div>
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
              <article class="module"><div class="module-symbol">▤</div><h3>Кадры</h3><p>Сотрудники и трудовые отношения.</p></article>
              <article class="module"><div class="module-symbol">◷</div><h3>Аудит</h3><p>История важных действий в системе.</p></article>
            </div>
            <div class="notice">Данные группы и компаний загружены из CORE через защищённую Edge Function. Прямой доступ браузера к закрытым таблицам не используется.</div>
            <div class="status"><span class="dot"></span>Сеанс авторизован · ${companies.length} доступная компания</div>
          </section>
        </main>
      </div>`;
    document.getElementById("logout").addEventListener("click", () => client.auth.signOut());
    const usersNav = document.getElementById("users-nav");
    const openUsers = () => renderUsersPage(user, context);
    usersNav.addEventListener("click", openUsers);
    usersNav.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openUsers(); } });
  }

  async function renderSession(session) {
    const sequence = ++renderSequence;
    if (!session?.user) { renderLogin(); return; }
    renderLoading();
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