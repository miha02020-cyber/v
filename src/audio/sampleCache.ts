// Lightweight LRU AudioBuffer cache + IndexedDB persistent disk cache
// Designed for weak laptops: avoids redundant network fetches and limits RAM footprint

const DB_NAME = 'lmms-web-sound-cache';
const STORE_NAME = 'audio_blobs';
const DB_VERSION = 1;

class SampleCacheManager {
  private decodedMap = new Map<string, AudioBuffer>();
  private inFlight = new Map<string, Promise<AudioBuffer | null>>();
  private failedUrls = new Map<string, number>();
  private maxBuffers = 96;
  private listeners = new Set<() => void>();
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  setMaxBuffers(limit: number) {
    this.maxBuffers = Math.max(48, limit);
    this.evictIfNeeded();
  }

  private evictIfNeeded() {
    while (this.decodedMap.size > this.maxBuffers) {
      const oldestKey = this.decodedMap.keys().next().value;
      if (oldestKey) {
        this.decodedMap.delete(oldestKey);
      } else {
        break;
      }
    }
  }

  private openDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return this.dbPromise;
  }

  private async readFromIdb(url: string): Promise<ArrayBuffer | null> {
    const db = await this.openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(url);
        req.onsuccess = () => {
          const val = req.result;
          resolve(val instanceof ArrayBuffer ? val : null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async writeToIdb(url: string, buffer: ArrayBuffer): Promise<void> {
    const db = await this.openDb();
    if (!db) return;
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(buffer, url);
    } catch {
      // Ignore quota errors silently on low-storage laptops
    }
  }

  hasCached(url: string): boolean {
    return this.decodedMap.has(url);
  }

  isLoading(url: string): boolean {
    return this.inFlight.has(url);
  }

  getCachedSync(url: string): AudioBuffer | null {
    const buf = this.decodedMap.get(url);
    if (buf) {
      // Refresh LRU position
      this.decodedMap.delete(url);
      this.decodedMap.set(url, buf);
      return buf;
    }
    return null;
  }

  registerLocalBuffer(url: string, audioBuffer: AudioBuffer, rawBytes?: ArrayBuffer) {
    this.decodedMap.set(url, audioBuffer);
    this.evictIfNeeded();
    if (rawBytes) {
      void this.writeToIdb(url, rawBytes.slice(0));
    }
    this.notify();
  }

  async getOrLoad(url: string, ctx: BaseAudioContext): Promise<AudioBuffer | null> {
    if (!url) return null;
    const syncHit = this.getCachedSync(url);
    if (syncHit) return syncHit;

    const lastFail = this.failedUrls.get(url);
    if (lastFail && Date.now() - lastFail < 12000) return null;

    const existingPromise = this.inFlight.get(url);
    if (existingPromise) return existingPromise;

    const promise = (async () => {
      try {
        // 1. Check IndexedDB persistent cache
        let rawBytes = await this.readFromIdb(url);

        // 2. Download from Internet (or proxy fallback for non-CORS custom URLs)
        if (!rawBytes) {
          let resp: Response;
          try {
            resp = await fetch(url, { mode: 'cors' });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          } catch {
            // Fallback via local Express safe audio proxy if external host blocks CORS
            resp = await fetch(`/api/proxy-audio?url=${encodeURIComponent(url)}`);
            if (!resp.ok) throw new Error(`Proxy HTTP ${resp.status}`);
          }
          rawBytes = await resp.arrayBuffer();
          // Store copy in IndexedDB before decodeAudioData detaches buffer
          void this.writeToIdb(url, rawBytes.slice(0));
        }

        const decoded = await ctx.decodeAudioData(rawBytes.slice(0));
        this.failedUrls.delete(url);
        this.decodedMap.set(url, decoded);
        this.evictIfNeeded();
        return decoded;
      } catch {
        this.failedUrls.set(url, Date.now());
        return null;
      } finally {
        this.inFlight.delete(url);
        this.notify();
      }
    })();

    this.inFlight.set(url, promise);
    this.notify();
    return promise;
  }

  getStats(): { count: number; approxMb: number } {
    let bytes = 0;
    this.decodedMap.forEach((buf) => {
      bytes += buf.length * buf.numberOfChannels * 4;
    });
    return {
      count: this.decodedMap.size,
      approxMb: Math.round((bytes / (1024 * 1024)) * 10) / 10,
    };
  }

  async clearAll(): Promise<void> {
    this.decodedMap.clear();
    this.failedUrls.clear();
    const db = await this.openDb();
    if (db) {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
      } catch {
        // ignore
      }
    }
    this.notify();
  }
}

export const sampleCache = new SampleCacheManager();
