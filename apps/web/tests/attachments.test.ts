import { describe, expect, it } from 'vitest'
import {
  attachmentBase64,
  chatImagePreviewUrl,
  DEFAULT_IMAGE_LIMITS,
  formatBytes,
  imageLimitsFromProjections,
  imageMediaTypeOf,
  sanitizeAttachmentName,
  sniffImageMediaType,
  validateFileCandidate,
  validateImageCandidate,
} from '../src/lib/attachments'
import { appendLocalUser, foldHistory, type RawHistoryEntry } from '../src/lib/chat-reducer'
import type { ChatMessage } from '../src/lib/types'

describe('composer attachment limits', () => {
  it('reads Host imageLimits and completes missing fields from the shared defaults', () => {
    const limits = imageLimitsFromProjections({
      values: {
        imageLimits: {
          maxImageBytes: 2 * 1024 * 1024,
          maxImagesPerMessage: 2,
          mediaTypes: ['image/png', 'image/webp'],
        },
      },
    })
    expect(limits.maxImageBytes).toBe(2 * 1024 * 1024)
    expect(limits.maxImagesPerMessage).toBe(2)
    expect(limits.mediaTypes).toEqual(['image/png', 'image/webp'])
    expect(limits.maxMessageImageBytes).toBe(DEFAULT_IMAGE_LIMITS.maxMessageImageBytes)
    expect(limits.maxImagePixels).toBe(DEFAULT_IMAGE_LIMITS.maxImagePixels)
    expect(imageLimitsFromProjections(undefined)).toBe(DEFAULT_IMAGE_LIMITS)
  })

  it('resolves an image type from MIME hints, filenames and magic bytes', () => {
    expect(imageMediaTypeOf({ name: 'photo.JPG', type: '' })).toBe('image/jpeg')
    expect(imageMediaTypeOf({ name: 'scan.bin', type: 'image/webp' })).toBe('image/webp')
    expect(imageMediaTypeOf({ name: 'notes.txt', type: 'text/plain' })).toBeUndefined()
    expect(sniffImageMediaType('iVBORw0KGgoAAAANSUhEUg')).toBe('image/png')
    expect(sniffImageMediaType('/9j/4AAQSkZJRg')).toBe('image/jpeg')
    expect(sniffImageMediaType('R0lGODlhAQAB')).toBe('image/gif')
    expect(sniffImageMediaType('UklGRhIAAABXRUJQ')).toBe('image/webp')
    expect(sniffImageMediaType('JVBERi0x')).toBeUndefined()
  })

  it('rejects unsupported formats, oversized images and per-message budget overruns', () => {
    const limits = DEFAULT_IMAGE_LIMITS
    const image = { name: 'shot.png', mediaType: 'image/png' as const, bytes: 1024, width: 800, height: 600 }
    expect(validateImageCandidate(image, { count: 0, bytes: 0 }, limits)).toBeUndefined()
    expect(validateImageCandidate({ ...image, mediaType: 'image/bmp' as never }, { count: 0, bytes: 0 }, limits))
      .toContain('格式不受支持')
    expect(validateImageCandidate({ ...image, bytes: limits.maxImageBytes + 1 }, { count: 0, bytes: 0 }, limits))
      .toContain('超过单张图片')
    expect(validateImageCandidate(image, { count: limits.maxImagesPerMessage, bytes: 0 }, limits))
      .toContain(`最多添加 ${limits.maxImagesPerMessage} 张图片`)
    expect(validateImageCandidate(image, { count: 0, bytes: limits.maxMessageImageBytes }, limits))
      .toContain('合计超过')
    expect(validateImageCandidate({ ...image, width: limits.maxImageDimension + 1 }, { count: 0, bytes: 0 }, limits))
      .toContain('宽或高超过')
  })

  it('bounds ordinary files before they are read into memory', () => {
    expect(validateFileCandidate('report.pdf', 1024)).toBeUndefined()
    expect(validateFileCandidate('huge.bin', 64 * 1024 * 1024 + 1)).toContain('超过单个文件')
    expect(sanitizeAttachmentName('C:\\Users\\demo\\report\u0000.pdf')).toBe('report.pdf')
    expect(sanitizeAttachmentName('   ')).toBe('attachment')
    expect(formatBytes(1536)).toBe('1.5 KiB')
  })

  it('extracts base64 payloads and builds previews without trusting arbitrary URLs', () => {
    expect(attachmentBase64('data:image/png;base64,AAAA')).toBe('AAAA')
    expect(attachmentBase64('data:application/octet-stream;base64,')).toBe('')
    expect(() => attachmentBase64('https://example.com/x.png')).toThrow()
    expect(chatImagePreviewUrl({ url: 'data:image/png;base64,AAAA' })).toBe('data:image/png;base64,AAAA')
    expect(chatImagePreviewUrl({ mediaType: 'image/png', data: 'AAAA' })).toBe('data:image/png;base64,AAAA')
    expect(chatImagePreviewUrl({ attachmentId: 'sha256:abc' })).toBeUndefined()
    expect(chatImagePreviewUrl({ url: 'https://example.com/x.png' })).toBeUndefined()
  })
})

describe('transcript attachments', () => {
  it('keeps image and file blocks from user history', () => {
    const events: RawHistoryEntry[] = [{
      event: {
        type: 'user/message',
        seq: 1,
        time: 1,
        data: {
          message: {
            id: 'u1',
            source: { kind: 'user' },
            content: [
              { type: 'text', text: '看这两张图和这份报告' },
              { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=', name: 'shot.png', width: 2, height: 3 },
              {
                type: 'file',
                attachment: { attachmentId: 'sha256:' + 'a'.repeat(64), name: 'report.pdf', bytes: 10 },
              },
            ],
          },
        },
      },
    }]
    const items = foldHistory(events, 's1')
    expect(items).toHaveLength(1)
    const message = items[0] as ChatMessage
    expect(message.text).toBe('看这两张图和这份报告')
    expect(message.images?.[0]).toMatchObject({
      name: 'shot.png',
      mediaType: 'image/png',
      data: 'iVBORw0KGgo=',
      width: 2,
      height: 3,
    })
    expect(message.images?.[0]).not.toHaveProperty('attachmentId')
    expect(message.files).toEqual([{
      name: 'report.pdf',
      attachmentId: 'sha256:' + 'a'.repeat(64),
      bytes: 10,
    }])
  })

  it('keeps attachment-only prompts that carry no text', () => {
    const events: RawHistoryEntry[] = [{
      event: {
        type: 'user/message',
        seq: 2,
        time: 2,
        data: {
          message: {
            id: 'u2',
            source: { kind: 'user' },
            content: [{ type: 'image', attachmentId: 'sha256:' + 'b'.repeat(64), mediaType: 'image/jpeg' }],
          },
        },
      },
    }]
    const items = foldHistory(events, 's1')
    expect(items).toHaveLength(1)
    expect((items[0] as ChatMessage).text).toBe('')
    expect((items[0] as ChatMessage).images?.[0]?.attachmentId).toBe('sha256:' + 'b'.repeat(64))
  })

  it('inserts optimistic user rows with their attachments', () => {
    const items = appendLocalUser([], 's1', 'local:1', '', {
      images: [{ mediaType: 'image/png', url: 'data:image/png;base64,AAAA', name: 'a.png' }],
      files: [{ name: 'notes.txt', bytes: 12, uploading: true }],
    })
    expect(items).toHaveLength(1)
    const message = items[0] as ChatMessage
    expect(message.images).toHaveLength(1)
    expect(message.files?.[0]).toMatchObject({ name: 'notes.txt', uploading: true })
  })
})
