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
  await page.goto(root + "/library")
  await page.locator('a[href^="/shows/"]').first().waitFor()
  await capture("library-mobile")
  assert.deepEqual(errors, [])
} finally {
  console.log("browser errors", errors)
  await browser.close()
}
