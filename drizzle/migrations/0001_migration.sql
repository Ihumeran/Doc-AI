CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE TABLE public.medicines (
  reg_no text PRIMARY KEY,
  name text NOT NULL,
  pack text NOT NULL DEFAULT '',
  price_omr numeric(10,3) NOT NULL,
  source text NOT NULL DEFAULT 'Oman MOH approved price list (5-1-2024)'
);
GRANT SELECT ON public.medicines TO authenticated;
GRANT ALL ON public.medicines TO service_role;
ALTER TABLE public.medicines ENABLE ROW LEVEL SECURITY;
CREATE POLICY "signed-in users read medicines" ON public.medicines FOR SELECT TO authenticated USING (true);
CREATE INDEX medicines_name_trgm ON public.medicines USING gin (name extensions.gin_trgm_ops);

CREATE OR REPLACE FUNCTION public.match_medicine(q text)
RETURNS TABLE(reg_no text, name text, pack text, price_omr numeric, source text)
LANGUAGE sql STABLE SET search_path = public, extensions AS $$
  SELECT m.reg_no, m.name, m.pack, m.price_omr, m.source FROM public.medicines m
  WHERE m.name ILIKE '%' || split_part(upper(q), ' ', 1) || '%'
  ORDER BY extensions.similarity(m.name, upper(q)) DESC, m.price_omr ASC
  LIMIT 1
$$;
GRANT EXECUTE ON FUNCTION public.match_medicine(text) TO authenticated;