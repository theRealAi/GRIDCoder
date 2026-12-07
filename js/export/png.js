// PNG export: SVG string -> <img> -> <canvas> -> blob.
const MAX_SIDE = 16384;

export async function svgToPngBlob({ svg, width, height }, { scale = 2 } = {}) {
  let s = scale;
  if (width * s > MAX_SIDE || height * s > MAX_SIDE) s = Math.min(MAX_SIDE / width, MAX_SIDE / height);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * s));
  canvas.height = Math.max(1, Math.round(height * s));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  return { blob, scale: s };
}
