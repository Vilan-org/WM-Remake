'use client'

import { Gavel, ShieldCheck, Timer, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Turnstile } from '@/components/auth/Turnstile'
import { useShop } from '@/components/shop/ShopProvider'
import { AmountField } from '@/components/ui/AmountField'
import { link, playSm, playSmOff } from '@/components/ui/button'
import { fieldHint } from '@/components/ui/field'
import { Notice } from '@/components/ui/Notice'
import { toast } from '@/components/ui/toast'
import { WCoin } from '@/components/ui/WCoin'
import { api, ApiError, apiOnce, unsure, userMessage } from '@/lib/api'
import { antisnipe, formatInt, formatW, wikibidous } from '@/lib/format'
import type { Auction } from './types'

// Réponse de POST …/bid (M3-15) : la part que l'enchère affichée reprend.
export type BidResult = { current_bid: number; end_at: string; min_next_bid: number }

// Réponse perdue ou 5xx : la mise a pu être placée ; relancée, elle garde sa clé et le serveur rejoue sa réponse (apiOnce).
const UNSURE = 'La mise n\'a pas été confirmée\u00a0: elle a peut-être été placée. L\'enchère se met à jour.'
// Erreur sous le champ (M .field-err) et notes du solde (M .ench-notes).
const err = 'flex flex-wrap items-center gap-x-1.5 text-[12.5px] font-medium text-red-300'
const note = 'flex gap-2.5'

// Bloc « Miser » (M3-24, M .ench-form) : un formulaire, donc Entrée envoie ; vérification anti-bot comme /pulls (pulls-client.tsx:103-142).
// leading : je suis en tête, rien à miser (« Miser » inactif, M enchere--entete). onSync : un refus en dit plus que l'enchère affichée
// (patch), ou son issue est inconnue (sans patch : relecture tout de suite).
export function BidBox({ auction, leading, onBid, onSync }: {
  auction: Auction
  leading: boolean
  onBid: (r: BidResult) => void
  onSync: (patch?: Partial<Auction>) => void
}) {
  const { state: shop, failed, reload, openShop } = useShop()
  // null : champ jamais touché, il suit min_next_bid à chaque lecture (polling, réponse de mise).
  const [typed, setTyped] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Refus tenu au minimum de l'enchère auquel il répond (celui du refus pour bid_too_low) : une mise d'un autre ou une baisse le change,
  // et le refus, qui ne décrit plus l'enchère affichée, tombe. min undefined (issue inconnue) : gardé jusqu'à l'envoi suivant.
  const [error, setError] = useState<{ text: string; min?: number | null } | null>(null)
  // Enchère affichée au dernier rendu : celle à laquelle un refus s'applique quand il arrive (auction-client.tsx).
  const shown = useRef(auction)
  useEffect(() => { shown.current = auction })
  // Montant à relancer une fois la vérification anti-bot passée ; tenu jusqu'à la fin de la relance (bandeau, « Miser » inactif).
  const [verify, setVerify] = useState<number | null>(null)
  const inflight = useRef(false)
  // Clé par montant : le serveur rejoue par clé sans lire le corps. Gardée si l'issue est inconnue, oubliée sur un 4xx (P27).
  const keys = useRef(new Map<string, string>())
  const value = typed ?? String(auction.min_next_bid ?? '')
  const asked = Number(value)
  const valid = Number.isInteger(asked) && asked >= 1
  // Solde de la boutique (débité à chaque mise en tête) ; lecture en échec : ni note ni manque, jamais un solde périmé (J12). En tête,
  // rien à miser, donc rien qui manque.
  const balance = shop && !failed ? shop.me.balance : null
  const short = balance !== null && valid && !leading ? asked - balance : 0
  const lacking = short > 0
  // Un manque se vérifie sur un solde relu avant de bloquer : une surenchère a pu me rendre une mise depuis la dernière lecture de la
  // boutique (navigation, premier plan, ma mise). Relu quand le manque apparaît (pas à chaque frappe), puis à chaque appui sur « Miser »
  // qu'il bloque : une mise rendue ailleurs après son apparition ne le change pas.
  useEffect(() => { if (lacking) void reload() }, [lacking, reload])
  // Surenchéri sous les yeux du joueur : sa mise lui est rendue, le solde de la note et de la coquille est relu.
  const led = useRef(leading)
  useEffect(() => {
    if (led.current && !leading) void reload()
    led.current = leading
  }, [leading, reload])
  // En tête, en vérification ou au-delà du solde : rien à envoyer (aria-disabled et garde de submit, règle 10). Le serveur reste juge.
  const off = leading || verify !== null || lacking
  const refused = error && (error.min === undefined || error.min === auction.min_next_bid) ? error : null

  async function send(amount: number, token?: string) {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    setError(null)
    if (!token) setVerify(null)
    // Échec de /api/human-check : la mise n'est pas partie, elle n'a pas pu être placée.
    let sent = false
    try {
      if (token) await api('/api/human-check', { method: 'POST', idem: true, body: JSON.stringify({ token }) })
      sent = true
      const r = await apiOnce<BidResult>(keys.current, `${auction.id}:${amount}`, `/api/marketplace/${auction.id}/bid`, {
        method: 'POST',
        body: JSON.stringify({ amount }),
      })
      toast(`Mise de ${formatInt(r.current_bid)} ${wikibidous(r.current_bid)} placée.`)
      setTyped(null)
      onBid(r)
      // Solde débité de la mise : la coquille et la note du solde le relisent.
      void reload()
    } catch (e) {
      const body = (e instanceof ApiError ? e.body : null) as { code?: string; min?: number } | null
      // Une seule relance après la vérification : un second refus s'affiche, sans boucle. La première demande se dit dans le bandeau.
      if (body?.code === 'human_verification_required' && !token) {
        setVerify(amount)
        return
      }
      // Le minimum du refus devient celui de l'enchère : le champ le prend et suit encore les lectures suivantes.
      if (body?.code === 'bid_too_low' && body.min) {
        setTyped(null)
        onSync({ min_next_bid: body.min })
      }
      const maybe = sent && unsure(e)
      const text = userMessage(e, maybe ? UNSURE : 'La mise n\'a pas pu être placée.')
      setError(maybe ? { text } : { text, min: body?.code === 'bid_too_low' && body.min ? body.min : shown.current.min_next_bid })
      if (maybe) onSync()
    } finally {
      inflight.current = false
      setBusy(false)
      if (token) setVerify(null)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!off) void send(asked)
    else if (lacking) void reload()
  }

  const min = auction.min_next_bid
  return (
    <div className="grid gap-3.5">
      {/* Région toujours dans l'arbre d'accessibilité, le bandeau qui y entre est annoncé (M enchere--verification) : vide, elle sort de la
          grille (absolute, aucun écart) sans display: none, qui l'en retirerait. */}
      <div role="status" className="empty:absolute">
        {verify !== null && (
          <Notice kind="lock" icon={ShieldCheck}>
            <b>Vérification anti-bot requise.</b> Tes mises, tes mises en vente et tes paquets sont en pause le temps du contrôle.
          </Notice>
        )}
      </div>
      {verify !== null && <Turnstile onToken={(t) => { if (t) void send(verify, t) }} />}
      <form onSubmit={submit} className="grid gap-2">
        <p aria-hidden="true" className="text-sm font-semibold">Montant de la mise</p>
        <div className="flex gap-3">
          <AmountField
            label="Montant de la mise"
            invalid={!!refused || lacking}
            readOnly={leading || verify !== null}
            value={value}
            onChange={(e) => setTyped(e.target.value)}
          />
          {/* aria-disabled et la garde de submit, jamais disabled (le focus tomberait sur body, D§7.0) ; en cours : playSm, hors service : playSmOff. */}
          <button type="submit" aria-disabled={busy || off || undefined} className={`${off ? playSmOff : playSm} shrink-0 sm:min-w-[180px]`}>
            <Gavel aria-hidden="true" className="size-5" />
            Miser
          </button>
        </div>
        {refused ? (
          <p role="alert" className={err}><TriangleAlert aria-hidden="true" className="size-[15px] shrink-0" />{refused.text}</p>
        ) : verify !== null ? (
          <p className={fieldHint}>Les mises reprennent dès que la vérification est passée.</p>
        ) : leading ? (
          <p className={fieldHint}>{`Tu es déjà en tête\u00a0: inutile de surenchérir sur ta propre mise. Les autres doivent miser ${formatW(min ?? 0)} au moins.`}</p>
        ) : lacking ? (
          <p className={err}>
            <TriangleAlert aria-hidden="true" className="size-[15px] shrink-0" />
            <span>{`Il te manque ${formatW(short)} pour miser ${formatW(asked)}.`}</span>
            <button type="button" aria-haspopup="dialog" onClick={openShop} className={`${link} underline`}>Boutique</button>
          </p>
        ) : min !== null && (
          <p className={fieldHint}>{`Minimum ${formatW(min)}${auction.current_bid === null ? '\u00a0: la mise de départ.' : '.'}`}</p>
        )}
      </form>
      <ul className="grid gap-2 border-t border-[var(--color-border)] pt-3.5 text-[13px] leading-[1.45] text-[var(--color-foreground)]/70">
        {balance !== null && (
          <li className={note}>
            <WCoin className="mt-px size-[17px] shrink-0 text-[var(--color-coin)]" />
            <span>
              {'Ton solde\u00a0: '}
              <b className="font-semibold text-[var(--color-foreground)] tabular-nums">{formatW(balance)}</b>
              {off || !valid
                ? '. Une mise y est réservée, et rendue si quelqu\'un te surenchérit.'
                : `. ${formatW(asked)} y seront réservés (il te restera ${formatW(balance - asked)}), puis rendus si quelqu'un te surenchérit.`}
            </span>
          </li>
        )}
        {/* Anti-snipe chiffré des règles de la boutique (Task 18, O3) ; boutique pas lue : la phrase sans chiffre. */}
        <li className={note}>
          <Timer aria-hidden="true" className="mt-px size-[17px] shrink-0 text-[var(--color-foreground)]/60" />
          <span>{antisnipe(shop?.rules.antisnipe)}</span>
        </li>
      </ul>
    </div>
  )
}
