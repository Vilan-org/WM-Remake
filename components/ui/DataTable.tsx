import type { ReactNode, Ref } from 'react'
import { subTitle } from '@/components/ui/panel'

export type Column<T> = { key: string; header: string; headerClassName?: string; cellClassName?: string; cell: (row: T) => ReactNode }

// Dessins : `table`, celui d'origine (admin) ; `list`, les lignes d'un classement (M .list, .row : en-têtes en petites capitales,
// lignes de 64 px avec avatar ou blason, la ligne du lecteur en émeraude, son rang en accent).
const list = {
  frame: 'card-frame px-1.5 pb-1.5 sm:px-2',
  th: `px-2 pt-3 pb-2 ${subTitle} text-[var(--color-foreground)]/60 sm:px-3`,
  td: 'px-2 py-2.5 sm:px-3',
  own: 'bg-[var(--color-accent)]/8 [&>td:first-child]:text-[var(--color-accent-light)]',
}
// `panel` : les lignes de `list` dans un panneau qui porte déjà le cadre et son titre (membres de /guild, M .tbl).
const LOOKS = {
  table: { frame: 'card-frame', th: 'px-2 py-2 sm:px-3', td: 'px-2 py-2 sm:px-3', own: 'bg-[var(--color-surface-light)] font-semibold' },
  list,
  panel: { ...list, frame: '-mx-2 sm:-mx-3' },
}
// Colonnes d'un classement (look list) : rang centré en Rubik (M .row .rank), chiffres alignés à droite (M .row .c : graisse et teinte
// de l'appelant, plus forte pour le total).
export const RANK_HEAD = 'w-11 text-center sm:w-14'
export const RANK_TEXT = 'text-center font-[family-name:var(--font-heading)] text-[15px] font-extrabold tabular-nums'
export const RANK_CELL = `${RANK_TEXT} text-[var(--color-foreground)]/70`
export const NUM_CELL = 'text-right font-[family-name:var(--font-heading)] tabular-nums'

// Table accessible (extraite de /leaderboard) : caption lue aux lecteurs d'écran et focalisable (captionRef), en-têtes scope="col",
// `current` : la ligne du lecteur (aria-current). Aucun tri : un tri viendra avec ses boutons d'en-tête.
export function DataTable<T>({ caption, captionRef, columns, rows, rowKey, current, look = 'table' }: {
  caption: string
  captionRef?: Ref<HTMLTableCaptionElement>
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string
  current?: (row: T) => boolean
  look?: keyof typeof LOOKS
}) {
  const l = LOOKS[look]
  return (
    <div className={l.frame}>
      <table className="w-full table-fixed text-left text-sm">
        <caption ref={captionRef} tabIndex={-1} className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-[var(--color-border)]">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={`${l.th}${c.headerClassName ? ` ${c.headerClassName}` : ''}`}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--color-border)]">
          {rows.map((row) => {
            const own = current?.(row) ?? false
            return (
              <tr key={rowKey(row)} aria-current={own ? 'true' : undefined} className={own ? l.own : undefined}>
                {columns.map((c) => (
                  <td key={c.key} className={`${l.td}${c.cellClassName ? ` ${c.cellClassName}` : ''}`}>{c.cell(row)}</td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
