import type { RefineCategory, RefineCategoryReport, RefineScan } from '@shared/types'

export const chapterRules: Pick<RefineCategoryReport, 'id' | 'label' | 'hint'>[] = [
  { id: 'nextHeading', label: '章尾重複的下一章標題', hint: '比對下一章的章號和章名，包含末尾括號附註遭截短的標題。保留目錄標題。' },
  { id: 'number', label: '重複章號', hint: '只比對章首與目錄相同的章號，例如 1029. 或第1029章。' },
  { id: 'heading', label: '重複完整標題', hint: '章首的章號與章名都必須和目錄一致。' },
  { id: 'name', label: '重複章名', hint: '只比對章首獨立一行的章名，保留標點差異。' },
  { id: 'furniture', label: '網站固定文字', hint: '只移除章首或章尾整行符合已知網站提示的文字。' },
  { id: 'ending', label: '章尾結束標記', hint: '只移除章尾獨立成行的（本章完）。' }
]
const noise = /^(?:小說[：:][、，,\s]*|小說相關|熱門推薦|_?女生小說就在你最值得收藏的書客居|如果您發現內容有誤，請您用瀏覽器來訪問[!！]?|[（(]?看完記得收藏書簽方便下次閱讀[!！]?[）)]?|27k即將無法訪問，請記住最新網址)$/u
const norm = (s: string): string => s.normalize('NFKC').trim().replace(/\s+/g, ' ')
// A duplicate heading can be assigned to the preceding chapter by the splitter.
function repeatsNext(text: string, next: string): boolean {
  const title = norm(next)
  if (!/^第[0-9零〇一二三四五六七八九十百千萬两兩]+章\s*\S/.test(title)) return false
  const compact = (s: string): string => s.replace(/\s+/g, '').replace(/,+(?=\d+[kK]\))/g, '')
  if (compact(text) === compact(title)) return true
  // Some catalog labels are clipped partway through a trailing annotation.
  const bracket = title.indexOf('(')
  return text.length >= 18 && title.startsWith(text) && bracket > 0 &&
    bracket <= text.length && title.endsWith(')') && !title.slice(bracket + 1, -1).includes(')')
}

export function chapterMatches(title: string, lines: string[], nextTitle = ''): Map<number, RefineCategory> {
  const matches = new Map<number, RefineCategory>()
  const parts = norm(title).match(/^(?:第(\d+)\s*章|(\d+)[.、])\s*(.*)$/)
  const n = parts?.[1] ?? parts?.[2]
  const name = parts?.[3]
  for (let i = 0; i < lines.length; i++) {
    const text = norm(lines[i]!)
    if (!text) continue
    if (noise.test(text)) matches.set(i, 'furniture')
    else if (n && (text === n + '.' || text === '第' + n + '章')) matches.set(i, 'number')
    else if (n && name && [norm(title), '第'+n+'章 '+name, '第'+n+'章'+name, n+'.'+name, n+'. '+name].includes(text)) matches.set(i, 'heading')
    else if (name && text === name) matches.set(i, 'name')
    else break
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    const text = norm(lines[i]!)
    if (!text) continue
    if (noise.test(text)) matches.set(i, 'furniture')
    else if (nextTitle && repeatsNext(text, nextTitle)) matches.set(i, 'nextHeading')
    else if (text === '(本章完)') matches.set(i, 'ending')
    else break
  }
  return matches
}

export function repeatedLines(bodies: string[]): RefineScan['repeated'] {
  const stats = new Map<string, RefineScan['repeated'][number] & { last: number }>()
  bodies.forEach((body, chapter) => {
    const lines = body.split('\n').map(s => s.trim()).filter(Boolean)
    lines.forEach((text, i) => {
      let row = stats.get(text)
      if (!row) {
        row = { text, count: 0, chapters: 0, edges: 0, last: -1 }
        stats.set(text, row)
      }
      row.count++
      if (row.last !== chapter) { row.chapters++; row.last = chapter }
      if (i < 3 || i >= lines.length - 3) row.edges++
    })
  })
  return [...stats.values()].filter(s => s.chapters >= 2)
    .sort((a,b) => b.chapters - a.chapters || b.edges - a.edges || b.count - a.count)
}
