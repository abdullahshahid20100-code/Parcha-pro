const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB raw input limit
const MAX_DIMENSION = 240;
const MAX_DATA_URL_LENGTH = 115000; // safely below 120,000 rule limit

/**
 * Validates and compresses a school logo image client-side into a crisp raster
 * PNG/WebP data URL suitable for A4 print headers and Firestore persistence.
 * Rejects SVGs and untrusted formats to prevent script injection.
 */
export async function compressLogoFile(file: File): Promise<string> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Please upload a PNG, JPG, or WebP logo image.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Image file must be smaller than 2 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas image processing is not supported in this browser.');

    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Prefer WebP for crisp transparency + tiny payload; fall back to PNG / JPEG
    let dataUrl = canvas.toDataURL('image/webp', 0.85);
    if (!dataUrl.startsWith('data:image/webp;base64,') || dataUrl.length > MAX_DATA_URL_LENGTH) {
      dataUrl = canvas.toDataURL('image/png');
    }
    if (dataUrl.length > MAX_DATA_URL_LENGTH) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    }
    if (dataUrl.length > MAX_DATA_URL_LENGTH) {
      throw new Error('Logo image is still too large after compression. Please choose a simpler logo.');
    }

    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function isValidLogoSrc(src?: string): boolean {
  if (!src) return false;
  return (
    src.startsWith('https://') ||
    src.startsWith('data:image/png;base64,') ||
    src.startsWith('data:image/jpeg;base64,') ||
    src.startsWith('data:image/webp;base64,')
  );
}

/**
 * Resizes an uploaded question-page photo to a crisp OCR-friendly JPEG
 * (max 1600px on the longest edge) so Urdu Nastaliq & English text stay sharp
 * while uploading fast to the server extractor.
 */
export async function compressOcrPhoto(
  file: File
): Promise<{ base64: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; previewUrl: string }> {
  const MAX_RAW = 15 * 1024 * 1024;
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a JPG, PNG, or WebP photo.');
  }
  if (file.size > MAX_RAW) {
    throw new Error('Photo must be smaller than 15 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not open the selected image.'));
      el.src = objectUrl;
    });

    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing is not supported in this browser.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const previewUrl = canvas.toDataURL('image/jpeg', 0.86);
    const base64 = previewUrl.replace(/^data:image\/jpeg;base64,/, '');
    return { base64, mimeType: 'image/jpeg', previewUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

