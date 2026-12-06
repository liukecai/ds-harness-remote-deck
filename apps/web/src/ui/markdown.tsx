import { Fragment, type ReactNode } from 'react'

/**
 * A deliberately small Markdown renderer for transcript messages: fenced code,
 * inline code, bold, italic, links and simple lists. It builds React nodes only
 * (never HTML strings) so Host output cannot inject markup.
 */
export function Markdown({ text }: { text: string }) {
  const blocks = splitFences(text)
  return (
    <div className="md">
      {blocks.map((block, index) => block.kind === 'code'
        ? (
            <pre key={index} className="md__code">
              {block.language !== undefined && <span className="md__code-lang">{block.language}</span>}
              <code>{block.text}</code>
            </pre>
          )
        : <Paragraphs key={index} text={block.text} />)}
    </div>
  )
}

type Block = { kind: 'text'; text: string } | { kind: 'code'; text: string; language?: string }

function splitFences(text: string): Block[] {
  const blocks: Block[] = []
  const pattern = /```([A-Za-z0-9+#._-]*)\n?([\s\S]*?)```/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) blocks.push({ kind: 'text', text: text.slice(last, match.index) })
    blocks.push({ kind: 'code', text: match[2] ?? '', ...(match[1] === '' ? {} : { language: match[1] }) })
    last = match.index + match[0].length
  }
  if (last < text.length) blocks.push({ kind: 'text', text: text.slice(last) })
  return blocks.length === 0 ? [{ kind: 'text', text }] : blocks
}

function Paragraphs({ text }: { text: string }) {
  const lines = text.split('\n')
  const nodes: ReactNode[] = []
  let list: string[] = []
  let ordered = false
  const flush = () => {
    if (list.length === 0) return
    const items = list.map((item, index) => <li key={index}>{renderInline(item)}</li>)
    nodes.push(ordered ? <ol key={`l-${nodes.length}`}>{items}</ol> : <ul key={`l-${nodes.length}`}>{items}</ul>)
    list = []
  }
  for (const line of lines) {
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (bullet !== null) {
      if (list.length > 0 && ordered) flush()
      ordered = false
      list.push(bullet[1]!)
      continue
    }
    if (numbered !== null) {
      if (list.length > 0 && !ordered) flush()
      ordered = true
      list.push(numbered[1]!)
      continue
    }
    flush()
    if (/^\s*#{1,6}\s+/.test(line)) {
      nodes.push(<div key={`h-${nodes.length}`} className="md__h">{renderInline(line.replace(/^\s*#{1,6}\s+/, ''))}</div>)
      continue
    }
    if (line.trim() === '') continue
    if (/^\s*>\s?/.test(line)) {
      nodes.push(<blockquote key={`q-${nodes.length}`}>{renderInline(line.replace(/^\s*>\s?/, ''))}</blockquote>)
      continue
    }
    nodes.push(<p key={`p-${nodes.length}`}>{renderInline(line)}</p>)
  }
  flush()
  return <>{nodes}</>
}

function renderInline(text: string): ReactNode[] {
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\[[^\]]+\]\((https?:\/\/[^)\s]+)\))|(https?:\/\/[^\s<]+)/g
  const nodes: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  let key = 0
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    if (match[1] !== undefined) nodes.push(<code key={key++} className="md__inline">{match[1].slice(1, -1)}</code>)
    else if (match[2] !== undefined) nodes.push(<strong key={key++}>{match[2].slice(2, -2)}</strong>)
    else if (match[3] !== undefined) nodes.push(<em key={key++}>{match[3].slice(1, -1)}</em>)
    else if (match[4] !== undefined && match[5] !== undefined) {
      nodes.push(<a key={key++} href={match[5]} target="_blank" rel="noreferrer noopener">{match[4].slice(1, match[4].indexOf(']'))}</a>)
    } else if (match[6] !== undefined) {
      nodes.push(<a key={key++} href={match[6]} target="_blank" rel="noreferrer noopener">{match[6]}</a>)
    }
    last = match.index + match[0].length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes.map((node, index) => <Fragment key={index}>{node}</Fragment>)
}
