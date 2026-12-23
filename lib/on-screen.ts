import { useEffect, useRef } from 'react'

// Page affichée : Activity la cache sans la démonter ; lu après une réponse tardive, qui n'emmène pas ailleurs un joueur parti entre-temps.
export function useOnScreen() {
  const on = useRef(false)
  useEffect(() => {
    on.current = true
    return () => { on.current = false }
  }, [])
  return on
}
