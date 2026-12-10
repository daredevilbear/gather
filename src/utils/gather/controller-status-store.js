import database from "../../../system/database.cjs";

import { controllerSummary } from "./controller-status";

export default function controllerStatus(db) {
  return controllerSummary(database.value(db, "heartbeat", null), database.value(db, "controller_status", {}));
}
