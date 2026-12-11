# NEXUS ERP 2.0

Frontend foundation for Nexus Group.

## Current state
- Initial responsive application shell.
- Supabase Auth password sign-in UI.
- Initial CORE navigation and dashboard shell.
- No direct browser access to protected database tables.

## Supabase setup
1. Open the Supabase project `nvvxlucrilnclxswbpht`.
2. Go to Project Settings → API.
3. Copy the **anon / publishable** key.
4. Paste it into `config.js` as `supabaseAnonKey`.

Never put the `service_role` key in frontend code.

## Important
The CORE tables currently use default-deny RLS and have no client policies. This is intentional. The management screens must be connected through authorized server-side operations before they can read or change CORE data.

## Штатное расписание

В штатной позиции поле «Основное подразделение» может ссылаться на любую активную организационную единицу группы (например, «Дирекция» или «Отдел кадров»). Поле «Вложенное подразделение» необязательно и должно быть дочерним подразделением выбранной единицы.
