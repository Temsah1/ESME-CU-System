import { getSupabaseClient } from '../lib/supabaseClient';
import {
  BUCKET_POLICIES,
  buildStoragePath,
  validateBucketUpload,
  type StorageBucket,
} from '../domain/uploads';

export type BucketUploadResult = {
  bucket: StorageBucket;
  path: string;
  signedUrl: string;
  name: string;
  mime: string;
  bytes: number;
  storageMode: 'supabase' | 'local';
};

export async function readFileHead(file: File, byteCount = 16): Promise<Uint8Array> {
  if (typeof file.slice === 'function') {
    const slice = file.slice(0, byteCount);
    if (typeof slice.arrayBuffer === 'function') {
      const buffer = await slice.arrayBuffer();
      return new Uint8Array(buffer);
    }
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsArrayBuffer(file.slice(0, byteCount));
  });
}

/**
 * Validates and uploads a file to the configured Supabase Storage bucket using short-lived
 * signed URLs, or creates a local `blob:` preview URL in local development fallback mode.
 */
export async function uploadToStorageBucket(
  bucket: StorageBucket,
  file: File,
  pathSegments: string[]
): Promise<BucketUploadResult> {
  const head = await readFileHead(file);
  const verdict = validateBucketUpload(bucket, {
    name: file.name,
    type: file.type,
    size: file.size,
    head,
  });

  if (!verdict.ok) {
    throw new Error(verdict.message);
  }

  const path = buildStoragePath(bucket, pathSegments, file.name);
  const policy = BUCKET_POLICIES[bucket];
  const supabase = getSupabaseClient();

  if (supabase) {
    const { error: uploadError } = await supabase.storage.from(bucket).upload(path, file, {
      contentType: verdict.mime,
      upsert: false,
    });
    if (uploadError) {
      throw new Error(uploadError.message || `Upload to ${bucket} failed.`);
    }

    const { data: signed, error: signError } = await supabase.storage
      .from(bucket)
      .createSignedUrl(path, policy.signedUrlTtlSeconds);
    if (signError || !signed?.signedUrl) {
      throw new Error(signError?.message || `Could not generate signed URL for ${bucket}.`);
    }

    return {
      bucket,
      path,
      signedUrl: signed.signedUrl,
      name: file.name,
      mime: verdict.mime,
      bytes: file.size,
      storageMode: 'supabase',
    };
  }

  const localUrl = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : `blob:local/${path}`;
  return {
    bucket,
    path,
    signedUrl: localUrl,
    name: file.name,
    mime: verdict.mime,
    bytes: file.size,
    storageMode: 'local',
  };
}

export async function createBucketSignedUrl(bucket: StorageBucket, path: string): Promise<string> {
  const supabase = getSupabaseClient();
  if (!supabase) return path;
  const ttl = BUCKET_POLICIES[bucket].signedUrlTtlSeconds;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, ttl);
  if (error || !data?.signedUrl) {
    throw new Error(error?.message || `Could not create signed URL for ${bucket}/${path}.`);
  }
  return data.signedUrl;
}
