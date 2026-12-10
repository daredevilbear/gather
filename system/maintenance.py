"""Fixed Docker maintenance operations for complete Gather snapshots.
The web app can queue an operation, never a command, mount, image or container name.
"""

import json
import os
import re
import time
from pathlib import Path

from database import Transaction, event
from diagnostics import Stage, report_failure

TERMINAL = ("complete", "confirmed", "rolled_back", "failed")
INTERRUPTED = ("applying", "rolling_back", "backing_up", "inspecting")
ACTIVE = (*INTERRUPTED, "awaiting_confirmation")
PHASES = (*TERMINAL, *ACTIVE, "validated", "queued", "restore_queued")
ACTIONS = ("backup", "inspect", "restore")
JOB_ID = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
INVALID_MESSAGE = "The queued maintenance job was invalid. Submit the operation again."


class ManualRecoveryRequired(ValueError):
    pass


class InvalidMaintenance(ValueError):
    def __init__(self, file=None, job=None):
        super().__init__("Invalid maintenance record")
        self.file = file
        self.job = job


def write(file, value):
    temp = file.with_suffix(".tmp")
    with temp.open("w") as output:
        os.chmod(temp, 0o600)
        json.dump(value, output)
        output.flush()
        os.fsync(output.fileno())
    os.replace(temp, file)
    descriptor = os.open(file.parent, os.O_RDONLY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def read_record(file):
    if file.is_symlink():
        raise InvalidMaintenance()
    try:
        value = json.loads(file.read_text())
    except (ValueError, RecursionError):
        raise InvalidMaintenance() from None
    if not isinstance(value, dict):
        raise InvalidMaintenance()
    return value


def read_job(file):
    if file.parent.is_symlink() or file.parent.parent.is_symlink():
        raise InvalidMaintenance()
    job = read_record(file)
    if job.get("id") != file.parent.name:
        raise InvalidMaintenance()
    return job


def load(root):
    directory = Path(root) / "control/maintenance"
    if directory.is_symlink():
        raise InvalidMaintenance()
    try:
        ident = read_record(directory / "active.json").get("id")
    except FileNotFoundError:
        return None
    if not isinstance(ident, str) or not JOB_ID.fullmatch(ident):
        raise InvalidMaintenance()
    file = directory / "jobs" / ident / "job.json"
    try:
        return file, read_job(file)
    except (FileNotFoundError, InvalidMaintenance):
        raise InvalidMaintenance() from None


def unfinished_operation(directory):
    if directory.is_symlink():
        return True
    jobs = directory / "jobs"
    if jobs.is_symlink():
        return True
    try:
        folders = list(jobs.iterdir())
    except FileNotFoundError:
        return False
    for folder in folders:
        if not JOB_ID.fullmatch(folder.name):
            continue
        if folder.is_symlink():
            return True
        if not folder.is_dir():
            continue
        try:
            job = read_job(folder / "job.json")
        except (FileNotFoundError, InvalidMaintenance):
            job = {}
        phase = job.get("phase")
        if phase in TERMINAL:
            continue
        # Completed jobs retain their encrypted rollback. Preserve any
        # unfinished job that might have stopped writers or changed live data.
        if (
            (folder / "restore-started.json").exists()
            or (folder / "rollback.gather").exists()
            or (folder / "writers-stopping.json").exists()
            or phase in ACTIVE
            or job.get("helper")
            or (phase not in PHASES and ("started" in job or "running" in job))
        ):
            return True
    return False


class Maintenance:
    def __init__(self, controller, api):
        self.controller = controller
        self.api = api

    def plan(self, file):
        c = self.controller
        app, notification = [
            self.api("GET", "/containers/" + name + "/json")
            for name in c.containers[:2]
        ]

        def mount(container, destination):
            found = [
                entry
                for entry in container.get("Mounts", [])
                if entry.get("Destination") == destination
            ]
            if len(found) != 1 or found[0].get("Type") not in ("bind", "volume"):
                raise RuntimeError(
                    "Complete backups require the standard persistent mounts"
                )
            source = found[0]["Source"]
            if (
                not isinstance(source, str)
                or not source.startswith("/")
                or source == "/"
                or ":" in source
                or "\n" in source
            ):
                raise RuntimeError("Unsupported mount")
            return source

        state = mount(app, "/system-data")
        config = mount(app, "/app/config")
        if mount(notification, "/vault") != state + "/notification" or mount(
            notification, "/config"
        ) not in (config, config + "/.gather-runtime"):
            raise RuntimeError("Notification vault or configuration mounts disagree")
        for container, protected in (
            (app, ("/system-data", "/app/config")),
            (notification, ("/data",)),
        ):
            if any(
                entry.get("Destination", "").startswith(root + "/")
                for entry in container.get("Mounts", [])
                for root in protected
            ):
                raise RuntimeError(
                    "Nested persistent mounts require an operator-managed backup"
                )
        sources = [
            (config, "/source/config"),
            (state, "/source/system"),
            (mount(notification, "/data"), "/source/push"),
            (mount(app, "/run/secrets/gather-app-key"), "/source/keys/app.key"),
            (
                mount(app, "/run/secrets/gather-notification-key"),
                "/source/keys/notification.key",
            ),
            (
                state + "/control/maintenance/jobs/" + file.parent.name,
                "/maintenance/job",
            ),
            (
                state + "/control/maintenance/transport.key",
                "/maintenance/transport.key",
            ),
        ]
        if mount(notification, "/run/secrets/gather-notification-key") != sources[4][0]:
            raise RuntimeError("Notification key mounts disagree")
        image = app["Image"]
        if not re.fullmatch(r"sha256:[a-f0-9]{64}", image):
            raise RuntimeError("Invalid installed image")
        user = app.get("Config", {}).get("User", "")
        environment = dict(
            entry.split("=", 1)
            for entry in app.get("Config", {}).get("Env", [])
            if isinstance(entry, str) and "=" in entry
        )
        drops_privileges = (
            user in ("", "root", "0", "0:0")
            and environment.get("PUID") == "1001"
            and environment.get("PGID") == "1001"
        )
        if user not in ("1001:1001", "1001") and not drops_privileges:
            raise RuntimeError(
                "Complete backups require the supported UID 1001 installation"
            )
        return {
            "Image": image,
            "User": "1001:1001",
            "WorkingDir": "/app",
            "Entrypoint": ["node", "/app/system/full-backup.cjs"],
            "Env": ["NODE_ENV=production"],
            "HostConfig": {
                "Binds": [
                    source
                    + ":"
                    + target
                    + (":ro" if target.endswith("transport.key") else ":rw")
                    for source, target in sources
                ],
                "NetworkMode": "none",
                "ReadonlyRootfs": True,
                "CapDrop": ["ALL"],
                "Tmpfs": {"/tmp": "rw,nosuid,nodev,noexec,size=536870912,mode=1777"},
                "SecurityOpt": ["no-new-privileges:true"],
                "Memory": 1073741824,
                "PidsLimit": 64,
                "LogConfig": {"Type": "none"},
            },
            "Labels": {"io.gather.maintenance": file.parent.name},
        }

    def helper(self, file, job, action):
        spec = self.plan(file)
        spec["Cmd"] = [action]
        ident = self.api("POST", "/containers/create", spec)["Id"]
        job["helper"] = ident
        write(file, job)
        try:
            self.api("POST", "/containers/" + ident + "/start")
            result = self.api(
                "POST", "/containers/" + ident + "/wait?condition=not-running"
            )
            if result.get("StatusCode") != 0:
                raise RuntimeError("Maintenance helper failed")
        finally:
            self.api("DELETE", "/containers/" + ident + "?force=1")
            job.pop("helper", None)
            write(file, job)

    def stop(self, job):
        for name in job.get("running", []):
            self.api("POST", "/containers/" + name + "/stop?t=15")

    def start(self, job):
        for name in job.get("running", []):
            self.api("POST", "/containers/" + name + "/start")

    def remove_interrupted_helper(self, file, job):
        target = "/containers/" + job["helper"]
        try:
            labels = self.api("GET", target + "/json")["Config"].get("Labels") or {}
            if labels.get("io.gather.maintenance") != file.parent.name:
                raise RuntimeError("Unexpected maintenance helper")
            self.api("DELETE", target + "?force=1")
        except Exception as error:
            if getattr(error, "status", None) != 404:
                raise
            # The helper was removed before the controller saved job.json.
        job.pop("helper")

    def cleanup(self, file, job):
        # Keep the encrypted rollback and result; never retain decrypted staging after a crash.
        import shutil

        for entry in file.parent.glob("stage-*"):
            if entry.is_dir():
                shutil.rmtree(entry)
            else:
                entry.unlink(missing_ok=True)
        (file.parent / "writers-stopping.json").unlink(missing_ok=True)
        job.pop("secret", None)

    def rollback(self, file, job, *, control_available=True):
        if control_available:
            self.controller.working(Stage.MAINTENANCE_RECOVERY)
        job["phase"] = "rolling_back"
        write(file, job)
        self.stop(job)
        self.helper(file, job, "rollback")
        self.start(job)
        job["phase"] = "rolled_back"
        job["message"] = "The previous Gather state was restored."
        self.cleanup(file, job)
        write(file, job)

    def recover_without_control(self):
        # Only resume after the persisted job proves that a restore replaced
        # live data. The web app cannot take the lock or mutate the job while
        # the control database is missing or corrupt.
        try:
            loaded = self.request()
        except InvalidMaintenance:
            return False
        if loaded is None:
            return False
        file, job = loaded
        if (
            job["phase"] not in ("applying", "rolling_back")
            or not (file.parent / "restore-started.json").is_file()
        ):
            return False
        if job.get("helper"):
            self.remove_interrupted_helper(file, job)
        self.rollback(file, job, control_available=False)
        return True

    def request(self):
        loaded = load(self.controller.root)
        if loaded is None:
            return None
        file, job = loaded
        phase = job.get("phase")
        if phase not in PHASES:
            raise InvalidMaintenance(file, job)
        if phase == "queued" and job.get("action") not in ACTIONS:
            raise InvalidMaintenance(file, job)
        if phase == "validated" and type(job.get("created")) is not int:
            raise InvalidMaintenance(file, job)
        if phase == "awaiting_confirmation" and (
            any(type(job.get(field)) is not int for field in ("started", "deadline"))
            or type(job.get("activated", job["started"])) is not int
            or type(job.get("confirmed", False)) is not bool
        ):
            raise InvalidMaintenance(file, job)
        if phase in ACTIVE:
            if job.get("running") != self.controller.containers[:2]:
                raise InvalidMaintenance(file, job)
            helper = job.get("helper")
            if helper is not None and (
                not isinstance(helper, str) or not re.fullmatch(r"[a-f0-9]{64}", helper)
            ):
                raise InvalidMaintenance(file, job)
        return loaded

    def reject_invalid(self, db, error):
        directory = Path(self.controller.root) / "control/maintenance"
        if unfinished_operation(directory):
            raise ManualRecoveryRequired() from None
        if error.job is not None:
            job = error.job
            job.update(phase="failed", message=INVALID_MESSAGE)
            job.pop("secret", None)
            write(error.file, job)
        (directory / "active.json").unlink(missing_ok=True)
        event(db, "maintenance_rejected", None)
        report_failure(Stage.MAINTENANCE, error)

    def check_confirmation(self, file, job, now):
        overdue = now - job.get("activated", job["started"]) > 120_000
        ready = None
        if now < job["deadline"] and (job.get("confirmed") or overdue):
            self.controller.working(Stage.READINESS)
            ready = self.controller.ready()

        # The browser can confirm while Docker health is being checked.
        # Re-read under the shared lock and claim rollback before any Docker calls.
        with Transaction(self.controller.root, control_only=True):
            current = self.request()
            if (
                current is None
                or current[0] != file
                or current[1]["phase"] != "awaiting_confirmation"
            ):
                return True
            job = current[1]
            if int(time.time() * 1000) >= job["deadline"] or (
                overdue and ready is False
            ):
                job["phase"] = "rolling_back"
                write(file, job)
            elif job.get("confirmed") and ready:
                job.update(
                    phase="confirmed",
                    message="Restore confirmed after a fresh sign-in.",
                )
                self.cleanup(file, job)
                write(file, job)
                return True
            else:
                return True
        self.rollback(file, job)
        return True

    def tick(self):
        directory = Path(self.controller.root) / "control/maintenance"
        with Transaction(self.controller.root, control_only=True) as db:
            try:
                loaded = self.request()
            except InvalidMaintenance as error:
                self.reject_invalid(db, error)
                return False
            if not loaded:
                if unfinished_operation(directory):
                    raise ManualRecoveryRequired()
                return False
            file, job = loaded
            phase = job["phase"]
            now = int(time.time() * 1000)
            if phase in TERMINAL:
                return False
            if phase == "validated":
                if now - job["created"] > 86400000:
                    job.update(
                        phase="failed",
                        message="Restore inspection expired. Upload the backup again.",
                    )
                    self.cleanup(file, job)
                    write(file, job)
                return True
        if phase == "awaiting_confirmation":
            return self.check_confirmation(file, job, now)
        if phase in INTERRUPTED:
            self.controller.working(Stage.MAINTENANCE_RECOVERY)
            if job.get("helper"):
                self.remove_interrupted_helper(file, job)
            if (file.parent / "restore-started.json").exists():
                self.rollback(file, job)
            else:
                self.start(job)
                job.update(
                    phase="failed",
                    message="An interrupted operation was cancelled; live data was not replaced.",
                )
                self.cleanup(file, job)
                write(file, job)
            return True
        action = "restore" if phase == "restore_queued" else job["action"]
        self.controller.working(Stage.MAINTENANCE_PLAN)
        try:
            self.plan(file)  # Check fixed mounts/image before stopping anything.
            job["running"] = [
                name
                for name in self.controller.containers[:2]
                if self.api("GET", "/containers/" + name + "/json")
                .get("State", {})
                .get("Running")
            ]
            if len(job["running"]) != 2:
                raise RuntimeError("Both Gather services must be running")
        except Exception as error:
            self.controller.record_failure(error, "working")
            job.update(
                phase="failed",
                message="Maintenance requires compatible component images, persistent mounts and both services running.",
            )
            self.cleanup(file, job)
            write(file, job)
            return True
        job.update(
            phase={
                "backup": "backing_up",
                "inspect": "inspecting",
                "restore": "applying",
            }[action],
            started=now,
        )
        write(file, job)
        self.controller.working(Stage(action))
        try:
            if action != "inspect":
                # Keep evidence independent of job.json before stopping writers.
                write(file.parent / "writers-stopping.json", {})
                self.stop(job)
            self.helper(file, job, action)
            if action != "inspect":
                self.start(job)
            job.update(
                phase={
                    "backup": "complete",
                    "inspect": "validated",
                    "restore": "awaiting_confirmation",
                }[action],
                message={
                    "backup": "Encrypted backup ready to download.",
                    "inspect": "Backup validated. Review before restoring.",
                    "restore": "Sign in again and confirm the restored installation within ten minutes.",
                }[action],
            )
            if action == "restore":
                job["activated"] = int(time.time() * 1000)
                job["deadline"] = job["activated"] + 600000
            if action == "backup":
                self.cleanup(file, job)
            write(file, job)
        except Exception as error:
            self.controller.record_failure(error, "working")
            if (file.parent / "restore-started.json").exists():
                self.rollback(file, job)
            else:
                if action != "inspect":
                    self.start(job)
                job.update(
                    phase="failed",
                    message="Backup validation or storage operation failed. Live data was not replaced.",
                )
                self.cleanup(file, job)
                write(file, job)
        return True
