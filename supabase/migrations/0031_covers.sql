-- ============================================================================
-- 0031: a clip's cover, kept until the platforms it was sent to have taken it (ADR-151).
--
-- Two platforms take a cover after the request that chose it: Instagram fetches a Reel's cover from an address while
-- it processes the Reel (`cover_url`), and YouTube takes a Short's thumbnail only once it has processed the video
-- (`thumbnails.set`). The picture waits here, under its organisation and its publication
-- (`<org id>/<publication id>.jpg`), and is deleted once the publication ends: published, failed or cancelled.
--
-- The bucket is private and has no policy: only the service role reads or writes it, as for every table born since
-- 0017. Instagram is handed a signed address that lasts a few hours, never the bucket.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('covers', 'covers', false, 2097152, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;
