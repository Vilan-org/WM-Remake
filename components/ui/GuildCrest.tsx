import { Castle } from 'lucide-react'

// Teinte stable tirée du nom (0 à 359) : deux guildes se distinguent d'un coup d'œil, sans image ni donnée en plus.
const hue = (name: string) => [...name].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % 360, 0)

// Emblème d'une guilde (M .blason) : château lucide dans une tuile ; émeraude pour la sienne. Décoratif : le nom est écrit à côté.
export function GuildCrest({ name, size = 40, mine = false }: { name: string; size?: number; mine?: boolean }) {
  const h = hue(name)
  return (
    <span
      aria-hidden="true"
      className={`inline-grid shrink-0 place-items-center shadow-[inset_0_0_0_1px_rgb(255_255_255/0.18)] ${mine ? 'text-[var(--color-accent-foreground)]' : 'text-[var(--color-foreground)]'}`}
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        background: mine
          ? 'radial-gradient(circle at 30% 25%, var(--color-accent-light), var(--color-accent-edge))'
          : `radial-gradient(circle at 30% 25%, hsl(${h} 22% 34%), hsl(${h} 22% 17%))`,
      }}
    >
      <Castle size={Math.round(size * 0.5)} />
    </span>
  )
}
