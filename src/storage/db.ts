import type { ChatMessage, Conversation, DeliveryStatus, UserProfile } from '../types/chat';

const DB_NAME = 'nearchat-offline-db';
const DB_VERSION = 1;

const STORE_PROFILE = 'profile';
const STORE_CONVERSATIONS = 'conversations';
const STORE_MESSAGES = 'messages';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROFILE)) {
        db.createObjectStore(STORE_PROFILE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CONVERSATIONS)) {
        const convStore = db.createObjectStore(STORE_CONVERSATIONS, { keyPath: 'id' });
        convStore.createIndex('lastMessageAt', 'lastMessageAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
        const msgStore = db.createObjectStore(STORE_MESSAGES, { keyPath: 'id' });
        msgStore.createIndex('conversationId', 'conversationId', { unique: false });
        msgStore.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return dbPromise;
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getProfile(): Promise<UserProfile | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_PROFILE, 'readonly');
  const store = tx.objectStore(STORE_PROFILE);
  const result = await reqToPromise(store.get('local-user'));
  return (result as UserProfile | undefined) ?? null;
}

export async function saveProfile(profile: UserProfile): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_PROFILE, 'readwrite');
  tx.objectStore(STORE_PROFILE).put(profile);
  await txDone(tx);
}

export async function getConversations(): Promise<Conversation[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_CONVERSATIONS, 'readonly');
  const items = (await reqToPromise(tx.objectStore(STORE_CONVERSATIONS).getAll())) as Conversation[];
  return items.sort((a, b) => b.lastMessageAt - a.lastMessageAt);
}

export async function getConversation(id: string): Promise<Conversation | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_CONVERSATIONS, 'readonly');
  const item = await reqToPromise(tx.objectStore(STORE_CONVERSATIONS).get(id));
  return (item as Conversation | undefined) ?? null;
}

export async function saveConversation(conversation: Conversation): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_CONVERSATIONS, 'readwrite');
  tx.objectStore(STORE_CONVERSATIONS).put(conversation);
  await txDone(tx);
}

export async function deleteConversation(conversationId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_CONVERSATIONS, STORE_MESSAGES], 'readwrite');
  tx.objectStore(STORE_CONVERSATIONS).delete(conversationId);

  const msgStore = tx.objectStore(STORE_MESSAGES);
  const index = msgStore.index('conversationId');
  const keys = await reqToPromise(index.getAllKeys(conversationId));
  for (const key of keys) {
    msgStore.delete(key);
  }
  await txDone(tx);
}

export async function getMessages(conversationId: string): Promise<ChatMessage[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_MESSAGES, 'readonly');
  const index = tx.objectStore(STORE_MESSAGES).index('conversationId');
  const items = (await reqToPromise(index.getAll(conversationId))) as ChatMessage[];
  return items.sort((a, b) => a.timestamp - b.timestamp);
}

export async function saveMessage(message: ChatMessage): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_MESSAGES, 'readwrite');
  tx.objectStore(STORE_MESSAGES).put(message);
  await txDone(tx);
}

export async function updateMessageStatus(
  messageId: string,
  status: DeliveryStatus,
  encrypted?: boolean,
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_MESSAGES, 'readwrite');
  const store = tx.objectStore(STORE_MESSAGES);
  const existing = (await reqToPromise(store.get(messageId))) as ChatMessage | undefined;
  if (existing) {
    if (!(existing.status === 'delivered' && status === 'sent')) {
      existing.status = status;
    }
    if (typeof encrypted === 'boolean') {
      existing.encrypted = encrypted;
    }
    store.put(existing);
  }
  await txDone(tx);
}

export async function getQueuedMessages(): Promise<ChatMessage[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_MESSAGES, 'readonly');
  const all = (await reqToPromise(tx.objectStore(STORE_MESSAGES).getAll())) as ChatMessage[];
  return all
    .filter((m) => m.isOwn && (m.status === 'queued' || m.status === 'failed'))
    .sort((a, b) => a.timestamp - b.timestamp);
}

export async function deleteMessage(messageId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_MESSAGES, 'readwrite');
  tx.objectStore(STORE_MESSAGES).delete(messageId);
  await txDone(tx);
}

export async function clearAllLocalData(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_PROFILE, STORE_CONVERSATIONS, STORE_MESSAGES], 'readwrite');
  tx.objectStore(STORE_PROFILE).clear();
  tx.objectStore(STORE_CONVERSATIONS).clear();
  tx.objectStore(STORE_MESSAGES).clear();
  await txDone(tx);
}
