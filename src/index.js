import { pickGiftee } from "./draw.js";
import {
  hashPassword,
  verifyPassword,
  createSession,
  sessionCookie,
  clearCookie,
  currentUser,
  destroySession,
} from "./auth.js";

const EVENT_TYPES = ["secret-santa", "secret-friend", "gift-exchange", "other"];
const THEMES = ["christmas", "winter", "gold", "candy", "forest", "midnight"];
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
const MIN_PARTICIPANTS = 3;
const MAX_PARTICIPANTS = 200;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });

function isAdmin(env, user) {
  return !!user && user.email.toLowerCase() === String(env.ADMIN_EMAIL || "").toLowerCase();
}

async function body(request) {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "Invalid JSON body.");
  }
}

function str(v, max, field, required = false) {
  const s = typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();
  if (required && !s) throw new HttpError(400, `${field} is required.`);
  if (s.length > max) throw new HttpError(400, `${field} is too long (max ${max} characters).`);
  return s || null;
}

function generateCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

function normalizeCode(code) {
  return String(code || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function cleanParticipants(list) {
  if (!Array.isArray(list)) throw new HttpError(400, "Participants must be a list of names.");
  const names = list.map((n) => String(n || "").replace(/\s+/g, " ").trim()).filter(Boolean);
  if (names.length < MIN_PARTICIPANTS) throw new HttpError(400, `Add at least ${MIN_PARTICIPANTS} people.`);
  if (names.length > MAX_PARTICIPANTS) throw new HttpError(400, `At most ${MAX_PARTICIPANTS} people per event.`);
  const seen = new Set();
  for (const n of names) {
    if (n.length > 80) throw new HttpError(400, `Name too long: ${n.slice(0, 20)}…`);
    const k = n.toLowerCase();
    if (seen.has(k)) throw new HttpError(400, `"${n}" appears more than once. Names must be unique.`);
    seen.add(k);
  }
  return names;
}

function eventFields(input) {
  const type = EVENT_TYPES.includes(input.type) ? input.type : "secret-santa";
  const theme = THEMES.includes(input.theme) ? input.theme : "christmas";
  return {
    name: str(input.name, 100, "Event name", true),
    type,
    theme,
    description: str(input.description, 1000, "Description"),
    event_date: str(input.eventDate, 20, "Date"),
    budget: str(input.budget, 40, "Budget"),
  };
}

function eventOut(e) {
  return {
    id: e.id,
    code: e.code,
    name: e.name,
    type: e.type,
    theme: e.theme,
    description: e.description,
    eventDate: e.event_date,
    budget: e.budget,
    createdAt: e.created_at,
  };
}

async function loadEvent(db, id) {
  const e = await db.prepare("SELECT * FROM events WHERE id = ?").bind(id).first();
  if (!e) throw new HttpError(404, "Event not found.");
  return e;
}

async function loadParticipants(db, eventId) {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.name, p.claimed_by, p.claimed_at, p.giftee_id, u.email AS claimed_email
       FROM participants p LEFT JOIN users u ON u.id = p.claimed_by
       WHERE p.event_id = ? ORDER BY p.name COLLATE NOCASE`,
    )
    .bind(eventId)
    .all();
  return results;
}

async function isMember(db, userId, eventId) {
  return !!(await db
    .prepare("SELECT 1 FROM memberships WHERE user_id = ? AND event_id = ?")
    .bind(userId, eventId)
    .first());
}

// ---------- handlers ----------

async function register(request, env) {
  const input = await body(request);
  const email = str(input.email, 254, "Email", true).toLowerCase();
  const password = typeof input.password === "string" ? input.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Enter a valid email.");
  if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters.");
  if (password.length > 200) throw new HttpError(400, "Password is too long.");

  const exists = await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first();
  if (exists) throw new HttpError(409, "An account with this email already exists.");

  const hash = await hashPassword(password);
  const res = await env.DB.prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)").bind(email, hash).run();
  const token = await createSession(env.DB, res.meta.last_row_id);
  const secure = new URL(request.url).protocol === "https:";
  return json({ email, isAdmin: isAdmin(env, { email }) }, 201, { "Set-Cookie": sessionCookie(token, secure) });
}

async function login(request, env) {
  const input = await body(request);
  const email = String(input.email || "").trim().toLowerCase();
  const password = String(input.password || "");
  const user = await env.DB.prepare("SELECT id, email, password_hash FROM users WHERE email = ?").bind(email).first();
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    throw new HttpError(401, "Wrong email or password.");
  }
  // Housekeeping: drop this user's expired sessions.
  await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at < ?").bind(user.id, Date.now()).run();
  const token = await createSession(env.DB, user.id);
  const secure = new URL(request.url).protocol === "https:";
  return json({ email: user.email, isAdmin: isAdmin(env, user) }, 200, { "Set-Cookie": sessionCookie(token, secure) });
}

async function logout(request, env, user) {
  if (user) await destroySession(env.DB, user.tokenHash);
  const secure = new URL(request.url).protocol === "https:";
  return json({ ok: true }, 200, { "Set-Cookie": clearCookie(secure) });
}

async function listMyEvents(env, user) {
  const owned = await env.DB.prepare(
    `SELECT e.*,
       (SELECT COUNT(*) FROM participants p WHERE p.event_id = e.id) AS participant_count,
       (SELECT COUNT(*) FROM participants p WHERE p.event_id = e.id AND p.claimed_by IS NOT NULL) AS claimed_count
     FROM events e WHERE e.owner_id = ? ORDER BY e.created_at DESC, e.id DESC`,
  )
    .bind(user.id)
    .all();
  const joined = await env.DB.prepare(
    `SELECT e.*, me.name AS my_name, g.name AS giftee_name, m.joined_at
     FROM memberships m
     JOIN events e ON e.id = m.event_id
     LEFT JOIN participants me ON me.event_id = e.id AND me.claimed_by = m.user_id
     LEFT JOIN participants g ON g.id = me.giftee_id
     WHERE m.user_id = ? ORDER BY m.joined_at DESC, e.id DESC`,
  )
    .bind(user.id)
    .all();
  return json({
    owned: owned.results.map((e) => ({
      ...eventOut(e),
      participantCount: e.participant_count,
      claimedCount: e.claimed_count,
    })),
    joined: joined.results.map((e) => ({ ...eventOut(e), myName: e.my_name, gifteeName: e.giftee_name })),
  });
}

async function insertParticipants(db, eventId, names) {
  const stmt = db.prepare("INSERT INTO participants (event_id, name) VALUES (?, ?)");
  return names.map((n) => stmt.bind(eventId, n));
}

async function createEvent(request, env, user) {
  const input = await body(request);
  const f = eventFields(input);
  const names = cleanParticipants(input.participants);

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    try {
      const res = await env.DB.prepare(
        `INSERT INTO events (owner_id, code, name, type, theme, description, event_date, budget)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(user.id, code, f.name, f.type, f.theme, f.description, f.event_date, f.budget)
        .run();
      const eventId = res.meta.last_row_id;
      await env.DB.batch(await insertParticipants(env.DB, eventId, names));
      return json({ id: eventId, code }, 201);
    } catch (err) {
      if (!/UNIQUE constraint failed: events\.code/.test(String(err))) throw err;
    }
  }
  throw new HttpError(500, "Could not generate a unique code, please try again.");
}

async function getEvent(env, user, id, adminMode) {
  const e = await loadEvent(env.DB, id);
  const owner = e.owner_id === user.id;
  const member = await isMember(env.DB, user.id, id);
  const admin = adminMode && isAdmin(env, user);
  if (!owner && !member && !admin) throw new HttpError(404, "Event not found.");

  const participants = await loadParticipants(env.DB, id);
  const byId = new Map(participants.map((p) => [p.id, p]));
  const mine = participants.find((p) => p.claimed_by === user.id);
  const ownerRow = await env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(e.owner_id).first();

  return json({
    ...eventOut(e),
    isOwner: owner,
    isMember: member,
    ownerEmail: owner || admin ? ownerRow?.email : undefined,
    me: mine ? { id: mine.id, name: mine.name } : null,
    giftee: mine && mine.giftee_id ? { id: mine.giftee_id, name: byId.get(mine.giftee_id)?.name } : null,
    participants: participants.map((p) => ({
      id: p.id,
      name: p.name,
      claimed: p.claimed_by != null,
      // Only the admin sees who is who and who gives to whom.
      ...(admin
        ? {
            claimedEmail: p.claimed_email,
            claimedAt: p.claimed_at,
            gifteeName: p.giftee_id ? byId.get(p.giftee_id)?.name : null,
          }
        : {}),
    })),
  });
}

async function updateEvent(request, env, user, id) {
  const e = await loadEvent(env.DB, id);
  if (e.owner_id !== user.id) throw new HttpError(403, "Only the organizer can edit this event.");
  const input = await body(request);
  const f = eventFields({ ...eventOut(e), ...input });
  const statements = [
    env.DB.prepare(
      "UPDATE events SET name = ?, type = ?, theme = ?, description = ?, event_date = ?, budget = ? WHERE id = ?",
    ).bind(f.name, f.type, f.theme, f.description, f.event_date, f.budget, id),
  ];
  if (input.participants !== undefined) {
    const names = cleanParticipants(input.participants);
    const claimed = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM participants WHERE event_id = ? AND claimed_by IS NOT NULL",
    )
      .bind(id)
      .first();
    if (claimed.n > 0) {
      throw new HttpError(409, "People have already drawn. Reset the draw before changing the list.");
    }
    statements.push(env.DB.prepare("DELETE FROM participants WHERE event_id = ?").bind(id));
    statements.push(...(await insertParticipants(env.DB, id, names)));
  }
  await env.DB.batch(statements);
  return json({ ok: true });
}

async function deleteEvent(env, user, id, adminMode) {
  const e = await loadEvent(env.DB, id);
  if (e.owner_id !== user.id && !(adminMode && isAdmin(env, user))) {
    throw new HttpError(403, "Only the organizer can delete this event.");
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE participants SET giftee_id = NULL WHERE event_id = ?").bind(id),
    env.DB.prepare("DELETE FROM participants WHERE event_id = ?").bind(id),
    env.DB.prepare("DELETE FROM memberships WHERE event_id = ?").bind(id),
    env.DB.prepare("DELETE FROM events WHERE id = ?").bind(id),
  ]);
  return json({ ok: true });
}

async function resetEvent(env, user, id, adminMode) {
  const e = await loadEvent(env.DB, id);
  if (e.owner_id !== user.id && !(adminMode && isAdmin(env, user))) {
    throw new HttpError(403, "Only the organizer can reset the draw.");
  }
  await env.DB.prepare(
    "UPDATE participants SET claimed_by = NULL, claimed_at = NULL, giftee_id = NULL WHERE event_id = ?",
  )
    .bind(id)
    .run();
  return json({ ok: true });
}

async function joinEvent(request, env, user) {
  const input = await body(request);
  const code = normalizeCode(input.code);
  if (!code) throw new HttpError(400, "Enter a code.");
  const e = await env.DB.prepare("SELECT id FROM events WHERE code = ?").bind(code).first();
  if (!e) throw new HttpError(404, "No event found with that code.");
  await env.DB.prepare("INSERT OR IGNORE INTO memberships (user_id, event_id) VALUES (?, ?)").bind(user.id, e.id).run();
  return json({ id: e.id });
}

async function leaveEvent(env, user, id) {
  const mine = await env.DB.prepare("SELECT 1 FROM participants WHERE event_id = ? AND claimed_by = ?")
    .bind(id, user.id)
    .first();
  if (mine) throw new HttpError(409, "You have already drawn in this event, so you can't leave it.");
  await env.DB.prepare("DELETE FROM memberships WHERE user_id = ? AND event_id = ?").bind(user.id, id).run();
  return json({ ok: true });
}

async function claim(request, env, user, id) {
  const input = await body(request);
  const participantId = Number(input.participantId);
  await loadEvent(env.DB, id);
  if (!(await isMember(env.DB, user.id, id))) throw new HttpError(403, "Enter the event code first.");

  for (let attempt = 0; attempt < 8; attempt++) {
    const participants = await loadParticipants(env.DB, id);
    if (participants.some((p) => p.claimed_by === user.id)) {
      throw new HttpError(409, "You have already picked who you are in this event.");
    }
    const me = participants.find((p) => p.id === participantId);
    if (!me) throw new HttpError(404, "That person is not on this list.");
    if (me.claimed_by != null) throw new HttpError(409, "Someone has already picked this name.");

    const giftee = pickGiftee(me.id, participants);
    if (!giftee) throw new HttpError(500, "Could not draw a match. Ask the organizer to reset the draw.");

    try {
      const res = await env.DB.prepare(
        `UPDATE participants SET claimed_by = ?, claimed_at = datetime('now'), giftee_id = ?
         WHERE id = ? AND event_id = ? AND claimed_by IS NULL AND giftee_id IS NULL`,
      )
        .bind(user.id, giftee.id, me.id, id)
        .run();
      if (res.meta.changes === 1) {
        return json({ me: { id: me.id, name: me.name }, giftee: { id: giftee.id, name: giftee.name } });
      }
      // Someone claimed this name at the same moment: loop to re-check.
    } catch (err) {
      const msg = String(err);
      if (/participants\.claimed_by/.test(msg) || /UNIQUE.*claimed_by/.test(msg)) {
        throw new HttpError(409, "You have already picked who you are in this event.");
      }
      // Giftee taken concurrently by someone else: retry the draw.
      if (!/UNIQUE constraint failed/.test(msg)) throw err;
    }
  }
  throw new HttpError(503, "Lots of people are drawing right now. Please try again.");
}

async function adminEvents(env) {
  const { results } = await env.DB.prepare(
    `SELECT e.*, u.email AS owner_email,
       (SELECT COUNT(*) FROM participants p WHERE p.event_id = e.id) AS participant_count,
       (SELECT COUNT(*) FROM participants p WHERE p.event_id = e.id AND p.claimed_by IS NOT NULL) AS claimed_count,
       (SELECT COUNT(*) FROM memberships m WHERE m.event_id = e.id) AS member_count
     FROM events e JOIN users u ON u.id = e.owner_id
     ORDER BY e.created_at DESC, e.id DESC`,
  ).all();
  const users = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
  return json({
    userCount: users.n,
    events: results.map((e) => ({
      ...eventOut(e),
      ownerEmail: e.owner_email,
      participantCount: e.participant_count,
      claimedCount: e.claimed_count,
      memberCount: e.member_count,
    })),
  });
}

async function adminUsers(env) {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.email, u.created_at,
       (SELECT COUNT(*) FROM events e WHERE e.owner_id = u.id) AS owned_count,
       (SELECT COUNT(*) FROM memberships m WHERE m.user_id = u.id) AS joined_count,
       (SELECT COUNT(*) FROM participants p WHERE p.claimed_by = u.id) AS drawn_count
     FROM users u ORDER BY u.created_at DESC, u.id DESC`,
  ).all();
  return json({
    users: results.map((u) => ({
      id: u.id,
      email: u.email,
      createdAt: u.created_at,
      isAdmin: isAdmin(env, u),
      ownedCount: u.owned_count,
      joinedCount: u.joined_count,
      drawnCount: u.drawn_count,
    })),
  });
}

async function adminSetPassword(request, env, id) {
  const input = await body(request);
  const password = typeof input.password === "string" ? input.password : "";
  if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters.");
  if (password.length > 200) throw new HttpError(400, "Password is too long.");
  const user = await env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(id).first();
  if (!user) throw new HttpError(404, "User not found.");
  // New password, and sign the user out everywhere.
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(await hashPassword(password), id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
  ]);
  return json({ ok: true });
}

// ---------- router ----------

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method;

  // CSRF protection: state-changing requests must come from this site.
  if (method !== "GET" && method !== "HEAD") {
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) throw new HttpError(403, "Cross-site request refused.");
  }

  if (path === "/api/register" && method === "POST") return register(request, env);
  if (path === "/api/login" && method === "POST") return login(request, env);

  const user = await currentUser(request, env.DB);
  if (path === "/api/logout" && method === "POST") return logout(request, env, user);
  if (path === "/api/me" && method === "GET") {
    return json(user ? { email: user.email, isAdmin: isAdmin(env, user) } : null);
  }
  if (!user) throw new HttpError(401, "Please log in.");

  // Admin mode is a toggle in the UI; the server checks the email every time.
  const adminMode = url.searchParams.get("admin") === "1";

  if (path === "/api/events" && method === "GET") return listMyEvents(env, user);
  if (path === "/api/events" && method === "POST") return createEvent(request, env, user);
  if (path === "/api/join" && method === "POST") return joinEvent(request, env, user);
  if (path === "/api/admin/events" && method === "GET") {
    if (!isAdmin(env, user)) throw new HttpError(403, "Admins only.");
    return adminEvents(env);
  }
  if (path.startsWith("/api/admin/")) {
    if (!isAdmin(env, user)) throw new HttpError(403, "Admins only.");
    if (path === "/api/admin/users" && method === "GET") return adminUsers(env);
    const pm = path.match(/^\/api\/admin\/users\/(\d+)\/password$/);
    if (pm && method === "POST") return adminSetPassword(request, env, Number(pm[1]));
  }

  const m = path.match(/^\/api\/events\/(\d+)(?:\/(claim|reset|leave))?$/);
  if (m) {
    const id = Number(m[1]);
    const action = m[2];
    if (!action && method === "GET") return getEvent(env, user, id, adminMode);
    if (!action && method === "PUT") return updateEvent(request, env, user, id);
    if (!action && method === "DELETE") return deleteEvent(env, user, id, adminMode);
    if (action === "claim" && method === "POST") return claim(request, env, user, id);
    if (action === "reset" && method === "POST") return resetEvent(env, user, id, adminMode);
    if (action === "leave" && method === "POST") return leaveEvent(env, user, id);
  }
  throw new HttpError(404, "Not found.");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await route(request, env);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error(err);
      return json({ error: "Something went wrong." }, 500);
    }
  },
};
