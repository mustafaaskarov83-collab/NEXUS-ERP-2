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
          <div class="nav-item"><span class="nav-icon">♙</span>Пользователи</div>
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