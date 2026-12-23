'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { HumanCheck } from '@/components/auth/HumanCheck'
import { BonusPacks } from '@/components/packs/BonusPacks'
import { DailyQuests } from '@/components/packs/DailyQuests'
import { LastPack } from '@/components/packs/LastPack'
import { PackOpening, type CardInPack } from '@/components/packs/PackOpening'
import { PackScene, PackStock, type Stock } from '@/components/packs/PackStock'
import { ProDailyBlock } from '@/components/packs/ProDailyBlock'
import { useShop } from '@/components/shop/ShopProvider'
import { ghost } from '@/components/ui/button'
import { Loading } from '@/components/ui/Loading'
import { toast } from '@/components/ui/toast'
import { api, ApiError, apiOnce, calendarTz, unsure, userMessage } from '@/lib/api'
import { usePrefs } from '@/lib/prefs'
import { playRip, unlockAudio } from '@/lib/sounds'
import { ownId } from '@/lib/reads'
import { createBrowserSupabase } from '@/lib/supabase/browser'

type SyncRow = { pack_cap: number; packs_remaining: number; packs_last_regen_at: string | null; next_regen_at: string | null }
type PackResponse = { cards: CardInPack[]; packs_remaining?: number; packs_last_regen_at?: string | null; next_regen_at?: string | null }
type ErrorBody = { code?: string; packs_remaining?: number; next_regen_at?: string | null } | null

const at = (iso: string | null | undefined) => (iso ? Date.parse(iso) : null)
const timing = (last: string | null | undefined, next: string | null | undefined) => {
  const [l, n] = [at(last), at(next)]
  return { nextAt: n, period: l !== null && n !== null ? n - l : null }
}
const RESYNC_MS = 5_000
const OPEN = '/api/packs/open'
const PRO_DAILY = '/api/packs/pro-daily'
// Réponse perdue ou 5xx : l'action a pu avoir lieu. La relance garde sa clé (apiOnce) et rejoue la même réponse.
const UNSURE: Record<string, string> = {
  [OPEN]: 'L\'ouverture n\'a pas été confirmée\u00a0: le paquet a peut-être été ouvert, ses cartes sont alors déjà dans ta collection. Ton stock se met à jour.',
  [PRO_DAILY]: 'La récupération n\'a pas été confirmée\u00a0: le paquet Pro a peut-être été reçu. Réessaie pour le voir, il ne sera pas donné deux fois.',
}
// Nom du paquet, sur-titre du récapitulatif.
const NAME: Record<string, string> = { [OPEN]: 'Paquet standard', [PRO_DAILY]: 'Paquet PRO du jour' }

// Comme l'original, chaque visite appelle sync_profile_packs : le serveur régénère le stock à la lecture (R§3.1). null = illisible.
async function readStock(): Promise<Stock | null> {
  try {
    const uid = await ownId()
    if (!uid) return null
    const { data, error } = await createBrowserSupabase().rpc('sync_profile_packs', { user_id: uid })
    const row = (Array.isArray(data) ? data[0] : data) as SyncRow | null | undefined
    return error || !row ? null : { remaining: row.packs_remaining, cap: row.pack_cap, ...timing(row.packs_last_regen_at, row.next_regen_at) }
  } catch {
    return null
  }
}

export function PullsClient() {
  // Charge les préférences dès le repos : playRip() les lit avant que la première carte ne s'affiche.
  usePrefs()
  const { reload } = useShop()
  const [stock, setStock] = useState<Stock | null>(null)
  const [failed, setFailed] = useState(false)
  // Paquet en révélation ; n : son numéro d'ouverture, clé de PackOpening (un nouveau paquet repart de zéro).
  const [pack, setPack] = useState<{ cards: CardInPack[]; name: string; n: number } | null>(null)
  // Chemin de la requête en cours : seul son bouton affiche « Ouverture… ».
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Chemin à relancer une fois la vérification anti-bot passée, et le message de l'API qui la demande.
  const [verify, setVerify] = useState<{ path: string; text: string } | null>(null)
  const inflight = useRef(false)
  const opened = useRef(0)
  const lastSync = useRef(0)
  // Génération du stock : une réponse qui porte un stock frais l'incrémente, une relecture partie avant elle arrive périmée et est jetée.
  const gen = useRef(0)
  // Une Idempotency-Key par action (chemin), gardée tant que son issue est inconnue.
  const keys = useRef(new Map<string, string>())
  const openBtn = useRef<HTMLButtonElement>(null)
  const idle = useRef<HTMLDivElement>(null)

  // Stock vide sous le focus : « Ouvrir » va être désactivé (body sinon) ; la zone le reprend tout de suite, avant le rendu.
  // Tout stock reçu passe par là : refus 403, relecture après un échec sans verdict, relecture périodique.
  const keepFocus = (remaining: number) => {
    if (remaining < 1 && document.activeElement === openBtn.current) idle.current?.focus()
  }
  const apply = (s: Stock | null) => {
    setFailed(!s)
    if (!s) return
    keepFocus(s.remaining)
    // Stock vide : « Ouvrir » ne peut plus rejouer l'ouverture incertaine ; la clé gardée rejouerait l'ancien paquet au retour du stock.
    if (s.remaining < 1) keys.current.delete(OPEN)
    setStock(s)
  }
  // Résout à true si un stock lisible a été affiché.
  const read = (keep: () => boolean = () => true) => {
    const g = gen.current
    lastSync.current = Date.now()
    return readStock().then((s) => {
      if (!keep() || g !== gen.current) return false
      apply(s)
      return !!s
    })
  }
  // Cible stable après la disparition d'un bouton (récapitulatif, « Réessayer ») : « Ouvrir », ou la zone s'il est désactivé.
  const focusIdle = () => requestAnimationFrame(() => (openBtn.current && !openBtn.current.disabled ? openBtn.current : idle.current)?.focus())

  // Révélation d'un paquet reçu ; la boutique est relue (compteurs Paquets et Collection de la navigation).
  const show = (cards: CardInPack[], name: string) => {
    playRip()
    setPack({ cards, name, n: ++opened.current })
    reload()
  }

  // Aussi au retour sur la page gardée cachée par Activity : ses effets reprennent, le stock est relu.
  const readOnShow = useEffectEvent(read)
  useEffect(() => {
    let live = true
    void readOnShow(() => live)
    return () => { live = false }
  }, [])

  // Ouverture (ou Pro du jour), avec la vérification humaine éventuelle d'abord ; une seule requête à la fois.
  async function claim(path: string, token?: string) {
    if (inflight.current) return
    inflight.current = true
    // Avant tout await : iOS Safari ne débloque l'audio que dans le geste lui-même.
    unlockAudio()
    setBusy(path)
    setError(null)
    // La vérification reste affichée pendant la relance qu'elle a permise (état paquets--verification), retirée à son issue.
    if (!token) setVerify(null)
    let sent = false
    try {
      if (token) await api('/api/human-check', { method: 'POST', idem: true, body: JSON.stringify({ token }) })
      sent = true
      const res = await apiOnce<PackResponse>(keys.current, path, path, { method: 'POST', headers: calendarTz() })
      const left = res.packs_remaining
      // Pro du jour : { cards } seulement, aucun stock, donc la relecture en cours (parfois la toute première) reste valable.
      if (left !== undefined) {
        gen.current++
        setFailed(false)
        setStock((s) => s && { ...s, remaining: left, ...timing(res.packs_last_regen_at, res.next_regen_at) })
      }
      show(res.cards, NAME[path])
    } catch (e) {
      const body = (e instanceof ApiError ? e.body : null) as ErrorBody
      // Une seule relance après la vérification : un second refus s'affiche, sans boucle.
      const maybe = sent && unsure(e)
      if (body?.packs_remaining === 0) {
        gen.current++
        setFailed(false)
        // Dernier paquet ouvert ailleurs ; PackStock annonce le stock vide dans sa région polie.
        keepFocus(0)
        setStock((s) => s && { ...s, remaining: 0, nextAt: at(body.next_regen_at) })
        // Vidé ailleurs : le compteur Paquets de la navigation aussi.
        reload()
      } else if (body?.code === 'human_verification_required' && !token) {
        // Le panneau de vérification dit le message de l'API ; la relance part du jeton.
        setVerify({ path, text: userMessage(e, 'Vérification anti-bot requise pour continuer.') })
      } else if (e instanceof ApiError && e.status === 429) toast(userMessage(e, 'Trop d\'ouvertures, réessaie plus tard.'))
      else setError(userMessage(e, maybe ? UNSURE[path] : 'Le paquet n\'a pas pu être ouvert, réessaie.'))
      if (maybe) void read()
    } finally {
      inflight.current = false
      setBusy(null)
      if (token) setVerify(null)
    }
  }

  function done() {
    setPack(null)
    focusIdle()
  }

  // Après un échec, plus de relecture automatique : « Réessayer » la relance (pas de requête toutes les 5 s pour rien).
  // Un paquet revenu : le compteur de la navigation se relit avec le stock.
  const elapsed = () => {
    if (failed || Date.now() - lastSync.current <= RESYNC_MS) return
    void read()
    reload()
  }

  if (pack) {
    return (
      <PackOpening
        key={pack.n}
        cards={pack.cards}
        name={pack.name}
        stock={stock}
        onElapsed={elapsed}
        onOpenAnother={() => { done(); void claim(OPEN) }}
        onDone={done}
      />
    )
  }

  // Scène (stock, « Ouvrir », aide) à gauche, colonne de 372 px à droite dès 1180 px (M paquets.html), dessous avant ; la scène prend
  // toute la hauteur de la rangée (étirée comme M .pulls).
  return (
    <div ref={idle} tabIndex={-1} className="grid gap-6 outline-none min-[1180px]:grid-cols-[minmax(0,1fr)_372px]">
      <div className="flex flex-col items-center gap-4">
        {/* La scène, sa chip et l'aide restent là pendant la lecture du stock et quand elle échoue. */}
        <PackScene empty={!!stock && stock.remaining < 1}>
          {stock ? (
            <PackStock {...stock} busy={busy === OPEN} openRef={openBtn} onOpen={() => void claim(OPEN)} onElapsed={elapsed} />
          ) : (
            !failed && <Loading label="Chargement du stock de paquets" />
          )}
          {/* Région polie toujours présente et vide d'abord (un message déjà là à l'insertion n'est souvent pas lu) ; le bouton hors d'elle. */}
          <div className={failed ? 'card-frame mt-4 flex w-full max-w-sm flex-col items-center gap-3 p-6 text-center' : 'contents'}>
            <p role="status" className={failed ? 'text-sm' : 'sr-only'}>{failed && 'Ton stock de paquets n\'a pas pu être lu.'}</p>
            {failed && (
              <button
                type="button"
                // Réussite : la note et ce bouton disparaissent ; le focus, tombé sur body, va sur « Ouvrir ».
                onClick={() => void read().then((ok) => { if (ok) focusIdle() })}
                className={`${ghost} justify-center`}
              >
                Réessayer
              </button>
            )}
          </div>
        </PackScene>
        {error && <p role="alert" className="max-w-sm text-center text-sm font-medium text-red-400">{error}</p>}
        {verify && <HumanCheck text={verify.text} onToken={(t) => { if (t) void claim(verify.path, t) }} />}
      </div>
      <div className="flex flex-col gap-[18px]">
        <DailyQuests onRetried={focusIdle} />
        <ProDailyBlock busy={busy === PRO_DAILY} onClaim={() => void claim(PRO_DAILY)} />
        <BonusPacks onCards={show} onRetried={focusIdle} />
        <LastPack onRetried={focusIdle} />
      </div>
    </div>
  )
}
