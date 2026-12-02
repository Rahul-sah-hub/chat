import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CameraOff } from 'lucide-react';

interface QRScannerProps {
  onScan: (value: string) => void;
  onCancel: () => void;
}

export const QRScanner: React.FC<QRScannerProps> = ({ onScan, onCancel }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let rafId = 0;
    let stopped = false;

    async function startCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Camera access requires HTTPS or localhost. Paste the Pairing Code below instead.');
        setStarting(false);
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setStarting(false);

        const scanFrame = () => {
          if (stopped) return;
          const canvas = canvasRef.current;
          if (video.readyState === video.HAVE_ENOUGH_DATA && canvas) {
            const width = video.videoWidth;
            const height = video.videoHeight;
            if (width > 0 && height > 0) {
              canvas.width = width;
              canvas.height = height;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, width, height);
                const imageData = ctx.getImageData(0, 0, width, height);
                const code = jsQR(imageData.data, width, height, {
                  inversionAttempts: 'dontInvert',
                });
                if (code && code.data && code.data.startsWith('NC1:')) {
                  stopped = true;
                  onScan(code.data);
                  return;
                }
              }
            }
          }
          rafId = window.requestAnimationFrame(scanFrame);
        };

        rafId = window.requestAnimationFrame(scanFrame);
      } catch {
        setError('Camera permission was denied or unavailable. Paste the Pairing Code below instead.');
        setStarting(false);
      }
    }

    startCamera();

    return () => {
      stopped = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [onScan]);

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-950 aspect-video flex items-center justify-center">
        {error ? (
          <div className="flex flex-col items-center gap-2 p-4 text-center text-xs text-zinc-300">
            <CameraOff className="h-6 w-6 text-zinc-400" />
            <p className="max-w-xs">{error}</p>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full w-full object-cover"
            />
            {starting && (
              <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/70 text-xs text-zinc-200 gap-2">
                <Camera className="h-4 w-4" />
                Starting camera...
              </div>
            )}
            <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-teal-400/70" />
          </>
        )}
        <canvas ref={canvasRef} className="hidden" />
      </div>

      <button
        type="button"
        onClick={onCancel}
        className="w-full min-h-[40px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
      >
        Stop Camera
      </button>
    </div>
  );
};
