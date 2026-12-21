import { memo, type ComponentPropsWithoutRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

type MarkdownRendererProps = {
  content: string
  className?: string
}

const proseClasses = [
  'prose prose-invert prose-sm max-w-none',
  // Headings
  'prose-headings:text-slate-100 prose-headings:font-semibold',
  'prose-h3:text-base prose-h3:mt-4 prose-h3:mb-2',
  // Bold text
  'prose-strong:text-white prose-strong:font-semibold',
  // Lists
  'prose-ul:my-2 prose-li:my-1 prose-li:text-slate-300',
  // Inline code (without the backticks typography adds by default)
  'prose-code:text-sky-400 prose-code:bg-slate-800/80 prose-code:px-1.5 prose-code:py-0.5 prose-code:rounded prose-code:before:content-none prose-code:after:content-none',
  // Code blocks
  'prose-pre:bg-slate-950 prose-pre:border prose-pre:border-slate-800 prose-pre:rounded-lg',
  // Links
  'prose-a:text-sky-400 prose-a:no-underline hover:prose-a:underline',
].join(' ')

/**
 * Renders AI-generated Markdown (which arrives token-by-token while
 * streaming) with Tailwind Typography styling for a dark developer UI.
 * Raw HTML in the source is escaped by react-markdown, never executed.
 */
export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  className,
}: MarkdownRendererProps) {
  return (
    <div className={className ? `${proseClasses} ${className}` : proseClasses}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children, ...props }: ComponentPropsWithoutRef<'a'>) => (
            <a href={href} target="_blank" rel="noreferrer noopener" {...props}>
              {children}
            </a>
          ),
          table: ({
            children,
            ...props
          }: ComponentPropsWithoutRef<'table'>) => (
            <div className="overflow-x-auto">
              <table {...props}>{children}</table>
            </div>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
})
