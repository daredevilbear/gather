"""Controller diagnostics that never emit exception text or input values."""

import http.client
import sqlite3
from enum import StrEnum


class Stage(StrEnum):
    MAINTENANCE = "maintenance"
    MAINTENANCE_PLAN = "maintenance_plan"
    MAINTENANCE_RECOVERY = "maintenance_recovery"
    BACKUP = "backup"
    INSPECT = "inspect"
    RESTORE = "restore"
    HEARTBEAT = "heartbeat"
    READ_STATE = "read_state"
    READINESS = "readiness"
    CONFIRM = "confirm"
    APPLY_REQUEST = "apply_request"
    ACTIVATE_RESTART = "activate_restart"
    ACTIVATE_STATE = "activate_state"
    ROLLBACK_STATE = "rollback_state"
    ROLLBACK_RESTART = "rollback_restart"


def failure_category(error: Exception):
    if isinstance(error, sqlite3.Error):
        return "database"
    if isinstance(error, TimeoutError):
        return "timeout"
    if isinstance(error, (OSError, http.client.HTTPException)):
        return "io"
    if isinstance(error, (ValueError, TypeError, KeyError, RecursionError)):
        return "invalid_data"
    if isinstance(error, RuntimeError):
        return "operation_failed"
    return "unexpected"


def report_failure(stage: Stage, error: Exception):
    print(
        f"Gather controller error stage={stage.value} category={failure_category(error)}",
        flush=True,
    )
