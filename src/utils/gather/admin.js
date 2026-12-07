import { getToken } from "next-auth/jwt";

import { bootstrapAdmin, sessionAccess } from "./users-store";

import { isAuthEnabled } from "utils/env";

export async function administratorCapabilities(req) {
  if (!isAuthEnabled() || process.env.GATHER_EDITOR_ENABLED !== "true") return null;
  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET || process.env.GATHER_AUTH_SECRET });
  if (!token?.sub) return null;
  const access = sessionAccess(token);
  if (!access.enabled) return null;
  const system = bootstrapAdmin(token.sub);
  return system || access.role === "admin" ? { system } : null;
}

export async function administrator(req) {
  return Boolean(await administratorCapabilities(req));
}

export async function systemAdministrator(req) {
  return (await administratorCapabilities(req))?.system === true;
}

export function validEditorOrigin(req) {
  const configured = process.env.GATHER_EXTERNAL_URL || process.env.NEXTAUTH_URL;
  try {
    return req.headers.origin === new URL(configured).origin && req.headers["x-gather-editor"] === "1";
  } catch {
    return false;
  }
}
