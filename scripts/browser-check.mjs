import { mkdir } from "node:fs/promises"
import { chromium } from "playwright-core"
import assert from "node:assert/strict"
await mkdir("reports", { recursive: true })
const root = process.env.TEST_URL || "http://localhost:3000"
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
})
const page = await browser.newPage({ viewport: { width: 1360, height: 920 } })
const errors = []
page.on("pageerror", (e) => errors.push(e.message.slice(0, 150)))
page.on("response", (r) => {
  if (r.status() >= 500 && r.url().startsWith(root)) errors.push(r.status() + " " + r.url().slice(0, 95))
})
const capture = async (name) => {
  await page.screenshot({ path: "reports/" + name + ".png" })
  console.log(name, (await page.locator("body").innerText()).slice(0, 185))
}
try {
  await page.goto(root, { waitUntil: "domcontentloaded" })
  await page.locator('a[href^="/shows/"]').first().waitFor({ timeout: 25000 })
  await page.waitForTimeout(1200)
  await capture("home")
  await page.getByRole("searchbox").fill("SpongeBob")
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await page.locator('a[href^="/shows/"]').filter({ hasText: "SpongeBob" }).first().click()
  await page.waitForURL("**/shows/**")
  await page.getByText("SpongeBob SquarePants", { exact: true }).first().waitFor()
  await capture("show")
  await page.goto(root + "/agent")
  await page.getByText("Find a cartoon", { exact: true }).click()
  await capture("agent")
  await page.getByLabel("Message Nostalgia").press("Enter")
  await page.getByText("Stop", { exact: false }).first().waitFor({ timeout: 9000 })
  await page.locator('main a[href^="/shows/"]').first().waitFor({ timeout: 140000 })
  await page.waitForTimeout(600)
  await capture("answer")
  await page.reload()
  await page.locator('main a[href^="/shows/"]').first().waitFor({ timeout: 20000 })
  assert.match(await page.locator("main").innerText(), /My Life as a Teenage Robot/i)
  await page.setViewportSize({ width: 390, height: 844 })
  await capture("mobile")
  const input = page.getByLabel("Message Nostalgia")
  await input.fill("Where can I watch it?")
  await input.press("Enter")
  const choices = page.getByRole("group", { name: "Suggested replies" })
  await choices.waitFor({ timeout: 140000 })
  async function choicesInView() {
    await page.waitForFunction(
      () => {
        const row = document.querySelector('[aria-label="Suggested replies"]')?.getBoundingClientRect()
        const composer = document.querySelector("main form")?.getBoundingClientRect()
        return row && composer && row.top >= 0 && row.bottom < composer.top
      },
      null,
      { timeout: 5000 },
    )
  }
  await choicesInView()
  const countries = await choices.getByRole("button").allTextContents()
  assert.ok(countries.length >= 2 && countries.length <= 5)
  await capture("chat-choices")
  await page.reload()
  await choices.waitFor()
  await choicesInView()
  assert.deepEqual(await choices.getByRole("button").allTextContents(), countries)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const selected = countries.includes("France") ? "France" : countries[0]
  await choices.getByRole("button", { name: selected, exact: true }).click()
  await page.getByText("JustWatch via TMDB", { exact: false }).first().waitFor({ timeout: 140000 })
  assert.equal(await choices.count(), 0)
  assert.equal(await page.locator('main a[href^="/shows/"]').count(), 1)
  await page.goto(root + "/library")
  await page.locator('a[href^="/shows/"]').first().waitFor()
  await capture("library-mobile")
  assert.deepEqual(errors, [])
} finally {
  console.log("browser errors", errors)
  await browser.close()
}
