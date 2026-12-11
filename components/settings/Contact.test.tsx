import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'
import { Contact } from './Contact'

// Sans DOM (comme components/ui/primitives.test.tsx) : on lit le HTML rendu.
const tag = (html: string, name: string) => html.match(new RegExp(`<${name}\\b[^>]*>`))?.[0] ?? ''

describe('Contact', () => {
  test('adresse de l\'éditeur : formulaire GET vers mailto: (le navigateur compose subject et body), quatre sujets, « Envoyer »', () => {
    const html = renderToStaticMarkup(<Contact to="equipe@example.org" />)
    const form = tag(html, 'form')
    expect(form).toContain('action="mailto:equipe@example.org"')
    expect(form).toContain('method="get"')
    expect(tag(html, 'select')).toContain('name="subject"')
    expect(html.match(/<option\b/g)).toHaveLength(4)
    expect(tag(html, 'textarea')).toContain('name="body"')
    expect(tag(html, 'button')).toContain('type="submit"')
    expect(html).toContain('Envoyer')
  })

  test('sans adresse (« à compléter » des pages légales, lib/legal.ts) : le texte seul, aucun formulaire ni lien mailto', () => {
    const html = renderToStaticMarkup(<Contact to="à compléter" />)
    expect(html).not.toContain('<form')
    expect(html).not.toContain('mailto:')
    expect(html).toContain('à compléter')
  })
})
