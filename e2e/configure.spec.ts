import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// The whole flow against the simulated node: connect, answer, write, connect
// again and find nothing left to change.

const connect = async (page: Page) => {
  await page.getByRole('button', { name: 'Use a simulated node' }).click()
  await expect(page.getByRole('heading', { name: 'Vettakollen Nord' })).toBeVisible()
}
const pick = (page: Page, answer: RegExp) => page.locator('.options').getByRole('button', { name: answer }).click()
const question = (page: Page) => page.locator('#step-heading')
const progress = (page: Page) => page.getByRole('navigation', { name: 'Progress' })

// "Yes" to sharing the position opens its slider instead of moving on.
const share = async (page: Page) => {
  await pick(page, /^Yes/)
  await page.getByRole('button', { name: 'Next' }).click()
}

const answerAsFixedGateway = async (page: Page) => {
  for (const answer of [/^No/, /^On a mountain top/]) await pick(page, answer)
  await share(page)
  for (const answer of [/^Solar/, /^Yes/, /^Vestlandet/]) await pick(page, answer)
  await expect(question(page)).toHaveText('What will be set')
}

// Anything the page logs as an error, or throws, fails the test that caused it.
let problems: string[] = []

test.beforeEach(async ({ page }) => {
  problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
  await page.goto('/?demo')
  await connect(page)
})

test.afterEach(() => {
  expect(problems).toEqual([])
})

test('asks one question at a time and follows the answers', async ({ page }) => {
  await expect(question(page)).toHaveText('Does it move?')
  await expect(progress(page).locator('.label')).toHaveText(['Movement', 'Sharing', 'Power', 'Summary'])
  await pick(page, /^No/)
  await expect(question(page)).toHaveText('Where is it located?')
  await expect(page.locator('.options').getByRole('button')).toHaveText([/^In or on a building/, /^On a mountain top/])
  await pick(page, /^On a mountain top/)
  await expect(question(page)).toHaveText('Do you want to share its approximate position with other users?')
  await expect(page.getByRole('slider')).toHaveCount(0)
  await pick(page, /^Yes/)
  const slider = page.getByRole('slider', { name: 'Shown to within about' })
  await expect(slider).toHaveAttribute('aria-valuetext', '1.5 km')
  await slider.press('ArrowLeft')
  await expect(slider).toHaveAttribute('aria-valuetext', '2.9 km')
  await expect(question(page)).toHaveText('Do you want to share its approximate position with other users?')
  await page.getByRole('button', { name: 'Next' }).click()
  await pick(page, /^Solar/)
  await expect(question(page)).toHaveText('Does it have Internet access?')
  await pick(page, /^Yes/)
  await expect(question(page)).toHaveText('Which part of the country is it in?')
  await expect(progress(page).getByRole('button', { name: 'Summary' })).toBeDisabled()
  await pick(page, /^Vestlandet/)
  await expect(page.getByText('Topic msh/EU_868/NO/Vestlandet')).toBeVisible()
  await expect(page.getByText('Position shared on the primary channel, to within about 2.9 km')).toBeVisible()
  await expect(page.getByText('Position on the map to within about 2.9 km')).toBeVisible()
})

test('goes back through the progress graphic, and a changed answer drops what no longer fits', async ({ page }) => {
  await answerAsFixedGateway(page)
  await progress(page).getByRole('button', { name: 'Power' }).click()
  await expect(question(page)).toHaveText('How is it powered?')
  await expect(page.locator('.options').getByRole('button', { name: /^Solar/ })).toHaveAttribute('aria-pressed', 'true')
  await progress(page).getByRole('button', { name: 'Movement' }).click()
  await pick(page, /^Yes/)
  await expect(question(page)).toHaveText('Where is it located?')
  await expect(progress(page).locator('.label')).toHaveText(['Movement', 'Location', 'Sharing', 'Power', 'Summary'])
  await pick(page, /^On me/)
  // The answers about sharing and power still stand.
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '1.5 km')
  await pick(page, /^No/)
  await expect(question(page)).toHaveText('How is it powered?')
  // The new question has the focus, so it is read out and the keyboard starts from it.
  await expect(question(page)).toBeFocused()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('Position not shared on the primary channel')).toBeVisible()
  await expect(page.getByText('Internet gateway (MQTT) off')).toBeVisible()
})

test('writes the settings, and the node has them when connected again', async ({ page }) => {
  await answerAsFixedGateway(page)
  await expect(page.getByText(/^\d+ of \d+ settings will change/)).toBeVisible()
  await page.getByRole('button', { name: 'Write to node' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Settings written to VKN' })).toBeVisible()

  await connect(page)
  await expect(question(page)).toHaveText('This node is set up')
  await expect(page.getByRole('button', { name: 'Write to node' })).toBeDisabled()
  await expect(page.locator('.summary li.changes')).toHaveCount(0)
})

test('writes a new name, and reads names from the node again for the next one', async ({ page }) => {
  await answerAsFixedGateway(page)
  await page.getByRole('button', { name: 'Change name' }).click()
  await page.getByLabel('Short name').fill('GRF')
  await page.getByLabel('Long name').fill('Grefsenkollen')
  await page.getByRole('button', { name: 'Use this name' }).click()
  await page.getByRole('button', { name: 'Write to node' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Settings written to GRF' })).toBeVisible()

  await page.getByRole('button', { name: 'Use a simulated node' }).click()
  await expect(page.getByRole('heading', { name: 'Grefsenkollen' })).toBeVisible()
  await expect(page.getByText('It is still called')).toHaveCount(0)
})

test('gives a fixed node the coordinates entered, and refuses ones that make no sense', async ({ page }) => {
  // The fields are with the question about sharing the position.
  for (const answer of [/^No/, /^On a mountain top/]) await pick(page, answer)
  await expect(page.getByText('The node has a position: 59.98000, 10.67000.')).toBeVisible()
  await pick(page, /^Yes/)
  await page.getByLabel('Latitude').fill('95')
  await expect(page.getByText('Enter a latitude in decimal degrees')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  for (const answer of [/^Solar/, /^Yes/, /^Vestlandet/]) await pick(page, answer)
  await expect(page.getByText('The position entered under Sharing is not valid')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Write to node' })).toBeDisabled()
  await progress(page).getByRole('button', { name: 'Sharing' }).click()
  await page.getByLabel('Latitude').fill('60,3913')
  await page.getByLabel('Longitude').fill('5.3221')
  await progress(page).getByRole('button', { name: 'Summary' }).click()
  await expect(page.locator('.summary li.changes').filter({ hasText: 'Position 60.39130, 5.32210' })).toBeVisible()
  await page.getByRole('button', { name: 'Write to node' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Settings written to VKN' })).toBeVisible()

  // Connected again: the node has the new position, and the fields are empty for the next node.
  await connect(page)
  await expect(question(page)).toHaveText('This node is set up')
  await progress(page).getByRole('button', { name: 'Sharing' }).click()
  await expect(page.getByText('The node has a position: 60.39130, 5.32210.')).toBeVisible()
  await expect(page.getByLabel('Latitude')).toHaveValue('')
})

test('resets a node to factory settings when asked, and puts its name and position back on the next connection', async ({ page }) => {
  await answerAsFixedGateway(page)
  const reset = page.getByRole('checkbox', { name: /Reset to factory settings first/ })
  await expect(reset).not.toBeChecked()
  await reset.check()
  await page.getByRole('button', { name: 'Reset to factory settings', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'VKN is being reset to factory settings' })).toBeVisible()

  // The node is blank now, but it is shown with the name it had, pending, and its old position is filled in.
  await connect(page)
  await expect(page.getByText('It is still called 21c4, Meshtastic 21c4.')).toBeVisible()
  await expect(page.locator('.summary li.changes').filter({ hasText: 'Name VKN, Vettakollen Nord' })).toBeVisible()
  await expect(page.locator('.summary li.changes').filter({ hasText: 'Position 59.98000, 10.67000' })).toBeVisible()
  // The simulated node keeps its keypair through a reset, as the firmware does: nothing to put back.
  await expect(page.getByText('Keys put back')).toHaveCount(0)
  await expect(reset).not.toBeChecked()
  await page.getByRole('button', { name: 'Write to node' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Settings written to VKN' })).toBeVisible()

  await connect(page)
  await expect(question(page)).toHaveText('This node is set up')
  await expect(page.getByText('It is still called')).toHaveCount(0)
  await progress(page).getByRole('button', { name: 'Sharing' }).click()
  await expect(page.getByText('The node has a position: 59.98000, 10.67000.')).toBeVisible()
})

test('remembers the answers for the next node, across a reload, until started over', async ({ page }) => {
  await answerAsFixedGateway(page)
  await page.reload()
  await connect(page)
  await expect(question(page)).toHaveText('What will be set')
  await page.getByRole('button', { name: 'Start over' }).click()
  await expect(question(page)).toHaveText('Does it move?')
  await page.reload()
  await connect(page)
  await expect(question(page)).toHaveText('Does it move?')
})

test('keeps the chosen theme across a reload, in local storage and without cookies', async ({ page, context }) => {
  const html = page.locator('html')
  const stored = () => page.evaluate(() => localStorage.getItem('868configurator.theme'))
  await page.getByRole('radio', { name: 'Light' }).check()
  await expect(html).toHaveAttribute('data-theme', 'light')
  expect(await stored()).toBe('light')
  await page.reload()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked()
  await page.getByRole('radio', { name: 'Dark' }).check()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  // Auto is the absence of a choice: nothing is stored, and the browser decides.
  await page.emulateMedia({ colorScheme: 'light' })
  await page.getByRole('radio', { name: 'Auto' }).check()
  await expect(html).toHaveAttribute('data-theme', 'light')
  expect(await stored()).toBeNull()
  expect(await context.cookies()).toEqual([])
})

test('has no accessibility violations on a question or on the summary', async ({ page }) => {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await answerAsFixedGateway(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
})
