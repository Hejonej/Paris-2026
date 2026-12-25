// 웹 테스트 버전의 영상 장면 꺼내기 (웹에서만 expo-video-thumbnails 대신 씀).
export async function getThumbnailAsync(uri: string, { time = 0, quality = 0.8 } = {}) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const wait = (event: string, act: () => void) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("영상을 읽지 못했어요.")), 10000);
      video.addEventListener(event, () => { clearTimeout(timer); resolve(); }, { once: true });
      video.addEventListener("error", () => { clearTimeout(timer); reject(Error("영상을 읽지 못했어요.")); }, { once: true });
      act();
    });
  try {
    await wait("loadeddata", () => { video.src = uri; video.load(); });
    await wait("seeked", () => { video.currentTime = Math.max(0.01, time / 1000); });
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")!.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (!blob) throw Error("영상을 읽지 못했어요.");
    return { uri: URL.createObjectURL(blob), width: canvas.width, height: canvas.height };
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}
