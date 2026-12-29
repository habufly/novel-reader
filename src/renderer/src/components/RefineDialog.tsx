import { useEffect, useState } from 'react'
import type { Book, RefineCategory, RefineResult, RefineScan } from '@shared/types'

const libraryKey = 'refine.exact.v1'
function savedLines(): string[] {
  try {
    const lines = JSON.parse(localStorage.getItem(libraryKey) ?? '[]')
    if (Array.isArray(lines)) return lines.filter(s => typeof s === 'string' && s.trim())
  } catch { /* empty library */ }
  return []
}

interface Props {
  book: Book
  onClose: () => void
  onApplied: () => void
}

export default function RefineDialog({ book, onClose, onApplied }: Props): React.JSX.Element {
  const [scan, setScan] = useState<RefineScan | null>(null)
  const [picked, setPicked] = useState<Set<RefineCategory>>(new Set())
  const [exact, setExact] = useState(new Set<string>())
  const [library, setLibrary] = useState(savedLines)
  const [custom, setCustom] = useState('')
  const [query, setQuery] = useState('')
  const [visible, setVisible] = useState(30)
  const changeLibrary = (next: string[]): void => {
    const items = [...new Set(next)]
    try {
      localStorage.setItem(libraryKey, JSON.stringify(items))
      setLibrary(items)
      setCustom('')
    } catch { setError('無法儲存個人規則，請檢查可用空間。') }
  }
  const toggleLine = (text: string): void => {
    setExact(prev => {
      const next = new Set(prev)
      if (next.has(text)) next.delete(text)
      else next.add(text)
      return next
    })
  }
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<RefineResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setExact(new Set())
    setResult(null)
    setPicked(new Set())
    setScan(null)
    let active = true
    void window.api.refine
      .scan(book.id)
      .then((s) => {
        if (!active) return
        setScan(s)
        // Matches are suggestions, not consent to delete prose.
        setPicked(new Set())
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
    return () => { active = false }
  }, [book.id])

  const toggle = (id: RefineCategory): void => {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const apply = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      setResult(await window.api.refine.apply(book.id, [...picked], [...exact]))
      onApplied()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setBusy(false)
  }

  const revert = async (): Promise<void> => {
    setBusy(true)
    try {
      await window.api.refine.revert(book.id)
      onApplied()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setBusy(false)
  }

  const rows = scan?.repeated.filter(row => row.text.includes(query.trim())) ?? []
  const total = scan?.categories.reduce((n, c) => (picked.has(c.id) ? n + c.count : n), 0) ?? 0

  return (
    <div className="modal-backdrop" onClick={busy ? undefined : onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal__head">
          <h2 className="modal__title">精校</h2>
          <span className="modal__sub">{book.title}</span>
        </header>

        <div className="refine">
          {error && <p className="import__error">{error}</p>}

          {!scan && !error && <p className="set__note">掃描中…</p>}

          {result ? (
            <div className="refine__done">
              <h3 className="refine__doneTitle">精校完成</h3>
              <p>
                移除 {result.removedLines} 個段落
                {result.strippedFragments > 0 && `、清掉 ${result.strippedFragments} 處行內廣告`}
                {result.strippedWatermarks > 0 && `、清掉 ${result.strippedWatermarks} 處浮水印字`}
                {result.cleanedTitles > 0 && `、整理 ${result.cleanedTitles} 個章節標題`}，
                共 {result.removedChars.toLocaleString()} 字。
              </p>
              <p className="set__note">
                閱讀位置與 {result.remappedBookmarks} 個書籤都已重新對應到新的位置，
                若原句已移除，位置會移到刪除處附近。原始內容已備份，隨時可以還原。
              </p>
            </div>
          ) : (
            scan && (
              <>
                <p className="set__note">
                  以下皆為可能誤判的清理建議，預設不套用。整段移除與浮水印推測可能影響正文，
                  樣本不代表全部命中內容；請確定後再選擇。原始 TXT 不會被修改。
                </p>

                <details className="refine__panel" open>
                  <summary>跨章節重複文字 · {scan.repeated.length} 種</summary>
                  <p className="set__note">只刪除你勾選的完整行，涵蓋全書所有相同內容，忽略行首尾空白。章首尾統計各取前三行與末三行。整章都命中時保留最後一段。</p>
                  <input type="search" placeholder="搜尋重複文字" aria-label="搜尋重複文字" value={query}
                    onChange={e => { setQuery(e.target.value); setVisible(30) }} />
                  <div className="refine__scroll">
                    {rows.slice(0, visible).map(row => <label key={row.text}>
                      <input type="checkbox" checked={exact.has(row.text)} disabled={busy} onChange={() => toggleLine(row.text)} />
                      <span>{row.text}<small>{row.chapters} 章 · 共 {row.count} 次 · 章首尾 {row.edges} 次</small></span>
                    </label>)}
                    {!rows.length && <p className="set__note">沒有符合的重複文字</p>}
                    {rows.length > visible && <button className="btn" onClick={() => setVisible(visible + 50)}>顯示更多（剩 {rows.length - visible} 種）</button>}
                  </div>
                </details>
                <details className="refine__panel">
                  <summary>個人規則庫 · {library.length} 條</summary>
                  <p className="set__note">每行一條，儲存後仍須勾選才會移除。相同文字在兩份清單中同步勾選。</p>
                  <textarea aria-label="新增完整字句" rows={3} value={custom} onChange={e => setCustom(e.target.value)} />
                  <button className="btn" disabled={busy || !custom.trim()} onClick={() => changeLibrary([...library, ...custom.split(/\r?\n/).map(s => s.trim()).filter(Boolean)])}>加入規則庫</button>
                  <div className="refine__scroll">{library.map(text => <div key={text} className="refine__saved">
                    <label><input type="checkbox" disabled={busy} checked={exact.has(text)} onChange={() => toggleLine(text)} />{text}</label>
                    <button className="btn" disabled={busy} onClick={() => {
                      changeLibrary(library.filter(s => s !== text))
                      if (exact.has(text)) toggleLine(text)
                    }}>移出規則庫</button>
                  </div>)}</div>
                </details>
                {exact.size > 0 && <div className="refine__panel">
                  <strong>將整行移除 · {exact.size} 種文字</strong>
                  <div className="refine__scroll">{[...exact].map(text => <label key={text}>
                    <input type="checkbox" checked disabled={busy} onChange={() => toggleLine(text)} />{text}
                  </label>)}</div>
                  <button className="btn" disabled={busy} onClick={() => changeLibrary([...library, ...exact])}>將勾選項存入規則庫</button>
                  <button className="btn" disabled={busy} onClick={() => setExact(new Set())}>取消所有字句勾選</button>
                </div>}
                <h3>章節與網站清理</h3>
                <p className="set__note">下方分類獨立套用，可能與重複文字清單重疊。只想刪除指定字句時，請保持分類未勾選。</p>
                <ul className="refine__list">
                  {scan.categories.map((c) => (
                    <li key={c.id} className={`refine__item ${c.count === 0 ? 'is-empty' : ''}`}>
                      {c.id === 'authorNote' && <h3>其他精校規則</h3>}
                      <label className="refine__head">
                        <input
                          type="checkbox"
                          checked={picked.has(c.id)}
                          disabled={c.count === 0 || busy}
                          onChange={() => toggle(c.id)}
                        />
                        <span className="refine__label">{c.label}</span>
                        <span className="refine__count">
                          {c.count === 0 ? '沒有命中' : `${c.count} 處`}
                        </span>
                        <span className="refine__mode">
                          {c.mode === 'line'
                            ? '整段移除'
                            : c.mode === 'title'
                              ? '只清標題附註'
                              : c.mode === 'char'
                                ? '只拿掉行尾那個字'
                                : '只移除行內片段'}
                        </span>
                      </label>
                      <p className="refine__hint">{c.hint}</p>
                      {c.samples.length > 0 && (
                        <ul className="refine__samples">
                          {c.samples.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )
          )}
        </div>

        <footer className="modal__foot">
          {scan?.refined && !result && (
            <button className="btn" onClick={() => void revert()} disabled={busy}>
              還原成精校前
            </button>
          )}
          <div className="statusbar__spacer" />
          <button className="btn" onClick={onClose} disabled={busy}>
            {result ? '關閉' : '取消'}
          </button>
          {!result && (
            <button
              className="btn btn--primary"
              onClick={() => void apply()}
              disabled={busy || (!total && !exact.size)}
            >
              {busy ? '套用中…' : `套用（${picked.size} 類 · ${exact.size} 條）`}
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}
