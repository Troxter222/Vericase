// Run from the root after starting the application.
import { chromium } from '../frontend/node_modules/@playwright/test/index.mjs'
import { mkdir } from 'node:fs/promises'
const root = new URL('../', import.meta.url)
const browser = await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try {
  const base = process.env.SENTINEL_TEST_URL || 'http://127.0.0.1:8010'
  const page = await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'})
  await page.request.post(base+'/api/control',{data:{reset:true,paused:true}})
  await page.goto(base+'/factory')
  await page.getByRole('button',{name:'MX-02',exact:true}).waitFor()
  await page.getByRole('button',{name:'Подписи',exact:true}).click()
  await page.addStyleTag({content:'.scene-controls,.scene-hint{visibility:hidden}'})
  await page.waitForTimeout(700)
  const directory = new URL('presentation/assets/',root)
  await mkdir(directory,{recursive:true})
  await page.locator('.scene').screenshot({path:new URL('factory.png',directory).pathname})
  await page.request.post(base+'/api/control',{data:{paused:false}})
} finally { await browser.close() }
