// 统一指针坐标换算（兼容抖音小游戏适配层 canvasX/Y 与标准浏览器 clientX/Y）

export function pointerToCanvasUV(event, canvas) {
  if (!event || !canvas) return null;
  if (Number.isFinite(event.canvasX) && Number.isFinite(event.canvasY)) {
    if (!canvas.width || !canvas.height) return null;
    return {
      x: event.canvasX / canvas.width,
      y: event.canvasY / canvas.height,
    };
  }
  const src =
    (event.changedTouches && event.changedTouches[0]) ||
    (event.touches && event.touches[0]) ||
    event;
  if (!Number.isFinite(src.clientX) || !Number.isFinite(src.clientY)) return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return {
    x: (src.clientX - rect.left) / rect.width,
    y: (src.clientY - rect.top) / rect.height,
  };
}
