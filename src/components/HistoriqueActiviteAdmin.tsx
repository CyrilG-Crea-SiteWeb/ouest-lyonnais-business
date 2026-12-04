import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { HISTORIQUE_QUERY_KEY, useHistoriqueActivite } from "@/hooks/use-historique-activite";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { History, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

const anneeOlbCourante = () => {
  const now = new Date();
  return now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
};
const euros = (n: number) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n);
const entier = (s: string) => {
  const n = Number(s.replace(/\s/g, ""));
  return Number.isInteger(n) && n >= 0 ? n : null;
};

/**
 * Saisie (admin) des totaux d'une année OLB passée, pour la slide « Rapport
 * d'activité annuel ». Un total saisi remplace le calcul automatique.
 */
export function HistoriqueActiviteAdmin() {
  const qc = useQueryClient();
  const { data: lignes = [], error } = useHistoriqueActivite();
  const [annee, setAnnee] = useState(String(anneeOlbCourante() - 1));
  const [recos, setRecos] = useState("");
  const [pepettes, setPepettes] = useState("");
  const [bugne, setBugne] = useState("");

  // Années proposées : les 10 dernières années OLB, plus celles déjà saisies.
  const options = useMemo(() => {
    const set = new Set<number>();
    for (let a = anneeOlbCourante(); a > anneeOlbCourante() - 10; a--) set.add(a);
    lignes.forEach((l) => set.add(l.annee_olb));
    return Array.from(set).sort((x, y) => y - x);
  }, [lignes]);

  const existante = lignes.find((l) => l.annee_olb === Number(annee));

  // Pré-remplit le formulaire avec la saisie existante de l'année choisie.
  useEffect(() => {
    setRecos(existante ? String(existante.nb_recos) : "");
    setPepettes(existante ? String(existante.montant_pepettes).replace(".", ",") : "");
    setBugne(existante ? String(existante.nb_bugne) : "");
  }, [existante]);

  const invalider = () => qc.invalidateQueries({ queryKey: HISTORIQUE_QUERY_KEY });

  const enregistrer = useMutation({
    mutationFn: async () => {
      const nbRecos = entier(recos);
      const nbBugne = entier(bugne);
      const montant = Number(pepettes.replace(/\s/g, "").replace(",", "."));
      if (nbRecos === null) throw new Error("Nombre de recommandations invalide");
      if (nbBugne === null) throw new Error("Nombre de Bugne à Bugne invalide");
      if (!Number.isFinite(montant) || montant < 0) throw new Error("Montant invalide");
      const { error } = await supabase.from("historique_activite").upsert({
        annee_olb: Number(annee),
        nb_recos: nbRecos,
        montant_pepettes: Math.round(montant * 100) / 100,
        nb_bugne: nbBugne,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`Totaux ${annee}-${Number(annee) + 1} enregistrés`);
      invalider();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });

  const supprimer = useMutation({
    mutationFn: async (a: number) => {
      const { error } = await supabase.from("historique_activite").delete().eq("annee_olb", a);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Saisie supprimée : retour au calcul automatique");
      invalider();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erreur"),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="h-4 w-4" />
          Historique annuel (admin)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Totaux d'une année OLB (juin → mai) antérieure à l'application. Ils remplacent le calcul
          automatique dans la slide « Rapport d'activité annuel ».
        </p>
        {error && (
          <p className="text-xs text-destructive">
            Table d'historique indisponible : la migration n'est peut-être pas encore appliquée.
          </p>
        )}

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            enregistrer.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label className="text-xs">Année OLB</Label>
            <Select value={annee} onValueChange={setAnnee}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((a) => (
                  <SelectItem key={a} value={String(a)}>
                    {a}-{a + 1}
                    {lignes.some((l) => l.annee_olb === a) ? " · saisie" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="h-recos" className="text-xs">
                Recos
              </Label>
              <Input
                id="h-recos"
                inputMode="numeric"
                value={recos}
                onChange={(e) => setRecos(e.target.value)}
                placeholder="0"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="h-pepettes" className="text-xs">
                Pépettes (€)
              </Label>
              <Input
                id="h-pepettes"
                inputMode="decimal"
                value={pepettes}
                onChange={(e) => setPepettes(e.target.value)}
                placeholder="0,00"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="h-bugne" className="text-xs">
                Bugne à Bugne
              </Label>
              <Input
                id="h-bugne"
                inputMode="numeric"
                value={bugne}
                onChange={(e) => setBugne(e.target.value)}
                placeholder="0"
              />
            </div>
          </div>
          <Button type="submit" className="w-full" disabled={enregistrer.isPending}>
            {enregistrer.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Enregistrer"}
          </Button>
        </form>

        {lignes.length > 0 && (
          <div className="divide-y rounded-lg border text-sm">
            {lignes.map((l) => (
              <div key={l.annee_olb} className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">
                    {l.annee_olb}-{l.annee_olb + 1}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {l.nb_recos} recos · {euros(l.montant_pepettes)} · {l.nb_bugne} bugne
                  </div>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                  aria-label={`Supprimer la saisie ${l.annee_olb}-${l.annee_olb + 1}`}
                  disabled={supprimer.isPending}
                  onClick={() => supprimer.mutate(l.annee_olb)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
