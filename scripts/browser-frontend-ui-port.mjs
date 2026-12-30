import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.POS_BROWSER_TOOL_PATH);
const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage({viewport:{width:1024,height:768}});
  await page.route('**/*',route=>route.request().url().startsWith('http://127.0.0.1:4178/')?route.continue():route.abort());
  async function mount(mode){
    await page.goto('http://127.0.0.1:4178/tests/browser/index.html');
    await page.evaluate(async mode=>{(await import('/tests/browser/frontend-ui-port.tsx')).mount(mode)},mode);
  }
  await mount('dashboard');
  await page.getByRole('heading',{name:'Executive Dashboard'}).waitFor();
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  await nav.waitFor();
  const favorites=nav.getByText('Favorites',{exact:true});
  await favorites.waitFor();
  assert.ok((await nav.locator('button').first().boundingBox()).height>=44);
  await page.getByRole('heading',{name:'Quick actions'}).waitFor();
  assert.ok((await page.getByRole('heading',{name:'Quick actions'}).locator('..').locator('button').first().boundingBox()).height>=64);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:375,height:760});
  await page.getByRole('button',{name:'Open navigation'}).click();
  await nav.waitFor();
  assert.ok((await nav.locator('button').first().boundingBox()).height>=44);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await mount('purchase');
  await page.getByRole('button',{name:'+ Purchase line',exact:true}).click();
  await page.getByLabel('quantity',{exact:true}).fill('1.5');
  await page.getByLabel('rate inr',{exact:true}).fill('65');
  await page.getByText('Draft total · ₹97.50',{exact:true}).waitFor();
  await page.getByRole('button',{name:'+ Purchase line',exact:true}).click();
  await page.getByText('Draft subtotal (completed amounts only) · ₹97.50',{exact:true}).waitFor();
  assert.ok((await page.getByLabel('quantity',{exact:true}).first().boundingBox()).height>=44);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log('Verified frontend navigation, dashboard and purchase draft at 1024×768 and 375px; no production requests or postings.');
}finally{await browser.close()}
