-- ESME CU ERP — Supabase Storage buckets, strict MIME/size caps, per-bucket RLS & Realtime tables
-- Apply after 0021_hr_manager_role.sql.
--
-- What this configures
--   1. Three private Storage buckets (`media`, `task-attachments`, `recruitment-cv`) with
--      `public = false` so downloads always go through short-lived signed URLs, and strict
--      `file_size_limit` + `allowed_mime_types` enforced at the Storage API boundary.
--   2. Safe UUID segment parser `esme_storage_uuid_segment()` so malformed object paths return NULL
--      instead of raising `invalid input syntax for type uuid` inside RLS evaluation.
--   3. Per-bucket RLS policies on `storage.objects` aligned with `src/domain/roles.ts` and
--      `0002_functions_rls.sql`.
--   4. Adds `esme_tasks`, `esme_submissions`, and `esme_registration_requests` to the
--      `supabase_realtime` publication (alongside `esme_chat_messages` from 0018) so live updates
--      stay governed by each table's SELECT policy.

begin;

-- ============================================================ 1. buckets ====

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'media',
    'media',
    false,
    5242880, -- 5 MB (mirrors src/domain/media.ts MAX_UPLOAD_BYTES)
    array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
  ),
  (
    'task-attachments',
    'task-attachments',
    false,
    10485760, -- 10 MB
    array[
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'text/plain',
      'application/zip',
      'application/x-zip-compressed',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ]
  ),
  (
    'recruitment-cv',
    'recruitment-cv',
    false,
    5242880, -- 5 MB
    array[
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]
  )
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ======================================================== 2. path helper ====

create or replace function esme_storage_uuid_segment(p_segment text)
returns uuid
language sql
immutable
as $$
  select case
    when p_segment ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then p_segment::uuid
    else null
  end
$$;

-- ==================================================== 3. storage.objects ====
-- Path conventions:
--   media:            <asset_id>_<filename>
--   task-attachments: <committee_id>/<task_id>/<profile_id>/<filename>
--   recruitment-cv:   <profile_id>/<filename>

drop policy if exists esme_storage_media_read on storage.objects;
drop policy if exists esme_storage_media_insert on storage.objects;
drop policy if exists esme_storage_media_update on storage.objects;
drop policy if exists esme_storage_media_delete on storage.objects;

create policy esme_storage_media_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'media'
    and (
      esme_has_capability('cms.media.manage')
      or esme_has_capability('cms.content.write')
      or exists (
        select 1
        from esme_media m
        where m.storage_path = name
          and m.is_public
      )
    )
  );

create policy esme_storage_media_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'media'
    and esme_has_capability('cms.media.manage')
  );

create policy esme_storage_media_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'media'
    and esme_has_capability('cms.media.manage')
  )
  with check (
    bucket_id = 'media'
    and esme_has_capability('cms.media.manage')
  );

create policy esme_storage_media_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'media'
    and esme_has_capability('cms.media.manage')
  );

-- Task attachments: committee-scoped read for reviewers, self-scoped write for submitters.
drop policy if exists esme_storage_task_attachments_read on storage.objects;
drop policy if exists esme_storage_task_attachments_insert on storage.objects;
drop policy if exists esme_storage_task_attachments_delete on storage.objects;

create policy esme_storage_task_attachments_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'task-attachments'
    and (
      (storage.foldername(name))[3] = esme_current_profile_id()::text
      or esme_reaches_committee(
        esme_storage_uuid_segment((storage.foldername(name))[1]),
        'submissions.read'
      )
    )
  );

create policy esme_storage_task_attachments_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'task-attachments'
    and esme_has_capability('submissions.create')
    and (storage.foldername(name))[3] = esme_current_profile_id()::text
  );

create policy esme_storage_task_attachments_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'task-attachments'
    and (
      (storage.foldername(name))[3] = esme_current_profile_id()::text
      or esme_reaches_committee(
        esme_storage_uuid_segment((storage.foldername(name))[1]),
        'submissions.review'
      )
    )
  );

-- Recruitment CVs: applicant reads/writes own folder; HR/officers with registrations.read read all.
drop policy if exists esme_storage_recruitment_cv_read on storage.objects;
drop policy if exists esme_storage_recruitment_cv_insert on storage.objects;
drop policy if exists esme_storage_recruitment_cv_delete on storage.objects;

create policy esme_storage_recruitment_cv_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'recruitment-cv'
    and (
      (storage.foldername(name))[1] = esme_current_profile_id()::text
      or esme_has_capability('registrations.read')
    )
  );

create policy esme_storage_recruitment_cv_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'recruitment-cv'
    and (storage.foldername(name))[1] = esme_current_profile_id()::text
    and esme_status_grants_access(esme_current_status())
  );

create policy esme_storage_recruitment_cv_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'recruitment-cv'
    and (
      (storage.foldername(name))[1] = esme_current_profile_id()::text
      or esme_has_capability('registrations.decide')
    )
  );

-- ==================================================== 4. realtime tables ====

do $$
declare
  v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array['esme_tasks', 'esme_submissions', 'esme_registration_requests'] loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table %I', v_table);
      end if;
    end loop;
  end if;
end;
$$;

commit;
