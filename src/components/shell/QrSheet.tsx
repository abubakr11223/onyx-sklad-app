"use client";

// QR из верхней панели (кладовщик, зав. складом, менеджер, владелец): открыть
// карточку камня по коду с этикетки. Код вводится руками («ONX-7K3QD»,
// «7k3qd», целая ссылка …/k/ONX-…) или сканируется камерой: BarcodeDetector,
// где он есть (Android Chrome), иначе — jsQR по кадрам видео (G2: Safari на
// iPhone, WebView приложения; src/lib/qr-scan.ts). Переход — на ту же
// карточку /k/<КОД>, что открывает телефон по QR. Ничего не пишет в базу.

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import { errorClass, hintClass, inputClass, labelClass } from "@/components/ui/Field";
import { normalizeStoneCode } from "@/lib/stone-code";
import { useLocale } from "@/lib/i18n/client";
import { decodeVideoFrame, loadJsQr } from "@/lib/qr-scan";
import hubsDict from "@/i18n/hubs";

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

function detectorCtor(): DetectorCtor | null {
  if (typeof window === "undefined") return null;
  const c = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  return c ?? null;
}

export default function QrSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = hubsDict[useLocale()];
  const router = useRouter();
  const inputId = useId();
  const [code, setCode] = useState("");
  const [error, setError] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  function go(raw: string): boolean {
    const c = normalizeStoneCode(raw);
    if (!c) return false;
    stopCamera();
    onClose();
    router.push(`/k/${c}`);
    return true;
  }

  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });

  function stopCamera() {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setScanning(false);
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(true);
      return;
    }
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      setCameraError(false);
      setScanning(true);
    } catch {
      stopCamera();
      setCameraError(true);
    }
  }

  // Камера включена — показать видео и искать QR в кадре (4 раза в секунду):
  // BarcodeDetector, где он есть; иначе jsQR по кадру в canvas (iPhone Safari).
  useEffect(() => {
    const Ctor = detectorCtor();
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!scanning || !video || !stream) return;
    let alive = true;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
    let detector: Detector | null = null;
    try {
      detector = Ctor ? new Ctor({ formats: ["qr_code"] }) : null;
    } catch {
      detector = null; // формат qr_code не поддержан — разбираем сами
    }
    const canvas = document.createElement("canvas");
    const tick = async () => {
      if (!alive || !streamRef.current) return;
      try {
        if (detector) {
          const found = await detector.detect(video);
          for (const f of found) if (goRef.current(f.rawValue)) return;
        } else {
          const jsQr = await loadJsQr();
          if (!alive) return;
          const text = decodeVideoFrame(jsQr, video, canvas);
          if (text && goRef.current(text)) return;
        }
      } catch {
        // кадр не готов — следующий
      }
      if (alive) window.setTimeout(tick, 250);
    };
    void tick();
    return () => {
      alive = false;
    };
  }, [scanning]);

  // Закрыли лист — камеру выключить.
  useEffect(() => {
    if (open) return;
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={() => {
        stopCamera();
        setError(false);
        onClose();
      }}
      title={t.qrTitle}
      labelledById="onyx-qr-title"
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError(!go(code));
        }}
      >
        <label htmlFor={inputId} className={labelClass}>
          {t.qrCodeLabel}
        </label>
        <input
          id={inputId}
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setError(false);
          }}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder={t.qrCodeHint}
          aria-invalid={error || undefined}
          aria-describedby={error ? `${inputId}-err` : undefined}
          className={`${inputClass} font-mono uppercase`}
        />
        {error && (
          <p id={`${inputId}-err`} className={errorClass}>
            {t.qrBadCode}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full">
          {t.qrGo}
        </Button>
      </form>

      <div className="mt-4 flex flex-col gap-2">
        {scanning ? (
          <>
            <p className={hintClass}>{t.qrCameraHint}</p>
            <video
              ref={videoRef}
              muted
              playsInline
              className="aspect-square w-full rounded-2xl bg-black object-cover"
            />
            <Button variant="secondary" size="lg" className="w-full" onClick={stopCamera}>
              {t.qrCameraStop}
            </Button>
          </>
        ) : (
          <Button variant="secondary" size="lg" className="w-full" onClick={() => void startCamera()}>
            {t.qrCamera}
          </Button>
        )}
        {cameraError && <p className={hintClass}>{t.qrCameraNo}</p>}
      </div>
    </Modal>
  );
}
