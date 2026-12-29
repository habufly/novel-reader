import { app, dialog, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { access, writeFile } from 'node:fs/promises'
import { ScraperEngine } from 'novel-scraper-core'
import type { CrawlOptions, CrawlStatus, SiteProfile } from 'novel-scraper-core'
import { importBook } from '../import/importBook'
import { BrowserPageLoader } from '../scraper/browserLoader'

export function registerScraperIpc(): () => Promise<unknown> | undefined {
  const browser = new BrowserPageLoader()
  const downloads = join(app.getPath('userData'), 'downloads')
  const engine = new ScraperEngine(downloads, {
    browserLoader: (url, context) => browser.load(url, context)
  })
  let controller: AbortController | undefined
  let pending: Promise<unknown> | undefined
  function finish(): void {
    pending = undefined
    controller = undefined
    browser.dispose()
  }
  const optionsFor = (value: CrawlOptions): CrawlOptions => ({
    mode: value.mode, url: value.url, profileId: value.profileId, cleaning: value.cleaning,
    exactLines: value.exactLines, limit: value.limit,
    intervalSeconds: value.intervalSeconds, batchSize: value.batchSize,
    restSeconds: value.restSeconds, autoResume: value.autoResume
  })
  const outputFor = async (id: string, version: 'raw' | 'cleaned'): Promise<string> => {
    if (!['raw', 'cleaned'].includes(version)) throw new Error('未知版本')
    const job = (await engine.jobs()).find(j => j.id === id)
    const target = version === 'raw' ? job?.rawOutput : job?.cleanedOutput
    if (!target) throw new Error('此版本尚未輸出')
    if (job?.state !== 'complete') throw new Error('請先完成全書下載，再匯入或開啟成品')
    return target
  }
  ipcMain.handle('scraper:limitedSites', () => engine.limitedSites())
  ipcMain.handle('scraper:resetTrigger', (_e, id: string) => engine.resetTrigger(id))
  ipcMain.handle('scraper:profiles', () => engine.profiles())
  ipcMain.handle('scraper:saveProfile', (_e, profile: SiteProfile) => {
    if (pending) throw new Error('下載期間不可修改網站設定')
    return engine.saveProfile(profile)
  })
  ipcMain.handle('scraper:jobs', () => engine.jobs())
  ipcMain.handle('scraper:exportPartial', async (_e, id: string) => {
    const job = (await engine.jobs()).find(j => j.id === id)
    if (!job) throw new Error('找不到下載任務')
    const result = await dialog.showSaveDialog({
      title: '匯出已下載的原文',
      defaultPath: (job.title || '小說').replace(/[<>:"/\\|?*]/g, '_') + '.partial.txt',
      filters: [{ name: '純文字', extensions: ['txt'] }]
    })
    if (result.canceled || !result.filePath) return 0
    const snapshot = await engine.snapshot(id)
    await writeFile(result.filePath, snapshot.text, 'utf8')
    return snapshot.count
  })
  ipcMain.handle('scraper:openLog', async (_e, id: string) => {
    if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) throw new Error('下載任務 ID 無效')
    const file = join(downloads, 'jobs', id, 'download.jsonl')
    try { await access(file) } catch { throw new Error('此任務還沒有下載紀錄。新版開始下載後才會記錄。') }
    const error = await shell.openPath(file)
    if (error) shell.showItemInFolder(file)
  })
  ipcMain.handle('scraper:preview', async (_e, value: CrawlOptions) => {
    if (pending) throw new Error('請先暫停下載再預覽')
    const abort = new AbortController()
    controller = abort
    pending = engine.preview(optionsFor(value), { signal: abort.signal }).finally(finish)
    return pending
  })
  ipcMain.handle('scraper:start', (e, value: CrawlOptions) => {
    if (pending) throw new Error('已有任務執行中')
    const abort = new AbortController()
    controller = abort
    const send = (state: CrawlStatus): void => {
      if (!e.sender.isDestroyed()) e.sender.send('scraper:progress', state)
    }
    pending = engine.run(optionsFor(value), { signal: abort.signal, onProgress: send })
      .catch(error => {
        if (!e.sender.isDestroyed()) e.sender.send('scraper:error', error instanceof Error ? error.message : String(error))
      }).finally(finish)
  })
  ipcMain.handle('scraper:pause', () => controller?.abort())
  ipcMain.handle('scraper:recover', (_e, id: string) => engine.recover(id))
  ipcMain.handle('scraper:reveal', async (_e, id: string, version: 'raw' | 'cleaned') => shell.showItemInFolder(await outputFor(id, version)))
  ipcMain.handle('scraper:import', async (e, id: string, version: 'raw' | 'cleaned') => {
    const target = await outputFor(id, version)
    return importBook(target, 'utf-8', p => {
      if (!e.sender.isDestroyed()) e.sender.send('library:importProgress', p)
    })
  })
  return () => {
    controller?.abort()
    browser.dispose()
    return pending
  }
}
