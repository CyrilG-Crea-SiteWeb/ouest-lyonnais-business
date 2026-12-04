/**
 * Slides « Rapport d'activité » (.pptx) pour la présentation des réunions :
 *  - annuel : année OLB (1er juin → 31 mai) comparée à l'année OLB précédente ;
 *  - mensuel : un mois comparé au mois précédent (M-1).
 *
 * Indicateurs (rattachés à la date de réunion = semaines.date_fin) :
 *  - Les recommandations : reco interne + reco externe (nombre de saisies) ;
 *  - Thank U for Pépettes : somme des montants « merci pour le business » ;
 *  - Bugne à Bugne : tête-à-tête, 1 par participant (1 si aucun participant).
 */
import { supabase } from "@/integrations/supabase/client";
import { fetchAll, fetchAllIn } from "@/lib/supabase-fetch-all";

export const MOIS_FR = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
];

export type StatsActivite = { recos: number; pepettes: number; bugne: number };

/** Plage de dates de réunion incluse, au format AAAA-MM-JJ. */
type Plage = { debut: string; fin: string };

const pad = (n: number) => String(n).padStart(2, "0");
const dernierJour = (annee: number, mois1a12: number) => new Date(annee, mois1a12, 0).getDate();

/** Année OLB qui commence le 1er juin de `anneeDebut`. */
export const plageAnneeOlb = (anneeDebut: number): Plage => ({
  debut: `${anneeDebut}-06-01`,
  fin: `${anneeDebut + 1}-05-31`,
});

/** Mois civil, `moisKey` au format AAAA-MM. */
export const plageMois = (moisKey: string): Plage => {
  const [a, m] = moisKey.split("-").map(Number);
  return { debut: `${moisKey}-01`, fin: `${moisKey}-${pad(dernierJour(a, m))}` };
};

/** Mois précédent d'une clé AAAA-MM. */
export const moisPrecedent = (moisKey: string) => {
  const [a, m] = moisKey.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${pad(m - 1)}`;
};

/** Agrège les 3 indicateurs sur les semaines dont la réunion tombe dans la plage. */
export async function calculerStatsActivite(plage: Plage): Promise<StatsActivite> {
  const semaines = await fetchAll<{ id: number }>((from, to) =>
    supabase
      .from("semaines")
      .select("id")
      .gte("date_fin", plage.debut)
      .lte("date_fin", plage.fin)
      .order("id")
      .range(from, to),
  );
  const stats: StatsActivite = { recos: 0, pepettes: 0, bugne: 0 };
  if (semaines.length === 0) return stats;

  type Row = { id: number; type: string; montant: number | null };
  const recos = await fetchAllIn<Row, number>(
    semaines.map((s) => s.id),
    (ids, from, to) =>
      supabase
        .from("recommandations")
        .select("id, type, montant")
        .in("semaine_id", ids)
        .order("id")
        .range(from, to),
  );

  const teteIds: number[] = [];
  for (const r of recos) {
    if (r.type === "reco_interne" || r.type === "reco_externe") stats.recos += 1;
    else if (r.type === "merci_business") stats.pepettes += Number(r.montant ?? 0);
    else if (r.type === "tete_a_tete") teteIds.push(r.id);
  }

  // Tête-à-tête : 1 par participant (1 par défaut pour une saisie sans participant).
  const participants = await fetchAllIn<{ recommandation_id: number; membre_id: string }, number>(
    teteIds,
    (ids, from, to) =>
      supabase
        .from("reco_participants")
        .select("recommandation_id, membre_id")
        .in("recommandation_id", ids)
        .order("recommandation_id")
        .order("membre_id")
        .range(from, to),
  );
  const parReco = new Map<number, number>();
  participants.forEach((p) =>
    parReco.set(p.recommandation_id, (parReco.get(p.recommandation_id) ?? 0) + 1),
  );
  stats.bugne = teteIds.reduce((acc, id) => acc + Math.max(parReco.get(id) ?? 0, 1), 0);

  // Arrondi au centime (évite les artefacts de somme flottante).
  stats.pepettes = Math.round(stats.pepettes * 100) / 100;
  return stats;
}

// --- Mise en forme ------------------------------------------------------------

// Espaces fines insécables d'Intl → espace simple (glyphe absent de certaines polices).
const espaces = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");
const nombre = (n: number) => espaces(new Intl.NumberFormat("fr-FR").format(n));
const euros = (n: number, decimales: boolean) =>
  espaces(
    new Intl.NumberFormat("fr-FR", {
      minimumFractionDigits: decimales ? 2 : 0,
      maximumFractionDigits: decimales ? 2 : 0,
    }).format(n),
  ) + " €";

// --- Génération du .pptx ------------------------------------------------------

const TEAL = "006875";
const ORANGE = "F6A000";
const POLICE = "Comfortaa";

type LigneSlide = {
  icone: string;
  libelle: string;
  valeur: string;
  /** Ex. « 2024-25 » ou « M-1 ». */
  refLibelle: string;
  refValeur: string;
};

async function genererSlide(opts: {
  titre: [string, string];
  lignes: LigneSlide[];
  fileName: string;
}) {
  // Import dynamique : la librairie n'est chargée qu'au clic, côté navigateur.
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; // 13,33 x 7,5 pouces (16:9)
  pptx.title = `${opts.titre[0]} ${opts.titre[1]}`;
  pptx.company = "Ouest Lyonnais Business";

  const slide = pptx.addSlide();
  slide.background = { color: "FFFFFF" };

  // Bandeau titre
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 13.333,
    h: 1.5,
    fill: { color: TEAL },
    line: { color: TEAL },
  });
  slide.addText([{ text: opts.titre[0], options: { breakLine: true } }, { text: opts.titre[1] }], {
    x: 0.5,
    y: 0.05,
    w: 12.333,
    h: 1.4,
    align: "center",
    valign: "middle",
    fontFace: POLICE,
    fontSize: 36,
    color: ORANGE,
    lineSpacingMultiple: 0.95,
  });
  slide.addText("Ouest Lyonnais Business", {
    x: 10.3,
    y: 0.05,
    w: 2.95,
    h: 0.3,
    align: "right",
    fontFace: "Calibri",
    fontSize: 10,
    bold: true,
    italic: true,
    color: "FFFFFF",
  });

  // 3 indicateurs
  opts.lignes.forEach((l, i) => {
    const y = 2.0 + i * 1.75;
    slide.addText(l.icone, {
      x: 0.8,
      y,
      w: 1.9,
      h: 1.3,
      align: "center",
      valign: "middle",
      fontSize: 54,
    });
    const style = { fontFace: POLICE, italic: true, color: TEAL };
    slide.addText(
      [
        { text: `${l.libelle} : `, options: { ...style, fontSize: 32 } },
        { text: l.valeur, options: { ...style, fontSize: 32, bold: true, breakLine: true } },
        { text: `      (${l.refLibelle} : `, options: { ...style, fontSize: 28 } },
        { text: l.refValeur, options: { ...style, fontSize: 28, bold: true } },
        { text: ")", options: { ...style, fontSize: 28 } },
      ],
      { x: 3.4, y, w: 9.5, h: 1.3, valign: "middle", margin: 0 },
    );
  });

  await pptx.writeFile({ fileName: opts.fileName });
}

/** Slide annuelle : année OLB `anneeDebut`-`anneeDebut+1` vs l'année OLB précédente. */
export async function exportRapportAnnuelPptx(anneeDebut: number) {
  const [courant, precedent] = await Promise.all([
    calculerStatsActivite(plageAnneeOlb(anneeDebut)),
    calculerStatsActivite(plageAnneeOlb(anneeDebut - 1)),
  ]);
  const ref = `${anneeDebut - 1}-${String(anneeDebut).slice(2)}`; // ex. 2024-25
  await genererSlide({
    titre: ["RAPPORT D'ACTIVITÉ ANNUEL", `Juin ${anneeDebut} au 31 Mai ${anneeDebut + 1}`],
    lignes: [
      {
        icone: "🗣️",
        libelle: "Les recommandations",
        valeur: nombre(courant.recos),
        refLibelle: ref,
        refValeur: nombre(precedent.recos),
      },
      {
        icone: "🚀",
        libelle: "Thank U for Pépettes",
        valeur: euros(courant.pepettes, false),
        refLibelle: ref,
        refValeur: euros(precedent.pepettes, false),
      },
      {
        icone: "🤼",
        libelle: "Bugne à Bugne",
        valeur: nombre(courant.bugne),
        refLibelle: ref,
        refValeur: nombre(precedent.bugne),
      },
    ],
    fileName: `rapport-activite-annuel-OLB-${anneeDebut}-${anneeDebut + 1}.pptx`,
  });
  return courant;
}

/** Slide mensuelle : mois `moisKey` (AAAA-MM) vs mois précédent (M-1). */
export async function exportRapportMensuelPptx(moisKey: string) {
  const [courant, precedent] = await Promise.all([
    calculerStatsActivite(plageMois(moisKey)),
    calculerStatsActivite(plageMois(moisPrecedent(moisKey))),
  ]);
  const [a, m] = moisKey.split("-").map(Number);
  await genererSlide({
    titre: ["RAPPORT D'ACTIVITÉ", `${MOIS_FR[m - 1].toUpperCase()} ${a}`],
    lignes: [
      {
        icone: "🗣️",
        libelle: "Les recommandations",
        valeur: nombre(courant.recos),
        refLibelle: "M-1",
        refValeur: nombre(precedent.recos),
      },
      {
        icone: "🚀",
        libelle: "Thank U for Pépettes",
        valeur: euros(courant.pepettes, true),
        refLibelle: "M-1",
        refValeur: euros(precedent.pepettes, true),
      },
      {
        icone: "🤼",
        libelle: "Bugne à Bugne",
        valeur: nombre(courant.bugne),
        refLibelle: "M-1",
        refValeur: nombre(precedent.bugne),
      },
    ],
    fileName: `rapport-activite-OLB-${moisKey}.pptx`,
  });
  return courant;
}
