import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import database from "../../../system/database.cjs";
import vault from "../../../system/vault.cjs";

import { activeMaintenance, backupAction, jobDirectory, listBackups, queueBackup, readJob } from "./backup-store";
let directory;
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "gather-backup-jobs-"));
  vi.stubEnv("GATHER_SYSTEM_DIR", directory);
  vi.stubEnv("GATHER_EXTERNAL_URL", "https://gather.example.test");
  vi.stubEnv("GATHER_SYSTEM_REVISION", "revision");
  fs.mkdirSync(path.join(directory, "control"));
  const db = new DatabaseSync(path.join(directory, "control/settings.sqlite"));
  db.exec(
    "CREATE TABLE control(key TEXT PRIMARY KEY,value TEXT); CREATE TABLE requests(id INTEGER PRIMARY KEY,value TEXT); PRAGMA user_version=1;",
  );
  database.put(db, "heartbeat", Date.now());
  database.put(db, "controller", { backupFormat: 1 });
  db.close();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.rmSync(directory, { recursive: true, force: true });
});
it("queues only protected metadata and an encrypted derived key, and never returns secret material", () => {
  const result = queueBackup("backup", "a-strong-test-password", "admin");
  expect(result.phase).toBe("queued");
  expect(result.secret).toBeUndefined();
  const job = activeMaintenance();
  expect(job.owner).toBe("admin");
  expect(job.secret.body).toBeTruthy();
  expect(fs.readFileSync(path.join(jobDirectory(job.id), "job.json"), "utf8")).not.toContain("a-strong-test-password");
  expect(listBackups("other").jobs).toEqual([]);
  expect(listBackups("other").active).toBeNull();
  expect(() => queueBackup("backup", "a-strong-test-password", "admin")).toThrow(/progress/);
});
it("rejects stale controllers, concurrent system changes and short passphrases", () => {
  expect(() => queueBackup("backup", "short", "admin")).toThrow(/passphrase/);
  database.control(directory, (db) => database.put(db, "state", { phase: "applying" }), true);
  expect(() => queueBackup("backup", "long-test-password", "admin")).toThrow(/configuration/);
  database.control(
    directory,
    (db) => {
      database.put(db, "state", { phase: "idle" });
      database.put(db, "heartbeat", 0);
    },
    true,
  );
  expect(() => queueBackup("backup", "long-test-password", "admin")).toThrow(/controller/);
});
it("requires a fresh sign-in before accepting a restore, and hides secret fields from the confirming administrator", () => {
  const result = queueBackup("backup", "long-test-password", "old-admin");
  const job = activeMaintenance();
  job.phase = "awaiting_confirmation";
  job.started = Date.now();
  job.deadline = Date.now() + 600000;
  vault.atomicWrite(path.join(jobDirectory(job.id), "job.json"), job);
  expect(listBackups("restored-admin").active.id).toBe(job.id);
  expect(() =>
    backupAction("confirm", result.id, { sub: "restored-admin", gatherLoginAt: 0, gatherLoginRevision: "revision" }),
  ).toThrow(/Sign out/);
  const confirmed = backupAction("confirm", result.id, {
    sub: "restored-admin",
    gatherLoginAt: Math.ceil(Date.now() / 1000),
    gatherLoginRevision: "revision",
  });
  expect(confirmed.secret).toBeUndefined();
  expect(activeMaintenance().confirmed).toBe(true);
  expect(() => backupAction("delete", result.id, { sub: "restored-admin" })).toThrow(/different administrator/);
});

it.each([
  ["restore", "validated", "failed"],
  ["cancel", "validated", "restore_queued"],
  ["confirm", "awaiting_confirmation", "rolling_back"],
])("re-reads the job after locking before %s can change it", (action, phase, competingPhase) => {
  const { id } = queueBackup("backup", "long-test-password", "admin");
  const file = path.join(jobDirectory(id), "job.json");
  const job = { ...readJob(id), phase, started: Date.now(), deadline: Date.now() + 60000 };
  vault.atomicWrite(file, job);

  const transaction = database.transaction;
  vi.spyOn(database, "transaction").mockImplementationOnce((db, run) =>
    transaction(db, () => {
      vault.atomicWrite(file, { ...job, phase: competingPhase });
      return run();
    }),
  );

  expect(() =>
    backupAction(action, id, {
      sub: "admin",
      gatherLoginAt: Math.ceil(Date.now() / 1000),
      gatherLoginRevision: "revision",
    }),
  ).toThrow(/Inspect the backup|not available|No restore/);
  expect(readJob(id).phase).toBe(competingPhase);
});

it("shows manual recovery even when the active job cannot be read and blocks backup changes", () => {
  const { id } = queueBackup("backup", "long-test-password", "admin");
  const active = path.join(directory, "control/maintenance/active.json");
  fs.writeFileSync(active, "{");
  database.control(
    directory,
    (db) =>
      database.put(db, "controller_status", {
        phase: "manual_recovery",
        stage: "maintenance_recovery",
        lastFailure: {
          stage: "maintenance_recovery",
          category: "invalid_data",
          at: Date.now(),
          extra: "synthetic-secret",
        },
      }),
    true,
  );
  const listing = listBackups("admin");
  expect(listing.active).toBeNull();
  expect(listing.controller).toMatchObject({ phase: "manual_recovery", stage: "maintenance_recovery" });
  expect(JSON.stringify(listing)).not.toContain("synthetic-secret");
  expect(() => queueBackup("backup", "long-test-password", "admin")).toThrow(/controller is blocked/);
  expect(() => backupAction("delete", id, { sub: "admin" })).toThrow(/Manual maintenance recovery/);
  expect(fs.readFileSync(active, "utf8")).toBe("{");

  vault.atomicWrite(active, { id });
  vault.atomicWrite(path.join(jobDirectory(id), "job.json"), { id, phase: { invalid: true }, owner: "admin" });
  expect(listBackups("admin")).toMatchObject({ jobs: [], active: null, controller: { phase: "manual_recovery" } });
});
