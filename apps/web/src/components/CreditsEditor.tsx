import type { Credit } from '@dsmn/shared';

/** Un crédito extra (no principal) mientras se edita: el nombre puede quedar vacío hasta completarlo. */
export interface CreditDraft {
  name: string;
  role: Exclude<Credit['role'], 'main'>;
}

const ROLES: { value: CreditDraft['role']; label: string }[] = [
  { value: 'original', label: 'Artista original' },
  { value: 'remixer', label: 'Remixer' },
  { value: 'featured', label: 'Invitado' },
];

interface Props {
  value: CreditDraft[];
  onChange(next: CreditDraft[]): void;
  /** Resalta las filas sin nombre (un cover al que le falta el original). */
  highlightEmpty?: boolean;
}

/** Filas nombre + rol para los créditos extra: artista original de un cover, remixer, invitados. */
export function CreditsEditor({ value, onChange, highlightEmpty = false }: Props) {
  const set = (i: number, patch: Partial<CreditDraft>) =>
    onChange(value.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <div className="credits-editor">
      {value.map((c, i) => (
        <div key={i} className={highlightEmpty && !c.name.trim() ? 'credit-row missing' : 'credit-row'}>
          <input
            type="text"
            aria-label={`Nombre del crédito ${i + 1}`}
            placeholder="Nombre"
            value={c.name}
            onChange={(e) => set(i, { name: e.target.value })}
          />
          <select
            aria-label={`Rol del crédito ${i + 1}`}
            value={c.role}
            onChange={(e) => set(i, { role: e.target.value as CreditDraft['role'] })}
          >
            {ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="icon-button"
            aria-label={`Quitar crédito ${i + 1}`}
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, { name: '', role: 'featured' }])}>
        Agregar crédito
      </button>
    </div>
  );
}

/** Créditos extra de una lista completa (sin los principales). */
export const extraCredits = (credits: Credit[]): CreditDraft[] =>
  credits.filter((c): c is Credit & CreditDraft => c.role !== 'main').map((c) => ({ ...c }));

/** Principales (de un campo "A, B") más los extra con nombre: lo que se manda al servidor. */
export function joinCredits(mainField: string, extras: CreditDraft[]): Credit[] {
  const mains = mainField
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean)
    .map((name) => ({ name, role: 'main' as const }));
  return [
    ...mains,
    ...extras.filter((c) => c.name.trim()).map((c) => ({ name: c.name.trim(), role: c.role })),
  ];
}
