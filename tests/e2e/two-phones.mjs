// End-to-end test: two Android-sized phones (Charlène and Bjorn) against the local stack.
// Run: node tests/e2e/two-phones.mjs  (needs tests/local stack + `vite preview` on :4173)
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const APP = process.env.APP_URL || 'http://localhost:4173/'
const SHOTS = process.env.SHOTS || '/tmp/shots'
fs.mkdirSync(SHOTS, { recursive: true })

const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
})
const device = {
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
}
const ctxA = await browser.newContext(device)
const ctxB = await browser.newContext(device)
const A = await ctxA.newPage()
const B = await ctxB.newPage()
for (const [n, p] of [['A', A], ['B', B]]) {
  p.on('pageerror', (e) => console.log(`[${n} pageerror]`, e.message))
  p.on('console', (m) => m.type() === 'error' && !/websocket|realtime|Failed to load resource|ERR_INTERNET/i.test(m.text()) && console.log(`[${n} console]`, m.text()))
}

let step = 0
const log = (s) => console.log(`✓ ${++step}. ${s}`)
const shot = (p, name) => p.screenshot({ path: `${SHOTS}/${name}.png` })
const todoCount = async (p) => Number((await p.getByTestId('todo-heading').innerText()).match(/\((\d+)\)/)[1])
const row = (p, name) => p.locator(`li[data-task="${name}"]`).first()
const complete = async (p, name) => {
  await row(p, name).getByRole('checkbox').click()
  await p.waitForTimeout(900)
}
// Simulates switching back to the app (which syncs). Closes the activity popup if it appears.
const syncNow = async (p) => {
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await p.waitForTimeout(800)
  const pop = p.getByRole('dialog', { name: 'Activity' })
  if (await pop.count()) await pop.getByRole('button', { name: 'Close' }).click()
}
const expand = (p, name) => row(p, name).locator('button[aria-expanded]').click()

// 1. Charlène creates the household
await A.goto(APP)
await A.getByRole('button', { name: 'Create a household' }).click()
await A.getByPlaceholder('Charlène').fill('Charlène')
await A.getByPlaceholder('Bjorn').fill('Bjorn')
await A.getByRole('button', { name: 'Create household' }).click()
await A.getByTestId('todo-heading').waitFor()
assert.equal(await todoCount(A), 19)
assert.match(await A.locator('text=9 tasks need an interval').innerText(), /9 tasks/)
await shot(A, '01-home-charlene')
log('Charlène created the household: 19 tasks to do, 9 need an interval')

// 2. Invite code
await A.getByRole('button', { name: 'Settings' }).click()
const code = await A.locator('[data-invite-code]').getAttribute('data-invite-code')
assert.equal(code.length, 10)
await shot(A, '02-settings')
await A.getByRole('button', { name: 'Close' }).click()
log(`Invite code shown (${code.length} characters)`)

// 3. Bjorn joins via link
await B.goto(`${APP}#join=${code}`)
await B.getByRole('button', { name: 'Join household' }).click()
await B.getByRole('button', { name: 'Bjorn' }).click()
await B.getByTestId('todo-heading').waitFor()
assert.equal(await todoCount(B), 19)
log('Bjorn joined with the invite link and sees the same 19 tasks')

// 4. Charlène completes the oven
await complete(A, 'Clean oven')
assert.equal(await todoCount(A), 18)
await A.waitForTimeout(500)
log('Charlène completed "Clean oven" with one tap')

// 5. Bjorn opens the app: sees the change and the activity popup once
await B.reload()
await B.getByTestId('todo-heading').waitFor()
await B.getByRole('dialog', { name: 'Activity' }).waitFor()
const popup = await B.getByRole('dialog', { name: 'Activity' }).innerText()
assert.match(popup, /Charlène completed 1 task/i)
assert.match(popup, /Clean oven/)
await shot(B, '03-activity-popup')
await B.getByRole('dialog', { name: 'Activity' }).getByRole('button', { name: 'Close' }).click()
assert.equal(await todoCount(B), 18)
await B.waitForTimeout(800)
await B.reload()
await B.getByTestId('todo-heading').waitFor()
await B.waitForTimeout(1200)
assert.equal(await B.getByRole('dialog', { name: 'Activity' }).count(), 0)
log('Bjorn saw "Charlène completed 1 task" once; not again after reopening')

// 6. Bjorn prioritizes the oven (now upcoming, due in 30 days)
const upcomingOven = B.getByTestId('upcoming-list').locator('li[data-task="Clean oven"]')
assert.match(await upcomingOven.innerText(), /Due in 4 weeks/)
await upcomingOven.locator('button[aria-expanded]').click()
await upcomingOven.getByRole('button', { name: 'Prioritize' }).click()
await B.waitForTimeout(300)
const firstTodo = B.getByTestId('todo-list').locator('li').first()
assert.equal(await firstTodo.getAttribute('data-task'), 'Clean oven')
assert.match(await firstTodo.innerText(), /Prioritized/)
assert.equal(await todoCount(B), 19)
await B.waitForTimeout(700)
await syncNow(A)
assert.equal(await A.getByTestId('todo-list').locator('li').first().getAttribute('data-task'), 'Clean oven')
await shot(A, '04-prioritized')
log('Bjorn prioritized the oven: on top with "Prioritized", also on Charlène\'s phone')

// 7. Completing a prioritized task and undoing restores the priority
await complete(A, 'Clean oven')
assert.notEqual(await A.getByTestId('todo-list').locator('li').first().getAttribute('data-task'), 'Clean oven')
await A.getByRole('button', { name: 'Undo last completion' }).click()
await A.waitForTimeout(300)
const back = A.getByTestId('todo-list').locator('li').first()
assert.equal(await back.getAttribute('data-task'), 'Clean oven')
assert.match(await back.innerText(), /Prioritized/)
log('Undo after completing the prioritized oven brings it back as prioritized')

// 8. Undo restores the due date; nothing left in history
await complete(A, 'Clean toilet')
const before = await todoCount(A)
await A.getByRole('button', { name: 'Undo last completion' }).click()
await A.waitForTimeout(300)
assert.equal(await todoCount(A), before + 1)
assert.match(await row(A, 'Clean toilet').innerText(), /Due today/)
await A.waitForTimeout(800)
await syncNow(B)
await expand(B, 'Clean toilet')
await row(B, 'Clean toilet').getByRole('button', { name: 'History' }).click()
assert.match(await row(B, 'Clean toilet').innerText(), /Not completed yet/)
await expand(B, 'Clean toilet')
log('Undo restored "Clean toilet" (Due today) and left no history entry')

// 9. History shows who completed it
await complete(B, 'Dust desk')
await B.waitForTimeout(700)
await syncNow(A)
const desk = A.getByTestId('upcoming-list').locator('li[data-task="Dust desk"]')
await desk.locator('button[aria-expanded]').click()
await desk.getByRole('button', { name: 'History' }).click()
assert.match(await desk.innerText(), /Bjorn/)
assert.match(await desk.innerText(), /today by Bjorn/)
await shot(A, '05-history')
await desk.locator('button[aria-expanded]').click()
log('History on Charlène\'s phone shows "Dust desk" completed by Bjorn')

// 10. Archive and restore
await expand(A, 'Clean sink')
await row(A, 'Clean sink').getByRole('button', { name: 'Delete' }).click()
await A.waitForTimeout(200)
assert.equal(await A.locator('li[data-task="Clean sink"]').count(), 0)
await A.getByRole('button', { name: 'Archive' }).click()
await A.locator('li[data-archived="Clean sink"]').waitFor()
await shot(A, '06-archive')
await A.locator('li[data-archived="Clean sink"]').getByRole('button', { name: 'Restore' }).click()
await A.getByRole('dialog').getByText('Restore task').waitFor()
await A.getByRole('dialog').getByRole('button', { name: 'Restore' }).click()
await A.waitForTimeout(300)
assert.equal(await A.locator('li[data-task="Clean sink"]').count(), 1)
log('"Clean sink" moved to the archive and was restored after reviewing interval and due date')

// 11. Permanent delete from archive
await expand(A, 'Clean bedside tables').catch(() => undefined)
await A.locator('text=9 tasks need an interval').click()
await expand(A, 'Clean bedside tables')
await row(A, 'Clean bedside tables').getByRole('button', { name: 'Delete' }).click()
await A.getByRole('button', { name: 'Archive' }).click()
await A.locator('li[data-archived="Clean bedside tables"]').getByRole('button', { name: 'Delete permanently' }).click()
await A.getByRole('button', { name: 'Delete permanently' }).last().click()
await A.waitForTimeout(300)
assert.equal(await A.locator('li[data-archived="Clean bedside tables"]').count(), 0)
await A.getByRole('button', { name: 'Close' }).click()
log('A task was permanently deleted from the archive')

// 12. Interval for a TO CONFIRM task
const n0 = await todoCount(A)
await A.getByLabel('Interval for Vacuum stairs').fill('7')
await row(A, 'Vacuum stairs').getByRole('button', { name: 'Set' }).click()
await A.waitForTimeout(300)
assert.equal(await todoCount(A), n0 + 1)
assert.match(await A.locator('text=/7 tasks need an interval/').innerText(), /7 tasks/)
log('Setting 7 days on "Vacuum stairs" moved it to To do')

// 13. Add a task with an automatic icon
await A.getByRole('button', { name: 'Add task' }).click()
await A.getByPlaceholder('e.g. Clean kitchen bin').fill('Clean kitchen bin')
assert.equal(await A.getByRole('button', { name: 'Bin', exact: true }).getAttribute('aria-pressed'), 'true')
await A.getByRole('button', { name: '2 weeks' }).click()
await shot(A, '07-new-task')
await A.getByRole('button', { name: 'Add task' }).last().click()
await A.waitForTimeout(300)
assert.equal(await A.locator('li[data-task="Clean kitchen bin"]').count(), 1)
log('Added "Clean kitchen bin"; the bin icon was suggested automatically')

// 14. Edit interval: completing early resets from the actual date
await expand(A, 'Clean kitchen bin')
await row(A, 'Clean kitchen bin').getByRole('button', { name: 'Edit' }).click()
await A.getByLabel('Interval in days').fill('10')
await A.getByRole('button', { name: 'Save' }).click()
await A.waitForTimeout(300)
await complete(A, 'Clean kitchen bin')
assert.match(await A.getByTestId('upcoming-list').locator('li[data-task="Clean kitchen bin"]').innerText(), /Due in 10 days/)
log('Changed the interval to 10 days; after completing it is due in 10 days')

// 15. Floor filter
await A.locator('header').getByRole('button', { name: 'Second floor' }).click()
const floors = await A.getByTestId('todo-list').locator('li').evaluateAll((els) => els.map((e) => e.getAttribute('data-task')))
assert.ok(floors.length > 0 && floors.every((n) => ['Clean toilet', 'Clean window sills', 'Clean ceramic bathroom wall', 'Clean sink'].includes(n)), floors.join(','))
await shot(A, '08-second-floor')
await A.locator('header').getByRole('button', { name: 'All', exact: true }).click()
log(`Second floor filter shows only second-floor tasks (${floors.length})`)

// 16. Both complete the same task offline
await A.waitForTimeout(800)
await syncNow(B)
await ctxA.setOffline(true)
await ctxB.setOffline(true)
await A.evaluate(() => window.dispatchEvent(new Event('offline')))
await B.evaluate(() => window.dispatchEvent(new Event('offline')))
await complete(A, 'Clean refrigerator')
await complete(B, 'Clean refrigerator')
assert.match(await A.locator('header').innerText(), /offline/)
await shot(A, '09-offline')
await ctxA.setOffline(false)
await ctxB.setOffline(false)
await A.evaluate(() => window.dispatchEvent(new Event('online')))
await A.waitForTimeout(1000)
await B.evaluate(() => window.dispatchEvent(new Event('online')))
await B.waitForTimeout(1000)
// (live updates are not emulated locally, so re-open the app until Bjorn's change has arrived)
for (let i = 0; i < 15 && !(await A.getByText(/1 thing needs a look/).count()); i++) await syncNow(A)
await A.getByText(/1 thing needs a look/).waitFor()
await A.getByText(/1 thing needs a look/).click()
const panel = await A.getByRole('dialog').innerText()
assert.match(panel, /Charlène/)
assert.match(panel, /Bjorn/)
await shot(A, '10-double-completion')
await A.getByRole('button', { name: 'Count once' }).click()
await A.waitForTimeout(800)
await A.getByRole('button', { name: 'Close' }).click()
assert.equal(await A.getByText(/needs a look/).count(), 0)
log('Both completed the fridge offline: both kept, flagged, then "Count once"')

// 17. Offline start: app loads from cache with data
await ctxA.setOffline(true)
await A.reload()
await A.getByTestId('todo-heading').waitFor({ timeout: 10000 })
const offlineCount = await todoCount(A)
await complete(A, 'Clean bathroom mirror')
assert.equal(await todoCount(A), offlineCount - 1)
await ctxA.setOffline(false)
await A.evaluate(() => window.dispatchEvent(new Event('online')))
await A.waitForTimeout(1200)
await B.reload()
await B.getByTestId('todo-heading').waitFor()
await B.waitForTimeout(1000)
assert.equal(await B.locator('li[data-task="Clean bathroom mirror"]').first().evaluate((e) => !!e.closest('[data-testid="upcoming-list"]')), true)
log('Charlène opened the app offline, completed a task, and it reached Bjorn once online')

// 18. PIN
await B.getByRole('dialog', { name: 'Activity' }).getByRole('button', { name: 'Close' }).click().catch(() => undefined)
await B.getByRole('button', { name: 'Settings' }).click()
await B.getByPlaceholder('4–8 digits').fill('2468')
await B.getByRole('button', { name: 'Save PIN' }).click()
await B.getByText('PIN saved').waitFor()
await B.getByRole('button', { name: 'Switch profile' }).click()
await B.getByRole('button', { name: 'Bjorn' }).click()
await B.getByLabel('PIN for Bjorn').fill('1111')
await B.getByRole('button', { name: 'Continue' }).click()
await B.getByText('Wrong PIN.').waitFor()
await B.getByLabel('PIN for Bjorn').fill('2468')
await B.getByRole('button', { name: 'Continue' }).click()
await B.getByTestId('todo-heading').waitFor()
log('PIN for Bjorn: wrong PIN refused, right PIN accepted')

await shot(B, '11-home-bjorn')
await browser.close()
console.log(`\nAll ${step} end-to-end checks passed. Screenshots in ${SHOTS}`)
