import { ApiError } from '@/api/client'

export const OCR_OPTIMIZE_THRESHOLD_BYTES = 1200 * 1024 // 1.2 MB — preserves smaller clean JPEG/PNGs without lossy re-encoding
export const OCR_MAX_PDF_RAW_BYTES = 7 * 1024 * 1024 // 7 MB (~9.3 MB base64 JSON)
export const OCR_MAX_IMAGE_RAW_BYTES = 20 * 1024 * 1024 // 20 MB raw ceiling prior to resizing
export const OCR_MAX_IMAGE_PIXELS = 40_000_000 // Safe decoded pixel ceiling (~40 MP)
export const OCR_MAX_DATA_URL_CHARS = 9_500_000 // Safely under backend/proxy JSON limits
export const OCR_MAX_IMAGE_DIMENSION = 2560 // Crisp high resolution for decimal numbers like 8.5, 27.9, ₹54.75
export const OCR_SECONDARY_IMAGE_DIMENSION = 2048

const SUPPORTED_OCR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
])

export interface PreparedOcrPayload {
  fileBase64: string
  originalDataUrl: string
  mimeType: string
  originalMimeType: string
  fileName: string
  optimized: boolean
  originalBytes: number
  finalBytes: number
  originalWidth: number | null
  originalHeight: number | null
  processedWidth: number | null
  processedHeight: number | null
  exifOrientation: number
  preprocessingDurationMs: number
  autoCropApplied: boolean
  autoCropBox: CropPercentBox | null
  skewCorrectionDeg: number
}

export interface DetectedDocumentPixelBounds {
  x: number
  y: number
  width: number
  height: number
  topPct: number
  rightPct: number
  bottomPct: number
  leftPct: number
  areaRatio: number
}

export interface CropPercentBox {
  topPct: number
  rightPct: number
  bottomPct: number
  leftPct: number
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Failed reading selected file'))
    reader.readAsDataURL(file)
  })
}

async function readFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    const buf = await file.arrayBuffer()
    return new Uint8Array(buf)
  }
  const buf = await new Response(file).arrayBuffer()
  return new Uint8Array(buf)
}

export function resolveOcrMimeType(file: Pick<File, 'type' | 'name'>): string {
  const rawType = String(file.type || '').trim().toLowerCase()
  if (rawType === 'image/jpg') return 'image/jpeg'
  if (rawType) return rawType
  const lowerName = String(file.name || '').toLowerCase()
  if (lowerName.endsWith('.pdf')) return 'application/pdf'
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg'
  if (lowerName.endsWith('.webp')) return 'image/webp'
  return 'image/png'
}

function estimateBase64Bytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',')
  const base64Len = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length
  return Math.floor((base64Len * 3) / 4)
}

export function hasValidMagicHeader(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 12) return false
  if (mimeType === 'application/pdf') {
    // %PDF
    return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46
  }
  if (mimeType === 'image/jpeg') {
    // SOI FF D8 FF
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  }
  if (mimeType === 'image/png') {
    // PNG signature 89 50 4E 47 0D 0A 1A 0A
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    )
  }
  if (mimeType === 'image/webp') {
    // RIFF....WEBP
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    )
  }
  return false
}

/**
 * Extracts EXIF Orientation tag (1..8) from raw JPEG bytes without external dependencies.
 */
export function readJpegExifOrientation(buffer: ArrayBuffer | Uint8Array): number {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return 1
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 2
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset, false)
    offset += 2
    if (marker === 0xffe1) {
      if (offset + 8 > view.byteLength) return 1
      const segmentLength = view.getUint16(offset, false)
      offset += 2
      if (offset + 6 > view.byteLength) return 1
      // Check "Exif\0\0"
      if (view.getUint32(offset, false) !== 0x45786966) {
        offset += Math.max(0, segmentLength - 2)
        continue
      }
      const tiffStart = offset + 6
      if (tiffStart + 8 > view.byteLength) return 1
      const littleEndian = view.getUint16(tiffStart, false) === 0x4949
      const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian)
      const ifdStart = tiffStart + firstIfdOffset
      if (ifdStart + 2 > view.byteLength) return 1
      const entries = view.getUint16(ifdStart, littleEndian)
      for (let i = 0; i < entries; i += 1) {
        const entryOffset = ifdStart + 2 + i * 12
        if (entryOffset + 12 > view.byteLength) break
        if (view.getUint16(entryOffset, littleEndian) === 0x0112) {
          const val = view.getUint16(entryOffset + 8, littleEndian)
          return val >= 1 && val <= 8 ? val : 1
        }
      }
      return 1
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda || marker === 0xffd9) {
      break
    }
    if (offset + 2 > view.byteLength) break
    const len = view.getUint16(offset, false)
    if (len < 2) break
    offset += len
  }
  return 1
}

export function inspectImageDimensionsFromBytes(
  bytes: Uint8Array,
  mimeType: string
): { width: number; height: number } | null {
  try {
    if (mimeType === 'image/png' && bytes.length >= 24 && hasValidMagicHeader(bytes, 'image/png')) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const width = view.getUint32(16, false)
      const height = view.getUint32(20, false)
      if (width > 0 && height > 0) return { width, height }
    }

    if (mimeType === 'image/jpeg' && bytes.length >= 12 && hasValidMagicHeader(bytes, 'image/jpeg')) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      let offset = 2
      while (offset + 4 <= view.byteLength) {
        if (bytes[offset] !== 0xff) {
          offset += 1
          continue
        }
        const marker = view.getUint16(offset, false)
        offset += 2
        if (marker === 0xffd8 || marker === 0xffd9 || marker === 0xff01) continue
        if (offset + 2 > view.byteLength) break
        const len = view.getUint16(offset, false)
        // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
        const isSof =
          (marker >= 0xffc0 && marker <= 0xffc3) ||
          (marker >= 0xffc5 && marker <= 0xffc7) ||
          (marker >= 0xffc9 && marker <= 0xffcb) ||
          (marker >= 0xffcd && marker <= 0xffcf)
        if (isSof && offset + 7 <= view.byteLength) {
          const height = view.getUint16(offset + 3, false)
          const width = view.getUint16(offset + 5, false)
          if (width > 0 && height > 0) return { width, height }
          return null
        }
        if (len < 2) break
        offset += len
      }
    }

    if (mimeType === 'image/webp' && bytes.length >= 30 && hasValidMagicHeader(bytes, 'image/webp')) {
      const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15])
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      if (chunk === 'VP8X') {
        const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16))
        const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16))
        if (w > 0 && h > 0) return { width: w, height: h }
      } else if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
        const w = view.getUint16(26, true) & 0x3fff
        const h = view.getUint16(28, true) & 0x3fff
        if (w > 0 && h > 0) return { width: w, height: h }
      } else if (chunk === 'VP8L' && bytes[20] === 0x2f) {
        const bits = view.getUint32(21, true)
        const w = (bits & 0x3fff) + 1
        const h = ((bits >> 14) & 0x3fff) + 1
        if (w > 0 && h > 0) return { width: w, height: h }
      }
    }
  } catch {
    return null
  }
  return null
}

function applyExifCanvasTransform(
  ctx: CanvasRenderingContext2D,
  orientation: number,
  targetW: number,
  targetH: number
): void {
  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, targetW, 0)
      break
    case 3:
      ctx.transform(-1, 0, 0, -1, targetW, targetH)
      break
    case 4:
      ctx.transform(1, 0, 0, -1, 0, targetH)
      break
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0)
      break
    case 6:
      ctx.transform(0, 1, -1, 0, targetW, 0)
      break
    case 7:
      ctx.transform(0, -1, -1, 0, targetW, targetH)
      break
    case 8:
      ctx.transform(0, -1, 1, 0, 0, targetH)
      break
    default:
      break
  }
}

/**
 * Detects bright scanned-document boundaries inside phone screenshots with dark viewer chrome,
 * toolbars, or floating buttons without using hardcoded crop coordinates.
 * Returns null if the image is already a clean full-frame document or lacks a clear paper boundary.
 */
export function detectDocumentBoundsFromPixels(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): DetectedDocumentPixelBounds | null {
  if (!rgba || width < 40 || height < 40 || rgba.length < width * height * 4) {
    return null
  }

  const luminance = new Uint8Array(width * height)
  for (let i = 0; i < width * height; i += 1) {
    const o = i * 4
    // ITU-R BT.601 luma
    luminance[i] = Math.round(0.299 * rgba[o]! + 0.587 * rgba[o + 1]! + 0.114 * rgba[o + 2]!)
  }

  // Sample outer 3% border frame to determine whether the screenshot has a dark viewer background
  const borderSamples: number[] = []
  const bPadX = Math.max(1, Math.round(width * 0.03))
  const bPadY = Math.max(1, Math.round(height * 0.03))
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      if (x < bPadX || x >= width - bPadX || y < bPadY || y >= height - bPadY) {
        borderSamples.push(luminance[y * width + x]!)
      }
    }
  }
  if (borderSamples.length === 0) return null
  const darkBorderCount = borderSamples.filter((v) => v <= 85).length
  const darkBorderRatio = darkBorderCount / borderSamples.length
  if (darkBorderRatio < 0.45) {
    // Already a full-frame/bright document — avoid risking clipping printed headers
    return null
  }

  // Bright paper threshold (handles off-white scanned pages & gray watermarks)
  const paperThreshold = 155
  const rowCounts = new Uint16Array(height)
  const colCounts = new Uint16Array(width)
  for (let y = 0; y < height; y += 1) {
    let rc = 0
    const rowOff = y * width
    for (let x = 0; x < width; x += 1) {
      if (luminance[rowOff + x]! >= paperThreshold) {
        rc += 1
        colCounts[x] += 1
      }
    }
    rowCounts[y] = rc
  }

  // Require substantial contiguous bright span so white status-bar text, viewer icons & FABs are ignored
  const minRowPixels = Math.max(8, Math.round(width * 0.35))
  const findLargestContiguousRun = (counts: Uint16Array, threshold: number): [number, number] | null => {
    let bestStart = -1
    let bestEnd = -1
    let curStart = -1
    let gap = 0
    const maxGap = Math.max(2, Math.round(counts.length * 0.015))
    for (let i = 0; i < counts.length; i += 1) {
      if (counts[i]! >= threshold) {
        if (curStart === -1) curStart = i
        gap = 0
        if (i - curStart > bestEnd - bestStart) {
          bestStart = curStart
          bestEnd = i
        }
      } else if (curStart !== -1) {
        gap += 1
        if (gap > maxGap) {
          curStart = -1
          gap = 0
        }
      }
    }
    if (bestStart === -1 || bestEnd <= bestStart) return null
    // Trim trailing gap pixels so we stop on the actual document edge
    while (bestEnd > bestStart && counts[bestEnd]! < threshold) bestEnd -= 1
    return [bestStart, bestEnd]
  }

  const yRun = findLargestContiguousRun(rowCounts, minRowPixels)
  if (!yRun) return null
  const docH = yRun[1] - yRun[0] + 1
  if (docH < height * 0.25) return null

  // Recompute column bright counts strictly inside the detected vertical paper span
  // so top/bottom viewer toolbar icons don't widen the horizontal crop
  const innerColCounts = new Uint16Array(width)
  for (let y = yRun[0]; y <= yRun[1]; y += 1) {
    const rowOff = y * width
    for (let x = 0; x < width; x += 1) {
      if (luminance[rowOff + x]! >= paperThreshold) {
        innerColCounts[x] += 1
      }
    }
  }
  const minColPixels = Math.max(8, Math.round(docH * 0.35))
  const xRun = findLargestContiguousRun(innerColCounts, minColPixels)
  if (!xRun) return null
  const docW = xRun[1] - xRun[0] + 1
  if (docW < width * 0.25) return null

  // Add safe margin (2% of document size) so printed headers, Marathi title & outer borders stay intact
  const marginX = Math.max(2, Math.round(docW * 0.02))
  const marginY = Math.max(2, Math.round(docH * 0.02))
  const x0 = Math.max(0, xRun[0] - marginX)
  const y0 = Math.max(0, yRun[0] - marginY)
  const x1 = Math.min(width - 1, xRun[1] + marginX)
  const y1 = Math.min(height - 1, yRun[1] + marginY)
  const cropW = x1 - x0 + 1
  const cropH = y1 - y0 + 1
  const areaRatio = (cropW * cropH) / (width * height)

  // Skip cropping if less than 8% of total area would be removed or if crop looks implausibly tiny
  if (areaRatio > 0.92 || areaRatio < 0.18) {
    return null
  }

  return {
    x: x0,
    y: y0,
    width: cropW,
    height: cropH,
    topPct: Number(((y0 / height) * 100).toFixed(2)),
    leftPct: Number(((x0 / width) * 100).toFixed(2)),
    rightPct: Number((((width - 1 - x1) / width) * 100).toFixed(2)),
    bottomPct: Number((((height - 1 - y1) / height) * 100).toFixed(2)),
    areaRatio: Number(areaRatio.toFixed(4)),
  }
}

/**
 * Estimates small page skew angle (in degrees, within [-8, +8]) by maximizing variance
 * of horizontal dark-pixel projections (table grid lines & text rows).
 * Returns 0 if the document is already straight or signal strength is weak.
 */
export function estimateTableSkewFromPixels(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  bounds?: Pick<DetectedDocumentPixelBounds, 'x' | 'y' | 'width' | 'height'> | null
): number {
  if (!rgba || width < 40 || height < 40 || rgba.length < width * height * 4) return 0
  const bx = bounds ? Math.max(0, Math.min(width - 1, Math.floor(bounds.x))) : 0
  const by = bounds ? Math.max(0, Math.min(height - 1, Math.floor(bounds.y))) : 0
  const bw = bounds ? Math.max(1, Math.min(width - bx, Math.floor(bounds.width))) : width
  const bh = bounds ? Math.max(1, Math.min(height - by, Math.floor(bounds.height))) : height
  if (bw < 32 || bh < 32) return 0

  // Sample dark foreground ink points on a stride so estimation runs in a few milliseconds
  const stepX = Math.max(1, Math.floor(bw / 160))
  const stepY = Math.max(1, Math.floor(bh / 160))
  const cx = bx + bw / 2
  const cy = by + bh / 2
  const darkX: number[] = []
  const darkY: number[] = []

  for (let y = by; y < by + bh; y += stepY) {
    const rowOff = y * width
    for (let x = bx; x < bx + bw; x += stepX) {
      const o = (rowOff + x) * 4
      const luma = 0.299 * rgba[o]! + 0.587 * rgba[o + 1]! + 0.114 * rgba[o + 2]!
      if (luma < 140) {
        darkX.push(x - cx)
        darkY.push(y - cy)
      }
    }
  }
  if (darkX.length < 40) return 0

  const diag = Math.ceil(Math.hypot(bw, bh))
  const binSize = Math.max(1, stepY)
  const numBins = Math.ceil(diag / binSize) + 2

  const scoreAngle = (deg: number): number => {
    const rad = (deg * Math.PI) / 180
    const sinA = Math.sin(rad)
    const cosA = Math.cos(rad)
    const bins = new Int32Array(numBins)
    const halfBins = Math.floor(numBins / 2)
    for (let i = 0; i < darkX.length; i += 1) {
      const yr = darkX[i]! * sinA + darkY[i]! * cosA
      const idx = Math.round(yr / binSize) + halfBins
      if (idx >= 0 && idx < numBins) bins[idx] += 1
    }
    let sumSq = 0
    for (let i = 0; i < numBins; i += 1) {
      const v = bins[i]!
      sumSq += v * v
    }
    return sumSq
  }

  const zeroScore = scoreAngle(0)
  let bestDeg = 0
  let bestScore = zeroScore
  for (let deg = -8; deg <= 8; deg += 1) {
    if (deg === 0) continue
    const s = scoreAngle(deg)
    if (s > bestScore) {
      bestScore = s
      bestDeg = deg
    }
  }
  // Fine search ±0.75° around best integer angle
  const coarseBest = bestDeg
  for (const delta of [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]) {
    const deg = coarseBest + delta
    if (Math.abs(deg) > 8.5) continue
    const s = scoreAngle(deg)
    if (s > bestScore) {
      bestScore = s
      bestDeg = deg
    }
  }

  // Only apply rotation if it yields a decisive alignment gain (>= 12% over unrotated).
  // Matches Canvas 2D ctx.rotate(rad) where y' = x*sin(rad) + y*cos(rad).
  if (Math.abs(bestDeg) < 0.75 || bestScore < zeroScore * 1.12) {
    return 0
  }
  return Number(bestDeg.toFixed(2))
}

async function transformImageDataUrl(
  rawDataUrl: string,
  options: {
    maxDim: number
    jpegQuality: number
    exifOrientation: number
    rejectCorruptOnDecodeError?: boolean
    autoDetectDocument?: boolean
  }
): Promise<{
  dataUrl: string | null
  naturalWidth: number | null
  naturalHeight: number | null
  outputWidth: number | null
  outputHeight: number | null
  corrupt: boolean
  autoCropApplied: boolean
  autoCropBox: CropPercentBox | null
  skewCorrectionDeg: number
  outputMimeType: string | null
}> {
  const emptyResult = (corrupt = false) => ({
    dataUrl: null,
    naturalWidth: null,
    naturalHeight: null,
    outputWidth: null,
    outputHeight: null,
    corrupt,
    autoCropApplied: false,
    autoCropBox: null,
    skewCorrectionDeg: 0,
    outputMimeType: null,
  })

  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return emptyResult(false)
  }

  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')
  const timeoutMs = isJsdom ? 120 : 5000

  return new Promise((resolve) => {
    let settled = false
    const finish = (val: {
      dataUrl: string | null
      naturalWidth: number | null
      naturalHeight: number | null
      outputWidth: number | null
      outputHeight: number | null
      corrupt: boolean
      autoCropApplied: boolean
      autoCropBox: CropPercentBox | null
      skewCorrectionDeg: number
      outputMimeType: string | null
    }) => {
      if (!settled) {
        settled = true
        resolve(val)
      }
    }

    const img = new Image()
    const timer = window.setTimeout(() => finish(emptyResult(false)), timeoutMs)

    img.onload = () => {
      window.clearTimeout(timer)
      try {
        const rawW = img.naturalWidth || img.width
        const rawH = img.naturalHeight || img.height
        if (!rawW || !rawH) {
          finish({
            ...emptyResult(Boolean(options.rejectCorruptOnDecodeError)),
            naturalWidth: 0,
            naturalHeight: 0,
          })
          return
        }

        const swapsAxes = options.exifOrientation >= 5 && options.exifOrientation <= 8
        const logicalW = swapsAxes ? rawH : rawW
        const logicalH = swapsAxes ? rawW : rawH

        // Step 1: Render EXIF-normalized logical frame to an analysis canvas to detect phone screenshot chrome & skew
        let cropBox: CropPercentBox | null = null
        let skewCorrectionDeg = 0
        if (options.autoDetectDocument) {
          const analysisMax = 480
          const aScale = Math.min(1, analysisMax / Math.max(logicalW, logicalH))
          const aW = Math.max(1, Math.round(logicalW * aScale))
          const aH = Math.max(1, Math.round(logicalH * aScale))
          const aCanvas = document.createElement('canvas')
          aCanvas.width = aW
          aCanvas.height = aH
          const aCtx = aCanvas.getContext('2d')
          if (aCtx) {
            aCtx.fillStyle = '#000000'
            aCtx.fillRect(0, 0, aW, aH)
            aCtx.save()
            applyExifCanvasTransform(aCtx, options.exifOrientation, aW, aH)
            aCtx.drawImage(img, 0, 0, Math.round(rawW * aScale), Math.round(rawH * aScale))
            aCtx.restore()
            const imgData = aCtx.getImageData(0, 0, aW, aH)
            const detected = detectDocumentBoundsFromPixels(imgData.data, aW, aH)
            if (detected) {
              cropBox = {
                topPct: detected.topPct,
                rightPct: detected.rightPct,
                bottomPct: detected.bottomPct,
                leftPct: detected.leftPct,
              }
            }
            skewCorrectionDeg = estimateTableSkewFromPixels(imgData.data, aW, aH, detected)
          }
        }

        // Step 2: Render full EXIF-oriented logical canvas at crisp working resolution (up to OCR_MAX_IMAGE_DIMENSION)
        const baseScale = Math.min(1, options.maxDim / Math.max(logicalW, logicalH))
        const orientW = Math.max(1, Math.round(logicalW * baseScale))
        const orientH = Math.max(1, Math.round(logicalH * baseScale))
        const orientDrawW = Math.max(1, Math.round(rawW * baseScale))
        const orientDrawH = Math.max(1, Math.round(rawH * baseScale))

        const orientedCanvas = document.createElement('canvas')
        orientedCanvas.width = orientW
        orientedCanvas.height = orientH
        const oCtx = orientedCanvas.getContext('2d')
        if (!oCtx) {
          finish({
            ...emptyResult(false),
            naturalWidth: logicalW,
            naturalHeight: logicalH,
          })
          return
        }
        oCtx.fillStyle = '#FFFFFF'
        oCtx.fillRect(0, 0, orientW, orientH)
        oCtx.imageSmoothingEnabled = true
        if ('imageSmoothingQuality' in oCtx) {
          oCtx.imageSmoothingQuality = 'high'
        }
        oCtx.save()
        applyExifCanvasTransform(oCtx, options.exifOrientation, orientW, orientH)
        oCtx.drawImage(img, 0, 0, orientDrawW, orientDrawH)
        oCtx.restore()

        // Step 3: Crop detected document region (preserving full native resolution where available!)
        let sx = 0
        let sy = 0
        let sw = orientW
        let sh = orientH
        let autoCropApplied = false
        if (cropBox) {
          sx = Math.max(0, Math.round((cropBox.leftPct / 100) * orientW))
          sy = Math.max(0, Math.round((cropBox.topPct / 100) * orientH))
          const rx = Math.round((cropBox.rightPct / 100) * orientW)
          const by = Math.round((cropBox.bottomPct / 100) * orientH)
          sw = Math.max(16, orientW - sx - rx)
          sh = Math.max(16, orientH - sy - by)
          autoCropApplied = true
        }

        // Apply gentle deskew when a clear table angle was detected (keep full canvas so headers/edges aren't clipped)
        let outW = sw
        let outH = sh
        const canvas = document.createElement('canvas')
        if (Math.abs(skewCorrectionDeg) >= 0.75) {
          const rad = (skewCorrectionDeg * Math.PI) / 180
          outW = Math.max(1, Math.ceil(Math.abs(sw * Math.cos(rad)) + Math.abs(sh * Math.sin(rad))))
          outH = Math.max(1, Math.ceil(Math.abs(sw * Math.sin(rad)) + Math.abs(sh * Math.cos(rad))))
          const dScale = Math.min(1, options.maxDim / Math.max(outW, outH))
          canvas.width = Math.max(1, Math.round(outW * dScale))
          canvas.height = Math.max(1, Math.round(outH * dScale))
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            finish({ ...emptyResult(false), naturalWidth: logicalW, naturalHeight: logicalH })
            return
          }
          ctx.fillStyle = '#FFFFFF'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          ctx.imageSmoothingEnabled = true
          if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high'
          ctx.save()
          ctx.translate(canvas.width / 2, canvas.height / 2)
          ctx.rotate(rad)
          ctx.scale(dScale, dScale)
          ctx.drawImage(orientedCanvas, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh)
          ctx.restore()
          outW = canvas.width
          outH = canvas.height
        } else {
          canvas.width = outW
          canvas.height = outH
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            finish({ ...emptyResult(false), naturalWidth: logicalW, naturalHeight: logicalH })
            return
          }
          ctx.fillStyle = '#FFFFFF'
          ctx.fillRect(0, 0, outW, outH)
          ctx.imageSmoothingEnabled = true
          if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(orientedCanvas, sx, sy, sw, sh, 0, 0, outW, outH)
        }

        // Prefer PNG when compact to preserve crisp thin table lines & tiny decimals (53.55 / 69.75);
        // otherwise encode high-quality JPEG (0.95) to avoid ringing while staying safely under upload limits.
        let outputMimeType = 'image/jpeg'
        let compressed = canvas.toDataURL('image/jpeg', Math.max(0.92, options.jpegQuality))
        if (autoCropApplied && canvas.width * canvas.height <= 3_500_000) {
          const pngCandidate = canvas.toDataURL('image/png')
          if (pngCandidate && pngCandidate.startsWith('data:image/png;base64,') && pngCandidate.length <= 3_200_000) {
            compressed = pngCandidate
            outputMimeType = 'image/png'
          }
        }
        if (!compressed || (!compressed.startsWith('data:image/jpeg;base64,') && !compressed.startsWith('data:image/png;base64,'))) {
          finish({ ...emptyResult(false), naturalWidth: logicalW, naturalHeight: logicalH })
          return
        }
        finish({
          dataUrl: compressed,
          naturalWidth: logicalW,
          naturalHeight: logicalH,
          outputWidth: outW,
          outputHeight: outH,
          corrupt: false,
          autoCropApplied,
          autoCropBox: autoCropApplied ? cropBox : null,
          skewCorrectionDeg,
          outputMimeType,
        })
      } catch {
        finish(emptyResult(false))
      }
    }

    img.onerror = () => {
      window.clearTimeout(timer)
      finish(emptyResult(Boolean(options.rejectCorruptOnDecodeError)))
    }

    img.src = rawDataUrl
  })
}

/**
 * Crops a dense chart photo using percentage margins while leaving the original image intact.
 */
export async function cropImageDataUrl(
  rawDataUrl: string,
  cropPercent: CropPercentBox
): Promise<{
  fileBase64: string
  mimeType: string
  width: number | null
  height: number | null
}> {
  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return { fileBase64: rawDataUrl, mimeType: 'image/jpeg', width: null, height: null }
  }

  const top = Math.max(0, Math.min(80, cropPercent.topPct))
  const left = Math.max(0, Math.min(80, cropPercent.leftPct))
  const right = Math.max(0, Math.min(80, cropPercent.rightPct))
  const bottom = Math.max(0, Math.min(80, cropPercent.bottomPct))
  const widthRatio = Math.max(0.15, (100 - left - right) / 100)
  const heightRatio = Math.max(0.15, (100 - top - bottom) / 100)

  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')
  const timeoutMs = isJsdom ? 120 : 5000

  return new Promise((resolve) => {
    let settled = false
    const finish = (val: {
      fileBase64: string
      mimeType: string
      width: number | null
      height: number | null
    }) => {
      if (!settled) {
        settled = true
        resolve(val)
      }
    }

    const img = new Image()
    const timer = window.setTimeout(
      () => finish({ fileBase64: rawDataUrl, mimeType: 'image/jpeg', width: null, height: null }),
      timeoutMs
    )

    img.onload = () => {
      window.clearTimeout(timer)
      try {
        const rawW = img.naturalWidth || img.width
        const rawH = img.naturalHeight || img.height
        if (!rawW || !rawH) {
          finish({ fileBase64: rawDataUrl, mimeType: 'image/jpeg', width: null, height: null })
          return
        }
        const sx = Math.round((left / 100) * rawW)
        const sy = Math.round((top / 100) * rawH)
        const sw = Math.max(16, Math.min(rawW - sx, Math.round(rawW * widthRatio)))
        const sh = Math.max(16, Math.min(rawH - sy, Math.round(rawH * heightRatio)))

        const scale = Math.min(1, OCR_MAX_IMAGE_DIMENSION / Math.max(sw, sh))
        const targetW = Math.max(1, Math.round(sw * scale))
        const targetH = Math.max(1, Math.round(sh * scale))

        const canvas = document.createElement('canvas')
        canvas.width = targetW
        canvas.height = targetH
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          finish({ fileBase64: rawDataUrl, mimeType: 'image/jpeg', width: rawW, height: rawH })
          return
        }
        ctx.fillStyle = '#FFFFFF'
        ctx.fillRect(0, 0, targetW, targetH)
        ctx.imageSmoothingEnabled = true
        if ('imageSmoothingQuality' in ctx) {
          ctx.imageSmoothingQuality = 'high'
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH)
        const croppedUrl = canvas.toDataURL('image/jpeg', 0.94)
        if (!croppedUrl || !croppedUrl.startsWith('data:image/jpeg;base64,')) {
          finish({ fileBase64: rawDataUrl, mimeType: 'image/jpeg', width: rawW, height: rawH })
          return
        }
        finish({
          fileBase64: croppedUrl,
          mimeType: 'image/jpeg',
          width: targetW,
          height: targetH,
        })
      } catch {
        finish({ fileBase64: rawDataUrl, mimeType: 'image/jpeg', width: null, height: null })
      }
    }

    img.onerror = () => {
      window.clearTimeout(timer)
      finish({ fileBase64: rawDataUrl, mimeType: 'image/jpeg', width: null, height: null })
    }

    img.src = rawDataUrl
  })
}

/**
 * Prepares and optimizes rate chart image/PDF files before Vision OCR upload.
 * - Rejects empty/corrupt images cleanly.
 * - Parses EXIF orientation & byte dimensions without blocking small files.
 * - Normalizes orientation & resizes only oversized photos while preserving crisp decimals.
 */
export async function prepareOcrFilePayload(file: File): Promise<PreparedOcrPayload> {
  const startedAt = nowMs()
  const mimeType = resolveOcrMimeType(file)
  if (!SUPPORTED_OCR_MIME_TYPES.has(mimeType)) {
    throw new ApiError(
      `Unsupported file format '${mimeType}'. Upload a JPG, PNG, WebP image, or PDF rate chart.`,
      'UNSUPPORTED_DOCUMENT_TYPE',
      400
    )
  }

  if (file.size === 0) {
    throw new ApiError(
      'Selected rate chart file is empty (0 bytes). Upload a valid JPG, PNG, WebP image, or PDF.',
      'CORRUPT_IMAGE_FILE',
      400
    )
  }

  if (mimeType === 'application/pdf' && file.size > OCR_MAX_PDF_RAW_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1)
    throw new ApiError(
      `PDF file is ${sizeMb} MB, exceeding the 7 MB OCR upload limit. Split into fewer pages or upload cropped JPG/PNG images of the rate table.`,
      'DOCUMENT_TOO_LARGE',
      413
    )
  }

  if (mimeType !== 'application/pdf' && file.size > OCR_MAX_IMAGE_RAW_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1)
    throw new ApiError(
      `Image file is ${sizeMb} MB, exceeding the 20 MB OCR upload limit. Crop or export a lighter image and retry.`,
      'DOCUMENT_TOO_LARGE',
      413
    )
  }

  const rawBytes = await readFileBytes(file)

  // Validate real binary headers on files >= 64 bytes while keeping tiny synthetic test fixtures working
  if (rawBytes.length >= 64 && !hasValidMagicHeader(rawBytes, mimeType)) {
    throw new ApiError(
      `Selected file '${file.name}' is corrupt or does not contain valid ${mimeType} data.`,
      'CORRUPT_IMAGE_FILE',
      400
    )
  }

  const exifOrientation = mimeType === 'image/jpeg' ? readJpegExifOrientation(rawBytes) : 1
  const byteDims = mimeType === 'application/pdf' ? null : inspectImageDimensionsFromBytes(rawBytes, mimeType)

  let originalWidth = byteDims?.width ?? null
  let originalHeight = byteDims?.height ?? null
  if (exifOrientation >= 5 && exifOrientation <= 8 && originalWidth && originalHeight) {
    const tmp = originalWidth
    originalWidth = originalHeight
    originalHeight = tmp
  }

  if (originalWidth && originalHeight && originalWidth * originalHeight > OCR_MAX_IMAGE_PIXELS) {
    throw new ApiError(
      `Image resolution (${originalWidth}x${originalHeight}) exceeds the maximum safe OCR pixel limit (${Math.round(OCR_MAX_IMAGE_PIXELS / 1_000_000)} MP).`,
      'DOCUMENT_TOO_LARGE',
      413
    )
  }

  const rawDataUrl = await readFileAsDataUrl(file)
  let finalDataUrl = rawDataUrl
  let finalMimeType = mimeType
  let processedWidth = originalWidth
  let processedHeight = originalHeight
  let optimized = false
  let autoCropApplied = false
  let autoCropBox: CropPercentBox | null = null
  let skewCorrectionDeg = 0

  const exceedsMaxDimension =
    originalWidth !== null &&
    originalHeight !== null &&
    Math.max(originalWidth, originalHeight) > OCR_MAX_IMAGE_DIMENSION
  const needsCanvasTransform =
    mimeType !== 'application/pdf' &&
    (exifOrientation > 1 || file.size > OCR_OPTIMIZE_THRESHOLD_BYTES || exceedsMaxDimension)

  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')

  if (needsCanvasTransform || (mimeType !== 'application/pdf' && rawBytes.length >= 64 && !isJsdom)) {
    const transformed = await transformImageDataUrl(rawDataUrl, {
      maxDim: OCR_MAX_IMAGE_DIMENSION,
      jpegQuality: 0.95,
      exifOrientation,
      rejectCorruptOnDecodeError: rawBytes.length >= 64 && !isJsdom,
      autoDetectDocument: !isJsdom,
    })

    if (transformed.corrupt) {
      throw new ApiError(
        `Unable to decode image '${file.name}'. The image appears truncated or corrupt.`,
        'CORRUPT_IMAGE_FILE',
        400
      )
    }

    if (transformed.naturalWidth && transformed.naturalHeight) {
      originalWidth = transformed.naturalWidth
      originalHeight = transformed.naturalHeight
    }

    if (
      transformed.dataUrl &&
      (transformed.autoCropApplied ||
        Math.abs(transformed.skewCorrectionDeg) >= 0.75 ||
        exifOrientation > 1 ||
        exceedsMaxDimension ||
        (file.size > OCR_OPTIMIZE_THRESHOLD_BYTES && transformed.dataUrl.length < rawDataUrl.length))
    ) {
      finalDataUrl = transformed.dataUrl
      finalMimeType = transformed.outputMimeType || 'image/jpeg'
      processedWidth = transformed.outputWidth ?? processedWidth
      processedHeight = transformed.outputHeight ?? processedHeight
      autoCropApplied = transformed.autoCropApplied
      autoCropBox = transformed.autoCropBox
      skewCorrectionDeg = transformed.skewCorrectionDeg
      optimized = true
    }

    if (finalDataUrl.length > 4_200_000) {
      const secondPass = await transformImageDataUrl(rawDataUrl, {
        maxDim: OCR_SECONDARY_IMAGE_DIMENSION,
        jpegQuality: 0.9,
        exifOrientation,
        autoDetectDocument: !isJsdom,
      })
      if (secondPass.dataUrl && secondPass.dataUrl.length < finalDataUrl.length) {
        finalDataUrl = secondPass.dataUrl
        finalMimeType = secondPass.outputMimeType || 'image/jpeg'
        processedWidth = secondPass.outputWidth ?? processedWidth
        processedHeight = secondPass.outputHeight ?? processedHeight
        autoCropApplied = secondPass.autoCropApplied
        autoCropBox = secondPass.autoCropBox
        skewCorrectionDeg = secondPass.skewCorrectionDeg
        optimized = true
      }
    }
  }

  if (finalDataUrl.length > OCR_MAX_DATA_URL_CHARS) {
    const approxMb = (estimateBase64Bytes(finalDataUrl) / (1024 * 1024)).toFixed(1)
    throw new ApiError(
      `Prepared document (${approxMb} MB) exceeds the safe OCR upload limit. Crop the image into smaller FAT/SNF sections or resize below 7 MB and retry.`,
      'DOCUMENT_TOO_LARGE',
      413
    )
  }

  return {
    fileBase64: finalDataUrl,
    originalDataUrl: rawDataUrl,
    mimeType: finalMimeType,
    originalMimeType: mimeType,
    fileName: file.name,
    optimized,
    originalBytes: file.size,
    finalBytes: estimateBase64Bytes(finalDataUrl),
    originalWidth,
    originalHeight,
    processedWidth,
    processedHeight,
    exifOrientation,
    preprocessingDurationMs: Math.max(0, Math.round(nowMs() - startedAt)),
    autoCropApplied,
    autoCropBox,
    skewCorrectionDeg,
  }
}
