// Secret Santa single-page front end (no build step).

const app = document.getElementById("app");
const nav = document.getElementById("nav");

const TYPES = {
  "secret-santa": "Secret Santa",
  "secret-friend": "Secret Friend",
  "gift-exchange": "Gift Exchange",
  other: "Other",
};
const THEMES = {
  christmas: "Christmas",
  winter: "Winter",
  gold: "Golden",
  candy: "Candy",
  forest: "Forest",
  midnight: "Midnight",
};

let me = null; // { email, isAdmin }

// ---------- helpers ----------

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const adminMode = () => !!me?.isAdmin && localStorage.getItem("adminMode") === "1";

async function api(path, { method = "GET", body } = {}) {
  const sep = path.includes("?") ? "&" : "?";
  const url = adminMode() ? `${path}${sep}admin=1` : path;
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 2600);
}

function setTheme(theme) {
  document.body.className = `theme-${THEMES[theme] ? theme : "christmas"}`;
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function formatDate(d) {
  if (!d) return "";
  const dt = new Date(`${d}T12:00:00`);
  return isNaN(dt) ? d : dt.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long", year: "numeric" });
}

function joinLink(code) {
  return `${location.origin}/#/join/${code}`;
}

async function copy(text, label = "Copied!") {
  try {
    await navigator.clipboard.writeText(text);
    toast(label);
  } catch {
    prompt("Copy this:", text);
  }
}

// Wire a form: collects named fields, shows errors, disables while busy.
function onSubmit(form, handler) {
  const errorEl = form.querySelector(".error");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type="submit"]');
    if (errorEl) errorEl.textContent = "";
    btn && (btn.disabled = true);
    try {
      await handler(Object.fromEntries(new FormData(form)));
    } catch (err) {
      if (errorEl) errorEl.textContent = err.message;
      else toast(err.message);
    } finally {
      btn && (btn.disabled = false);
    }
  });
}

// ---------- nav ----------

function renderNav() {
  if (!me) {
    nav.innerHTML = `<a href="#/login">Log in</a>`;
    return;
  }
  nav.innerHTML = `
    ${me.isAdmin ? `<label class="toggle" title="Admin mode"><input type="checkbox" id="adminToggle" ${adminMode() ? "checked" : ""}> Admin</label>` : ""}
    <span class="who">${esc(me.email)}</span>
    <button class="link" id="logoutBtn" style="color:#fff">Log out</button>`;
  document.getElementById("logoutBtn").onclick = async () => {
    await api("/api/logout", { method: "POST" }).catch(() => {});
    me = null;
    localStorage.removeItem("adminMode");
    go("#/");
  };
  const t = document.getElementById("adminToggle");
  if (t)
    t.onchange = () => {
      localStorage.setItem("adminMode", t.checked ? "1" : "0");
      toast(t.checked ? "Admin mode on" : "Admin mode off");
      render();
    };
}

// ---------- views ----------

function viewAuth(mode) {
  setTheme("christmas");
  const isLogin = mode === "login";
  const pending = sessionStorage.getItem("pendingCode");
  app.innerHTML = `
    <section class="hero">
      <h1>Secret Santa</h1>
      <p>Create a gift exchange, share the code, and let everyone draw their person. No one gets themselves.</p>
    </section>
    <div class="card narrow">
      <h2>${isLogin ? "Log in" : "Create your account"}</h2>
      ${pending ? `<p class="muted small">Log in or sign up to join the event with code <span class="code sm">${esc(pending)}</span>.</p>` : ""}
      <form id="authForm">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" required>
        <label for="password">Password</label>
        <input id="password" name="password" type="password" minlength="${isLogin ? 1 : 8}"
          autocomplete="${isLogin ? "current-password" : "new-password"}" required>
        ${isLogin ? "" : `<p class="muted small">At least 8 characters.</p>`}
        <div class="actions"><button type="submit">${isLogin ? "Log in" : "Sign up"}</button></div>
        <p class="error"></p>
      </form>
      <p class="small">${
        isLogin
          ? `New here? <a href="#/register">Create an account</a>`
          : `Already have an account? <a href="#/login">Log in</a>`
      }</p>
    </div>`;
  onSubmit(document.getElementById("authForm"), async (f) => {
    me = await api(isLogin ? "/api/login" : "/api/register", { method: "POST", body: f });
    const code = sessionStorage.getItem("pendingCode");
    if (code) {
      sessionStorage.removeItem("pendingCode");
      go(`#/join/${code}`);
    } else go("#/");
  });
}

async function viewDashboard() {
  setTheme("christmas");
  if (adminMode()) return viewAdmin();
  const data = await api("/api/events");
  app.innerHTML = `
    <section class="hero"><h1>Ho ho ho!</h1><p>Enter a code to join an event, or organize your own.</p></section>
    <div class="grid">
      <div class="card">
        <h2>Join with a code</h2>
        <form id="joinForm">
          <label for="code">Event code</label>
          <input id="code" name="code" placeholder="e.g. K7QM2XPA" autocomplete="off" autocapitalize="characters" required>
          <div class="actions"><button type="submit">Join</button></div>
          <p class="error"></p>
        </form>
      </div>
      <div class="card">
        <h2>Organize an event</h2>
        <p class="muted">Make a list of people, pick a theme, and share the code. Everyone draws their own match.</p>
        <div class="actions"><a class="btn" href="#/new">Create event</a></div>
      </div>
    </div>
    <div class="card">
      <h2>Events I'm in</h2>
      ${
        data.joined.length
          ? `<ul class="list">${data.joined
              .map(
                (e) => `<li>
            <div><a href="#/event/${e.id}">${esc(e.name)}</a>
              <div class="muted small">${esc(TYPES[e.type] || e.type)}${e.eventDate ? ` · ${esc(formatDate(e.eventDate))}` : ""}</div></div>
            ${
              e.gifteeName
                ? `<span class="pill ok">You give to ${esc(e.gifteeName)}</span>`
                : `<span class="pill wait">Pick your name</span>`
            }
          </li>`,
              )
              .join("")}</ul>`
          : `<p class="muted">You haven't joined any events yet. Enter a code above.</p>`
      }
    </div>
    <div class="card">
      <h2>Events I organize</h2>
      ${
        data.owned.length
          ? `<ul class="list">${data.owned
              .map(
                (e) => `<li>
            <div><a href="#/event/${e.id}">${esc(e.name)}</a>
              <div class="muted small">Code <span class="code sm">${esc(e.code)}</span> · ${esc(THEMES[e.theme] || e.theme)} theme</div></div>
            <span class="pill ${e.claimedCount === e.participantCount ? "ok" : ""}">${e.claimedCount}/${e.participantCount} drawn</span>
          </li>`,
              )
              .join("")}</ul>`
          : `<p class="muted">No events yet. <a href="#/new">Create one</a>.</p>`
      }
    </div>`;
  onSubmit(document.getElementById("joinForm"), async (f) => {
    const { id } = await api("/api/join", { method: "POST", body: { code: f.code } });
    go(`#/event/${id}`);
  });
}

async function viewAdmin() {
  const data = await api("/api/admin/events");
  app.innerHTML = `
    <div class="admin-banner">Admin mode: you can see every event.</div>
    ${adminTabs("events")}
    <div class="card">
      <h2>All events (${data.events.length})</h2>
      <p class="muted small">${data.userCount} registered account${data.userCount === 1 ? "" : "s"}.</p>
      ${
        data.events.length
          ? `<div class="table-wrap"><table>
        <thead><tr><th>Event</th><th>Code</th><th>Organizer</th><th>Drawn</th><th>Joined</th><th>Created</th></tr></thead>
        <tbody>${data.events
          .map(
            (e) => `<tr>
          <td><a href="#/event/${e.id}">${esc(e.name)}</a><div class="muted small">${esc(TYPES[e.type] || e.type)} · ${esc(THEMES[e.theme] || e.theme)}</div></td>
          <td><span class="code sm">${esc(e.code)}</span></td>
          <td>${esc(e.ownerEmail)}</td>
          <td>${e.claimedCount}/${e.participantCount}</td>
          <td>${e.memberCount}</td>
          <td class="small">${esc(e.createdAt?.slice(0, 10))}</td>
        </tr>`,
          )
          .join("")}</tbody></table></div>`
          : `<p class="muted">No events yet.</p>`
      }
    </div>`;
}

function adminTabs(active) {
  return `<div class="tabs">
    <a href="#/" class="${active === "events" ? "active" : ""}">Events</a>
    <a href="#/admin/users" class="${active === "users" ? "active" : ""}">Users</a>
  </div>`;
}

function randomPassword() {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => chars[b % chars.length]).join("");
}

async function viewAdminUsers() {
  setTheme("christmas");
  if (!adminMode()) return go("#/");
  const { users } = await api("/api/admin/users");
  app.innerHTML = `
    <div class="admin-banner">Admin mode: you can see every account.</div>
    ${adminTabs("users")}
    <div class="card">
      <h2>Users (${users.length})</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>Email</th><th>Organizes</th><th>Joined</th><th>Drawn</th><th>Created</th><th></th></tr></thead>
        <tbody>${users
          .map(
            (u) => `<tr data-uid="${u.id}">
          <td>${esc(u.email)}${u.isAdmin ? ` <span class="pill ok">admin</span>` : ""}</td>
          <td>${u.ownedCount}</td><td>${u.joinedCount}</td><td>${u.drawnCount}</td>
          <td class="small">${esc(u.createdAt?.slice(0, 10))}</td>
          <td><button class="secondary small-btn" data-reset="${u.id}">Set password</button></td>
        </tr>`,
          )
          .join("")}</tbody>
      </table></div>
      <p class="muted small">Setting a new password signs that user out of every device. Send them the new password yourself.</p>
    </div>`;

  app.querySelectorAll("[data-reset]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const row = btn.closest("tr");
      if (row.nextElementSibling?.classList.contains("reset-row")) return row.nextElementSibling.remove();
      const user = users.find((u) => u.id === Number(btn.dataset.reset));
      const formRow = document.createElement("tr");
      formRow.className = "reset-row";
      formRow.innerHTML = `<td colspan="6">
        <form class="reset-form">
          <label for="pw-${user.id}">New password for ${esc(user.email)}</label>
          <div class="row">
            <input id="pw-${user.id}" name="password" minlength="8" maxlength="200" required value="${randomPassword()}" autocomplete="off">
            <div class="actions" style="margin:0;flex:0 0 auto">
              <button type="submit">Save</button>
              <button type="button" class="secondary" data-copy>Copy</button>
            </div>
          </div>
          <p class="error"></p>
        </form></td>`;
      row.after(formRow);
      const form = formRow.querySelector("form");
      const input = form.querySelector("input");
      input.select();
      form.querySelector("[data-copy]").onclick = () => copy(input.value, "Password copied");
      onSubmit(form, async (f) => {
        if (!confirm(`Set a new password for ${user.email}? They will be signed out everywhere.`)) return;
        await api(`/api/admin/users/${user.id}/password`, { method: "POST", body: { password: f.password } });
        formRow.innerHTML = `<td colspan="6"><span class="pill ok">Password updated</span>
          New password for ${esc(user.email)}: <span class="code sm">${esc(f.password)}</span></td>`;
        toast("Password updated");
      });
    }),
  );
}

function eventForm(e = {}, { participantsLocked = false } = {}) {
  const theme = e.theme || "christmas";
  return `
    <label for="name">Event name</label>
    <input id="name" name="name" maxlength="100" required value="${esc(e.name)}" placeholder="Family Christmas 2026">
    <div class="row">
      <div><label for="type">Type</label>
        <select id="type" name="type">${Object.entries(TYPES)
          .map(([k, v]) => `<option value="${k}" ${k === (e.type || "secret-santa") ? "selected" : ""}>${v}</option>`)
          .join("")}</select></div>
      <div><label for="eventDate">Date (optional)</label>
        <input id="eventDate" name="eventDate" type="date" value="${esc(e.eventDate)}"></div>
      <div><label for="budget">Budget (optional)</label>
        <input id="budget" name="budget" maxlength="40" value="${esc(e.budget)}" placeholder="€25"></div>
    </div>
    <label>Theme</label>
    <div class="themes">${Object.entries(THEMES)
      .map(
        ([k, v]) =>
          `<label><input type="radio" name="theme" value="${k}" ${k === theme ? "checked" : ""}><span class="sw-${k}">${v}</span></label>`,
      )
      .join("")}</div>
    <label for="description">Message for participants (optional)</label>
    <textarea id="description" name="description" maxlength="1000" style="min-height:80px"
      placeholder="Gift ideas, where we meet, dress code…">${esc(e.description)}</textarea>
    <label for="participants">People (one name per line, first and last name)</label>
    ${
      participantsLocked
        ? `<p class="muted small">People have already drawn, so the list is locked. Reset the draw to change it.</p>`
        : `<textarea id="participants" name="participants" required placeholder="Ana Silva&#10;João Silva&#10;Maria Costa&#10;Pedro Santos">${esc(
            (e.participants || []).map((p) => p.name).join("\n"),
          )}</textarea>
           <p class="muted small">At least 3 people. People with the same last name are matched with each other only if there's no other way.</p>`
    }`;
}

function readEventForm(f, includeParticipants = true) {
  const out = {
    name: f.name,
    type: f.type,
    theme: f.theme,
    eventDate: f.eventDate,
    budget: f.budget,
    description: f.description,
  };
  if (includeParticipants && f.participants !== undefined) out.participants = f.participants.split("\n");
  return out;
}

function previewTheme(form) {
  form.querySelectorAll('input[name="theme"]').forEach((r) => r.addEventListener("change", () => setTheme(r.value)));
}

function viewNew() {
  setTheme("christmas");
  app.innerHTML = `
    <div class="card">
      <h1>New event</h1>
      <form id="eventForm">${eventForm()}
        <div class="actions"><button type="submit">Create event</button><a class="btn secondary" href="#/">Cancel</a></div>
        <p class="error"></p>
      </form>
    </div>`;
  const form = document.getElementById("eventForm");
  previewTheme(form);
  onSubmit(form, async (f) => {
    const { id } = await api("/api/events", { method: "POST", body: readEventForm(f) });
    toast("Event created! Share the code.");
    go(`#/event/${id}`);
  });
}

async function viewEdit(id) {
  const e = await api(`/api/events/${id}`);
  setTheme(e.theme);
  if (!e.isOwner) return go(`#/event/${id}`);
  const locked = e.participants.some((p) => p.claimed);
  app.innerHTML = `
    <div class="card">
      <h1>Edit event</h1>
      <form id="eventForm">${eventForm(e, { participantsLocked: locked })}
        <div class="actions"><button type="submit">Save</button><a class="btn secondary" href="#/event/${id}">Cancel</a></div>
        <p class="error"></p>
      </form>
    </div>`;
  const form = document.getElementById("eventForm");
  previewTheme(form);
  onSubmit(form, async (f) => {
    await api(`/api/events/${id}`, { method: "PUT", body: readEventForm(f, !locked) });
    toast("Saved");
    go(`#/event/${id}`);
  });
}

async function viewEvent(id, { justDrew = false } = {}) {
  const e = await api(`/api/events/${id}`);
  setTheme(e.theme);
  const admin = adminMode();
  const free = e.participants.filter((p) => !p.claimed);
  const drawn = e.participants.length - free.length;

  let drawSection = "";
  if (e.giftee) {
    drawSection = `
      <div class="card reveal">
        <p class="muted">Hi <strong>${esc(e.me.name)}</strong>! You're giving a gift to…</p>
        <div class="gift" aria-hidden="true">🎁</div>
        <div class="giftee ${justDrew ? "pop" : ""}">${esc(e.giftee.name)}</div>
        <p class="muted small">Keep it secret! You can come back here any time to check.</p>
      </div>`;
  } else if (e.isMember) {
    drawSection = `
      <div class="card">
        <h2>Who are you?</h2>
        <p class="muted">Pick your name. Once you do, it's linked to your account and nobody else can pick it.</p>
        ${
          free.length
            ? `<div class="names">${e.participants
                .map(
                  (p) =>
                    `<button data-pid="${p.id}" ${p.claimed ? "disabled title='Already taken'" : ""}>${esc(p.name)}</button>`,
                )
                .join("")}</div>`
            : `<p>Everyone on the list has already drawn.</p>`
        }
      </div>`;
  } else if (e.isOwner) {
    drawSection = `
      <div class="card">
        <h2>Are you taking part?</h2>
        <p class="muted">As the organizer you can't see the matches. If you're on the list, join with the code like everyone else.</p>
        <div class="actions"><button id="selfJoin">I'm on the list, let me draw</button></div>
      </div>`;
  }

  const ownerSection =
    e.isOwner || admin
      ? `
    <div class="card">
      <h2>${e.isOwner ? "Organizer" : "Admin"} tools</h2>
      <p>Share this code: <span class="code">${esc(e.code)}</span></p>
      <div class="actions">
        <button class="secondary" id="copyCode">Copy code</button>
        <button class="secondary" id="copyLink">Copy invite link</button>
        ${e.isOwner ? `<a class="btn secondary" href="#/event/${id}/edit">Edit event</a>` : ""}
        <button class="danger" id="resetBtn" ${drawn ? "" : "disabled"}>Reset draw</button>
        <button class="danger" id="deleteBtn">Delete event</button>
      </div>
      ${admin && e.ownerEmail ? `<p class="muted small">Organizer: ${esc(e.ownerEmail)}</p>` : ""}
      <h3 style="margin-top:22px">People (${drawn}/${e.participants.length} drawn)</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Status</th>${admin ? "<th>Account</th><th>Gives to</th>" : ""}</tr></thead>
        <tbody>${e.participants
          .map(
            (p) => `<tr><td>${esc(p.name)}</td>
              <td>${p.claimed ? `<span class="pill ok">Drawn</span>` : `<span class="pill wait">Waiting</span>`}</td>
              ${admin ? `<td>${esc(p.claimedEmail || "—")}</td><td>${esc(p.gifteeName || "—")}</td>` : ""}</tr>`,
          )
          .join("")}</tbody>
      </table></div>
    </div>`
      : "";

  app.innerHTML = `
    ${admin ? `<div class="admin-banner">Admin mode</div>` : ""}
    <div class="card">
      <p class="muted small" style="margin:0 0 6px">${esc(TYPES[e.type] || e.type)}</p>
      <h1 style="margin-bottom:6px">${esc(e.name)}</h1>
      <div class="meta">
        ${e.eventDate ? `<span>📅 ${esc(formatDate(e.eventDate))}</span>` : ""}
        ${e.budget ? `<span>💶 Budget: ${esc(e.budget)}</span>` : ""}
        <span>👥 ${e.participants.length} people</span>
      </div>
      ${e.description ? `<p style="white-space:pre-wrap">${esc(e.description)}</p>` : ""}
    </div>
    ${drawSection}
    ${ownerSection}
    <p><a href="#/" style="color:#fff">← Back to my events</a>
    ${e.isMember && !e.me ? ` · <button class="link" id="leaveBtn" style="color:#fff">Leave this event</button>` : ""}</p>`;

  app.querySelectorAll("[data-pid]").forEach((b) =>
    b.addEventListener("click", async () => {
      const name = b.textContent;
      if (!confirm(`Are you ${name}? This can't be undone.`)) return;
      b.disabled = true;
      try {
        await api(`/api/events/${id}/claim`, { method: "POST", body: { participantId: Number(b.dataset.pid) } });
        viewEvent(id, { justDrew: true });
      } catch (err) {
        toast(err.message);
        viewEvent(id);
      }
    }),
  );
  const on = (sel, fn) => {
    const el = document.getElementById(sel);
    if (el) el.onclick = fn;
  };
  on("copyCode", () => copy(e.code, "Code copied"));
  on("copyLink", () => copy(joinLink(e.code), "Invite link copied"));
  on("selfJoin", async () => {
    await api("/api/join", { method: "POST", body: { code: e.code } });
    viewEvent(id);
  });
  on("resetBtn", async () => {
    if (!confirm("Reset the draw? Everyone will have to pick their name and draw again.")) return;
    await api(`/api/events/${id}/reset`, { method: "POST" });
    toast("Draw reset");
    viewEvent(id);
  });
  on("deleteBtn", async () => {
    if (!confirm(`Delete "${e.name}" for everyone? This can't be undone.`)) return;
    await api(`/api/events/${id}`, { method: "DELETE" });
    toast("Event deleted");
    go("#/");
  });
  on("leaveBtn", async () => {
    await api(`/api/events/${id}/leave`, { method: "POST" });
    go("#/");
  });
}

async function viewJoin(code) {
  if (!me) {
    sessionStorage.setItem("pendingCode", code);
    return go("#/login");
  }
  const { id } = await api("/api/join", { method: "POST", body: { code } });
  go(`#/event/${id}`);
}

// ---------- router ----------

async function render() {
  const hash = location.hash.replace(/^#/, "") || "/";
  renderNav();
  try {
    let m;
    if (hash === "/login") return me ? go("#/") : viewAuth("login");
    if (hash === "/register") return me ? go("#/") : viewAuth("register");
    if ((m = hash.match(/^\/join\/([A-Za-z0-9-]+)$/))) return await viewJoin(m[1]);
    if (!me) return viewAuth("login");
    if (hash === "/") return await viewDashboard();
    if (hash === "/new") return viewNew();
    if (hash === "/admin/users") return await viewAdminUsers();
    if ((m = hash.match(/^\/event\/(\d+)\/edit$/))) return await viewEdit(Number(m[1]));
    if ((m = hash.match(/^\/event\/(\d+)$/))) return await viewEvent(Number(m[1]));
    go("#/");
  } catch (err) {
    if (err.status === 401) {
      me = null;
      renderNav();
      return viewAuth("login");
    }
    app.innerHTML = `<div class="card narrow"><h2>Oops</h2><p>${esc(err.message)}</p><a class="btn" href="#/">Go home</a></div>`;
  }
}

window.addEventListener("hashchange", () => {
  render();
  app.focus();
});

(async () => {
  me = await api("/api/me").catch(() => null);
  render();
})();
