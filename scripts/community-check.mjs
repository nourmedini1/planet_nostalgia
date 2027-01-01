import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright-core"

// Use separate browsers so that the author and the reader never share cookies.
const baseURL = process.env.TEST_URL
if (!baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname))
  throw Error("Set TEST_URL to the local test server with its own database.")

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome" })
const accounts = []
const errors = []
const marker = randomUUID()
const text = "Favorite opening credits? " + marker
const button = (page, name) => page.getByRole("button", { name, exact: typeof name === "string" })

async function member(role) {
  const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 900 } })
  page.on("pageerror", (e) => errors.push(e.message))
  const password = "Demo8" + randomUUID()
  const res = await page.request.post("/api/v1/auth/register", {
    data: { display_name: "Test " + role, email: randomUUID() + "@example.test", role, password },
  })
  assert.equal(res.status(), 201)
  accounts.push({ page, password })
  return page
}

async function narrow(page) {
  await page.setViewportSize({ width: 360, height: 800 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
}

try {
  const author = await member("artist")
  const reader = await member("fan")
  await author.goto("/posts")
  await button(author, "New post").click()
  await author.getByLabel("Post text").fill(text)
  await button(author, "Post").click()
  await author.getByText(text, { exact: true }).waitFor()
  await reader.goto("/posts")
  const post = reader.locator("article").filter({ hasText: marker }).first()
  await button(post, /♥ Like /).click()
  await button(post, /♥ Liked /).waitFor()
  await button(post, "Save").click()
  await button(post, /✓ Saved/).waitFor()
  await button(post, /↻ Repost /).click()
  await button(post, /Undo repost/).waitFor()

  for (const [path, action] of [
    ["/liked", /Unlike/],
    ["/reposts", /Undo repost/],
  ]) {
    await reader.goto(path)
    await button(post, action).waitFor()
    await reader.reload()
    await button(post, action).waitFor()
    await narrow(reader)
    await button(post, action).click()
    await post.waitFor({ state: "hidden" })
    await reader.reload()
    await reader.locator("main .panel").first().waitFor()
    assert.equal(await post.count(), 0)
  }
  await reader.goto("/saved")
  await button(post, /✓ Saved/).waitFor()
  await author.goto("/liked")
  await author.getByText("Nothing here yet.").waitFor()
  console.log("Liked posts, reposts, independent bookmarks, reload and mobile layout passed")

  await author.goto("/works")
  await button(author, /Add a work/).click()
  await author.getByLabel("Artwork title").fill(marker)
  await author.locator('input[type="file"]').setInputFiles("public/panda.png")
  await button(author, "Add to archive").click()
  const work = author.locator("article").filter({ hasText: marker })
  await button(work, "Post").waitFor()
  const image = await work.locator("img").getAttribute("src")
  assert.equal((await reader.request.get(image)).status(), 404)
  await button(work, "Post").click()
  await work.waitFor({ state: "hidden" })
  await button(author, "Posted Works").click()
  await button(work, "Unpost").waitFor()
  assert.equal((await reader.request.get(image)).status(), 200)
  await narrow(author)
  await button(work, "Unpost").click()
  await work.waitFor({ state: "hidden" })
  assert.equal((await reader.request.get(image)).status(), 404)
  console.log("Private archive, publication, unposting and image access passed")
  assert.deepEqual(errors, [])
} finally {
  try {
    for (const { page, password } of accounts) {
      const result = await page.request.delete("/api/v1/auth/me", { data: { current_password: password } })
      assert.equal(result.status(), 200)
    }
  } finally {
    await browser.close()
  }
}
