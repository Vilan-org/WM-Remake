'use client'

import { ArrowLeftRight, ArrowRight, Bookmark, Clock, Gift, Heart, Plus, Trash2 } from 'lucide-react'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { Card } from '@/components/card/Card'
import { useShop } from '@/components/shop/ShopProvider'
import { ghost, line, lineIcon, lineSm, link, primary, quiet } from '@/components/ui/button'
import { Loading } from '@/components/ui/Loading'
import { Modal } from '@/components/ui/Modal'
import { Notice } from '@/components/ui/Notice'
import { split, stack } from '@/components/ui/panel'
import { ReadError } from '@/components/ui/Section'
import { toast } from '@/components/ui/toast'
import { api, ApiError, apiOnce, unsure, writeError } from '@/lib/api'
import { formatDay, formatInt, plural, youHave } from '@/lib/format'
import { CatalogPicker } from './CatalogPicker'
import { rankClass, ROW } from './GuildBoard'
import { isNoGuild, keepOnly, type GuildHome, type Wish } from './types'

const readable = (r: GuildHome | null): GuildHome | null =>
  (r && 'my_wishlist' in r && Array.isArray(r.wishlists) && Array.isArray(r.weekly_karma_donors) ? r : null)
const FAILED = 'L\'entraide n\'a pas pu être chargée.'
// « depuis hier » (M .panel-h small) : le jour de la demande, en clair.
const since = (w: Wish) => `depuis ${formatDay(w.created_at).toLowerCase()}`
// Mes copies libres de la carte demandée (M .don-n) : la dernière est dite, la donner la retire de ma collection.
const have = (w: Wish): string => youHave(w.my_copies.reduce((s, c) => s + c.count, 0))
// Où le focus va quand l'élément qui le tenait disparaît à la relecture : « Retirer ma demande » (demande posée), « Demander une carte »
// (demande retirée), le « Donner » du souhait qui prend le rang du souhait donné.
type Target = 'clear' | 'ask' | { donate: number }

// Entraide de la guilde (M guilde--entraide) : ma demande (une seule, PUT la remplace), les demandes des autres (don d'une copie choisie)
// et les donneurs de la semaine. `brief` : l'encart de l'accueil (M guilde, « Entraide ») : ma demande en une ligne et les trois premières
// demandes que je peux aider, « Toutes les demandes » (onAll) menant à l'onglet. me : le joueur (sa ligne des donneurs) ; onLost : un 404
// « aucune guilde » ; onTab : l'onglet, cible du focus de « Réessayer » ; onHome : chaque entraide lue (compteur de l'onglet).
export function GuildHelp({ me, onLost, onTab, brief = false, onAll, onHome }: {
  me: string; onLost: () => void; onTab: () => void; brief?: boolean; onAll?: () => void; onHome?: (h: GuildHome) => void
}) {
  const id = useId()
  const { reload } = useShop()
  const [home, setHome] = useState<GuildHome | null>(null)
  const [failed, setFailed] = useState(false)
  const [asking, setAsking] = useState(false)
  const [donating, setDonating] = useState<Wish | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  const gen = useRef(0)
  const after = useRef<Target | 'tab' | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const empty = useRef<HTMLParagraphElement>(null)
  const ask = useRef<HTMLButtonElement>(null)
  const clearButton = useRef<HTMLButtonElement>(null)

  // Lectures ordonnées : seule la dernière partie s'applique. Un échec garde l'entraide affichée ; sans elle, « Réessayer ».
  const read = (): Promise<void> => {
    const g = ++gen.current
    return api<GuildHome | null>('/api/guilds/home').then(readable, (e) => {
      if (isNoGuild(e)) onLost()
      return null
    }).then((r) => {
      if (g !== gen.current) return
      if (r) {
        setHome(r)
        onHome?.(r)
      }
      setFailed(!r)
    })
  }
  const onMount = useEffectEvent(() => void read())
  useEffect(() => onMount(), [])

  const refocus = useEffectEvent(() => {
    const t = after.current
    if (!t || (!home && !failed)) return
    after.current = null
    if (document.activeElement !== document.body) return
    if (t === 'tab') return onTab()
    if (t === 'clear') return clearButton.current?.focus()
    if (t === 'ask') return ask.current?.focus()
    const donates = list.current?.querySelectorAll<HTMLElement>('[data-donate]')
    ;(donates?.length ? donates[Math.min(t.donate, donates.length - 1)] : empty.current)?.focus()
  })
  useEffect(() => refocus(), [home, failed])

  async function pick(cardId: string, title: string) {
    keepOnly(keys.current, `wish:${cardId}`)
    try {
      await apiOnce(keys.current, `wish:${cardId}`, '/api/guilds/wishlist', { method: 'PUT', body: JSON.stringify({ card_id: cardId }) })
    } catch (e) {
      if (isNoGuild(e)) {
        setAsking(false)
        return onLost()
      }
      // Issue incertaine : la demande a pu être posée, la relecture le montre.
      if (unsure(e)) void read()
      throw new Error(writeError(e))
    }
    toast(`Demande enregistrée\u00a0: ${title}.`)
    after.current = 'clear'
    setAsking(false)
    void read()
  }

  async function clear() {
    if (inflight.current) return
    inflight.current = true
    setBusy(true)
    setError(null)
    keepOnly(keys.current, 'clear')
    try {
      await apiOnce(keys.current, 'clear', '/api/guilds/wishlist', { method: 'DELETE' })
      after.current = 'ask'
    } catch (e) {
      if (isNoGuild(e)) return void onLost()
      // « Tu ne demandes aucune carte » : déjà retirée ailleurs, la relecture le montre.
      if (e instanceof ApiError && e.status === 404) after.current = 'ask'
      else setError(writeError(e))
    } finally {
      inflight.current = false
      setBusy(false)
    }
    void read()
  }

  const helpable = home?.wishlists.filter((w) => w.can_donate) ?? []
  // Demandes rendues, dans l'ordre du DOM : le rang du « Donner » qui prend la place du souhait donné s'y lit.
  const shown = brief ? helpable.slice(0, 3) : home?.wishlists ?? []
  const mine = home?.my_wishlist
  const donated = home?.received_donation_today

  const retry = () => {
    after.current = 'tab'
    setFailed(false)
    void read()
  }
  const loading = !home && (failed ? <ReadError onRetry={retry}>{FAILED}</ReadError> : <Loading label="Chargement de l'entraide" />)
  // Le don et le choix d'une carte : les mêmes modales dans l'onglet et l'encart.
  const dialogs = home && (
    <>
      {asking && <CatalogPicker onPick={pick} onClose={() => setAsking(false)} />}
      {donating && (
        <DonateDialog
          wish={donating}
          onClose={() => setDonating(null)}
          onLost={() => { setDonating(null); onLost() }}
          onRead={() => void read()}
          onDone={() => {
            after.current = { donate: Math.max(0, shown.findIndex((w) => w.id === donating.id)) }
            setDonating(null)
            void read()
            // La copie donnée quitte ma collection (compteur, ou mon avatar) : la coquille se relit.
            void reload()
          }}
        />
      )}
    </>
  )

  if (brief) {
    return (
      <section aria-labelledby={`${id}-brief`} className="card-frame panel">
        <div className="panel-h">
          <h2 id={`${id}-brief`}><Heart />Entraide</h2>
          <button type="button" onClick={onAll} className={`${link} -my-1.5 gap-1`}>
            Toutes les demandes
            <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
          </button>
        </div>
        {loading || (
          <>
            <div className="flex min-h-[102px] items-center gap-4 rounded-[14px] bg-[var(--color-surface-light)] p-3">
              {mine && <Card card={mine.card} size="mini" />}
              <p className="grid min-w-0 flex-1 gap-1 text-[13px] text-[var(--color-foreground)]/70">
                {mine ? (
                  <>
                    <span>{`Ta demande, ${since(mine)}`}</span>
                    <b className="font-[family-name:var(--font-heading)] text-base leading-tight font-bold text-[var(--color-foreground)] wrap-anywhere">{mine.card.wikipedia_title}</b>
                  </>
                ) : <span className="text-sm text-[var(--color-foreground)]">Tu ne demandes aucune carte.</span>}
                <span>{donated ? 'Don du jour reçu' : 'Aucun don reçu aujourd\'hui'}</span>
              </p>
            </div>
            <h3 className="eyebrow mt-[18px] mb-1">Tu peux aider</h3>
            {shown.length ? (
              <ul ref={list} className="divide-y divide-[var(--color-border)]">
                {shown.map((w) => (
                  <li key={w.id} className="flex items-center gap-3 py-2.5">
                    <Card card={w.card} size="mini" />
                    {/* La carte et son destinataire décrivent le « Donner » de la ligne (plusieurs « Donner » dans la liste). */}
                    <p id={`${id}-for-${w.id}`} className="grid min-w-0 flex-1 text-[13px] text-[var(--color-foreground)]/70">
                      <b className="text-[15px] font-semibold text-[var(--color-foreground)] wrap-anywhere">{w.card.wikipedia_title}</b>
                      <span className="wrap-anywhere">{`Pour ${w.user.username}`}</span>
                      <span>{have(w)}</span>
                    </p>
                    <button type="button" data-donate="" aria-haspopup="dialog" aria-describedby={`${id}-for-${w.id}`} onClick={() => setDonating(w)} className={`${lineSm} shrink-0`}>
                      <Gift aria-hidden="true" className={lineIcon} />
                      <span className="max-md:sr-only">Donner</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p ref={empty} tabIndex={-1} className="py-2 text-sm text-[var(--color-foreground)]/70 outline-none">Aucune demande que tu peux aider pour l&apos;instant.</p>
            )}
          </>
        )}
        {dialogs}
      </section>
    )
  }

  if (!home) return loading
  const notice = (
    <Notice kind="lock" icon={Clock}>
      {donated ? 'Tu as reçu un don aujourd\'hui.' : 'Aucun don reçu aujourd\'hui\u00a0: tu peux en recevoir un.'}
    </Notice>
  )
  const askButton = (label: string, look: string, Icon: typeof Plus) => (
    <button ref={mine ? undefined : ask} type="button" aria-haspopup="dialog" onClick={() => { setError(null); setAsking(true) }} className={look}>
      <Icon aria-hidden="true" className={lineIcon} />
      {label}
    </button>
  )
  const donors = home.weekly_karma_donors
  return (
    <div className={split}>
      <div className={stack}>
        <section aria-labelledby={`${id}-mine`} className="card-frame panel">
          <div className="panel-h">
            <h2 id={`${id}-mine`}><Bookmark />Ma demande</h2>
            {mine && <small>{since(mine)}</small>}
          </div>
          {mine ? (
            // Grande carte et son texte (M .ma-grande) ; au téléphone, la carte et le titre côte à côte, l'état et les actions dessous.
            <div className="grid gap-5 md:grid-cols-[196px_minmax(0,1fr)] md:items-center max-md:grid-cols-[8.75rem_minmax(0,1fr)] max-md:gap-x-3.5 max-md:gap-y-2.5 max-md:[grid-template-areas:'carte_titre'_'carte_texte'_'etat_etat'_'act_act']">
              <div className="@container max-md:[grid-area:carte]"><Card card={mine.card} size="scene" /></div>
              <div className="grid content-start gap-2.5 max-md:contents">
                <p className="font-[family-name:var(--font-heading)] text-xl leading-tight font-bold wrap-anywhere max-md:self-end max-md:text-[17px] max-md:[grid-area:titre]">{mine.card.wikipedia_title}</p>
                <p className="text-sm text-[var(--color-foreground)]/80 max-md:text-[13.5px] max-md:[grid-area:texte]">Les membres qui l&apos;ont peuvent t&apos;en donner une copie. Une seule carte demandée à la fois.</p>
                <div className="max-md:[grid-area:etat]">{notice}</div>
                <div className="flex flex-wrap gap-2 max-md:grid max-md:[grid-area:act]">
                  {askButton('Changer de carte', line, ArrowLeftRight)}
                  <button ref={clearButton} type="button" aria-disabled={busy || undefined} onClick={() => void clear()} className={`${quiet} max-md:justify-center`}>
                    <Trash2 aria-hidden="true" className={lineIcon} />
                    Retirer ma demande
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid justify-items-start gap-3">
              <p className="text-sm">Tu ne demandes aucune carte.</p>
              {donated && notice}
              {askButton('Demander une carte', line, Plus)}
            </div>
          )}
          {error && <p role="alert" className="mt-3 text-sm font-medium text-red-400">{error}</p>}
        </section>

        <section aria-labelledby={`${id}-wishes`} className="card-frame panel">
          <div className="panel-h max-md:flex-wrap">
            <h2 id={`${id}-wishes`}><Gift />Demandes de la guilde</h2>
            {shown.length > 0 && <small>{`tu peux en aider ${formatInt(helpable.length)} sur ${formatInt(shown.length)}`}</small>}
          </div>
          {shown.length ? (
            // Une rangée qui défile dans son cadre (M .dons) ; deux colonnes au téléphone.
            <ul ref={list} className="grid snap-x snap-mandatory auto-cols-[calc(10rem+24px)] grid-flow-col gap-2.5 overflow-x-auto pb-2 max-md:grid-flow-row max-md:grid-cols-2 max-md:overflow-visible max-md:pb-0">
              {shown.map((w) => {
                const why = `${id}-why-${w.id}`
                const reason = !w.my_copies.length ? 'Tu n\'as pas de copie libre de cette carte.' : w.recipient_received_today ? `${w.user.username} a déjà reçu un don aujourd'hui.` : null
                return (
                  <li key={w.id} className="flex min-w-0 snap-start flex-col gap-2.5 rounded-2xl bg-[var(--color-surface-light)] p-3 max-md:p-2.5">
                    <p className="text-[13.5px] font-semibold wrap-anywhere">{`Demandée par ${w.user.username}`}</p>
                    <div className="@container"><Card card={w.card} size="scene" /></div>
                    {/* Motif visible d'un « Donner » inactif, et sa description. */}
                    <p id={reason ? why : undefined} className="min-h-[34px] text-[12.5px] leading-snug text-[var(--color-foreground)]/70 wrap-anywhere">{reason ?? have(w)}</p>
                    <button
                      type="button"
                      data-donate=""
                      aria-haspopup="dialog"
                      aria-disabled={reason ? true : undefined}
                      aria-describedby={reason ? why : undefined}
                      onClick={() => { if (!reason) setDonating(w) }}
                      className={`${line} mt-auto w-full`}
                    >
                      <Gift aria-hidden="true" className={lineIcon} />
                      Donner
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p ref={empty} tabIndex={-1} className="text-sm outline-none">Aucune demande dans la guilde.</p>
          )}
        </section>
      </div>

      <section aria-labelledby={`${id}-donors`} className="card-frame panel">
        <div className="panel-h">
          <h2 id={`${id}-donors`}><Heart />Entraide de la semaine</h2>
        </div>
        {donors.length ? (
          // Rangs ex æquo (M .cl) ; dons de la semaine (texte de l'app gardé, J4) ; sa propre ligne en émeraude.
          <ol className="divide-y divide-[var(--color-border)]">
            {donors.map((d) => {
              const rank = 1 + donors.filter((x) => x.donations_this_week > d.donations_this_week).length
              const own = d.user_id === me
              return (
                <li key={d.user_id} aria-current={own ? 'true' : undefined} className={`${ROW} rounded-xl text-sm ${own ? 'bg-[var(--color-accent)]/8' : ''}`}>
                  <span className={rankClass(rank)}>{formatInt(rank)}</span>
                  {' '}
                  <b className="min-w-0 flex-1 font-semibold wrap-anywhere">{d.username}</b>
                  {' '}
                  <span className="font-[family-name:var(--font-heading)] font-bold whitespace-nowrap tabular-nums">{`${formatInt(d.donations_this_week)} ${plural(d.donations_this_week, 'don')}`}</span>
                </li>
              )
            })}
          </ol>
        ) : (
          <p className="text-sm">Aucun don cette semaine.</p>
        )}
      </section>
      {dialogs}
    </div>
  )
}

// « Donner » : choix de la copie (la première cochée), puis le don. Refus : son texte ; issue incertaine : UNSURE, clé gardée (apiOnce),
// relecture ; le renvoi rejoue la réponse stockée.
function DonateDialog({ wish, onClose, onLost, onRead, onDone }: { wish: Wish; onClose: () => void; onLost: () => void; onRead: () => void; onDone: () => void }) {
  const id = useId()
  const [copy, setCopy] = useState(wish.my_copies[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inflight = useRef(false)
  const keys = useRef(new Map<string, string>())
  const who = wish.user.username

  async function give() {
    if (inflight.current || !copy) return
    inflight.current = true
    setBusy(true)
    setError(null)
    try {
      await apiOnce(keys.current, `donate:${wish.id}:${copy}`, '/api/guilds/wishlist/donate',
        { method: 'POST', body: JSON.stringify({ wishlist_id: wish.id, user_card_id: copy }) })
      toast(`Don envoyé à ${who}\u00a0: +1 point de karma.`)
      onDone()
    } catch (e) {
      if (isNoGuild(e)) return void onLost()
      setError(writeError(e))
      onRead()
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }
  const close = () => {
    if (!inflight.current) onClose()
  }

  return (
    <Modal onClose={close} labelledBy={`${id}-title`} className="card-frame relative w-full max-w-md max-h-[90vh] animate-fade-in-up space-y-4 overflow-y-auto p-6">
      <h2 id={`${id}-title`} className="text-xl font-bold wrap-anywhere">{`Donner ${wish.card.wikipedia_title} à ${who}\u202f?`}</h2>
      {wish.my_copies.length > 1 && (
        <fieldset className="space-y-1">
          <legend className="text-sm font-semibold">Copie à donner</legend>
          {wish.my_copies.map((c) => (
            <label key={c.id} className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="radio"
                name={`${id}-copy`}
                value={c.id}
                checked={copy === c.id}
                // Garde pendant l'envoi : une radio n'a pas de readOnly. Une autre copie est une autre intention (sa clé propre).
                onChange={() => { if (!inflight.current) setCopy(c.id) }}
                className="size-5 accent-[var(--color-accent)]"
              />
              {`Copie ×${formatInt(c.count)}${c.is_shiny ? ', brillante' : ''}`}
            </label>
          ))}
        </fieldset>
      )}
      <p className="text-sm">Si cette copie est dans ta vitrine ou ton avatar, elle en sort.</p>
      {error && <p role="alert" className="text-sm font-medium text-red-400">{error}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" aria-disabled={busy || undefined} onClick={close} className={ghost}>Annuler</button>
        <button type="button" aria-disabled={busy || undefined} onClick={() => void give()} className={primary}>Donner</button>
      </div>
    </Modal>
  )
}
