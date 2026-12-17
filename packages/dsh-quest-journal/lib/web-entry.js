// Quest Journal — Host entry for the Web panel's routes.
//
// A separate Loader row (`@deepseek-ai/dsh-quest-journal/web`) so the journal
// tools stay available in contexts without a web server. Only `webServer` is
// injected; `connection` is read lazily per request, and the journal service is
// the process-wide instance from lib/journal.mjs (same SQLite file as the
// tools).

import { appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { QuestCommandService, createDshPlanner } from "./commands.mjs";
import { getJournal } from "./journal.mjs";
import { createRoutes, ROUTE_PREFIX } from "./web.js";

export const name = "quest-journal-web";

export const inject = ["webServer"];

// DSH reports a failed entry only in the host's stderr, which a desktop launch
// swallows. Leave a breadcrumb next to the database when activation fails so the
// cause survives the restart.
const ERROR_LOG = join(process.env.DSH_HOME || join(homedir(), ".dsh"), "storages", "quest-journal-web.error.log");

export function apply(ctx, config) {
  try {
    const { service } = getJournal(config?.dbPath);
    const commands = new QuestCommandService(service, createDshPlanner(
      () => ctx.get("llm"),
      () => ctx.get("agentDefaultModel")?.currentSelection(),
    ));
    const handler = createRoutes({
      getCommands: () => commands,
      getService: () => service,
      reject: (req, peer) => {
        // DSH 0.3 authenticates required routes before invoking the handler.
        if (peer !== undefined) return;
        const connection = ctx.get("connection");
        // Keep the old check only for 0.2 hosts, whose router lacks that gate.
        if (typeof connection?.requestRejection === "function") {
          return connection.requestRejection({ headers: req.headers });
        }
        // Neither a router-admitted Peer nor legacy authentication is available.
        return 403;
      },
    });
    ctx.effect(
      () => ctx.webServer.register({ kind: "prefix", path: ROUTE_PREFIX, auth: "required", handler }),
      "quest-journal-web: /quest-journal routes",
    );
  } catch (error) {
    try {
      appendFileSync(ERROR_LOG, `${new Date().toISOString()} apply failed: ${error?.stack || error}\n`);
    } catch {
      /* never mask the original failure */
    }
    throw error;
  }
}
