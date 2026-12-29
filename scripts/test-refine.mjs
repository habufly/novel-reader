import { build } from 'esbuild'
import { createRequire } from 'node:module'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'refine-check-'))
try {
  const output = path.join(root, 'check.cjs')
  await build({ entryPoints: ['src/main/refine/refine.ts'], outfile: output, platform: 'node', bundle: true, plugins: [{
    name:'isolated-library', setup(b) {
      b.onResolve({filter:/^electron$/},()=>({path:'electron',namespace:'mock'}))
      b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const app={getPath:()=>'+JSON.stringify(root)+'}'}))
    }
  }] })
  const { scanBook, refineBook, revertRefine } = createRequire(import.meta.url)(output)
  const dir = path.join(root,'books','test')
  await fs.mkdir(dir,{recursive:true})
  const file = n => path.join(dir,n)
  const put = (n,j) => fs.writeFile(file(n),JSON.stringify(j))
  const titles = ['第1029章 錦繡美容院（31）','第1030章 另一章','第1031章 通知']
  const bodies = ['1029.\n1029.\n小說：、、、、\n第1029章\n錦繡美容院（31）\n移除這行\n「什麼？」\n正文起點\n1029.\n小說相關\n保留移除這行\n（本章完）\n第1030章 另一章','第1030章 另一章\n移除這行\n「什麼？」\n正文\n小說相關\n_女生小說就在你最值得收藏的書客居','移除這行']
  const raw = bodies.join('\n')+'\n'
  const text = () => fs.readFile(file('content.txt'),'utf8')
  let pos = 0
  await put('index.json',{chapters:bodies.map((s,id)=>{
    const byteStart=pos
    pos+=Buffer.byteLength(s)+1
    return {id,title:titles[id],byteStart,byteEnd:pos-1,charCount:s.length}
  })})
  await fs.writeFile(file('content.txt'),raw)
  const current={chapterId:0,charOffset:raw.indexOf('正文起點')}
  const progress={current,bookmarks:[current],history:[current]}
  await put('progress.json',progress)
  const scan = await scanBook('test')
  assert.equal(scan.repeated.find(x=>x.text==='移除這行').chapters,3)
  assert.equal(scan.repeated.find(x=>x.text==='「什麼？」').count,2)
  assert.equal(scan.repeated.some(x=>x.text==='1029.'),false)
  await refineBook('test',[])
  assert.equal(await text(),raw)
  assert.equal(scan.categories.find(x=>x.id==='nextHeading').count,1)
  await refineBook('test',['nextHeading','number','heading','name','furniture','ending'])
  assert.equal(await text(),'移除這行\n「什麼？」\n正文起點\n1029.\n小說相關\n保留移除這行\n移除這行\n「什麼？」\n正文\n移除這行\n')
  await refineBook('test',[],['移除這行'])
  assert.equal(await text(),'「什麼？」\n正文起點\n1029.\n小說相關\n保留移除這行\n「什麼？」\n正文\n移除這行\n')
  const read = async () => JSON.parse(await fs.readFile(file('progress.json'),'utf8'))
  assert.equal((await read()).bookmarks[0].charOffset,(await text()).indexOf('正文起點'))
  assert.equal(await revertRefine('test'),true)
  assert.equal(await text(),raw)
  assert.deepEqual((await read()).bookmarks,[current])
  assert.deepEqual((await read()).history,[current])
  console.log('PASS chapter boundaries, explicit selection, dialogue, empty chapter protection, bookmarks and multi-step restore')
} finally {
  await fs.rm(root,{recursive:true,force:true})
}
