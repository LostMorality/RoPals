// Draws the store and README pictures from the real popup, filled with
// famous Roblox accounts so everyone can tell it is an example. Their avatars come from Roblox.
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const puppeteer = require("puppeteer");
const { fakeRoblox } = require("../tests/fake-roblox.js");

const ROOT = path.join(__dirname, "..");
const PORT = 8470;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Id in the fake Roblox: the account's real id and name.
const CAST = {
  201: [671758, "Dusekkar"],
  202: [19358, "clockwork"],
  203: [13645, "Telamon"],
  204: [80254, "Stickmasterluke"],
  205: [2, "John Doe"],
  206: [56449, "ReeseMcBlox"],
  207: [261, "Shedletsky"],
  208: [156, "builderman"],
  209: [1, "Roblox"],
  210: [8166491, "1x1x1x1"], // really banned, so the "banned or deleted" row is true
  211: [3, "Jane Doe"],
};
const avatars = {};

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res;
}

async function loadAvatars() {
  const ids = Object.values(CAST).map(([real]) => real);
  for (let tries = 0; ; tries++) {
    const { data } = await (await get(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${ids}&size=150x150&format=Png&isCircular=false`)).json();
    if (data.length === ids.length && data.every((d) => d.imageUrl && d.state !== "Pending")) {
      for (const [id, [real]] of Object.entries(CAST)) {
        const file = await get(data.find((d) => d.targetId === real).imageUrl);
        avatars[id] = Buffer.from(await file.arrayBuffer()).toString("base64");
      }
      return;
    }
    if (tries === 9) throw new Error("Roblox has not drawn every avatar yet, try again later");
    await sleep(2000);
  }
}

const drawPerson = (id) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150">${avatars[id] ? `<image width="150" height="150" href="data:image/png;base64,${avatars[id]}"/>` : ""}</svg>`;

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
  .page { position: relative; width: 1280px; height: 800px; display: grid; grid-template-columns: 1fr 430px; gap: 60px; align-items: center; padding: 0 90px; background: #1b2140; }
  h1 { font-size: 58px; line-height: 1.08; font-weight: 700; letter-spacing: -1px; text-wrap: balance; }
  .page p { font-size: 25px; line-height: 1.4; margin-top: 22px; color: #bcc5ea; text-wrap: pretty; }
  .shot { width: 430px; border-radius: 16px; display: block; box-shadow: 0 24px 60px rgba(0,0,0,.4); }
  .alert { width: 430px; background: #2b2b2f; border-radius: 12px; padding: 14px 16px 16px; font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; box-shadow: 0 14px 34px rgba(0,0,0,.35); color: #fff; }
  .app { display: flex; gap: 8px; align-items: center; font-size: 13px; color: #c5c5cb; }
  .app img { width: 16px; height: 16px; }
  .in { display: flex; gap: 14px; align-items: center; margin-top: 12px; }
  .in img { width: 54px; height: 54px; border-radius: 50%; flex: none; background: #44444b; }
  .in b { display: block; font-size: 16px; font-weight: 600; }
  .in span { font-size: 14px; color: #c9c9cf; }
  .btns { display: flex; gap: 8px; margin-top: 14px; }
  .btns i { flex: 1; font-style: normal; font-size: 14px; text-align: center; background: #3d3d42; border-radius: 5px; padding: 7px; }
  .stack { display: grid; gap: 16px; }
  .note { position: absolute; left: 90px; bottom: 44px; display: flex; gap: 14px; align-items: center; font-size: 20px; color: #bcc5ea; }
  .note b { font-size: 20px; font-weight: 600; color: #fff; border: 2px solid #5b6cc4; border-radius: 999px; padding: 6px 18px; }
`;

(async () => {
  await loadAvatars();
  const { world, close } = await fakeRoblox(PORT);
  world.drawPerson = drawPerson;
  world.sameSite = "Lax"; // what Chrome users get: quick checks, no live feed
  for (const [id, [, name]] of Object.entries(CAST)) world.people[id] = { displayName: name, name };
  world.people[1000] = { displayName: "You", name: "YourName" };
  const day = 86_400_000;
  world.friends[1000] = new Set([201, 202, 203, 204, 205, 206]);
  [201, 202, 203, 204, 205, 206].forEach((id, i) => (world.since[id] = Date.now() - (i + 1) * 110 * day));
  world.since[203] = Date.now() - 27 * 3600_000;
  world.since[205] = Date.now() - 3600_000;
  world.presence = { 201: { type: 2, game: "Crossroads", place: 7, server: "a" }, 204: { type: 2, game: "Natural Disaster Survival", place: 8, server: "b" }, 203: { type: 3 }, 202: { type: 1 } };
  world.requests = [{ id: 207, at: Date.now() - 40_000, mutual: ["a", "b", "c"] }, { id: 211, at: Date.now() - 5 * 3600_000, mutual: ["a"] }, { id: 209, at: Date.now() - 30 * 3600_000 }];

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
  // Always draw it as 2 in the afternoon somewhere, so the times look normal whenever this runs.
  const ahead = ((14 - new Date().getUTCHours() + 36) % 24) - 12;
  await page.emulateTimezone(ahead ? `Etc/GMT${ahead > 0 ? "-" : "+"}${Math.abs(ahead)}` : "Etc/GMT");
  const midnight = Math.floor((Date.now() + ahead * 3600_000) / day) * day - ahead * 3600_000;
  await page.goto("https://www.roblox.com/");
  await sw.evaluate(async (midnight) => {
    await check({ force: true });
    const now = Date.now();
    // Fixed distances from now, kept inside today whatever the clock says.
    const today = now - midnight;
    const back = (share) => now - today * share;
    const mk = (type, user, at, x = {}) => ({ id: crypto.randomUUID(), account: 1000, user, type, at, read: true, ...x });
    const log = [
      mk("removed", 210, now - 30 * 3600e3, { gone: true }),
      mk("added", 203, now - 27 * 3600e3),
      mk("removed", 208, back(0.5), { met: now - 245 * 86400e3 }),
      mk("renamed", 206, back(0.35), { from: { name: "ReeseMcBlox", displayName: "Reese" }, to: { name: "ReeseMcBlox", displayName: "ReeseMcBlox" } }),
      mk("added", 205, back(0.2), { left: now - 95 * 86400e3 }),
      mk("request", 207, now - 40e3, { read: false }),
    ];
    log.sort((a, b) => a.at - b.at);
    await chrome.storage.local.set({ log });
    await actions.note({ user: 201, text: "Great at sword fights" });
    await actions.note({ user: 202, text: "Met in Crossroads" });
    await actions.star({ account: 1000, user: 201, on: true });
    await actions.star({ account: 1000, user: 204, on: true });
    await check({ online: true, force: true });
  }, midnight);
  await sleep(500);

  const id = new URL(target.url()).host;
  const shots = { chromium: {}, firefox: {} };
  await page.setViewport({ width: 380, height: 560, deviceScaleFactor: 2 });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
  for (const [look, tab] of ["chromium", "firefox"].flatMap((l) => ["activity", "friends", "requests", "settings"].map((t) => [l, t]))) {
    await page.goto(`chrome-extension://${id}/popup.html`);
    await sleep(500);
    await page.click(`[data-tab=${tab}]`);
    await sleep(500);
    await page.evaluate((firefox) => {
      document.activeElement.blur();
      if (!firefox) return;
      // What popup.js does by itself in Firefox.
      for (const label of document.querySelectorAll("[data-chromium]")) label.remove();
    }, look === "firefox");
    const file = path.join(profile, `${look}-${tab}.png`);
    await page.screenshot({ path: file });
    shots[look][tab] = dataUrl(file);
  }

  const alerts = (buttons) => ({
    request: alertCard(207, "Shedletsky sent you a friend request", "@Shedletsky · 3 mutual friends", buttons && ["Accept", "Decline"]),
    lost: alertCard(208, "builderman is no longer your friend", "Friends for 8 months · @builderman"),
    playing: alertCard(201, "Dusekkar is playing", "Crossroads", buttons && ["Join", "View profile"]),
  });
  const { request, lost, playing } = alerts(true);
  const plain = alerts(false); // Firefox has no buttons on alerts
  const NOTE = `<div class="note"><b>Preview image</b>Example accounts, not real activity</div>`;
  const wide = (look, tab, title, text) => `<div class="page"><div><h1>${title}</h1><p>${text}</p></div><img class="shot" src="${shots[look][tab]}">${NOTE}</div>`;
  const set = (dir, look, cards) => ({
    [`${dir}/1-alerts.png`]: [1280, 800, `<div class="page"><div><h1>Know who added you, and who left</h1><p>${look === "firefox" ? "Friend alerts" : "Friend alerts in seconds"}, right on your screen.</p></div><div class="stack">${cards.request}${cards.lost}${cards.playing}</div>${NOTE}</div>`],
    [`${dir}/2-activity.png`]: [1280, 800, wide(look, "activity", "Everything that changed, in one list", "Requests, new friends, lost friends and name changes.")],
    [`${dir}/3-friends.png`]: [1280, 800, wide(look, "friends", "See who’s on and join them", "Star your favorites, and add private notes to remember who’s who.")],
    [`${dir}/4-requests.png`]: [1280, 800, wide(look, "requests", "Answer requests on the spot", "Accept or decline without opening Roblox.")],
    [`${dir}/5-settings.png`]: [1280, 800, wide(look, "settings", "Only the alerts you want", "Pick what matters, snooze, or hold alerts while you play.")],
  });
  const art = {
    ...set("store", "chromium", { request, lost, playing }),
    ...set("store/firefox", "firefox", plain),
    "store/tile-small.png": [440, 280, `<div style="width:440px;height:280px;background:#1b2140;display:grid;place-content:center;justify-items:center;gap:18px"><img src="${ICON}" width="104"><h1 style="font-size:44px;letter-spacing:-.5px">RoPals</h1></div>`],
    "store/tile-large.png": [1400, 560, `<div style="position:relative;width:1400px;height:560px;background:#1b2140;display:grid;grid-template-columns:1fr 430px;align-items:center;padding:0 90px;gap:60px"><div><img src="${ICON}" width="110"><h1 style="font-size:84px;margin-top:24px">RoPals</h1><p style="font-size:31px;color:#bcc5ea;margin-top:10px">Friend alerts for Roblox</p></div><div class="stack">${request}${lost}</div>${NOTE}</div>`],
    "store/logo.png": [300, 300, `<div style="width:300px;height:300px;display:grid;place-items:center"><img src="${ICON}" width="256"></div>`],
    "pictures/hero.png": [1280, 520, `<div class="page" style="height:520px"><div><img src="${ICON}" width="92" style="display:block;margin-bottom:24px"><h1 style="font-size:76px">RoPals</h1><p>Friend alerts for Roblox.<br>Know who added you, and who left.</p></div><div class="stack" style="zoom:.93">${request}${lost}${playing}</div>${NOTE}</div>`],
  };
  const out = await browser.newPage();
  fs.mkdirSync(path.join(ROOT, "store/firefox"), { recursive: true });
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
