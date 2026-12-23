'use client'

import { useActionState } from 'react'
import { playBlock } from '@/components/ui/button'
import { control, fieldLabel } from '@/components/ui/field'
import { enterGate } from './actions'

export function GateForm() {
  const [error, action, pending] = useActionState(enterGate, null)
  return (
    <form action={action} className="grid gap-3.5">
      <label htmlFor="gate-password" className={fieldLabel}>
        Mot de passe de la démo
      </label>
      <input
        id="gate-password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        aria-describedby={error ? 'gate-error' : undefined}
        className={`${control} h-[46px] max-md:h-12`}
      />
      {error && (
        <p id="gate-error" role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className={`${playBlock} mt-1`}
      >
        Entrer
      </button>
    </form>
  )
}
