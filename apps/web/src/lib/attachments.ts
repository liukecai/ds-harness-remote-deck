import type { ChatImage, RemoteSession } from './types'

/**
 * Composer attachment helpers.
 *
 * The console never invents a new protocol: images are sent inline in
 * `session/prompt` content and ordinary files are staged through the official
 * `fileUploads/upload` endpoint, whose opaque receipt is the only reference the
 * prompt may carry. This module keeps the client-side limits and file reads in
 * one place so the UI can fail before a large upload is started.
 */

export const IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const

export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number]

export interface ImageLimits {
  mediaTypes: readonly ImageMediaType[]
  maxImagesPerMessage: number
  maxImageBytes: number
  maxMessageImageBytes: number
  maxImageDimension: number
  maxImagePixels: number
}

/** Local ceilings mirror the Android document picker when the Host omits limits. */
export const DEFAULT_IMAGE_LIMITS: ImageLimits = {
  mediaTypes: IMAGE_MEDIA_TYPES,
  maxImagesPerMessage: 4,
  maxImageBytes: 8 * 1024 * 1024,
  maxMessageImageBytes: 32 * 1024 * 1024,
  maxImageDimension: 8192,
  maxImagePixels: 16_000_000,
}

/** Browser-side safety cap before a File is expanded into base64 memory. */
export const MAX_FILE_BYTES = 64 * 1024 * 1024
export const MAX_FILES_PER_MESSAGE = 5

const FILE_NAME_MAX = 255
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/u

const EXTENSION_TYPES: Record<string, ImageMediaType> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}

export type AttachmentKind = 'image' | 'file'

/** One attachment kept in the composer tray until the prompt is submitted. */
export interface DraftAttachment {
  id: string
  kind: AttachmentKind
  name: string
  mediaType: string
  bytes: number
  file: File
  /** Only set for images: `data:image/...;base64,...` used for previews and sending. */
  dataUrl?: string
  width?: number
  height?: number
}

const DATA_IMAGE_URL = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/u

export function isImageMediaType(value: unknown): value is ImageMediaType {
  return typeof value === 'string' && (IMAGE_MEDIA_TYPES as readonly string[]).includes(value)
}

/** Resolve a supported image type from the browser MIME hint, then the filename. */
export function imageMediaTypeOf(file: Pick<File, 'name' | 'type'>): ImageMediaType | undefined {
  if (isImageMediaType(file.type)) return file.type
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]{1,8})$/u)?.[1]
  return extension === undefined ? undefined : EXTENSION_TYPES[extension]
}

/** Sniff the leading bytes of a base64 payload when the File type is missing. */
export function sniffImageMediaType(base64: string): ImageMediaType | undefined {
  if (base64.startsWith('iVBORw0KGgo')) return 'image/png'
  if (base64.startsWith('/9j/')) return 'image/jpeg'
  if (base64.startsWith('R0lGOD')) return 'image/gif'
  if (base64.startsWith('UklGR')) return 'image/webp'
  return undefined
}

/**
 * Parse the Host's `imageLimits` projection. Missing or malformed values fall
 * back to the shared local ceilings; a partially valid object is completed
 * from the defaults instead of disabling validation.
 */
export function imageLimitsFromProjections(projections: RemoteSession['projections']): ImageLimits {
  const raw = projections?.values?.imageLimits
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return DEFAULT_IMAGE_LIMITS
  const value = raw as Record<string, unknown>
  const positive = (candidate: unknown): candidate is number =>
    typeof candidate === 'number' && Number.isSafeInteger(candidate) && candidate > 0
  const mediaTypes = Array.isArray(value.mediaTypes)
    ? value.mediaTypes.filter(isImageMediaType)
    : []
  return {
    mediaTypes: mediaTypes.length === 0 ? DEFAULT_IMAGE_LIMITS.mediaTypes : mediaTypes,
    maxImagesPerMessage: positive(value.maxImagesPerMessage)
      ? value.maxImagesPerMessage : DEFAULT_IMAGE_LIMITS.maxImagesPerMessage,
    maxImageBytes: positive(value.maxImageBytes) ? value.maxImageBytes : DEFAULT_IMAGE_LIMITS.maxImageBytes,
    maxMessageImageBytes: positive(value.maxMessageImageBytes)
      ? value.maxMessageImageBytes : DEFAULT_IMAGE_LIMITS.maxMessageImageBytes,
    maxImageDimension: positive(value.maxImageDimension)
      ? value.maxImageDimension : DEFAULT_IMAGE_LIMITS.maxImageDimension,
    maxImagePixels: positive(value.maxImagePixels) ? value.maxImagePixels : DEFAULT_IMAGE_LIMITS.maxImagePixels,
  }
}

export function imageLimitsForSession(session: Pick<RemoteSession, 'projections'> | undefined): ImageLimits {
  return imageLimitsFromProjections(session?.projections)
}

/** Images always go through the inline image path; every other type is a file. */
export function classifyAttachmentFile(file: Pick<File, 'name' | 'type'>): AttachmentKind {
  return imageMediaTypeOf(file) === undefined ? 'file' : 'image'
}

export function sanitizeAttachmentName(name: string): string {
  const base = name.split(/[\\/]/u).pop() ?? name
  const clean = base.replace(CONTROL_CHARS, '').trim()
  return (clean.length === 0 ? 'attachment' : clean).slice(0, FILE_NAME_MAX)
}

export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  const units = ['KiB', 'MiB', 'GiB'] as const
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`
}

export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取文件失败。'))
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('读取文件失败。'))
    }
    reader.readAsDataURL(file)
  })
}

/** Strip the `data:...;base64,` prefix. Zero-byte files produce an empty payload. */
export function attachmentBase64(dataUrl: string): string {
  const comma = dataUrl.indexOf(',')
  if (!dataUrl.startsWith('data:') || comma < 0) throw new Error('附件编码无效。')
  const base64 = dataUrl.slice(comma + 1)
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(base64)) throw new Error('附件编码无效。')
  return base64
}

/** Read natural pixel dimensions from an image data URL before it is queued. */
export function readImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onerror = () => reject(new Error('无法解码这张图片。'))
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
    image.src = dataUrl
  })
}

export interface ImageCandidate {
  name: string
  mediaType: ImageMediaType
  bytes: number
  width: number
  height: number
}

/** Reject an image before it enters the tray; the Host re-validates on prompt. */
export function validateImageCandidate(
  candidate: ImageCandidate,
  current: { count: number; bytes: number },
  limits: ImageLimits,
): string | undefined {
  const label = candidate.name.length === 0 ? '图片' : candidate.name
  if (!limits.mediaTypes.includes(candidate.mediaType)) {
    return `“${label}”的格式不受支持，请选择 PNG、JPEG、WebP 或 GIF 图片。`
  }
  if (current.count >= limits.maxImagesPerMessage) {
    return `每条消息最多添加 ${limits.maxImagesPerMessage} 张图片。`
  }
  if (candidate.bytes <= 0) return `“${label}”是空文件，无法作为图片发送。`
  if (candidate.bytes > limits.maxImageBytes) {
    return `“${label}”超过单张图片 ${formatBytes(limits.maxImageBytes)} 的限制。`
  }
  if (current.bytes + candidate.bytes > limits.maxMessageImageBytes) {
    return `这些图片合计超过 ${formatBytes(limits.maxMessageImageBytes)} 的限制。`
  }
  if (candidate.width > limits.maxImageDimension || candidate.height > limits.maxImageDimension) {
    return `“${label}”的宽或高超过 ${limits.maxImageDimension} 像素。`
  }
  if (candidate.width * candidate.height > limits.maxImagePixels) {
    return `“${label}”的像素数量超过限制。`
  }
  return undefined
}

export function validateFileCandidate(name: string, bytes: number): string | undefined {
  const label = name.length === 0 ? '文件' : name
  if (bytes > MAX_FILE_BYTES) {
    return `“${label}”超过单个文件 ${formatBytes(MAX_FILE_BYTES)} 的上传上限。`
  }
  return undefined
}

export function attachmentReference(image: ChatImage): Record<string, unknown> {
  if (image.attachmentId === undefined) return {}
  return {
    attachmentId: image.attachmentId,
    ...(image.mediaType === undefined ? {} : { mediaType: image.mediaType }),
    ...(image.bytes === undefined ? {} : { bytes: image.bytes }),
    ...(image.width === undefined ? {} : { width: image.width }),
    ...(image.height === undefined ? {} : { height: image.height }),
    ...(image.name === undefined ? {} : { name: image.name }),
  }
}

/** Preview URL for an already-embedded image; history images may need an attachment read. */
export function chatImagePreviewUrl(image: ChatImage): string | undefined {
  if (image.url !== undefined && DATA_IMAGE_URL.test(image.url)) return image.url
  if (image.data !== undefined && image.mediaType !== undefined && isImageMediaType(image.mediaType)) {
    return `data:${image.mediaType};base64,${image.data}`
  }
  return undefined
}
