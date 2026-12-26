-- TRIAL ONLY, never merged and never applied anywhere: shows that the e2e job
-- goes red on a migration that fails.
do $$ begin raise exception 'trial: this migration always fails'; end $$;
