// The Firefox build in real (hidden) Firefox, driven through its popup page.
const path = require("node:path");
const fs = require("node:fs");
const puppeteer = require("puppeteer");
const { fakeRoblox, OUT } = require("./fake-roblox.js");
const PORT = 8460;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (pass, name, extra = "") => {
  if (!pass) bad++;
  console.log(`${pass ? "PASS" : "FAIL"}  firefox: ${name}${extra !== "" ? `  [${extra}]` : ""}`);
};

// Goes into the test copy only: keeps alerts off the screen and tells the fake server what happens.
const PROBE = `
const toasts = [];
const checkOptions = ["type", "title", "message", "iconUrl", "contextMessage"];
chrome.notifications.create = async (id, o) => {
  const extra = Object.keys(o).filter((k) => !checkOptions.includes(k));
  toasts.push({ title: o.title, extra, avatar: o.iconUrl.startsWith("data:") });
  return id;
};
const started = Date.now();
chrome.runtime.onInstalled.addListener(() => chrome.tabs.create({ url: "popup.html" }));
setInterval(async () => {
  const { status } = await chrome.storage.local.get("status");
  const view = chrome.extension.getViews({ type: "tab" })[0]?.document;
  const popup = view && {
    status: view.querySelector("#status span").textContent,
    log: view.querySelector("#log").textContent,
    chromiumOnly: view.querySelectorAll("[data-chromium]").length,
    credit: view.querySelector("footer").textContent,
  };
  fetch("https://friends.roblox.com/__report", { method: "POST", body: JSON.stringify({ started, status, toasts, popup }) })
    .then((res) => res.json())
    .then(async ({ close }) => {
      if (!close || !view) return;
      await actions.settings({ patch: { every: 1 } });
      for (const tab of await chrome.tabs.query({ url: chrome.runtime.getURL("popup.html") })) await chrome.tabs.remove(tab.id);
    })
    .catch(() => {});
}, 1000);
`;

(async () => {
  const dir = path.join(OUT, "firefox");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(path.join(__dirname, "../dist/firefox"), dir, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  manifest.background.scripts.unshift("probe.js");
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
  fs.writeFileSync(path.join(dir, "probe.js"), PROBE);

  const { world, close } = await fakeRoblox(PORT);
  world.sameSite = "Lax";
  world.people[1000] = { displayName: "Tester", name: "tester_main" };
  world.people[201] = { displayName: "Milo", name: "milo_builds" };
  world.friends[1000] = new Set([5000, 5001, 5002]);
  const browser = await puppeteer.launch({
    browser: "firefox",
    headless: true,
    acceptInsecureCerts: true,
    extraPrefsFirefox: {
      "network.dns.localDomains": ["www", "friends", "users", "thumbnails", "presence", "apis", "realtime-signalr"].map((h) => `${h}.roblox.com`).join() + ",tr.rbxcdn.com",
      "network.socket.forcePort": `443=${PORT}`,
      "alerts.useSystemBackend": false,
    },
  });
  const last = () => world.reports.at(-1) ?? {};
  const until = async (fn, ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (fn()) return Date.now() - t0;
      await sleep(100);
    }
    return -1;
  };
  try {
    const page = await browser.newPage();
    await page.goto("https://www.roblox.com/");
    await browser.installExtension(dir);
    let t = await until(() => last().popup?.status.includes("@tester_main"), 20000);
    ok(t >= 0, "signs in and reads the account", last().popup?.status);
    ok(last().popup?.chromiumOnly === 0, "settings Firefox can't do are gone");
    ok(last().popup?.credit.includes("Pops on GitHub"), "credit is shown");
    world.friends[1000].add(201);
    t = await until(() => world.reports.some((r) => r.toasts.some((x) => x.title === "You and Milo are now friends")), 40000);
    const toast = last().toasts?.at(-1);
    ok(t >= 0 && toast?.avatar, "new friend alert with picture", `${t} ms`);
    ok(toast?.extra.length === 0, "alert leaves out what Firefox can't show", toast?.extra.join());
    ok((await until(() => last().popup?.log.includes("Milo"), 4000)) >= 0, "and it is in the activity list");
    // Firefox puts background pages to sleep. Close ours and see that it keeps looking.
    world.answerReport = { close: true };
    ok((await until(() => !last().popup, 10000)) >= 0, "popup closed, set to every second");
    world.wsDown = true;
    world.dropSockets();
    await sleep(30000);
    const before = world.hits["/v1/my/friends/count"];
    await sleep(60000);
    const starts = new Set(world.reports.map((r) => r.started)).size;
    const looks = world.hits["/v1/my/friends/count"] - before;
    ok(looks >= 45, "keeps checking every second by itself", `${looks} checks in the last 60 s, no live feed, background started ${starts}x`);
  } finally {
    await browser.close();
    close();
  }
  console.log(bad ? `firefox: ${bad} FAILED` : "firefox: ALL PASSED");
  process.stdout.write("", () => process.exit(bad ? 1 : 0));
})().catch((e) => {
  console.error("firefox broke:", e);
  process.exit(1);
});
