import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type HistoriqueRow = {
  annee_olb: number;
  nb_recos: number;
  montant_pepettes: number;
  nb_bugne: number;
};

export const HISTORIQUE_QUERY_KEY = ["historique_activite"] as const;

/** Totaux annuels saisis par un admin (vide si la migration n'est pas appliquée). */
export function useHistoriqueActivite() {
  return useQuery({
    queryKey: HISTORIQUE_QUERY_KEY,
    queryFn: async (): Promise<HistoriqueRow[]> => {
      const { data, error } = await supabase
        .from("historique_activite")
        .select("annee_olb, nb_recos, montant_pepettes, nb_bugne")
        .order("annee_olb", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((r) => ({ ...r, montant_pepettes: Number(r.montant_pepettes) }));
    },
  });
}
