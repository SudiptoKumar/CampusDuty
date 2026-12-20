// Campus Duty service worker (Stage 1.2 G07).
// Explicit legacy private-cache deletion on activate: caches created by
// the old vibe-coded runtime caching must not survive the upgrade, on
// any device, even if the user never logs out.
// Private data is never cached: /api/* and Supabase are network-only.
interface ExtendableEvent { waitUntil(promise: Promise<unknown>): void }
interface FetchEvent { request: Request; respondWith(response: Promise<Response>): void }
interface SwScope {
  __WB_MANIFEST: Array<{ url: string; revision?: string | null }>;
  location: Location;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(type: "install" | "activate", listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: "fetch", listener: (event: FetchEvent) => void): void;
}
declare const self: SwScope;

const LEGACY_PRIVATE_CACHES = [
  "study-data-cache",
  "supabase-cache",
  "storage-cache",
] as const;

const PRECACHE = "campus-duty-precache-v1";
const manifest = self.__WB_MANIFEST ?? [];
const precacheUrls = manifest.map((entry) =>
  entry.url.startsWith("/") ? entry.url : `/${entry.url}`,
);

self.addEventListener("install", (event: ExtendableEvent) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PRECACHE);
      await cache.addAll([...new Set(["/", "/index.html", ...precacheUrls])]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event: ExtendableEvent) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter(
            (name) =>
              (LEGACY_PRIVATE_CACHES as readonly string[]).includes(name) ||
              name.includes("supabase") ||
              name.includes("study-data") ||
              name.includes("storage-cache") ||
              (name.startsWith("campus-duty-precache-") && name !== PRECACHE) ||
              name.startsWith("workbox-precache"),
          )
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event: FetchEvent) => {
  const url = new URL(event.request.url);
  const isPrivate =
    url.pathname.startsWith("/api/") || url.hostname.endsWith(".supabase.co");
  if (isPrivate || event.request.method !== "GET") return; // network only

  if (event.request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          return await fetch(event.request);
        } catch {
          const cache = await caches.open(PRECACHE);
          return (
            (await cache.match("/index.html")) ??
            new Response("Offline", { status: 503 })
          );
        }
      })(),
    );
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(PRECACHE);
        const cached = await cache.match(event.request, { ignoreSearch: true });
        if (cached) return cached;
        const response = await fetch(event.request);
        if (response.ok) void cache.put(event.request, response.clone());
        return response;
      })(),
    );
  }
});

export {};
