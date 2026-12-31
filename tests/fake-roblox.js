// A stand-in for the few Roblox addresses the extension uses.
const https = require("node:https");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { WebSocketServer } = require("ws");

const OUT = path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });
const RS = "\x1e";

function cert() {
  const key = path.join(OUT, "key.pem");
  const crt = path.join(OUT, "cert.pem");
  if (!fs.existsSync(crt)) {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", crt, "-days", "3650", "-subj", "/CN=fake"], {
      stdio: "ignore",
      env: { ...process.env, MSYS_NO_PATHCONV: "1" },
    });
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(crt) };
}

function fakeRoblox(port) {
  const world = {
    me: 1000,
    sameSite: "Lax",
    people: {},
    friends: { 1000: new Set() },
    requests: [],
    fail: {}, // path fragment -> status
    hideFromList: new Set(),
    blank: new Set(),
    requestLag: 0,
    wsDown: false,
    hits: {},
    sockets: new Set(),
    wsCookies: [],
    posts: [],
    presence: {},
    reports: [],
    since: {},
  };
  const person = (id) => world.people[id] ?? { name: `user_${id}`, displayName: `User ${id}` };
  const areFriends = (a, b) => world.friends[a]?.has(b);

  const server = https.createServer(cert(), (req, res) => {
    const url = new URL(req.url, `https://${req.headers.host}`);
    const p = url.pathname;
    const signedIn = /ROBLOSECURITY=ok/.test(req.headers.cookie ?? "") && world.me;
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const send = (status, data, headers = {}) => {
        res.writeHead(status, { "content-type": "application/json", ...headers });
        res.end(JSON.stringify(data));
      };
      if (url.hostname === "www.roblox.com") {
        res.writeHead(200, {
          "content-type": "text/html",
          "set-cookie": `.ROBLOSECURITY=ok; Domain=.roblox.com; Path=/; Secure; HttpOnly; Max-Age=99999; SameSite=${world.sameSite}`,
        });
        return res.end("<title>fake</title>");
      }
      if (url.hostname.endsWith("rbxcdn.com")) {
        if (world.fail.cdn) return send(500, {});
        if (world.drawPerson) {
          res.writeHead(200, { "content-type": "image/svg+xml" });
          return res.end(world.drawPerson(Number(p.slice(1))));
        }
        const hue = (Number(p.replace(/\D/g, "")) * 47) % 360;
        res.writeHead(200, { "content-type": "image/png" });
        return res.end(png(hue));
      }
      if (p === "/__report") {
        world.reports.push(JSON.parse(body));
        return send(200, world.answerReport ?? {});
      }
      world.hits[p] = (world.hits[p] ?? 0) + 1;
      for (const [part, status] of Object.entries(world.fail)) if (p.includes(part)) return send(status, { errors: [] }, status === 429 ? { "retry-after": "1" } : {});

      if (p === "/v1/users/authenticated") return signedIn ? send(200, { id: world.me, ...person(world.me) }) : send(401, {});
      if (p === "/v1/users" && req.method === "POST") {
        const ids = JSON.parse(body).userIds;
        return send(200, { data: ids.map((id) => ({ id, ...person(id) })) });
      }
      if (p === "/v1/users/avatar-headshot") {
        const ids = url.searchParams.get("userIds").split(",").map(Number);
        return send(200, { data: ids.map((id) => ({ targetId: id, state: "Completed", imageUrl: `https://tr.rbxcdn.com/${id}` })) });
      }
      if (!signedIn) return send(403, {});
      if (p === "/v1/my/friends/count") return send(200, { count: world.friends[world.me].size });
      if (p === "/v1/user/friend-requests/count") return send(200, { count: world.requests.length });
      if (p === "/v1/my/friends/requests") {
        const at = Number(url.searchParams.get("cursor") || 0);
        const page = world.requests.slice(at + (world.requestLag > 0 && world.requestLag-- ? 1 : 0), at + 100);
        return send(200, {
          data: page.map((r) => ({ id: r.id, name: "", friendRequest: { senderId: r.id, sentAt: new Date(r.at).toISOString() }, mutualFriendsList: r.mutual ?? [] })),
          nextPageCursor: at + 100 < world.requests.length ? String(at + 100) : null,
        });
      }
      if (p === "/v1/presence/users") {
        const ids = JSON.parse(body).userIds;
        return send(200, { userPresences: ids.map((id) => ({ userId: id, userPresenceType: world.presence[id]?.type ?? 0 })) });
      }
      if (p === "/profile-insights-api/v1/multiProfileInsights") {
        const ids = JSON.parse(body).userIds;
        return send(200, {
          userInsights: ids.map((id) => ({
            targetUser: Number(id),
            profileInsights: world.since[id] ? [{ insightCase: 4, friendshipAgeInsight: { friendsSinceDateTime: { seconds: Math.floor(world.since[id] / 1000), nanos: 0 } } }] : [],
          })),
        });
      }
      let m;
      if (/^\/v1\/users\/\d+\/friends\/online$/.test(p)) {
        const names = ["Offline", "Online", "InGame", "InStudio"];
        const on = [...world.friends[world.me]].filter((id) => world.presence[id]?.type);
        return send(200, { data: on.map((id) => ({ id, userPresence: { UserPresenceType: names[world.presence[id].type], lastLocation: world.presence[id].game ?? "Website", placeId: world.presence[id].place ?? null, gameInstanceId: world.presence[id].server ?? null } })) });
      }
      if ((m = p.match(/^\/v1\/users\/(\d+)\/friends\/find$/))) {
        const all = [...(world.friends[m[1]] ?? [])].filter((id) => !world.hideFromList.has(id));
        const at = Number(url.searchParams.get("cursor") || 0);
        const more = at + 50 < all.length;
        return send(200, { PageItems: [...all.slice(at, at + 50).map((id) => ({ id: world.blank.has(id) ? -1 : id })), { id: -1 }], NextCursor: more ? String(at + 50) : null, HasMore: more });
      }
      if ((m = p.match(/^\/v1\/users\/(\d+)\/friends\/statuses$/))) {
        const ids = url.searchParams.get("userIds").split(",").map(Number);
        return send(200, {
          data: ids.map((id) => ({
            id,
            status: areFriends(m[1], id) ? "Friends" : world.requests.some((r) => r.id === id) ? "RequestReceived" : "NotFriends",
          })),
        });
      }
      if ((m = p.match(/^\/v1\/users\/(\d+)\/(accept|decline)-friend-request$/))) {
        if (req.headers["x-csrf-token"] !== "tok") return send(403, {}, { "x-csrf-token": "tok" });
        const id = Number(m[1]);
        world.posts.push(`${m[2]}:${id}`);
        world.requests = world.requests.filter((r) => r.id !== id);
        if (m[2] === "accept") world.friends[world.me].add(id);
        return send(200, {});
      }
      if ((m = p.match(/^\/v1\/users\/(\d+)$/))) return send(200, { id: Number(m[1]), ...person(m[1]), isBanned: !!person(m[1]).banned });
      send(404, {});
    });
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const ok = /ROBLOSECURITY=ok/.test(req.headers.cookie ?? "");
    world.wsCookies.push(ok);
    if (world.wsDown || !ok) return socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
    wss.handleUpgrade(req, socket, head, (ws) => {
      world.sockets.add(ws);
      ws.on("close", () => world.sockets.delete(ws));
      ws.on("message", (raw) => {
        for (const part of String(raw).split(RS).filter(Boolean)) {
          const msg = JSON.parse(part);
          if (msg.protocol) ws.send(`{}${RS}`);
          if (msg.type === 6) ws.send(`{"type":6}${RS}`);
        }
      });
    });
  });

  world.push = (type, other) => {
    const inner = JSON.stringify({ Type: type, EventArgs: { UserId1: other, UserId2: world.me }, SequenceNumber: 1 });
    for (const ws of world.sockets) ws.send(JSON.stringify({ type: 1, target: "notification", arguments: ["FriendshipNotifications", inner, 1] }) + RS);
  };
  world.dropSockets = () => world.sockets.forEach((s) => s.terminate());
  return new Promise((r) => server.listen(port, "127.0.0.1", () => r({ world, close: () => (world.dropSockets(), server.closeAllConnections(), server.close()) })));
}

// Smallest possible solid-colour PNG, one hue per person.
const zlib = require("node:zlib");
function png(hue) {
  const f = (n) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (0.55 - 0.3 * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  const n = 60;
  const raw = Buffer.alloc((n * 3 + 1) * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) raw.set([f(0), f(8), f(4)], y * (n * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => {
    const b = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(b.length + 8);
    out.writeUInt32BE(data.length);
    b.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(b), b.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(n, 0);
  head.writeUInt32BE(n, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

module.exports = { cert, fakeRoblox, OUT };
