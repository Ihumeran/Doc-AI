ALTER POLICY "signed-in users read medicines"
ON public.medicines
TO authenticated
USING ((select auth.uid()) IS NOT NULL);

-- Regression checks run against actual row-level access, not policy text.
DO $$
DECLARE
  original_claims text := current_setting('request.jwt.claims', true);
  original_sub text := current_setting('request.jwt.claim.sub', true);
  visible_rows bigint;
BEGIN
  PERFORM set_config('request.jwt.claims', '{}', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO visible_rows FROM public.medicines;
  IF visible_rows <> 0 THEN
    RAISE EXCEPTION 'Medicine read regression: missing identity must see zero rows';
  END IF;
  RESET ROLE;

  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO visible_rows FROM public.medicines;
  IF visible_rows = 0 THEN
    RAISE EXCEPTION 'Medicine read regression: signed-in identity must retain catalogue access';
  END IF;
  SELECT count(*) INTO visible_rows FROM public.match_medicine('ADOL TABLETS 500MG');
  IF visible_rows <> 1 THEN
    RAISE EXCEPTION 'Medicine lookup regression: signed-in identity must receive one medicine match';
  END IF;
  RESET ROLE;

  PERFORM set_config('request.jwt.claims', coalesce(original_claims, ''), true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(original_sub, ''), true);
END
$$;