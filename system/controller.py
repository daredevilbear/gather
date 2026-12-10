#!/usr/bin/env python3
"""Host-side recovery controller. No Docker socket is exposed to the web app.
Run with fixed, operator-owned arguments. Input files never select commands/paths.
"""

import argparse
import base64
import http.client
import json
import os
import re
import socket
import sqlite3
import time
import uuid
from pathlib import Path

from database import ControlDatabaseMissing, Transaction, event, get, put
from diagnostics import Stage, failure_category, report_failure
from maintenance import Maintenance, ManualRecoveryRequired

DOMAINS = ("app", "notification")
HEALTH_GRACE_MS = 120_000


class DockerOperationError(RuntimeError):
    def __init__(self, status):
        super().__init__("Container operation failed")
        self.status = status


class DockerConnection(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect("/var/run/docker.sock")


def docker_api(method, target, data=None, *, timeout=120):
    if not re.fullmatch(
        r"/containers/(?:create|[A-Za-z0-9_.-]+(?:/(?:json|start|stop|restart|wait))?)(?:\?[A-Za-z0-9_=&-]+)?",
        target,
    ):
        raise ValueError("Invalid container operation")
    connection = DockerConnection("localhost", timeout=timeout)
    try:
        connection.request(
            method,
            target,
            body=json.dumps(data).encode() if data is not None else None,
            headers={"Content-Type": "application/json"} if data is not None else {},
        )
        response = connection.getresponse()
        body = response.read(1048576)
        if response.status not in (200, 201, 204, 304):
            raise DockerOperationError(response.status)
        return json.loads(body) if body else {}
    finally:
        connection.close()


def docker(method, name, suffix, *, timeout=120):
    if not re.fullmatch(r"[A-Za-z0-9_.-]+", name):
        raise ValueError("Invalid operator container name")
    return docker_api(method, "/containers/" + name + "/" + suffix, timeout=timeout)


def parse_request(raw):
    """Validate the current envelope format without accessing its keys."""
    try:
        value = json.loads(raw)
        if not isinstance(value, dict) or value.keys() != {
            "revision",
            "author",
            "created",
            *DOMAINS,
        }:
            return None
        revision = value["revision"]
        if not isinstance(revision, str) or str(uuid.UUID(revision)) != revision:
            return None
        if not isinstance(value["author"], str) or type(value["created"]) is not int:
            return None
        for domain in DOMAINS:
            envelope = value[domain]
            if not isinstance(envelope, dict) or envelope.keys() != {
                "version",
                "iv",
                "tag",
                "body",
            }:
                return None
            if type(envelope["version"]) is not int or envelope["version"] != 1:
                return None
            if len(base64.b64decode(envelope["iv"], validate=True)) != 12:
                return None
            if len(base64.b64decode(envelope["tag"], validate=True)) != 16:
                return None
            if not base64.b64decode(envelope["body"], validate=True):
                return None
    except (ValueError, TypeError, RecursionError):
        return None
    return value


class Controller:
    def __init__(self, root, app, notification, gateway, timeout=600):
        self.root = Path(root)
        self.control = self.root / "control"
        self.containers = [app, notification, gateway]
        self.timeout = timeout
        self.control.mkdir(parents=True, exist_ok=True)
        self.maintenance = Maintenance(self, docker_api)

    def state(self):
        with Transaction(self.root) as db:
            return get(db, "state", {"phase": "idle"})

    def restart(self, *, restoring=False):
        for name in self.containers[:2]:
            docker("POST", name, "restart?t=10")
        try:
            docker("POST", self.containers[2], "restart?t=10")
        except DockerOperationError as error:
            if not restoring or error.status != 404:
                raise
            # A removed gateway cannot be restarted, but both restored services can run.
            report_failure(Stage.ROLLBACK_RESTART, error)

    def ready(self):
        # Older gateway configurations may have no Docker health check.
        for name, health_required in zip(self.containers, (True, True, False)):
            try:
                state = docker("GET", name, "json", timeout=5).get("State", {})
            except DockerOperationError as error:
                if error.status == 404:
                    return False
                raise
            if state.get("Status") != "running":
                return False
            if health_required or "Health" in state:
                if state.get("Health", {}).get("Status") != "healthy":
                    return False
        return True

    def rollback(self, state, reason):
        self.stage = Stage.ROLLBACK_STATE
        with Transaction(self.root) as db:
            state.update(phase="rolling_back", reason=reason)
            for domain in DOMAINS:
                row = db.execute(
                    "SELECT envelope FROM " + domain + ".records WHERE slot=?",
                    ("rollback",),
                ).fetchone()
                if row is None:
                    raise RuntimeError("Missing rollback record")
                db.execute(
                    "UPDATE " + domain + ".records SET envelope=? WHERE slot=?",
                    (row[0], "active"),
                )
            put(db, "state", state)
            event(db, "rollback_started", state["revision"])
        self.working(Stage.ROLLBACK_RESTART)
        self.restart(restoring=True)
        self.stage = Stage.ROLLBACK_STATE
        with Transaction(self.root) as db:
            state.update(phase="rolled_back")
            put(db, "state", state)
            event(db, "rolled_back", state["revision"])
        print("System configuration rolled back.", flush=True)

    def set_status(self, phase, stage=None, error=None):
        with Transaction(self.root, control_only=True) as db:
            previous = get(db, "controller_status", {})
            if phase == "blocked" and previous.get("phase") == "manual_recovery":
                return False
            value = {"phase": phase}
            if stage is not None:
                value["stage"] = stage.value
            if previous.get("lastFailure"):
                value["lastFailure"] = previous["lastFailure"]
            entered = previous.get("phase") != phase
            if error is not None and (phase != "manual_recovery" or entered):
                value["lastFailure"] = {
                    "stage": stage.value,
                    "category": failure_category(error),
                    "at": int(time.time() * 1000),
                }
            if value != previous:
                put(db, "controller_status", value)
            return entered

    def working(self, stage):
        self.stage = stage
        self.set_status("working", stage)

    def record_failure(self, error, phase="blocked"):
        report_failure(self.stage, error)
        try:
            self.set_status(phase, self.stage, error)
        except Exception as status_error:
            report_failure(Stage.HEARTBEAT, status_error)

    def heartbeat(self, now):
        with Transaction(self.root, control_only=True) as db:
            put(db, "heartbeat", now)
            put(
                db,
                "controller",
                {
                    "version": Path("/usr/share/gather/VERSION").read_text().strip()
                    if Path("/usr/share/gather/VERSION").exists()
                    else os.environ.get("GATHER_VERSION", "unknown"),
                    "revision": os.environ.get("GATHER_REVISION", "unknown"),
                    "backupFormat": 1,
                },
            )

    def tick(self):
        self.stage = Stage.HEARTBEAT
        now = int(time.time() * 1000)
        try:
            self.heartbeat(now)
        except (ControlDatabaseMissing, sqlite3.DatabaseError) as error:
            if not isinstance(error, ControlDatabaseMissing) and getattr(
                error, "sqlite_errorcode", None
            ) not in (sqlite3.SQLITE_CORRUPT, sqlite3.SQLITE_NOTADB):
                raise
            # A killed restore helper may have removed or partially copied the
            # database needed for the heartbeat and web maintenance lock.
            self.stage = Stage.MAINTENANCE_RECOVERY
            if not self.maintenance.recover_without_control():
                self.stage = Stage.HEARTBEAT
                raise
            self.heartbeat(int(time.time() * 1000))
            self.set_status("idle")
            return

        self.stage = Stage.MAINTENANCE
        try:
            self.process_tick(now)
        except ManualRecoveryRequired as error:
            self.stage = Stage.MAINTENANCE_RECOVERY
            if self.set_status("manual_recovery", self.stage, error):
                print(
                    "Gather controller requires manual recovery "
                    "stage=maintenance_recovery category=invalid_data. "
                    "Maintenance evidence was preserved. See Troubleshooting.",
                    flush=True,
                )
            return
        self.set_status("idle")

    def process_tick(self, now):
        if self.maintenance.tick():
            return
        self.stage = Stage.READ_STATE
        state = self.state()
        if state["phase"] in ("applying", "rolling_back"):
            self.rollback(state, "Controller recovered an interrupted activation.")
            return
        if state["phase"] == "awaiting_confirmation":
            with Transaction(self.root) as db:
                confirmed = get(db, "confirmed", {})
            if now >= state["deadline"]:
                self.rollback(
                    state,
                    "A fresh sign-in was not confirmed within the recovery window.",
                )
                return
            has_confirmation = confirmed.get("revision") == state["revision"]
            health_overdue = now - state["started"] > HEALTH_GRACE_MS
            self.stage = Stage.READINESS
            ready = (has_confirmation or health_overdue) and self.ready()
            if has_confirmation and ready:
                self.stage = Stage.CONFIRM
                with Transaction(self.root) as db:
                    state["phase"] = "confirmed"
                    put(db, "state", state)
                    event(db, "confirmed", state["revision"])
                print("System configuration confirmed.", flush=True)
                return
            if health_overdue and not ready:
                self.rollback(state, "The updated services did not become healthy.")
                return
            return
        self.stage = Stage.APPLY_REQUEST
        with Transaction(self.root) as db:
            row = db.execute("SELECT value FROM requests WHERE id=1").fetchone()
            if row is None:
                return
            value = parse_request(row[0])
            if value is None:
                put(
                    db,
                    "state",
                    {
                        "phase": "rejected",
                        "reason": "The queued settings request was invalid. Submit the change again.",
                    },
                )
                event(db, "request_rejected", None)
                db.execute("DELETE FROM requests WHERE id=1")
                return
            revision = value["revision"]
            for domain in DOMAINS:
                db.execute(
                    "INSERT INTO "
                    + domain
                    + ".records SELECT ?,envelope FROM "
                    + domain
                    + ".records WHERE slot=? ON CONFLICT(slot) DO UPDATE SET envelope=excluded.envelope",
                    ("rollback", "active"),
                )
                db.execute(
                    "UPDATE " + domain + ".records SET envelope=? WHERE slot=?",
                    (json.dumps(value[domain]), "active"),
                )
            state = {
                "phase": "applying",
                "revision": revision,
                "started": now,
                "deadline": now + self.timeout * 1000,
            }
            put(db, "state", state)
            put(db, "confirmed", {})
            db.execute("DELETE FROM requests WHERE id=1")
            event(db, "activation_started", revision)
        try:
            self.working(Stage.ACTIVATE_RESTART)
            self.restart()
            self.stage = Stage.ACTIVATE_STATE
            with Transaction(self.root) as db:
                state["phase"] = "awaiting_confirmation"
                put(db, "state", state)
            print(
                "System configuration awaiting fresh sign-in confirmation.", flush=True
            )
        except Exception as error:
            self.record_failure(error, "working")
            reason = (
                "The updated services could not restart."
                if self.stage == Stage.ACTIVATE_RESTART
                else "The controller could not record the activation."
            )
            self.rollback(state, reason)

    def run_tick(self):
        try:
            self.tick()
        except Exception as error:
            self.record_failure(error)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True)
    parser.add_argument("--app", required=True)
    parser.add_argument("--notification", required=True)
    parser.add_argument("--gateway", required=True)
    args = parser.parse_args()
    controller = Controller(args.root, args.app, args.notification, args.gateway)
    import fcntl

    lock = open(controller.control / "controller.lock", "w")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    while True:
        controller.run_tick()
        time.sleep(3)


if __name__ == "__main__":
    main()
