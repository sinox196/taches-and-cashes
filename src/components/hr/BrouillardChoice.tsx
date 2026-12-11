import React from 'react';

export type Brouillard = 'caisse' | 'banque';

/**
 * Choix du brouillard qui reçoit le mouvement d'un prêt/avance :
 * le versement à l'approbation (sortie) comme le remboursement (entrée).
 * Rien n'est présélectionné à l'approbation (`value` null) : de l'argent
 * sort de la caisse ou du compte, le responsable doit le dire lui-même.
 */
export const BrouillardChoice: React.FC<{
  value: Brouillard | null;
  onChange: (v: Brouillard) => void;
  label: string;
}> = ({ value, onChange, label }) => (
  <div>
    <p className="block text-sm font-medium text-gray-700 mb-1">{label}</p>
    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={label}>
      {([
        ['caisse', 'Brouillard de caisse'],
        ['banque', 'Bancaire'],
      ] as const).map(([id, text]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          onClick={() => onChange(id)}
          className={`px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${
            value === id ? 'bg-violet-50 border-violet-300 text-violet-700' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  </div>
);

export const brouillardLabel = (v?: string | null) =>
  v === 'banque' ? 'Versé par banque' : v === 'caisse' ? 'Versé en caisse' : '';
