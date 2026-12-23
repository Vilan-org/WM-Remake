'use client'

import { BookOpen, Check, CircleCheck, CircleX, Swords, X } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { Card } from '@/components/card/Card'
import { TONES } from '@/components/ui/Badge'
import { playSm, playSmOff } from '@/components/ui/button'
import { formatInt, frenchSpaces, sourceText } from '@/lib/format'
import { toFace, type FrozenCard, type PendingAttack, type Turn } from './types'

type Question = PendingAttack['questions'][number]
// Retour d'une réponse : l'option choisie (null : démentie par la réponse enregistrée), le verdict du serveur, l'option juste (id et texte,
// lus dans les options de la question affichée) ; `turn` : le tour clos par la dernière réponse (son bilan), sinon null ; `evidence` : la
// phrase source de la question, rendue avec la réponse qui clôt le tour (2430), sinon null.
export type Verdict = { choice: string | null; correct: boolean; rightId: string; right: string; turn: Turn | null; evidence: string | null }

const inline = 'font-medium text-[var(--color-accent-light)] underline underline-offset-2'
// Tuile d'option (M .opt) : la radio couvre la tuile, la lettre (compteur CSS .opts) et le texte ; juste, fausse ou éteinte au retour.
const OPT = 'opt relative flex min-h-[72px] items-center gap-3.5 rounded-2xl border px-4 py-3 text-base font-semibold wrap-anywhere transition-colors max-sm:min-h-14'
const TONE = {
  // Couleurs forcées (fond et teinte effacés) : la tuile cochée garde un contour épais à la couleur système Highlight.
  idle: 'border-[var(--color-border)] bg-[var(--color-surface-light)]/60 hover:bg-[var(--color-surface-light)] has-checked:border-[var(--color-accent)] has-checked:bg-[var(--color-accent)]/10 forced-colors:has-checked:outline-2 forced-colors:has-checked:outline-[color:Highlight]',
  right: 'right border-green-400/70 bg-green-400/10',
  wrong: 'wrong border-red-400/70 bg-red-400/10',
  off: 'border-[var(--color-border)] bg-[var(--color-surface-light)]/40 text-[var(--color-foreground)]/70',
}

// Surtitre d'un quiz (M .q-eyebrow) : l'article de la carte qui attaque. Quiz du défenseur et attente de l'attaquant.
export function QuizEyebrow({ title }: { title: string }) {
  return (
    <p className="eyebrow wrap-anywhere">
      <BookOpen aria-hidden="true" />
      {`Quiz sur l'article « ${title} »`}
    </p>
  )
}

// État d'une pastille, dit en sr-only après « Qk » (M .q-etapes) : la couleur et l'icône ne le disent qu'aux yeux (WCAG 1.3.1).
const STEP = {
  juste: 'bg-green-400/15 text-green-300',
  fausse: TONES.alert,
  répondue: 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/70',
  'en cours': `${TONES.accent} shadow-[inset_0_0_0_1px_var(--color-accent)]`,
  'à venir': 'text-[var(--color-foreground)]/70 shadow-[inset_0_0_0_1px_var(--color-border)]',
}

// Pastilles Q1…Qn (M .q-etapes), liste nommée « Questions de l'attaque ». Répondue : juste ou fausse (coche, croix) quand le serveur l'a dit
// au défenseur (`results`, my_answers de 2430, dans l'ordre des questions), sinon grisée ; en cours : émeraude, ou juste ou fausse au retour.
// role="list" : une liste sans puces n'est pas annoncée comme liste par VoiceOver (Tailwind, Preflight).
export function QuizSteps({ k, n, verdict, results = [] }: { k: number; n: number; verdict: Verdict | null; results?: (boolean | undefined)[] }) {
  return (
    <ol role="list" aria-label="Questions de l'attaque" className="flex gap-1.5">
      {Array.from({ length: n }, (_, i) => {
        const ok = i + 1 < k ? results[i] : i + 1 === k ? verdict?.correct : undefined
        const step: keyof typeof STEP = ok === true ? 'juste' : ok === false ? 'fausse' : i + 1 < k ? 'répondue' : i + 1 === k ? 'en cours' : 'à venir'
        return (
          <li key={i} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-[family-name:var(--font-heading)] text-xs font-bold ${STEP[step]}`}>
            {ok === true && <Check aria-hidden="true" className="size-3.5" />}
            {ok === false && <X aria-hidden="true" className="size-3.5" />}
            {`Q${i + 1}`}<span className="sr-only">{`, ${step}`}</span>
          </li>
        )
      })}
    </ol>
  )
}

// Une question à la fois, sans minuteur (D:531, M5a-10), au dessin « jeu » (M arene) : l'attaque en tête (carte, attaquant, coût d'une
// erreur), h3 « Question k / n », l'énoncé en légende du groupe, quatre tuiles qui enveloppent des radios natives de même name (un arrêt
// de tabulation, les flèches pour choisir), « Valider ma réponse ». Avec `verdict`, la question reste affichée, figée sur le choix envoyé :
// tuiles juste et fausse, le retour, le bilan du tour après la dernière réponse, « Continuer ». h3 et retour sont des cibles du focus de
// l'arène (data-line, data-first, data-verdict).
export function QuizForm({ question, k, n, busy, verdict, results, by, card, cost, onAnswer, onContinue }: {
  question: Question
  k: number
  n: number
  busy: boolean
  verdict: Verdict | null
  // Justesse de mes réponses précédentes de l'attaque (QuizSteps).
  results?: (boolean | undefined)[]
  // Attaquant et carte d'attaque (figée au deck) ; coût d'une erreur (errorCost), absent tant que les règles ne sont pas lues.
  by: string
  card: FrozenCard | null
  cost: string | null
  onAnswer: (answerId: string) => void
  onContinue: () => void
}) {
  const name = useId()
  const [choice, setChoice] = useState<string | null>(null)
  const picked = verdict ? verdict.choice : choice
  const off = busy || !picked
  const t = verdict?.turn

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!verdict && !busy && picked) onAnswer(picked)
  }

  return (
    <div className="grid gap-4">
      {card && <QuizEyebrow title={card.wikipedia_title} />}
      {card && (
        // L'attaque (M .q-att) : la mini-carte, qui attaque avec quoi, et ce que coûte une erreur.
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-light)]/50 p-3">
          <Card card={toFace(card)} size="mini" />
          <p className="min-w-0 flex-1 basis-48 wrap-anywhere">
            <b>{by}</b>{' attaque avec '}<b>{card.wikipedia_title}</b>{`, ${formatInt(card.atk)} ATK.`}
          </p>
          {cost && (
            <p className="grid text-right text-sm text-[var(--color-foreground)]/70 max-sm:text-left">
              Chaque erreur
              <b className="font-[family-name:var(--font-heading)] text-lg whitespace-nowrap text-red-300">{cost}</b>
            </p>
          )}
        </div>
      )}
      <form onSubmit={submit} className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 tabIndex={-1} data-line="" data-first="" className="text-sm font-semibold text-[var(--color-foreground)]/70 outline-none">{`Question ${k} / ${n}`}</h3>
          <QuizSteps k={k} n={n} verdict={verdict} results={results} />
        </div>
        <fieldset className="grid gap-4">
          {/* Énoncé du serveur mis en forme à l'affichage seulement (V11) ; le JSON ne change pas. */}
          <legend className="mb-4 font-[family-name:var(--font-heading)] text-[28px] leading-tight font-extrabold wrap-anywhere max-sm:text-[22px]">
            {frenchSpaces(question.prompt)}
          </legend>
          <div className="opts grid grid-cols-2 gap-3 max-sm:grid-cols-1">
            {question.options.map((o) => {
              const tone = !verdict ? 'idle' : o.id === verdict.rightId ? 'right' : o.id === picked ? 'wrong' : 'off'
              return (
                <label key={o.id} className={`${OPT} ${TONE[tone]} ${verdict ? '' : 'cursor-pointer'}`}>
                  <input
                    type="radio"
                    name={name}
                    value={o.id}
                    checked={picked === o.id}
                    aria-disabled={verdict ? true : undefined}
                    // Garde : une radio n'a pas de readOnly ; rien ne change pendant l'envoi ni après la réponse.
                    onChange={() => { if (!verdict && !busy) setChoice(o.id) }}
                    className="absolute inset-0 size-full cursor-[inherit] appearance-none rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
                  />
                  <span aria-hidden="true" className="opt-l" />
                  <span className="min-w-0 flex-1">{o.text}</span>
                  {tone === 'right' && (
                    <span className="flex shrink-0 items-center gap-1 text-sm text-green-300"><CircleCheck aria-hidden="true" className="size-4" />Bonne réponse</span>
                  )}
                  {tone === 'wrong' && (
                    <span className="flex shrink-0 items-center gap-1 text-sm text-red-300"><CircleX aria-hidden="true" className="size-4" />Ta réponse</span>
                  )}
                </label>
              )
            })}
          </div>
        </fieldset>
        {verdict ? (
          <>
            <div className={`grid gap-1.5 rounded-2xl border px-4 py-3 ${verdict.correct ? 'border-green-400/50 bg-green-400/8' : 'border-red-400/50 bg-red-400/8'}`}>
              <p
                role="status"
                tabIndex={-1}
                data-verdict=""
                className={`font-semibold outline-none wrap-anywhere ${verdict.correct ? 'text-green-300' : 'text-red-300'}`}
              >
                {verdict.correct ? 'Bonne réponse\u202f!' : `Mauvaise réponse. La bonne réponse était\u00a0: ${verdict.right}`}
              </p>
              {verdict.evidence && (
                // Phrase source de la banque (M .src), mise en forme à l'affichage seulement (V11) ; source neutre : article, description
                // Wikidata ou vues, selon la question.
                <p className="flex items-start gap-2 text-sm text-[var(--color-foreground)]/80 wrap-anywhere">
                  <BookOpen aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  <span>{`Source\u00a0: « ${sourceText(verdict.evidence)} »`}</span>
                </p>
              )}
            </div>
            {t && (
              // Bilan du tour clos (M .coup), lu du serveur : bonnes réponses, la formule et les PV perdus.
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-light)]/50 px-5 py-4">
                <div className="grid gap-1.5">
                  <p className="font-[family-name:var(--font-heading)] font-bold">
                    {`Bilan de l'attaque\u00a0: ${formatInt(t.total - t.wrong)} ${t.total - t.wrong > 1 ? 'bonnes réponses' : 'bonne réponse'} sur ${formatInt(t.total)}`}
                  </p>
                  {card && (
                    <p className="justify-self-start rounded-lg bg-black/30 px-2.5 py-1 text-sm font-semibold">
                      {`${formatInt(card.atk)} ATK × ${formatInt(t.wrong)} ${t.wrong > 1 ? 'erreurs' : 'erreur'} ÷ ${formatInt(t.total)} questions`}
                    </p>
                  )}
                </div>
                <b className="font-[family-name:var(--font-heading)] text-[34px] leading-none font-extrabold whitespace-nowrap text-red-300">
                  {`−${formatInt(t.damageDealt)}`}<small className="text-base">{'\u00a0PV'}</small>
                </b>
              </div>
            )}
            <button type="button" onClick={onContinue} className={`${playSm} justify-self-end max-sm:w-full`}>
              {t && <Swords aria-hidden="true" className="size-5 shrink-0" />}
              Continuer
            </button>
          </>
        ) : (
          <button type="submit" aria-disabled={off || undefined} className={`${picked ? playSm : playSmOff} justify-self-end max-sm:w-full`}>Valider ma réponse</button>
        )}
      </form>
      {/* Attribution du texte de l'article (C21, D:101, R:553). */}
      {card && <p className="text-xs text-[var(--color-foreground)]/70 wrap-anywhere">
        {'Questions tirées de l\'article Wikipédia « '}
        <a href={card.wikipedia_url} target="_blank" rel="noopener noreferrer" className={inline}>{card.wikipedia_title}</a>
        {' », texte sous licence '}
        <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.fr" target="_blank" rel="noopener noreferrer" className={inline}>CC BY-SA 4.0</a>
        .
      </p>}
    </div>
  )
}
