import { FIELD_LIMITS } from '../types/atlas';

export interface CompressedPhoto {
  dataUrl: string;
  contentType: string;
  sizeBytes: number;
  width: number;
  height: number;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const base64Index = dataUrl.indexOf(',');
  if (base64Index === -1) return dataUrl.length;
  const base64 = dataUrl.slice(base64Index + 1);
  return Math.floor((base64.length * 3) / 4);
}

export function compressImageFile(file: File): Promise<CompressedPhoto> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file (JPEG, PNG, or WebP).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode image data.'));
      img.onload = () => {
        const maxEdge = 960;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (width > maxEdge || height > maxEdge) {
          const scale = maxEdge / Math.max(width, height);
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable for image compression.'));
          return;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.78;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);

        // Iteratively step down quality/dimensions until within Firestore photo doc limit
        let attempts = 0;
        while (dataUrl.length > FIELD_LIMITS.MAX_PHOTO_DATA_URL_LENGTH && attempts < 6) {
          attempts += 1;
          if (quality > 0.45) {
            quality -= 0.12;
          } else {
            width = Math.max(320, Math.round(width * 0.78));
            height = Math.max(240, Math.round(height * 0.78));
            canvas.width = width;
            canvas.height = height;
            ctx.drawImage(img, 0, 0, width, height);
            quality = 0.68;
          }
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        if (dataUrl.length > FIELD_LIMITS.MAX_PHOTO_DATA_URL_LENGTH) {
          reject(new Error('This image could not be compressed below 250 KB. Please choose a smaller photo.'));
          return;
        }

        resolve({
          dataUrl,
          contentType: 'image/jpeg',
          sizeBytes: estimateDataUrlBytes(dataUrl),
          width,
          height,
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function urlToCompressedDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const file = new File([blob], 'sample.jpg', { type: blob.type || 'image/jpeg' });
    const compressed = await compressImageFile(file);
    return compressed.dataUrl;
  } catch {
    return null;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
