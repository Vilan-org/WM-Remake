// Avatar d'un joueur, à côté de son pseudo : décoratif, alt vide (D:753). Miniature Commons en lien direct, sans l'optimiseur de Next
// (D§8.5) ; sans image, l'initiale. lg : 96 px (profils), sm : 40 px (/dms) ; interface « jeu » (M .avatar) : xs 28 px, md 38 px,
// ml 56 px (M .avatar.lg : choix d'un ami, défi reçu, duel de /battle), xl 104 px, 76 px au téléphone (M .p-hero .avatar.xl : héros de /profile).
const BOX = {
  xs: 'size-7 text-xs', sm: 'size-10', md: 'size-[38px] text-base', ml: 'size-14 text-[22px]', lg: 'size-24 text-4xl',
  xl: 'size-[76px] text-[32px] md:size-[104px] md:text-[42px]',
}

// className : une autre taille sous un point de rupture (en-tête d'un fil : 56 px, 38 px au téléphone).
export function Avatar({ url, name, size, className = '' }: { url: string | null; name: string; size: keyof typeof BOX; className?: string }) {
  const box = `${BOX[size]}${className && ` ${className}`}`
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className={`${box} shrink-0 rounded-full object-cover`} />
  ) : (
    <span aria-hidden="true" className={`inline-flex ${box} shrink-0 items-center justify-center rounded-full bg-[var(--color-surface-light)] font-bold text-[var(--color-accent)]`}>
      {[...name][0]?.toUpperCase()}
    </span>
  )
}
