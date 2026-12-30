import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  async function open(role, width) {
    const page = await browser.newPage({ viewport: { width, height: 940 } });
    page.setDefaultTimeout(12000);
    page.on("pageerror", console.error);
    await page.goto("http://127.0.0.1:5173");
    await page.getByText("Sign in as " + role).click();
    await page.getByText("Checkout API", { exact: true }).waitFor();
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    return page;
  }
  const owner = await open("Owner", 1360),
    viewer = await open("Viewer", 390);
  await owner.screenshot({ path: "/tmp/dashboard.png" });
  assert.equal(await viewer.getByText("Thresholds").count(), 0);
  const edit = owner.getByRole("button", {
    name: "Thresholds for Checkout API",
  });
  await edit.click();
  await owner.getByLabel("Maximum failed").fill("3");
  await owner.getByText("Save thresholds").click();
  await viewer.locator(".good").getByText("Checkout API").waitFor();
  await edit.click();
  await owner.getByText("Use defaults").click();
  await viewer.locator(".bad").getByText("Checkout API").waitFor();
  console.log("Shared state and reset passed");
} finally {
  await browser.close();
}
