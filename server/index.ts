import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { resolve } from "node:path";
import { Store, AppError } from "./store.ts";
import { setupAuth } from "./auth.ts";

const port = Number(process.env.PORT ?? 3390);
const dataDir = process.env.DATA_DIR || resolve("data");
const publicUrl =
  process.env.PUBLIC_URL || `http://test.haloandrei.com:${port}`;
const oaiflowBase =
  process.env.OAIFLOW_BASE || "https://haloandrei.com";
const adminEmails = (process.env.ADMIN_EMAILS || "admin@haloandrei.com")
  .toLowerCase()
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const app = Fastify({
  logger: true,
});

await app.register(cookie);

const store = new Store(dataDir);

// Seed admin user if not exists
const now = new Date().toISOString();
const adminResult = store.db
  .prepare("SELECT 1 FROM users WHERE email=?")
  .get("admin@haloandrei.com");
if (!adminResult) {
  store.db
    .prepare(
      "INSERT OR IGNORE INTO users(email,handle,role,tokens_used,nodes_created,classrooms_attended,projects_accessed,created_at,last_active) VALUES(?,'System Administrator','admin',0,0,0,'[]',?,?)"
    )
    .run("admin@haloandrei.com", now, now);
}

await setupAuth(app, oaiflowBase, publicUrl, adminEmails, store);

// Simple test route
app.get("/test", async (req, reply) => {
  return reply.type("text/plain").send("Test endpoint works");
});

// Dashboard route
app.get("/", async (req, reply) => {
  if (!req.identity) {
    return reply.redirect("/auth/login");
  }
  const users = store.getAllUsers();
  const snapshot = store.getActivitySnapshot();
  return reply.type("text/html").send(`
    <!DOCTYPE html>
    <html>
    <head><title>Test App - Dashboard</title></head>
    <body>
      <h1>Test App Dashboard</h1>
      <p>Welcome, ${req.identity.email}</p>
      <p>Role: ${req.identity.role || "user"}</p>
      <h2>Activity Summary</h2>
      <ul>
        <li>Total Users: ${snapshot.totalUsers}</li>
        <li>Total Tokens Used: ${snapshot.totalTokensUsed}</li>
        <li>Total Nodes Created: ${snapshot.totalNodesCreated}</li>
        <li>Total Classrooms Attended: ${snapshot.totalClassroomsAttended}</li>
        <li>Active Projects: ${snapshot.activeProjects.join(", ") || "None"}</li>
      </ul>
      <p><a href="/admin">Admin Panel</a></p>
      <p><a href="/api/logout">Logout</a></p>
    </body>
    </html>
  `);
});

// Admin panel route
app.get("/admin", async (req, reply) => {
  if (!req.identity) {
    return reply.redirect("/auth/login");
  }
  const isAdmin = store.isAdmin(req.identity.email);
  if (!isAdmin) {
    return reply.code(403).send("Admin access required.");
  }
  const users = store.getAllUsers();
  const grants = store.getAccessGrants();
  const auditLog = store.getAuditLog();

  return reply.type("text/html").send(`
    <!DOCTYPE html>
    <html>
    <head><title>Admin Panel - Test App</title></head>
    <body>
      <h1>Admin Panel</h1>
      <h2>Users (${users.length})</h2>
      <table border="1">
        <tr><th>Email</th><th>Role</th><th>Tokens Used</th><th>Nodes Created</th><th>Classrooms Attended</th></tr>
        ${users
          .map(
            (u) =>
              `<tr><td>${u.email}</td><td>${u.role}</td><td>${u.activity.tokensUsed}</td><td>${u.activity.nodesCreated}</td><td>${u.activity.classroomsAttended}</td></tr>`
          )
          .join("")}
      </table>
      <h2>Access Grants (${grants.length})</h2>
      <ul>
        ${grants
          .map(
            (g) =>
              `<li>${g.email} - Granted by ${g.grantedBy} on ${new Date(g.grantedAt).toLocaleDateString()}</li>`
          )
          .join("")}
      </ul>
      <h2>Audit Log</h2>
      <ul>
        ${auditLog
          .map(
            (a) =>
              `<li>${a.email} - ${a.action} by ${a.actorEmail} on ${new Date(a.createdAt).toLocaleDateString()}</li>`
          )
          .join("")}
      </ul>
      <p><a href="/">Back to Dashboard</a></p>
    </body>
    </html>
  `);
});

// API routes for activity data
app.get("/api/activity", async (req) => {
  if (!req.identity) {
    throw new AppError(401, "Sign in required.");
  }
  return store.getActivitySnapshot();
});

app.get("/api/users", async (req) => {
  if (!req.identity) {
    throw new AppError(401, "Sign in required.");
  }
  return store.getAllUsers();
});

app.post("/api/admin/grant", async (req) => {
  if (!req.identity) {
    throw new AppError(401, "Sign in required.");
  }
  if (!store.isAdmin(req.identity.email)) {
    throw new AppError(403, "Admin access required.");
  }
  const { email } = req.body as { email: string };
  store.addAccess(email, req.identity.email);
  store.audit(email, "grant", req.identity.id, req.identity.email);
  return { ok: true, message: `Access granted to ${email}` };
});

app.post("/api/admin/revoke", async (req) => {
  if (!req.identity) {
    throw new AppError(401, "Sign in required.");
  }
  if (!store.isAdmin(req.identity.email)) {
    throw new AppError(403, "Admin access required.");
  }
  const { email } = req.body as { email: string };
  store.removeAccess(email);
  store.audit(email, "revoke", req.identity.id, req.identity.email);
  return { ok: true, message: `Access revoked for ${email}` };
});

app.get("/api/audit", async (req) => {
  if (!req.identity) {
    throw new AppError(401, "Sign in required.");
  }
  if (!store.isAdmin(req.identity.email)) {
    throw new AppError(403, "Admin access required.");
  }
  return store.getAuditLog();
});

// Start server
try {
  await app.listen({ port, host: "0.0.0.0" });
  console.log(`Test App is running at ${publicUrl}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// Graceful shutdown
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    app.close().then(() => process.exit(0));
  });
}
