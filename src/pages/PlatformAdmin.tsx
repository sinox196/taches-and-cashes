import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Phone, Mail, Send, CheckCircle2, Landmark, Pencil, Trash2, Search, Eye, MonitorPlay } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { friendlyError } from '../utils/errors';
import { PlatformUsersModal } from '../components/platform/PlatformUsersModal';
import { CompanyEditModal } from '../components/platform/CompanyEditModal';
import { usePeriodPage, PeriodFilter, PaginationBar } from '../components/PeriodPager';
import { SELLABLE_PLANS, planMeta, planLabel, formatDT, discountedPriceDT, planPriceForSeats, clientTierFor, periodPriceDT, FREE_CLIENT_LIMIT, type BillingCycle } from '../constants/plans';

interface Company {
  id: string;
  secteur?: string;
  name: string;
  status: 'TRIAL' | 'ACTIVE' | 'EXPIRED' | 'SUSPENDED';
  /** Un identifiant d'offre de [plans.ts](../constants/plans.ts) — offres retirées comprises. */
  plan: string;
  seatLimit: number;
  portalSeatLimit?: number;
  createdAt: string;
  /** Nombre de fiches clients de l'entreprise — dit si le compte a réellement commencé à s'en servir, pas seulement s'il existe. */
  clientsCount?: number;
  /** Fiches au statut « Actif » — la base du palier de la formule évolutive. */
  activeClientsCount?: number;
  /** Formule évolutive : plafond du palier payé (5 tant que rien n'est payé). */
  subscribedClientTierMax?: number | null;
  /** Taille de portefeuille annoncée à l'inscription — informative. */
  expectedClients?: number | null;
  billingCycle?: BillingCycle;
  pendingBillingCycle?: BillingCycle | null;
  /** Montant mensuel négocié au-delà de 200 clients. */
  customMonthlyDT?: number;
  trialEndsAt: string | null;
  /** Mois offerts gagnés par parrainage et pas encore appliqués à une échéance. */
  referralCreditMonths?: number;
  /** Remise de bienvenue obtenue par un lien de parrainage… */
  referralDiscountPercent?: number;
  /** …consommée à la première confirmation de paiement, jamais deux fois. */
  referralDiscountUsedAt?: string | null;
  referredByCompanyId?: string | null;
  /** L'utilisateur précis, chez le parrain, dont le code personnel a été utilisé — voir CLAUDE.md « Parrainage ». */
  referredByUserId?: number | null;
  /** Résolu côté serveur pour l'affichage — pas de second aller-retour ici. */
  referredByUserName?: string | null;
  /** Prix retenu à la confirmation, remise déduite — figé pour ne pas bouger avec le catalogue. */
  subscriptionPriceDT?: number;
  /** Échéance de l'abonnement — indicative : rien ne se ferme quand elle passe. */
  subscriptionEndsAt?: string | null;
  contactName?: string;
  contactEmail?: string;
  phone?: string;
  ribSentAt?: string;
  pendingPlan?: string;
  /** Dérogation au plafond de 10 clients de Freelance — voir `clientLimitFor` dans plans.ts. */
  clientLimitOverride?: boolean;
  documentQuotaOverride?: boolean;
}

/** La remise encore due à une entreprise : 10 % de parrainage, tant qu'elle n'a pas souscrit. */
const pendingDiscount = (c: Company): number =>
  c.referredByCompanyId && !c.referralDiscountUsedAt ? Number(c.referralDiscountPercent) || 0 : 0;
const STATUS_STYLE: Record<string, string> = {
  TRIAL: 'bg-run-bg text-run-fg',
  ACTIVE: 'bg-done-bg text-done-fg',
  EXPIRED: 'bg-late-bg text-late-fg',
  SUSPENDED: 'bg-gray-100 text-gray-500',
};
const STATUS_LABELS: Record<string, string> = { TRIAL: 'Essai', ACTIVE: 'Actif', EXPIRED: 'Expiré', SUSPENDED: 'Suspendu' };

/**
 * Dix lignes par page, comme les onglets RH et le Brouillard de caisse : la
 * console plateforme n'a aucune raison de compter autrement que le reste de
 * l'app.
 */
const PLATFORM_PAGE_SIZE = 10;

/** JJ/MM/AAAA, ou « — » : une console se lit en diagonale, pas en anglais. */
const fdate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('fr-FR');
};

const daysLeft = (iso: string | null) => {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return Math.ceil(ms / (24 * 60 * 60 * 1000));
};

/**
 * L'échéance d'une entreprise : la fin d'essai tant que rien n'est payé, la
 * fin de l'abonnement ensuite. Une seule définition, lue par la colonne *et*
 * par le filtre — deux copies finiraient par ne plus désigner la même date.
 */
const dueDateOf = (c: Company): string | null =>
  (c.status === 'TRIAL' ? c.trialEndsAt : c.subscriptionEndsAt) || null;

/**
 * Une échéance qui manque là où il en faut une. Elle se saisit **à la main**
 * depuis la fiche (la facturation vit hors de l'app), donc un compte actif
 * sans date n'est pas un compte sans échéance : c'est une date que personne
 * n'a encore entrée. Un tiret muet le laissait passer inaperçu, et c'est
 * exactement la ligne qu'il faut retrouver pour relancer.
 *
 * Un compte expiré ou suspendu en est exclu : il n'y a rien à y échoir.
 */
const needsDueDate = (c: Company) => (c.status === 'TRIAL' || c.status === 'ACTIVE') && !dueDateOf(c);

export const PlatformAdmin: React.FC = () => {
  const { token } = useAuth();
  const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  const [companies, setCompanies] = useState<Company[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [planPick, setPlanPick] = useState<Record<string, string>>({});
  // Formule évolutive : cycle de facturation et, au-delà de 200 clients, le
  // montant mensuel négocié — par ligne, envoyés avec RIB et Confirmer.
  const [cyclePick, setCyclePick] = useState<Record<string, BillingCycle>>({});
  const [customPick, setCustomPick] = useState<Record<string, string>>({});

  /** Recherche libre (nom, contact, e-mail, téléphone, secteur) et statut. */
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  /** Échéance : '' (toutes), 'MISSING' (à saisir), 'OVERDUE' (passée), 'SOON' (sous 30 j). */
  const [dueFilter, setDueFilter] = useState('');

  const [usersCompany, setUsersCompany] = useState<Company | null>(null);
  const [editCompany, setEditCompany] = useState<Company | null>(null);
  /** Le bouton Supprimer de la ligne ouvre la fiche directement sur sa zone de suppression. */
  const [openDelete, setOpenDelete] = useState(false);

  const [bank, setBank] = useState({ bankName: '', iban: '', rib: '', swift: '', instructions: '' });
  const [bankSaving, setBankSaving] = useState(false);
  const [bankSaved, setBankSaved] = useState(false);
  const [showBank, setShowBank] = useState(false);

  /** Compteur brut de visites de la page publique — pas de détail par visiteur, voir CLAUDE.md « Console plateforme ». */
  const [landingVisits, setLandingVisits] = useState<number | null>(null);

  /**
   * Le compte démo (demo / demo) — créé par le serveur lui-même en une à deux
   * minutes, voir src/server/demoAccount.ts. Sondé tant qu'il tourne.
   */
  const [demo, setDemo] = useState<{ state: string; exists?: boolean; log: string[]; error?: string } | null>(null);
  const [demoStarting, setDemoStarting] = useState(false);
  const loadDemo = async () => {
    try {
      const r = await fetch('/api/platform/demo-account', { headers: authHeaders });
      if (r.ok) setDemo(await r.json());
    } catch { /* l'encart reste simplement sur son dernier état */ }
  };
  useEffect(() => { loadDemo(); }, []);
  useEffect(() => {
    if (demo?.state !== 'running') return;
    const t = setInterval(loadDemo, 3000);
    return () => clearInterval(t);
  }, [demo?.state]);
  // La nouvelle entreprise « Démo » apparaît dans la liste dès qu'elle est prête.
  useEffect(() => { if (demo?.state === 'done') load(); }, [demo?.state]);
  const startDemo = async () => {
    setDemoStarting(true);
    try {
      const r = await fetch('/api/platform/demo-account', { method: 'POST', headers: authHeaders });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) setDemo(d => ({ ...(d || { log: [] }), state: 'error', error: body.error || 'Création impossible.' }));
      else setDemo(body);
    } finally {
      setDemoStarting(false);
    }
  };

  const load = async () => {
    try {
      const [companiesRes, bankRes, visitsRes] = await Promise.all([
        fetch('/api/platform/companies', { headers: authHeaders }).then(r => r.json()),
        fetch('/api/platform/settings', { headers: authHeaders }).then(r => r.json()),
        fetch('/api/platform/landing-visits', { headers: authHeaders }).then(r => r.json()),
      ]);
      if (Array.isArray(companiesRes)) setCompanies(companiesRes);
      if (bankRes && typeof bankRes === 'object') setBank({ bankName: '', iban: '', rib: '', swift: '', instructions: '', ...bankRes });
      if (visitsRes && typeof visitsRes.visits === 'number') setLandingVisits(visitsRes.visits);
    } catch (e) {
      setError(friendlyError(e, 'Impossible de charger les entreprises.'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Recherche et statut d'abord, période ensuite : c'est le pager qui découpe
  // en pages, donc il doit recevoir des lignes déjà filtrées — sinon son
  // décompte « X à Y sur Z » compterait des entreprises que le tableau ne
  // montre pas.
  const matching = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter(c => {
      if (statusFilter && c.status !== statusFilter) return false;
      if (dueFilter) {
        const left = daysLeft(dueDateOf(c));
        if (dueFilter === 'MISSING' && !needsDueDate(c)) return false;
        if (dueFilter === 'OVERDUE' && (left === null || left >= 0)) return false;
        if (dueFilter === 'SOON' && (left === null || left < 0 || left > 30)) return false;
      }
      if (!q) return true;
      return [c.name, c.contactName, c.contactEmail, c.phone, c.secteur]
        .some(v => String(v || '').toLowerCase().includes(q));
    });
  }, [companies, search, statusFilter, dueFilter]);

  // `createdAt` est la seule date que porte une entreprise : le filtre année
  // puis mois — le même geste que partout ailleurs — porte donc sur son
  // inscription, ce que dit le libellé à côté des deux listes.
  const companyDate = useCallback((c: Company) => c.createdAt, []);
  const pager = usePeriodPage<Company>(matching, companyDate, PLATFORM_PAGE_SIZE);

  // Le pager ne revient de lui-même en page 1 que si la page courante dépasse
  // le nouveau total. Restreindre par recherche ou par statut peut laisser
  // assez de pages pour que la page 3 existe encore tout en n'étant plus celle
  // qu'on regardait : on repart du début, comme le font les listes déroulantes
  // de période.
  useEffect(() => { pager.setPage(1); }, [search, statusFilter, dueFilter]);

  const planFor = (c: Company) => planPick[c.id] || c.pendingPlan || c.plan || 'FREELANCE';
  const cycleFor = (c: Company): BillingCycle => cyclePick[c.id] || c.pendingBillingCycle || c.billingCycle || 'MONTHLY';
  const billingBody = (c: Company) => JSON.stringify({
    plan: planFor(c),
    billingCycle: cycleFor(c),
    ...(customPick[c.id] ? { customMonthlyDT: Number(customPick[c.id]) } : {}),
  });

  const sendRib = async (c: Company) => {
    setBusyId(c.id);
    setError('');
    try {
      const res = await fetch(`/api/platform/companies/${c.id}/send-rib`, {
        method: 'POST', headers: authHeaders,
        body: billingBody(c),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Envoi impossible.');
      if (!data.emailSent) throw new Error("L'email n'a pas pu être envoyé (SMTP indisponible ou refusé) — vérifiez la configuration ou envoyez le RIB manuellement.");
      await load();
    } catch (e) {
      setError(friendlyError(e, "Impossible d'envoyer le RIB."));
    } finally {
      setBusyId(null);
    }
  };

  const confirmPayment = async (c: Company) => {
    if (!confirm(`Confirmer le paiement de "${c.name}" pour l'offre ${planLabel(planFor(c))} ?`)) return;
    setBusyId(c.id);
    setError('');
    try {
      const res = await fetch(`/api/platform/companies/${c.id}/confirm`, {
        method: 'POST', headers: authHeaders,
        body: billingBody(c),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Confirmation impossible.');
      await load();
    } catch (e) {
      setError(friendlyError(e, 'Impossible de confirmer le paiement.'));
    } finally {
      setBusyId(null);
    }
  };

  const saveBank = async () => {
    setBankSaving(true);
    setBankSaved(false);
    setError('');
    try {
      const res = await fetch('/api/platform/settings', { method: 'PUT', headers: authHeaders, body: JSON.stringify(bank) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Enregistrement impossible.');
      setBank(data);
      setBankSaved(true);
      setTimeout(() => setBankSaved(false), 2000);
    } catch (e) {
      setError(friendlyError(e, 'Impossible d\'enregistrer les coordonnées.'));
    } finally {
      setBankSaving(false);
    }
  };

  if (isLoading) {
    return <div className="p-8 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>;
  }

  return (
    <main className="p-4 sm:p-6 lg:p-8 flex-1 flex flex-col space-y-4 sm:space-y-6 max-w-[1400px] w-full mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-extrabold text-gray-800 tracking-tight">Plateforme — entreprises clientes</h1>
          <p className="text-[11.5px] text-gray-500 mt-0.5">
            Essais gratuits, envoi des coordonnées bancaires, confirmation manuelle des paiements.
          </p>
        </div>
        {landingVisits !== null && (
          <div
            className="flex items-center gap-2.5 bg-white border border-gray-200 rounded-xl px-4 py-2.5 shadow-sm"
            title="Nombre de fois où la page d'accueil publique a été chargée — un simple compteur, pas des analytics détaillées (pas de source, pas de pages, pas de visiteurs uniques)."
          >
            <Eye className="w-4 h-4 text-gray-400" />
            <div>
              <div className="text-[16px] font-extrabold text-gray-800 leading-none">{landingVisits.toLocaleString('fr-FR')}</div>
              <div className="text-[10.5px] text-gray-500 mt-0.5">Visites du site</div>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border-l-4 border-red-500 text-red-700 text-[12px] font-medium rounded-r-md">{error}</div>
      )}

      {demo && (
        <div className="bg-white border border-gray-200 rounded-xl shadow-sm px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <MonitorPlay className="w-4 h-4 text-navy mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-[13px] font-bold text-navy">Compte de démonstration</div>
              <div className="text-[11.5px] text-gray-500 mt-0.5">
                {demo.state === 'running'
                  ? `Création en cours… ${demo.log[demo.log.length - 1] ?? ''}`
                  : demo.state === 'error'
                    ? <span className="text-red-600">{demo.error}</span>
                    : demo.exists
                      ? <>Prêt — connexion <strong className="text-gray-700">demo</strong> / <strong className="text-gray-700">demo</strong>. Équipe et portail client : mot de passe <strong className="text-gray-700">demo1234</strong>.</>
                      : 'Une entreprise « Démo » complète : équipe, 10 clients, un mois de tâches, pointage, paie, factures, échéances et portail client.'}
              </div>
            </div>
          </div>
          {!demo.exists && demo.state !== 'running' && (
            <button
              onClick={startDemo}
              disabled={demoStarting}
              className="px-3.5 py-2 bg-navy hover:bg-navy-hover text-white rounded-lg text-[12px] font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              {demoStarting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MonitorPlay className="w-3.5 h-3.5" />}
              Créer le compte démo
            </button>
          )}
          {demo.state === 'running' && <Loader2 className="w-4 h-4 animate-spin text-gray-400" />}
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-xl shadow-sm">
        <button
          onClick={() => setShowBank(v => !v)}
          className="w-full flex items-center justify-between px-5 py-3.5 text-[13px] font-bold text-navy"
        >
          <span className="flex items-center gap-2"><Landmark className="w-4 h-4" /> Coordonnées bancaires (RIB envoyé aux clients)</span>
          <span className="text-gray-400 text-[12px] font-medium">{showBank ? 'Masquer' : 'Afficher'}</span>
        </button>
        {showBank && (
          <div className="px-5 pb-5 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-gray-100 pt-4">
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">Banque</label>
              <input value={bank.bankName} onChange={e => setBank({ ...bank, bankName: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-[13px]" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">RIB</label>
              <input value={bank.rib} onChange={e => setBank({ ...bank, rib: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-[13px]" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">IBAN</label>
              <input value={bank.iban} onChange={e => setBank({ ...bank, iban: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-[13px]" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">SWIFT</label>
              <input value={bank.swift} onChange={e => setBank({ ...bank, swift: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-[13px]" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-gray-500 mb-1">Instructions (facultatif)</label>
              <textarea value={bank.instructions} onChange={e => setBank({ ...bank, instructions: e.target.value })}
                rows={2} className="w-full px-3 py-2 border border-gray-300 rounded-lg text-[13px] resize-none" />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <button
                onClick={saveBank}
                disabled={bankSaving}
                className="px-4 py-2 bg-navy text-white rounded-lg text-[12.5px] font-semibold hover:bg-navy-hover disabled:opacity-60 flex items-center gap-2"
              >
                {bankSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : bankSaved ? <CheckCircle2 className="w-3.5 h-3.5" /> : null}
                {bankSaved ? 'Enregistré' : 'Enregistrer'}
              </button>
            </div>
          </div>
        )}
      </div>

      {companies.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-xl p-10 text-center shadow-sm">
          <p className="text-[13px] text-gray-500">Aucune entreprise pour le moment.</p>
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-200 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Rechercher : entreprise, contact, e-mail, téléphone…"
                className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-[12.5px] text-gray-700 focus:outline-none focus:ring-2 focus:ring-navy/20"
              />
            </div>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              title="Filtrer par statut"
              className="bg-white border border-gray-300 rounded-lg px-2.5 py-2 text-[12.5px] text-gray-700 focus:outline-none focus:ring-2 focus:ring-navy/20 cursor-pointer"
            >
              <option value="">Tous les statuts</option>
              {Object.entries(STATUS_LABELS).map(([value, labelText]) => (
                <option key={value} value={value}>{labelText}</option>
              ))}
            </select>
            {/* L'échéance se saisit à la main : ce filtre est ce qui rend
                « lesquelles restent à saisir » et « lesquelles sont passées »
                consultables sans parcourir toutes les pages. */}
            <select
              value={dueFilter}
              onChange={e => setDueFilter(e.target.value)}
              title="Filtrer par échéance"
              className="bg-white border border-gray-300 rounded-lg px-2.5 py-2 text-[12.5px] text-gray-700 focus:outline-none focus:ring-2 focus:ring-navy/20 cursor-pointer"
            >
              <option value="">Toutes les échéances</option>
              <option value="MISSING">Échéance à saisir</option>
              <option value="OVERDUE">Échéance passée</option>
              <option value="SOON">Échéance sous 30 jours</option>
            </select>
            {/* Les deux listes de période portent sur la date d'inscription —
                le libellé le dit, « Toutes les années » seul ne dirait pas de
                quelle date il parle. */}
            <span className="text-[11.5px] text-gray-400 shrink-0">Inscrite&nbsp;:</span>
            <PeriodFilter page={pager} />
          </div>
          {/* Sept colonnes ne tiennent plus sur un portable : le tableau défile
              dans son propre conteneur plutôt que de rogner les actions à
              droite — la page, elle, ne défile jamais horizontalement. */}
          <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] min-w-[980px]">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="text-left px-3 py-2.5 font-bold text-gray-500 uppercase text-[10.5px] tracking-wider">Entreprise</th>
                <th className="text-left px-3 py-2.5 font-bold text-gray-500 uppercase text-[10.5px] tracking-wider">Contact</th>
                <th className="text-left px-3 py-2.5 font-bold text-gray-500 uppercase text-[10.5px] tracking-wider">Statut</th>
                <th
                  className="text-left px-3 py-2.5 font-bold text-gray-500 uppercase text-[10.5px] tracking-wider"
                  title="Nombre de fiches clients créées — dit si le compte a réellement commencé à s'en servir, pas seulement s'il existe."
                >
                  Fichier clients
                </th>
                <th className="text-left px-3 py-2.5 font-bold text-gray-500 uppercase text-[10.5px] tracking-wider">Inscription</th>
                <th className="text-left px-3 py-2.5 font-bold text-gray-500 uppercase text-[10.5px] tracking-wider">Échéance</th>
                <th className="text-left px-3 py-2.5 font-bold text-gray-500 uppercase text-[10.5px] tracking-wider">Offre</th>
                <th className="text-right px-3 py-2.5 font-bold text-gray-500 uppercase text-[10.5px] tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pager.pageRows.map(c => {
                const remaining = daysLeft(c.trialEndsAt);
                return (
                  <tr key={c.id} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50/60">
                    <td className="px-3 py-3">
                      <div className="font-semibold text-gray-800">{c.name}</div>
                      {c.status === 'TRIAL' && remaining !== null && (
                        <div className="text-[11px] text-gray-400 mt-0.5">
                          {remaining >= 0 ? `${remaining} j restant(s)` : 'Essai terminé'}
                        </div>
                      )}
                      {/* Parrainage : pour une entreprise déjà active il n'y a
                          pas de date d'essai à repousser, la récompense est un
                          avoir. Il doit se voir ici, sinon personne ne
                          l'applique et le mois promis n'existe jamais. */}
                      {!!c.referralCreditMonths && (
                        <div className="text-[11px] text-emerald-700 font-medium mt-0.5">
                          {c.referralCreditMonths} mois offert(s) à déduire
                        </div>
                      )}
                      {/* Parrainage par utilisateur : dit à la fois quelle
                          entreprise et quelle personne, précisément, y a
                          droit — `referredByUserName` vient déjà résolu du
                          serveur, seul le nom de l'entreprise parraine se
                          cherche ici, dans la liste déjà chargée. */}
                      {!!c.referredByCompanyId && (
                        <div className="text-[11px] text-gray-400 mt-0.5">
                          Parrainé par : {companies.find(p => p.id === c.referredByCompanyId)?.name || 'entreprise inconnue'}
                          {c.referredByUserName ? ` (${c.referredByUserName})` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="text-gray-700">{c.contactName}</div>
                      <div className="flex items-center gap-3 mt-0.5 text-[11px] text-gray-400">
                        {c.contactEmail && <span className="flex items-center gap-1"><Mail className="w-3 h-3" />{c.contactEmail}</span>}
                        {c.phone && <span className="flex items-center gap-1"><Phone className="w-3 h-3" />{c.phone}</span>}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${STATUS_STYLE[c.status] || 'bg-gray-100 text-gray-500'}`}>
                        {STATUS_LABELS[c.status] || c.status}
                      </span>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {!c.clientsCount ? (
                        <span
                          className="text-[11px] font-medium text-gray-400"
                          title="Aucune fiche client créée — le compte existe mais n'a pas encore été utilisé."
                        >
                          Aucune donnée
                        </span>
                      ) : (
                        <span className="text-[12.5px] font-semibold text-gray-700">
                          {c.clientsCount} client{c.clientsCount > 1 ? 's' : ''}
                          {c.activeClientsCount !== undefined && c.activeClientsCount !== c.clientsCount && (
                            <span className="block text-[11px] font-medium text-gray-400">{c.activeClientsCount} actif{c.activeClientsCount > 1 ? 's' : ''}</span>
                          )}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-gray-700" title="Date de création du compte">
                      {fdate(c.createdAt)}
                    </td>
                    {/* L'échéance : la fin d'essai tant que rien n'est payé,
                        la fin de l'abonnement ensuite. Une date dépassée est
                        signalée en rouge et **rien d'autre** — la fermeture
                        d'un accès reste une décision prise à la main, par le
                        bouton de la fiche. */}
                    <td className="px-3 py-3 whitespace-nowrap">{(() => {
                      const due = dueDateOf(c);
                      const left = daysLeft(due);
                      if (!due) {
                        return needsDueDate(c) ? (
                          <span
                            className="text-[11.5px] font-semibold text-[#B54708] bg-[#FFFAEB] px-2 py-0.5 rounded-full"
                            title="Aucune échéance enregistrée — elle se saisit à la main dans la fiche (bouton Modifier)."
                          >
                            À définir
                          </span>
                        ) : (
                          <span className="text-gray-300">—</span>
                        );
                      }
                      const over = left !== null && left < 0;
                      return (
                        <div title={c.status === 'TRIAL' ? "Fin de la période d'essai" : "Fin de l'abonnement en cours — à repousser à chaque règlement"}>
                          <div className={over ? 'text-red-600 font-semibold' : 'text-gray-700'}>{fdate(due)}</div>
                          <div className={`text-[11px] ${over ? 'text-red-500' : 'text-gray-400'}`}>
                            {left === null ? '' : over ? `échue depuis ${-left} j` : `${left} j restant(s)`}
                          </div>
                        </div>
                      );
                    })()}</td>
                    <td className="px-3 py-3">
                      <select
                        value={planFor(c)}
                        onChange={e => setPlanPick({ ...planPick, [c.id]: e.target.value })}
                        className="px-2 py-1.5 border border-gray-300 rounded-lg text-[12px] bg-white"
                        // Une entreprise active sur une offre retirée peut être
                        // basculée sur la formule évolutive (puis Confirmer) ;
                        // sinon le choix reste figé une fois l'abonnement actif.
                        disabled={c.status === 'ACTIVE' && !planMeta(c.plan)?.legacy}
                      >
                        {/* Une entreprise encore sur une offre retirée garde
                            son option, sinon le <select> afficherait la
                            première offre du catalogue comme si c'était la
                            sienne. Elle ne peut pas y revenir une fois
                            changée : elle n'est pas dans la liste vendue. */}
                        {!planMeta(planFor(c))?.legacy ? null : (
                          <option value={planFor(c)}>{planLabel(planFor(c))}</option>
                        )}
                        {SELLABLE_PLANS.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.clientTiered ? `${p.label} — par paliers de clients` : `${p.label} — ${formatDT(p.priceDT)}/mois`}
                          </option>
                        ))}
                      </select>
                      {(() => {
                        const meta = planMeta(planFor(c));
                        if (!meta) return null;
                        const discount = pendingDiscount(c);
                        if (meta.clientTiered) {
                          const active = c.activeClientsCount ?? 0;
                          const tier = clientTierFor(active);
                          const cycle = cycleFor(c);
                          const custom = Number(customPick[c.id] ?? c.customMonthlyDT);
                          const monthly = tier.custom ? (custom > 0 ? custom : null) : tier.monthlyDT;
                          const base = monthly === null ? null : periodPriceDT(monthly, cycle);
                          const paidMax = c.subscribedClientTierMax ?? FREE_CLIENT_LIMIT;
                          const sfx = cycle === 'ANNUAL' ? '/an' : '/mois';
                          return (
                            <div className="text-[11px] text-gray-400 mt-1 space-y-1">
                              <div>
                                {active} client{active > 1 ? 's' : ''} actif{active > 1 ? 's' : ''} — {tier.label}
                                {c.expectedClients ? <span> · annoncé : {c.expectedClients}</span> : null}
                              </div>
                              {active > paidMax && (
                                <div className="text-amber-700 font-semibold">Palier dépassé (payé jusqu'à {paidMax}) — à ajuster</div>
                              )}
                              <select
                                value={cycle}
                                onChange={e => setCyclePick({ ...cyclePick, [c.id]: e.target.value as BillingCycle })}
                                className="px-1.5 py-1 border border-gray-300 rounded-md text-[11px] bg-white text-gray-700"
                              >
                                <option value="MONTHLY">Mensuel</option>
                                <option value="ANNUAL">Annuel (2 mois offerts)</option>
                              </select>
                              {tier.custom && (
                                <input
                                  type="number" min={1} placeholder="Montant mensuel (DT)"
                                  value={customPick[c.id] ?? (c.customMonthlyDT ? String(c.customMonthlyDT) : '')}
                                  onChange={e => setCustomPick({ ...customPick, [c.id]: e.target.value })}
                                  className="block w-36 px-1.5 py-1 border border-gray-300 rounded-md text-[11px] text-gray-700"
                                />
                              )}
                              {base === null ? (
                                <div className="text-amber-700">Sur mesure — saisir le montant mensuel</div>
                              ) : base === 0 ? (
                                <div>Découverte — gratuit</div>
                              ) : discount > 0 ? (
                                <div className="text-emerald-700 font-medium">
                                  {formatDT(discountedPriceDT(base, discount))}{sfx} — remise parrainage −{discount} %
                                </div>
                              ) : (
                                <div>{formatDT(base)}{sfx}</div>
                              )}
                              {c.status === 'ACTIVE' && c.subscriptionPriceDT !== undefined && (
                                <div className="text-gray-500">Facturé {formatDT(c.subscriptionPriceDT)}{c.billingCycle === 'ANNUAL' ? '/an' : '/mois'}</div>
                              )}
                            </div>
                          );
                        }
                        // Le nombre de sièges à afficher est celui de la
                        // **fiche** (`c.seatLimit`/`c.portalSeatLimit`), pas
                        // celui du catalogue : pour une offre dynamique, c'est
                        // le nombre réellement demandé à l'inscription ou
                        // négocié depuis cette même console — celui du
                        // catalogue n'est qu'un repli d'affichage (voir le
                        // commentaire de `seatLimit` dans plans.ts). Même
                        // raison pour le prix : `planPriceForSeats()` le
                        // recalcule pour ce nombre-là, jamais le prix de base
                        // seul.
                        const seats = c.seatLimit ?? meta.seatLimit;
                        const price = planPriceForSeats(meta, seats);
                        return (
                          <div className="text-[11px] text-gray-400 mt-1">
                            {seats} util. + {c.portalSeatLimit ?? meta.portalSeatLimit} portail
                            {/* Le prix à encaisser, remise de parrainage
                                déduite : c'est ce chiffre-là qu'il faut
                                facturer, pas celui du catalogue. */}
                            {discount > 0 ? (
                              <div className="text-emerald-700 font-medium">
                                {formatDT(discountedPriceDT(price, discount))}/mois — remise parrainage −{discount} %
                              </div>
                            ) : (
                              <div>{formatDT(price)}/mois</div>
                            )}
                            {c.status === 'ACTIVE' && c.subscriptionPriceDT !== undefined && (
                              <div className="text-gray-500">Facturé {formatDT(c.subscriptionPriceDT)}/mois</div>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-2">
                        {/* Modifier ouvre la fiche complète — les utilisateurs
                            de l'entreprise s'y gèrent aussi, l'action n'a pas
                            disparu avec le bouton qui était ici. Supprimer
                            passe par la même fiche : la confirmation par nom
                            exact ne tient pas dans une ligne de tableau. */}
                        <button
                          onClick={() => setEditCompany(c)}
                          title="Modifier l'entreprise"
                          className="px-2.5 py-1.5 border border-gray-300 rounded-lg text-[11.5px] font-medium text-gray-700 hover:bg-gray-50 flex items-center gap-1.5"
                        >
                          <Pencil className="w-3.5 h-3.5" /> Modifier
                        </button>
                        <button
                          onClick={() => { setEditCompany(c); setOpenDelete(true); }}
                          title="Supprimer l'entreprise et toutes ses données"
                          className="px-2.5 py-1.5 border border-red-200 rounded-lg text-[11.5px] font-medium text-red-600 hover:bg-red-50 flex items-center gap-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Supprimer
                        </button>
                        {/* La formule évolutive démarre ACTIVE (Découverte gratuite) :
                            RIB et Confirmer restent disponibles pour encaisser un
                            changement de palier ou un renouvellement. */}
                        {(c.status !== 'ACTIVE' || !!planMeta(planFor(c))?.clientTiered) && (
                          <>
                            <button
                              onClick={() => sendRib(c)}
                              disabled={busyId === c.id}
                              title="Envoyer le RIB par email"
                              className="px-2.5 py-1.5 border border-gray-300 rounded-lg text-[11.5px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 flex items-center gap-1.5"
                            >
                              <Send className="w-3.5 h-3.5" /> RIB
                            </button>
                            <button
                              onClick={() => confirmPayment(c)}
                              disabled={busyId === c.id}
                              className="px-2.5 py-1.5 bg-navy text-white rounded-lg text-[11.5px] font-semibold hover:bg-navy-hover disabled:opacity-50 flex items-center gap-1.5"
                            >
                              {busyId === c.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                              Confirmer
                            </button>
                          </>
                        )}
                        {c.status === 'ACTIVE' && !planMeta(planFor(c))?.clientTiered && <span className="text-[11.5px] text-gray-400">Actif</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {pager.pageRows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[13px] text-gray-500">
                    Aucune entreprise ne correspond à ces filtres.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
          <div className="px-4 pb-4">
            <PaginationBar page={pager} unit="entreprises" />
          </div>
        </div>
      )}

      {editCompany && (
        <CompanyEditModal
          company={editCompany as any}
          startInDeleteMode={openDelete}
          onClose={() => { setEditCompany(null); setOpenDelete(false); load(); }}
          onSaved={() => { setEditCompany(null); setOpenDelete(false); load(); }}
          onDeleted={() => { setEditCompany(null); setOpenDelete(false); load(); }}
          onManageUsers={() => { setUsersCompany(editCompany); setEditCompany(null); setOpenDelete(false); }}
        />
      )}

      {usersCompany && (
        <PlatformUsersModal
          companyId={usersCompany.id}
          companyName={usersCompany.name}
          plan={usersCompany.plan}
          onClose={() => setUsersCompany(null)}
        />
      )}
    </main>
  );
};
