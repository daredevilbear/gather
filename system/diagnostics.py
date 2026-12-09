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


def report_failure(stage: Stage, error: Exception):
    if isinstance(error, sqlite3.Error):
        category = "database"
    elif isinstance(error, TimeoutError):
        category = "timeout"
    elif isinstance(error, (OSError, http.client.HTTPException)):
        category = "io"
    elif isinstance(error, (ValueError, TypeError, KeyError, RecursionError)):
        category = "invalid_data"
    elif isinstance(error, RuntimeError):
        category = "operation_failed"
    else:
        category = "unexpected"
    print(
        f"Gather controller error stage={stage.value} category={category}", flush=True
    )
