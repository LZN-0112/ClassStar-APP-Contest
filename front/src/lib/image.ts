/**
 * 图片压缩：上传前在浏览器里缩放并转成 JPEG，
 * 头像按中心裁成方形，背景图等比缩放到最大宽高，避免大图上传导致的卡顿。
 */
interface CompressOptions {
  maxWidth: number;
  maxHeight: number;
  quality?: number;
  square?: boolean;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('图片解析失败，请换一张试试'));
    };
    image.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('图片处理失败，请换一张试试'));
      },
      'image/jpeg',
      quality,
    );
  });
}

export async function compressImage(
  file: File,
  { maxWidth, maxHeight, quality = 0.82, square = false }: CompressOptions,
): Promise<Blob> {
  const image = await loadImage(file);
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (!sourceWidth || !sourceHeight) {
    throw new Error('图片解析失败，请换一张试试');
  }

  const squareSize = square ? Math.min(sourceWidth, sourceHeight) : 0;
  const scale = Math.min(maxWidth / sourceWidth, maxHeight / sourceHeight, 1);

  const targetWidth = square ? Math.min(squareSize, maxWidth) : Math.max(1, Math.round(sourceWidth * scale));
  const targetHeight = square ? targetWidth : Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('图片处理失败，请换一张试试');
  }

  // JPEG 不支持透明背景，先铺白底
  context.fillStyle = '#FFFFFF';
  context.fillRect(0, 0, targetWidth, targetHeight);

  if (square) {
    const offsetX = Math.round((sourceWidth - squareSize) / 2);
    const offsetY = Math.round((sourceHeight - squareSize) / 2);
    context.drawImage(image, offsetX, offsetY, squareSize, squareSize, 0, 0, targetWidth, targetHeight);
  } else {
    context.drawImage(image, 0, 0, sourceWidth, sourceHeight, 0, 0, targetWidth, targetHeight);
  }

  return canvasToBlob(canvas, quality);
}