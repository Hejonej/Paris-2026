// 웹 테스트 버전: 이 브라우저에 저장한 사진을 /local-files/ 주소로 돌려줌. 다른 요청은 건드리지 않음.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (new URL(e.request.url).pathname.startsWith("/local-files/"))
    e.respondWith(caches.open("afield-files").then((c) => c.match(e.request.url)).then((r) => r || new Response("", { status: 404 })));
});
