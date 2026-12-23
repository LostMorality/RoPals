const path = require("node:path");
const fs = require("node:fs");
const puppeteer = require("puppeteer");

(async () => {
  const svg = fs.readFileSync(path.join(__dirname, "../icon.svg"), "utf8");
  const browser = await puppeteer.launch({ headless: true });
  const page = await browser.newPage();
  // The stores want a clear 16 px edge around the big one.
  for (const [size, art] of [[16, 16], [32, 32], [48, 48], [128, 96]]) {
    await page.setViewport({ width: size, height: size });
    await page.setContent(`<style>*{margin:0}body{display:grid;place-items:center;height:${size}px}svg{display:block;width:${art}px;height:${art}px}</style>${svg}`);
    await page.screenshot({ path: path.join(__dirname, `../extension/icons/${size}.png`), omitBackground: true });
  }
  await browser.close();
})();
