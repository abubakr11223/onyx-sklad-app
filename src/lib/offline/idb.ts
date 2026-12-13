// Офлайн-запись (sotuv, otgruzka, kesish) — тонкая обёртка IndexedDB.
//
// Одна база «onyx-offline» на устройство, два хранилища:
//  • outbox — действия, сделанные без интернета (ключ — mutationId формы);
//  • cache  — последние ответы справочников (клиенты, объекты, камни), чтобы
//             форма открывалась и без сети.
// Только браузер: на сервере и в тестах без indexedDB функции честно говорят
// «нет хранилища» (null / пустой список), а логику очереди проверяют тесты с
// хранилищем в памяти (см. KvStore в outbox.ts).

const DB_NAME = "onyx-offline";
const DB_VERSION = 1;
export type StoreName = "outbox" | "cache";

let dbPromise: Promise<IDBDatabase> | null = null;

export function idbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "id" });
      if (!db.objectStoreNames.contains("cache")) db.createObjectStore("cache", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error("indexedDB open failed"));
    };
  });
  return dbPromise;
}

function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req.result as T);
        tx.onerror = () => reject(tx.error ?? req.error);
        tx.onabort = () => reject(tx.error ?? req.error);
      }),
  );
}

export async function idbGet<T>(store: StoreName, key: string): Promise<T | null> {
  if (!idbAvailable()) return null;
  const v = await run<T | undefined>(store, "readonly", (s) => s.get(key));
  return v ?? null;
}

export async function idbPut<T>(store: StoreName, value: T): Promise<void> {
  if (!idbAvailable()) return;
  await run(store, "readwrite", (s) => s.put(value));
}

export async function idbDelete(store: StoreName, key: string): Promise<void> {
  if (!idbAvailable()) return;
  await run(store, "readwrite", (s) => s.delete(key));
}

export async function idbAll<T>(store: StoreName): Promise<T[]> {
  if (!idbAvailable()) return [];
  return run<T[]>(store, "readonly", (s) => s.getAll());
}

export async function idbClear(store: StoreName): Promise<void> {
  if (!idbAvailable()) return;
  await run(store, "readwrite", (s) => s.clear());
}
