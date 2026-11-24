// Small, safe Markdown renderer: everything is escaped first, then a limited set of constructs is re-introduced.
;(function () {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

  function inline(s) {
    const codes = []
    s = s.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000` })
    s = esc(s)
    s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`)
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`)
    return s
  }

  function render(src) {
    const lines = String(src ?? '').replace(/\r\n/g, '\n').split('\n')
    const out = []
    let i = 0
    while (i < lines.length) {
      const line = lines[i]
      const fence = line.match(/^\s*```(\S*)/)
      if (fence) {
        const buf = []
        i++
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) buf.push(lines[i++])
        i++
        out.push(`<pre class="code"><span class="lang">${esc(fence[1] || '')}</span><code>${esc(buf.join('\n'))}</code></pre>`)
        continue
      }
      const h = line.match(/^(#{1,4})\s+(.*)$/)
      if (h) { out.push(`<h${h[1].length + 2}>${inline(h[2])}</h${h[1].length + 2}>`); i++; continue }
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        const row = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
        const head = row(line)
        i += 2
        const body = []
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) body.push(row(lines[i++]))
        out.push(`<div class="tbl"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)
        continue
      }
      if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
        const ordered = /^\s*\d/.test(line)
        const items = []
        while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
          let item = lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '')
          i++
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) item += ' ' + lines[i++].trim()
          items.push(`<li>${inline(item)}</li>`)
        }
        out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`)
        continue
      }
      if (/^\s*>/.test(line)) {
        const buf = []
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''))
        out.push(`<blockquote>${inline(buf.join(' '))}</blockquote>`)
        continue
      }
      if (!line.trim()) { i++; continue }
      const buf = [line]
      i++
      while (i < lines.length && lines[i].trim() && !/^\s*(```|#{1,4}\s|[-*+]\s|\d+[.)]\s|>|\|)/.test(lines[i])) buf.push(lines[i++])
      out.push(`<p>${buf.map(inline).join('<br>')}</p>`)
    }
    return out.join('')
  }

  window.renderMarkdown = render
  window.escapeHtml = esc
})()
