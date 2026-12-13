import { ACCEPTED_EXTENSIONS, MAX_UPLOAD_BYTES, sniffKind } from './media';

/**
 * Pure upload validation & storage path rules, mirrored in `0022_storage_buckets.sql`.
 *
 * No React, DOM, or browser storage APIs are imported here so the rules can run in both
 * Vitest (Node) and browser upload widgets.
 */

export type StorageBucket = 'media' | 'task-attachments' | 'recruitment-cv';

export type BucketPolicy = {
  bucket: StorageBucket;
  maxBytes: number;
  allowedMimeTypes: readonly string[];
  allowedExtensions: readonly string[];
  signedUrlTtlSeconds: number;
  label: string;
};

export const BUCKET_POLICIES: Record<StorageBucket, BucketPolicy> = {
  media: {
    bucket: 'media',
    maxBytes: MAX_UPLOAD_BYTES, // 5 MB
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
    allowedExtensions: ACCEPTED_EXTENSIONS,
    signedUrlTtlSeconds: 3600,
    label: 'Media library image',
  },
  'task-attachments': {
    bucket: 'task-attachments',
    maxBytes: 10 * 1024 * 1024, // 10 MB
    allowedMimeTypes: [
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'text/plain',
      'application/zip',
      'application/x-zip-compressed',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
    allowedExtensions: ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.txt', '.zip', '.docx', '.xlsx'],
    signedUrlTtlSeconds: 3600,
    label: 'Task attachment',
  },
  'recruitment-cv': {
    bucket: 'recruitment-cv',
    maxBytes: 5 * 1024 * 1024, // 5 MB
    allowedMimeTypes: [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ],
    allowedExtensions: ['.pdf', '.doc', '.docx'],
    signedUrlTtlSeconds: 1800,
    label: 'Recruitment CV',
  },
};

export type BucketUploadInput = {
  name: string;
  type?: string;
  size: number;
  head?: Uint8Array;
};

export type BucketUploadVerdict =
  | { ok: true; extension: string; mime: string }
  | { ok: false; code: string; message: string };

const MIME_BY_EXTENSION: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain',
  '.zip': 'application/zip',
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

export function validateBucketUpload(bucket: StorageBucket, input: BucketUploadInput): BucketUploadVerdict {
  const policy = BUCKET_POLICIES[bucket];
  const name = (input.name ?? '').trim();
  if (!name) {
    return { ok: false, code: 'name_missing', message: 'Choose a file with a valid file name.' };
  }

  const ext = extensionOf(name);
  if (ext === '.svg') {
    return {
      ok: false,
      code: 'svg_refused',
      message: 'SVG files are not permitted because vector documents can embed scripts.',
    };
  }

  if (!policy.allowedExtensions.includes(ext)) {
    return {
      ok: false,
      code: 'extension_unsupported',
      message: `${policy.label} supports only: ${policy.allowedExtensions.join(', ')}.`,
    };
  }

  if (!Number.isFinite(input.size) || input.size <= 0) {
    return { ok: false, code: 'empty_file', message: 'The selected file is empty (0 bytes).' };
  }

  if (input.size > policy.maxBytes) {
    const limitMb = (policy.maxBytes / (1024 * 1024)).toFixed(0);
    const actualMb = (input.size / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      code: 'too_large',
      message: `File is ${actualMb} MB, which exceeds the ${limitMb} MB limit for ${policy.label}.`,
    };
  }

  const claimed = (input.type ?? '').toLowerCase().split(';')[0].trim();
  const normalizedClaimed = claimed === 'image/jpg' ? 'image/jpeg' : claimed;
  if (normalizedClaimed && !policy.allowedMimeTypes.includes(normalizedClaimed)) {
    return {
      ok: false,
      code: 'mime_unsupported',
      message: `MIME type "${claimed}" is not allowed in the ${bucket} bucket.`,
    };
  }

  if (bucket === 'media' && input.head && input.head.length >= 12) {
    const sniffed = sniffKind(input.head);
    if (!sniffed) {
      return {
        ok: false,
        code: 'signature_mismatch',
        message: 'File bytes do not match a valid PNG, JPEG, WebP, or GIF image.',
      };
    }
  }

  if (ext === '.pdf' && input.head && input.head.length >= 4) {
    const magic = String.fromCharCode(input.head[0], input.head[1], input.head[2], input.head[3]);
    if (magic !== '%PDF') {
      return {
        ok: false,
        code: 'signature_mismatch',
        message: 'File claims to be a PDF, but its header bytes do not start with %PDF.',
      };
    }
  }

  const mime = normalizedClaimed || MIME_BY_EXTENSION[ext] || 'application/octet-stream';
  return { ok: true, extension: ext, mime };
}

export function sanitizeFileName(name: string): string {
  const base = name.trim().replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return base || 'upload';
}

export function buildStoragePath(bucket: StorageBucket, segments: string[], fileName: string, uniquePrefix?: string): string {
  const cleanSegments = segments
    .map((s) => s.trim().replace(/[^a-zA-Z0-9_-]/g, ''))
    .filter(Boolean);
  const stamp = uniquePrefix ?? `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const safeName = sanitizeFileName(fileName);
  return [...cleanSegments, `${stamp}_${safeName}`].join('/');
}
