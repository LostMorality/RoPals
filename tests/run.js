const path = require("node:path");
const fs = require("node:fs");
const { fakeRoblox, OUT } = require("./fake-roblox.js");
const puppeteer = require("puppeteer");

const PART = process.argv[2];
const PORT = 8443 + require("./parts.json").indexOf(PART);
const EXT = path.resolve(__dirname, "../extension");
const PROFILE = path.join(OUT, `profile-${PART}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (pass, name, extra = "") => {
  if (!pass) bad++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${extra !== "" ? `  [${extra}]` : ""}`);
};
async function until(fn, ms, step = 50) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return Date.now() - t0;
    await sleep(step);
  }
  return -1;
}

async function start() {
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.BROWSER_EXE,
    userDataDir: PROFILE,
    enableExtensions: [EXT],
    args: [`--host-resolver-rules=MAP *.roblox.com 127.0.0.1:${PORT},MAP *.rbxcdn.com 127.0.0.1:${PORT}`, "--ignore-certificate-errors"],
  });
  const target = await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("background.js"), { timeout: 20000 });
  const sw = await target.worker();
  await sw.evaluate(() => {
    self.toasts = [];
    chrome.notifications.create = async (id, o) => {
      toasts.push({ id, title: o.title, message: o.message, ctx: o.contextMessage, buttons: o.buttons?.length, avatar: o.iconUrl.startsWith("data:"), silent: o.silent });
      // Never shown for real: even a hidden browser posts to the Windows notification list.
      return id;
    };
  });
  const api = {
    browser,
    sw,
    id: new URL(target.url()).host,
    get: (k) => sw.evaluate(async (k) => (await chrome.storage.local.get(k))[k], k),
    toasts: () => sw.evaluate(() => toasts),
    wait: (text, ms) => until(() => sw.evaluate((t) => toasts.some((x) => x.title.includes(t)), text), ms),
  };
  return api;
}

const forceCheck = () => b.sw.evaluate(() => check({ force: true }).then(() => true));
const acc = async (id = 1000) => (await b.get("accounts"))[id];
let world, close, b, t, n;

function fillNames() {
  const names = ["Milo|milo_builds", "Juniper|juniperjumps", "Captain Waffles|waffle_cap", "Nova|novaskies", "Rook|rookhaven", "Pixel Pete|petepixel", "Hazel|hazelnutz", "Bram|bramblebee"];
  names.forEach((n, i) => (world.people[201 + i] = { displayName: n.split("|")[0], name: n.split("|")[1] }));
}

function fillWorld() {
  fillNames();
  world.people[1000] = { displayName: "Tester", name: "tester_main" };
  world.people[2000] = { displayName: "Alt", name: "tester_alt" };
  world.friends[1000] = new Set([...Array(120).keys()].map((i) => 5000 + i));
  world.friends[2000] = new Set([6000, 6001]);
  world.requests = [{ id: 208, at: Date.now() - 9e6 }];

}

async function signIn(sameSite = "None") {
  world.sameSite = sameSite;
  b = await start();
  const page = await b.browser.newPage();
  await page.goto("https://www.roblox.com/");
  await page.close();
  await b.sw.evaluate(() => { stopLive(); liveRetryAt = 0; return true; });
  await forceCheck();
  if (sameSite === "None") await until(async () => (await b.get("status")).live, 5000);
}

const parts = {
async extras() {
  const day = 86_400_000;
  Object.assign(world.since, { 201: Date.now() - 900 * day, 202: Date.now() - 20 * day, 203: Date.now() - 300 * day });
  world.friends[1000] = new Set([201, 202, 203, 204]);
  await signIn("Lax");
  const namesNow = async () => {
    await b.sw.evaluate(() => checkLock(async () => {
      const accounts = await load("accounts", {});
      accounts[1000].namesNext = 0;
      await chrome.storage.local.set({ accounts });
    }));
    await forceCheck();
  };
  const toastsWith = async (text) => (await b.toasts()).filter((x) => x.title.includes(text));

  // Name changes
  ok((await acc()).names[201].name === "milo_builds" && !(await b.toasts()).length, "first look at names is silent");
  world.people[201] = { displayName: "Milo the Great", name: "milo_builds" };
  await forceCheck();
  ok(!(await b.toasts()).length, "names wait for their turn, not every check asks");
  await namesNow();
  let x = (await b.toasts()).at(-1);
  ok(x?.title === "Milo is now Milo the Great" && x.message === "@milo_builds", "new display name", x?.message);
  world.people[202] = { displayName: "Juniper", name: "juniper2" };
  await namesNow();
  x = (await b.toasts()).at(-1);
  ok(x.title === "Juniper changed their username" && x.message === "@juniperjumps is now @juniper2", "new username", x.message);
  n = (await b.toasts()).length;
  world.people[203] = { displayName: "[ Content Deleted 203 ]", name: "[ Content Deleted 203 ]" };
  world.people[204] = { displayName: "####", name: "novaskies" };
  await namesNow();
  ok((await b.toasts()).length === n, "names Roblox blanked out are no news");
  fillNames();
  world.people[201] = { displayName: "Milo the Great", name: "milo_builds" };
  world.people[202] = { displayName: "Juniper", name: "juniper2" };
  await namesNow();
  ok((await b.toasts()).length === n, "and neither is getting the old name back");
  world.fail["/v1/users"] = 500;
  await namesNow();
  delete world.fail["/v1/users"];
  ok((await acc()).names[201].displayName === "Milo the Great", "a failed look keeps the known names");
  await b.sw.evaluate(() => actions.settings({ patch: { renamed: false } }));
  world.people[204] = { displayName: "Nova Prime", name: "novaskies" };
  await namesNow();
  ok((await b.toasts()).length === n && (await b.get("log")).at(-1).to.displayName === "Nova Prime", "switched off: only in the list");
  await b.sw.evaluate(() => actions.settings({ patch: { renamed: true } }));

  // Friend news goes out before the names are asked for
  await b.sw.evaluate(() => {
    const order = [];
    const realToast = chrome.notifications.create, realFetch = fetch;
    chrome.notifications.create = (...a) => (order.push("alert"), realToast(...a));
    self.fetch = (url, o) => (o?.body?.includes?.("204") && String(url).endsWith("/v1/users") && order.push("names"), realFetch(url, o));
    self.putBack = () => { chrome.notifications.create = realToast; self.fetch = realFetch; return order; };
  });
  world.friends[1000].add(206);
  await namesNow();
  const steps = await b.sw.evaluate(() => putBack());
  ok(steps[0] === "alert" && steps.includes("names"), "friend news doesn't wait for the name check", steps.join());
  world.friends[1000].delete(206);
  await forceCheck();

  // One friend of two accounts
  const bees = async () => (await toastsWith("is now Bee")).length;
  const rename = (displayName) => ((world.people[204] = { displayName, name: "novaskies" }), namesNow());
  await b.sw.evaluate(() => storeLock(async () => {
    const log = await load("log", []);
    const from = { name: "novaskies", displayName: "Nova Prime" };
    log.push({ id: crypto.randomUUID(), account: 2000, user: 204, type: "renamed", at: Date.now(), read: true, from, to: { ...from, displayName: "Bee" } });
    await chrome.storage.local.set({ log });
  }));
  await rename("Bee");
  ok((await bees()) === 0, "a name the other account just told is not told twice");
  await rename("Nova Prime");
  await rename("Bee");
  ok((await bees()) === 1, "but taking it again later is news");
  await rename("Nova Prime");

  // Notes and coming back
  await b.sw.evaluate(() => actions.note({ user: 201, text: "  met in\n DOORS  " }));
  ok((await b.get("notes"))[201] === "met in DOORS", "notes are tidied");
  await b.sw.evaluate(() => actions.note({ user: 202, text: "x".repeat(500) }));
  ok((await b.get("notes"))[202].length === 100, "and kept short");
  await b.sw.evaluate(() => actions.note({ user: 202, text: "   " }));
  ok(!(202 in (await b.get("notes"))), "an empty note is no note");
  world.friends[1000].delete(201);
  await forceCheck();
  x = (await toastsWith("no longer your friend")).at(-1);
  ok(x?.message.endsWith("Note: met in DOORS"), "a lost friend's alert shows the note", x?.message.replace("\n", " / "));
  world.friends[1000].add(201);
  await forceCheck();
  ok((await toastsWith("Milo the Great is your friend again")).length === 1, "coming back is told apart from a new friend");
  world.friends[1000].delete(201);
  await forceCheck();
  await b.sw.evaluate(() => storeLock(async () => {
    const past = await load("past", {});
    past[1000][201] -= 95 * 86_400_000;
    await chrome.storage.local.set({ past });
  }));
  world.friends[1000].add(201);
  await forceCheck();
  x = (await toastsWith("friend again")).at(-1);
  ok(x.message.startsWith("Back after 3 months · @milo_builds"), "with how long they were gone", x.message.replace("\n", " / "));
  world.friends[1000].add(205);
  await forceCheck();
  ok((await toastsWith("You and Rook are now friends")).length === 1, "a new friend is still a new friend");
  // An update from 1.0 only has the list to go by.
  world.friends[1000].delete(205);
  await forceCheck();
  await b.sw.evaluate(() => storeLock(() => chrome.storage.local.remove("past")));
  world.friends[1000].add(205);
  await forceCheck();
  ok((await toastsWith("Rook is your friend again")).length === 1, "people who left before the update count too");
  world.friends[1000].delete(205);
  await forceCheck();
  await b.sw.evaluate(() => actions.clear());
  world.friends[1000].add(205);
  await forceCheck();
  ok((await toastsWith("Rook is your friend again")).length === 1, "clearing the activity forgets who left");
  ok((await b.get("notes"))[201] === "met in DOORS", "but keeps the notes");

  // The popup
  const p = await b.browser.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await p.setViewport({ width: 380, height: 560 });
  await p.goto(`chrome-extension://${b.id}/popup.html`);
  await p.click("[data-tab=friends]");
  const list = () => p.$$eval("#people strong", (all) => all.map((e) => e.textContent).join());
  await until(async () => (await list()).includes("Rook"), 4000);
  const sorted = async (by) => (await p.click(`[data-sort=${by}]`), await sleep(300), list());
  ok((await sorted("oldest")) === "Captain Waffles,Juniper,Milo the Great,Rook,Nova Prime", "oldest first", await list());
  ok((await sorted("newest")).startsWith("Rook"), "newest first", await list());
  ok((await sorted("name")) === "Captain Waffles,Juniper,Milo the Great,Nova Prime,Rook", "by name", await list());
  await p.reload();
  await p.click("[data-tab=friends]");
  await sleep(500);
  ok((await p.$eval("[data-sort=name]", (e) => e.getAttribute("aria-pressed"))) === "true", "the choice is remembered");
  await p.click('[data-key="note-people-202"]');
  await p.keyboard.type("builds ships");
  await forceCheck();
  await b.sw.evaluate(() => actions.star({ account: 1000, user: 204, on: true }));
  await sleep(400);
  await p.keyboard.type(" with me");
  ok((await p.$eval(".noting input", (e) => e.value)) === "builds ships with me", "typing survives updates in the background");
  ok((await until(async () => (await b.get("notes"))[202] === "builds ships with me", 2000)) >= 0, "and saves by itself");
  await p.keyboard.press("Enter");
  await sleep(400);
  ok(!(await p.$(".noting")) && (await p.$$eval("#people .memo", (all) => all.length)) === 1 + 1, "Enter closes it and the note shows");
  await p.click('[data-key="note-people-203"]');
  await p.keyboard.type("temp");
  await p.click('[data-key="star-203"]');
  await sleep(500);
  ok((await b.get("stars"))[1000].includes(203) && !(await p.$(".noting")), "a click elsewhere closes the note and still counts");
  await p.click('[data-key="note-people-203"]');
  await p.keyboard.type("one");
  await p.click('[data-key="note-people-204"]');
  await sleep(500);
  ok((await p.$$(".noting")).length === 1 && (await p.$eval(".noting input", (e) => e.value)) === "", "another pen moves the note box, never a second one");
  await p.click('[data-key="note-people-204"]');
  await sleep(500);
  ok(!(await p.$(".noting")), "the same pen closes it");
  await p.type("#search", "ships");
  ok((await list()) === "Juniper", "search looks in the notes too");
  await p.click("[data-tab=activity]");
  await sleep(300);
  await p.click("[data-filter=renamed]");
  await p.screenshot({ path: path.join(OUT, "extras-activity.png") });
  await p.click("[data-filter=all]");
  await b.sw.evaluate(() => actions.note({ user: 205, text: "old rival" }));
  await sleep(300);
  await p.focus("#log .pen");
  const penKey = await p.evaluate(() => document.activeElement.dataset.key);
  await p.keyboard.press("Enter");
  await p.keyboard.type("!");
  await p.keyboard.press("Enter");
  await sleep(400);
  ok((await p.evaluate(() => document.activeElement.dataset.key)) === penKey, "closing a note in Activity gives the focus back");

  // Clear, right on the page
  const label = () => p.$eval("#log .clear", (e) => e.textContent);
  ok((await label()) === "Clear all" && (await p.$$("#log .clear")).length === 1, "Activity has one Clear button");
  await p.click("#log .clear", { count: 2 });
  await sleep(300);
  ok((await b.get("log")).length > 0 && (await label()) === "Click again to clear", "a double click only asks");
  await p.screenshot({ path: path.join(OUT, "extras-clear.png") });
  await b.sw.evaluate(() => actions.star({ account: 1000, user: 205, on: true }));
  await sleep(300);
  ok((await label()) === "Click again to clear", "the question survives a redraw");
  await sleep(3000);
  ok((await label()) === "Clear all", "and goes away by itself");
  await p.click("#log .clear");
  await sleep(600);
  await p.click("#log .clear");
  ok((await until(async () => !(await b.get("log")).length, 2000)) >= 0, "the second click clears the list");
  await sleep(300);
  ok(!(await p.$("#log .clear")) && (await p.$eval("#log", (e) => e.textContent)).includes("Nothing yet"), "an empty list has no Clear button");
  ok(Object.keys(await b.get("notes")).length > 0, "clearing keeps the notes");
  ok(!errors.length, "no errors in the popup", errors.join(" | "));
},
async pace() {
  world.friends[1000] = new Set([201, 202, 203]);
  await signIn("Lax");
  await sleep(1500);
  const COUNT = "/v1/my/friends/count";
  const LIST = "/v1/users/1000/friends/find";
  const during = async (ms, path = COUNT) => {
    const before = world.hits[path] ?? 0;
    await sleep(ms);
    return (world.hits[path] ?? 0) - before;
  };
  const setPace = (every) => b.sw.evaluate((every) => actions.settings({ patch: { every } }), every);
  let looks = await during(20500);
  ok(looks >= 1 && looks <= 3, "10 seconds unless changed", `${looks} in 20 s`);

  await setPace(1);
  await sleep(1000);
  await b.sw.evaluate(() => {
    self.writes = 0;
    chrome.storage.onChanged.addListener((c) => c.accounts && writes++);
  });
  looks = await during(10000);
  const writes = await b.sw.evaluate(() => writes);
  ok(looks >= 8 && looks <= 11, "every second", `${looks} in 10 s`);
  ok(writes <= 1, "nothing new, nothing written", `${writes} writes`);
  world.friends[1000].add(204);
  t = await b.wait("You and Nova", 6000);
  ok(t >= 0 && t < 2500, "news within about a second", `${t} ms`);
  world.requests.unshift({ id: 205, at: Date.now() });
  t = await b.wait("Rook sent you a friend request", 6000);
  ok(t >= 0 && t < 2500, "requests too", `${t} ms`);

  // The count is ahead of the list for longer than a few quick looks
  world.hideFromList.add(206);
  world.friends[1000].add(206);
  const lists = await during(8000, LIST);
  ok(lists <= 3, "a slow list isn't asked for every second", `${lists} in 8 s`);
  world.hideFromList.clear();
  t = await b.wait("are now friends", 100);
  n = (await acc()).friends.includes(206);
  ok(!n, "not there yet");
  t = await until(async () => (await acc()).friends.includes(206), 15000);
  ok(t >= 0, "and is still caught when it shows up", `${t} ms`);

  world.fail = { "friends/find": 500 };
  world.friends[1000].delete(206);
  const tries = await during(12000, LIST);
  ok(tries <= 3, "a broken list isn't hammered", `${tries} in 12 s`);
  world.fail = {};
  t = await until(async () => !(await acc()).friends.includes(206), 25000);
  ok(t >= 0, "and is read once it works again", `${t} ms`);
  await until(async () => !(await b.sw.evaluate(() => failures)), 12000);

  // Roblox says slow down
  world.fail = { "my/friends/count": 429 };
  await sleep(2500);
  world.fail = {};
  ok(await b.sw.evaluate(() => pace() === 10), "slows to 10 seconds when Roblox is busy");
  ok((await until(async () => (await b.get("status")).eased, 12000)) >= 0, "and the popup knows");
  looks = await during(9000);
  ok(looks <= 2, "really slower", `${looks} in 9 s`);
  const p = await b.browser.newPage();
  await p.setViewport({ width: 380, height: 560 });
  await p.goto(`chrome-extension://${b.id}/popup.html`);
  await sleep(400);
  const line = () => p.$eval("#status span", (e) => e.textContent);
  ok((await line()) === "Roblox is busy, checking every 10s", "it says so", await line());
  await b.sw.evaluate(() => (easedUntil = 0));
  ok((await until(async () => !(await b.get("status")).eased, 12000)) >= 0, "and goes back to full speed after a while");

  // The slider
  await p.click("[data-tab=settings]");
  await sleep(300);
  const now = () => p.$eval("#pace-now", (e) => e.textContent);
  ok((await now()) === "1 second" && (await p.$eval("#pace", (e) => e.value)) === "1", "slider shows the setting", await now());
  ok((await p.$eval("#pace-note", (e) => e.textContent)).startsWith("Uses more"), "fast settings explain themselves");
  await p.$eval("#pace", (e) => e.scrollIntoView({ block: "center" }));
  await p.screenshot({ path: path.join(OUT, "pace.png") });
  await p.focus("#pace");
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("ArrowRight");
  await sleep(400);
  ok((await b.get("settings")).every === 3 && (await now()) === "3 seconds" && (await line()).startsWith("Checking every 3s"), "arrow keys move it", `${await now()}, ${await line()}`);
  const box = await (await p.$("#pace")).boundingBox();
  await p.mouse.move(box.x + 30, box.y + box.height / 2);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await sleep(1500);
  const halfway = await now();
  await p.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 5 });
  await p.mouse.up();
  await sleep(400);
  ok(/^(29|3[0-2]) seconds$/.test(halfway), "dragging isn't undone by updates", halfway);
  ok((await now()) === "1 minute" && (await b.get("settings")).every === 60, "all the way is a minute", await now());
  await p.close();
  looks = await during(75000);
  ok(looks >= 1 && looks <= 2, "a minute really is a minute", `${looks} in 75 s`);
  for (const [bad, good] of [[0, 10], [-3, 1], [999, 60], ["x", 10], [null, 10], [2.4, 2]]) {
    await setPace(bad);
    const got = (await b.get("settings")).every;
    if (got !== good) ok(false, `odd value ${bad}`, got);
  }
  ok(true, "odd values are tidied");
  await b.sw.evaluate(() => { every = 1; easedUntil = Date.now() + 60_000; return setStatus({ eased: true }); });
  await setPace(60);
  ok(!(await b.get("status")).eased, "a new setting clears the busy message");

  // On the live feed only favorites need looking up
  await setPace(1);
  await b.browser.close();
  await signIn();
  ok((await b.get("status")).live && (await b.sw.evaluate(() => every)) === 1, "the setting survives a restart");
  await sleep(1000);
  looks = await during(12000);
  ok(looks <= 1, "live and no favorites: no extra looks", `${looks} in 12 s`);
  await b.sw.evaluate(() => actions.star({ account: 1000, user: 201, on: true }));
  await sleep(1000);
  looks = await during(16000, "/v1/users/1000/friends/online");
  ok(looks >= 2 && looks <= 4, "live with favorites: every 5 seconds", `${looks} in 16 s`);
},
async live() {
  b = await start();
  ok((await until(async () => (await b.get("status"))?.signedIn === false, 8000)) >= 0, "signed out is noticed, nothing crashes");
  await b.browser.close();
  await signIn();
  ok((await b.get("status")).live, "live feed connects");
  ok((await acc()).friends.length === 120, "all pages of friends read, -1 ignored", (await acc()).friends.length);
  ok((await b.toasts()).length === 0, "first run is silent");
  await sleep(500);
  const lists = world.hits["/v1/users/1000/friends/find"];
  // Live
  world.requests.unshift({ id: 201, at: Date.now(), mutual: ["a", "b", "c"] });
  world.push("FriendshipRequested", 201);
  let t = await b.wait("Milo sent you a friend request", 5000);
  ok(t >= 0, "live: friend request", `${t} ms`);
  const first = (await b.toasts()).at(-1);
  ok(first.avatar && first.buttons === 2 && first.message.includes("3 mutual friends"), "request alert has picture, buttons, mutuals", first.message);
  world.friends[1000].add(202);
  world.push("FriendshipCreated", 202);
  t = await b.wait("You and Juniper are now friends", 5000);
  ok(t >= 0, "live: new friend", `${t} ms`);
  world.friends[1000].delete(202);
  world.push("FriendshipDestroyed", 202);
  t = await b.wait("Juniper is no longer your friend", 5000);
  ok(t >= 0, "live: lost friend", `${t} ms`);

  ok(world.hits["/v1/users/1000/friends/find"] === lists, "live events don't download the whole list");

  // The list lags behind the feed
  world.push("FriendshipCreated", 203);
  await sleep(1200);
  world.friends[1000].add(203);
  t = await b.wait("You and Captain Waffles", 9000);
  ok(t >= 0, "feed is ahead of the list, still caught", `${t} ms`);

  // Accept from the alert
  await b.sw.evaluate(async () => {
    const e = (await chrome.storage.local.get("log")).log.find((x) => x.user === 201 && x.type === "request");
    await onToast(`event:${e.id}`, 0);
  });
  await sleep(1000);
  ok(world.posts.includes("accept:201"), "Accept button works (with Roblox's token step)");
  ok(!(await b.toasts()).some((x) => x.title.includes("You and Milo")), "no echo alert for a request I just accepted");
  ok((await b.get("log")).some((e) => e.user === 201 && e.type === "added"), "but it is in the activity list");

  // Many at once
  n = (await b.toasts()).length;
  for (let i = 0; i < 9; i++) world.friends[1000].add(7000 + i);
  await b.sw.evaluate(() => check({ force: true }).then(() => true));
  await sleep(500);
  ok((await b.toasts()).length === n + 1, "nine at once become one alert", (await b.toasts()).at(-1).title);

  // Feed down: only the 30 s timer is left
  world.wsDown = true;
  world.dropSockets();
  await until(async () => !(await b.get("status")).live, 5000);
  await sleep(500);
  world.friends[1000].delete(7000);
  t = await b.wait("User 7000 is no longer", 30000);
  ok(t >= 0 && t < 15000, "live feed down: quick checks catch it", `${t} ms`);

  world.wsDown = false;
  await b.sw.evaluate(() => { liveRetryAt = 0; });
  t = await until(async () => (await b.get("status")).live, 40000);
  ok(t >= 0, "live feed comes back by itself", `${t} ms`);

},

async faults() {
  await signIn();
  world.friends[1000].add(203);
  await forceCheck();
  // Bad answers
  n = (await b.toasts()).length;
  for (const id of [5001, 5002]) world.hideFromList.add(id);
  await b.sw.evaluate(() => check({ force: true }).then(() => true));
  ok((await b.toasts()).length === n && (await acc()).friends.includes(5001), "friends missing from a bad list are not reported");
  world.hideFromList.clear();
  world.fail["friends/find"] = 500;
  await b.sw.evaluate(() => check({ force: true }).then(() => true));
  ok((await b.toasts()).length === n && (await acc()).friends.length === 121, "server error keeps the old list");
  world.fail = {};
  const saved = world.requests;
  world.requests = [];
  await b.sw.evaluate(() => check({ force: true }).then(() => true));
  world.requests = saved;
  await b.sw.evaluate(() => check({ force: true }).then(() => true));
  ok((await b.toasts()).filter((x) => x.title.includes("Bram")).length === 0, "old requests don't alert again after an empty answer");

  world.requests.unshift({ id: 206, at: Date.now() });
  world.requestLag = 1;
  await b.sw.evaluate(() => check().then(() => true));
  await sleep(2100);
  await b.sw.evaluate(() => check().then(() => true));
  ok((await b.wait("Pixel Pete sent you", 1000)) >= 0, "request list behind its count, caught on the next look");

  n = (await b.toasts()).length;
  for (let i = 0; i < 60; i++) world.hideFromList.add(5030 + i);
  await forceCheck();
  await b.sw.evaluate(async () => {
    const { accounts } = await chrome.storage.local.get("accounts");
    accounts[1000].holeSince = Date.now() - 11 * 60000;
    await chrome.storage.local.set({ accounts });
  });
  world.fail = { "friends/statuses": 500 };
  await forceCheck();
  world.fail = {};
  await forceCheck();
  ok((await b.toasts()).length === n && (await acc()).friends.includes(5040), "60 friends missing from a bad list: no false alarm");
  world.hideFromList.clear();

  world.fail = { "friends/find": 500 };
  await b.sw.evaluate(() => actions.star({ account: 1000, user: 203, on: true }));
  await b.sw.evaluate(() => chrome.storage.local.remove("online"));
  await forceCheck();
  ok((await b.get("online"))?.account === 1000, "friend list broken: the online check still runs");

  world.fail = { "friends/find": 429 };
  await forceCheck();
  world.fail = {};
  world.friends[1000].add(205);
  world.push("FriendshipCreated", 205);
  t = await b.wait("You and Rook", 5000);
  ok(t >= 0, "friend list rate-limited, live alerts still work", `${t} ms`);
  await b.sw.evaluate(() => restUntil.clear());

  world.fail = { cdn: 1, "avatar-headshot": 500 };
  world.friends[1000].add(204);
  world.push("FriendshipCreated", 204);
  t = await b.wait("You and Nova", 5000);
  ok(t >= 0, "picture server down, alert still shows", `${t} ms`);
  world.fail = {};

  await b.sw.evaluate(() => {
    self.keep = chrome.notifications.create;
    chrome.notifications.create = async () => { throw new Error("blocked"); };
  });
  world.friends[1000].add(206);
  world.push("FriendshipCreated", 206);
  const listed = await until(async () => (await b.get("log")).some((e) => e.user === 206 && e.type === "added"), 4000);
  await forceCheck();
  ok(listed >= 0 && (await b.get("status")).error === null && !(await b.get("outbox")).length, "alerts blocked by the system: checks go on, change is listed");
  await b.sw.evaluate(() => { chrome.notifications.create = self.keep; });

  world.people[5003] = { displayName: "Gone Guy", name: "gone_guy", banned: true };
  world.friends[1000].delete(5003);
  world.push("FriendshipDestroyed", 5003);
  t = await b.wait("Gone Guy left your friends list", 5000);
  ok(t >= 0, "banned account is worded differently", (await b.toasts()).at(-1).message);

  world.fail = { "friends/statuses": 404 };
  world.friends[1000].delete(5004);
  world.push("FriendshipDestroyed", 5004);
  t = await b.wait("User 5004", 45000);
  ok(t >= 0, "status check gone from Roblox, removal still found by a second look", `${t} ms`);
  world.fail = {};

},

async accounts() {
  // Lax cookie: the live feed is refused, so this part runs on quick checks.
  await signIn("Lax");
  world.requests.unshift({ id: 201, at: Date.now() });
  t = await b.wait("Milo sent you a friend request", 20000);
  ok(t >= 0 && t < 13000, "no live feed: request found by quick checks", `${t} ms`);
  // Second account
  world.me = 2000;
  await b.sw.evaluate(() => check({ force: true }).then(() => true));
  ok((await acc(2000))?.friends.length === 2, "second account gets its own list");
  world.friends[1000].delete(5010);
  await b.sw.evaluate(async () => {
    const { accounts } = await chrome.storage.local.get("accounts");
    accounts[1000].lastTry = 0;
    await chrome.storage.local.set({ accounts });
    await check();
  });
  t = await b.wait("User 5010 is no longer", 5000);
  ok(t >= 0 && (await b.toasts()).at(-1).ctx?.includes("tester_main"), "other account is watched too", (await b.toasts()).at(-1).ctx);
  n = (await b.toasts()).length;
  world.blank.add(5011);
  await b.sw.evaluate(async () => {
    const { accounts } = await chrome.storage.local.get("accounts");
    accounts[1000].lastTry = 0;
    await chrome.storage.local.set({ accounts });
    await check();
  });
  ok((await b.toasts()).length === n && (await acc()).friends.includes(5011), "friend blanked out on the other account is not reported lost");
  world.blank.clear();
  world.fail = { "users/1000/friends": 403 };
  await b.sw.evaluate(async () => {
    const { accounts } = await chrome.storage.local.get("accounts");
    accounts[1000].lastTry = 0;
    await chrome.storage.local.set({ accounts });
    await check({ force: true });
  });
  ok((await b.get("status")).error === null, "a blocked other account doesn't break the main one");
  world.fail = {};
  world.me = 1000;
  await b.sw.evaluate(() => check({ force: true }).then(() => true));

  // Switch accounts in the middle of a check
  const kept = (await acc(1000)).friends.length;
  world.friends[1000].add(207);
  const mixed = await b.sw.evaluate(() => {
    const real = getMe;
    let calls = 0;
    getMe = async () => (++calls === 2 ? ((getMe = real), { id: 2000, name: "tester_alt" }) : real());
    return check({ force: true }).then(async () => {
      const { accounts, log } = await chrome.storage.local.get(["accounts", "log"]);
      return { friends: accounts[1000].friends.length, told: log.some((e) => e.user === 207) };
    });
  });
  ok(mixed.friends === kept && !mixed.told, "account switched mid-check: nothing gets mixed up");
  ok((await b.wait("You and Hazel", 15000)) >= 0, "and the change is found on the next check");

  // Settings
  await b.sw.evaluate(() => actions.settings({ patch: { removed: false } }));
  n = (await b.toasts()).length;
  world.friends[1000].delete(5020);
  await b.sw.evaluate(() => check({ force: true }).then(() => true));
  await sleep(300);
  ok((await b.toasts()).length === n && (await b.get("log")).some((e) => e.user === 5020), "turned-off kind is logged without a pop-up");
  await b.sw.evaluate(() => actions.settings({ patch: { removed: true } }));

  // Browser closed, things happen, browser opens
  await b.browser.close();
  world.friends[1000].add(205);
  world.requests.unshift({ id: 206, at: Date.now() });
  b = await start();
  t = await until(async () => (await b.get("log")).some((e) => e.user === 205) && (await b.get("log")).some((e) => e.user === 206), 15000);
  ok(t >= 0, "changes made while the browser was closed show at startup", `${t} ms`);
  ok((await b.sw.evaluate(() => chrome.alarms.get("tick")))?.periodInMinutes === 0.5, "timer exists after a restart");

},

async social() {
  const day = 86400e3;
  for (const id of [201, 202, 203]) world.friends[1000].add(id);
  world.since[5005] = Date.now() - 250 * day;
  await signIn();
  await until(async () => { await forceCheck(); return Object.keys((await acc()).met ?? {}).length >= 123; }, 8000);
  ok((await acc()).met[5005] > 0, "friendship dates are learned in batches", Object.keys((await acc()).met).length);
  world.friends[1000].delete(5005);
  world.push("FriendshipDestroyed", 5005);
  await b.wait("User 5005 is no longer", 4000);
  ok((await b.toasts()).at(-1).message.startsWith("Friends for 8 months"), "lost friend says how long it lasted", (await b.toasts()).at(-1).message);

  const look = () => b.sw.evaluate(async () => {
    const { online } = await chrome.storage.local.get("online");
    if (online) await chrome.storage.local.set({ online: { ...online, at: Date.now() - 31000 } });
    await check({ online: true });
    return true;
  });
  // Pretend a favorite has been offline for ten minutes.
  const longAgo = () => b.sw.evaluate(async () => {
    const { online } = await chrome.storage.local.get("online");
    for (const s of Object.values(online.seen)) Object.assign(s, { online: Date.now() - 6e5, playing: Date.now() - 6e5 });
    await chrome.storage.local.set({ online });
  });
  world.presence[201] = { type: 2, game: "Tower of Tests", place: 77, server: "abc-1" };
  await b.sw.evaluate(() => actions.star({ account: 1000, user: 201, on: true }));
  await b.sw.evaluate(() => actions.star({ account: 1000, user: 202, on: true }));
  n = (await b.toasts()).length;
  await look();
  ok((await b.toasts()).length === n, "just starred: current state is not news");
  delete world.presence[201];
  await look();
  world.presence[201] = { type: 2, game: "Tower of Tests", place: 77, server: "abc-1" };
  await look();
  ok((await b.toasts()).length === n, "a short dropout doesn't alert again");
  await longAgo();
  world.presence[202] = { type: 1 };
  world.presence[203] = { type: 2, game: "Not starred", place: 1, server: "x" };
  await look();
  const got = (await b.toasts()).slice(n);
  ok(got.length === 2 && got.some((x) => x.title === "Milo is playing" && x.message === "Tower of Tests" && x.buttons === 2) && got.some((x) => x.title === "Juniper is online"), "favorites: playing and online alerts, others stay quiet", got.map((x) => x.title).join(" / "));
  await longAgo();
  await b.sw.evaluate(() => actions.settings({ patch: { playing: false } }));
  await look();
  ok((await b.toasts()).at(-1).title.endsWith("is online") && (await b.toasts()).some((x) => x.title === "Milo is online"), "game alerts off: going straight into a game still counts as online");
  await b.sw.evaluate(() => actions.settings({ patch: { playing: true } }));
  world.presence[201] = { type: 2, game: "Obby Two", place: 78, server: "abc-2" };
  await look();
  ok((await b.toasts()).at(-1).message === "Obby Two", "switching games alerts");
  const toastId = (await b.toasts()).at(-1).id;
  await b.sw.evaluate((id) => onToast(id, 0), toastId);
  const joined = await b.browser.waitForTarget((x) => x.url().includes("/games/start"), { timeout: 4000 }).catch(() => null);
  ok(joined?.url().includes("placeId=78&gameInstanceId=abc-2"), "Join opens the right server", joined?.url());

  // Hold while playing
  await b.sw.evaluate(() => actions.settings({ patch: { hold: true } }));
  world.presence[1000] = { type: 2 };
  n = (await b.toasts()).length;
  world.friends[1000].add(204);
  world.push("FriendshipCreated", 204);
  await until(async () => (await b.get("log")).some((e) => e.user === 204), 4000);
  await sleep(500);
  ok((await b.toasts()).length === n, "held while I'm in a game");
  world.presence[1000] = { type: 1 };
  await forceCheck();
  ok((await b.wait("You and Nova", 2000)) >= 0, "and shown after I leave it");
  await b.sw.evaluate(() => actions.settings({ patch: { hold: false, snoozeUntil: Date.now() + 1e6 } }));
  n = (await b.toasts()).length;
  world.friends[1000].add(206);
  world.push("FriendshipCreated", 206);
  await until(async () => (await b.get("log")).some((e) => e.user === 206), 4000);
  await sleep(300);
  ok((await b.toasts()).length === n && !(await b.get("outbox")).length, "snoozed: logged, no pop-up");

  world.fail = { "friends/online": 404, "profile-insights": 500, "presence/users": 500 };
  await look();
  world.friends[1000].delete(206);
  await b.sw.evaluate(() => actions.settings({ patch: { snoozeUntil: 0, hold: true } }));
  world.push("FriendshipDestroyed", 206);
  ok((await b.wait("Pixel Pete is no longer", 4000)) >= 0, "online, dates and presence all broken: friend alerts still work");
  world.fail = {};

  const p = await b.browser.newPage();
  await p.setViewport({ width: 380, height: 560 });
  await p.goto(`chrome-extension://${b.id}/popup.html`);
  await p.click("[data-tab=friends]");
  await until(() => p.evaluate(() => document.querySelectorAll("#people .item").length > 100), 4000);
  await p.focus('[data-key="star-203"]');
  await p.evaluate(() => draw());
  ok((await p.evaluate(() => document.activeElement.dataset.key)) === "star-203", "keyboard focus survives a redraw");
  await p.type("#search", "@juniperj");
  ok((await p.$$eval("#people strong", (x) => x.map((e) => e.textContent).join())) === "Juniper", "friend search finds by username");
  // Press, let an update arrive, release: the click must still count.
  await sleep(300);
  const spot = await p.evaluate(() => { const r = document.querySelector("#people .star").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await p.mouse.move(...spot);
  await p.mouse.down();
  await b.sw.evaluate(() => chrome.storage.local.set({ poke: Date.now() }));
  await sleep(300);
  await p.mouse.up();
  await until(async () => (await b.get("stars"))[1000].length === 1, 2000);
  ok(!(await b.get("stars"))[1000].includes(202), "star button switches off");
  await p.evaluate(() => { window.saved = null; const real = URL.createObjectURL; URL.createObjectURL = (x) => { window.saved = x; return real(x); }; HTMLAnchorElement.prototype.click = () => {}; });
  await p.click("[data-tab=settings]");
  await p.evaluate(() => document.querySelector("#save").click());
  const csv = await p.evaluate(() => window.saved.text());
  ok(csv.includes('"No longer your friend","User 5005","user_5005","5005"'), "history file has the events", `${csv.split("\n").length - 1} rows`);
  await p.close();
},

async looks() {
  for (const id of [201, 202, 203, 204, 205]) { world.friends[1000].add(id); world.since[id] = Date.now() - (id - 200) * 90 * 86400e3; }
  world.friends[1000] = new Set([...world.friends[1000]].slice(-60));
  world.presence = { 201: { type: 2, game: "Tower of Tests", place: 7, server: "a" }, 202: { type: 1 }, 203: { type: 3 }, 5118: { type: 2, game: "A Very Long Experience Name That Goes On", place: 8, server: "b" } };
  await signIn();
  // Pictures of the popup
  world.requests.unshift({ id: 207, at: Date.now() - 1000, mutual: ["a"] });
  world.requests = world.requests.filter((r) => r.id !== 206).concat({ id: 206, at: Date.now() - 4e5 });
  await b.sw.evaluate(async () => {
    const h = 3600e3, now = Date.now();
    const mk = (type, user, ago, x = {}) => ({ id: crypto.randomUUID(), account: 1000, user, type, at: now - ago, read: ago > h, ...x });
    await actions.star({ account: 1000, user: 201, on: true });
    await chrome.storage.local.set({ log: [mk("removed", 208, 30 * h), mk("added", 205, 27 * h), mk("removed", 204, 26 * h, { gone: true }), mk("added", 203, 5 * h), mk("removed", 202, 2 * h, { since: now - 9 * h, met: now - 5000 * h }), mk("request", 206, 7e5), mk("request", 207, 1e4)] });
    await check({ force: true });
  });
  for (const scheme of ["dark", "light"]) {
    for (const tab of ["activity", "friends", "requests", "settings"]) {
      const p = await b.browser.newPage();
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      await p.setViewport({ width: 380, height: 560, deviceScaleFactor: 2 });
      await p.emulateMediaFeatures([{ name: "prefers-color-scheme", value: scheme }]);
      await p.goto(`chrome-extension://${b.id}/popup.html`);
      await sleep(600);
      await p.click(`[data-tab=${tab}]`);
      await sleep(400);
      await p.screenshot({ path: path.join(OUT, `${tab}-${scheme}.png`) });
      if (tab === "settings") {
        await p.evaluate(() => document.querySelector("#settings").scrollTo(0, 9999));
        await p.screenshot({ path: path.join(OUT, `settings2-${scheme}.png`) });
      }
      const cut = await p.evaluate(() => [...document.querySelectorAll("section.on *, header *, nav *")].filter((e) => e.children.length === 0 && e.scrollWidth > e.clientWidth + 1 && e.clientWidth && !e.closest(".words small")).map((e) => e.textContent));
      ok(!errors.length && !cut.length, `popup ${tab} ${scheme}: no errors, no cut text`, [...errors, ...cut].join("; "));
      await p.close();
    }
  }
},

// Random friend changes while Roblox misbehaves. Every alert must match something that happened.
async chaos(mode) {
  let seed = Number(process.env.SEED) || Date.now() % 1e6;
  console.log(`chaos seed ${seed}`);
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (list) => list[Math.floor(random() * list.length)];
  await signIn(mode);
  const start = new Set(world.friends[1000]);
  const pool = [...[...start].slice(0, 20), ...Array.from({ length: 20 }, (_, i) => 8000 + i)];
  const asked = new Set();
  const paths = ["friends/find", "friends/statuses", "friends/count", "friend-requests/count", "friends/requests", "avatar-headshot", "profile-insights", "users/authenticated", "cdn"];
  let changes = 0;
  const flips = new Map();
  const end = Date.now() + 45000;
  while (Date.now() < end) {
    const what = random();
    const id = pick(pool);
    if (what < 0.45) {
      const had = world.friends[1000].has(id);
      had ? world.friends[1000].delete(id) : world.friends[1000].add(id);
      changes++;
      flips.set(id, (flips.get(id) ?? 0) + 1);
      if (random() < 0.7) world.push(had ? "FriendshipDestroyed" : "FriendshipCreated", id);
    } else if (what < 0.55) {
      const from = 9000 + asked.size;
      asked.add(from);
      world.requests.unshift({ id: from, at: Date.now() });
      if (random() < 0.7) world.push("FriendshipRequested", from);
    } else if (what < 0.75) world.fail = { [pick(paths)]: pick([500, 429, 403, 404]) };
    else if (what < 0.85) world.fail = {};
    else if (what < 0.9) world.hideFromList = new Set(Array.from({ length: Math.ceil(random() * 80) }, () => pick([...start])));
    else if (what < 0.95) world.hideFromList.clear();
    else world.dropSockets();
    await sleep(100 + random() * 700);
  }
  world.fail = {};
  world.hideFromList.clear();
  const same = async () => {
    const now = (await acc()).friends;
    return now.length === world.friends[1000].size && now.every((x) => world.friends[1000].has(x));
  };
  t = await until(async () => {
    await b.sw.evaluate(async () => {
      restUntil.clear();
      // Skip the two minute wait after somebody leaves.
      const { accounts } = await chrome.storage.local.get("accounts");
      if (accounts[1000]?.justLeft) accounts[1000].justLeft = {};
      await chrome.storage.local.set({ accounts });
      await check({ force: true });
      return true;
    });
    return same();
  }, 20000, 500);
  ok(t >= 0, "chaos: ends with exactly the right friends list", `${changes} changes`);
  await sleep(1000);
  const log = await b.get("log");
  const state = new Map(pool.map((id) => [id, start.has(id)]));
  const wrong = log.filter((e) => {
    if (e.type === "request") return !asked.has(e.user);
    const was = state.get(e.user);
    state.set(e.user, e.type === "added");
    flips.set(e.user, (flips.get(e.user) ?? 0) - 1);
    if (flips.get(e.user) < 0) return true;
    return was === undefined || was === (e.type === "added");
  });
  ok(!wrong.length, "chaos: no false or doubled friend alerts", `${log.length} alerts${wrong.length ? ", wrong: " + JSON.stringify(wrong.slice(0, 3)) : ""}`);
  const requests = log.filter((e) => e.type === "request").map((e) => e.user);
  ok(requests.length === asked.size && new Set(requests).size === asked.size, "chaos: every friend request exactly once", `${requests.length} of ${asked.size}`);
  ok(!(await b.get("outbox")).length, "chaos: no alert left undelivered");
},

// No debugger attached here, since that alone would keep the worker awake.
async awake(mode) {
  const { spawn } = require("node:child_process");
  {
    world.sameSite = mode;
    world.hits = {};
    world.seen = [];
    const args = ["--headless=new", `--user-data-dir=${PROFILE}-${mode}`, `--load-extension=${EXT}`, "--no-first-run",
      `--host-resolver-rules=MAP *.roblox.com 127.0.0.1:${PORT},MAP *.rbxcdn.com 127.0.0.1:${PORT}`, "--ignore-certificate-errors", "https://www.roblox.com/"];
    fs.rmSync(`${PROFILE}-${mode}`, { recursive: true, force: true });
    const chrome = spawn(await puppeteer.executablePath(), args, { stdio: "ignore" });
    if (mode === "None") {
      const up = await until(() => world.sockets.size > 0, 40000);
      const socket = [...world.sockets][0];
      await sleep(40000);
      ok(up >= 0 && world.sockets.has(socket), "worker stays awake on the live feed alone (40 s, same connection)");
    } else {
      await until(() => world.hits["/v1/my/friends/count"], 40000);
      const before = world.hits["/v1/my/friends/count"];
      await sleep(42000);
      const looks = world.hits["/v1/my/friends/count"] - before;
      ok(looks >= 4, "worker keeps doing quick checks without the feed (42 s)", `${looks} checks`);
    }
    const gone = new Promise((r) => chrome.once("exit", r));
    chrome.kill();
    await gone;
  }
},
};

(async () => {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  ({ world, close } = await fakeRoblox(PORT));
  fillWorld();
  if (PART.startsWith("awake")) await parts.awake(PART === "awake-feed" ? "None" : "Lax");
  else if (PART.startsWith("chaos")) await parts.chaos(PART === "chaos-feed" ? "None" : "Lax");
  else await parts[PART]();
  await b?.browser.close();
  close();
  console.log(bad ? `${PART}: ${bad} FAILED` : `${PART}: ALL PASSED`);
  process.stdout.write("", () => process.exit(bad ? 1 : 0));
})().catch((e) => {
  console.error(`${PART} broke:`, e);
  process.exit(1);
});
