-- Member photos (avatars, covers, post images) live in the public Storage
-- bucket `media`. The phone uploads straight to Storage with the member's own
-- access token, so the backend never holds a service-role key; it only stores
-- and validates object keys. Keys are `users/{userId}/{kind}/{uuid}.{ext}`, and
-- these policies let a member write only inside their own `users/{id}/` folder.
-- Reads need no policy: the bucket is public and served from the CDN path.
--
-- Plain Postgres (CI) has no `storage` schema, so the whole block is skipped
-- there. Safe to run again: the bucket is upserted and policies are recreated.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'storage') THEN
    RAISE NOTICE 'No storage schema; skipping media bucket setup';
    RETURN;
  END IF;

  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('media', 'media', true, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
  ON CONFLICT (id) DO UPDATE
    SET public = EXCLUDED.public,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;

  EXECUTE 'DROP POLICY IF EXISTS media_insert_own ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS media_update_own ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS media_delete_own ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS media_select_own ON storage.objects';

  EXECUTE $p$
    CREATE POLICY media_insert_own ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
      bucket_id = 'media'
      AND (storage.foldername(name))[1] = 'users'
      AND (storage.foldername(name))[2] = auth.uid()::text
    )
  $p$;
  EXECUTE $p$
    CREATE POLICY media_update_own ON storage.objects FOR UPDATE TO authenticated
    USING (
      bucket_id = 'media'
      AND (storage.foldername(name))[1] = 'users'
      AND (storage.foldername(name))[2] = auth.uid()::text
    )
    WITH CHECK (
      bucket_id = 'media'
      AND (storage.foldername(name))[1] = 'users'
      AND (storage.foldername(name))[2] = auth.uid()::text
    )
  $p$;
  EXECUTE $p$
    CREATE POLICY media_delete_own ON storage.objects FOR DELETE TO authenticated
    USING (
      bucket_id = 'media'
      AND (storage.foldername(name))[1] = 'users'
      AND (storage.foldername(name))[2] = auth.uid()::text
    )
  $p$;
  -- Storage reads the row back on upsert and delete, so those need a matching
  -- select policy. It covers only the member's own folder; everything in the
  -- bucket is publicly readable through the public URL anyway.
  EXECUTE $p$
    CREATE POLICY media_select_own ON storage.objects FOR SELECT TO authenticated
    USING (
      bucket_id = 'media'
      AND (storage.foldername(name))[1] = 'users'
      AND (storage.foldername(name))[2] = auth.uid()::text
    )
  $p$;
END $$;
