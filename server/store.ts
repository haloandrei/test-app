import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

export class AppError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}

export class Store {
  db: DatabaseSync;

  constructor(public dir: string) {
    mkdirSync(resolve(dir, "data"), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(resolve(dir, "data", "testapp.sqlite"));
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=5000;

      CREATE TABLE IF NOT EXISTS users(
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        handle TEXT,
        role TEXT NOT NULL DEFAULT 'user',
        tokens_used INTEGER NOT NULL DEFAULT 0,
        nodes_created INTEGER NOT NULL DEFAULT 0,
        classrooms_attended INTEGER NOT NULL DEFAULT 0,
        projects_accessed TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        last_active TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS access_grants(
        email TEXT PRIMARY KEY,
        granted_at TEXT NOT NULL,
        granted_by TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS access_audit(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL,
        action TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        actor_email TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
      CREATE INDEX IF NOT EXISTS idx_users_last_active ON users(last_active);
    `);
  }

  getUser(email: string): any | null {
    const row = this.db
      .prepare(
        "SELECT id,email,handle,role,tokens_used,nodes_created,classrooms_attended,projects_accessed,created_at,last_active FROM users WHERE email=?"
      )
      .get(email.toLowerCase().trim());
    if (!row) return null;
    return {
      id: (row as any).id,
      email: (row as any).email,
      handle: (row as any).handle,
      role: (row as any).role,
      activity: {
        tokensUsed: (row as any).tokens_used,
        nodesCreated: (row as any).nodes_created,
        classroomsAttended: (row as any).classrooms_attended,
        projectsAccessed: JSON.parse(
          (row as any).projects_accessed || "[]"
        ),
        lastActive: (row as any).last_active,
      },
    };
  }

  createUser(email: string, handle: string | null): any {
    const now = new Date().toISOString();
    const id = email.split("@")[0];
    this.db
      .prepare(
        "INSERT OR IGNORE INTO users(email,handle,role,tokens_used,nodes_created,classrooms_attended,projects_accessed,created_at,last_active) VALUES(?,?,?,0,0,0,'[]',?,?)"
      )
      .run(email.toLowerCase(), handle, "user", now, now);
    return this.getUser(email);
  }

  updateUserActivity(
    email: string,
    tokensUsed: number,
    nodesCreated: number,
    classroomsAttended: number,
    projectsAccessed: string[]
  ): void {
    this.db
      .prepare(
        "UPDATE users SET tokens_used=?, nodes_created=?, classrooms_attended=?, projects_accessed=?, last_active=? WHERE email=?"
      )
      .run(
        tokensUsed,
        nodesCreated,
        classroomsAttended,
        JSON.stringify(projectsAccessed),
        new Date().toISOString(),
        email.toLowerCase()
      );
  }

  getAllUsers(): any[] {
    return this.db
      .prepare(
        "SELECT id,email,handle,role,tokens_used,nodes_created,classrooms_attended,projects_accessed,created_at,last_active FROM users ORDER BY email"
      )
      .all()
      .map((row: any) => ({
        id: row.id,
        email: row.email,
        handle: row.handle,
        role: row.role,
        activity: {
          tokensUsed: row.tokens_used,
          nodesCreated: row.nodes_created,
          classroomsAttended: row.classrooms_attended,
          projectsAccessed: JSON.parse(row.projects_accessed || "[]"),
          lastActive: row.last_active,
        },
      }));
  }

  getActivitySnapshot(): any {
    const users = this.getAllUsers();
    const totalTokensUsed = users.reduce(
      (sum: any, u: any) => sum + u.activity.tokensUsed,
      0
    );
    const totalNodesCreated = users.reduce(
      (sum: any, u: any) => sum + u.activity.nodesCreated,
      0
    );
    const totalClassroomsAttended = users.reduce(
      (sum: any, u: any) => sum + u.activity.classroomsAttended,
      0
    );
    const allProjects = new Set<string>();
    users.forEach((u: any) =>
      u.activity.projectsAccessed.forEach((p: string) =>
        allProjects.add(p)
      )
    );

    return {
      totalUsers: users.length,
      totalTokensUsed,
      totalNodesCreated,
      totalClassroomsAttended,
      activeProjects: Array.from(allProjects),
      recentSignups: users
        .sort(
          (a: any, b: any) =>
            new Date(b.activity.lastActive).getTime() -
            new Date(a.activity.lastActive).getTime()
        )
        .slice(0, 10),
    };
  }

  recordSignIn(email: string): void {
    const now = new Date().toISOString();
    const existing = this.getUser(email);
    if (!existing) {
      this.db
        .prepare(
          "INSERT OR IGNORE INTO users(email,handle,role,tokens_used,nodes_created,classrooms_attended,projects_accessed,created_at,last_active) VALUES(?,?,?,0,0,0,'[]',?,?)"
        )
        .run(email.toLowerCase(), null, "user", now, now);
    } else {
      this.db
        .prepare("UPDATE users SET last_active=? WHERE email=?")
        .run(now, email.toLowerCase());
    }
  }

  addAccess(email: string, grantedBy: string): void {
    this.db
      .prepare(
        "INSERT OR IGNORE INTO access_grants(email,granted_at,granted_by) VALUES(?,?,?)"
      )
      .run(email.toLowerCase(), new Date().toISOString(), grantedBy);
  }

  removeAccess(email: string): void {
    this.db
      .prepare("DELETE FROM access_grants WHERE email=?")
      .run(email.toLowerCase());
  }

  getAccessGrants(): any[] {
    return this.db
      .prepare(
        "SELECT email,granted_at,granted_by FROM access_grants ORDER BY granted_at DESC"
      )
      .all() as any[];
  }

  audit(
    email: string,
    action: string,
    actorId: string,
    actorEmail: string
  ): void {
    this.db
      .prepare(
        "INSERT INTO access_audit(email,action,actor_id,actor_email,created_at) VALUES(?,?,?,?,?)"
      )
      .run(email, action, actorId, actorEmail, new Date().toISOString());
  }

  getAuditLog(limit = 50): any[] {
    return this.db
      .prepare(
        "SELECT email,action,actor_email,created_at FROM access_audit ORDER BY created_at DESC LIMIT ? OFFSET 0"
      )
      .all(limit) as any[];
  }

  isAdmin(email: string): boolean {
    const adminEmails = (process.env.ADMIN_EMAILS || "admin@haloandrei.com")
      .toLowerCase()
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return adminEmails.includes(email.toLowerCase());
  }
}
