import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import localAccounts from "../../../system/local-accounts.cjs";

export const localAccountsEnabled = localAccounts.localAccountsEnabled;
export const usersDirectory = () => process.env.GATHER_CONFIG_DIR || path.join(process.cwd(), "config");
export const bootstrapAdmin = (subject) =>
  Boolean(
    subject &&
    (process.env.GATHER_ADMIN_IDS || "")
      .split(",")
      .map((id) => id.trim())
      .includes(subject),
  );
export function userAccess(subject, directory = usersDirectory()) {
  if (bootstrapAdmin(subject)) return { role: "admin", enabled: true };
  const file = path.join(directory, ".gather-users.sqlite");
  if (!subject || !fs.existsSync(file)) return { role: "viewer", enabled: true };
  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000;");
    const row = db.prepare("SELECT role,enabled FROM users WHERE subject=?").get(subject);
    return row ? { role: row.role, enabled: Boolean(row.enabled) } : { role: "viewer", enabled: true };
  } finally {
    db.close();
  }
}
const maxSessionUsers = 256;
let sessionReader;

function closeSessionReader() {
  sessionReader?.db.close();
  sessionReader = undefined;
}

function sessionReaderFor(file) {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  if (stat && sessionReader?.file === file && stat.dev === sessionReader.device && stat.ino === sessionReader.inode)
    return sessionReader;

  closeSessionReader();
  if (!stat) return null;
  const db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000;");
    sessionReader = {
      file,
      device: stat.dev,
      inode: stat.ino,
      db,
      version: db.prepare("PRAGMA data_version"),
      user: db.prepare("SELECT role,enabled FROM users WHERE subject=?"),
      entries: new Map(),
    };
    return sessionReader;
  } catch (error) {
    db.close();
    throw error;
  }
}

function sessionRecord(subject, directory, credentialVersion) {
  const reader = sessionReaderFor(path.resolve(directory, ".gather-users.sqlite"));
  if (!reader) return null;
  try {
    // data_version changes after external commits, including from another
    // connection in this process. Never reuse an authorization across a write.
    const version = reader.version.get().data_version;
    if (version !== reader.dataVersion) {
      reader.entries.clear();
      reader.dataVersion = version;
    }
    const key = JSON.stringify([subject, credentialVersion]);
    if (reader.entries.has(key)) return reader.entries.get(key);

    let query = reader.user;
    if (credentialVersion !== null) {
      reader.local ??= reader.db.prepare(
        `SELECT users.role,users.enabled,local_credentials.version
         FROM (SELECT ? AS subject) AS login
         LEFT JOIN users ON users.subject=login.subject
         LEFT JOIN local_credentials ON local_credentials.subject=login.subject`,
      );
      query = reader.local;
    }
    const row = query.get(subject) ?? null;
    if (reader.entries.size >= maxSessionUsers) reader.entries.delete(reader.entries.keys().next().value);
    reader.entries.set(key, row);
    return row;
  } catch (error) {
    closeSessionReader();
    throw error;
  }
}

export function sessionAccess(token, directory = usersDirectory()) {
  const subject = token?.sub;
  const isBootstrap = bootstrapAdmin(subject);
  const isLocal = Number.isSafeInteger(token?.localCredentialVersion);
  const localLogin = localAccountsEnabled();
  const credentialVersion = isLocal && localLogin ? token.localCredentialVersion : null;
  const row =
    subject && (!isBootstrap || credentialVersion !== null)
      ? sessionRecord(subject, directory, credentialVersion)
      : null;
  const role = isBootstrap ? "admin" : (row?.role ?? "viewer");
  const allowed = isBootstrap || row?.enabled == null || Boolean(row.enabled);
  const enabled = allowed && (localLogin ? isLocal && row?.version === credentialVersion : !isLocal);
  return { role, enabled };
}
export function usersStore(directory = usersDirectory()) {
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, ".gather-users.sqlite");
  if (fs.existsSync(file) && (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()))
    throw Error("Invalid user storage");
  const db = new DatabaseSync(file, { allowExtension: false });
  fs.chmodSync(file, 0o600);
  db.exec("PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000;");
  db.exec(localAccounts.SCHEMA);
  const log = (actor, action, target) => {
    db.prepare("INSERT INTO activity(actor,action,target,happened) VALUES (?,?,?,?)").run(
      actor,
      action,
      target,
      new Date().toISOString(),
    );
    db.exec("DELETE FROM activity WHERE id NOT IN (SELECT id FROM activity ORDER BY id DESC LIMIT 1000)");
  };
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const value = fn();
      db.exec("COMMIT");
      return value;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const publicUser = (row) => ({
    username: db.prepare("SELECT username FROM local_credentials WHERE subject=?").get(row.subject)?.username || null,
    id: row.id,
    name: row.name,
    email: row.email,
    role: bootstrapAdmin(row.subject) ? "admin" : row.role,
    enabled: bootstrapAdmin(row.subject) || Boolean(row.enabled),
    pending: !row.subject,
    protected: bootstrapAdmin(row.subject),
    lastSeen: row.last_seen,
  });
  return {
    authenticate(username, password) {
      return localAccounts.authenticate(db, username, password, file);
    },
    addLocal(input, actor) {
      if (
        typeof input.name !== "string" ||
        !input.name.trim() ||
        input.name.length > 120 ||
        typeof input.email !== "string" ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) ||
        input.email.length > 254 ||
        !["viewer", "editor", "admin"].includes(input.role)
      )
        throw Error("Enter a name, email and valid role.");
      return transaction(() => {
        const email = input.email.trim().toLowerCase();
        if (db.prepare("SELECT id FROM users WHERE email=?").get(email))
          throw Error("A user with this email already exists.");
        localAccounts.createAccount(db, { ...input, name: input.name.trim(), email });
        log(actor, "Created local user", input.name.trim());
      });
    },
    resetPassword(id, password, actorSubject, actorName) {
      const row = db.prepare("SELECT * FROM users WHERE id=?").get(id);
      if (!row) throw Error("User not found.");
      if (bootstrapAdmin(row.subject))
        throw Error("Use My preferences to change the protected administrator’s password.");
      if (row.subject === actorSubject) throw Error("Use My preferences to change your own password.");
      transaction(() => {
        localAccounts.resetPassword(db, row.subject, password);
        log(actorName, "Reset local password", row.name);
      });
    },
    async changePassword(subject, currentPassword, password) {
      localAccounts.validPassword(password);
      const row = db.prepare("SELECT username FROM local_credentials WHERE subject=?").get(subject);
      const user = row && (await localAccounts.authenticate(db, row.username, currentPassword, file));
      if (!user) throw Error("Current password is incorrect or sign-in is temporarily locked. Try again in a minute.");
      transaction(() => {
        const version = db.prepare("SELECT version FROM local_credentials WHERE subject=?").get(subject)?.version;
        if (version !== user.localCredentialVersion) throw Error("Password changed. Sign in again.");
        localAccounts.resetPassword(db, subject, password);
        log(user.name, "Changed local password", user.name);
      });
    },
    identify({ sub, name, email, emailVerified = false }, signIn = false) {
      if (typeof sub !== "string" || !sub) throw Error("Missing identity");
      const displayName =
        typeof name === "string" && name.trim() && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(name.trim())
          ? name.trim().slice(0, 120)
          : typeof email === "string" && email
            ? email.slice(0, 254)
            : "Gather user";
      const address = typeof email === "string" ? email.trim().toLowerCase().slice(0, 254) : "";
      return transaction(() => {
        let row = db.prepare("SELECT * FROM users WHERE subject=?").get(sub);
        if (!row && emailVerified === true && address) {
          row = db.prepare("SELECT * FROM users WHERE subject IS NULL AND email=?").get(address);
          if (row) db.prepare("UPDATE users SET subject=? WHERE id=?").run(sub, row.id);
        }
        if (!row) {
          const id = randomUUID();
          db.prepare("INSERT INTO users(id,subject,name,email,role,enabled) VALUES (?,?,?,?,?,1)").run(
            id,
            sub,
            displayName,
            address,
            "viewer",
          );
          row = db.prepare("SELECT * FROM users WHERE id=?").get(id);
        }
        const local = db.prepare("SELECT subject FROM local_credentials WHERE subject=?").get(sub);
        db.prepare("UPDATE users SET name=?,email=?,last_seen=? WHERE id=?").run(
          local ? row.name : displayName,
          local ? row.email : address,
          new Date().toISOString(),
          row.id,
        );
        if (signIn) log(displayName, "Signed in", displayName);
        return publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(row.id));
      });
    },
    list() {
      return db.prepare("SELECT * FROM users ORDER BY name COLLATE NOCASE").all().map(publicUser);
    },
    activity() {
      return db.prepare("SELECT actor,action,target,happened FROM activity ORDER BY id DESC LIMIT 100").all();
    },
    add({ name, email, role }, actor) {
      if (
        typeof name !== "string" ||
        !name.trim() ||
        name.length > 120 ||
        typeof email !== "string" ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        email.length > 254 ||
        !["viewer", "editor", "admin"].includes(role)
      )
        throw Error("Enter a name, email and valid role.");
      return transaction(() => {
        const address = email.trim().toLowerCase();
        if (db.prepare("SELECT id FROM users WHERE email=?").get(address))
          throw Error("A user with this email already exists.");
        db.prepare("INSERT INTO users(id,name,email,role,enabled) VALUES (?,?,?,?,1)").run(
          randomUUID(),
          name.trim(),
          address,
          role,
        );
        log(actor, "Added user", name.trim());
      });
    },
    update(id, { role, enabled }, actorSubject, actorName) {
      if (!["viewer", "editor", "admin"].includes(role) || typeof enabled !== "boolean")
        throw Error("Choose a valid role and access status.");
      const row = db.prepare("SELECT * FROM users WHERE id=?").get(id);
      if (!row) throw Error("User not found.");
      if (bootstrapAdmin(row.subject)) throw Error("This administrator is protected by the server configuration.");
      if (row.subject === actorSubject) throw Error("Ask another administrator to change your own access.");
      db.prepare("UPDATE users SET role=?,enabled=? WHERE id=?").run(role, Number(enabled), id);
      log(actorName, `Set ${role} access · ${enabled ? "enabled" : "disabled"}`, row.name);
    },
    dashboard(owner) {
      const row = db.prepare("SELECT body,revision FROM dashboards WHERE owner=?").get(owner);
      return row
        ? { dashboard: JSON.parse(row.body), revision: row.revision }
        : { dashboard: { title: "My dashboard", links: [] }, revision: 0 };
    },
    saveDashboard(owner, dashboard, revision, actorName) {
      return transaction(() => {
        const current = this.dashboard(owner);
        if (current.revision !== revision) throw Error("This dashboard changed. Reload before saving.");
        db.prepare(
          "INSERT INTO dashboards VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET body=excluded.body,revision=excluded.revision",
        ).run(owner, JSON.stringify(dashboard), revision + 1);
        log(actorName, "Updated personal dashboard", actorName);
        return this.dashboard(owner);
      });
    },
    close() {
      db.close();
    },
  };
}
