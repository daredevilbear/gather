import base64
import io
import json
import sqlite3
import tempfile
import time
import unittest
import uuid
from contextlib import closing, redirect_stdout
from pathlib import Path
from unittest.mock import patch

from controller import Controller, DockerOperationError
from database import Transaction, get, initialize, put
from maintenance import write


def envelope(body):
    return {
        "version": 1,
        "iv": "AAAAAAAAAAAAAAAA",
        "tag": "AAAAAAAAAAAAAAAAAAAAAA==",
        "body": base64.b64encode(body.encode()).decode(),
    }


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.c = Controller(self.root, "app", "notifications", "gateway")
        self.container_states = {
            name: {"Status": "running", "Health": {"Status": "healthy"}}
            for name in self.c.containers
        }
        self.docker = self.enterContext(
            patch("controller.docker", side_effect=self.inspect_or_restart)
        )
        initialize(
            self.root,
            {domain: envelope("old-" + domain) for domain in ("app", "notification")},
        )
        self.revision = str(uuid.uuid4())
        self.request = {
            "revision": self.revision,
            "author": "admin",
            "created": int(time.time() * 1000),
            "app": envelope("new-app"),
            "notification": envelope("new-notification"),
        }
        self.queue(self.request)

    def inspect_or_restart(self, method, name, suffix, **kwargs):
        if name not in self.container_states:
            raise DockerOperationError(404)
        if method == "GET":
            return {
                "State": self.container_states[name],
                "Config": {"Env": ["GATHER_SECRET=synthetic-secret-in-docker-inspect"]},
            }
        return {}

    def control(self, key, value):
        with Transaction(self.root) as db:
            put(db, key, value)

    def queue(self, value):
        with Transaction(self.root) as db:
            db.execute("INSERT INTO requests VALUES (1,?)", (json.dumps(value),))

    def record(self, domain):
        with Transaction(self.root) as db:
            value = json.loads(
                db.execute(
                    "SELECT envelope FROM " + domain + ".records WHERE slot='active'"
                ).fetchone()[0]
            )
            return {"body": base64.b64decode(value["body"]).decode()}

    def test_transaction_failure_changes_neither_service(self):
        with self.assertRaises(RuntimeError):
            with Transaction(self.root) as db:
                db.execute(
                    "UPDATE app.records SET envelope='corrupt' WHERE slot='active'"
                )
                db.execute(
                    "UPDATE notification.records SET envelope='corrupt' WHERE slot='active'"
                )
                raise RuntimeError("simulated interruption")
        self.assertEqual(self.record("app")["body"], "old-app")
        self.assertEqual(self.record("notification")["body"], "old-notification")

    def test_killed_writer_recovers_all_databases(self):
        import subprocess
        import sys

        program = """from database import Transaction,put
import os,sys
with Transaction(sys.argv[1]) as db:
    put(db,'state',{'phase':'damaged'})
    db.execute("UPDATE app.records SET envelope='corrupt'")
    db.execute("UPDATE notification.records SET envelope='corrupt'")
    os._exit(9)
"""
        result = subprocess.run(
            [sys.executable, "-c", program, str(self.root)],
            cwd=Path(__file__).resolve().parent,
        )
        self.assertEqual(result.returncode, 9)
        self.assertEqual(self.record("app")["body"], "old-app")
        self.assertEqual(self.record("notification")["body"], "old-notification")
        self.assertEqual(self.c.state()["phase"], "idle")

    def test_migration_refuses_existing_databases(self):
        with self.assertRaises(RuntimeError):
            initialize(self.root, {})
        self.assertEqual(self.record("app")["body"], "old-app")

    def test_invalid_maintenance_records_do_not_block_settings(self):
        maintenance = self.root / "control/maintenance"
        pointer = maintenance / "active.json"
        job = maintenance / "jobs" / self.revision / "job.json"
        job.parent.mkdir(parents=True)
        old = maintenance / "jobs" / str(uuid.uuid4())
        old.mkdir()
        write(old / "job.json", {"id": old.name, "phase": "rolled_back"})
        write(old / "restore-started.json", {"started": 1})
        cases = (
            ("malformed pointer JSON", "{", None),
            ("pointer is not an object", "[]", None),
            ("invalid ID type", '{"id": 123}', None),
            ("missing job", json.dumps({"id": self.revision}), None),
            ("malformed job JSON", json.dumps({"id": self.revision}), "{"),
            ("job is not an object", json.dumps({"id": self.revision}), "null"),
            ("mismatched job ID", json.dumps({"id": self.revision}), '{"id": "wrong"}'),
            (
                "unknown phase",
                json.dumps({"id": self.revision}),
                json.dumps({"id": self.revision, "phase": "unsupported"}),
            ),
            (
                "missing inspection timestamp",
                json.dumps({"id": self.revision}),
                json.dumps({"id": self.revision, "phase": "validated"}),
            ),
            (
                "unknown action",
                json.dumps({"id": self.revision}),
                json.dumps(
                    {
                        "id": self.revision,
                        "phase": "queued",
                        "action": "invalid-action",
                        "secret": "synthetic-credential",
                    }
                ),
            ),
        )
        for stage, pointer_data, job_data in cases:
            with self.subTest(stage=stage):
                self.control("state", {"phase": "idle"})
                self.control("heartbeat", 1)
                with Transaction(self.root) as db:
                    db.execute(
                        "INSERT OR REPLACE INTO requests VALUES (1,?)",
                        (json.dumps(self.request),),
                    )
                pointer.write_text(pointer_data)
                if job_data is None:
                    job.unlink(missing_ok=True)
                else:
                    job.write_text(job_data)

                stdout = io.StringIO()
                with redirect_stdout(stdout):
                    self.c.run_tick()
                self.assertNotIn("synthetic-credential", stdout.getvalue())
                self.assertEqual(self.c.state()["phase"], "awaiting_confirmation")
                self.assertFalse(pointer.exists())
                with Transaction(self.root) as db:
                    self.assertGreater(get(db, "heartbeat"), 1)
                    self.assertIsNone(db.execute("SELECT id FROM requests").fetchone())
                    self.assertEqual(
                        db.execute(
                            "SELECT action, revision FROM audit WHERE action='maintenance_rejected' ORDER BY id DESC LIMIT 1"
                        ).fetchone(),
                        ("maintenance_rejected", None),
                    )
                if stage in (
                    "unknown phase",
                    "missing inspection timestamp",
                    "unknown action",
                ):
                    failed = json.loads(job.read_text())
                    self.assertEqual(failed["phase"], "failed")
                    self.assertIn("invalid", failed["message"])
                    self.assertNotIn("secret", failed)

    def test_invalid_pointer_preserves_possible_interrupted_restore(self):
        maintenance = self.root / "control/maintenance"
        pointer = maintenance / "active.json"
        folder = maintenance / "jobs" / self.revision
        folder.mkdir(parents=True)
        pointer.write_text("{")
        marker = folder / "restore-started.json"
        write(marker, {"started": 1})
        archive = folder / "rollback.gather"
        archive.write_bytes(b"encrypted rollback fixture")
        self.control("heartbeat", 1)

        stdout = io.StringIO()
        with redirect_stdout(stdout):
            self.c.run_tick()
            # A replacement controller should reuse the durable blocked state.
            Controller(self.root, "app", "notifications", "gateway").run_tick()
        self.assertEqual(stdout.getvalue().count("requires manual recovery"), 1)
        self.assertIn("stage=maintenance_recovery", stdout.getvalue())
        self.assertEqual(pointer.read_text(), "{")
        self.assertTrue(marker.is_file())
        self.assertEqual(archive.read_bytes(), b"encrypted rollback fixture")
        self.docker.assert_not_called()
        with Transaction(self.root) as db:
            self.assertGreater(get(db, "heartbeat"), 1)
            status = get(db, "controller_status")
            self.assertEqual(status["phase"], "manual_recovery")
            self.assertEqual(status["lastFailure"]["category"], "invalid_data")
            self.assertEqual(db.execute("SELECT id FROM requests").fetchone(), (1,))

        pointer.unlink()
        with redirect_stdout(io.StringIO()) as retry:
            self.c.run_tick()
        self.assertEqual(retry.getvalue(), "")
        with Transaction(self.root) as db:
            self.assertEqual(get(db, "controller_status"), status)
        self.docker.assert_not_called()

        # Restore a valid job record and let the controller run the normal rollback.
        write(pointer, {"id": self.revision})
        file = folder / "job.json"
        write(
            file,
            {
                "id": self.revision,
                "phase": "applying",
                "running": self.c.containers[:2],
            },
        )
        with (
            patch.object(self.c.maintenance, "stop") as stop,
            patch.object(self.c.maintenance, "helper") as helper,
            patch.object(self.c.maintenance, "start") as start,
        ):
            self.c.run_tick()
        stop.assert_called_once()
        helper.assert_called_once()
        self.assertEqual(helper.call_args.args[2], "rollback")
        start.assert_called_once()
        self.assertEqual(json.loads(file.read_text())["phase"], "rolled_back")
        with Transaction(self.root) as db:
            self.assertEqual(
                get(db, "controller_status"),
                {
                    "phase": "idle",
                    "lastFailure": status["lastFailure"],
                },
            )
            self.assertEqual(db.execute("SELECT id FROM requests").fetchone(), (1,))

    def test_interrupted_restore_can_rebuild_missing_control_database(self):
        folder = self.root / "control/maintenance/jobs" / self.revision
        folder.mkdir(parents=True)
        file = folder / "job.json"
        write(folder.parent.parent / "active.json", {"id": self.revision})
        write(
            file,
            {
                "id": self.revision,
                "phase": "applying",
                "running": self.c.containers[:2],
            },
        )
        write(folder / "restore-started.json", {"started": 1})
        control_db = self.root / "control/settings.sqlite"
        backup = control_db.read_bytes()
        control_db.unlink()

        def restore_control(file, job, action):
            self.assertEqual(action, "rollback")
            self.assertEqual(job["phase"], "rolling_back")
            control_db.write_bytes(backup)

        with (
            patch.object(self.c.maintenance, "stop") as stop,
            patch.object(self.c.maintenance, "helper", side_effect=restore_control),
            patch.object(self.c.maintenance, "start") as start,
        ):
            self.c.run_tick()
        stop.assert_called_once()
        start.assert_called_once()
        self.assertEqual(json.loads(file.read_text())["phase"], "rolled_back")
        with Transaction(self.root, control_only=True) as db:
            self.assertGreater(get(db, "heartbeat"), 0)
            self.assertEqual(get(db, "controller_status")["phase"], "idle")

    def test_controller_never_accepts_partial_request(self):
        invalid_requests = (
            "{",
            "null",
            json.dumps({**self.request, "revision": "synthetic-sensitive-revision"}),
            json.dumps({**self.request, "notification": []}),
            json.dumps(
                {
                    **self.request,
                    "notification": {**self.request["notification"], "version": 9},
                }
            ),
            json.dumps(
                {
                    **self.request,
                    "notification": {**self.request["notification"], "tag": "short"},
                }
            ),
            json.dumps(
                {
                    **self.request,
                    "notification": {
                        **self.request["notification"],
                        "secret": "synthetic-secret",
                    },
                }
            ),
        )
        for index, invalid in enumerate(invalid_requests):
            with self.subTest(request_kind=index):
                with Transaction(self.root) as db:
                    db.execute(
                        "INSERT OR REPLACE INTO requests VALUES (1,?)", (invalid,)
                    )
                self.c.tick()
                self.assertEqual(self.c.state()["phase"], "rejected")
                self.assertEqual(self.record("app")["body"], "old-app")
                self.assertEqual(
                    self.record("notification")["body"], "old-notification"
                )
                with Transaction(self.root) as db:
                    self.assertIsNone(db.execute("SELECT id FROM requests").fetchone())
                    self.assertEqual(
                        db.execute(
                            "SELECT action,revision FROM audit ORDER BY id DESC LIMIT 1"
                        ).fetchone(),
                        ("request_rejected", None),
                    )
                    for domain in ("app", "notification"):
                        self.assertIsNone(
                            db.execute(
                                f"SELECT slot FROM {domain}.records WHERE slot='rollback'"
                            ).fetchone()
                        )
        self.docker.assert_not_called()
        self.queue(self.request)
        self.c.tick()
        self.assertEqual(self.c.state()["phase"], "awaiting_confirmation")

    def test_failed_rejection_transaction_leaves_request_for_retry(self):
        with Transaction(self.root) as db:
            db.execute("UPDATE requests SET value='null'")
            db.execute(
                "CREATE TRIGGER fail_delete BEFORE DELETE ON requests BEGIN SELECT RAISE(ABORT, 'synthetic'); END"
            )
        with self.assertRaises(sqlite3.IntegrityError):
            self.c.tick()
        self.assertEqual(self.c.state()["phase"], "idle")
        self.assertEqual(self.record("app")["body"], "old-app")
        self.assertEqual(self.record("notification")["body"], "old-notification")
        with Transaction(self.root) as db:
            self.assertEqual(
                db.execute("SELECT value FROM requests").fetchone(), ("null",)
            )
            self.assertIsNone(
                db.execute(
                    "SELECT id FROM audit WHERE action='request_rejected'"
                ).fetchone()
            )
            db.execute("DROP TRIGGER fail_delete")
        self.c.tick()
        self.assertEqual(self.c.state()["phase"], "rejected")

    def test_schema_mismatch_fails_closed(self):
        with closing(sqlite3.connect(self.root / "app/settings.sqlite")) as db:
            db.execute("PRAGMA user_version=999")
        with self.assertRaises(RuntimeError):
            self.c.tick()

    def test_unconfirmed_changes_restore_both_services(self):
        self.c.tick()
        self.assertEqual(self.c.state()["phase"], "awaiting_confirmation")
        state = self.c.state()
        state["deadline"] = 0
        self.control("state", state)
        self.c.tick()
        self.assertEqual(self.c.state()["phase"], "rolled_back")
        self.assertEqual(self.record("app")["body"], "old-app")
        self.assertEqual(self.record("notification")["body"], "old-notification")

    def test_confirmed_revision_is_retained(self):
        self.c.tick()
        self.control("confirmed", {"revision": self.revision})
        self.c.tick()
        self.assertEqual(self.c.state()["phase"], "confirmed")
        self.assertEqual(self.record("app")["body"], "new-app")

    def test_interrupted_activation_rolls_back(self):
        self.c.tick()
        state = self.c.state()
        state["phase"] = "applying"
        self.control("state", state)
        self.c.tick()
        self.assertEqual(self.c.state()["phase"], "rolled_back")

    def test_unhealthy_services_cannot_be_confirmed(self):
        self.c.tick()
        self.c.ready = lambda: False
        state = self.c.state()
        state["started"] -= 130000
        self.control("state", state)
        self.control("confirmed", {"revision": self.revision})
        self.c.tick()
        self.assertEqual(self.c.state()["phase"], "rolled_back")

    def test_gateway_requires_running_and_healthy_when_configured(self):
        for status in ("exited", "restarting", "paused"):
            with self.subTest(status=status):
                self.container_states["gateway"]["Status"] = status
                self.assertFalse(self.c.ready())
        self.container_states["gateway"]["Status"] = "running"
        for health in ("starting", "unhealthy"):
            with self.subTest(health=health):
                self.container_states["gateway"]["Health"]["Status"] = health
                self.assertFalse(self.c.ready())
        del self.container_states["gateway"]["Health"]
        self.assertTrue(self.c.ready())
        del self.container_states["gateway"]
        self.assertFalse(self.c.ready())

    def test_gateway_failure_blocks_confirmation_and_rolls_back_after_grace(self):
        self.c.tick()
        self.control("confirmed", {"revision": self.revision})
        self.container_states["gateway"]["Health"]["Status"] = "unhealthy"
        self.c.tick()
        self.assertEqual(self.c.state()["phase"], "awaiting_confirmation")
        state = self.c.state()
        state["started"] -= 130_000
        self.control("state", state)
        stdout = io.StringIO()
        with redirect_stdout(stdout):
            self.c.tick()
        self.assertEqual(stdout.getvalue(), "System configuration rolled back.\n")
        self.assertEqual(self.c.state()["phase"], "rolled_back")
        self.assertEqual(self.record("app")["body"], "old-app")
        self.assertEqual(self.record("notification")["body"], "old-notification")

    def test_removed_gateway_does_not_prevent_finalizing_rollback(self):
        self.c.tick()
        del self.container_states["gateway"]
        state = self.c.state()
        state["started"] -= 130_000
        self.control("state", state)
        with redirect_stdout(io.StringIO()):
            self.c.tick()
        self.assertEqual(self.c.state()["phase"], "rolled_back")
        self.assertEqual(self.record("app")["body"], "old-app")
        self.assertEqual(self.record("notification")["body"], "old-notification")

    def test_loop_error_logs_only_stage_and_allowlisted_category(self):
        settings = {"auth": {"token": "synthetic-secret"}, "key": "synthetic-key"}
        self.control("heartbeat", 1)
        with patch.object(
            self.c.maintenance, "tick", side_effect=sqlite3.OperationalError(settings)
        ):
            stdout = io.StringIO()
            with redirect_stdout(stdout):
                self.c.run_tick()
        self.assertEqual(
            stdout.getvalue(),
            "Gather controller error stage=maintenance category=database\n",
        )
        with Transaction(self.root) as db:
            self.assertGreater(get(db, "heartbeat"), 1)
            status = get(db, "controller_status")
            self.assertEqual(status["phase"], "blocked")
            self.assertEqual(status["stage"], "maintenance")
            self.assertEqual(set(status["lastFailure"]), {"stage", "category", "at"})
            self.assertEqual(status["lastFailure"]["category"], "database")
            self.assertNotIn("synthetic", json.dumps(status))
        self.c.run_tick()
        with Transaction(self.root) as db:
            self.assertEqual(
                get(db, "controller_status"),
                {
                    "phase": "idle",
                    "lastFailure": status["lastFailure"],
                },
            )

    def test_failed_activation_logs_safely_before_rollback(self):
        self.docker.side_effect = [
            RuntimeError({"config": {"auth": "synthetic-secret"}}),
            {},
            {},
            {},
        ]
        stdout = io.StringIO()
        with redirect_stdout(stdout):
            self.c.run_tick()
        self.assertEqual(
            stdout.getvalue(),
            "Gather controller error stage=activate_restart category=operation_failed\n"
            "System configuration rolled back.\n",
        )
        self.assertEqual(self.c.state()["phase"], "rolled_back")


if __name__ == "__main__":
    unittest.main()
