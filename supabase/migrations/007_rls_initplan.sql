-- Wrap auth.uid() in a scalar subquery inside every RLS policy.
--
-- Postgres treats a bare auth.uid() in a policy as volatile-ish and re-evaluates
-- it once per row; wrapping it as (select auth.uid()) lets the planner hoist it
-- into an InitPlan and evaluate it exactly once per statement. This is the
-- auth_rls_initplan lint from the Supabase database linter, raised against all
-- five policies.
--
-- THIS CHANGES PERFORMANCE ONLY. Every policy keeps the same command, the same
-- `authenticated` role, and the same predicate. (select auth.uid()) returns the
-- identical value to auth.uid() for the duration of a statement, so nothing
-- about who can see or write which rows changes. If you are reviewing this as a
-- security diff, the thing to check is that each predicate below is still
-- `= user_id` and each policy is still `to authenticated` — nothing else moved.
--
-- Note this is a real correctness-preserving rewrite, not a cosmetic one: at 32
-- rows the difference is unmeasurable, but the policies are on the read path for
-- every query the app makes, so it costs nothing to be right.

-- transactions -------------------------------------------------------------

drop policy if exists transactions_select_own on public.transactions;
create policy transactions_select_own on public.transactions
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists transactions_insert_own on public.transactions;
create policy transactions_insert_own on public.transactions
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists transactions_update_own on public.transactions;
create policy transactions_update_own on public.transactions
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists transactions_delete_own on public.transactions;
create policy transactions_delete_own on public.transactions
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- transactions_archive ------------------------------------------------------
--
-- Still SELECT-only, deliberately. Nothing reachable from the browser may empty
-- the recycle bin, including a compromised session; the after-delete trigger is
-- security definer and fills it regardless. Do not add write policies here.

drop policy if exists transactions_archive_select_own on public.transactions_archive;
create policy transactions_archive_select_own on public.transactions_archive
  for select to authenticated
  using ((select auth.uid()) = user_id);
