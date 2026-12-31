const $ = (sel) => document.querySelector(sel);
const ask = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);
const openTab = (path) => chrome.tabs.create({ url: `https://www.roblox.com/${path}` });

const ICONS = {
  request: "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-4.4 0-8 2.2-8 5v3h16v-3c0-2.8-3.6-5-8-5Z",
  added: "M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6V4Z",
  removed: "M4 10h16v4H4z",
  renamed: "M4 16.5V20h3.5L18 9.5 14.5 6 4 16.5ZM20.7 6.8a1 1 0 0 0 0-1.4l-2.1-2.1a1 1 0 0 0-1.4 0L15.6 4.9l3.5 3.5 1.6-1.6Z",
};
const STAR = "m12 3 2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2l-5.6 3.1 1.2-6.3L3 9.6l6.3-.8L12 3Z";
const BELL = "M12 2a7 7 0 0 0-7 7v5l-2 3v1h18v-1l-2-3V9a7 7 0 0 0-7-7Zm-3 18a3 3 0 0 0 6 0H9Z";

const DEFAULTS = { enabled: true, request: true, added: true, removed: true, renamed: true, online: true, playing: true, hold: false, snoozeUntil: 0, sound: true, sticky: false, others: true, sort: "online", every: 10 };
const PLAIN_ALERTS = chrome.runtime.getURL("").startsWith("moz-extension:");
const SITES = { origins: chrome.runtime.getManifest().host_permissions };
let allowed = true;
let data = {};
const SHOWN = 120;
let filter = "all";
let tab = "activity";
let editing = null;
const MAX_NOTE = 100;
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

const WHAT = { request: "Sent you a request", added: "Now your friend", removed: "No longer your friend", renamed: "Changed their name" };

function whatHappened(e) {
  if (e.gone) return "Account banned or deleted";
  if (e.type === "renamed") {
    const { from, to } = e;
    if (from.name === to.name) return `Was ${from.displayName}`;
    return from.displayName === to.displayName ? `Was @${from.name}` : `Was ${from.displayName} (@${from.name})`;
  }
  if (e.type === "added" && e.left) return e.at - e.left >= 86_400_000 ? `Friends again after ${howLong(e.at - e.left)}` : "Friends again";
  return WHAT[e.type];
}

const noteLine = (id) => data.notes[id] && el("small", { className: "memo", textContent: data.notes[id], title: data.notes[id] });

function noteButton(id, list) {
  const has = !!data.notes[id];
  const b = el("button", { className: `pen${has ? " has" : ""}`, title: has ? "Change your note" : "Add a private note" }, svg(ICONS.renamed));
  b.setAttribute("aria-label", `Note about ${nameOf(id)}`);
  b.onclick = () => editNote(id, list, b);
  return keyed(b, `note-${list}-${id}`);
}

// Saves while typing, because a popup closes without warning.
function editNote(id, list, pen) {
  const row = pen.closest(".item");
  const wasOpen = row.nextElementSibling?.matches(".noting");
  const keys = [pen.dataset.key, row.querySelector(".open").dataset.key];
  const giveFocusBack = () => {
    const box = $(list === "log" ? "#log" : "#people");
    for (const key of keys) {
      const target = box.querySelector(`[data-key="${CSS.escape(key)}"]`);
      if (target) return target.focus();
    }
  };
  closeNote();
  // The pen that opened it closes it too.
  if (wasOpen) return void refresh().then(giveFocusBack);
  const input = el("input", { value: data.notes[id] ?? "", maxLength: MAX_NOTE, placeholder: "Where you met, who they are...", autocomplete: "off" });
  input.setAttribute("aria-label", `Note about ${nameOf(id)}`);
  const form = el("form", { className: "noting" }, input, el("button", { className: "yes", textContent: "Done" }));
  const done = (focusBack) => {
    if (editing?.form !== form) return;
    closeNote();
    refresh().then(() => focusBack && giveFocusBack());
  };
  input.oninput = () => {
    data.notes[id] = input.value;
    ask({ do: "note", user: id, text: input.value });
  };
  input.onkeydown = (e) => {
    if (e.key !== "Escape" || e.isComposing) return;
    e.preventDefault();
    done(true);
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    done(true);
  };
  form.addEventListener("focusout", (e) => {
    if (editing?.form !== form || form.contains(e.relatedTarget) || !document.hasFocus()) return;
    closeNote(false);
    refreshSoon();
  });
  row.after(form);
  editing = { form, list };
  input.focus();
  form.scrollIntoView({ block: "nearest" });
}

function closeNote(remove = true) {
  editing = null;
  // A box that lost the focus stays until the next redraw, so look for all of them.
  if (remove) for (const form of document.querySelectorAll(".noting")) form.remove();
}

// Redrawing a list would throw away the note being typed in it.
const isNoting = (list) => editing?.list === list && editing.form.isConnected;

let sureSince = 0;
let sureTimer;

function labelClear() {
  for (const b of document.querySelectorAll("[data-clear]")) {
    b.textContent = sureSince ? "Click again to clear" : b.dataset.clear;
    b.classList.toggle("sure", !!sureSince);
  }
}

function clearLog() {
  const now = Date.now();
  if (!sureSince) {
    sureSince = now;
    sureTimer = setTimeout(() => ((sureSince = 0), labelClear()), 3000);
    return labelClear();
  }
  // A double click is one click too many, not a yes.
  if (now - sureSince < 400) return;
  clearTimeout(sureTimer);
  sureSince = 0;
  closeNote();
  labelClear();
  if ($("#log").contains(document.activeElement)) $("#filters [data-filter=all]").focus();
  ask({ do: "clear" });
}

function clearButton() {
  const b = el("button", { className: `clear${sureSince ? " sure" : ""}`, title: "Empties the whole list. Your notes stay.", textContent: sureSince ? "Click again to clear" : "Clear all" });
  b.dataset.clear = "Clear all";
  b.onclick = clearLog;
  return keyed(b, "clear");
}

function drawLog() {
  if (isNoting("log")) return;
  const several = Object.keys(data.accounts).length > 1;
  const events = data.log.filter((e) => filter === "all" || e.type === filter).reverse();
  const nodes = [];
  let day = "";
  for (const e of events) {
    if (dayName(e.at) !== day) nodes.push(el("div", { className: "day" }, el("span", { textContent: (day = dayName(e.at)) }), !nodes.length && clearButton()));
    const lasted = e.met ? howLong(e.at - e.met) : "";
    const what = lasted && !e.gone ? `Friend for ${lasted}, now gone` : whatHappened(e);
    const mine = data.accounts[e.account];
    const details = [handleOf(e.user), several && mine && `on @${mine.name}`, e.since && `happened after ${since(e.since)}`];
    const open = el(
      "button",
      { className: "open", title: details.filter(Boolean).join("\n") },
      face(data.people[e.user], e.type),
      el(
        "span",
        { className: "words" },
        el("strong", { textContent: nameOf(e.user) }),
        el("small", { textContent: several && mine ? `${what} · @${mine.name}` : what }),
        noteLine(e.user),
      ),
      el("time", { textContent: shortTime(e.at) }),
    );
    open.onclick = () => openTab(`users/${e.user}/profile`);
    const pen = data.notes[e.user] && noteButton(e.user, "log");
    if (pen) pen.dataset.key += `-${e.id}`;
    nodes.push(el("div", { className: `item ${e.type}${fresh.has(e.id) ? " new" : ""}` }, keyed(open, e.id), pen));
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

const SORTS = {
  online: () => 0,
  oldest: (a, b) => (a || Infinity) - (b || Infinity) || 0,
  newest: (a, b) => (b || 0) - (a || 0),
  name: () => 0,
};

function drawFriends() {
  if (isNoting("people")) return;
  const account = data.accounts[data.status.account];
  const online = data.online.account === account?.id ? data.online.list : {};
  const stars = new Set(data.stars[account?.id]);
  const typed = $("#search").value.trim().toLowerCase().replace(/^@/, "");
  const all = account?.friends ?? [];
  const matches = typed
    ? all.filter((id) => `${data.people[id]?.name ?? ""}\n${data.people[id]?.displayName ?? ""}\n${data.notes[id] ?? ""}`.toLowerCase().includes(typed))
    : [...all];
  const rank = (id) => (stars.has(id) ? 10 : 0) + (STATES[online[id]?.state] ?? 0);
  const sort = Object.hasOwn(SORTS, data.settings.sort ?? "") ? data.settings.sort : "online";
  const byDate = sort === "oldest" || sort === "newest";
  const first = sort === "online" ? (a, b) => rank(b) - rank(a) : (a, b) => SORTS[sort](account.met?.[a], account.met?.[b]);
  matches.sort((a, b) => first(a, b) || nameOf(a).localeCompare(nameOf(b)));
  for (const b of $("#sorts").children) b.setAttribute("aria-pressed", b.dataset.sort === sort);
  $("#online-count").textContent = all.length ? `${all.filter((id) => online[id]).length} online` : "";

  const nodes = matches.slice(0, SHOWN).map((id) => {
    const now = online[id];
    const met = account.met?.[id];
    const starred = stars.has(id);
    const doing =
      byDate && met ? `Friends since ${monthYear(met)}`
      : now?.state === "InGame" ? (now.game ? `Playing ${now.game}` : "In a game")
      : now?.state === "InStudio" ? "In Studio"
      : now ? "Online"
      : met ? `Friends since ${monthYear(met)}`
      : handleOf(id);
    const open = el(
      "button",
      { className: "open", title: [handleOf(id), met && `Friends since ${new Date(met).toLocaleDateString()}`].filter(Boolean).join("\n") },
      face(data.people[id], null, now?.state),
      el("span", { className: "words" }, el("strong", { textContent: nameOf(id) }), el("small", { textContent: doing }), noteLine(id)),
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
      el("div", { className: "tools" }, noteButton(id, "people"), keyed(star, `star-${id}`)),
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
  else if (me && status.eased) text = "Roblox is busy, checking every 10s";
  else if (me) [kind, text] = ["good", `Checking every ${data.settings.every ?? DEFAULTS.every}s · @${me.name}`];
  $("#status").className = kind;
  $("#status span").textContent = text;
}

function drawPace(seconds) {
  const text = seconds === 60 ? "1 minute" : `${seconds} second${seconds === 1 ? "" : "s"}`;
  $("#pace").setAttribute("aria-valuetext", text);
  $("#pace-now").textContent = text;
  $("#pace").style.setProperty("--fill", `${((seconds - 1) / 59) * 100}%`);
  $("#pace-note").textContent =
    data.status.live ? "Friend news arrives live right now. This still counts for favorites, and for when the live feed is down."
    : seconds < 5 ? "Uses more of what Roblox allows you. If Roblox gets busy, RoPals slows down by itself."
    : "";
  $("#pace-note").hidden = !$("#pace-note").textContent;
}

function drawSettings() {
  const settings = { ...DEFAULTS, ...data.settings };
  for (const box of document.querySelectorAll("[data-set]")) box.checked = settings[box.dataset.set];
  $("#pace").value = settings.every;
  drawPace(settings.every);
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
  const got = await chrome.storage.local.get(["status", "accounts", "log", "people", "settings", "stars", "online", "notes"]);
  data = { status: {}, accounts: {}, log: [], people: {}, settings: {}, stars: {}, online: {}, notes: {}, ...got };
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
  closeNote();
  tab = b.dataset.tab;
  refresh();
  if (tab === "friends") ask({ do: "online" });
};
$("#filters").onclick = (e) => {
  if (e.target.dataset.filter) closeNote(), (filter = e.target.dataset.filter), draw();
};
$("#sorts").onclick = (e) => {
  const { sort } = e.target.dataset;
  if (!sort) return;
  closeNote();
  data.settings.sort = sort;
  drawFriends();
  $("#people").scrollTop = 0;
  ask({ do: "settings", patch: { sort } });
};
$("#allow").onclick = async () => {
  if (await chrome.permissions.request(SITES).catch(() => false)) ask({ do: "check" });
  refresh();
};
if (PLAIN_ALERTS) for (const label of document.querySelectorAll("[data-chromium]")) label.remove();
$("#search").oninput = () => (closeNote(), drawFriends());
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
$("#pace").oninput = (e) => drawPace(Number(e.target.value));
$("#pace").onchange = (e) => {
  data.settings.every = Number(e.target.value);
  drawStatus();
  ask({ do: "settings", patch: { every: data.settings.every } });
};
$("#open-requests").onclick = () => openTab("users/friends#!/friend-requests");
$("#snooze").onchange = (e) => ask({ do: "settings", patch: { snoozeUntil: e.target.checked ? Date.now() + 3600_000 : 0 } });
$("#save").onclick = () => {
  // A leading = + - @ would run as a formula in Excel.
  const cell = (v) => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;
  const rows = data.log.map((e) => [
    new Date(e.at).toLocaleString(),
    e.type === "added" && e.left ? "Friends again" : e.type === "renamed" ? `Changed their name. ${whatHappened(e)}` : whatHappened(e),
    data.people[e.user]?.displayName,
    data.people[e.user]?.name,
    e.user,
    e.met ? new Date(e.met).toLocaleDateString() : "",
    data.accounts[e.account]?.name,
    data.notes[e.user],
  ]);
  const head = ["When", "What", "Name", "Username", "User ID", "Friends since", "Your account", "Note"];
  const text = "\ufeff" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const link = el("a", { href: URL.createObjectURL(new Blob([text], { type: "text/csv" })), download: "ropals-history.csv" });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
};
$("#test").onclick = () => ask({ do: "test" });
$("#clear").onclick = clearLog;

refresh();
setInterval(refreshSoon, 30_000);
setInterval(() => tab === "friends" && ask({ do: "online" }), 15_000);
