-- Close the RPC endpoints on the two trigger functions.
--
-- PostgREST publishes every function in the `public` schema as a callable
-- endpoint, so archive_deleted_transaction() and block_extra_signups() were
-- both reachable at /rest/v1/rpc/<name> — and both are SECURITY DEFINER, which
-- makes that combination worth closing. Neither is meant to be called by
-- anything except its trigger. Flagged by Supabase's own database linter
-- (0028/0029) after migrations 003 and 005 landed.
--
-- Safe: PostgreSQL checks EXECUTE on a trigger function at CREATE TRIGGER time,
-- not each time the trigger fires, so revoking here does not stop them working.
-- Verified after applying, by deleting a row and confirming it still reached
-- the recycle bin.

revoke execute on function public.archive_deleted_transaction() from public, anon, authenticated;
revoke execute on function public.block_extra_signups() from public, anon, authenticated;
