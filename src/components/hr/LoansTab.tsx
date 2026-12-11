import React, { useState, useEffect } from 'react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { useAuth } from '../../context/AuthContext';
import { Plus, X, Check, Wallet, CheckCircle2, Ban, Clock, AlertCircle } from 'lucide-react';
import { ExportButton } from '../ExportButton';
import { csvNumber } from '../../utils/exportCsv';
import { usePeriodPage, PeriodFilter, PaginationBar } from '../PeriodPager';
import { BrouillardChoice, brouillardLabel, type Brouillard } from './BrouillardChoice';

interface Loan {
  id: number;
  userId: number;
  userName?: string;
  approverId: number;
  approverName?: string;
  amount: number;
  monthlyDeduction: number;
  amountRepaid: number;
  reason: string;
  dateGranted: string;
  status: 'PENDING' | 'ACTIVE' | 'REPAID' | 'REJECTED' | 'CANCELLED';
  approverComment?: string;
  /** Où l'argent a été versé à l'approbation — posé par le serveur. */
  disbursedVia?: Brouillard | null;
}

const money = (v: number) => `${(v || 0).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} DT`;

/**
 * Gestion des prêts — a collaborator-initiated request/approval workflow,
 * the same shape as congés: the requester picks a responsable, who is
 * notified and must approve or reject before the loan becomes active.
 * MANAGE_LOANS_ADVANCES is the approve/manage permission (mirrors
 * MANAGE_LEAVE_REQUESTS); CREATE_LOAN_REQUEST lets a collaborator submit
 * one for themselves.
 */
export const LoansTab: React.FC = () => {
  const { token, hasPermission, user } = useAuth();
  const canManage = hasPermission('MANAGE_LOANS_ADVANCES');
  const [loans, setLoans] = useState<Loan[]>([]);
  const [approvers, setApprovers] = useState<{ id: number; name: string; role: string }[]>([]);

  // Filtre année/mois + pagination, partagés par les quatre onglets RH.
  // La date qui situe la ligne est celle de l'octroi.
  const rowDate = React.useCallback((r: Loan) => r.dateGranted, []);
  const pager = usePeriodPage<Loan>(loans, rowDate);
  const [isCreating, setIsCreating] = useState(false);
  const [repayModalId, setRepayModalId] = useState<number | null>(null);
  const [repayAmount, setRepayAmount] = useState<number | ''>('');
  // Où va l'argent encaissé — chaque choix alimente automatiquement le
  // brouillard correspondant (voir handleRepay) avec une ligne « Remboursement
  // de prêt » portant le nom du collaborateur et le montant versé.
  const [repayBrouillard, setRepayBrouillard] = useState<'caisse' | 'banque'>('caisse');

  const [amount, setAmount] = useState<number | ''>('');
  const [monthlyDeduction, setMonthlyDeduction] = useState<number | ''>('');
  const [dateGranted, setDateGranted] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [approverId, setApproverId] = useState('');

  const [approvalModalId, setApprovalModalId] = useState<number | null>(null);
  const [approvalComment, setApprovalComment] = useState('');
  // Approuver verse l'argent : le serveur crée la sortie dans ce brouillard.
  const [approvalBrouillard, setApprovalBrouillard] = useState<Brouillard | null>(null);
  const [rejectionModalId, setRejectionModalId] = useState<number | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  useEscapeToClose(() => setIsCreating(false), isCreating);
  useEscapeToClose(() => { setRepayModalId(null); setRepayAmount(''); setRepayBrouillard('caisse'); }, !!repayModalId);
  useEscapeToClose(() => { setApprovalModalId(null); setApprovalComment(''); setApprovalBrouillard(null); }, !!approvalModalId);
  useEscapeToClose(() => { setRejectionModalId(null); setRejectionReason(''); }, !!rejectionModalId);

  const fetchLoans = () => {
    fetch('/api/hr/loans', { headers: { Authorization: `Bearer ${token}` } })
      .then(res => res.json())
      // The server appends (oldest-first, like every collection but time
      // entries and invoices — see CLAUDE.md). The table reads best with the
      // most recently *requested* loan on top; `id` is `Date.now()` at
      // creation, so sorting on it descending is the same thing as sorting
      // on `createdAt` without needing a fallback for a row that somehow
      // lacks one.
      .then(data => setLoans(Array.isArray(data) ? [...data].sort((a, b) => b.id - a.id) : []))
      .catch(() => {});
  };

  const fetchApprovers = () => {
    fetch('/api/hr/approvers', { headers: { Authorization: `Bearer ${token}` } })
      .then(res => res.json())
      .then(data => setApprovers(Array.isArray(data) ? data : []))
      .catch(() => {});
  };

  useEffect(() => {
    if (!token) return;
    fetchLoans();
    fetchApprovers();
  }, [token]);

  const resetForm = () => {
    setAmount(''); setMonthlyDeduction('');
    setDateGranted(new Date().toISOString().slice(0, 10)); setReason(''); setApproverId('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approverId || !amount || Number(amount) <= 0) return;
    try {
      const res = await fetch('/api/hr/loans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ amount, monthlyDeduction: monthlyDeduction || 0, dateGranted, reason, approverId }),
      });
      if (res.ok) { setIsCreating(false); resetForm(); fetchLoans(); }
    } catch { /* ignore */ }
  };

  const handleRepay = async (id: number) => {
    if (!repayAmount || Number(repayAmount) <= 0) return;
    try {
      // Le serveur additionne lui-même le versement à amountRepaid et crée la
      // ligne de caisse correspondante — le client n'envoie que le montant du
      // versement et le choix du brouillard, jamais un total déjà calculé.
      const res = await fetch(`/api/hr/loans/${id}/repay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ amount: Number(repayAmount), brouillard: repayBrouillard }),
      });
      if (res.ok) { setRepayModalId(null); setRepayAmount(''); setRepayBrouillard('caisse'); fetchLoans(); }
      else { const err = await res.json(); alert(err.error || "Échec de l'enregistrement du remboursement"); }
    } catch { /* ignore */ }
  };

  const handleApprove = async (id: number) => {
    try {
      const res = await fetch(`/api/hr/loans/${id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ comment: approvalComment, brouillard: approvalBrouillard }),
      });
      if (res.ok) { setApprovalModalId(null); setApprovalComment(''); setApprovalBrouillard(null); fetchLoans(); }
      else { const err = await res.json(); alert(err.error || "Échec de l'approbation"); }
    } catch { /* ignore */ }
  };

  const handleReject = async (id: number) => {
    try {
      const res = await fetch(`/api/hr/loans/${id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ comment: rejectionReason }),
      });
      if (res.ok) { setRejectionModalId(null); setRejectionReason(''); fetchLoans(); }
      else { const err = await res.json(); alert(err.error || "Échec du refus"); }
    } catch { /* ignore */ }
  };

  const handleCancel = async (id: number, status?: string) => {
    const msg = status === 'ACTIVE'
      ? "Annuler ce prêt déjà versé ? La ligne « Prêt accordé » sera retirée du brouillard."
      : 'Voulez-vous vraiment annuler cette demande ?';
    if (!confirm(msg)) return;
    try {
      const res = await fetch(`/api/hr/loans/${id}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) fetchLoans();
      else { const err = await res.json(); alert(err.error || "Échec de l'annulation"); }
    } catch { /* ignore */ }
  };

  const badge = (status: Loan['status']) => {
    if (status === 'PENDING') return <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium bg-amber-50 text-amber-700"><Clock className="w-3.5 h-3.5" /> En attente</span>;
    if (status === 'ACTIVE') return <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium bg-blue-50 text-blue-700"><Wallet className="w-3.5 h-3.5" /> En cours</span>;
    if (status === 'REPAID') return <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium bg-emerald-50 text-emerald-700"><CheckCircle2 className="w-3.5 h-3.5" /> Remboursé</span>;
    if (status === 'REJECTED') return <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium bg-red-50 text-red-700"><X className="w-3.5 h-3.5" /> Refusé</span>;
    return <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium bg-gray-100 text-gray-600"><Ban className="w-3.5 h-3.5" /> Annulé</span>;
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-4">
        <h2 className="text-lg font-semibold text-gray-900">Prêts</h2>
        <div className="flex flex-wrap items-center gap-2 self-start">
            <PeriodFilter page={pager} />
            <ExportButton fileName="prets" rows={pager.filtered} columns={[
                { header: 'Employé', value: (r: any) => r.userName || '' },
                { header: 'Date', value: (r: any) => r.date || r.createdAt?.slice(0, 10) || '' },
                { header: 'Montant', value: (r: any) => csvNumber(Number(r.amount) || 0) },
                { header: 'Motif', value: (r: any) => r.reason || '' },
                { header: 'Statut', value: (r: any) => r.status },
            ]} />
        {hasPermission('CREATE_LOAN_REQUEST') && (
          <button
            onClick={() => setIsCreating(true)}
            className="bg-navy text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-navy-hover transition-colors flex items-center gap-2 self-start shrink-0 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Demander un prêt
          </button>
        )}
        </div>
      </div>

      <div className="overflow-auto flex-1 min-h-0 sm:min-h-[260px] border border-gray-200 rounded-lg">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-teal-50 sticky top-0">
            <tr>
              {canManage && <th className="px-6 py-3 text-left text-xs font-medium text-teal-700 uppercase tracking-wider">Employé</th>}
              <th className="px-6 py-3 text-left text-xs font-medium text-teal-700 uppercase tracking-wider">Responsable</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-teal-700 uppercase tracking-wider">Date</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-teal-700 uppercase tracking-wider">Montant</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-teal-700 uppercase tracking-wider">Mensualité</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-teal-700 uppercase tracking-wider">Remboursé</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-teal-700 uppercase tracking-wider">Reste</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-teal-700 uppercase tracking-wider">Statut</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-teal-700 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {pager.pageRows.length === 0 ? (
              <tr>
                <td colSpan={canManage ? 9 : 8} className="px-6 py-8 text-center text-sm text-gray-500">Aucun prêt trouvé.</td>
              </tr>
            ) : (
              pager.pageRows.map(loan => (
                <tr key={loan.id} className="hover:bg-gray-50">
                  {canManage && <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{loan.userName}</td>}
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{loan.approverName}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{loan.dateGranted}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-right font-mono text-gray-900">{money(loan.amount)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-right font-mono text-gray-500">{money(loan.monthlyDeduction)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-right font-mono text-gray-500">{money(loan.amountRepaid)}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-right font-mono font-semibold text-gray-900">{money(Math.max(0, loan.amount - loan.amountRepaid))}</td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    {badge(loan.status)}
                    {(loan.status === 'ACTIVE' || loan.status === 'REPAID') && loan.disbursedVia && (
                      <p className="text-[10px] text-gray-500 mt-1">{brouillardLabel(loan.disbursedVia)}</p>
                    )}
                    {(loan.status === 'REJECTED' || loan.status === 'ACTIVE' || loan.status === 'REPAID') && loan.approverComment && (
                      <p className="text-[10px] text-gray-500 mt-1 max-w-[150px] truncate" title={loan.approverComment}>
                        Commentaire: {loan.approverComment}
                      </p>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <div className="flex items-center justify-end gap-2">
                      {canManage && (user?.role === 'ADMIN' || user?.id === loan.approverId) && loan.status === 'PENDING' && (
                        <>
                          <button
                            onClick={() => setApprovalModalId(loan.id)}
                            className="text-emerald-600 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 p-1.5 rounded-md transition-colors"
                            title="Approuver"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setRejectionModalId(loan.id)}
                            className="text-red-600 hover:text-red-900 bg-red-50 hover:bg-red-100 p-1.5 rounded-md transition-colors"
                            title="Refuser"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      {canManage && loan.status === 'ACTIVE' && (
                        <button
                          onClick={() => setRepayModalId(loan.id)}
                          className="text-emerald-600 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-md transition-colors text-xs font-medium"
                        >
                          Enregistrer un remboursement
                        </button>
                      )}
                      {(loan.status === 'PENDING' || (loan.status === 'ACTIVE' && canManage)) && (
                        <button
                          onClick={() => handleCancel(loan.id, loan.status)}
                          className="text-gray-500 hover:text-gray-700 bg-gray-50 hover:bg-gray-100 p-1.5 rounded-md transition-colors"
                          title="Annuler"
                        >
                          <AlertCircle className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <PaginationBar page={pager} unit="prêts" />

      {/* Approval modal */}
      {approvalModalId && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="p-4 sm:p-6">
              <h3 className="text-lg font-bold text-gray-900 mb-4">Approuver la demande de prêt</h3>
              <BrouillardChoice label="Paiement" value={approvalBrouillard} onChange={setApprovalBrouillard} />
              <p className="text-xs text-gray-500 mt-2 mb-4">
                Le montant sera retiré automatiquement du brouillard choisi : une ligne « Prêt accordé » au nom du collaborateur, en montant décaissé.
              </p>
              <textarea
                value={approvalComment}
                onChange={(e) => setApprovalComment(e.target.value)}
                placeholder="Commentaire (optionnel)"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 min-h-[100px]"
              />
              <div className="mt-6 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => { setApprovalModalId(null); setApprovalComment(''); setApprovalBrouillard(null); }}
                  className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => handleApprove(approvalModalId)}
                  disabled={!approvalBrouillard}
                  className="px-4 py-2 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                >
                  Confirmer l'approbation
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Rejection modal */}
      {rejectionModalId && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="p-4 sm:p-6">
              <h3 className="text-lg font-bold text-gray-900 mb-4">Refuser la demande de prêt</h3>
              <textarea
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Raison du refus (obligatoire)"
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 min-h-[100px]"
              />
              <div className="mt-6 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => { setRejectionModalId(null); setRejectionReason(''); }}
                  className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => handleReject(rejectionModalId)}
                  disabled={!rejectionReason.trim()}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
                >
                  Confirmer le refus
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Repayment modal */}
      {repayModalId && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden">
            <div className="p-6">
              <h3 className="text-lg font-bold text-gray-900 mb-4">Enregistrer un remboursement</h3>
              <label className="block text-sm font-medium text-gray-700 mb-1">Montant remboursé (DT)</label>
              <input
                type="number" step="0.001" min="0"
                value={repayAmount}
                onChange={e => setRepayAmount(e.target.value === '' ? '' : parseFloat(e.target.value))}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                autoFocus
              />
              <label className="block text-sm font-medium text-gray-700 mb-1 mt-4">Encaissé dans</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRepayBrouillard('caisse')}
                  className={`px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${
                    repayBrouillard === 'caisse' ? 'bg-violet-50 border-violet-300 text-violet-700' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  Brouillard de caisse
                </button>
                <button
                  type="button"
                  onClick={() => setRepayBrouillard('banque')}
                  className={`px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${
                    repayBrouillard === 'banque' ? 'bg-violet-50 border-violet-300 text-violet-700' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  Bancaire
                </button>
              </div>
              <p className="text-xs text-gray-500 mt-2">
                Une ligne « Remboursement de prêt » sera ajoutée automatiquement au brouillard choisi, avec le nom du collaborateur et le montant encaissé.
              </p>
              <div className="mt-6 flex justify-end gap-3">
                <button onClick={() => { setRepayModalId(null); setRepayAmount(''); setRepayBrouillard('caisse'); }} className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50">Annuler</button>
                <button
                  onClick={() => handleRepay(repayModalId)}
                  disabled={!repayAmount || Number(repayAmount) <= 0}
                  className="px-4 py-2 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                >
                  Enregistrer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Creation modal */}
      {isCreating && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
              <h2 className="text-lg font-bold text-gray-900">Demander un prêt</h2>
              <button onClick={() => setIsCreating(false)} className="p-2 text-gray-400 hover:text-gray-500 hover:bg-gray-100 rounded-full transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto">
              <form id="loan-form" onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Montant (DT)</label>
                    <input
                      type="number" step="0.001" min="0"
                      value={amount}
                      onChange={e => setAmount(e.target.value === '' ? '' : parseFloat(e.target.value))}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-900"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Mensualité (DT)</label>
                    <input
                      type="number" step="0.001" min="0"
                      value={monthlyDeduction}
                      onChange={e => setMonthlyDeduction(e.target.value === '' ? '' : parseFloat(e.target.value))}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Date souhaitée</label>
                  <input
                    type="date"
                    value={dateGranted}
                    onChange={e => setDateGranted(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-900"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Responsable d'approbation</label>
                  <select
                    value={approverId}
                    onChange={(e) => setApproverId(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-900"
                    required
                  >
                    <option value="" disabled>Sélectionner un responsable</option>
                    {approvers.map((u) => (
                      <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Motif (optionnel)</label>
                  <textarea
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-900 min-h-[70px]"
                  />
                </div>
              </form>
            </div>
            <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 flex justify-end gap-3">
              <button type="button" onClick={() => setIsCreating(false)} className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50">Annuler</button>
              <button type="submit" form="loan-form" className="px-4 py-2 text-sm font-medium text-white bg-navy border border-transparent rounded-lg hover:bg-navy-hover">Soumettre</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
