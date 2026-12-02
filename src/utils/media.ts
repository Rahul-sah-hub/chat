import type { MediaAttachment } from '../types/chat';

export const MAX_MEDIA_BYTES = 25 * 1024 * 1024; // 25 MB cap for reliable mobile RAM & IndexedDB storage

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(jpe?g|png|gif|webp|heic|heif|bmp|avif)$/i.test(file.name);
}

function isVideoFile(file: File): boolean {
  if (file.type.startsWith('video/')) return true;
  return /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(file.name);
}

export async function prepareMediaForSending(file: File): Promise<MediaAttachment> {
  if (isImageFile(file)) {
    const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
    if (isGif && file.size <= MAX_MEDIA_BYTES) {
      return {
        kind: 'image',
        fileName: file.name || 'animation.gif',
        mimeType: 'image/gif',
        size: file.size,
        blob: file,
      };
    }

    // Attempt to decode & normalize photos (converts large iPhone photos / HEIC on Safari into cross-platform JPEG)
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(objectUrl);
      const maxDim = 1600;
      const needsResize = img.naturalWidth > maxDim || img.naturalHeight > maxDim;
      const needsConvert =
        !/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 700 * 1024 || needsResize;

      if (!needsConvert) {
        return {
          kind: 'image',
          fileName: file.name || 'photo.jpg',
          mimeType: file.type || 'image/jpeg',
          size: file.size,
          blob: file,
          width: img.naturalWidth,
          height: img.naturalHeight,
        };
      }

      const scale = needsResize
        ? Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight)
        : 1;
      const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
      const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const compressed = await canvasToBlob(canvas, 'image/jpeg', 0.85);
        if (compressed && compressed.size <= MAX_MEDIA_BYTES) {
          const baseName = (file.name || 'photo').replace(/\.[^.]+$/, '');
          return {
            kind: 'image',
            fileName: `${baseName}.jpg`,
            mimeType: 'image/jpeg',
            size: compressed.size,
            blob: compressed,
            width: targetW,
            height: targetH,
          };
        }
      }
    } catch {
      // Fallback to original file if browser cannot decode into canvas (e.g. raw HEIC on Chrome)
    } finally {
      URL.revokeObjectURL(objectUrl);
    }

    if (file.size > MAX_MEDIA_BYTES) {
      throw new Error(`Photo exceeds the ${formatBytes(MAX_MEDIA_BYTES)} offline transfer limit.`);
    }

    return {
      kind: 'image',
      fileName: file.name || 'photo',
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      blob: file,
    };
  }

  if (isVideoFile(file)) {
    if (file.size > MAX_MEDIA_BYTES) {
      throw new Error(
        `Video is ${formatBytes(file.size)}. Please choose a clip under ${formatBytes(MAX_MEDIA_BYTES)} for offline peer transfer.`,
      );
    }

    // Normalize iOS QuickTime mime type hint or preserve mp4/webm
    const mimeType =
      file.type ||
      (/\.mov$/i.test(file.name)
        ? 'video/quicktime'
        : /\.webm$/i.test(file.name)
        ? 'video/webm'
        : 'video/mp4');

    return {
      kind: 'video',
      fileName: file.name || 'video.mp4',
      mimeType,
      size: file.size,
      blob: file,
    };
  }

  throw new Error('Please choose a photo or video file.');
}
