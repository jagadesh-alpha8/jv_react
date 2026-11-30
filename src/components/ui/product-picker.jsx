import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Plus, Search, Clock } from 'lucide-react'
import { cn } from '../../lib/cn'

const RECENT_KEY = 'recentProducts'
const RECENT_MAX = 8
const LIST_MAX = 200
const PANEL_W = 380
const PANEL_MAX_H = 320

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim()

function readRecent() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').map(String) } catch { return [] }
}
function pushRecent(id) {
  const list = [String(id), ...readRecent().filter((x) => x !== String(id))].slice(0, RECENT_MAX)
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)) } catch { /* private mode */ }
}

/** Products matching every typed word (in name, HSN code or description), best matches first. */
export function searchProducts(products, query) {
  const q = norm(query)
  if (!q) return products
  const words = q.split(' ')
  const scored = []
  for (const p of products) {
    const name = norm(p.name)
    const hay = `${name} ${norm(p.hsn_sac_code)} ${norm(p.description)}`
    if (!words.every((w) => hay.includes(w))) continue
    let rank = 3                                        // matched via HSN / description
    if (name.startsWith(q)) rank = 0                    // "foot" -> "Footrest ..."
    else if (name.includes(q)) rank = 1                 // whole phrase inside the name
    else if (words.every((w) => name.includes(w))) rank = 2
    scored.push([rank, p])
  }
  scored.sort((a, b) => a[0] - b[0] || String(a[1].name).localeCompare(String(b[1].name)))
  return scored.map((s) => s[1])
}

/** Wrap each typed word found in `text` in a highlight. */
function Highlight({ text, words }) {
  const src = String(text || '')
  if (!words.length) return src
  const lower = src.toLowerCase()
  const marks = new Array(src.length).fill(false)
  for (const w of words) {
    let i = lower.indexOf(w)
    while (w && i !== -1) {
      for (let k = i; k < i + w.length; k++) marks[k] = true
      i = lower.indexOf(w, i + w.length)
    }
  }
  const out = []
  let start = 0
  for (let i = 1; i <= src.length; i++) {
    if (i === src.length || marks[i] !== marks[start]) {
      const part = src.slice(start, i)
      out.push(marks[start]
        ? <mark key={start} className="rounded-sm bg-violet-500/30 px-0.5 text-foreground">{part}</mark>
        : <span key={start}>{part}</span>)
      start = i
    }
  }
  return out
}

/**
 * A product dropdown with a search box inside.
 * Type any word ("footrest", "activa 6g", an HSN code) to list every product containing it.
 *
 * Props:
 *  - products, value (product id or ''), onChange(id)
 *  - onAddNew(typedText): "+ Add new product" (opens the quick-add form)
 *  - detail(p): optional extra text shown under each product (price, GST...)
 */
export function ProductPicker({ products, value, onChange, onAddNew, detail, placeholder = '— select —', className, ariaLabel = 'Product' }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState(null)
  const triggerRef = useRef(null)
  const panelRef = useRef(null)
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const [host, setHost] = useState(null)

  const selected = products.find((p) => String(p.id) === String(value))
  const words = useMemo(() => norm(query).split(' ').filter(Boolean), [query])

  const results = useMemo(() => {
    if (query.trim()) return searchProducts(products, query)
    // Empty search: recently used first, then everything A-Z.
    const byId = new Map(products.map((p) => [String(p.id), p]))
    const recent = readRecent().map((id) => byId.get(id)).filter(Boolean)
    const rest = [...products].sort((a, b) => String(a.name).localeCompare(String(b.name)))
    return [...recent.map((p) => ({ ...p, _recent: true })), ...rest.filter((p) => !recent.includes(p))]
  }, [products, query, open]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = results.slice(0, LIST_MAX)
  const showAdd = Boolean(onAddNew)
  // Row indexes: products first, then the "add new" row.
  const rowCount = shown.length + (showAdd ? 1 : 0)

  // Inside a pop-up window the list must live in that window (else a click on it
  // counts as "outside" and closes the window); elsewhere it goes on the page body.
  const place = useCallback(() => {
    const t = triggerRef.current
    if (!t) return
    const r = t.getBoundingClientRect()
    const dialog = t.closest('[role="dialog"]')
    const width = Math.max(r.width, Math.min(PANEL_W, window.innerWidth - 16))
    let left = Math.min(r.left, window.innerWidth - width - 8)
    left = Math.max(8, left)
    const below = window.innerHeight - r.bottom
    const up = below < 260 && r.top > below
    const maxH = Math.min(PANEL_MAX_H, (up ? r.top : below) - 12)
    let top = up ? r.top - 4 : r.bottom + 4
    if (dialog) {
      const d = dialog.getBoundingClientRect()
      left -= d.left + dialog.clientLeft
      top -= d.top + dialog.clientTop
    }
    setHost(dialog || document.body)
    setPos({ left, top, width, maxH: Math.max(160, maxH), up, fixed: !dialog })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    place()
    const onMove = () => place()
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => {
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [open, place])

  useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      if (panelRef.current?.contains(e.target) || triggerRef.current?.contains(e.target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
    }
  }, [open])

  useEffect(() => { if (open) requestAnimationFrame(() => inputRef.current?.focus()) }, [open, pos?.fixed])
  useEffect(() => { setActive(0) }, [query])
  useEffect(() => {
    listRef.current?.querySelector(`[data-row="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const openPanel = () => { setQuery(''); setActive(0); setOpen(true) }
  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) requestAnimationFrame(() => triggerRef.current?.focus())
  }
  // Move focus off the search box before it disappears: if a focused element is
  // removed, the surrounding pop-up window grabs focus, and the form couldn't then
  // move the cursor on to the quantity box.
  const pick = (p) => {
    pushRecent(p.id)
    triggerRef.current?.focus()
    setOpen(false)
    onChange(p.id)
  }
  const addNew = () => {
    triggerRef.current?.focus()
    setOpen(false)
    onAddNew?.(query.trim())
  }
  const choose = (i) => {
    if (i < shown.length) pick(shown[i])
    else if (showAdd) addNew()
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, rowCount - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
    else if (e.key === 'PageDown') { e.preventDefault(); setActive((a) => Math.min(a + 8, rowCount - 1)) }
    else if (e.key === 'PageUp') { e.preventDefault(); setActive((a) => Math.max(a - 8, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (rowCount) choose(active) }
    else if (e.key === 'Escape') { e.preventDefault(); close() }
    else if (e.key === 'Tab') { close(false) }
  }

  const firstOther = shown.findIndex((p) => !p._recent)

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        title={selected?.name || undefined}
        onClick={() => (open ? close() : openPanel())}
        onKeyDown={(e) => {
          if (open) return
          if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPanel() }
          else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            // Start typing straight away: the first letter goes into the search box.
            e.preventDefault(); setQuery(e.key); setActive(0); setOpen(true)
          }
        }}
        className={cn(
          'relative flex h-9 w-full items-center rounded-lg border border-foreground/10 bg-background/60 px-3 pr-8 text-left text-sm backdrop-blur',
          'transition-all duration-200 hover:border-foreground/20',
          'focus-visible:outline-none focus-visible:border-violet-400/60 focus-visible:ring-4 focus-visible:ring-violet-500/15',
          open && 'border-violet-400/60',
          className,
        )}
      >
        <span className={cn('truncate', !selected && 'text-muted-foreground')}>{selected ? selected.name : placeholder}</span>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      </button>

      {open && pos && host && createPortal(
        <div
          ref={panelRef}
          data-picker-panel
          style={{
            position: pos.fixed ? 'fixed' : 'absolute',
            left: pos.left,
            top: pos.top,
            width: pos.width,
            transform: pos.up ? 'translateY(-100%)' : undefined,
          }}
          className="z-[60] flex flex-col overflow-hidden rounded-xl border border-foreground/15 bg-[#0d1120] shadow-[0_20px_50px_-12px_rgb(0_0_0/0.7)]"
        >
          <div className="flex items-center gap-2 border-b border-foreground/10 px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              // Focus the moment it appears, so fast typing isn't lost.
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Search product, e.g. footrest"
              aria-label="Search products"
              aria-controls="product-picker-list"
              autoComplete="off"
              spellCheck={false}
              className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            {query && <span className="shrink-0 text-[11px] text-muted-foreground">{results.length} found</span>}
          </div>

          <div ref={listRef} id="product-picker-list" role="listbox" style={{ maxHeight: pos.maxH }} className="overflow-y-auto overscroll-contain py-1">
            {shown.length === 0 && (
              <div className="px-3 py-3 text-sm text-muted-foreground">No product contains “{query.trim()}”.</div>
            )}
            {shown.map((p, i) => (
              <div key={`${p._recent ? 'r' : 'a'}-${p.id}`}>
                {!query && i === 0 && p._recent && (
                  <div className="flex items-center gap-1.5 px-3 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                    <Clock className="h-3 w-3" /> Recently used
                  </div>
                )}
                {!query && i === firstOther && firstOther > 0 && (
                  <div className="mt-1 border-t border-foreground/10 px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">All products</div>
                )}
                <div
                  data-row={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(p)}
                  className={cn(
                    'cursor-pointer px-3 py-2 text-sm',
                    i === active ? 'bg-violet-500/20' : 'hover:bg-foreground/5',
                    String(p.id) === String(value) && 'font-semibold',
                  )}
                >
                  <div className="truncate"><Highlight text={p.name} words={words} /></div>
                  {detail && <div className="truncate text-[11px] text-muted-foreground">{detail(p)}</div>}
                </div>
              </div>
            ))}
            {results.length > LIST_MAX && (
              <div className="px-3 py-2 text-[11px] text-muted-foreground">Showing first {LIST_MAX} of {results.length}. Type more to narrow down.</div>
            )}
          </div>

          {showAdd && (
            <div
              data-row={shown.length}
              role="option"
              aria-selected={active === shown.length}
              onMouseEnter={() => setActive(shown.length)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={addNew}
              className={cn(
                'flex cursor-pointer items-center gap-2 border-t border-foreground/10 px-3 py-2.5 text-sm text-violet-300',
                active === shown.length ? 'bg-violet-500/20' : 'hover:bg-foreground/5',
              )}
            >
              <Plus className="h-4 w-4" />
              <span className="truncate">{query.trim() ? <>Add new product: <b>{query.trim()}</b></> : 'Add new product…'}</span>
            </div>
          )}
        </div>,
        host,
      )}
    </>
  )
}
