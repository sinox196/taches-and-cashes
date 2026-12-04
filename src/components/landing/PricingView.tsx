import React, { useState } from 'react';
import { Users, LayoutGrid, Gift, Sparkles, TrendingUp, Check } from 'lucide-react';
import {
  CLIENT_TIERS, clientTierFor, formatDT, FREE_CLIENT_LIMIT, CLIENT_TIER_SIZE, CLIENT_TIER_PRICE_DT,
  MAX_TIERED_CLIENTS, ANNUAL_MONTHS_BILLED, TIERED_FEATURES, REFERRAL_DISCOUNT_PERCENT,
} from '../../constants/plans';

/**
 * La page Tarifs — section 3 « Tarifs et offres » du document commercial.
 *
 * Tout chiffre affiché ici vient de [plans.ts](../../constants/plans.ts)
 * (`clientTierFor`, `CLIENT_TIERS`) : le même calcul que le mail de RIB et la
 * confirmation de paiement côté serveur, pour qu'un prix annoncé sur cette
 * page ne puisse jamais différer de celui qui sera demandé.
 */

/** Le curseur va un cran au-delà de la grille, pour montrer le cas « sur mesure ». */
const SLIDER_MAX = MAX_TIERED_CLIENTS + CLIENT_TIER_SIZE;

/** Les lignes du tableau replié : comme dans le document, les premiers paliers, « … », puis le dernier. */
const HEAD_ROWS = 6;

interface PricingViewProps {
  /** Ouvre l'inscription, avec la taille de portefeuille choisie sur le calculateur. */
  onSignup: (expectedClients: number) => void;
  /** Ouvre la demande d'offre sur mesure (au-delà de 200 clients). */
  onCustom: () => void;
}

export const PricingView: React.FC<PricingViewProps> = ({ onSignup, onCustom }) => {
  const [clients, setClients] = useState<number>(FREE_CLIENT_LIMIT);
  const [annual, setAnnual] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const tier = clientTierFor(clients);
  const set = (n: number) => setClients(Math.max(1, Math.min(SLIDER_MAX, Math.round(n) || 1)));

  const rows = showAll
    ? CLIENT_TIERS
    : [...CLIENT_TIERS.slice(0, HEAD_ROWS), null, CLIENT_TIERS[CLIENT_TIERS.length - 1]];
  const isCurrent = (t: typeof tier) => !tier.custom && t.min === tier.min;

  return (
    <>
      {/* HERO */}
      <section className="marketing-page-intro pt-[88px] px-6 sm:px-10 pb-10 bg-[linear-gradient(180deg,#FBFCFD_0%,#F2F4F7_100%)]">
        <div className="max-w-[780px] mx-auto text-center">
          <h1 className="mt-[22px] text-[34px] sm:text-[42px] font-extrabold text-navy tracking-[-0.02em] leading-[1.15]">
            Un tarif qui grandit avec votre portefeuille
          </h1>
          <p className="mt-[18px] text-[16.5px] text-[#5B6472] leading-[1.6]">
            La tarification de Tâches &amp; Cash est indexée sur la taille de votre portefeuille de clients, afin
            d'accompagner la croissance de votre cabinet en toute transparence.
          </p>
          <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
            <div className="flex items-start gap-3 bg-white border border-[#E6E9EE] rounded-xl px-4 py-3.5">
              <span className="w-9 h-9 rounded-lg bg-[#E3F7F5] text-[#00857C] flex items-center justify-center shrink-0"><Users className="w-[18px] h-[18px]" /></span>
              <div>
                <p className="text-[14px] font-bold text-navy">Utilisateurs internes illimités</p>
                <p className="text-[12.5px] text-[#5B6472] leading-snug mt-0.5">Collaborateurs, superviseurs ou stagiaires : autant de comptes que nécessaire, sans surcoût.</p>
              </div>
            </div>
            <div className="flex items-start gap-3 bg-white border border-[#E6E9EE] rounded-xl px-4 py-3.5">
              <span className="w-9 h-9 rounded-lg bg-[#E3F7F5] text-[#00857C] flex items-center justify-center shrink-0"><LayoutGrid className="w-[18px] h-[18px]" /></span>
              <div>
                <p className="text-[14px] font-bold text-navy">Accès complet à tous les modules</p>
                <p className="text-[12.5px] text-[#5B6472] leading-snug mt-0.5">Suivi des temps, facturation, paie, outils de travail, portail client — dans toutes les formules.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CALCULATEUR + GRILLE */}
      <section className="pt-6 px-6 sm:px-10 pb-16 bg-[#F2F4F7]">
        <div className="max-w-[1040px] mx-auto grid grid-cols-1 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] gap-6 items-start">
          {/* Calculateur */}
          <div className="pricing-card rounded-[20px] px-[28px] py-8 bg-navy shadow-[0_30px_60px_-20px_rgba(13,27,42,0.4)] text-left">
            <h2 className="text-[15px] font-bold text-white">Votre portefeuille</h2>
            <p className="text-[13px] mt-1 text-white/55">Nombre de clients actifs</p>

            <div className="mt-5 flex items-center gap-3">
              <button type="button" onClick={() => set(clients - 1)} disabled={clients <= 1} aria-label="Retirer un client"
                className="w-9 h-9 rounded-lg bg-turquoise text-navy text-[17px] font-bold disabled:opacity-30">−</button>
              <input
                type="number" min={1} max={SLIDER_MAX} value={clients}
                onChange={e => set(Number(e.target.value))}
                aria-label="Nombre de clients actifs"
                className="w-20 text-center rounded-lg bg-white/10 text-white text-[18px] font-extrabold py-1.5 border border-white/15 focus:outline-none focus:border-turquoise"
              />
              <button type="button" onClick={() => set(clients + 1)} disabled={clients >= SLIDER_MAX} aria-label="Ajouter un client"
                className="w-9 h-9 rounded-lg bg-turquoise text-navy text-[17px] font-bold disabled:opacity-30">+</button>
              <span className="text-[13px] font-semibold text-white/80">clients</span>
            </div>
            <input
              type="range" min={1} max={SLIDER_MAX} value={clients}
              onChange={e => set(Number(e.target.value))}
              aria-label="Curseur du nombre de clients actifs"
              className="mt-4 w-full accent-[#00B3A6]"
            />

            <div className="mt-4 inline-flex rounded-lg bg-white/10 p-1 text-[12.5px] font-semibold">
              <button type="button" onClick={() => setAnnual(false)}
                className={`px-3 py-1.5 rounded-md ${!annual ? 'bg-white text-navy' : 'text-white/70'}`}>Mensuel</button>
              <button type="button" onClick={() => setAnnual(true)}
                className={`px-3 py-1.5 rounded-md ${annual ? 'bg-white text-navy' : 'text-white/70'}`}>Annuel · 2 mois offerts</button>
            </div>

            <p className="mt-6 text-[12.5px] font-semibold uppercase tracking-[0.04em] text-turquoise">{tier.label}</p>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-[40px] font-extrabold text-white">
                {tier.custom ? 'Sur mesure' : tier.free ? 'Gratuit' : formatDT((annual ? tier.annualDT : tier.monthlyDT) ?? 0)}
              </span>
              {!tier.custom && !tier.free && <span className="text-[14px] text-white/55">{annual ? '/ an' : '/ mois'}</span>}
            </div>
            <p className="text-[12.5px] mt-1 text-white/55 min-h-[18px]">
              {tier.custom
                ? `Au-delà de ${MAX_TIERED_CLIENTS} clients, une proposition adaptée à votre cabinet.`
                : tier.free
                  ? 'Sans limite de durée, tant que vous restez à 5 clients actifs ou moins.'
                  : annual
                    ? `soit ${formatDT((tier.monthlyDT ?? 0) * ANNUAL_MONTHS_BILLED / 12)} / mois — ${ANNUAL_MONTHS_BILLED} mois facturés pour 12`
                    : `ou ${formatDT(tier.annualDT ?? 0)} / an en paiement annuel`}
            </p>

            <div className="h-px my-6 bg-white/[0.12]" />
            <div className="flex flex-col gap-2.5">
              {TIERED_FEATURES.slice(0, 7).map(f => (
                <div key={f} className="flex items-start gap-2.5">
                  <span className="w-4 h-4 mt-0.5 rounded-full flex items-center justify-center bg-turquoise text-navy shrink-0"><Check className="w-2.5 h-2.5" strokeWidth={4} /></span>
                  <span className="text-[13px] leading-snug text-white/85">{f}</span>
                </div>
              ))}
            </div>

            <button
              onClick={() => (tier.custom ? onCustom() : onSignup(clients))}
              className="mt-7 w-full py-[14px] px-6 rounded-xl text-[14.5px] font-bold transition-colors bg-turquoise text-navy hover:bg-white"
            >
              {tier.custom ? 'Demander une offre sur mesure' : 'Commencez gratuitement !'}
            </button>
          </div>

          {/* Grille des paliers */}
          <div className="rounded-[20px] bg-white border border-[#E6E9EE] overflow-hidden text-left">
            <div className="overflow-x-auto">
              <table className="w-full text-[13.5px]">
                <thead>
                  <tr className="bg-[#F7F9FB] text-navy">
                    <th className="px-5 py-3.5 font-bold">Portefeuille (clients actifs)</th>
                    <th className="px-4 py-3.5 font-bold whitespace-nowrap">Tarif mensuel</th>
                    <th className="px-4 py-3.5 font-bold">Paiement annuel <span className="font-medium text-emerald-600">(2 mois offerts)</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t, i) => t === null ? (
                    <tr key="gap" className="border-t border-[#EEF1F4]">
                      <td colSpan={3} className="px-5 py-2.5 text-[12.5px] text-[#8A93A0] italic">
                        … +{CLIENT_TIER_PRICE_DT} DT par tranche de {CLIENT_TIER_SIZE} clients
                        <button type="button" onClick={() => setShowAll(true)} className="ml-2 not-italic text-turquoise font-semibold hover:underline">Voir toute la grille</button>
                      </td>
                    </tr>
                  ) : (
                    <tr key={t.min} className={`border-t border-[#EEF1F4] ${isCurrent(t) ? 'bg-[#E3F7F5]' : ''}`}>
                      <td className="px-5 py-3 text-navy">
                        {t.free ? <><strong>1 à {t.max} clients</strong> <span className="text-[#00857C] font-semibold">(Offre Découverte)</span></> : t.label}
                      </td>
                      <td className="px-4 py-3 font-bold text-navy whitespace-nowrap">{t.free ? 'Gratuit (0 DT)' : `${formatDT(t.monthlyDT ?? 0)} / mois`}</td>
                      <td className="px-4 py-3 font-bold text-navy whitespace-nowrap">{formatDT(t.annualDT ?? 0)}{t.free ? '' : ' / an'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {showAll && (
              <button type="button" onClick={() => setShowAll(false)} className="w-full py-2.5 text-[12.5px] text-turquoise font-semibold border-t border-[#EEF1F4] hover:bg-[#F7F9FB]">
                Réduire la grille
              </button>
            )}
            <div className="px-5 py-4 bg-[#E3F7F5] border-t border-[#B6E7E1] text-[13px] text-[#22453F] leading-relaxed">
              <strong>Au-delà de {MAX_TIERED_CLIENTS} clients :</strong> des formules sur mesure sont disponibles pour les grands
              cabinets.{' '}
              <button type="button" onClick={onCustom} className="text-[#00655E] font-semibold underline">Contactez notre équipe</button>{' '}
              pour obtenir une proposition adaptée.
            </div>
          </div>
        </div>
      </section>

      {/* 3.1 / 3.2 / 3.3 */}
      <section className="px-6 sm:px-10 pb-[100px] bg-[#F2F4F7]">
        <div className="max-w-[1040px] mx-auto grid grid-cols-1 md:grid-cols-3 gap-5 text-left">
          <OfferCard
            icon={<Sparkles className="w-[18px] h-[18px]" />}
            title="Offre Découverte"
            subtitle={`1 à ${FREE_CLIENT_LIMIT} clients — Gratuit`}
            intro="Idéale pour les indépendants qui démarrent, ou pour tester la plateforme en conditions réelles sans limite de durée."
            points={[
              ['Gratuité permanente', `aucun frais d'abonnement tant que votre portefeuille ne dépasse pas ${FREE_CLIENT_LIMIT} dossiers clients actifs.`],
              ['Fonctionnalités complètes', 'accès sans restriction à tous les modules et création illimitée de documents (factures, devis, bulletins de paie).'],
            ]}
          />
          <OfferCard
            icon={<TrendingUp className="w-[18px] h-[18px]" />}
            title="Formules évolutives"
            subtitle={`À partir de ${FREE_CLIENT_LIMIT + 1} clients`}
            intro={`L'abonnement s'ajuste par paliers de ${CLIENT_TIER_SIZE} clients (${CLIENT_TIER_PRICE_DT} DT / mois par tranche).`}
            points={[
              ['Clients actifs uniquement', 'seuls les dossiers au statut « Actif » comptent. Les dossiers archivés ou inactifs restent consultables sans impacter votre tarif.'],
              ['Paiement annuel', `2 mois offerts — ${ANNUAL_MONTHS_BILLED} mois facturés pour 12 mois d'utilisation.`],
              ['Souplesse', "en cas de dépassement de votre palier, un e-mail d'information est envoyé à l'administrateur du cabinet pour ajuster l'abonnement, sans jamais bloquer votre travail."],
            ]}
          />
          <OfferCard
            icon={<Gift className="w-[18px] h-[18px]" />}
            title="Programme de parrainage"
            subtitle="Un code personnel pour chaque collaborateur"
            intro="Depuis l'écran « Parrainage » de la barre latérale."
            points={[
              ['Récompense parrain', "un crédit équivalent à 1 mois d'abonnement quand un confrère souscrit un abonnement payant avec votre code."],
              ['Remise filleul', `${REFERRAL_DISCOUNT_PERCENT} % de remise immédiate sur son premier règlement d'abonnement.`],
              ['Validation', "dès le règlement effectif du premier abonnement payant du filleul — l'inscription gratuite sur l'Offre Découverte ne déclenche pas de récompense."],
            ]}
          />
        </div>
      </section>
    </>
  );
};

const OfferCard: React.FC<{
  icon: React.ReactNode; title: string; subtitle: string; intro: string; points: [string, string][];
}> = ({ icon, title, subtitle, intro, points }) => (
  <div className="rounded-[18px] bg-white border border-[#E6E9EE] px-6 py-6 flex flex-col">
    <span className="w-9 h-9 rounded-lg bg-[#E3F7F5] text-[#00857C] flex items-center justify-center">{icon}</span>
    <h3 className="mt-4 text-[16px] font-extrabold text-navy">{title}</h3>
    <p className="text-[12.5px] font-semibold text-[#00857C] mt-0.5">{subtitle}</p>
    <p className="text-[13px] text-[#5B6472] mt-3 leading-relaxed">{intro}</p>
    <ul className="mt-3 flex flex-col gap-2.5">
      {points.map(([k, v]) => (
        <li key={k} className="text-[13px] text-[#3D4655] leading-relaxed">
          <strong className="text-navy">{k} :</strong> {v}
        </li>
      ))}
    </ul>
  </div>
);
