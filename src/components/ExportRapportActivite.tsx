import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Download, Loader2, Presentation, Trophy } from "lucide-react";
import { toast } from "sonner";
import {
  MOIS_FR,
  exportPodiumPptx,
  exportRapportAnnuelPptx,
  exportRapportCompletPptx,
  exportRapportMensuelPptx,
} from "@/lib/export-rapport-activite";
import { useHistoriqueActivite } from "@/hooks/use-historique-activite";

const pad = (n: number) => String(n).padStart(2, "0");
const anneeOlbCourante = () => {
  const now = new Date();
  return now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;
};
const moisCourant = () => {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
};

type Export = "annuel" | "mensuel" | "podium" | "complet";

/**
 * Génère les 3 slides « Rapport d'activité » des réunions (.pptx) :
 * annuel (année OLB vs précédente), mensuel (mois vs M-1) et podium du mois,
 * séparément ou dans un seul fichier.
 */
export function ExportRapportActivite() {
  const [anneeOlb, setAnneeOlb] = useState(String(anneeOlbCourante()));
  const [mois, setMois] = useState(moisCourant());
  const [enCours, setEnCours] = useState<Export | null>(null);

  // Première réunion connue : borne basse des listes de mois / années.
  const { data: premiereDate } = useQuery({
    queryKey: ["rapport-activite", "premiere-semaine"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("semaines")
        .select("date_fin")
        .order("date_fin", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data?.date_fin ?? null;
    },
  });

  const { data: historique = [] } = useHistoriqueActivite();

  const anneesOptions = useMemo(() => {
    const fin = anneeOlbCourante();
    let debut = fin - 1;
    if (premiereDate) {
      const a = Number(premiereDate.slice(0, 4));
      debut = Math.min(debut, Number(premiereDate.slice(5, 7)) >= 6 ? a : a - 1);
    }
    // Années dont les totaux ont été saisis par un admin.
    historique.forEach((h) => (debut = Math.min(debut, h.annee_olb)));
    const out: number[] = [];
    for (let a = fin; a >= debut; a--) out.push(a);
    return out;
  }, [premiereDate, historique]);

  const moisOptions = useMemo(() => {
    const out: { key: string; label: string }[] = [];
    const now = new Date();
    const borne = premiereDate?.slice(0, 7) ?? "";
    for (let i = 0; i < 120; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
      if (i >= 12 && key < borne) break; // au moins 12 mois proposés
      out.push({ key, label: `${MOIS_FR[d.getMonth()]} ${d.getFullYear()}` });
    }
    return out;
  }, [premiereDate]);

  const lancer = async (kind: Export) => {
    setEnCours(kind);
    try {
      if (kind === "annuel") await exportRapportAnnuelPptx(Number(anneeOlb));
      else if (kind === "mensuel") await exportRapportMensuelPptx(mois);
      else if (kind === "podium") await exportPodiumPptx(mois);
      else await exportRapportCompletPptx(Number(anneeOlb), mois);
      toast.success(kind === "complet" ? "PowerPoint généré (3 slides)." : "Slide générée.");
    } catch (e) {
      toast.error((e as { message?: string })?.message ?? "Erreur d'export");
    } finally {
      setEnCours(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Presentation className="h-4 w-4" />
          Rapport d'activité (PowerPoint)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Annuel — année OLB (juin → mai)</Label>
            <Select value={anneeOlb} onValueChange={setAnneeOlb}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {anneesOptions.map((a) => (
                  <SelectItem key={a} value={String(a)}>
                    {a}-{a + 1}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={() => lancer("annuel")} disabled={enCours !== null}>
            {enCours === "annuel" ? <Loader2 className="h-4 w-4 animate-spin" /> : ".pptx"}
          </Button>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Mensuel — mois comparé à M-1</Label>
            <Select value={mois} onValueChange={setMois}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {moisOptions.map((m) => (
                  <SelectItem key={m.key} value={m.key}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={() => lancer("mensuel")} disabled={enCours !== null}>
            {enCours === "mensuel" ? <Loader2 className="h-4 w-4 animate-spin" /> : ".pptx"}
          </Button>
        </div>

        <Button
          variant="outline"
          onClick={() => lancer("podium")}
          disabled={enCours !== null}
          className="w-full"
        >
          {enCours === "podium" ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <Trophy className="h-4 w-4 mr-2" />
          )}
          Podium du mois choisi (.pptx)
        </Button>

        <Button onClick={() => lancer("complet")} disabled={enCours !== null} className="w-full">
          {enCours === "complet" ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <Download className="h-4 w-4 mr-2" />
          )}
          Les 3 slides dans un seul fichier
        </Button>

        <p className="text-xs text-muted-foreground">
          Recommandations = recos internes + externes · Pépettes = mercis pour le business · Bugne à
          Bugne = tête-à-tête (1 par participant). Mois rattaché à la date de réunion.
        </p>
      </CardContent>
    </Card>
  );
}
