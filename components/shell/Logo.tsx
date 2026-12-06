import Link from 'next/link'
import { brand } from '@/lib/brand'

// DOM du logo d'origine (R§6.2) : a[href=/pulls] > h1, préfixe « Wiki » en accent. Une marque longue se tronque au téléphone.
export function Logo() {
  return (
    <Link href="/pulls" className="inline-flex min-h-11 min-w-0 items-center rounded-xl">
      <h1 className="text-2xl font-bold min-w-0 truncate max-sm:text-xl" style={{ fontFamily: 'var(--font-heading)' }}>
        {brand.prefix && <span className="text-[var(--color-accent)]">{brand.prefix}</span>}
        <span className="text-[var(--color-foreground)]">{brand.rest}</span>
      </h1>
    </Link>
  )
}
