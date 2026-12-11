import React, { useCallback, useEffect, useState } from 'react';
import { Monitor, Loader2, Link2, Copy, Check, X, ExternalLink, ShieldCheck, AlertTriangle, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { roleLabel } from '../constants/roles';
import { friendlyError } from '../utils/errors';

/**
 * Écrans de l'équipe — réservé au rôle ADMIN (vérifié aussi côté serveur).
 *
 * L'image passe par MeshCentral, un serveur à part : chaque collaborateur
 * installe l'agent sur son poste (lien d'installation ci-dessous), puis
 * l'administrateur rattache ce poste à son compte. « Voir l'écran » ouvre le
 * bureau du poste en lecture seule. Pendant toute la consultation, le
 * collaborateur voit une notification et une barre de connexion sur son
 * écran : c'est imposé par la configuration de MeshCentral, pas par cette
 * page, donc rien ici ne peut le désactiver.
 */

interface ScreenUser { id: number; username: string; fullName: string; role: string; meshNodeId: string | null }
interface Device { id: string; name: string; online: boolean; os: string; users: string[] }
interface ScreensData { meshUrl: string; users: ScreenUser[]; devices: Device[]; meshError: string | null }

export const ScreensPage: React.FC = () => {
  const { token } = useAuth();
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const [data, setData] = useState<ScreensData | null>(null);
  const [notConfigured, setNotConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState<number | null>(null);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [invite, setInvite] = useState<string | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [viewer, setViewer] = useState<{ url: string; title: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/screens', { headers: { Authorization: `Bearer ${token}` } });
      const d = await res.json().catch(() => ({}));
      if (res.status === 503 && d.notConfigured) { setNotConfigured(true); return; }
      if (!res.ok) throw new Error(d.error || 'Chargement impossible.');
      setData(d);
    } catch (e) {
      setError(friendlyError(e, 'Chargement impossible.'));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { if (token) load(); }, [token, load]);

  const link = async (u: ScreenUser, meshNodeId: string) => {
    setSavingId(u.id);
    setError('');
    try {
      const res = await fetch(`/api/screens/users/${u.id}`, { method: 'PUT', headers, body: JSON.stringify({ meshNodeId: meshNodeId || null }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Enregistrement impossible.');
      setData(prev => prev && { ...prev, users: prev.users.map(x => (x.id === u.id ? { ...x, meshNodeId: d.meshNodeId } : x)) });
    } catch (e) {
      setError(friendlyError(e, 'Enregistrement impossible.'));
    } finally {
      setSavingId(null);
    }
  };

  const view = async (u: ScreenUser) => {
    setOpeningId(u.id);
    setError('');
    try {
      const res = await fetch(`/api/screens/view/${u.id}`, { method: 'POST', headers });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Ouverture impossible.');
      setViewer({ url: d.url, title: `${u.fullName || u.username} — ${d.device?.name || ''}` });
    } catch (e) {
      setError(friendlyError(e, 'Ouverture impossible.'));
    } finally {
      setOpeningId(null);
    }
  };

  const makeInvite = async () => {
    setInviteBusy(true);
    setError('');
    try {
      const res = await fetch('/api/screens/invite', { method: 'POST', headers });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Lien indisponible.');
      setInvite(d.url);
    } catch (e) {
      setError(friendlyError(e, 'Lien indisponible.'));
    } finally {
      setInviteBusy(false);
    }
  };

  const copyInvite = async () => {
    if (!invite) return;
    try { await navigator.clipboard.writeText(invite); } catch { return; }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading && !data) {
    return (
      <main className="p-4 sm:p-6 lg:p-8 flex-1 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
      </main>
    );
  }

  if (notConfigured) {
    return (
      <main className="p-4 sm:p-6 lg:p-8 flex-1 max-w-[760px] w-full mx-auto">
        <div className="bg-white border border-gray-200 rounded-xl p-5">
          <div className="flex items-center gap-2"><Monitor className="w-5 h-5 text-gray-400" /><h1 className="text-[16px] font-bold text-gray-800">Écrans de l&rsquo;équipe</h1></div>
          <p className="text-[13px] text-gray-600 mt-2 leading-relaxed">
            Cette fonctionnalité utilise un serveur MeshCentral, qui n&rsquo;est pas encore configuré pour cette
            installation. Renseignez <code className="text-[12px] bg-gray-100 px-1 rounded">MESHCENTRAL_URL</code> et{' '}
            <code className="text-[12px] bg-gray-100 px-1 rounded">MESHCENTRAL_LOGIN_KEY</code> (voir DEPLOY.md, section MeshCentral).
          </p>
        </div>
      </main>
    );
  }

  const devices = data?.devices || [];
  const deviceById = new Map<string, Device>(devices.map(d => [d.id, d]));
  const linked = new Set((data?.users || []).map(u => u.meshNodeId).filter(Boolean) as string[]);

  return (
    <main className="p-4 sm:p-6 lg:p-8 flex-1 flex flex-col gap-4 sm:gap-6 max-w-[1100px] w-full mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-gray-800 tracking-tight">Écrans de l&rsquo;équipe</h1>
          <p className="text-[12.5px] text-gray-500 mt-1.5 leading-relaxed max-w-[70ch]">
            Consultez en lecture seule l&rsquo;écran d&rsquo;un collaborateur, superviseur ou stagiaire. Réservé aux administrateurs.
          </p>
        </div>
        <button onClick={load} disabled={loading} className="px-3 py-2 border border-gray-300 rounded-lg text-[12.5px] font-medium text-gray-700 hover:bg-gray-50 flex items-center gap-1.5 disabled:opacity-50">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualiser
        </button>
      </div>

      {/* Transparence : ce que voit le collaborateur, dit à l'administrateur. */}
      <div className="bg-[#E3F7F5] border border-[#B6E7E1] rounded-xl px-4 py-3 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#00857C] shrink-0 mt-0.5" />
        <p className="text-[12.5px] text-[#22453F] leading-relaxed">
          Pendant toute la consultation, le collaborateur voit une notification et une barre « écran consulté » sur
          son poste. Informez votre équipe de ce dispositif avant de l&rsquo;utiliser (obligation d&rsquo;information
          des salariés — INPDP).
        </p>
      </div>

      {error && (
        <div className="bg-red-50 border-l-4 border-red-500 p-3 rounded-md text-[12.5px] text-red-700 font-medium">{error}</div>
      )}
      {data?.meshError && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-[12.5px] text-amber-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Le serveur MeshCentral ne répond pas : {data.meshError}</span>
        </div>
      )}

      {/* Installation de l'agent */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[14px] font-semibold text-gray-900">Installer l&rsquo;agent sur un poste</p>
            <p className="text-[12.5px] text-gray-500 mt-0.5">
              Envoyez ce lien au collaborateur : il installe l&rsquo;agent lui-même sur son ordinateur. Lien valable 7 jours.
            </p>
          </div>
          <button onClick={makeInvite} disabled={inviteBusy} className="px-3 py-2 bg-navy text-white rounded-lg text-[12.5px] font-semibold hover:bg-navy-hover disabled:opacity-60 flex items-center gap-1.5">
            {inviteBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />} Générer le lien
          </button>
        </div>
        {invite && (
          <div className="mt-3 flex items-center gap-2">
            <input readOnly value={invite} onFocus={e => e.currentTarget.select()} className="flex-1 min-w-0 px-3 py-2 border border-gray-300 rounded-lg text-[12px] font-mono text-gray-700 bg-gray-50" />
            <button onClick={copyInvite} className="px-3 py-2 border border-gray-300 rounded-lg text-[12.5px] font-medium text-gray-700 hover:bg-gray-50 flex items-center gap-1.5 shrink-0">
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copié' : 'Copier'}
            </button>
          </div>
        )}
      </div>

      {/* L'équipe */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-gray-50 text-left text-[11.5px] uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Collaborateur</th>
                <th className="px-4 py-3 font-semibold">Rôle</th>
                <th className="px-4 py-3 font-semibold">Poste rattaché</th>
                <th className="px-4 py-3 font-semibold">État</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {(data?.users || []).map(u => {
                const device = u.meshNodeId ? deviceById.get(u.meshNodeId) : undefined;
                return (
                  <tr key={u.id} className="border-t border-gray-100">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-800">{u.fullName || u.username}</div>
                      {u.fullName && <div className="text-[11.5px] text-gray-400">{u.username}</div>}
                    </td>
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{roleLabel(u.role)}</td>
                    <td className="px-4 py-3">
                      <select
                        value={u.meshNodeId || ''}
                        disabled={savingId === u.id || (!devices.length && !u.meshNodeId)}
                        onChange={e => link(u, e.target.value)}
                        className="w-full max-w-[260px] px-2 py-1.5 border border-gray-300 rounded-lg text-[12.5px] bg-white disabled:bg-gray-50"
                      >
                        <option value="">{devices.length ? '— Aucun poste —' : 'Aucun poste installé'}</option>
                        {u.meshNodeId && !device && <option value={u.meshNodeId}>Poste introuvable</option>}
                        {devices.map(d => (
                          <option key={d.id} value={d.id} disabled={linked.has(d.id) && d.id !== u.meshNodeId}>
                            {d.name}{d.users.length ? ` (${d.users.join(', ')})` : ''}{linked.has(d.id) && d.id !== u.meshNodeId ? ' — déjà rattaché' : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {!u.meshNodeId ? (
                        <span className="text-[11.5px] text-gray-400">—</span>
                      ) : device?.online ? (
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-done-bg text-done-fg">En ligne</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-gray-100 text-gray-500">Hors ligne</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => view(u)}
                        disabled={!device?.online || openingId === u.id}
                        title={!u.meshNodeId ? 'Rattachez d’abord un poste' : !device?.online ? 'Le poste est hors ligne' : 'Voir l’écran (lecture seule)'}
                        className="px-3 py-1.5 bg-navy text-white rounded-lg text-[12px] font-semibold hover:bg-navy-hover disabled:opacity-40 inline-flex items-center gap-1.5"
                      >
                        {openingId === u.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Monitor className="w-3.5 h-3.5" />} Voir l&rsquo;écran
                      </button>
                    </td>
                  </tr>
                );
              })}
              {(data?.users || []).length === 0 && (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-[13px] text-gray-500">Aucun autre membre dans l&rsquo;équipe.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {viewer && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-2 sm:p-6" role="dialog" aria-label="Écran du collaborateur">
          <div className="bg-white rounded-xl w-full h-full max-w-[1600px] flex flex-col overflow-hidden">
            <div className="px-4 py-2.5 border-b border-gray-100 flex items-center justify-between gap-3">
              <p className="text-[13.5px] font-semibold text-gray-800 truncate flex items-center gap-2"><Monitor className="w-4 h-4 text-gray-400" />{viewer.title}</p>
              <div className="flex items-center gap-2 shrink-0">
                <a href={viewer.url} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1.5 border border-gray-300 rounded-lg text-[12px] font-medium text-gray-700 hover:bg-gray-50 flex items-center gap-1.5">
                  <ExternalLink className="w-3.5 h-3.5" /> Nouvel onglet
                </a>
                <button onClick={() => setViewer(null)} aria-label="Fermer" className="p-1.5 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100"><X className="w-5 h-5" /></button>
              </div>
            </div>
            <iframe src={viewer.url} title={viewer.title} className="flex-1 w-full border-0 bg-gray-900" allow="clipboard-read; clipboard-write; fullscreen" />
            {/* Safari et les modes « cookies tiers bloqués » refusent la session
                MeshCentral dans une iframe d'un autre site : l'onglet, lui,
                fonctionne toujours. */}
            <p className="px-4 py-2 border-t border-gray-100 text-[11.5px] text-gray-500">
              Écran vide ou « Unable to perform authentication » ? Votre navigateur bloque les cookies tiers : utilisez « Nouvel onglet ».
            </p>
          </div>
        </div>
      )}
    </main>
  );
};
