import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';

interface QRDisplayProps {
  value: string;
  size?: number;
  label?: string;
}

export const QRDisplay: React.FC<QRDisplayProps> = ({ value, size = 220, label }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const canvas = canvasRef.current;
    if (!canvas || !value) return;

    QRCode.toCanvas(
      canvas,
      value,
      {
        width: size,
        margin: 2,
        errorCorrectionLevel: 'L',
        color: {
          dark: '#09090b',
          light: '#ffffff',
        },
      },
      (err) => {
        if (!active) return;
        if (err) {
          setError('Code too long for QR density — use Copy Pairing Code below.');
        } else {
          setError(null);
        }
      },
    );

    return () => {
      active = false;
    };
  }, [value, size]);

  if (error) {
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 p-4 text-center text-xs text-zinc-600 dark:text-zinc-300">
        {error}
      </div>
    );
  }

  return (
    <div className="inline-flex flex-col items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white p-3">
      <canvas ref={canvasRef} aria-label={label || 'Pairing QR code'} className="block rounded" />
    </div>
  );
};
