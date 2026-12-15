export type OverlayPosition = 'top' | 'center' | 'bottom';

export interface TextOverlayStyle {
  position: OverlayPosition;
  fontSizeScale: number; // e.g. 0.8 to 1.8 (multiplier on base font size)
  textColor: string;
  backgroundColor: string;
  showBackground: boolean;
}

export const DEFAULT_TEXT_OVERLAY_STYLE: TextOverlayStyle = {
  position: 'bottom',
  fontSizeScale: 1,
  textColor: '#ffffff',
  backgroundColor: 'rgba(0, 0, 0, 0.62)',
  showBackground: true,
};

export function drawTextOverlayOnCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  canvasWidth: number,
  canvasHeight: number,
  opacity: number,
  style: TextOverlayStyle = DEFAULT_TEXT_OVERLAY_STYLE
): void {
  const trimmed = text.trim();
  if (!trimmed) return;

  const baseFontSize = Math.max(18, Math.round(canvasHeight * 0.042));
  const fontSize = Math.max(14, Math.round(baseFontSize * style.fontSizeScale));
  const barHeight = Math.max(40, Math.round(fontSize * 1.75));
  const marginX = Math.round(canvasWidth * 0.04);
  const marginY = Math.round(canvasHeight * 0.04);

  let boxY = canvasHeight - barHeight - marginY;
  if (style.position === 'top') {
    boxY = marginY;
  } else if (style.position === 'center') {
    boxY = Math.round((canvasHeight - barHeight) / 2);
  }

  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, opacity));

  if (style.showBackground) {
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(marginX, boxY, canvasWidth - marginX * 2, barHeight);
  }

  ctx.fillStyle = style.textColor;
  ctx.font = `bold ${fontSize}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(trimmed, canvasWidth / 2, boxY + barHeight / 2, canvasWidth - marginX * 3);

  ctx.restore();
}