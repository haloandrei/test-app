import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { User } from "../shared/types.ts";
import { AppError } from "./store.ts";

declare module "fastify" {
  interface FastifyRequest {
    identity: User | null;
  }
}

export function setupAuth(
  app: FastifyInstance,
  base: string,
  publicUrl: string,
  adminEmails: string[],
  store?: any
) {
  const cache = new Map<string, { user: User; expires: number }>();

  app.decorateRequest("identity", null);

  app.addHook("preHandler", async (req) => {
    if (!req.url.startsWith("/api/") && !req.url.startsWith("/admin")) return;

    if (req.method !== "GET" && req.method !== "HEAD") {
      if (
        (req.headers.origin &&
          req.headers.origin !== new URL(publicUrl).origin) ||
        req.headers["sec-fetch-site"] === "cross-site"
      ) {
        throw new AppError(403, "Changes must come from the same origin.");
      }
    }

    const token = req.cookies.oaiflow_access_token;
    if (!token) {
      throw new AppError(
        401,
        "Sign in with your oaiflow account to use this workspace."
      );
    }

    const key = createHash("sha256").update(token).digest("hex");
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) {
      req.identity = cached.user;
      return;
    }

    let response: Response;
    try {
      response = await fetch(base + "/v1/me", {
        headers: {
          cookie: `oaiflow_access_token=${encodeURIComponent(token)}`,
        },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new AppError(
        503,
        "Shared sign-in is temporarily unavailable. Please try again shortly."
      );
    }

    if (!response.ok) {
      throw new AppError(
        response.status === 403 ? 403 : 401,
        "Your session has expired. Please sign in again."
      );
    }

    const u = (await response.json()) as User & { emailVerified: boolean };
    if (!u.id || !u.email || !u.emailVerified) {
      throw new AppError(401, "A verified oaiflow account is required.");
    }

    req.identity = { id: u.id, email: u.email, handle: u.handle || null };
    if (store && typeof store.recordSignIn === "function") {
      store.recordSignIn(u.email);
    }
    if (cache.size > 2000) cache.clear();
    cache.set(key, { user: req.identity, expires: Date.now() + 30000 });
  });

  app.get("/auth/login", async (req, reply) => {
    const r = await fetch(base + "/v1/auth/oauth/google/start", {
      redirect: "manual",
      headers: {
        "x-forwarded-host": new URL(publicUrl).host,
        "x-forwarded-proto": "https",
        referer: publicUrl + "/",
        cookie: req.headers.cookie || "",
      },
      signal: AbortSignal.timeout(10000),
    });
    const location = r.headers.get("location");
    if (!location || !location.startsWith("https://accounts.google.com/")) {
      throw new AppError(
        503,
        "Google sign-in could not start. Please try again."
      );
    }
    reply.header("set-cookie", r.headers.getSetCookie());
    return reply.redirect(location);
  });

  app.get("/oauth/callback", async (req, reply) => {
    const q = req.query as Record<string, string>;
    if (q.error || !q.exchangeCode) {
      return reply.redirect(
        "/?authError=" +
          encodeURIComponent(q.error || "Missing sign-in code")
      );
    }
    const r = await fetch(base + "/v1/auth/session/exchange", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-host": new URL(publicUrl).host,
        "x-forwarded-proto": "https",
      },
      body: JSON.stringify({ exchangeCode: q.exchangeCode }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) {
      return reply.redirect(
        "/?authError=Sign-in%20expired.%20Please%20try%20again."
      );
    }
    reply.header("set-cookie", r.headers.getSetCookie());
    return reply.redirect("/");
  });

  app.post("/api/logout", async (req, reply) => {
    const token = req.cookies.oaiflow_access_token;
    if (token) {
      cache.delete(createHash("sha256").update(token).digest("hex"));
    }
    reply.clearCookie("oaiflow_access_token", {
      path: "/",
      domain: new URL(publicUrl).hostname.endsWith(".haloandrei.com")
        ? "haloandrei.com"
        : undefined,
      secure: publicUrl.startsWith("https:"),
      sameSite: "lax",
    });
    return { ok: true };
  });
}
