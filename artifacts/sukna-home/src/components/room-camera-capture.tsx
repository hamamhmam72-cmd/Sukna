import { useCallback, useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from "react";
import { Camera, ImagePlus, RotateCcw, Trash2 } from "lucide-react";
import type { DimensionsCm } from "@/components/dimension-tools";
import { prepareRoomPhoto, roomCameraErrorMessage } from "@/lib/room-photo";

type Props = {
  dimensions: DimensionsCm;
  itemName: string;
  file: File | null;
  thumbnailDataUrl: string | null;
  hasSavedPhoto?: boolean;
  onImageChange: (file: File | null, thumbnailDataUrl: string | null) => void;
};

type Box = { x: number; y: number; width: number; height: number };
type PointerAction = {
  mode: "move" | "resize";
  pointerId: number;
  startX: number;
  startY: number;
  box: Box;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function RoomCameraCapture({
  dimensions,
  itemName,
  file,
  thumbnailDataUrl,
  hasSavedPhoto = false,
  onImageChange,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pointerAction = useRef<PointerAction | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState("");
  const [cameraNotice, setCameraNotice] = useState("");
  const [working, setWorking] = useState(false);
  const [box, setBox] = useState<Box>({ x: 0.28, y: 0.27, width: 0.44, height: 0.46 });

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!stream || !videoRef.current) return;
    const video = videoRef.current;
    video.srcObject = stream;
    void video.play().catch(() => {
      setCameraError("تعذر عرض بث الكاميرا. أعد فتحها أو ارفع صورة من المعرض.");
    });
    return () => {
      stream.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    };
  }, [stream]);

  useEffect(() => () => {
    stream?.getTracks().forEach((track) => track.stop());
  }, [stream]);

  const stopCamera = useCallback(() => setStream(null), []);

  const startCamera = async () => {
    setCameraError("");
    setCameraNotice("");
    if (!window.isSecureContext) {
      setCameraError("تحتاج الكاميرا إلى اتصال آمن HTTPS. افتح رابط الموقع الكامل، أو ارفع صورة من المعرض أو أدخل القياسات يدوياً.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("هذا المتصفح لا يدعم الكاميرا. ارفع صورة من المعرض أو أدخل القياسات يدوياً.");
      return;
    }

    setWorking(true);
    try {
      let nextStream: MediaStream;
      try {
        nextStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
      } catch (error) {
        const name = error instanceof DOMException ? error.name : "";
        if (name !== "OverconstrainedError" && name !== "ConstraintNotSatisfiedError") throw error;
        nextStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        setCameraNotice("استخدمنا الكاميرا المتاحة على الجهاز.");
      }
      setStream(nextStream);
    } catch (error) {
      setCameraError(roomCameraErrorMessage(error));
    } finally {
      setWorking(false);
    }
  };

  const chooseGalleryPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const source = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!source) return;
    setCameraError("");
    setCameraNotice("");
    setWorking(true);
    try {
      const prepared = await prepareRoomPhoto(source);
      stopCamera();
      onImageChange(prepared.file, prepared.thumbnailDataUrl);
    } catch (error) {
      setCameraError(error instanceof Error ? error.message : "تعذر تجهيز الصورة. اختر صورة JPG أو PNG أو WebP لا تتجاوز 15 ميغابايت.");
    } finally {
      setWorking(false);
    }
  };

  const capture = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      setCameraError("انتظر حتى يظهر بث الكاميرا ثم التقط الصورة.");
      return;
    }
    const scale = Math.min(1, 1400 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      setCameraError("تعذر تجهيز لقطة الكاميرا. يمكنك رفع صورة من المعرض.");
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    setWorking(true);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => result ? resolve(result) : reject(new Error("تعذر حفظ لقطة الكاميرا.")),
          "image/webp",
          0.85,
        );
      });
      const source = new File([blob], "sukna-room-capture.webp", {
        type: blob.type || "image/jpeg",
        lastModified: Date.now(),
      });
      const prepared = await prepareRoomPhoto(source);
      onImageChange(prepared.file, prepared.thumbnailDataUrl);
      stopCamera();
      setCameraError("");
    } catch (error) {
      setCameraError(error instanceof Error ? error.message : "تعذر حفظ اللقطة. ارفع صورة من المعرض أو أدخل القياسات يدوياً.");
    } finally {
      setWorking(false);
    }
  };

  const startPointer = (mode: PointerAction["mode"], event: PointerEvent<HTMLElement>) => {
    if (!stageRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    pointerAction.current = {
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      box,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const movePointer = (event: PointerEvent<HTMLDivElement>) => {
    const action = pointerAction.current;
    const stage = stageRef.current;
    if (!action || !stage || action.pointerId !== event.pointerId) return;
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = (event.clientX - action.startX) / rect.width;
    const dy = (event.clientY - action.startY) / rect.height;
    if (action.mode === "move") {
      setBox({
        ...action.box,
        x: clamp(action.box.x + dx, 0, 1 - action.box.width),
        y: clamp(action.box.y + dy, 0, 1 - action.box.height),
      });
    } else {
      setBox({
        ...action.box,
        width: clamp(action.box.width + dx, 0.16, 1 - action.box.x),
        height: clamp(action.box.height + dy, 0.16, 1 - action.box.y),
      });
    }
  };

  const finishPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerAction.current?.pointerId === event.pointerId) pointerAction.current = null;
  };

  const moveByKeyboard = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const delta = event.shiftKey ? 0.04 : 0.015;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-delta, 0],
      ArrowRight: [delta, 0],
      ArrowUp: [0, -delta],
      ArrowDown: [0, delta],
    };
    const movement = moves[event.key];
    if (!movement) return;
    event.preventDefault();
    setBox((current) => ({
      ...current,
      x: clamp(current.x + movement[0], 0, 1 - current.width),
      y: clamp(current.y + movement[1], 0, 1 - current.height),
    }));
  };

  const imageSource = previewUrl ?? thumbnailDataUrl;
  const cameraLive = Boolean(stream);
  const imageLabel = file?.name || (thumbnailDataUrl ? "لقطة محفوظة" : hasSavedPhoto ? "الصورة الأصلية محفوظة" : "لم تُرفق صورة بعد");

  return (
    <section className="mt-8" aria-labelledby="room-camera-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="room-camera-title" className="font-semibold">تصوير المساحة <span className="font-normal text-[#80766a]">اختياري</span></h3>
          <p className="mt-1 text-xs leading-6 text-[#766b5c]">اسحب إطار الأثاث فوق الصورة وعدّل أبعاده بالمقاسات أدناه. المعاينة تقريبية وليست مسحاً هندسياً.</p>
        </div>
        <span className="text-xs text-[#80766a]">{imageLabel}</span>
      </div>

      <div
        ref={stageRef}
        className="relative mt-3 aspect-[4/3] touch-none select-none overflow-hidden rounded-2xl border border-[#cdbfa8] bg-[#26384c] text-white"
        onPointerMove={movePointer}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
      >
        {cameraLive ? (
          <video ref={videoRef} autoPlay muted playsInline aria-label="بث حي للغرفة" className="absolute inset-0 h-full w-full object-cover" />
        ) : imageSource ? (
          <img src={imageSource} alt="صورة مساحة الغرفة" className="absolute inset-0 h-full w-full object-contain bg-white" />
        ) : (
          <div className="absolute inset-0 grid place-items-center bg-gradient-to-br from-[#34485d] to-[#1e2d40] px-6 text-center">
            <div><Camera size={30} className="mx-auto mb-3 text-[#e7c18e]" /><p className="text-sm">ابدأ تصوير المساحة أو ارفع صورة</p><p className="mt-1 text-xs text-white/70">يمكنك أيضاً متابعة الإدخال اليدوي دون صورة</p></div>
          </div>
        )}
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full text-white/45" viewBox="0 0 100 75" preserveAspectRatio="none">
          <defs><pattern id="room-camera-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M 10 0 L 0 0 0 10" fill="none" stroke="currentColor" strokeWidth=".18" /></pattern></defs>
          <rect width="100" height="75" fill="url(#room-camera-grid)" />
          <path d="M50 0V75M0 37.5H100M0 0L50 37.5L100 0M0 75L50 37.5L100 75" fill="none" stroke="currentColor" strokeWidth=".22" strokeDasharray="1.2 1.4" />
        </svg>
        <div className="pointer-events-none absolute inset-x-2 top-2 flex justify-between gap-2 text-[10px] sm:text-xs">
          <span className="rounded-full bg-black/55 px-2 py-1">الطول <b dir="ltr">{dimensions.lengthCm} سم</b></span>
          <span className="rounded-full bg-black/55 px-2 py-1">الارتفاع <b dir="ltr">{dimensions.heightCm} سم</b></span>
        </div>
        <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/55 px-2 py-1 text-[10px] sm:text-xs">العرض <b dir="ltr">{dimensions.widthCm} سم</b></span>
        <div
          role="group"
          aria-label={`إطار ${itemName}؛ استخدم الأسهم لتحريكه، مع Shift للحركة الأكبر`}
          tabIndex={0}
          onKeyDown={moveByKeyboard}
          onPointerDown={(event) => startPointer("move", event)}
          className="absolute touch-none cursor-move rounded-lg border-2 border-[#e7b56b] bg-[#e7b56b]/15 outline-none focus-visible:ring-2 focus-visible:ring-white"
          style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` }}
        >
          <span className="pointer-events-none absolute -top-6 right-0 max-w-[90%] truncate rounded bg-[#203b5e]/90 px-2 py-1 text-[10px]">{itemName}</span>
          <span className="pointer-events-none absolute inset-1 border border-dashed border-white/70" />
          <button
            type="button"
            aria-label="تغيير حجم إطار الأثاث"
            onPointerDown={(event) => startPointer("resize", event)}
            onClick={(event) => event.stopPropagation()}
            className="absolute -bottom-2 -left-2 h-5 w-5 touch-none rounded-full border-2 border-white bg-[#bd8040] shadow"
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {cameraLive ? (
          <button type="button" onClick={() => void capture()} disabled={working} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[#203b5e] px-4 text-sm font-semibold text-white disabled:opacity-60">
            <Camera size={16} /> {working ? "جارٍ تجهيز اللقطة…" : "التقاط الصورة وتجميدها"}
          </button>
        ) : (
          <button type="button" onClick={() => void startCamera()} disabled={working} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[#203b5e] px-4 text-sm font-semibold text-white disabled:opacity-60">
            <Camera size={16} /> {working ? "جارٍ تجهيز الصورة…" : "فتح الكاميرا"}
          </button>
        )}
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-[#bca98e] bg-white px-4 text-sm text-[#203b5e] hover:bg-[#f5efe3]">
          <ImagePlus size={16} /> رفع صورة من المعرض
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => void chooseGalleryPhoto(event)} disabled={working} />
        </label>
        {imageSource && <button type="button" onClick={() => void startCamera()} disabled={working} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#bca98e] px-4 text-sm text-[#203b5e] disabled:opacity-60"><RotateCcw size={15} /> إعادة التصوير</button>}
        {(file || thumbnailDataUrl) && <button type="button" onClick={() => { stopCamera(); onImageChange(null, null); setCameraError(""); }} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#d3aaa0] px-4 text-sm text-[#8e362f]"><Trash2 size={15} /> إزالة الصورة</button>}
      </div>
      <p className="mt-2 text-xs leading-5 text-[#80766a]">تُضغط الصورة قبل الحفظ؛ JPG أو PNG أو WebP حتى 15 ميغابايت قبل الضغط.</p>
      {cameraNotice && <p role="status" className="mt-2 text-xs text-[#416247]">{cameraNotice}</p>}
      {cameraError && <p role="alert" className="mt-2 rounded-lg bg-[#f5e4df] p-3 text-xs leading-6 text-[#8e362f]">{cameraError}</p>}
    </section>
  );
}
