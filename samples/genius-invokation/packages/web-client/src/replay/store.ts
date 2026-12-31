import type { ReplayLogFile, ReplayMeta, ReplayRecord } from "./types";

const DB_NAME = "yujiangpai-replays";
const DB_VERSION = 1;
const META_STORE = "replays";
const LOG_STORE = "logs";
const MAX_REPLAYS = 40;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) {
    return dbPromise;
  }
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available"));
  }
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(LOG_STORE)) {
        db.createObjectStore(LOG_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("Could not open replay storage"));
    };
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error("Replay storage is blocked"));
    };
  });
  return dbPromise;
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Replay storage error"));
    tx.onabort = () => reject(tx.error ?? new Error("Replay storage aborted"));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Replay storage request failed"));
  });
}

export function newReplayId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
}

export async function listReplays(): Promise<ReplayMeta[]> {
  const db = await openDb();
  const tx = db.transaction(META_STORE, "readonly");
  const result = await requestResult(
    tx.objectStore(META_STORE).getAll() as IDBRequest<ReplayMeta[]>,
  );
  await transactionDone(tx);
  return result.sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
}

export async function loadReplay(id: string): Promise<ReplayRecord | null> {
  const db = await openDb();
  const tx = db.transaction([META_STORE, LOG_STORE], "readonly");
  const metaRequest = tx.objectStore(META_STORE).get(id);
  const logRequest = tx.objectStore(LOG_STORE).get(id);
  const [meta, logRow] = await Promise.all([
    requestResult(metaRequest as IDBRequest<ReplayMeta | undefined>),
    requestResult(
      logRequest as IDBRequest<{ id: string; log: ReplayLogFile } | undefined>,
    ),
  ]);
  await transactionDone(tx);
  if (!meta || !logRow) {
    return null;
  }
  return { ...meta, log: logRow.log };
}

export async function saveReplay(
  meta: ReplayMeta,
  log: ReplayLogFile,
): Promise<string> {
  if (meta.sourceId) {
    const existing = (await listReplays()).find(
      (item) => item.sourceId === meta.sourceId,
    );
    if (existing) {
      return existing.id;
    }
  }
  const db = await openDb();
  const tx = db.transaction([META_STORE, LOG_STORE], "readwrite");
  tx.objectStore(META_STORE).put(meta);
  tx.objectStore(LOG_STORE).put({ id: meta.id, log });
  await transactionDone(tx);
  await pruneReplays();
  return meta.id;
}

async function pruneReplays(): Promise<void> {
  const items = await listReplays();
  const oldItems = items.slice(MAX_REPLAYS);
  if (oldItems.length === 0) {
    return;
  }
  const db = await openDb();
  const tx = db.transaction([META_STORE, LOG_STORE], "readwrite");
  for (const item of oldItems) {
    tx.objectStore(META_STORE).delete(item.id);
    tx.objectStore(LOG_STORE).delete(item.id);
  }
  await transactionDone(tx);
}

export async function deleteReplay(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([META_STORE, LOG_STORE], "readwrite");
  tx.objectStore(META_STORE).delete(id);
  tx.objectStore(LOG_STORE).delete(id);
  await transactionDone(tx);
}
