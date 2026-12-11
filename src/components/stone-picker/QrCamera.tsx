"use client";

// Камера для «Сканировать QR» внутри выбора камня. Тот же разбор кадра, что у
// QR-листа верхней панели: BarcodeDetector, где он есть, иначе jsQR
// (src/lib/qr-scan.ts). Монтируется только пока открыта — размонтировали,
// камера погасла. Найденный текст отдаёт наверх; что с ним делать, решает выбор.
import { useEffect, useRef, useState } from "react";
import { decodeVideoFrame, loadJsQr } from "@/lib/qr-scan";

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

export default function QrCamera({
  onText,
  noCameraLabel,
}: {
  /** true — код принят, камеру можно гасить; false — продолжаем искать. */
  onText: (raw: string) => boolean;
  noCameraLabel: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const onTextRef = useRef(onText);
  useEffect(() => {
    onTextRef.current = onText;
  });

  useEffect(() => {
    let alive = true;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    const stop = () => {
      stream?.getTracks().forEach((tr) => tr.stop());
      stream = null;
      if (timer !== undefined) window.clearTimeout(timer);
    };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setFailed(true);
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
      } catch {
        if (alive) setFailed(true);
        return;
      }
      const video = videoRef.current;
      if (!alive || !video) {
        stop();
        return;
      }
      video.srcObject = stream;
      void video.play().catch(() => undefined);
      const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector ?? null;
      let detector: Detector | null = null;
      try {
        detector = Ctor ? new Ctor({ formats: ["qr_code"] }) : null;
      } catch {
        detector = null;
      }
      const canvas = document.createElement("canvas");
      const tick = async () => {
        if (!alive || !stream) return;
        try {
          if (detector) {
            for (const f of await detector.detect(video)) {
              if (onTextRef.current(f.rawValue)) return stop();
            }
          } else {
            const jsQr = await loadJsQr();
            if (!alive) return;
            const text = decodeVideoFrame(jsQr, video, canvas);
            if (text && onTextRef.current(text)) return stop();
          }
        } catch {
          // кадр не готов — следующий
        }
        if (alive) timer = window.setTimeout(tick, 250);
      };
      void tick();
    })();
    return () => {
      alive = false;
      stop();
    };
  }, []);

  if (failed) {
    return (
      <p role="alert" className="px-1 text-[15px] text-carnelian">
        {noCameraLabel}
      </p>
    );
  }
  return (
    <video
      ref={videoRef}
      muted
      playsInline
      className="aspect-[4/3] w-full rounded-2xl bg-black object-cover md:aspect-video"
    />
  );
}
