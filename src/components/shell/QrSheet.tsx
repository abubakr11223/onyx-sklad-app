"use client";

// QR из верхней панели (кладовщик, зав. складом, менеджер, владелец): открыть
// карточку камня по коду с этикетки. Код вводится руками («ONX-7K3QD»,
// «7k3qd», целая ссылка …/k/ONX-…) или сканируется камерой: BarcodeDetector,
// где он есть (Android Chrome), иначе — jsQR по кадрам видео (G2: Safari на
// iPhone, WebView приложения; src/lib/qr-scan.ts). Переход — на ту же
// карточку /k/<КОД>, что открывает телефон по QR. Ничего не пишет в базу.
// Лист открывается сразу с камерой (просьба склада: «нажал QR — камера»);
// ручной ввод кода — ниже, на случай если камера не дала доступ.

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
  // Содержимое монтируется только пока лист открыт: открыли — камера
  // включается сразу, закрыли (любым способом) — размонтировалось и погасло.
  return (
    <Modal open={open} onClose={onClose} title={t.qrTitle} labelledById="onyx-qr-title">
      {open && <QrBody onClose={onClose} />}
    </Modal>
  );
}

function QrBody({ onClose }: { onClose: () => void }) {
  const t = hubsDict[useLocale()];
  const router = useRouter();
  const inputId = useId();
  const [code, setCode] = useState("");
  const [error, setError] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const aliveRef = useRef(true);
  const startingRef = useRef(false);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setStream(null);
  }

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

  async function startCamera() {
    if (streamRef.current || startingRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(true);
      return;
    }
    startingRef.current = true;
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      // Лист закрыли, пока ждали разрешения, — поток уже не нужен.
      if (!aliveRef.current) {
        s.getTracks().forEach((tr) => tr.stop());
        return;
      }
      streamRef.current = s;
      setCameraError(false);
      setStream(s);
    } catch {
      if (aliveRef.current) setCameraError(true);
    } finally {
      startingRef.current = false;
    }
  }

  // Открыли лист — сразу камера; закрыли — выключить.
  const startRef = useRef(startCamera);
  useEffect(() => {
    startRef.current = startCamera;
  });
  useEffect(() => {
    aliveRef.current = true;
    void startRef.current();
    return () => {
      aliveRef.current = false;
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    };
  }, []);

  // Камера включена — показать видео и искать QR в кадре (4 раза в секунду):
  // BarcodeDetector, где он есть; иначе jsQR по кадру в canvas (iPhone Safari).
  useEffect(() => {
    const Ctor = detectorCtor();
    const video = videoRef.current;
    if (!stream || !video) return;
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
  }, [stream]);

  return (
    <>
      <div className="flex flex-col gap-2">
        {stream ? (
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
          <Button size="lg" className="w-full" onClick={() => void startCamera()}>
            {t.qrCamera}
          </Button>
        )}
        {cameraError && <p className={hintClass}>{t.qrCameraNo}</p>}
      </div>
      <form
        className="mt-5 flex flex-col gap-3"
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
        <Button type="submit" variant="secondary" size="lg" className="w-full">
          {t.qrGo}
        </Button>
      </form>
    </>
  );
}
