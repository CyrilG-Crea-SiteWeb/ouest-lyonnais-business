/**
 * Slides « Rapport d'activité » (.pptx) pour la présentation des réunions :
 *  - annuel : année OLB (1er juin → 31 mai) comparée à l'année OLB précédente ;
 *  - mensuel : un mois comparé au mois précédent entier (M-1) ;
 *  - podium : top 3 des membres du mois, jusqu'à la dernière réunion passée.
 *
 * Annuel : si un admin a saisi les totaux d'une année (table
 * `historique_activite`), ils remplacent le calcul automatique.
 *
 * Indicateurs globaux (rattachés à la date de réunion = semaines.date_fin) :
 *  - Les recommandations : reco interne + reco externe (nombre de saisies) ;
 *  - Thank U for Pépettes : somme des montants « merci pour le business » ;
 *  - Bugne à Bugne : tête-à-tête, 1 par participant (1 si aucun participant).
 *
 * Crédit par membre (podium) :
 *  - Recos : l'auteur de la reco (membre_id) ;
 *  - € générés : le membre remercié (membre_cible_id), qui a apporté le business ;
 *  - Bugne à Bugne : chaque présent (auteur + participants) marque 1 point.
 */
import type PptxGenJS from "pptxgenjs";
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

/** Plage de dates de réunion incluse, au format AAAA-MM-JJ. */
type Plage = { debut: string; fin: string };

const pad = (n: number) => String(n).padStart(2, "0");
const dernierJour = (annee: number, mois1a12: number) => new Date(annee, mois1a12, 0).getDate();
const aujourdhui = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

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

// --- 1. Chargement des données -----------------------------------------------

type RecoRow = {
  id: number;
  type: string;
  montant: number | null;
  membre_id: string;
  membre_cible_id: string | null;
};
type Activite = {
  /** Dates de réunion (date_fin) des semaines de la plage, triées. */
  datesReunion: string[];
  recos: RecoRow[];
  /** recommandation_id → membres participants (tête-à-tête). */
  participants: Map<number, string[]>;
};

/** Recos des semaines dont la réunion tombe dans la plage, avec participants. */
async function chargerActivite(plage: Plage): Promise<Activite> {
  const semaines = await fetchAll<{ id: number; date_fin: string }>((from, to) =>
    supabase
      .from("semaines")
      .select("id, date_fin")
      .gte("date_fin", plage.debut)
      .lte("date_fin", plage.fin)
      .order("id")
      .range(from, to),
  );
  const participants = new Map<number, string[]>();
  if (semaines.length === 0) return { datesReunion: [], recos: [], participants };

  const recos = await fetchAllIn<RecoRow, number>(
    semaines.map((s) => s.id),
    (ids, from, to) =>
      supabase
        .from("recommandations")
        .select("id, type, montant, membre_id, membre_cible_id")
        .in("semaine_id", ids)
        .order("id")
        .range(from, to),
  );

  const teteIds = recos.filter((r) => r.type === "tete_a_tete").map((r) => r.id);
  const rows = await fetchAllIn<{ recommandation_id: number; membre_id: string }, number>(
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
  rows.forEach((p) => {
    const arr = participants.get(p.recommandation_id) ?? [];
    arr.push(p.membre_id);
    participants.set(p.recommandation_id, arr);
  });

  return { datesReunion: semaines.map((s) => s.date_fin).sort(), recos, participants };
}

// --- 2. Indicateurs globaux ---------------------------------------------------

export type StatsActivite = { recos: number; pepettes: number; bugne: number };

function statsGlobales(a: Activite): StatsActivite {
  const stats: StatsActivite = { recos: 0, pepettes: 0, bugne: 0 };
  for (const r of a.recos) {
    if (r.type === "reco_interne" || r.type === "reco_externe") stats.recos += 1;
    else if (r.type === "merci_business") stats.pepettes += Number(r.montant ?? 0);
    else if (r.type === "tete_a_tete")
      stats.bugne += Math.max(a.participants.get(r.id)?.length ?? 0, 1);
  }
  // Arrondi au centime (évite les artefacts de somme flottante).
  stats.pepettes = Math.round(stats.pepettes * 100) / 100;
  return stats;
}

export async function calculerStatsActivite(plage: Plage) {
  return statsGlobales(await chargerActivite(plage));
}

/**
 * Totaux d'une année OLB : le total saisi par un admin dans
 * `historique_activite` fait foi ; à défaut, calcul à partir des recos.
 */
export async function statsAnneeOlb(anneeDebut: number): Promise<StatsActivite> {
  const { data, error } = await supabase
    .from("historique_activite")
    .select("nb_recos, montant_pepettes, nb_bugne")
    .eq("annee_olb", anneeDebut)
    .maybeSingle();
  // Erreur (ex. migration pas encore appliquée) : on retombe sur le calcul.
  if (!error && data) {
    return {
      recos: data.nb_recos,
      pepettes: Number(data.montant_pepettes),
      bugne: data.nb_bugne,
    };
  }
  return calculerStatsActivite(plageAnneeOlb(anneeDebut));
}

// --- 3. Podium ----------------------------------------------------------------

type MembreNom = { id: string; prenom: string; nom: string; statut: string };
/** Une marche du podium : les membres ex aequo et leur score. */
type Marche = { noms: string[]; score: number };

/** Top 3 des scores distincts (> 0), ex aequo regroupés. */
function top3(scores: Map<string, number>, nomDe: (id: string) => string): Marche[] {
  const parScore = new Map<number, string[]>();
  scores.forEach((score, id) => {
    if (score <= 0) return;
    const arr = parScore.get(score) ?? [];
    arr.push(nomDe(id));
    parScore.set(score, arr);
  });
  return Array.from(parScore.entries())
    .sort((x, y) => y[0] - x[0])
    .slice(0, 3)
    .map(([score, noms]) => ({ score, noms: noms.sort((x, y) => x.localeCompare(y, "fr")) }));
}

/**
 * Nom affiché : prénom, complété de l'initiale du nom (ou du nom entier) quand
 * plusieurs membres actifs ou cités partagent ce prénom.
 */
function fabriqueNoms(membres: MembreNom[], cites: Set<string>) {
  const pertinents = membres.filter((m) => m.statut === "actif" || cites.has(m.id));
  const norm = (s: string) => s.trim().toLocaleLowerCase("fr");
  const parPrenom = new Map<string, MembreNom[]>();
  pertinents.forEach((m) => {
    const arr = parPrenom.get(norm(m.prenom)) ?? [];
    arr.push(m);
    parPrenom.set(norm(m.prenom), arr);
  });
  const parId = new Map(membres.map((m) => [m.id, m]));
  return (id: string) => {
    const m = parId.get(id);
    if (!m) return "?";
    const homonymes = parPrenom.get(norm(m.prenom)) ?? [];
    if (homonymes.length <= 1) return m.prenom.trim();
    const initiale = (x: MembreNom) => x.nom.trim().charAt(0).toUpperCase();
    const memeInitiale = homonymes.filter((h) => initiale(h) === initiale(m)).length > 1;
    return `${m.prenom.trim()} ${memeInitiale ? m.nom.trim() : initiale(m)}`;
  };
}

type Podium = { recos: Marche[]; euros: Marche[]; bugne: Marche[] };

async function calculerPodium(a: Activite): Promise<Podium> {
  const recos = new Map<string, number>();
  const euros = new Map<string, number>();
  const bugne = new Map<string, number>();
  const ajoute = (m: Map<string, number>, id: string | null, n: number) => {
    if (id) m.set(id, (m.get(id) ?? 0) + n);
  };
  for (const r of a.recos) {
    if (r.type === "reco_interne" || r.type === "reco_externe") ajoute(recos, r.membre_id, 1);
    else if (r.type === "merci_business") ajoute(euros, r.membre_cible_id, Number(r.montant ?? 0));
    else if (r.type === "tete_a_tete") {
      // Chaque présent marque 1 point (auteur + participants, sans doublon).
      const presents = new Set([r.membre_id, ...(a.participants.get(r.id) ?? [])]);
      if (presents.size === 1 && r.membre_cible_id) presents.add(r.membre_cible_id);
      presents.forEach((id) => ajoute(bugne, id, 1));
    }
  }
  euros.forEach((v, k) => euros.set(k, Math.round(v)));

  const membres = await fetchAll<MembreNom>((from, to) =>
    supabase.from("membres").select("id, prenom, nom, statut").order("id").range(from, to),
  );
  const cites = new Set([...recos.keys(), ...euros.keys(), ...bugne.keys()]);
  const nomDe = fabriqueNoms(membres, cites);
  return { recos: top3(recos, nomDe), euros: top3(euros, nomDe), bugne: top3(bugne, nomDe) };
}

// --- 4. Mise en forme ---------------------------------------------------------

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

/** « A », « A & B », « A, B & C ». */
const listeNoms = (noms: string[]) =>
  noms.length <= 1 ? (noms[0] ?? "") : `${noms.slice(0, -1).join(", ")} & ${noms.at(-1)}`;

/** Évolution vers la référence : flèche, pourcentage et couleur. */
function evolution(courant: number, reference: number) {
  if (courant === reference) return { texte: "= 0 %", couleur: GRIS };
  const hausse = courant > reference;
  const fleche = hausse ? "▲" : "▼";
  const couleur = hausse ? VERT : ROUGE;
  if (reference === 0) return { texte: fleche, couleur };
  const pct = Math.round(((courant - reference) / reference) * 100);
  return { texte: `${fleche} ${pct > 0 ? "+" : ""}${nombre(pct)} %`, couleur };
}

const dateLongue = (iso: string) => {
  const [a, m, j] = iso.split("-").map(Number);
  return `${j === 1 ? "1er" : j} ${MOIS_FR[m - 1]} ${a}`;
};

// --- 5. Génération du .pptx ---------------------------------------------------

const TEAL = "006875";
const TEAL_CLAIR = "0097A7";
const ORANGE = "F6A000";
const VERT = "2E7D32";
const ROUGE = "C62828";
const GRIS = "757575";
const POLICE = "Comfortaa";

async function nouvellePresentation(titre: string) {
  // Import dynamique : la librairie n'est chargée qu'au clic, côté navigateur.
  const { default: Pptx } = await import("pptxgenjs");
  const pptx = new Pptx();
  pptx.layout = "LAYOUT_WIDE"; // 13,33 x 7,5 pouces (16:9)
  pptx.title = titre;
  pptx.company = "Ouest Lyonnais Business";
  return pptx;
}

function bandeau(pptx: PptxGenJS, slide: PptxGenJS.Slide, lignes: string[], hauteur = 1.5) {
  slide.background = { color: "FFFFFF" };
  slide.addShape(pptx.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 13.333,
    h: hauteur,
    fill: { color: TEAL },
    line: { color: TEAL },
  });
  slide.addText(
    lignes.map((t, i) => ({ text: t, options: { breakLine: i < lignes.length - 1 } })),
    {
      x: 0.5,
      y: 0.05,
      w: 12.333,
      h: hauteur - 0.1,
      align: "center",
      valign: "middle",
      fontFace: POLICE,
      fontSize: 36,
      color: ORANGE,
      lineSpacingMultiple: 0.95,
    },
  );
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
}

type LigneIndicateur = {
  icone: string;
  libelle: string;
  courant: number;
  reference: number;
  format: (n: number) => string;
};

function slideIndicateurs(
  pptx: PptxGenJS,
  titre: [string, string],
  refLibelle: string,
  lignes: LigneIndicateur[],
) {
  const slide = pptx.addSlide();
  bandeau(pptx, slide, titre);
  lignes.forEach((l, i) => {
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
    const evo = evolution(l.courant, l.reference);
    slide.addText(
      [
        { text: `${l.libelle} : `, options: { ...style, fontSize: 32 } },
        { text: l.format(l.courant), options: { ...style, fontSize: 32, bold: true } },
        {
          text: `   ${evo.texte}`,
          options: { fontFace: POLICE, fontSize: 22, bold: true, color: evo.couleur },
        },
        { text: "", options: { breakLine: true } },
        { text: `      (${refLibelle} : `, options: { ...style, fontSize: 28 } },
        { text: l.format(l.reference), options: { ...style, fontSize: 28, bold: true } },
        { text: ")", options: { ...style, fontSize: 28 } },
      ],
      { x: 3.4, y, w: 9.6, h: 1.3, valign: "middle", margin: 0 },
    );
  });
}

function lignesIndicateurs(
  c: StatsActivite,
  p: StatsActivite,
  decimales: boolean,
): LigneIndicateur[] {
  return [
    {
      icone: "🗣️",
      libelle: "Les recommandations",
      courant: c.recos,
      reference: p.recos,
      format: nombre,
    },
    {
      icone: "🚀",
      libelle: "Thank U for Pépettes",
      courant: c.pepettes,
      reference: p.pepettes,
      format: (n) => euros(n, decimales),
    },
    {
      icone: "🤼",
      libelle: "Bugne à Bugne",
      courant: c.bugne,
      reference: p.bugne,
      format: nombre,
    },
  ];
}

function slidePodium(pptx: PptxGenJS, dateInclus: string, podium: Podium) {
  const slide = pptx.addSlide();
  bandeau(pptx, slide, [`PODIUM AU ${dateLongue(dateInclus).toUpperCase()} (inclus)`], 1.3);

  const bord = { type: "solid" as const, pt: 1, color: "9E9E9E" };
  const entete = (text: string): PptxGenJS.TableCell => ({
    text,
    options: { bold: true, fill: { color: TEAL_CLAIR }, color: "000000", fontSize: 16 },
  });
  const cellule = (m: Marche | undefined, fmt: (n: number) => string): PptxGenJS.TableCell => ({
    text: m ? `${listeNoms(m.noms)} (${fmt(m.score)})` : "—",
    options: { fontSize: 20, color: "000000" },
  });
  const rows: PptxGenJS.TableRow[] = [
    [entete("RECOS"), entete("THANK U FOR € GÉNÉRÉS"), entete("BUGNE À BUGNE")],
    ...[0, 1, 2].map((i) => [
      cellule(podium.recos[i], nombre),
      cellule(podium.euros[i], (n) => euros(n, false)),
      cellule(podium.bugne[i], nombre),
    ]),
  ];
  slide.addTable(rows, {
    x: 1.25,
    y: 1.5,
    w: 10.83,
    colW: [3.61, 3.61, 3.61],
    rowH: [1.0, 1.15, 1.15, 1.6],
    fontFace: "Arial",
    align: "center",
    valign: "middle",
    border: bord,
    margin: 0.08,
  });
}

/**
 * Télécharge la présentation après correction du XML généré par pptxgenjs :
 *  - chaque police reçoit aussi des variantes « ea »/« cs » avec un jeu de
 *    caractères chinois (charset -122/-120). PowerPoint s'en sert pour « € »
 *    ou « ▲ » et affiche alors toute la ligne en caractères illisibles :
 *    on retire ces variantes (le texte reste dans la police latine) ;
 *  - des <a:pPr> parasites sont insérés entre les runs d'un même paragraphe
 *    (XML invalide) : on les supprime, seul le premier est valide.
 */
async function telecharger(pptx: PptxGenJS, fileName: string) {
  const [{ default: JSZip }, brut] = await Promise.all([
    import("jszip"),
    pptx.write({ outputType: "arraybuffer" }) as Promise<ArrayBuffer>,
  ]);
  const zip = await JSZip.loadAsync(brut);
  const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
  for (const f of slides) {
    const xml = (await zip.file(f)!.async("string"))
      .replace(/<a:(?:ea|cs) typeface="[^"]*" pitchFamily="\d+" charset="-?\d+"\/>/g, "")
      .replace(/(<\/a:r>)<a:pPr[^>]*>(?:<a:buNone\/>)?<\/a:pPr>/g, "$1")
      .replace(/(<\/a:r>)<a:pPr[^>]*\/>/g, "$1");
    zip.file(f, xml);
  }
  const blob = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- 6. Exports ---------------------------------------------------------------

const refAnnee = (anneeDebut: number) => `${anneeDebut - 1}-${String(anneeDebut).slice(2)}`; // 2024-25

async function ajouterAnnuel(pptx: PptxGenJS, anneeDebut: number) {
  const [c, p] = await Promise.all([statsAnneeOlb(anneeDebut), statsAnneeOlb(anneeDebut - 1)]);
  slideIndicateurs(
    pptx,
    ["RAPPORT D'ACTIVITÉ ANNUEL", `Juin ${anneeDebut} au 31 Mai ${anneeDebut + 1}`],
    refAnnee(anneeDebut),
    lignesIndicateurs(c, p, false),
  );
}

async function ajouterMensuel(pptx: PptxGenJS, moisKey: string) {
  const [c, p] = await Promise.all([
    calculerStatsActivite(plageMois(moisKey)),
    calculerStatsActivite(plageMois(moisPrecedent(moisKey))),
  ]);
  const [a, m] = moisKey.split("-").map(Number);
  slideIndicateurs(
    pptx,
    ["RAPPORT D'ACTIVITÉ", `${MOIS_FR[m - 1].toUpperCase()} ${a}`],
    "M-1",
    lignesIndicateurs(c, p, true),
  );
}

/**
 * Podium du mois, du 1er jusqu'à la dernière réunion passée (incluse).
 * Sans réunion passée dans le mois : jusqu'à aujourd'hui ou la fin du mois.
 */
async function ajouterPodium(pptx: PptxGenJS, moisKey: string) {
  const mois = plageMois(moisKey);
  const borne = mois.fin < aujourdhui() ? mois.fin : aujourdhui();
  const activite = await chargerActivite({ debut: mois.debut, fin: borne });
  const derniere = activite.datesReunion.at(-1) ?? borne;
  slidePodium(pptx, derniere, await calculerPodium(activite));
}

export async function exportRapportAnnuelPptx(anneeDebut: number) {
  const pptx = await nouvellePresentation("Rapport d'activité annuel");
  await ajouterAnnuel(pptx, anneeDebut);
  await telecharger(pptx, `rapport-activite-annuel-OLB-${anneeDebut}-${anneeDebut + 1}.pptx`);
}

export async function exportRapportMensuelPptx(moisKey: string) {
  const pptx = await nouvellePresentation("Rapport d'activité mensuel");
  await ajouterMensuel(pptx, moisKey);
  await telecharger(pptx, `rapport-activite-OLB-${moisKey}.pptx`);
}

export async function exportPodiumPptx(moisKey: string) {
  const pptx = await nouvellePresentation("Podium");
  await ajouterPodium(pptx, moisKey);
  await telecharger(pptx, `podium-OLB-${moisKey}.pptx`);
}

/** Les 3 slides dans un seul fichier : annuel, mensuel, podium. */
export async function exportRapportCompletPptx(anneeDebut: number, moisKey: string) {
  const pptx = await nouvellePresentation("Rapport d'activité OLB");
  // Séquentiel : l'ordre des slides suit l'ordre des appels.
  await ajouterAnnuel(pptx, anneeDebut);
  await ajouterMensuel(pptx, moisKey);
  await ajouterPodium(pptx, moisKey);
  await telecharger(pptx, `rapport-activite-OLB-complet-${moisKey}.pptx`);
}
