const $ = (sel) => document.querySelector(sel);
const ask = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);
const openTab = (path) => chrome.tabs.create({ url: `https://www.roblox.com/${path}` });

const ICONS = {
  request: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-4.4 0-8 2.2-8 5v3h16v-3c0-2.8-3.6-5-8-5Z",
  added: "M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6V4Z",
  removed: "M4 10h16v4H4z",
};
const STAR = "m12 3 2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2l-5.6 3.1 1.2-6.3L3 9.6l6.3-.8L12 3Z";
const BELL = "M12 2a7 7 0 0 0-7 7v5l-2 3v1h18v-1l-2-3V9a7 7 0 0 0-7-7Zm-3 18a3 3 0 0 0 6 0H9Z";

const DEFAULTS = { enabled: true, request: true, added: true, removed: true, online: true, playing: true, hold: false, snoozeUntil: 0, sound: true, sticky: false, others: true };
const PLAIN_ALERTS = chrome.runtime.getURL("").startsWith("moz-extension:");
const SITES = { origins: chrome.runtime.getManifest().host_permissions };
let allowed = true;
let data = {};
const SHOWN = 120;
let filter = "all";
let tab = "activity";
const fresh = new Set();
const answered = new Map();
const askedFor = new Map();

function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter(Boolean));
  return node;
}

function svg(path) {
  const ns = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(ns, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", path);
  s.append(p);
  return s;
}

// Lists get rebuilt on every update, so put the keyboard focus back where it was.
function fill(box, nodes) {
  const key = box.contains(document.activeElement) && document.activeElement.dataset.key;
  box.replaceChildren(...nodes);
  if (key) box.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

function keyed(node, key) {
  node.dataset.key = key;
  return node;
}

const clock = (t) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const monthYear = (t) => new Date(t).toLocaleDateString([], { month: "short", year: "numeric" });

function howLong(ms) {
  const days = Math.floor(ms / 86_400_000);
  const [n, unit] = days >= 730 ? [Math.floor(days / 365), "year"] : days >= 60 ? [Math.floor(days / 30.4), "month"] : [days, "day"];
  return n < 1 ? "under a day" : `${n} ${unit}${n === 1 ? "" : "s"}`;
}

const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);

function dayName(t) {
  const days = Math.round((midnight(Date.now()) - midnight(t)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return new Date(t).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
}

function shortTime(t) {
  const min = Math.floor((Date.now() - t) / 60_000);
  if (min < 1) return "now";
  if (min < 60) return `${min}m ago`;
  return clock(t);
}

function since(t) {
  const day = dayName(t);
  return day === "Today" ? clock(t) : `${day === "Yesterday" ? "yesterday" : new Date(t).toLocaleDateString([], { month: "short", day: "numeric" })}, ${clock(t)}`;
}

function face(person, type, state) {
  const box = el("span", { className: "face" });
  if (person?.pic) {
    const img = el("img", { src: person.pic, alt: "" });
    img.onerror = () => img.replaceWith(el("span", { className: "blank" }));
    box.append(img);
  } else box.append(el("span", { className: "blank" }));
  if (type) box.append(svg(ICONS[type]));
  if (state) box.append(el("i", { className: `dot ${state}` }));
  return box;
}

const nameOf = (id) => data.people[id]?.displayName || data.people[id]?.name || `User ${id}`;
const handleOf = (id) => (data.people[id]?.name ? `@${data.people[id].name}` : "");

const empty = (title, text) =>
  el("div", { className: "empty" }, svg(BELL), el("strong", { textContent: title }), el("span", { textContent: text }));

const WHAT = { request: "Sent you a request", added: "Now your friend", removed: "No longer your friend" };

function drawLog() {
  const several = Object.keys(data.accounts).length > 1;
  const events = data.log.filter((e) => filter === "all" || e.type === filter).reverse();
  const nodes = [];
  let day = "";
  for (const e of events) {
    if (dayName(e.at) !== day) nodes.push(el("div", { className: "day", textContent: (day = dayName(e.at)) }));
    const lasted = e.met ? howLong(e.at - e.met) : "";
    const what = e.gone ? "Account banned or deleted" : lasted ? `Friend for ${lasted}, now gone` : WHAT[e.type];
    const mine = data.accounts[e.account];
    const details = [handleOf(e.user), several && mine && `on @${mine.name}`, e.since && `happened after ${since(e.since)}`];
    const row = el(
      "button",
      { className: `item ${e.type}${fresh.has(e.id) ? " new" : ""}`, title: details.filter(Boolean).join("\n") },
      face(data.people[e.user], e.type),
      el(
        "span",
        { className: "words" },
        el("strong", { textContent: nameOf(e.user) }),
        el("small", { textContent: several && mine ? `${what} · @${mine.name}` : what }),
      ),
      el("time", { textContent: shortTime(e.at) }),
    );
    row.onclick = () => openTab(`users/${e.user}/profile`);
    nodes.push(keyed(row, e.id));
  }
  if (!nodes.length) {
    nodes.push(
      filter === "all"
        ? empty("Nothing yet", "Requests, new friends and lost friends show up here.")
        : empty("Nothing here", "No activity of this kind yet."),
    );
  }
  fill($("#log"), nodes);
}

const STATES = { InGame: 3, InStudio: 2, Online: 1 };

function drawFriends() {
  const account = data.accounts[data.status.account];
  const online = data.online.account === account?.id ? data.online.list : {};
  const stars = new Set(data.stars[account?.id]);
  const typed = $("#search").value.trim().toLowerCase().replace(/^@/, "");
  const all = account?.friends ?? [];
  const matches = typed
    ? all.filter((id) => `${data.people[id]?.name ?? ""}\n${data.people[id]?.displayName ?? ""}`.toLowerCase().includes(typed))
    : [...all];
  const rank = (id) => (stars.has(id) ? 10 : 0) + (STATES[online[id]?.state] ?? 0);
  matches.sort((a, b) => rank(b) - rank(a) || nameOf(a).localeCompare(nameOf(b)));
  $("#online-count").textContent = all.length ? `${all.filter((id) => online[id]).length} online` : "";

  const nodes = matches.slice(0, SHOWN).map((id) => {
    const now = online[id];
    const met = account.met?.[id];
    const starred = stars.has(id);
    const doing =
      now?.state === "InGame" ? (now.game ? `Playing ${now.game}` : "In a game")
      : now?.state === "InStudio" ? "In Studio"
      : now ? "Online"
      : met ? `Friends since ${monthYear(met)}`
      : handleOf(id);
    const open = el(
      "button",
      { className: "open", title: [handleOf(id), met && `Friends since ${new Date(met).toLocaleDateString()}`].filter(Boolean).join("\n") },
      face(data.people[id], null, now?.state),
      el("span", { className: "words" }, el("strong", { textContent: nameOf(id) }), el("small", { textContent: doing })),
    );
    open.onclick = () => openTab(`users/${id}/profile`);
    const join = now?.state === "InGame" && now.place && now.server && el("button", { className: "yes", textContent: "Join" });
    if (join) join.onclick = () => openTab(`games/start?${new URLSearchParams({ placeId: now.place, gameInstanceId: now.server })}`);
    const star = el("button", { className: "star", title: starred ? "Stop alerts for this friend" : "Alert me when they come online" }, svg(STAR));
    star.setAttribute("aria-pressed", starred);
    star.setAttribute("aria-label", `Favorite ${nameOf(id)}`);
    star.onclick = () => ask({ do: "star", account: account.id, user: id, on: !starred });
    return el(
      "div",
      { className: "item" },
      keyed(open, `open-${id}`),
      join && el("div", { className: "answer" }, keyed(join, `join-${id}`)),
      keyed(star, `star-${id}`),
    );
  });
  if (matches.length > SHOWN) nodes.push(el("div", { className: "note", textContent: `${matches.length - SHOWN} more. Type a name to find them.` }));
  if (!nodes.length) {
    nodes.push(
      data.status.signedIn === false ? empty("Not signed in", "Sign in to Roblox in this browser to see your friends.")
      : typed ? empty("No match", "Nobody on your list has that name.")
      : empty("No friends listed yet", "They show up after the first check."),
    );
  }
  fill($("#people"), nodes);
}

// The time is part of it, so a new request from the same person shows up again.
const answerKey = (account, r) => `${account.id}:${r.id}:${r.sentAt}`;

function drawRequests() {
  const account = data.accounts[data.status.account];
  const list = (account?.requests ?? []).filter((r) => answered.get(answerKey(account, r)) !== "done");
  const count = $("#request-count");
  count.hidden = !list.length;
  count.textContent = list.length > 99 || account?.requestsPartial ? "99+" : list.length;

  const nodes = list.slice(0, 100).map((r) => {
    const mutual = r.mutual ? `${r.mutual} mutual` : "";
    const answer = el("div", { className: "answer" });
    const key = answerKey(account, r);
    const state = answered.get(key);
    const problem = state && state !== "busy" ? state : "";
    for (const accept of [true, false]) {
      const b = el("button", { className: accept ? "yes" : "", textContent: accept ? "Accept" : "Decline", disabled: state === "busy" });
      b.onclick = async () => {
        answered.set(key, "busy");
        drawRequests();
        const result = await ask({ do: "answer", account: account.id, user: r.id, accept });
        answered.set(key, result?.ok ? "done" : result?.reason || "Didn't work");
        drawRequests();
      };
      answer.append(keyed(b, `${accept ? "accept" : "decline"}-${r.id}`));
    }
    const open = el(
      "button",
      { className: "open" },
      face(data.people[r.id]),
      el(
        "span",
        { className: "words" },
        el("strong", { textContent: nameOf(r.id) }),
        el("small", { className: problem ? "problem" : "", textContent: problem || [handleOf(r.id), mutual].filter(Boolean).join(" · ") }),
      ),
    );
    open.onclick = () => openTab(`users/${r.id}/profile`);
    return el("div", { className: "item" }, keyed(open, `open-${r.id}`), answer);
  });
  if (!nodes.length) {
    nodes.push(
      data.status.signedIn === false
        ? empty("Not signed in", "Sign in to Roblox in this browser to see your requests.")
        : empty("No requests waiting", "New ones show up here right away."),
    );
  }
  fill($("#pending"), nodes);
}

function drawStatus() {
  const { status, accounts } = data;
  const me = accounts[status.account];
  let kind = "warn";
  let text = "Starting up";
  $("#allow").hidden = allowed;
  if (!allowed) text = "Needs access to Roblox";
  else if (status.signedIn === false) text = "Sign in to Roblox to start";
  else if (status.error === "busy") text = "Roblox is limiting checks, waiting";
  else if (status.error) [kind, text] = ["bad", "Can't reach Roblox, still trying"];
  else if (me && status.live) [kind, text] = ["good", `Live · @${me.name}`];
  else if (me) [kind, text] = ["good", `Checking every ${PLAIN_ALERTS ? 30 : 10}s · @${me.name}`];
  $("#status").className = kind;
  $("#status span").textContent = text;
}

function drawSettings() {
  const settings = { ...DEFAULTS, ...data.settings };
  for (const box of document.querySelectorAll("[data-set]")) box.checked = settings[box.dataset.set];
  const left = settings.snoozeUntil - Date.now();
  $("#snooze").checked = left > 0;
  $("#snooze-left").textContent = left > 0 ? `${Math.ceil(left / 60_000)} min left` : "";
  for (const part of [$("#kinds"), $("#style")]) {
    part.classList.toggle("off", !settings.enabled);
    for (const box of part.querySelectorAll("input")) box.disabled = !settings.enabled;
  }

  const rows = Object.values(data.accounts)
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .map((a) => {
      const current = a.id === data.status.account;
      const checked = !current && !settings.others ? "off" : a.error ? "blocked" : a.lastFriends ? shortTime(a.lastFriends) : "soon";
      return el(
        "tr",
        { className: current ? "on" : "" },
        el("td", { textContent: `@${a.name}` }),
        el("td", { textContent: a.friends ? a.friends.length.toLocaleString() : "..." }),
        el("td", { textContent: current && data.status.live ? "live" : checked, title: a.error ?? "" }),
      );
    });
  const head = el("tr", {}, ...["Account", "Friends", "Checked"].map((t) => el("th", { textContent: t })));
  $("#accounts").replaceChildren(
    rows.length ? el("table", {}, head, ...rows) : el("label", {}, el("span", { textContent: "No account yet" })),
  );
}

function draw() {
  for (const b of document.querySelectorAll("nav button")) b.setAttribute("aria-selected", b.dataset.tab === tab);
  for (const s of document.querySelectorAll("section")) s.classList.toggle("on", s.id === tab);
  for (const b of $("#filters").children) b.setAttribute("aria-pressed", b.dataset.filter === filter);
  drawStatus();
  drawLog();
  drawFriends();
  drawRequests();
  drawSettings();
}

async function refresh() {
  allowed = await chrome.permissions.contains(SITES).catch(() => true);
  const got = await chrome.storage.local.get(["status", "accounts", "log", "people", "settings", "stars", "online"]);
  data = { status: {}, accounts: {}, log: [], people: {}, settings: {}, stars: {}, online: {}, ...got };
  const unread = data.log.filter((e) => !e.read);
  for (const e of unread) fresh.add(e.id);
  if (unread.length) ask({ do: "read" });
  draw();

  const pending = data.accounts[data.status.account]?.requests ?? [];
  const friends = tab === "friends" ? (data.accounts[data.status.account]?.friends ?? []) : [];
  const wanted = [...friends, ...data.log.map((e) => e.user), ...pending.slice(0, 100).map((r) => r.id)];
  const ids = [...new Set(wanted)].filter((id) => (askedFor.get(id) ?? 0) < 3);
  if (ids.length) {
    for (const id of ids) askedFor.set(id, (askedFor.get(id) ?? 0) + 1);
    ask({ do: "people", ids }).then((people) => {
      // Found ones are done. The rest get asked for again, three times at most.
      for (const id of ids) if (people?.[id]?.name) askedFor.set(id, 3);
    });
  }
}

let timer;
let pressed = false;
// Rebuilding a list between mouse down and up would swallow the click.
function refreshSoon() {
  clearTimeout(timer);
  timer = setTimeout(() => (pressed ? refreshSoon() : refresh()), 60);
}
chrome.storage.onChanged.addListener(refreshSoon);
addEventListener("pointerdown", () => (pressed = true), true);
for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => (pressed = false), true);
addEventListener("blur", (e) => e.target === window && (pressed = false));

$("nav").onclick = (e) => {
  const b = e.target.closest("[data-tab]");
  if (!b) return;
  tab = b.dataset.tab;
  refresh();
  if (tab === "friends") ask({ do: "online" });
};
$("#filters").onclick = (e) => {
  if (e.target.dataset.filter) (filter = e.target.dataset.filter), draw();
};
$("#allow").onclick = async () => {
  if (await chrome.permissions.request(SITES).catch(() => false)) ask({ do: "check" });
  refresh();
};
if (PLAIN_ALERTS) for (const label of document.querySelectorAll("[data-chromium]")) label.remove();
$("#search").oninput = drawFriends;
$("#refresh").onclick = async (e) => {
  const b = e.currentTarget;
  b.classList.add("busy");
  await ask({ do: "check" });
  if (tab === "friends") await ask({ do: "online" });
  b.classList.remove("busy");
};
$("#settings").addEventListener("change", (e) => {
  const key = e.target.dataset.set;
  if (key) ask({ do: "settings", patch: { [key]: e.target.checked } });
});
$("#open-requests").onclick = () => openTab("users/friends#!/friend-requests");
$("#snooze").onchange = (e) => ask({ do: "settings", patch: { snoozeUntil: e.target.checked ? Date.now() + 3600_000 : 0 } });
$("#save").onclick = () => {
  // A leading = + - @ would run as a formula in Excel.
  const cell = (v) => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;
  const rows = data.log.map((e) => [
    new Date(e.at).toLocaleString(),
    e.gone ? "Account banned or deleted" : WHAT[e.type],
    data.people[e.user]?.displayName,
    data.people[e.user]?.name,
    e.user,
    e.met ? new Date(e.met).toLocaleDateString() : "",
    data.accounts[e.account]?.name,
  ]);
  const head = ["When", "What", "Name", "Username", "User ID", "Friends since", "Your account"];
  const text = "\ufeff" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const link = el("a", { href: URL.createObjectURL(new Blob([text], { type: "text/csv" })), download: "friend-activity.csv" });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
};
$("#test").onclick = () => ask({ do: "test" });
$("#clear").onclick = (e) => {
  const b = e.currentTarget;
  if (b.dataset.sure) {
    ask({ do: "clear" });
    delete b.dataset.sure;
    b.textContent = "Clear activity";
    return;
  }
  b.dataset.sure = "1";
  b.textContent = "Click again to clear";
  setTimeout(() => {
    delete b.dataset.sure;
    b.textContent = "Clear activity";
  }, 3000);
};

refresh();
setInterval(refreshSoon, 30_000);
setInterval(() => tab === "friends" && ask({ do: "online" }), 15_000);
