import { ApiError } from '@/api/client'

export const OCR_OPTIMIZE_THRESHOLD_BYTES = 900 * 1024 // 900 KB
export const OCR_MAX_PDF_RAW_BYTES = 7 * 1024 * 1024 // 7 MB (~9.3 MB base64 JSON)
export const OCR_MAX_DATA_URL_CHARS = 9_500_000 // Safely under backend/proxy JSON limits
const OCR_MAX_IMAGE_DIMENSION = 2048
const OCR_SECONDARY_IMAGE_DIMENSION = 1600

const SUPPORTED_OCR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
])

export interface PreparedOcrPayload {
  fileBase64: string
  mimeType: string
  fileName: string
  optimized: boolean
  originalBytes: number
  finalBytes: number
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Failed reading selected file'))
    reader.readAsDataURL(file)
  })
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

async function downscaleImageDataUrl(
  rawDataUrl: string,
  maxDim: number,
  jpegQuality: number
): Promise<string | null> {
  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return null
  }

  return new Promise((resolve) => {
    let settled = false
    const finish = (val: string | null) => {
      if (!settled) {
        settled = true
        resolve(val)
      }
    }

    const img = new Image()
    const timer = window.setTimeout(() => finish(null), 5000)

    img.onload = () => {
      window.clearTimeout(timer)
      try {
        const width = img.naturalWidth || img.width
        const height = img.naturalHeight || img.height
        if (!width || !height) {
          finish(null)
          return
        }

        const scale = Math.min(1, maxDim / Math.max(width, height))
        const targetW = Math.max(1, Math.round(width * scale))
        const targetH = Math.max(1, Math.round(height * scale))

        const canvas = document.createElement('canvas')
        canvas.width = targetW
        canvas.height = targetH
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          finish(null)
          return
        }

        // Fill white background before JPEG encoding so transparent PNGs stay legible
        ctx.fillStyle = '#FFFFFF'
        ctx.fillRect(0, 0, targetW, targetH)
        ctx.drawImage(img, 0, 0, targetW, targetH)

        const compressed = canvas.toDataURL('image/jpeg', jpegQuality)
        if (!compressed || !compressed.startsWith('data:image/jpeg;base64,')) {
          finish(null)
          return
        }
        finish(compressed)
      } catch {
        finish(null)
      }
    }

    img.onerror = () => {
      window.clearTimeout(timer)
      finish(null)
    }

    img.src = rawDataUrl
  })
}

/**
 * Prepares and optimizes rate chart image/PDF files before Vision OCR upload.
 * Keeps small files untouched and compresses large camera photos so uploads do not
 * exceed gateway/proxy body limits or timeout thresholds.
 */
export async function prepareOcrFilePayload(file: File): Promise<PreparedOcrPayload> {
  const mimeType = resolveOcrMimeType(file)
  if (!SUPPORTED_OCR_MIME_TYPES.has(mimeType)) {
    throw new ApiError(
      `Unsupported file format '${mimeType}'. Upload a JPG, PNG, WebP image, or PDF rate chart.`,
      'UNSUPPORTED_DOCUMENT_TYPE',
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

  const rawDataUrl = await readFileAsDataUrl(file)
  let finalDataUrl = rawDataUrl
  let finalMimeType = mimeType
  let optimized = false

  if (mimeType !== 'application/pdf' && file.size > OCR_OPTIMIZE_THRESHOLD_BYTES) {
    const firstPass = await downscaleImageDataUrl(rawDataUrl, OCR_MAX_IMAGE_DIMENSION, 0.9)
    if (firstPass && firstPass.length < rawDataUrl.length) {
      finalDataUrl = firstPass
      finalMimeType = 'image/jpeg'
      optimized = true
    }

    if (finalDataUrl.length > 3_500_000) {
      const secondPass = await downscaleImageDataUrl(rawDataUrl, OCR_SECONDARY_IMAGE_DIMENSION, 0.84)
      if (secondPass && secondPass.length < finalDataUrl.length) {
        finalDataUrl = secondPass
        finalMimeType = 'image/jpeg'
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
    mimeType: finalMimeType,
    fileName: file.name,
    optimized,
    originalBytes: file.size,
    finalBytes: estimateBase64Bytes(finalDataUrl),
  }
}
