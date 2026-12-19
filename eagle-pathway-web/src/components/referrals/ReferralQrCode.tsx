'use client';

import { useMemo, useState } from 'react';
import { buildQrSvgPathData } from '@eagle-pathway/shared';
import { Download, QrCode } from 'lucide-react';

export interface ReferralQrCodeProps {
  value: string;
  size?: number;
  fgColor?: string;
  bgColor?: string;
  quietZone?: number;
  showDownload?: boolean;
  downloadFilename?: string;
  className?: string;
}

export default function ReferralQrCode({
  value,
  size = 184,
  fgColor = '#0B2A5B',
  bgColor = '#FFFFFF',
  quietZone = 4,
  showDownload = true,
  downloadFilename = 'eagle-pathway-referral-qr.png',
  className = '',
}: ReferralQrCodeProps) {
  const [downloading, setDownloading] = useState(false);

  const qrData = useMemo(() => {
    const trimmed = (value || '').trim();
    if (!trimmed) return null;
    try {
      return buildQrSvgPathData(trimmed, { quietZone });
    } catch {
      return null;
    }
  }, [value, quietZone]);

  const handleDownloadPng = async () => {
    if (!qrData || downloading || typeof window === 'undefined') return;
    setDownloading(true);
    try {
      const exportSize = 512;
      const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" width="${exportSize}" height="${exportSize}" viewBox="0 0 ${qrData.viewBoxSize} ${qrData.viewBoxSize}" shape-rendering="crispEdges"><rect width="${qrData.viewBoxSize}" height="${qrData.viewBoxSize}" fill="${bgColor}"/><path d="${qrData.d}" fill="${fgColor}"/></svg>`;
      const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);

      await new Promise<void>((resolve, reject) => {
        const img = new window.Image();
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas');
            canvas.width = exportSize;
            canvas.height = exportSize;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('Canvas unavailable'));
              return;
            }
            ctx.fillStyle = bgColor;
            ctx.fillRect(0, 0, exportSize, exportSize);
            ctx.drawImage(img, 0, 0, exportSize, exportSize);

            const pngUrl = canvas.toDataURL('image/png');
            const link = document.createElement('a');
            link.href = pngUrl;
            link.download = downloadFilename;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            resolve();
          } catch (err) {
            reject(err);
          } finally {
            URL.revokeObjectURL(url);
          }
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('QR image load failed'));
        };
        img.src = url;
      });
    } catch {
      // Non-blocking fallback if browser blocks canvas download
    } finally {
      setDownloading(false);
    }
  };

  if (!qrData) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-slate-400 ${className}`}
        style={{ width: size, height: size }}
      >
        <QrCode size={28} className="mb-2 text-slate-300" />
        <span className="text-[11px] font-medium">QR unavailable</span>
      </div>
    );
  }

  return (
    <div className={`inline-flex flex-col items-center gap-2.5 ${className}`}>
      <div className="rounded-2xl border border-slate-200/90 bg-white p-3 shadow-xs">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${qrData.viewBoxSize} ${qrData.viewBoxSize}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label="Referral link QR code"
          className="block rounded-lg"
        >
          <rect width={qrData.viewBoxSize} height={qrData.viewBoxSize} fill={bgColor} />
          <path d={qrData.d} fill={fgColor} />
        </svg>
      </div>

      {showDownload && (
        <button
          type="button"
          onClick={handleDownloadPng}
          disabled={downloading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#0B2A5B] transition-colors shadow-2xs disabled:opacity-60 cursor-pointer"
        >
          <Download size={13} />
          <span>{downloading ? 'Preparing PNG...' : 'Download QR PNG'}</span>
        </button>
      )}
    </div>
  );
}
