const FRIENDS = "https://friends.roblox.com/v1";
const USERS = "https://users.roblox.com/v1";
const THUMBS = "https://thumbnails.roblox.com/v1";
const PRESENCE = "https://presence.roblox.com/v1";
const INSIGHTS = "https://apis.roblox.com/profile-insights-api/v1";
const LIVE_URL = "wss://realtime-signalr.roblox.com/userhub";

const TICK_MINUTES = 0.5;
const EASY_PACE = 10; // seconds, never near Roblox's limits
const SLOWEST_PACE = 60;
const EASE_MS = 10 * 60_000;
const FULL_CHECK_MS = 5 * 60_000;
const OTHER_ACCOUNT_MS = 5 * 60_000;
const AWAY_MS = 3 * 60_000;
const GAP_MS = 5 * 60_000;
const PERSON_TTL_MS = 24 * 3600_000;
const NAMES_MS = 3 * 3600_000;
const NAMES_RETRY_MS = 30 * 60_000;
const MAX_LOG = 500;
const MAX_PEOPLE = 3000;
const MAX_ACCOUNTS = 5;
const MAX_REQUEST_PAGES = 5;
const MAX_SEEN = 1000;
const MAX_TOASTS = 4;
const MAX_PAST = 1000;
const MAX_NOTE = 100;

// Firefox shows plain alerts: no buttons, and sound is up to the system.
const PLAIN_ALERTS = chrome.runtime.getURL("").startsWith("moz-extension:");

const DEFAULTS = {
  enabled: true,
  request: true,
  added: true,
  removed: true,
  renamed: true,
  online: true,
  playing: true,
  hold: false,
  snoozeUntil: 0,
  sound: true,
  sticky: false,
  others: true,
  sort: "online",
  every: EASY_PACE,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = async (key, fallback) => (await chrome.storage.local.get(key))[key] ?? fallback;
const getSettings = async () => ({ ...DEFAULTS, ...(await load("settings", {})) });

function makeLock() {
  let tail = Promise.resolve();
  return (fn) => {
    const run = tail.then(fn);
    tail = run.catch(() => {});
    return run;
  };
}
// Checks can take seconds, storage edits must not wait for them.
const checkLock = makeLock();
const storeLock = makeLock();

// Only written when something is new, or checking every second would never let the disk rest.
const setStatus = (patch) =>
  storeLock(async () => {
    const status = await load("status", {});
    if (Object.keys(patch).some((k) => patch[k] !== status[k])) await chrome.storage.local.set({ status: { ...status, ...patch } });
  });

// ---------- How often to look ----------

let every = EASY_PACE;
let lastLook = 0;
let easedUntil = 0;
let failures = 0;

const tidyPace = (n) => Math.min(SLOWEST_PACE, Math.max(1, Math.round(Number(n)) || EASY_PACE));
const isEased = () => every < EASY_PACE && Date.now() < easedUntil;
const pace = () => (isEased() || failures ? Math.max(every, EASY_PACE) : every);
const isTime = () => Date.now() - lastLook >= pace() * 1000 - 500;
const onlineGap = () => Math.min(60_000, Math.max(5000, pace() * 3000));

// ---------- Roblox requests ----------

class ApiError extends Error {
  constructor(status, url) {
    super(`Roblox answered ${status} for ${new URL(url).pathname}`);
    this.status = status;
  }
}

let csrf = "";
// Roblox limits each address on its own, so only the busy one gets a rest.
const restUntil = new Map();
const restKey = (url) => new URL(url).pathname.replace(/\d+/g, "#");

async function api(url, { method = "GET", body } = {}) {
  if (Date.now() < (restUntil.get(restKey(url)) ?? 0)) throw new ApiError(429, url);
  for (let attempt = 0; ; attempt++) {
    const headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (method !== "GET" && csrf) headers["X-CSRF-TOKEN"] = csrf;
    const res = await fetch(url, {
      method,
      headers,
      body: body && JSON.stringify(body),
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return res.json().catch(() => ({}));
    const token = res.headers.get("x-csrf-token");
    if (res.status === 403 && token && token !== headers["X-CSRF-TOKEN"] && attempt === 0) {
      csrf = token;
      continue;
    }
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after")) || 60;
      restUntil.set(restKey(url), Date.now() + Math.min(wait, 300) * 1000);
      // Roblox had enough, so go easy for a while.
      if (method === "GET" && (url.startsWith(FRIENDS) || url.endsWith("/authenticated"))) easedUntil = Date.now() + EASE_MS;
    }
    throw new ApiError(res.status, url);
  }
}

async function getMe() {
  try {
    const me = await api(`${USERS}/users/authenticated`);
    return me.id ? me : null;
  } catch (e) {
    if (e.status === 401) return null;
    throw e;
  }
}

const getCount = async (path) => {
  const { count } = await api(`${FRIENDS}/${path}`);
  if (typeof count !== "number") throw new Error("Roblox sent no count");
  return count;
};

async function getFriends(userId) {
  const ids = new Set();
  let hidden = 0;
  let cursor = "";
  for (let page = 0; page < 60; page++) {
    const q = new URLSearchParams({ userSort: "2", limit: "50" });
    if (cursor) q.set("cursor", cursor);
    let data;
    try {
      data = await api(`${FRIENDS}/users/${userId}/friends/find?${q}`);
    } catch (e) {
      if (page > 0 || ![400, 404, 410].includes(e.status)) throw e;
      data = await api(`${FRIENDS}/users/${userId}/friends`);
    }
    const items = data.PageItems ?? data.data;
    if (!Array.isArray(items)) throw new Error("Roblox sent a friend list I can't read");
    // Roblox uses -1 for people it won't identify.
    for (const { id } of items) id > 0 ? ids.add(id) : hidden++;
    cursor = data.NextCursor;
    if (!cursor) return { ids: [...ids], hidden };
  }
  throw new Error("Friend list never ended");
}

async function readRequests(found, sort, pages) {
  let cursor = "";
  for (let page = 0; page < pages; page++) {
    const q = new URLSearchParams({ limit: "100", ...(sort !== undefined && { friendRequestSort: sort }) });
    if (cursor) q.set("cursor", cursor);
    const data = await api(`${FRIENDS}/my/friends/requests?${q}`);
    if (!Array.isArray(data.data)) throw new Error("Roblox sent a request list I can't read");
    for (const r of data.data) {
      const id = r.friendRequest?.senderId || r.id;
      if (!(id > 0)) continue;
      found.set(id, {
        id,
        sentAt: Date.parse(r.friendRequest?.sentAt) || 0,
        mutual: r.mutualFriendsList?.length || 0,
      });
    }
    cursor = data.nextPageCursor;
    if (!cursor) return true;
  }
  return false;
}

async function getRequests() {
  const found = new Map();
  const complete = await readRequests(found, undefined, MAX_REQUEST_PAGES);
  // Too many to read them all: peek at the other orders so new ones still turn up.
  if (!complete) for (const sort of [2, 0]) await readRequests(found, sort, 1).catch(() => {});
  return { list: [...found.values()], complete };
}

const STATUS_NAMES = ["NotFriends", "Friends", "RequestSent", "RequestReceived"];

async function getStatuses(userId, ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 20) {
    const part = ids.slice(i, i + 20).join(",");
    const { data } = await api(`${FRIENDS}/users/${userId}/friends/statuses?userIds=${part}`);
    for (const s of data ?? []) {
      const status = STATUS_NAMES[s.status] ?? s.status;
      if (STATUS_NAMES.includes(status)) out.set(s.id, status);
    }
  }
  return out;
}

const PRESENCE_NAMES = ["Offline", "Online", "InGame", "InStudio"];
const presenceName = (p) => PRESENCE_NAMES[p] ?? p;

async function getOnline(userId) {
  const { data } = await api(`${FRIENDS}/users/${userId}/friends/online`);
  if (!Array.isArray(data)) throw new Error("Roblox sent an online list I can't read");
  const out = {};
  for (const { id, userPresence: p } of data) {
    if (!(id > 0) || !p) continue;
    const state = presenceName(p.UserPresenceType ?? p.userPresenceType);
    if (!state || state === "Offline") continue;
    out[id] = { state, game: p.lastLocation || "", place: p.placeId || p.rootPlaceId || 0, server: p.gameInstanceId || p.gameId || "" };
  }
  return out;
}

async function amIPlaying(userId) {
  const { userPresences } = await api(`${PRESENCE}/presence/users`, { method: "POST", body: { userIds: [userId] } });
  return presenceName(userPresences?.[0]?.userPresenceType) === "InGame";
}

// When each friendship began. Roblox only tells while you are still friends.
async function getFriendDates(ids) {
  const { userInsights } = await api(`${INSIGHTS}/multiProfileInsights`, {
    method: "POST",
    body: { userIds: ids.map(String), rankingStrategy: "tc_info_boost" },
  });
  const out = {};
  for (const { targetUser, profileInsights } of userInsights ?? []) {
    const found = profileInsights?.find((i) => i.friendshipAgeInsight)?.friendshipAgeInsight;
    const seconds = Number(found?.friendsSinceDateTime?.seconds);
    if (seconds > 0) out[targetUser] = seconds * 1000;
  }
  return out;
}

async function isGone(id) {
  try {
    return (await api(`${USERS}/users/${id}`)).isBanned === true;
  } catch (e) {
    return e.status === 404;
  }
}

// ---------- Names and pictures ----------

async function lookUpPeople(ids) {
  const people = await load("people", {});
  const now = Date.now();
  const stale = [...new Set(ids)].filter((id) => !(now - people[id]?.at < PERSON_TTL_MS));
  if (!stale.length) return people;

  const fresh = {};
  for (let i = 0; i < stale.length; i += 100) {
    const part = stale.slice(i, i + 100);
    const [names, pics] = await Promise.allSettled([
      api(`${USERS}/users`, { method: "POST", body: { userIds: part, excludeBannedUsers: false } }),
      api(`${THUMBS}/users/avatar-headshot?userIds=${part}&size=150x150&format=Png&isCircular=false`),
    ]);
    for (const u of names.value?.data ?? []) {
      fresh[u.id] = { ...fresh[u.id], name: u.name, displayName: u.displayName || u.name };
    }
    for (const t of pics.value?.data ?? []) {
      if (t.imageUrl) fresh[t.targetId] = { ...fresh[t.targetId], pic: t.imageUrl };
    }
  }

  return storeLock(async () => {
    const all = await load("people", {});
    for (const [id, p] of Object.entries(fresh)) {
      const merged = { ...all[id], ...p };
      // Half an answer is kept but asked for again next time.
      merged.at = p.name && p.pic ? now : 0;
      all[id] = merged;
    }
    const keys = Object.keys(all);
    if (keys.length > MAX_PEOPLE) {
      keys.sort((a, b) => all[a].at - all[b].at);
      for (const k of keys.slice(0, keys.length - MAX_PEOPLE)) delete all[k];
    }
    await chrome.storage.local.set({ people: all });
    return all;
  });
}

async function roundPicture(url) {
  const blob = await (await fetch(url, { signal: AbortSignal.timeout(6000) })).blob();
  const img = await createImageBitmap(blob);
  const size = 150;
  const canvas = new OffscreenCanvas(size, size);
  const g = canvas.getContext("2d");
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = "#2b2d36";
  g.fillRect(0, 0, size, size);
  g.drawImage(img, 0, 0, size, size);
  const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return `data:image/png;base64,${btoa(raw)}`;
}

// ---------- Checking for changes ----------

const handledHere = new Set();
let recheckTimer = 0;

function recheckIn(ms) {
  clearTimeout(recheckTimer);
  recheckTimer = setTimeout(() => check(), ms);
}

async function confirmRemoved(account, missing, countDrop) {
  if (!missing.length) {
    delete account.missing;
    delete account.holeSince;
    return [];
  }
  const now = Date.now();
  const hole = missing.length > 50 && countDrop < missing.length / 2;
  if (hole) {
    account.holeSince ??= now;
    if (now - account.holeSince < 10 * 60_000) throw new Error("Roblox sent a friend list with a big hole in it");
  } else delete account.holeSince;
  let statuses = null;
  try {
    statuses = await getStatuses(account.id, missing);
  } catch (e) {
    if (hole || e.status === 429) throw e;
  }
  const gone = [];
  const waiting = {};
  for (const id of missing) {
    const s = statuses?.get(id);
    if (s === "Friends") continue;
    const firstMissed = account.missing?.[id];
    if (s || (firstMissed && now - firstMissed > 15_000)) gone.push(id);
    else waiting[id] = firstMissed ?? now;
  }
  account.missing = waiting;
  if (Object.keys(waiting).length) recheckIn(20_000);
  return gone;
}

function forgetFriend(account, id) {
  const met = account.met?.[id] || undefined;
  delete account.met?.[id];
  return met;
}

// The live feed names the person, so one small lookup replaces the whole list.
async function applyHints(account, hints) {
  const events = [];
  if (!account.friends) return events;
  const statuses = await getStatuses(account.id, [...hints]);
  const friends = new Set(account.friends);
  account.justLeft ??= {};
  for (const [id, status] of statuses) {
    if (status === "Friends" && !friends.has(id)) {
      friends.add(id);
      delete account.justLeft[id];
      (account.met ??= {})[id] = Date.now();
      events.push(makeEvent(account, "added", id));
    } else if (status !== "Friends" && friends.has(id)) {
      friends.delete(id);
      account.justLeft[id] = Date.now();
      events.push(makeEvent(account, "removed", id, { met: forgetFriend(account, id), gone: (await isGone(id)) || undefined }));
    }
  }
  account.friends = [...friends];
  return events;
}

const makeEvent = (account, type, user, extra) => ({
  id: crypto.randomUUID(),
  account: account.id,
  user,
  type,
  at: Date.now(),
  ...extra,
});

async function diffFriends(account, countDrop = 0, own = true) {
  const now = Date.now();
  for (const [id, at] of Object.entries(account.justLeft ?? {})) if (now - at > 120_000) delete account.justLeft[id];
  // The list can trail behind the feed and still show someone who just left.
  const { ids, hidden } = await getFriends(account.id);
  const list = ids.filter((id) => !account.justLeft?.[id]);
  // Seen from another account, Roblox can blank out people who are still friends.
  const blanked = !own && hidden > (account.hidden ?? 0);
  if (own) account.hidden = hidden;
  if (!account.friends) {
    account.friends = list;
    account.lastFriends = now;
    return [];
  }
  const before = new Set(account.friends);
  const after = new Set(list);
  const added = list.filter((id) => !before.has(id));
  const missing = account.friends.filter((id) => !after.has(id));
  const removed = blanked ? [] : await confirmRemoved(account, missing, countDrop);
  // Only a long gap is worth mentioning, e.g. the browser was closed.
  const since = now - account.lastFriends > GAP_MS + 60_000 ? account.lastFriends : undefined;

  const events = added.map((id) => makeEvent(account, "added", id, { since }));
  if (!since) for (const id of added) (account.met ??= {})[id] = now;
  for (const [i, id] of removed.entries()) {
    const gone = i < 20 && (await isGone(id));
    events.push(makeEvent(account, "removed", id, { since, met: forgetFriend(account, id), gone: gone || undefined }));
  }
  const dropped = new Set(removed);
  account.friends = [...list, ...missing.filter((id) => !dropped.has(id))];
  account.lastFriends = now;
  return events;
}

async function diffRequests(account, hints) {
  const { list, complete } = await getRequests();
  const have = new Set(list.map((r) => r.id));
  const newest = account.newestRequest ?? 0;
  account.newestRequest = list.reduce((max, r) => Math.max(max, r.sentAt), newest);
  const unseenHints = [...hints].filter((id) => id !== account.id && !have.has(id));
  if (unseenHints.length) {
    const statuses = await getStatuses(account.id, unseenHints).catch(() => new Map());
    for (const id of unseenHints) {
      if (statuses.get(id) === "RequestReceived") list.push({ id, sentAt: Date.now(), mutual: 0 });
    }
  }

  const first = !account.requests;
  // Remembers requests that left the list too, in case Roblox drops one for a moment.
  const seen = new Map(account.seen ?? []);
  const events = [];
  for (const r of list) {
    const before = seen.get(r.id);
    seen.delete(r.id);
    seen.set(r.id, Math.max(r.sentAt, before ?? 0));
    if (first || (before !== undefined && r.sentAt <= before + 1000)) continue;
    // An old request that shows up again was only missing from the last answer.
    if (r.sentAt && r.sentAt < newest - 120_000 && !hints.has(r.id)) continue;
    events.push(makeEvent(account, "request", r.id, { at: r.sentAt || Date.now(), mutual: r.mutual || undefined }));
  }
  account.requests = list.sort((a, b) => b.sentAt - a.sentAt);
  account.requestsPartial = !complete;
  account.seen = [...seen].slice(-MAX_SEEN);
  return events;
}

// Roblox swaps in names like "[ Content Deleted 123 ]" or "####" itself. That's not the friend renaming.
const isRealName = (u) => !!u.name && ![u.name, u.displayName].some((n) => /^\[|^#+$/.test(n));

// Looks at every friend's name a few times a day and compares it with last time.
async function diffNames(account) {
  const now = Date.now();
  if (!account.friends?.length || now < (account.namesNext ?? 0)) return null;
  const lastLook = account.namesAt ?? 0;
  account.namesNext = now + NAMES_RETRY_MS;
  const found = [];
  for (let i = 0; i < account.friends.length; i += 100) {
    const userIds = account.friends.slice(i, i + 100);
    const { data } = await api(`${USERS}/users`, { method: "POST", body: { userIds, excludeBannedUsers: false } });
    for (const u of data) found.push({ id: u.id, name: u.name, displayName: u.displayName || u.name });
  }
  account.namesNext = now + NAMES_MS;
  account.namesAt = now;

  const before = account.names ?? {};
  const names = {};
  const changes = [];
  for (const id of account.friends) if (before[id]) names[id] = before[id];
  for (const u of found) {
    if (!isRealName(u)) continue;
    const to = { name: u.name, displayName: u.displayName };
    const from = before[u.id];
    if (from && (from.name !== to.name || from.displayName !== to.displayName)) changes.push({ id: u.id, from, to });
    names[u.id] = to;
  }
  account.names = names;
  if (!changes.length) return [];

  const log = await storeLock(async () => {
    const people = await load("people", {});
    for (const { id, to } of changes) if (people[id]) Object.assign(people[id], to);
    await chrome.storage.local.set({ people });
    return load("log", []);
  });
  // A friend of two accounts is only news once: the other account may have told it since this one last looked.
  const told = ({ id, to }) => {
    const last = log.findLast((e) => e.type === "renamed" && e.user === id && e.account !== account.id && e.at >= lastLook);
    return last?.to.name === to.name && last.to.displayName === to.displayName;
  };
  return changes.filter((c) => !told(c)).map(({ id, from, to }) => makeEvent(account, "renamed", id, { from, to }));
}

// Remembers who left, so coming back is told apart from a new friend.
async function markReturns(accounts, account, events, log) {
  const past = await load("past", {});
  if (!(account.id in past)) {
    past[account.id] = {};
    for (const e of log) {
      if (e.account !== account.id) continue;
      if (e.type === "removed") past[account.id][e.user] = e.at;
      else if (e.type === "added") delete past[account.id][e.user];
    }
  }
  for (const id of Object.keys(past)) if (!accounts[id]) delete past[id];
  const mine = past[account.id];
  for (const e of events) {
    if (e.type === "removed") mine[e.user] = e.at;
    else if (e.type === "added" && mine[e.user]) {
      e.left = mine[e.user];
      delete mine[e.user];
    }
  }
  const ids = Object.keys(mine);
  if (ids.length > MAX_PAST) for (const id of ids.sort((a, b) => mine[a] - mine[b]).slice(0, ids.length - MAX_PAST)) delete mine[id];
  return past;
}

const withoutTime = (account) => JSON.stringify({ ...account, lastSeen: 0 });

async function commit(account, events) {
  await storeLock(async () => {
    const accounts = await load("accounts", {});
    const old = accounts[account.id];
    if (!events.length && old && account.lastSeen - old.lastSeen < 60_000 && withoutTime(old) === withoutTime(account)) return;
    accounts[account.id] = account;
    const ids = Object.keys(accounts);
    if (ids.length > MAX_ACCOUNTS) {
      ids.sort((a, b) => accounts[a].lastSeen - accounts[b].lastSeen);
      delete accounts[ids[0]];
    }
    const save = { accounts };
    if (events.length) {
      for (const e of events) {
        if (handledHere.delete(`${e.account}:${e.user}`)) e.read = e.quiet = true;
      }
      const old = await load("log", []);
      save.past = await markReturns(accounts, account, events, old);
      const log = [...old, ...events];
      log.sort((a, b) => a.at - b.at);
      save.log = log.slice(-MAX_LOG);
      // Saved together with the new list, so a crash can't eat an alert.
      save.outbox = [...(await load("outbox", [])), ...events.filter((e) => !e.quiet)];
    }
    await chrome.storage.local.set(save);
  });
  if (events.length) await deliver().catch((e) => console.warn("Delivery failed:", e.message));
}

class AccountSwitched extends Error {}

async function checkMain(me, hints, force) {
  const accounts = await load("accounts", {});
  const account = accounts[me.id] ?? { id: me.id };
  Object.assign(account, { name: me.name, displayName: me.displayName || me.name, lastSeen: Date.now(), error: undefined });

  const [friendCount, requestCount] = (
    await Promise.allSettled([getCount("my/friends/count"), getCount("user/friend-requests/count")])
  ).map((r) => (r.status === "fulfilled" ? r.value : null));

  const now = Date.now();
  const due = (last) => force || !last || now - last >= FULL_CHECK_MS;
  const changed = (count, old, last) => (count === null ? now - (last ?? 0) >= 60_000 : count !== old);

  const events = [];
  const errors = [];
  let listsRead = false;
  if (hints.size && account.friends) {
    try {
      const found = await applyHints(account, hints);
      events.push(...found);
      for (const e of found) if (account.friendCount != null) account.friendCount += e.type === "added" ? 1 : -1;
    } catch (e) {
      errors.push(e);
    }
  }
  const friendsChanged = changed(friendCount, account.friendCount, account.lastFriends);
  // A new count gets a look at once. Looking again needs a pause, whatever the pace: Roblox's lists can trail behind for seconds.
  const paused = (tried, count, gap) => force || hints.size || !tried || tried.count !== count || now - tried.at >= gap;
  if (
    (friendsChanged || account.recheck > 0 || Object.keys(account.missing ?? {}).length || due(account.lastFriends)) &&
    paused(account.triedFriends, friendCount, account.recheck === 3 ? 2000 : 9000)
  ) {
    listsRead = true;
    account.triedFriends = { count: friendCount, at: now };
    try {
      const drop = friendCount === null ? 0 : (account.friendCount ?? 0) - friendCount;
      const found = await diffFriends(account, drop);
      events.push(...found);
      // The count can change a moment before the list does.
      if (friendsChanged && !found.length && account.friendCount != null) account.recheck = account.friends.length > 400 ? 1 : 3;
      else account.recheck = found.length ? 0 : Math.max(0, (account.recheck ?? 0) - 1);
      account.friendCount = friendCount;
    } catch (e) {
      errors.push(e);
    }
  }
  if (
    (changed(requestCount, account.requestCount, account.lastRequests) || hints.size || due(account.lastRequests)) &&
    paused(account.triedRequests, requestCount, account.requestTries === 1 ? 2000 : 9000)
  ) {
    listsRead = true;
    if (account.triedRequests?.count !== requestCount) account.requestTries = 0;
    account.triedRequests = { count: requestCount, at: now };
    try {
      const found = await diffRequests(account, hints);
      events.push(...found);
      account.lastRequests = now;
      // More requests than before but none new: the list is behind, so look again.
      const behind = !found.length && account.requestCount != null && requestCount > account.requestCount;
      account.requestTries = behind ? (account.requestTries ?? 0) + 1 : 0;
      if (!behind || account.requestTries >= 4) {
        account.requestCount = requestCount;
        account.requestTries = 0;
      }
    } catch (e) {
      errors.push(e);
    }
  }
  await learnDates(account).catch(() => (account.datesTry = now));
  // Signing in to another account halfway through would mix up the two.
  if ((events.length || listsRead) && (await getMe())?.id !== me.id) throw new AccountSwitched();
  await commit(account, events);
  // Names come last. Asking for hundreds of them can be slow or run into Roblox's limit, and friend news shouldn't wait for that.
  const renamed = await diffNames(account).catch((e) => (console.warn("Name check failed:", e.message), []));
  if (renamed) await commit(account, renamed);
  return { found: events, error: errors[0] };
}

// Fills in friendship dates one batch at a time.
async function learnDates(account) {
  if (!account.friends || Date.now() - (account.datesTry ?? 0) < 3600_000) return;
  account.met ??= {};
  const unknown = account.friends.filter((id) => account.met[id] === undefined).slice(0, 50);
  if (!unknown.length) return;
  const dates = await getFriendDates(unknown);
  for (const id of unknown) account.met[id] = dates[id] ?? 0;
}

// ---------- Who is online ----------

const getStars = async (accountId) => (await load("stars", {}))[accountId] ?? [];

async function checkOnline(me, asked) {
  const last = await load("online", {});
  const now = Date.now();
  const same = last.account === me.id;
  const stars = await getStars(me.id);
  if (!asked && (!stars.length || (same && now - last.at < onlineGap() - 500))) return;
  if (asked && same && now - last.at < 8000) return;

  const list = await getOnline(me.id);
  const seen = {};
  const news = [];
  const fresh = same && now - last.at < AWAY_MS;
  for (const id of stars) {
    const was = same ? last.seen?.[id] : undefined;
    const is = list[id];
    const cameOnline = now - (was?.online ?? 0) > AWAY_MS;
    seen[id] = {
      online: is ? now : was?.online ?? 0,
      playing: is?.state === "InGame" ? now : was?.playing ?? 0,
      game: is?.state === "InGame" ? is.place : was?.game,
    };
    // Unknown until now (just starred, or the browser was closed): stay quiet.
    if (!fresh || !was || !is) continue;
    if (is.state === "InGame" && (now - was.playing > AWAY_MS || (is.place && was.game !== is.place))) news.push({ id, kind: "playing", cameOnline, ...is });
    else if (is.state !== "InGame" && cameOnline) news.push({ id, kind: "online", ...is });
  }
  await chrome.storage.local.set({ online: { account: me.id, at: now, list, seen } });
  if (news.length) await tellOnline(me, news);
}

async function tellOnline(me, news) {
  const settings = await getSettings();
  if (!settings.playing) for (const n of news) if (n.cameOnline) n.kind = "online";
  const wanted = news.filter((n) => settings.enabled && settings[n.kind] && Date.now() > settings.snoozeUntil);
  if (!wanted.length || (settings.hold && (await amIPlaying(me.id).catch(() => false)))) return;
  const people = await lookUpPeople(wanted.map((n) => n.id)).catch(() => ({}));
  for (const n of wanted.slice(0, MAX_TOASTS)) {
    const person = people[n.id];
    const playing = n.kind === "playing";
    const canJoin = playing && n.place && n.server;
    await toast(`${canJoin ? "join" : "user"}:${n.id}:${n.place}:${n.server}`, {
      title: `${nameOf(person, n.id)} is ${playing ? "playing" : n.state === "InStudio" ? "in Studio" : "online"}`,
      message: playing && n.game ? n.game : person?.name ? `@${person.name}` : "",
      ...(await pictureFor(person)),
      buttons: [...(canJoin ? [{ title: "Join" }] : []), { title: "View profile" }],
    });
  }
}

async function checkOthers(me) {
  const { others } = await getSettings();
  if (!others) return;
  const now = Date.now();
  for (const account of Object.values(await load("accounts", {}))) {
    if (account.id === me.id || now - (account.lastTry ?? 0) < OTHER_ACCOUNT_MS) continue;
    account.lastTry = now;
    let events = [];
    try {
      events = await diffFriends(account, 0, false);
      account.error = undefined;
    } catch (e) {
      account.error = e.message;
    }
    await commit(account, events);
  }
}

let queued = null;

function check({ hints = [], force = false, online = false } = {}) {
  if (queued) {
    for (const h of hints) queued.hints.add(h);
    queued.force ||= force;
    queued.online ||= online;
    return queued.promise;
  }
  lastLook = Date.now();
  const job = { hints: new Set(hints), force, online };
  queued = job;
  job.promise = checkLock(async () => {
    queued = null;
    try {
      const me = await getMe();
      if (!me) {
        stopLive();
        await setStatus({ signedIn: false, account: null, error: null, lastCheck: Date.now() });
        return [];
      }
      startLive(me.id);
      const { found, error } = await checkMain(me, job.hints, job.force);
      await checkOnline(me, job.online).catch((e) => console.warn("Online check failed:", e.message));
      await checkOthers(me);
      await deliver().catch((e) => console.warn("Delivery failed:", e.message));
      await setStatus({ signedIn: true, account: me.id });
      if (error) await noteFailure(error);
      else {
        failures = 0;
        const { lastCheck = 0 } = await load("status", {});
        await setStatus({ error: null, eased: isEased(), ...(Date.now() - lastCheck > 9000 && { lastCheck: Date.now() }) });
      }
      return found;
    } catch (e) {
      if (e instanceof AccountSwitched) recheckIn(500);
      else await noteFailure(e);
      return [];
    }
  });
  return job.promise;
}

async function noteFailure(e) {
  failures++;
  console.warn("Check failed:", e.message);
  // One hiccup is normal, only a lasting problem gets shown.
  if (failures >= 3) await setStatus({ error: e.status === 429 ? "busy" : "offline" });
}

// ---------- Live feed (SignalR over a web socket) ----------

const RS = "\x1e";
let live = null;
let liveRetryAt = 0;
let liveFails = 0;

function stopLive() {
  if (!live) return;
  const old = live;
  live = null;
  clearInterval(old.timer);
  old.socket.onclose = old.socket.onmessage = old.socket.onerror = null;
  old.socket.close();
  setStatus({ live: false });
}

function startLive(accountId) {
  if (live && live.accountId !== accountId) {
    stopLive();
    liveRetryAt = 0;
  }
  if (live || Date.now() < liveRetryAt) return;

  const socket = new WebSocket(LIVE_URL);
  const conn = { accountId, socket, heard: Date.now(), ready: false };
  live = conn;
  const send = (msg) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(msg) + RS);

  const lost = () => {
    if (live !== conn) return;
    stopLive();
    liveFails = conn.ready ? 0 : liveFails + 1;
    const wait = Math.min(300_000, 3000 * 2 ** liveFails);
    liveRetryAt = Date.now() + wait;
    // Whatever happened while the line was down gets picked up here.
    if (conn.ready) setTimeout(() => check(), wait + 50);
  };

  // The regular traffic also keeps this worker from being put to sleep.
  conn.timer = setInterval(() => {
    if (Date.now() - conn.heard > 60_000) lost();
    else if (conn.ready) send({ type: 6 });
  }, 15_000);

  socket.onopen = () => send({ protocol: "json", version: 1 });
  socket.onclose = lost;
  socket.onerror = lost;
  socket.onmessage = ({ data }) => {
    conn.heard = Date.now();
    for (const part of String(data).split(RS)) {
      if (!part) continue;
      let msg;
      try {
        msg = JSON.parse(part);
      } catch {
        continue;
      }
      if (!conn.ready && !msg.type) {
        if (msg.error) return lost();
        conn.ready = true;
        liveFails = 0;
        setStatus({ live: true });
      } else if (msg.type === 7) {
        return lost();
      } else if (msg.type === 1 && /friend/i.test(String(msg.arguments?.[0]))) {
        onFriendNews(accountId, msg.arguments[1]);
      }
    }
  };
}

// The feed only says "look now". What changed always comes from the lists.
async function onFriendNews(accountId, raw) {
  const hints = [];
  try {
    const { EventArgs: args = {} } = typeof raw === "string" ? JSON.parse(raw) : raw;
    for (const id of [args.UserId1, args.UserId2]) {
      if (Number(id) > 0 && Number(id) !== accountId) hints.push(Number(id));
    }
  } catch {}
  for (const wait of [0, 2000, 6000]) {
    await sleep(wait);
    if ((await check({ hints, force: !hints.length })).length) return;
  }
}

// ---------- Notifications ----------

function howLong(ms) {
  const days = Math.floor(ms / 86_400_000);
  const [n, unit] = days >= 730 ? [Math.floor(days / 365), "year"] : days >= 60 ? [Math.floor(days / 30.4), "month"] : [days, "day"];
  return n < 1 ? "under a day" : `${n} ${unit}${n === 1 ? "" : "s"}`;
}

const pictureFor = async (person) => {
  const icon = person?.pic && (await roundPicture(person.pic).catch(() => null));
  return icon ? { iconUrl: icon } : {};
};

const nameOf = (person, id) => person?.displayName || person?.name || `User ${id}`;

function describe(event, person) {
  const name = nameOf(person, event.user);
  const handle = person?.name ? `@${person.name}` : "";
  if (event.type === "request") {
    const mutual = event.mutual ? `${event.mutual} mutual friend${event.mutual === 1 ? "" : "s"}` : "";
    return { title: `${name} sent you a friend request`, message: [handle, mutual].filter(Boolean).join(" · ") };
  }
  if (event.type === "renamed") {
    const { from, to } = event;
    const handles = from.name === to.name ? `@${to.name}` : `@${from.name} is now @${to.name}`;
    const title = from.displayName === to.displayName ? `${to.displayName} changed their username` : `${from.displayName} is now ${to.displayName}`;
    return { title, message: handles };
  }
  if (event.type === "added" && event.left) {
    const away = event.at - event.left >= 86_400_000 ? `Back after ${howLong(event.at - event.left)}` : "";
    return { title: `${name} is your friend again`, message: [away, handle].filter(Boolean).join(" · ") };
  }
  if (event.type === "added") return { title: `You and ${name} are now friends`, message: handle };
  if (event.gone) return { title: `${name} left your friends list`, message: `${handle} was banned or deleted by Roblox`.trim() };
  // Length goes first: Windows cuts long lines at the end.
  const lasted = event.met ? `Friends for ${howLong(event.at - event.met)}` : "";
  return { title: `${name} is no longer your friend`, message: [lasted, handle].filter(Boolean).join(" · ") };
}

async function toast(id, options) {
  const { sound, sticky } = await getSettings();
  const full = {
    type: "basic",
    iconUrl: chrome.runtime.getURL("icons/128.png"),
    silent: !sound,
    requireInteraction: sticky,
    ...options,
    message: options.message || " ",
  };
  if (PLAIN_ALERTS) for (const key of ["buttons", "silent", "requireInteraction"]) delete full[key];
  try {
    await chrome.notifications.create(id, full);
  } catch {
    for (const key of ["buttons", "silent", "requireInteraction"]) delete full[key];
    full.iconUrl = chrome.runtime.getURL("icons/128.png");
    // Blocked alerts must not stop the checks. The change is in the list either way.
    await chrome.notifications.create(id, full).catch((e) => console.warn("Alert not shown:", e.message));
  }
}

const deliverLock = makeLock();
let holdUntil = 0;

function deliver() {
  return deliverLock(async () => {
    const outbox = await load("outbox", []);
    await updateBadge();
    if (!outbox.length) return;
    const settings = await getSettings();
    const wanted = outbox.filter((e) => settings.enabled && settings[e.type] && Date.now() > settings.snoozeUntil);
    if (wanted.length && settings.hold) {
      if (pace() < EASY_PACE && Date.now() < holdUntil) return;
      const me = await getMe().catch(() => null);
      if (me && (await amIPlaying(me.id).catch(() => false))) {
        holdUntil = Date.now() + EASY_PACE * 1000;
        return;
      }
    }
    if (wanted.length) {
      const people = await lookUpPeople(wanted.slice(0, 50).map((e) => e.user)).catch(() => ({}));
      const accounts = await load("accounts", {});
      const several = Object.keys(accounts).length > 1;
      const notes = await load("notes", {});
      if (wanted.length > MAX_TOASTS) {
        const n = (type) => wanted.filter((e) => e.type === type).length;
        const parts = [
          n("request") && `${n("request")} friend request${n("request") === 1 ? "" : "s"}`,
          n("added") && `${n("added")} new friend${n("added") === 1 ? "" : "s"}`,
          n("removed") && `${n("removed")} no longer friends`,
          n("renamed") && `${n("renamed")} name change${n("renamed") === 1 ? "" : "s"}`,
        ].filter(Boolean);
        await toast(`many:${wanted[0].id}`, {
          title: `${wanted.length} friend updates`,
          message: parts.join(", "),
        });
      } else {
        for (const e of wanted) {
          const { title, message } = describe(e, people[e.user]);
          const note = notes[e.user] && `Note: ${notes[e.user]}`;
          await toast(`event:${e.id}`, {
            title,
            message: [message, note].filter(Boolean).join("\n"),
            ...(await pictureFor(people[e.user])),
            ...(several && accounts[e.account] && { contextMessage: `On your account @${accounts[e.account].name}` }),
            buttons:
              e.type === "request" ? [{ title: "Accept" }, { title: "Decline" }] : [{ title: "View profile" }],
          });
        }
      }
    }
    const done = new Set(outbox.map((e) => e.id));
    await storeLock(async () => {
      const left = (await load("outbox", [])).filter((e) => !done.has(e.id));
      await chrome.storage.local.set({ outbox: left });
    });
  });
}

async function updateBadge() {
  const unread = (await load("log", [])).filter((e) => !e.read).length;
  await chrome.action.setBadgeText({ text: unread > 99 ? "99+" : unread ? String(unread) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#e5484d" });
  await chrome.action.setBadgeTextColor({ color: "#ffffff" });
}

const openTab = (path) => chrome.tabs.create({ url: `https://www.roblox.com/${path}` });
const REQUESTS_PAGE = "users/friends#!/friend-requests";

async function answerRequest(accountId, user, accept) {
  let me;
  try {
    me = await getMe();
  } catch {
    return { ok: false, reason: "Can't reach Roblox" };
  }
  if (!me) return { ok: false, reason: "Sign in to Roblox first" };
  if (me.id !== accountId) return { ok: false, reason: "Sent to your other account" };
  const key = `${me.id}:${user}`;
  if (accept) {
    handledHere.add(key);
    setTimeout(() => handledHere.delete(key), 60_000);
  }
  try {
    await api(`${FRIENDS}/users/${user}/${accept ? "accept" : "decline"}-friend-request`, { method: "POST", body: {} });
  } catch (e) {
    handledHere.delete(key);
    return { ok: false, reason: e.status === 429 ? "Roblox says slow down" : "Roblox said no" };
  }
  check({ force: true });
  return { ok: true };
}

const markRead = (ids) =>
  storeLock(async () => {
    const log = await load("log", []);
    for (const e of log) if (!ids || ids.includes(e.id)) e.read = true;
    await chrome.storage.local.set({ log });
  }).then(updateBadge);

async function onToast(id, button) {
  chrome.notifications.clear(id);
  if (id.startsWith("many:")) return openTab("users/friends#!/friends");
  const [kind, user, place, server] = id.split(":");
  if (kind === "join" && button === 0) return openTab(`games/start?${new URLSearchParams({ placeId: place, gameInstanceId: server })}`);
  if (kind === "join" || kind === "user") return openTab(`users/${user}/profile`);
  if (kind !== "event") return;
  const eventId = id.slice(6);
  const event = (await load("log", [])).find((e) => e.id === eventId);
  if (!event) return;
  await markRead([eventId]);
  if (event.type === "request" && PLAIN_ALERTS) return openTab(REQUESTS_PAGE);
  if (event.type !== "request" || button === undefined) return openTab(`users/${event.user}/profile`);
  const accept = button === 0;
  const result = await answerRequest(event.account, event.user, accept);
  if (!result.ok) {
    await toast(`info:${eventId}`, {
      title: accept ? "Couldn't accept the request" : "Couldn't decline the request",
      message: `${result.reason}. Try it on the Roblox page.`,
    });
    await openTab(REQUESTS_PAGE);
  }
}

// ---------- Messages from the popup ----------

const actions = {
  check: () => check({ force: true }).then(() => true),
  online: () => check({ online: true }).then(() => true),
  star: ({ account, user, on }) =>
    storeLock(async () => {
      const stars = await load("stars", {});
      const mine = new Set(stars[account]);
      if (on) mine.add(user);
      else mine.delete(user);
      await chrome.storage.local.set({ stars: { ...stars, [account]: [...mine] } });
      return true;
    }),
  note: ({ user, text }) =>
    storeLock(async () => {
      const notes = await load("notes", {});
      const clean = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_NOTE);
      if (clean) notes[user] = clean;
      else delete notes[user];
      await chrome.storage.local.set({ notes });
      return true;
    }),
  read: () => markRead(),
  answer: ({ account, user, accept }) => answerRequest(account, user, accept),
  people: ({ ids }) => lookUpPeople(ids),
  settings: async ({ patch }) => {
    await storeLock(async () => {
      const settings = { ...(await getSettings()), ...patch };
      if ("every" in patch) {
        every = settings.every = tidyPace(patch.every);
        easedUntil = 0;
      }
      if ("hold" in patch) holdUntil = 0;
      await chrome.storage.local.set({ settings });
    });
    if ("every" in patch) await setStatus({ eased: false });
    return true;
  },
  clear: async () => {
    await storeLock(async () => {
      const past = Object.fromEntries(Object.keys(await load("accounts", {})).map((id) => [id, {}]));
      await chrome.storage.local.set({ log: [], past });
    });
    await updateBadge();
    return true;
  },
  test: async () => {
    await toast(`info:test-${Date.now()}`, {
      title: "Alerts are working",
      message: "Friend news will pop up right here.",
    });
    return true;
  },
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const action = sender.id === chrome.runtime.id && Object.hasOwn(actions, msg?.do) && actions[msg.do];
  if (!action) return false;
  Promise.resolve(action(msg)).then(
    (value) => reply(value ?? null),
    (e) => reply({ ok: false, reason: e.message }),
  );
  return true;
});

chrome.notifications.onClicked.addListener((id) => onToast(id));
chrome.notifications.onButtonClicked?.addListener((id, button) => onToast(id, button));
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "tick") ready.then(() => isTime() && check());
});
chrome.runtime.onStartup.addListener(() => check({ force: true }));
chrome.runtime.onInstalled.addListener(() => check({ force: true }));

// Without the live feed this does the watching. The storage call resets the
// browser's idle timer, so the worker isn't shut down between looks.
let quiet = 0;
setInterval(async () => {
  // The live feed brings friend news by itself. Favorites coming online still have to be looked up.
  const wanted = () => !queued && failures < 3 && (live?.ready ? Date.now() - lastLook >= onlineGap() - 500 : isTime());
  if (!wanted() && ++quiet % 10) return;
  const { signedIn, account } = await load("status", {});
  if (!signedIn || (live?.ready && !(await getStars(account)).length)) return;
  if (wanted()) check();
}, 1000);

const ready = (async () => {
  every = tidyPace((await getSettings()).every);
  lastLook ||= (await load("status", {})).lastCheck ?? 0;
  // A clock that was set back must not stop the checks.
  if (lastLook > Date.now()) lastLook = 0;
})().catch((e) => console.warn("Settings not read:", e.message));

// Runs on every worker start, because browsers sometimes drop alarms.
(async () => {
  await ready;
  await setStatus({ live: live?.ready === true });
  const alarm = await chrome.alarms.get("tick");
  if (alarm?.periodInMinutes !== TICK_MINUTES) await chrome.alarms.create("tick", { periodInMinutes: TICK_MINUTES });
  await deliver().catch((e) => console.warn("Delivery failed:", e.message));
  if (isTime()) await check();
})();
