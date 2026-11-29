import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Device, ImageCapture, InfrastructureReport, LocationSample, ReadingEvidence, ScanSession } from "@/lib/contracts";
import type { TactileSighting } from "@/lib/analysis/tactile";

type Records = {
  device: Device;
  session: ScanSession;
  telemetry: ReadingEvidence;
  location: LocationSample;
  capture: Omit<ImageCapture, "location">;
  report: InfrastructureReport;
  /** Tactile paving seen by the local YOLO model; test output, never a report. */
  tactile: TactileSighting;
};
type Kind = keyof Records;

export interface Repository {
  get<K extends Kind>(kind: K, key: string): Records[K] | null;
  list<K extends Kind>(kind: K, scope?: string, limit?: number): Records[K][];
  save<K extends Kind>(kind: K, key: string, scope: string, value: Records[K]): void;
  saveImage(id: string, bytes: Uint8Array): void;
  image(id: string): Uint8Array | null;
  transaction<T>(work: () => T): T;
}

export function openRepository(path: string): Repository {
  if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS records (
      kind TEXT NOT NULL, key TEXT NOT NULL, scope TEXT NOT NULL, body TEXT NOT NULL,
      UNIQUE(kind, key)
    );
    CREATE INDEX IF NOT EXISTS records_scope ON records(kind, scope);
    CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, jpeg BLOB NOT NULL);
  `);
  const get = db.prepare("SELECT body FROM records WHERE kind = ? AND key = ?");
  const scoped = db.prepare("SELECT body FROM records WHERE kind = ? AND scope = ? ORDER BY rowid DESC LIMIT ?");
  const unscoped = db.prepare("SELECT body FROM records WHERE kind = ? ORDER BY rowid DESC LIMIT ?");
  const save = db.prepare("INSERT INTO records VALUES (?, ?, ?, ?) ON CONFLICT(kind,key) DO UPDATE SET scope=excluded.scope, body=excluded.body");
  const insertImage = db.prepare("INSERT INTO images VALUES (?, ?)");
  const readImage = db.prepare("SELECT jpeg FROM images WHERE id = ?");

  return {
    get(kind, key) {
      const row = get.get(kind, key);
      return row ? JSON.parse(String(row.body)) : null;
    },
    list(kind, scope, limit = -1) {
      const rows = scope === undefined ? unscoped.all(kind, limit) : scoped.all(kind, scope, limit);
      return rows.map((row) => JSON.parse(String(row.body)));
    },
    save(kind, key, scope, value) { save.run(kind, key, scope, JSON.stringify(value)); },
    saveImage(id, bytes) { insertImage.run(id, bytes); },
    image(id) { return (readImage.get(id)?.jpeg as Uint8Array | undefined) ?? null; },
    transaction(work) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = work();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

const shared = globalThis as typeof globalThis & { civicRepository?: Repository };
export function repository() {
  return shared.civicRepository ??= openRepository(process.env.CIVICSCAN_DB_PATH || "data/civicscan.sqlite");
}
