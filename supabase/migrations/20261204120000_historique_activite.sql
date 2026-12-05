-- ============================================================
-- Table `historique_activite` : totaux annuels saisis par un admin
--
-- Contexte :
--   La slide « Rapport d'activité annuel » compare l'année OLB (1er juin →
--   31 mai) à l'année précédente. Les années antérieures au lancement de
--   l'application n'ont pas de recommandations en base : un admin saisit
--   leurs totaux ici.
--
-- Règle : quand une année a une ligne ici, ses totaux REMPLACENT le calcul
--   automatique à partir de `recommandations` (le total admin fait foi).
--
-- Colonnes :
--   - annee_olb        : année du 1er juin (2025 = juin 2025 → mai 2026) ;
--   - nb_recos         : recos internes + externes ;
--   - montant_pepettes : total des « merci pour le business » (€) ;
--   - nb_bugne         : tête-à-tête (1 par participant).
--
-- Sécurité (RLS) : lecture par tout membre connecté, écriture admin seul.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.historique_activite (
  annee_olb        integer PRIMARY KEY CHECK (annee_olb BETWEEN 2000 AND 2100),
  nb_recos         integer        NOT NULL DEFAULT 0 CHECK (nb_recos >= 0),
  montant_pepettes numeric(12, 2) NOT NULL DEFAULT 0 CHECK (montant_pepettes >= 0),
  nb_bugne         integer        NOT NULL DEFAULT 0 CHECK (nb_bugne >= 0),
  updated_at       timestamptz    NOT NULL DEFAULT now(),
  updated_by       uuid REFERENCES public.membres(id) ON DELETE SET NULL DEFAULT auth.uid()
);

COMMENT ON TABLE public.historique_activite IS
  'Totaux annuels (année OLB juin → mai) saisis par un admin ; remplacent le calcul automatique du rapport d''activité.';

ALTER TABLE public.historique_activite ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS historique_activite_select ON public.historique_activite;
CREATE POLICY historique_activite_select ON public.historique_activite
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS historique_activite_insert ON public.historique_activite;
CREATE POLICY historique_activite_insert ON public.historique_activite
  FOR INSERT TO authenticated WITH CHECK (public.est_admin());

DROP POLICY IF EXISTS historique_activite_update ON public.historique_activite;
CREATE POLICY historique_activite_update ON public.historique_activite
  FOR UPDATE TO authenticated USING (public.est_admin()) WITH CHECK (public.est_admin());

DROP POLICY IF EXISTS historique_activite_delete ON public.historique_activite;
CREATE POLICY historique_activite_delete ON public.historique_activite
  FOR DELETE TO authenticated USING (public.est_admin());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.historique_activite TO authenticated;
