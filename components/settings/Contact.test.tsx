import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { ContactSubject } from '@/lib/schemas'
import { Contact, CONTACT_SUBJECTS } from './Contact'

// Sans DOM (comme components/ui/primitives.test.tsx) : on lit le HTML rendu.
const tag = (html: string, name: string) => html.match(new RegExp(`<${name}\\b[^>]*>`))?.[0] ?? ''

describe('Contact', () => {
  test('formulaire vers POST /api/contact (O10) : aucun mailto:, les quatre sujets de wm.contact_messages, texte requis de 2 000 caractères au plus', () => {
    const html = renderToStaticMarkup(<Contact />)
    expect(tag(html, 'form')).toContain('method="post"')
    expect(html).not.toContain('mailto:')
    expect(tag(html, 'select')).toContain('name="subject"')
    expect([...html.matchAll(/<option value="([a-z]+)"/g)].map((m) => m[1])).toEqual(ContactSubject.options)
    expect(Object.keys(CONTACT_SUBJECTS)).toEqual(ContactSubject.options)
    const area = tag(html, 'textarea')
    expect([area.includes('name="body"'), area.includes('required'), area.includes('maxLength="2000"')]).toEqual([true, true, true])
    expect(tag(html, 'button')).toContain('type="submit"')
    expect(html).toContain('Envoyer')
  })
})
