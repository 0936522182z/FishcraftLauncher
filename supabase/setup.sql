-- =============================================================================
-- Fishcraft | Supabase setup  (รันซ้ำได้ ไม่พัง)
-- วิธีใช้: Supabase Dashboard -> SQL Editor -> วางทั้งไฟล์ -> Run
--
-- ผลลัพธ์:
--   * whitelist.role            ยศของผู้เล่นในเกม/Launcher (player | moderator | admin)
--   * staff_accounts            ใครล็อกอินเว็บแอดมินได้ และมียศอะไร (admin | moderator)
--   * server_settings (คอลัมน์ใหม่) ข้อความปิดปรับปรุง, ประกาศ, เวอร์ชันขั้นต่ำของ Launcher ฯลฯ
--   * RLS: ทุกคน/Launcher "อ่าน" ได้เท่าที่จำเป็น แต่ "เขียน" ได้เฉพาะ staff ที่ล็อกอินแล้ว
--   * check_whitelist()         ให้ Launcher ถามว่าชื่อนี้ผ่านไหม + ยศอะไร โดยไม่ต้องเปิดอ่านทั้งตาราง
-- =============================================================================

-- ---------- 1) คอลัมน์ใหม่ ----------
alter table public.whitelist
  add column if not exists role text not null default 'player';

alter table public.whitelist drop constraint if exists whitelist_role_check;
alter table public.whitelist
  add constraint whitelist_role_check check (role in ('player', 'moderator', 'admin'));

alter table public.server_settings
  add column if not exists maintenance_message  text,
  add column if not exists announcement_enabled boolean not null default false,
  add column if not exists announcement_text    text,
  add column if not exists min_launcher_version text,
  add column if not exists launcher_download_url text,
  add column if not exists admin_panel_url      text,
  add column if not exists enforce_whitelist    boolean not null default true,
  add column if not exists auto_sync            boolean not null default true,
  add column if not exists verbose_logs         boolean not null default false,
  add column if not exists default_ram          text    not null default '6 GB';

-- ---------- 2) บัญชีผู้ดูแลเว็บ ----------
create table if not exists public.staff_accounts (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  role        text not null default 'moderator' check (role in ('admin', 'moderator')),
  mc_username text,
  created_at  timestamptz not null default now()
);
alter table public.staff_accounts enable row level security;

-- ฟังก์ชันตรวจยศ (security definer เพื่อไม่ให้ policy วนเรียกตัวเอง)
create or replace function public.staff_role()
returns text
language sql stable security definer set search_path = public
as $$
  select role from public.staff_accounts where user_id = auth.uid()
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce(public.staff_role() = 'admin', false) $$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public
as $$ select public.staff_role() in ('admin', 'moderator') $$;

drop policy if exists staff_read_self  on public.staff_accounts;
drop policy if exists staff_admin_all  on public.staff_accounts;
create policy staff_read_self on public.staff_accounts
  for select to authenticated using (user_id = auth.uid());
create policy staff_admin_all on public.staff_accounts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- 3) server_settings : ใครก็อ่านได้ (Launcher ต้องใช้), admin เท่านั้นที่แก้ ----------
alter table public.server_settings enable row level security;
drop policy if exists settings_read  on public.server_settings;
drop policy if exists settings_write on public.server_settings;
create policy settings_read  on public.server_settings for select to anon, authenticated using (true);
create policy settings_write on public.server_settings for all    to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- 4) launcher_files : ใครก็อ่านได้, staff เพิ่ม/ลบได้ ----------
alter table public.launcher_files enable row level security;
drop policy if exists files_read  on public.launcher_files;
drop policy if exists files_write on public.launcher_files;
create policy files_read  on public.launcher_files for select to anon, authenticated using (true);
create policy files_write on public.launcher_files for all    to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- ---------- 5) whitelist : อ่านทั้งตารางได้เฉพาะ staff ----------
alter table public.whitelist enable row level security;
drop policy if exists wl_read          on public.whitelist;
drop policy if exists wl_staff_insert  on public.whitelist;
drop policy if exists wl_staff_delete  on public.whitelist;
drop policy if exists wl_admin_update  on public.whitelist;
drop policy if exists wl_anon_read     on public.whitelist;
create policy wl_read on public.whitelist for select to authenticated using (public.is_staff());
-- moderator เพิ่ม/ลบได้เฉพาะแถวยศ player ; admin ทำได้ทุกแถว
create policy wl_staff_insert on public.whitelist for insert to authenticated
  with check (public.is_admin() or (public.is_staff() and role = 'player'));
create policy wl_staff_delete on public.whitelist for delete to authenticated
  using (public.is_admin() or (public.is_staff() and role = 'player'));
-- เปลี่ยนยศได้เฉพาะ admin
create policy wl_admin_update on public.whitelist for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Launcher ถามผ่านฟังก์ชันนี้แทนการอ่านตาราง (ไม่เผยรายชื่อคนอื่น)
create or replace function public.check_whitelist(p_username text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select jsonb_build_object('allowed', true, 'role', w.role)
       from public.whitelist w
      where lower(w.mc_username) = lower(trim(p_username))
      limit 1),
    jsonb_build_object('allowed', false, 'role', 'player')
  )
$$;
grant execute on function public.check_whitelist(text) to anon, authenticated;

-- ---------- 6) Storage: ใครก็ดาวน์โหลดได้ (bucket public), staff อัปโหลด/ลบได้ ----------
drop policy if exists fc_assets_staff_write  on storage.objects;
drop policy if exists fc_assets_staff_update on storage.objects;
drop policy if exists fc_assets_staff_delete on storage.objects;
create policy fc_assets_staff_write  on storage.objects for insert to authenticated
  with check (bucket_id = 'fishcraft-assets' and public.is_staff());
create policy fc_assets_staff_update on storage.objects for update to authenticated
  using (bucket_id = 'fishcraft-assets' and public.is_staff());
create policy fc_assets_staff_delete on storage.objects for delete to authenticated
  using (bucket_id = 'fishcraft-assets' and public.is_staff());

-- =============================================================================
-- ขั้นตอนสร้างแอดมินคนแรก (ทำครั้งเดียว)
--  1. Dashboard -> Authentication -> Users -> Add user (ใส่อีเมล + รหัสผ่าน)
--  2. Authentication -> Sign In / Providers -> ปิด "Allow new users to sign up"
--  3. แก้อีเมลด้านล่างให้ตรงกับที่สร้าง แล้วรันบรรทัดนี้:
--
--  insert into public.staff_accounts (user_id, role, mc_username)
--  select id, 'admin', 'ชื่อในเกมของคุณ' from auth.users where email = 'you@example.com'
--  on conflict (user_id) do update set role = 'admin';
--
--  และตั้งยศในเกมให้ตัวเองด้วย (ให้ Launcher ขึ้นปุ่ม Admin):
--  update public.whitelist set role = 'admin' where lower(mc_username) = lower('ชื่อในเกมของคุณ');
-- =============================================================================
