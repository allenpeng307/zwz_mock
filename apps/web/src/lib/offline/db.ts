import type { AttemptRecord } from './attempt-record';

const DATABASE_NAME = 'satmock-offline';
const DATABASE_VERSION = 1;
const STORE_NAME = 'attempts';

let connection: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'attemptId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开本地答卷库'));
  });
  return connection;
}

async function run<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const database = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const request = operation(transaction.objectStore(STORE_NAME));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('本地答卷库操作失败'));
    transaction.onabort = () => reject(transaction.error ?? new Error('本地答卷库事务中断'));
  });
}

export function readAttempt(attemptId: string): Promise<AttemptRecord | null> {
  return run('readonly', (store) => store.get(attemptId) as IDBRequest<AttemptRecord | undefined>).then(
    (record) => record ?? null
  );
}

export function writeAttempt(record: AttemptRecord): Promise<void> {
  return run('readwrite', (store) => store.put(record) as IDBRequest<IDBValidKey>).then(() => undefined);
}

export function deleteAttempt(attemptId: string): Promise<void> {
  return run('readwrite', (store) => store.delete(attemptId) as IDBRequest<undefined>).then(
    () => undefined
  );
}

export function listAttempts(): Promise<AttemptRecord[]> {
  return run('readonly', (store) => store.getAll() as IDBRequest<AttemptRecord[]>);
}
