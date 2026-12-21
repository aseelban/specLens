import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MarkdownRenderer } from './MarkdownRenderer.tsx'

const markdown = [
  '### 🎯 Purpose',
  '',
  'Creates a **payment** for the given `amount`.',
  '',
  '- Required: `amount`',
  '- Optional: `description`',
  '',
  '| Field | Type |',
  '| ----- | ---- |',
  '| amount | integer |',
  '',
  '```bash',
  'curl https://api.example.com/payments',
  '```',
  '',
  '[Docs](https://example.com/docs)',
].join('\n')

describe('MarkdownRenderer', () => {
  it('renders headings, bold, lists, and inline code as HTML', () => {
    const { container } = render(<MarkdownRenderer content={markdown} />)

    expect(screen.getByRole('heading', { name: /Purpose/ })).toBeInTheDocument()
    expect(screen.getByText('payment').tagName).toBe('STRONG')
    expect(screen.getAllByText('amount').length).toBeGreaterThan(0)
    expect(container.querySelector('ul')).not.toBeNull()
    expect(container.querySelector('code')).not.toBeNull()
  })

  it('renders GFM tables and fenced code blocks', () => {
    const { container } = render(<MarkdownRenderer content={markdown} />)

    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getAllByText('amount').length).toBeGreaterThan(1)
    expect(container.querySelector('pre')).not.toBeNull()
    expect(
      screen.getByText(/curl https:\/\/api\.example\.com/),
    ).toBeInTheDocument()
  })

  it('opens links safely in a new tab', () => {
    render(<MarkdownRenderer content={markdown} />)

    const link = screen.getByRole('link', { name: 'Docs' })
    expect(link).toHaveAttribute('href', 'https://example.com/docs')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')).toContain('noreferrer')
  })

  it('applies the prose styling classes', () => {
    const { container } = render(<MarkdownRenderer content="**bold**" />)

    const wrapper = container.firstElementChild
    expect(wrapper?.className).toContain('prose')
    expect(wrapper?.className).toContain('prose-invert')
    expect(wrapper?.className).toContain('prose-headings:text-slate-100')
    expect(wrapper?.className).toContain('prose-code:text-sky-400')
  })

  it('renders partial streaming markdown without crashing', () => {
    const { container } = render(
      <MarkdownRenderer content={'### 🎯 Purpose\n\nPartial **bold tex'} />,
    )

    expect(screen.getByRole('heading', { name: /Purpose/ })).toBeInTheDocument()
    expect(container.textContent).toContain('Partial')
  })
})
