// Draws the store and README pictures from the real popup, filled with made-up people.
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const puppeteer = require("puppeteer");
const { fakeRoblox } = require("../tests/fake-roblox.js");

const ROOT = path.join(__dirname, "..");
const PORT = 8470;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const LOOKS = {
  201: ["#ffd9a8", "#5b3a1e", "#f4c79b", "#e4572e", "short"],
  202: ["#c9e4ff", "#1f1f2b", "#8d5a3c", "#3d7dff", "puffs"],
  203: ["#ffe9a6", "#e8b23a", "#f7d0a8", "#7a4ad9", "chef"],
  204: ["#d8ccff", "#e06fb0", "#f2c4a0", "#2b2d42", "long"],
  205: ["#cdeccd", "#3a2a20", "#c98d63", "#1f9d61", "cap"],
  206: ["#ffd0d6", "#d9432f", "#f6cfae", "#ffb52e", "spiky"],
  207: ["#d5f2ef", "#7b4b2a", "#a86c46", "#e85d9a", "long"],
  208: ["#e3e5ea", "#8b93a3", "#edc39c", "#335fff", "short"],
};
function drawPerson(id) {
  const [back, hair, skin, shirt, style] = LOOKS[id] ?? ["#dde1ea", "#4a4f5e", "#e9bd96", "#5b6275", "short"];
  const tops = {
    short: `<path d="M44 66V52c0-14 13-22 31-22s31 8 31 22v14c-6-8-12-12-16-14-12 5-32 6-46 14z" fill="${hair}"/>`,
    puffs: `<circle cx="42" cy="44" r="17" fill="${hair}"/><circle cx="108" cy="44" r="17" fill="${hair}"/><path d="M44 64V52c0-12 13-19 31-19s31 7 31 19v12c-14-10-48-10-62 0z" fill="${hair}"/>`,
    chef: `<path d="M44 64v-8h62v8c-14-6-48-6-62 0z" fill="${hair}"/><path d="M46 52V38c-10-2-10-18 4-18 4-9 18-11 25-5 8-6 22-4 25 5 14 0 14 16 4 18v14z" fill="#fff"/>`,
    long: `<path d="M38 104V54c0-15 16-24 37-24s37 9 37 24v50H98V64c-10-2-22-6-28-12-6 8-14 12-18 12v40z" fill="${hair}"/>`,
    cap: `<path d="M44 60v-8c0-13 13-21 31-21s31 8 31 21v8z" fill="${shirt}"/><path d="M70 56h48c0 6-4 8-10 8H70z" fill="#14532d"/>`,
    spiky: `<path d="M42 66 38 44l12 4 2-18 14 10 9-14 9 14 14-10 2 18 12-4-4 22c-10-10-56-10-66 0z" fill="${hair}"/>`,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150" viewBox="0 0 150 150"><rect width="150" height="150" fill="${back}"/><path d="M28 150v-14c0-13 9-20 20-20h54c11 0 20 7 20 20v14z" fill="${shirt}"/><rect x="64" y="100" width="22" height="20" fill="${skin}"/><rect x="46" y="44" width="58" height="62" rx="16" fill="${skin}"/><rect x="60" y="70" width="6" height="11" rx="3" fill="#23242b"/><rect x="84" y="70" width="6" height="11" rx="3" fill="#23242b"/><path d="M64 88c6 7 16 7 22 0" fill="none" stroke="#23242b" stroke-width="3.5" stroke-linecap="round"/>${tops[style]}</svg>`;
}

const picture = (id) => `data:image/svg+xml;base64,${Buffer.from(drawPerson(id)).toString("base64")}`;
const dataUrl = (file) => `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`;

const alertCard = (id, title, text, buttons) => `
  <div class="alert"><div class="app"><img src="${ICON}">RoPals: Friend Alerts for Roblox</div>
  <div class="in"><img src="${picture(id)}"><div><b>${title}</b><span>${text}</span></div></div>
  ${buttons ? `<div class="btns">${buttons.map((b) => `<i>${b}</i>`).join("")}</div>` : ""}</div>`;

const ICON = `data:image/svg+xml;base64,${fs.readFileSync(path.join(ROOT, "icon.svg")).toString("base64")}`;
const CSS = `
  * { box-sizing: border-box; margin: 0; }
  body { font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; color: #fff; background: #1b2140; overflow: hidden; }
  .page { width: 1280px; height: 800px; display: grid; grid-template-columns: 1fr 430px; gap: 60px; align-items: center; padding: 0 90px; background: #1b2140; }
  h1 { font-size: 58px; line-height: 1.08; font-weight: 700; letter-spacing: -1px; text-wrap: balance; }
  .page p { font-size: 25px; line-height: 1.4; margin-top: 22px; color: #bcc5ea; text-wrap: pretty; }
  .shot { width: 430px; border-radius: 16px; display: block; box-shadow: 0 24px 60px rgba(0,0,0,.4); }
  .alert { width: 430px; background: #2b2b2f; border-radius: 12px; padding: 14px 16px 16px; font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; box-shadow: 0 14px 34px rgba(0,0,0,.35); color: #fff; }
  .app { display: flex; gap: 8px; align-items: center; font-size: 13px; color: #c5c5cb; }
  .app img { width: 16px; height: 16px; }
  .in { display: flex; gap: 14px; align-items: center; margin-top: 12px; }
  .in img { width: 54px; height: 54px; border-radius: 50%; flex: none; }
  .in b { display: block; font-size: 16px; font-weight: 600; }
  .in span { font-size: 14px; color: #c9c9cf; }
  .btns { display: flex; gap: 8px; margin-top: 14px; }
  .btns i { flex: 1; font-style: normal; font-size: 14px; text-align: center; background: #3d3d42; border-radius: 5px; padding: 7px; }
  .stack { display: grid; gap: 16px; }
`;

(async () => {
  const { world, close } = await fakeRoblox(PORT);
  world.drawPerson = drawPerson;
  world.sameSite = "Lax"; // what Chrome users get: quick checks, no live feed
  const names = ["Milo|milo_builds", "Juniper|juniperjumps", "Captain Waffles|waffle_cap", "Nova|novaskies", "Rook|rookhaven", "Pixel Pete|petepixel", "Hazel|hazelnutz", "Bram|bramblebee"];
  names.forEach((n, i) => (world.people[201 + i] = { displayName: n.split("|")[0], name: n.split("|")[1] }));
  world.people[1000] = { displayName: "Sunny", name: "sunny_day" };
  const day = 86_400_000;
  world.friends[1000] = new Set([201, 202, 203, 204, 205, 206]);
  [201, 202, 203, 204, 205, 206].forEach((id, i) => (world.since[id] = Date.now() - (i + 1) * 110 * day));
  world.presence = { 201: { type: 2, game: "Tower of Turtles", place: 7, server: "a" }, 204: { type: 2, game: "Bakery Rush", place: 8, server: "b" }, 203: { type: 3 }, 202: { type: 1 } };
  world.requests = [{ id: 207, at: Date.now() - 40_000, mutual: ["a", "b", "c"] }, { id: 208, at: Date.now() - 5 * 3600_000, mutual: ["a"] }, { id: 209, at: Date.now() - 30 * 3600_000 }];
  world.people[209] = { displayName: "Olive", name: "olive_oyster" };
  LOOKS[209] = ["#fbe3c8", "#2f6b4f", "#dba67c", "#f28c28", "puffs"];

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "friend-alerts-art-"));
  const browser = await puppeteer.launch({
    headless: true,
    userDataDir: profile,
    enableExtensions: [path.join(ROOT, "extension")],
    args: [`--host-resolver-rules=MAP *.roblox.com 127.0.0.1:${PORT},MAP *.rbxcdn.com 127.0.0.1:${PORT}`, "--ignore-certificate-errors"],
  });
  const target = await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("background.js"));
  const sw = await target.worker();
  await sw.evaluate(() => { chrome.notifications.create = async (id) => id; });
  const page = await browser.newPage();
  await page.goto("https://www.roblox.com/");
  await sw.evaluate(async () => {
    await check({ force: true });
    const now = Date.now();
    // Fixed distances from now, kept inside today whatever the clock says.
    const today = now - new Date().setHours(0, 0, 0, 0);
    const back = (share) => now - today * share;
    const mk = (type, user, at, x = {}) => ({ id: crypto.randomUUID(), account: 1000, user, type, at, read: true, ...x });
    const log = [
      mk("removed", 206, now - 30 * 3600e3, { gone: true }),
      mk("added", 203, now - 27 * 3600e3),
      mk("removed", 208, back(0.5), { met: now - 245 * 86400e3 }),
      mk("added", 205, back(0.2)),
      mk("request", 207, now - 40e3, { read: false }),
    ];
    log.sort((a, b) => a.at - b.at);
    await chrome.storage.local.set({ log });
    await actions.star({ account: 1000, user: 201, on: true });
    await actions.star({ account: 1000, user: 204, on: true });
    await check({ online: true, force: true });
  });
  await sleep(500);

  const id = new URL(target.url()).host;
  const shots = {};
  await page.setViewport({ width: 380, height: 560, deviceScaleFactor: 2 });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
  for (const tab of ["activity", "friends", "requests", "settings"]) {
    await page.goto(`chrome-extension://${id}/popup.html`);
    await sleep(500);
    await page.click(`[data-tab=${tab}]`);
    await sleep(500);
    await page.evaluate(() => document.activeElement.blur());
    const file = path.join(profile, `${tab}.png`);
    await page.screenshot({ path: file });
    shots[tab] = dataUrl(file);
  }

  const request = alertCard(207, "Hazel sent you a friend request", "@hazelnutz · 3 mutual friends", ["Accept", "Decline"]);
  const lost = alertCard(208, "Bram is no longer your friend", "Friends for 8 months · @bramblebee");
  const playing = alertCard(201, "Milo is playing", "Tower of Turtles", ["Join", "View profile"]);
  const wide = (tab, title, text) => `<div class="page"><div><h1>${title}</h1><p>${text}</p></div><img class="shot" src="${shots[tab]}"></div>`;
  const art = {
    "store/1-alerts.png": [1280, 800, `<div class="page"><div><h1>Know who added you, and who left</h1><p>Friend alerts in seconds, right on your screen.</p></div><div class="stack">${request}${lost}${playing}</div></div>`],
    "store/2-activity.png": [1280, 800, wide("activity", "Everything that changed, in one list", "Requests, new friends and lost friends, with how long you were friends.")],
    "store/3-friends.png": [1280, 800, wide("friends", "See who’s on and join them", "Star your favorites and get told when they start playing.")],
    "store/4-requests.png": [1280, 800, wide("requests", "Answer requests on the spot", "Accept or decline without opening Roblox.")],
    "store/5-settings.png": [1280, 800, wide("settings", "Only the alerts you want", "Pick what matters, snooze, or hold alerts while you play.")],
    "store/tile-small.png": [440, 280, `<div style="width:440px;height:280px;background:#1b2140;display:grid;place-content:center;justify-items:center;gap:18px"><img src="${ICON}" width="104"><h1 style="font-size:44px;letter-spacing:-.5px">RoPals</h1></div>`],
    "store/tile-large.png": [1400, 560, `<div style="width:1400px;height:560px;background:#1b2140;display:grid;grid-template-columns:1fr 430px;align-items:center;padding:0 110px;gap:60px"><div><img src="${ICON}" width="110"><h1 style="font-size:84px;margin-top:24px">RoPals</h1><p style="font-size:31px;color:#bcc5ea;margin-top:10px">Friend alerts for Roblox</p></div><div class="stack">${request}${lost}</div></div>`],
    "store/logo.png": [300, 300, `<div style="width:300px;height:300px;display:grid;place-items:center"><img src="${ICON}" width="256"></div>`],
    "pictures/hero.png": [1280, 520, `<div class="page" style="height:520px"><div><img src="${ICON}" width="92" style="display:block;margin-bottom:24px"><h1 style="font-size:76px">RoPals</h1><p>Friend alerts for Roblox. Know who added you, and who left.</p></div><div class="stack" style="zoom:.93">${request}${lost}${playing}</div></div>`],
  };
  const out = await browser.newPage();
  for (const [file, [width, height, html]] of Object.entries(art)) {
    await out.setViewport({ width, height, deviceScaleFactor: file.startsWith("pictures") ? 2 : 1 });
    await out.setContent(`<style>${CSS}${file.endsWith("logo.png") ? "body{background:none}" : ""}</style>${html}`);
    await out.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    await out.screenshot({ path: path.join(ROOT, file), omitBackground: file.endsWith("logo.png") });
  }
  for (const [n, tab] of [[2, "activity"], [3, "friends"], [4, "requests"], [5, "settings"]]) fs.copyFileSync(path.join(ROOT, `store/${n}-${tab}.png`), path.join(ROOT, `pictures/${tab}.png`));
  // Opera takes 612 x 408 at most.
  fs.mkdirSync(path.join(ROOT, "store/opera"), { recursive: true });
  await out.setViewport({ width: 612, height: 408, deviceScaleFactor: 1 });
  for (const n of ["1-alerts", "2-activity", "3-friends", "4-requests", "5-settings"]) {
    await out.setContent(`<style>*{margin:0}body{background:#1b2140;display:grid;place-items:center;height:408px}img{width:612px;display:block}</style><img src="${dataUrl(path.join(ROOT, `store/${n}.png`))}">`);
    await out.evaluate(() => document.images[0].decode());
    await out.screenshot({ path: path.join(ROOT, `store/opera/${n}.png`) });
  }
  await browser.close();
  close();
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  console.log(`${Object.keys(art).length} pictures drawn`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
