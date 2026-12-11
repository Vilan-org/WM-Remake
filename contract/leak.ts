// Mesure d'une fuite (C23), pure : partagée par contract/spec/battles.ts et le parcours E2E du jalon (Task 15). Aucun import.

const FORBIDDEN = new Set(['correct_option_id', 'evidence', 'answer', 'q_index', 'correct'])

// Chemins (« battle.game_state.… », index de tableau compris) des clés interdites à toute profondeur ; `correct` et `evidence` (phrase
// source, rendue quand le tour est clos, 2430) ne sont permis qu'au premier niveau d'une réponse à submit_single_answer (answerTop), et
// `correct` dans my_answers d'un détail (justesse de mes réponses déjà données, au défenseur seul, 2430).
export function forbiddenKeys(body: unknown, answerTop: boolean): string[] {
  const found: string[] = []
  const allowed = (k: string, path: string[]) => (answerTop && path.length === 0 && (k === 'correct' || k === 'evidence'))
    || (k === 'correct' && path.length === 2 && path[0] === 'my_answers')
  const walk = (v: unknown, path: string[]) => {
    if (v === null || typeof v !== 'object') return
    for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN.has(k) && !allowed(k, path)) found.push([...path, k].join('.'))
      walk(x, [...path, k])
    }
  }
  walk(body, [])
  return found
}

// n(text, id) de C23 pour chaque id, par `split` : un id préfixe d'un autre est compté aussi dans celui-ci (sans effet entre uuid).
export const idCounts = (text: string, ids: string[]): number[] => ids.map((id) => text.split(id).length - 1)
