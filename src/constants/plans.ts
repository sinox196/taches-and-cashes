/**
 * Single source of truth for the subscription plans.
 *
 * Lu des deux côtés comme `roles.ts` et `paymentModes.ts` : la page publique
 * dessine ses cartes de tarifs à partir d'ici, la console plateforme y prend
 * ses libellés et son prix, et `server.ts` y prend les limites de sièges et la
 * liste des offres qu'une inscription a le droit de demander. Changer un prix
 * ou un nombre de sièges, c'est éditer une ligne de ce fichier.
 *
 * **Les offres retirées restent dans la liste** (`legacy: true`). Une
 * entreprise inscrite sous l'ancien catalogue porte encore `FREELANCE`,
 * `EQUIPE` ou `CROISSANCE` dans sa fiche : les effacer lui ferait perdre son
 * libellé et sa limite de sièges du jour au lendemain. Elles ne sont
 * simplement plus proposées — ni sur la page publique, ni à l'inscription.
 * Même règle que `normalizeBalance()` : on récupère la forme ancienne, on ne
 * la réécrit pas.
 *
 * **Pack 5/10/15 et l'ancien pack Facturation (30 DT, un siège) ont été
 * supprimés du catalogue, pas seulement retirés (`legacy: true`)** — décision
 * explicite de l'utilisateur au moment de basculer vers le nouveau catalogue
 * ci-dessous. Toute entreprise encore inscrite sous l'un de ces identifiants
 * verra `planMeta()` renvoyer `null` : `planLabel()` retombe sur l'id brut,
 * `planAllowsModule()`/`planAllowsPermission()` retombent sur « tout
 * ouvert » (le repli déjà en place pour une offre inconnue), et la console
 * plateforme garde son option `<select>` propre à une offre `legacy`
 * seulement — une fiche sur un id qui n'existe plus du tout n'a pas cette
 * option et retombe sur le premier choix du catalogue actuel au prochain
 * changement de plan.
 */

export interface PlanMeta {
  id: string;
  /** Libellé affiché (français). */
  label: string;
  tagline: string;
  /** Prix mensuel de base, en dinars — couvre `baseSeats` sièges. */
  priceDT: number;
  /**
   * Prix par utilisateur au-delà de `baseSeats`, en dinars/mois. Absent =
   * offre à prix plat, indépendant du nombre de sièges (Freelancer, ou une
   * offre retirée du catalogue) — c'est ce champ qui distingue une offre
   * « dynamique » d'une offre à un seul prix. Voir `planPriceForSeats()`.
   */
  pricePerExtraUserDT?: number;
  /**
   * Nombre de sièges couverts par `priceDT` avant que `pricePerExtraUserDT`
   * ne s'applique. N'a de sens que si `pricePerExtraUserDT` est renseigné ;
   * vaut alors 1 pour les trois offres dynamiques du catalogue actuel.
   */
  baseSeats?: number;
  /**
   * Comptes du back-office (collaborateurs, superviseurs, administrateurs).
   * Pour une offre dynamique, c'est une valeur de repli pour l'affichage
   * catalogue seul (égale à `baseSeats`) — le nombre réellement accordé à
   * une entreprise vit sur sa fiche (`company.seatLimit`), posé au nombre
   * demandé à l'inscription ou négocié depuis la console, jamais réécrit
   * depuis cette ligne pour une offre dynamique (voir `POST /api/signup` et
   * `POST /api/platform/companies/:id/confirm` dans server.ts).
   */
  seatLimit: number;
  /** Comptes du portail client — comptés à part, voir `POST /api/users`. */
  portalSeatLimit: number;
  /** Ce que l'offre inclut, en plus du socle commun ci-dessous. */
  features: string[];
  /**
   * Les vues que l'offre ouvre. **Absent = toutes** — c'est le cas des packs
   * généralistes, et c'est ce qui fait qu'ajouter une offre restreinte ne
   * touche à rien de ce qui existait. Une liste ferme tout le reste : la
   * barre latérale n'en dessine pas l'entrée, et le serveur refuse les
   * permissions qui s'y rattachent (voir `planAllowsPermission`).
   */
  modules?: PlanModule[];
  /**
   * Documents **émis** par mois pendant l'essai gratuit (les brouillons ne
   * comptent pas). Absent = pas de plafond. L'abonnement payé lève toujours
   * le plafond, quel que soit ce nombre — c'est précisément ce qu'on vend.
   */
  trialDocumentQuota?: number;
  /**
   * Nombre **total** de fiches clients, en permanence — pas par mois, et pas
   * seulement pendant un essai. Atteint, la création d'un client (ou un
   * import qui dépasserait) est refusée côté serveur ; les clients déjà en
   * base ne sont jamais touchés. Absent = illimité. Levé par la dérogation
   * de la console plateforme, voir `clientLimitFor()`.
   */
  clientLimit?: number;
  /** Mise en avant sur la page de tarifs. */
  highlighted?: boolean;
  /**
   * L'offre n'est pas un barreau de l'échelle des sièges — c'est un autre
   * produit. La page de tarifs la place en tête et lui donne sa propre
   * couleur : quatre cartes identiques feraient lire son prix comme le pack
   * le moins cher, alors qu'elle ne vend pas la même chose. Aucune offre du
   * catalogue actuel ne s'en sert — gardé pour la prochaine qui en aura
   * besoin plutôt que retiré du type.
   */
  standalone?: boolean;
  /** Offre retirée du catalogue : encore portée par des entreprises, plus vendue. */
  legacy?: boolean;
  /**
   * Le prix ne dépend pas des sièges mais du **nombre de clients actifs**
   * (paliers de 10, voir `clientTierFor()`), et les comptes internes sont
   * illimités. C'est la grille « Tarifs et offres » (section 3) : quand ce
   * drapeau est posé, `priceDT`/`seatLimit` ne servent à rien pour le
   * calcul — `planMonthlyPriceDT()` passe par les paliers.
   */
  clientTiered?: boolean;
  /**
   * Remise de lancement, en pourcentage, appliquée au tarif par utilisateur
   * (`priceDT`/`pricePerExtraUserDT` sont déjà le tarif **remisé** — celui
   * réellement facturé, celui que `planPriceForSeats()` rend, celui du mail
   * de RIB et de la confirmation de paiement). Ce champ ne sert qu'à
   * reconstituer le tarif catalogue barré sur la page de tarifs
   * (`planListPriceForSeats()`) : il n'entre dans aucun calcul de montant dû
   * — changer `priceDT` sans ajuster ce pourcentage ne fausse jamais ce qui
   * est facturé, seulement le prix barré affiché.
   */
  launchDiscountPercent?: number;
}

/**
 * Une vue de l'application, désignée par l'identifiant que porte déjà son
 * entrée de barre latérale (`mainNavItems` dans Sidebar.tsx) et la chaîne de
 * branches d'App.tsx. Le même mot des deux côtés : un troisième vocabulaire
 * pour dire « la page Cash » finirait par ne plus désigner la même page.
 */
export type PlanModule =
  | 'Dashboard' | 'Users' | 'Missions' | 'Clients' | 'Time Tracking'
  | 'Ressources' | 'Messages' | 'Cash' | 'HR' | 'Parrainage' | 'Payroll' | 'Support' | 'Ecrans';

/** Le plafond du fichier clients de Freelancer — lu par la fiche, la carte de tarifs et le serveur. */
export const FREELANCER_CLIENT_LIMIT = 10;

/**
 * Le socle du pack Complet, qui ouvre toutes les vues : écrit une fois, pas
 * copié dans chaque offre généraliste — une carte de tarifs qui promet moins
 * qu'une autre sur la même fonctionnalité est un bug commercial.
 */
export const CORE_FEATURES: string[] = [
  'Toutes les vues de l\'application, sans exception',
  'Nombre illimité de factures et de documents',
  'Clients et missions illimités',
  'Pointage : chronomètre, tâches assignées, coût employeur',
  'Facturation & Trésorerie : facturation, règlements clients, brouillard de caisse',
  'Outils de travail : modèles de documents, liens utiles, échéances',
  'RH : congés, autorisations, prêts, avances, présence',
  'Gestion des paies : bulletins mensuels et déductions fiscales',
  'Tableau de bord Direction : marge, rentabilité, alertes',
  'Messagerie interne et notifications',
  'Export Excel/CSV sur tous les tableaux',
];

/**
 * Freelancer partage `CORE_FEATURES` avec Complet sauf sur un point : son
 * fichier clients est plafonné (`clientLimit: 10` sur la fiche FREELANCER
 * ci-dessous). Annoncer « Clients et missions illimités » sur cette carte
 * aurait promis ce que le serveur refuse dès le 11ᵉ client — un chiffre faux
 * et crédible, exactement ce que cette app évite ailleurs. Une seule ligne
 * diffère, donc un `.map()` sur `CORE_FEATURES` plutôt qu'une liste recopiée
 * à la main qui pourrait diverger des autres lignes.
 */
export const FREELANCER_FEATURES: string[] = CORE_FEATURES.map(f =>
  f === 'Clients et missions illimités' ? `${FREELANCER_CLIENT_LIMIT} clients maximum, missions illimitées` : f
);

/**
 * Le pack RH & Paie n'ouvre que trois vues (Équipe, RH, Gestion des paies) —
 * sa propre liste, pas `CORE_FEATURES`, qui promet des vues qu'il ne vend pas
 * (Cash, Pointage, Ressources métier…).
 */
export const RH_PAIE_FEATURES: string[] = [
  'Ressources humaines : congés, autorisations, prêts, avances, présence',
  'Calendrier des jours fériés',
  'Gestion des paies : bulletins mensuels, barème IRPP, CNSS, CSS',
  'Déductions fiscales complètes : marié(e), enfants, parents à charge, assurance vie, CEA',
  'Gestion de l\'équipe : rôles, permissions, comptes collaborateurs',
  'Export Excel/CSV',
];

/**
 * Le pack Facturation n'ouvre que trois vues (Équipe, Clients, Cash) — même
 * raison que `RH_PAIE_FEATURES` : sa propre liste, à la mesure de ce qu'il
 * vend réellement.
 */
export const FACTURATION_FEATURES: string[] = [
  'Facturation : factures légales, devis, avoirs, conformité TVA et timbre fiscal',
  'Fichier clients : raison sociale, matricule fiscal, solde et encaissements',
  'Trésorerie : règlements clients et brouillard de caisse',
  'Multidevises',
  'Export Excel/CSV',
  'Signature intégrée',
  'Gestion de l\'équipe : rôles, permissions, comptes collaborateurs',
];

/*
 * ———— Grille par portefeuille de clients (section 3 « Tarifs et offres ») ————
 *
 * 1 à 5 clients actifs : gratuit, pour de bon (Offre Découverte).
 * Au-delà : 15 DT/mois par tranche de 10 clients — 6 à 10 = 15 DT,
 * 11 à 20 = 30 DT, … 191 à 200 = 300 DT. Au-delà de 200 : sur mesure.
 * Paiement annuel : 2 mois offerts (10 mois facturés pour 12).
 * Seuls les clients au statut « Actif » comptent (`isActiveClient`).
 */
export const FREE_CLIENT_LIMIT = 5;
export const CLIENT_TIER_SIZE = 10;
export const CLIENT_TIER_PRICE_DT = 15;
/** Dernier palier de la grille ; au-delà, offre sur mesure. */
export const MAX_TIERED_CLIENTS = 200;
/** Mois facturés pour un an payé d'avance — 12 − 2 mois offerts. */
export const ANNUAL_MONTHS_BILLED = 10;

export type BillingCycle = 'MONTHLY' | 'ANNUAL';
export const isBillingCycle = (v: any): v is BillingCycle => v === 'MONTHLY' || v === 'ANNUAL';

export interface ClientTier {
  /** Bornes du palier, incluses (`max` = `null` au-delà de la grille). */
  min: number;
  max: number | null;
  /** `null` = sur mesure : aucun prix catalogue. */
  monthlyDT: number | null;
  annualDT: number | null;
  free: boolean;
  custom: boolean;
  /** « Découverte (1 à 5 clients) », « 11 à 20 clients », « Plus de 200 clients ». */
  label: string;
}

/** Un client compte s'il n'est pas « Inactif » — une fiche sans statut est active, comme à sa création. */
export const isActiveClient = (c: { status?: string | null } | null | undefined): boolean =>
  !!c && c.status !== 'Inactive';

/**
 * Le palier d'un portefeuille de `activeClients` clients actifs. **Unique
 * implémentation** : la page Tarifs, la modale d'inscription, la console
 * plateforme, le mail de RIB, la confirmation de paiement et l'alerte de
 * dépassement l'appellent tous — un montant annoncé et un montant encaissé
 * ne peuvent pas diverger.
 */
export const clientTierFor = (activeClients: number | null | undefined): ClientTier => {
  const n = Math.max(0, Math.floor(Number(activeClients) || 0));
  if (n <= FREE_CLIENT_LIMIT) {
    return { min: 1, max: FREE_CLIENT_LIMIT, monthlyDT: 0, annualDT: 0, free: true, custom: false, label: `Découverte (1 à ${FREE_CLIENT_LIMIT} clients)` };
  }
  if (n > MAX_TIERED_CLIENTS) {
    return { min: MAX_TIERED_CLIENTS + 1, max: null, monthlyDT: null, annualDT: null, free: false, custom: true, label: `Plus de ${MAX_TIERED_CLIENTS} clients` };
  }
  const k = Math.ceil(n / CLIENT_TIER_SIZE);
  const min = k === 1 ? FREE_CLIENT_LIMIT + 1 : (k - 1) * CLIENT_TIER_SIZE + 1;
  const max = k * CLIENT_TIER_SIZE;
  const monthlyDT = k * CLIENT_TIER_PRICE_DT;
  return { min, max, monthlyDT, annualDT: monthlyDT * ANNUAL_MONTHS_BILLED, free: false, custom: false, label: `${min} à ${max} clients` };
};

/** Toute la grille, palier par palier — pour le tableau de la page Tarifs. */
export const CLIENT_TIERS: ClientTier[] = [
  clientTierFor(FREE_CLIENT_LIMIT),
  ...Array.from({ length: MAX_TIERED_CLIENTS / CLIENT_TIER_SIZE }, (_, i) => clientTierFor((i + 1) * CLIENT_TIER_SIZE)),
];

/** Le montant d'une période : un mois, ou un an à 10 mois. */
export const periodPriceDT = (monthlyDT: number, cycle: BillingCycle): number =>
  cycle === 'ANNUAL' ? monthlyDT * ANNUAL_MONTHS_BILLED : monthlyDT;

/** Les fonctionnalités de la formule par paliers — toutes, comme `CORE_FEATURES`, plus ce que la grille promet. */
export const TIERED_FEATURES: string[] = [
  'Utilisateurs internes illimités : collaborateurs, superviseurs, stagiaires',
  ...CORE_FEATURES,
  'Portail client inclus',
];

export const PLANS: PlanMeta[] = [
  /**
   * Un seul siège, ADMIN, gratuit **pour de bon** — pas un essai qui expire :
   * `POST /api/signup` la reconnaît et pose l'entreprise `ACTIVE` d'emblée,
   * sans `trialEndsAt`, pour qu'`expireTrialIfDue` n'ait jamais prise dessus.
   * Elle ouvre les mêmes vues que le pack Complet — `modules` absent — donc
   * un indépendant seul y trouve tout le cabinet, juste sans personne à
   * ajouter (le siège unique fait déjà ce que `seatLimitError()` ferait à la
   * main). **En tête du catalogue** : c'est la première carte de la page de
   * tarifs.
   *
   * **`clientLimit: 10`** — dix fiches clients au total, pas par mois : ce
   * plafond ne s'éteint jamais tout seul, c'est le modèle économique de
   * l'offre. Factures et documents, eux, sont illimités. Le 11ᵉ client est
   * refusé à la création (server.ts, `clientLimitError`) tant que
   * l'entreprise n'a pas la dérogation `clientLimitOverride` (un drapeau sur
   * sa fiche, posé à la main depuis la console plateforme une fois l'upgrade
   * payé hors app — voir `FREELANCER_UPGRADE_PRICE_DT`, aucun paiement en
   * ligne n'existe dans cette application).
   */
  /**
   * **L'unique offre vendue** depuis la grille « Tarifs et offres » : le prix
   * suit le nombre de clients actifs (`clientTierFor()`), gratuit jusqu'à 5,
   * puis 15 DT par tranche de 10. Utilisateurs internes et comptes portail
   * illimités, toutes les vues ouvertes (`modules` absent). L'inscription la
   * pose `ACTIVE` sans essai : la Découverte est gratuite pour de bon, et
   * dépasser son palier n'est jamais bloquant — une alerte part
   * (`notifyClientTierIfNeeded()` dans server.ts) et l'abonnement s'ajuste
   * depuis la console plateforme.
   *
   * Freelancer et Complet sont passés `legacy` plutôt que supprimés : une
   * entreprise déjà inscrite garde son offre, son prix et ses limites tant
   * que la console ne la bascule pas sur celle-ci — aucun contrat en cours
   * n'est re-tarifé en silence.
   */
  {
    id: 'EVOLUTIF',
    label: 'Formule évolutive',
    tagline: 'Indexée sur votre portefeuille de clients actifs',
    priceDT: 0,
    seatLimit: 0,
    portalSeatLimit: 0,
    features: TIERED_FEATURES,
    clientTiered: true,
    highlighted: true,
  },
  {
    id: 'FREELANCER',
    label: 'Freelancer (offre retirée)',
    tagline: 'Pour un indépendant, seul',
    priceDT: 0,
    seatLimit: 1,
    portalSeatLimit: 0,
    clientLimit: FREELANCER_CLIENT_LIMIT,
    features: FREELANCER_FEATURES,
    legacy: true,
  },
  /**
   * Le cabinet au complet — `modules` absent, donc toutes les vues. C'est
   * l'unique pack payant du catalogue actuel : RH & Paie et Facturation, qui
   * vendaient chacun un sous-ensemble de vues, ont été retirés de la vente
   * (`legacy: true` ci-dessous) et fondus dans celui-ci à la demande de
   * l'utilisateur — un cabinet qui ne veut que la paie ou que la facturation
   * achète désormais Complet et laisse le reste de côté plutôt que de payer
   * une offre à sa mesure.
   *
   * **`baseSeats: 1`** (plus `5` comme avant) : le siège de base est
   * désormais un seul utilisateur, à **15 DT/mois**, et chaque utilisateur
   * supplémentaire coûte le même montant (`pricePerExtraUserDT: 15`) — un
   * tarif plat par tête, pas de palier. 5 utilisateurs valent donc
   * `15 + 4×15 = 75` DT/mois, l'exemple donné par l'utilisateur.
   * `planPriceForSeats()` n'a rien à savoir de ce changement, elle lit
   * `baseSeats`/`pricePerExtraUserDT` comme pour n'importe quelle offre.
   *
   * **Le panier back-office est un plafond souple, uniquement pour cette
   * offre** (`planAllowsSeatOverage`) : créer un utilisateur au-delà du
   * nombre de sièges souscrits reste autorisé — `seatLimitError()` ne bloque
   * plus dans ce cas précis — mais envoie un e-mail à contact@ (identité du
   * client, date) plutôt que de refuser, pour que le dépassement se facture
   * après coup au lieu de bloquer une création en plein travail. Voir
   * `notifySeatOverageIfNeeded()` dans server.ts.
   *
   * **`launchDiscountPercent: 40`** — le tarif catalogue est 25 DT/mois par
   * utilisateur ; `priceDT`/`pricePerExtraUserDT` portent déjà le tarif remisé
   * (15 DT, soit 25 × 0,6) puisque c'est lui qui est réellement facturé. Le
   * 25 DT barré n'existe que sur la page de tarifs, via `planListPriceForSeats()`.
   */
  {
    id: 'COMPLET',
    label: 'Complet (offre retirée)',
    tagline: 'Le cabinet au complet, tous les modules',
    priceDT: 15,
    pricePerExtraUserDT: 15,
    baseSeats: 1,
    seatLimit: 1,
    portalSeatLimit: 0,
    features: CORE_FEATURES,
    launchDiscountPercent: 40,
    legacy: true,
  },

  // ---- Offres retirées du catalogue ----
  // Conservées pour les entreprises qui les portent déjà : leur fiche doit
  // continuer à s'afficher avec un libellé et une limite de sièges justes.
  /**
   * RH & Paie et Facturation vendaient chacun un sous-ensemble de vues à un
   * tarif dynamique identique (20 DT/1 utilisateur, +10 DT/utilisateur) —
   * retirés de la vente à la demande de l'utilisateur, fondus dans Complet
   * ci-dessus. `legacy: true`, pas une suppression pure : une entreprise déjà
   * inscrite sous l'un des deux garde son libellé, son périmètre de vues
   * (`modules`) et sa limite de sièges exactement comme avant — seule la
   * page de tarifs et l'inscription cessent de les proposer
   * (`SELLABLE_PLANS` les filtre déjà).
   */
  {
    id: 'RH_PAIE',
    label: 'RH & Paie (offre retirée)',
    tagline: 'Ressources humaines et bulletins de paie',
    priceDT: 20,
    pricePerExtraUserDT: 10,
    baseSeats: 1,
    seatLimit: 1,
    portalSeatLimit: 0,
    modules: ['HR', 'Payroll', 'Users', 'Parrainage', 'Support'],
    features: RH_PAIE_FEATURES,
    legacy: true,
  },
  {
    id: 'FACTURATION',
    label: 'Facturation (offre retirée)',
    tagline: 'Facturation, clients et trésorerie',
    priceDT: 20,
    pricePerExtraUserDT: 10,
    baseSeats: 1,
    seatLimit: 1,
    portalSeatLimit: 0,
    modules: ['Clients', 'Cash', 'Users', 'Parrainage', 'Support'],
    features: FACTURATION_FEATURES,
    legacy: true,
  },
  {
    id: 'FREELANCE',
    label: 'Freelance (offre retirée)',
    tagline: 'Ancienne offre',
    priceDT: 0,
    seatLimit: 1,
    portalSeatLimit: 0,
    features: [],
    legacy: true,
  },
  {
    id: 'EQUIPE',
    label: 'Équipe (offre retirée)',
    tagline: 'Ancienne offre',
    priceDT: 50,
    seatLimit: 5,
    portalSeatLimit: 0,
    features: [],
    legacy: true,
  },
  {
    id: 'CROISSANCE',
    label: 'Croissance (offre retirée)',
    tagline: 'Ancienne offre',
    priceDT: 80,
    seatLimit: 10,
    portalSeatLimit: 0,
    features: [],
    legacy: true,
  },
];

/** Les offres réellement proposées — page de tarifs, inscription, console. */
export const SELLABLE_PLANS: PlanMeta[] = PLANS.filter(p => !p.legacy);

export const planMeta = (id: string | null | undefined): PlanMeta | null =>
  PLANS.find(p => p.id === id) || null;

/** Le libellé d'une offre, y compris inconnue — jamais un écran vide. */
export const planLabel = (id: string | null | undefined): string =>
  planMeta(id)?.label || String(id || '—');

/** Une inscription ne peut demander qu'une offre encore vendue. */
export const isSellablePlan = (id: any): boolean =>
  SELLABLE_PLANS.some(p => p.id === id);

/** L'offre par défaut quand rien n'est demandé (ou qu'une offre inconnue l'est). */
export const DEFAULT_PLAN_ID = 'EVOLUTIF';

export const PLAN_SEAT_LIMITS: Record<string, number> =
  Object.fromEntries(PLANS.map(p => [p.id, p.seatLimit]));

export const PLAN_PORTAL_SEAT_LIMITS: Record<string, number> =
  Object.fromEntries(PLANS.map(p => [p.id, p.portalSeatLimit]));

/**
 * Garde-fou anti-abus sur le nombre de sièges qu'une inscription publique
 * peut demander pour une offre dynamique — pas une vraie limite commerciale
 * (au-delà, la page renvoie déjà vers « offre sur mesure »). Sans lui, un
 * nombre absurde dans le corps de la requête créerait une entreprise TRIAL
 * avec un `seatLimit` déraisonnable avant même qu'un humain ne l'ait vue.
 */
export const MAX_DYNAMIC_SEATS = 200;

/**
 * Le prix mensuel d'une offre pour un nombre de sièges donné : `priceDT` tel
 * quel si l'offre n'a pas de tarif par utilisateur supplémentaire, sinon
 * `priceDT` + le nombre de sièges au-delà de `baseSeats` ×
 * `pricePerExtraUserDT`, arrondi au millime comme le reste des montants de
 * l'app. **Unique implémentation** : le calculateur de la page Tarifs, la
 * modale d'inscription, le mail de RIB et la confirmation de paiement
 * l'appellent tous — sinon un montant annoncé au client et un montant
 * encaissé finiraient par diverger, exactement le piège que
 * `computeInvoiceTotals()` évite déjà côté facturation.
 */
export const planPriceForSeats = (meta: PlanMeta | null, seats: number | null | undefined): number => {
  if (!meta) return 0;
  if (!meta.pricePerExtraUserDT) return meta.priceDT;
  const base = meta.baseSeats ?? 1;
  const requested = Math.round(Number(seats));
  const extra = Math.max(0, (Number.isFinite(requested) ? requested : base) - base);
  return Math.round((meta.priceDT + extra * meta.pricePerExtraUserDT) * 1000) / 1000;
};

/**
 * Le tarif catalogue, avant la remise de lancement — pour l'afficher barré
 * à côté du tarif réel sur la page de tarifs, jamais pour calculer un
 * montant dû. `null` pour une offre sans `launchDiscountPercent` (aucune
 * offre ne se trouve alors avoir de prix barré). Dérivé de
 * `planPriceForSeats()` plutôt que d'un second champ figé : diviser par
 * `(1 - remise)` ne peut jamais diverger du tarif réellement facturé, quand
 * bien même `priceDT`/`pricePerExtraUserDT` changeraient sans qu'on pense à
 * toucher ce fichier ailleurs.
 */
export const planListPriceForSeats = (meta: PlanMeta | null, seats: number | null | undefined): number | null => {
  if (!meta?.launchDiscountPercent) return null;
  const price = planPriceForSeats(meta, seats);
  return Math.round((price / (1 - meta.launchDiscountPercent / 100)) * 1000) / 1000;
};

/**
 * Le prix mensuel d'une offre, quelle qu'elle soit : par paliers de clients
 * actifs pour la formule évolutive, par sièges pour les offres retirées.
 * `null` = sur mesure (au-delà de 200 clients) — jamais un chiffre inventé.
 */
export const planMonthlyPriceDT = (
  meta: PlanMeta | null,
  usage: { seats?: number | null; activeClients?: number | null },
): number | null => {
  if (!meta) return 0;
  if (meta.clientTiered) return clientTierFor(usage.activeClients).monthlyDT;
  return planPriceForSeats(meta, usage.seats);
};

/** Comptes back-office et portail illimités — la formule par paliers. */
export const planHasUnlimitedSeats = (plan: string | null | undefined): boolean =>
  !!planMeta(plan)?.clientTiered;

/**
 * Le nombre de sièges à retenir pour une offre donnée, à partir d'une valeur
 * saisie (page Tarifs, modale d'inscription, corps de `POST /api/signup`) —
 * jamais fait confiance telle quelle : une offre sans tarif dynamique
 * retombe toujours sur son `seatLimit` fixe (la saisie n'a aucun sens pour
 * elle), et une offre dynamique est bornée entre `baseSeats` et
 * `MAX_DYNAMIC_SEATS`.
 */
export const clampSeatsForPlan = (meta: PlanMeta | null, seats: any): number => {
  const base = meta?.baseSeats ?? 1;
  if (!meta?.pricePerExtraUserDT) return meta?.seatLimit ?? base;
  const n = Math.round(Number(seats));
  if (!Number.isFinite(n) || n < base) return base;
  return Math.min(n, MAX_DYNAMIC_SEATS);
};

/**
 * À quelle vue se rattache chaque permission.
 *
 * C'est ce qui permet à une offre restreinte de fermer une vue *et* les
 * routes qui la servent, sans écrire la liste des permissions dans chaque
 * offre. La table est exhaustive à dessein : une permission absente est
 * **refusée** sur une offre restreinte (`planAllowsPermission`), donc une
 * permission ajoutée demain naît fermée pour ces offres-là plutôt que de
 * s'ouvrir en silence — la même règle de liste blanche que le portail client.
 */
export const PERMISSION_MODULE: Record<string, PlanModule> = {
  VIEW: 'Time Tracking', EDIT: 'Time Tracking', MODIFY: 'Time Tracking',
  DELETE: 'Time Tracking', ASSIGN_TASKS: 'Time Tracking',

  MANAGE_USERS: 'Users', MANAGE_PRESENCE_SETTINGS: 'Users',

  MANAGE_SERVICES: 'Missions',

  VIEW_CLIENTS: 'Clients', CREATE_CLIENTS: 'Clients', EDIT_CLIENTS: 'Clients',
  DELETE_CLIENTS: 'Clients', MANAGE_CLIENT_FIELDS: 'Clients',
  VIEW_CLIENT_FINANCIALS: 'Clients', ACCESS_CLIENT_PORTAL: 'Clients',

  VIEW_CASH: 'Cash', MANAGE_CASH: 'Cash', VIEW_CASH_TOTALS: 'Cash',
  VIEW_CLIENT_PAYMENTS: 'Cash', VIEW_CASH_JOURNAL: 'Cash',
  MANAGE_CLIENT_PAYMENTS: 'Cash', MANAGE_CASH_JOURNAL: 'Cash',
  VIEW_BANK_STATEMENT: 'Cash', MANAGE_BANK_STATEMENT: 'Cash',

  VIEW_HR: 'HR', CREATE_LEAVE_REQUEST: 'HR', MANAGE_LEAVE_REQUESTS: 'HR',
  CREATE_ABSENCE_AUTHORIZATION: 'HR', MANAGE_ABSENCE_AUTHORIZATIONS: 'HR',
  CREATE_LOAN_REQUEST: 'HR', MANAGE_LOANS_ADVANCES: 'HR',

  VIEW_RESOURCES: 'Ressources', MANAGE_RESOURCES: 'Ressources',

  VIEW_PAYROLL: 'Payroll', MANAGE_PAYROLL: 'Payroll',
};

/** Les vues ouvertes par une offre — `null` quand elle les ouvre toutes. */
export const planModules = (planId: string | null | undefined): PlanModule[] | null =>
  planMeta(planId)?.modules ?? null;

/**
 * Une offre sans liste ouvre tout : c'est le cas des packs généralistes, et
 * c'est aussi le repli d'une offre inconnue — mieux vaut une entreprise qui
 * voit une vue de trop qu'une entreprise enfermée dehors par une fiche mal
 * remplie.
 */
export const planAllowsModule = (planId: string | null | undefined, module: PlanModule): boolean => {
  const modules = planModules(planId);
  return !modules || modules.includes(module);
};

/**
 * `ADMIN` n'est pas dans la table : ce n'est pas une vue mais le rôle
 * lui-même, utilisé comme garde de quelques routes. Il n'est jamais fermé
 * par une offre.
 */
export const planAllowsPermission = (planId: string | null | undefined, permission: string): boolean => {
  if (!planModules(planId)) return true;
  if (permission === 'ADMIN') return true;
  const module = PERMISSION_MODULE[permission];
  return !!module && planAllowsModule(planId, module);
};

/**
 * Le plafond mensuel de documents d'une entreprise : le nombre pour une
 * offre plafonnée encore en essai, `null` dès que l'abonnement est actif —
 * lever ce plafond est ce que paie l'abonnement.
 */
export const documentQuotaFor = (
  plan: string | null | undefined,
  status: string | null | undefined,
): number | null => {
  if (status === 'ACTIVE') return null;
  return planMeta(plan)?.trialDocumentQuota ?? null;
};

/**
 * Le prix de l'upgrade « clients illimités » de Freelance — informatif
 * seulement (affiché sur la page de tarifs et dans le message de refus),
 * puisque la levée du plafond se fait à la main depuis la console plateforme
 * (`company.clientLimitOverride`), pas par un second palier du catalogue :
 * aucun paiement en ligne n'existe dans cette application, l'upgrade se
 * traite comme le reste de la facturation, hors app, après un contact.
 */
export const FREELANCER_UPGRADE_PRICE_DT = 15;

/**
 * Le plafond du fichier clients d'une entreprise, ou `null` pour illimité.
 * La dérogation posée sur la fiche (console plateforme) le lève sans changer
 * d'offre : Freelance reste Freelance, seul le plafond disparaît.
 * `documentQuotaOverride` est l'ancien nom de cette dérogation, du temps où
 * Freelance était plafonné en documents par mois : une entreprise qui avait
 * payé pour lever ce plafond-là ne doit pas se retrouver bloquée par le
 * nouveau — on lit la forme ancienne, on ne la réécrit pas.
 */
export const clientLimitFor = (
  plan: string | null | undefined,
  company?: { clientLimitOverride?: boolean | null; documentQuotaOverride?: boolean | null } | null,
): number | null => {
  if (company?.clientLimitOverride || company?.documentQuotaOverride) return null;
  return planMeta(plan)?.clientLimit ?? null;
};

/**
 * Complet est la seule offre dont le panier back-office est un plafond
 * souple — voir le commentaire sur `COMPLET` ci-dessus. Une fonction plutôt
 * qu'un `if (plan === 'COMPLET')` semé dans server.ts : la règle a un seul
 * endroit où changer si une autre offre venait un jour à la rejoindre.
 */
export const planAllowsSeatOverage = (plan: string | null | undefined): boolean =>
  plan === 'COMPLET';

/** « 70 DT » — le prix seul, sans période, pour un tableau ou un e-mail. */
export const formatDT = (amount: number): string =>
  `${Number(amount || 0).toLocaleString('fr-FR', { maximumFractionDigits: 3 })} DT`;

/**
 * Remise de parrainage accordée au filleul sur son abonnement — voir le bloc
 * « Parrainage » de server.ts. Ici parce que le prix remisé se calcule des
 * deux côtés : l'e-mail de RIB côté serveur, la console côté navigateur.
 */
export const REFERRAL_DISCOUNT_PERCENT = 10;

/** Le prix mensuel après remise, arrondi au millime. */
export const discountedPriceDT = (priceDT: number, percent: number): number =>
  Math.round(priceDT * (1 - (percent || 0) / 100) * 1000) / 1000;
