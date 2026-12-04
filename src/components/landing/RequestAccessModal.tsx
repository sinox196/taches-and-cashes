import React, { useEffect, useRef, useState } from 'react';
import { X, Loader2, Mail, CheckCircle2, Lock, Phone, Building2 } from 'lucide-react';
import { friendlyError } from '../../utils/errors';
import { useAuth } from '../../context/AuthContext';
import { SECTEURS, type Secteur } from '../../constants/secteurs';
import {
  SELLABLE_PLANS, REFERRAL_DISCOUNT_PERCENT, planMeta, planPriceForSeats, formatDT,
  clientTierFor, FREE_CLIENT_LIMIT,
} from '../../constants/plans';

interface RequestAccessModalProps {
  plan: string;
  /** Le nombre d'utilisateurs choisi sur la carte cliquée — la modale démarre dessus plutôt que de repartir de zéro. */
  initialSeats?: number;
  /** Formule évolutive : la taille de portefeuille choisie sur le calculateur de la page Tarifs. */
  initialClients?: number;
  onClose: () => void;
}

/**
 * Le libellé de la carte cliquée -> le code que le serveur attend. Dérivé de
 * [plans.ts](../../constants/plans.ts) pour qu'ajouter ou renommer une offre
 * reste une seule édition : une table écrite à la main ici finirait par ne
 * plus reconnaître un pack et retomberait silencieusement sur le formulaire
 * de contact.
 */
const PLAN_CODES: Record<string, string> =
  Object.fromEntries(SELLABLE_PLANS.map(p => [p.label, p.id]));

/**
 * Two different flows behind one modal, picked by which pricing card was
 * clicked:
 *
 * - The standard packs (see plans.ts) are a real
 *   signup — POST /api/signup provisions an isolated company immediately
 *   (TRIAL, full feature access, free for the trial period) and logs the
 *   visitor straight in. No payment happens here; converting to a paid plan
 *   is a platform-admin action later, after a sales call, once payment is
 *   manually confirmed.
 * - "Sur mesure" (beyond the largest pack) stays a lead-capture request — a custom deal is
 *   inherently a conversation, not a form. POST /api/orders records it and
 *   notifies contact@taches-and-cash.com.
 */
export const RequestAccessModal: React.FC<RequestAccessModalProps> = ({ plan, initialSeats, initialClients, onClose }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = 'hidden';
    return () => { dialog?.close(); document.body.style.overflow = previousOverflow; };
  }, []);
  const { login } = useAuth();
  const isSignup = plan in PLAN_CODES;

  // Une offre dynamique (prix par utilisateur) affiche un champ de plus et
  // un aperçu de prix qui se recalcule en direct — les deux via
  // `planPriceForSeats()`, la même fonction que la carte de tarifs et le
  // serveur, pour que ce que la modale annonce ne puisse jamais diverger de
  // ce que `POST /api/signup` accordera réellement.
  const meta = isSignup ? planMeta(PLAN_CODES[plan]) : null;
  const dynamicPlan = !!meta?.pricePerExtraUserDT;
  const baseSeats = meta?.baseSeats ?? 1;
  const [seats, setSeats] = useState<number>(() => Math.max(baseSeats, initialSeats || baseSeats));
  // Formule évolutive : le prix suit les clients actifs, pas les comptes.
  // Le nombre saisi ici est une estimation, gardée pour notre équipe — le
  // compte démarre de toute façon sur la Découverte gratuite, et le palier
  // réel se calcule plus tard sur les clients effectivement en base.
  const tieredPlan = !!meta?.clientTiered;
  const [expectedClients, setExpectedClients] = useState<number>(() => Math.max(1, initialClients || FREE_CLIENT_LIMIT));
  const expectedTier = clientTierFor(expectedClients);

  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [secteur, setSecteur] = useState<Secteur>('CABINET');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState(''); // honeypot — real visitors never see this field
  const [sending, setSending] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  const [signedUp, setSignedUp] = useState(false);
  const [error, setError] = useState('');

  /**
   * Le code de parrainage : pré-rempli depuis l'URL d'arrivée (`/?ref=CODE`)
   * quand il y en a un, mais **saisissable à la main** — un parrain le donne
   * aussi bien au téléphone qu'en lien (voir `referralCodeFor` côté serveur :
   * l'alphabet exclut I/O/0/1 précisément pour ça). C'est le serveur qui
   * décide si le code vaut quelque chose au moment de l'envoi ; un code
   * inconnu ou un parrain sans abonnement actif n'accorde rien, sans faire
   * échouer l'inscription.
   */
  const [referralCodeInput, setReferralCodeInput] = useState(
    () => new URLSearchParams(window.location.search).get('ref') || '',
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (isSignup && password !== confirmPassword) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }

    setSending(true);
    try {
      if (isSignup) {
        const res = await fetch('/api/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            companyName, contactName, contactEmail, phone, password, confirmPassword,
            plan: PLAN_CODES[plan], website, secteur,
            referralCode: referralCodeInput.trim(),
            // Ignoré côté serveur pour une offre à prix plat (clampSeatsForPlan
            // retombe alors sur son seatLimit fixe) — envoyé quand même, le
            // serveur décide, pas ce composant.
            seats,
            ...(tieredPlan ? { expectedClients } : {}),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error || 'Une erreur est survenue.');
          return;
        }
        login(data.token, data.user);
        setSignedUp(true);
      } else {
        const res = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: contactName, email: contactEmail, company: companyName, plan, message, website }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error || 'Une erreur est survenue.');
          return;
        }
        setReference(data.reference);
      }
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setSending(false);
    }
  };

  // Signup succeeded: login() has already switched the app into the
  // authenticated shell behind this modal, so there is nothing left to show
  // here — closing it reveals the real app immediately.
  if (signedUp) return null;

  return (
    <dialog ref={dialogRef} aria-labelledby="request-access-title" className="request-access-dialog" onCancel={event => { event.preventDefault(); onClose(); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden max-h-[90dvh] flex flex-col">
        <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between shrink-0">
          <h2 id="request-access-title" className="text-[16px] font-bold text-navy">
            {reference ? 'Demande envoyée' : isSignup ? `Créer votre compte — ${plan}` : `Demande d'accès — ${plan}`}
          </h2>
          <button aria-label="Fermer le formulaire" onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1 rounded-md hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        {reference ? (
          <div className="px-6 py-10 text-center">
            <div className="w-14 h-14 rounded-full bg-turquoise/10 text-turquoise flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <p className="text-[14.5px] font-semibold text-gray-900 mb-1.5">Merci pour votre intérêt !</p>
            <p className="text-[13.5px] text-gray-600 leading-relaxed">
              Nous vous recontactons sous 24–48h pour établir une offre sur mesure.
            </p>
            <p className="mt-3 text-[12px] text-gray-400">
              Référence : <span className="font-mono font-semibold text-gray-600">{reference}</span>
            </p>
            <button
              onClick={onClose}
              className="mt-6 px-5 py-2.5 bg-navy text-white rounded-lg text-[13.5px] font-semibold hover:bg-navy-hover"
            >
              Fermer
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4 overflow-y-auto">
            {isSignup && (
              <p className="text-[12.5px] text-gray-500 bg-canvas rounded-lg px-3 py-2.5 leading-relaxed">
                {tieredPlan
                  ? `Votre compte est actif immédiatement sur l'Offre Découverte, gratuite jusqu'à ${FREE_CLIENT_LIMIT} clients actifs — tous les modules, utilisateurs illimités, aucune carte bancaire. Au-delà, l'abonnement s'ajuste par paliers.`
                  : "Accès complet et gratuit pendant votre période d'essai — aucune carte bancaire requise. Nous vous appellerons pour choisir votre offre définitive."}
              </p>
            )}

            {isSignup && tieredPlan && (
              <div className="rounded-lg border border-gray-200 px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-[12.5px] font-semibold text-gray-700">Clients actifs (estimation)</label>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setExpectedClients(n => Math.max(1, n - 1))}
                      disabled={expectedClients <= 1}
                      aria-label="Retirer un client"
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[15px] font-bold bg-gray-100 text-navy disabled:opacity-30"
                    >
                      −
                    </button>
                    <span className="text-[14px] font-bold text-navy w-8 text-center">{expectedClients}</span>
                    <button
                      type="button"
                      onClick={() => setExpectedClients(n => n + 1)}
                      aria-label="Ajouter un client"
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[15px] font-bold bg-gray-100 text-navy"
                    >
                      +
                    </button>
                  </div>
                </div>
                <p className="mt-1.5 text-[13px] text-navy font-semibold">
                  {expectedTier.label} —{' '}
                  {expectedTier.custom ? 'offre sur mesure' : expectedTier.free ? 'gratuit' : `${formatDT(expectedTier.monthlyDT ?? 0)} / mois`}
                </p>
              </div>
            )}

            {/* Le curseur d'utilisateurs et l'aperçu de prix ne concernent
                que les trois offres à tarif dynamique — Freelancer est
                gratuit à un siège, rien à ajuster. */}
            {isSignup && dynamicPlan && (
              <div className="rounded-lg border border-gray-200 px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-[12.5px] font-semibold text-gray-700">Nombre d'utilisateurs</label>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSeats(s => Math.max(baseSeats, s - 1))}
                      disabled={seats <= baseSeats}
                      aria-label="Retirer un utilisateur"
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[15px] font-bold bg-gray-100 text-navy disabled:opacity-30"
                    >
                      −
                    </button>
                    <span className="text-[14px] font-bold text-navy w-6 text-center">{seats}</span>
                    <button
                      type="button"
                      onClick={() => setSeats(s => s + 1)}
                      aria-label="Ajouter un utilisateur"
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[15px] font-bold bg-gray-100 text-navy"
                    >
                      +
                    </button>
                  </div>
                </div>
                <p className="mt-1.5 text-[13px] text-navy font-semibold">
                  {formatDT(planPriceForSeats(meta, seats))} / mois
                </p>
              </div>
            )}

            {isSignup && referralCodeInput.trim() && (
              <p className="text-[12.5px] text-[#00857C] bg-[#E3F7F5] rounded-lg px-3 py-2.5 leading-relaxed font-medium">
                Avec ce code de parrainage, bénéficiez de{' '}
                <strong>{REFERRAL_DISCOUNT_PERCENT} % de réduction</strong> sur votre premier abonnement au moment
                du paiement.
              </p>
            )}

            {error && (
              <div className="bg-red-50 border-l-4 border-red-500 p-3 rounded-md">
                <p className="text-[12.5px] text-red-700 font-medium">{error}</p>
              </div>
            )}

            <div>
              <label className="block text-[12.5px] font-semibold text-gray-700 mb-1">Prénom &amp; nom</label>
              <input
                required
                value={contactName}
                onChange={e => setContactName(e.target.value)}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-[13.5px] focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent"
                placeholder="Votre prénom et nom"
              />
            </div>
            <div>
              <label className="block text-[12.5px] font-semibold text-gray-700 mb-1">Email</label>
              <input
                required
                type="email"
                value={contactEmail}
                onChange={e => setContactEmail(e.target.value)}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-[13.5px] focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent"
                placeholder="vous@entreprise.com"
              />
              {isSignup && (
                <p className="mt-1 text-[11.5px] text-gray-500">Cette adresse sera aussi votre identifiant de connexion.</p>
              )}
            </div>

            {isSignup && (
              <div>
                <label className="block text-[12.5px] font-semibold text-gray-700 mb-1">Téléphone</label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    required
                    type="tel"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 border border-gray-300 rounded-lg text-[13.5px] focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent"
                    placeholder="+216 XX XXX XXX"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[12.5px] font-semibold text-gray-700 mb-1">Entreprise</label>
              <div className="relative">
                {isSignup && <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />}
                <input
                  required
                  value={companyName}
                  onChange={e => setCompanyName(e.target.value)}
                  className={`w-full py-2.5 border border-gray-300 rounded-lg text-[13.5px] focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent ${isSignup ? 'pl-9 pr-3' : 'px-3'}`}
                  placeholder="Nom de votre cabinet / entreprise"
                />
              </div>
            </div>

            {isSignup ? (
              <>
                <div>
                  <label className="block text-[12.5px] font-semibold text-gray-700 mb-1">Secteur d'activité</label>
                  <select
                    value={secteur}
                    onChange={e => setSecteur(e.target.value as Secteur)}
                    className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-[13.5px] focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent"
                  >
                    {SECTEURS.map(s => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[12.5px] font-semibold text-gray-700 mb-1">Mot de passe</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                      required
                      type="password"
                      autoComplete="off"
                      data-lpignore="true"
                      data-1p-ignore
                      data-form-type="other"
                      minLength={6}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 border border-gray-300 rounded-lg text-[13.5px] focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent"
                      placeholder="6 caractères minimum"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[12.5px] font-semibold text-gray-700 mb-1">Confirmer le mot de passe</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                      required
                      type="password"
                      autoComplete="off"
                      data-lpignore="true"
                      data-1p-ignore
                      data-form-type="other"
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 border border-gray-300 rounded-lg text-[13.5px] focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent"
                      placeholder="Retapez le mot de passe"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div>
                <label className="block text-[12.5px] font-semibold text-gray-700 mb-1">Message (facultatif)</label>
                <textarea
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                  rows={3}
                  className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-[13.5px] focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent resize-none"
                  placeholder="Nombre d'utilisateurs, besoins particuliers…"
                />
              </div>
            )}

            {isSignup && (
              <div>
                <label className="block text-[12.5px] font-semibold text-gray-700 mb-1">Code de parrainage (facultatif)</label>
                <input
                  value={referralCodeInput}
                  onChange={e => setReferralCodeInput(e.target.value.toUpperCase())}
                  maxLength={16}
                  className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-[13.5px] font-mono uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent"
                  placeholder="Ex. 8EJSTCTP"
                />
              </div>
            )}

            {/* Honeypot: hidden from real visitors via CSS, off-screen — a bot that fills every field fills this one too. */}
            <div className="absolute -left-[9999px]" aria-hidden="true">
              <label htmlFor="website">Website</label>
              <input id="website" tabIndex={-1} autoComplete="off" value={website} onChange={e => setWebsite(e.target.value)} />
            </div>

            <button
              type="submit"
              disabled={sending}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg text-[13.5px] font-bold text-white bg-navy hover:bg-navy-hover disabled:opacity-70 transition-colors"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
              {isSignup ? 'Créer mon compte' : 'Envoyer ma demande'}
            </button>
          </form>
        )}
      </div>
    </dialog>
  );
};
