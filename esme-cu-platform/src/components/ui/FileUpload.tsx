import React, { useId, useState } from 'react';
import { Upload, Loader2, AlertCircle } from 'lucide-react';
import { BUCKET_POLICIES, validateBucketUpload, type StorageBucket } from '../../domain/uploads';
import { readFileHead, uploadToStorageBucket, type BucketUploadResult } from '../../storage/buckets';

export interface FileUploadProps {
  bucket: StorageBucket;
  pathSegments?: string[];
  label: string;
  buttonText?: string;
  helperText?: string;
  disabled?: boolean;
  className?: string;
  /**
   * Optional custom file handler (e.g. MediaLibrary's pre-commit description modal).
   * When omitted, `FileUpload` uploads to `bucket` and invokes `onUploaded`.
   */
  onValidatedFile?: (file: File, head: Uint8Array) => void | Promise<void>;
  /** When true, passes `(file, head)` to `onValidatedFile` so the caller modal can display byte errors. */
  stageBeforeValidate?: boolean;
  onUploaded?: (result: BucketUploadResult) => void;
  onError?: (message: string) => void;
}

/**
 * Reusable Storage upload control enforced across `media`, `task-attachments`, and `recruitment-cv`.
 * Rejects disallowed file types, SVGs, empty files, and oversized files before any network write.
 */
export const FileUpload: React.FC<FileUploadProps> = ({
  bucket,
  pathSegments = [],
  label,
  buttonText,
  helperText,
  disabled = false,
  className = '',
  onValidatedFile,
  stageBeforeValidate = false,
  onUploaded,
  onError,
}) => {
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const policy = BUCKET_POLICIES[bucket];

  const handleChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setError(null);
    setBusy(true);
    try {
      const head = await readFileHead(file);
      if (stageBeforeValidate && onValidatedFile) {
        await onValidatedFile(file, head);
        return;
      }
      const check = validateBucketUpload(bucket, {
        name: file.name,
        type: file.type,
        size: file.size,
        head,
      });
      if (!check.ok) {
        setError(check.message);
        onError?.(check.message);
        return;
      }

      if (onValidatedFile) {
        await onValidatedFile(file, head);
      } else {
        const result = await uploadToStorageBucket(bucket, file, pathSegments);
        onUploaded?.(result);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upload failed.';
      setError(message);
      onError?.(message);
    } finally {
      setBusy(false);
    }
  };

  const maxMb = Math.round(policy.maxBytes / (1024 * 1024));

  return (
    <div className={className}>
      <label
        htmlFor={inputId}
        className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
          disabled || busy
            ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
            : 'bg-brand text-white hover:bg-brand-hover cursor-pointer shadow-sm'
        }`}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Upload className="w-4 h-4" aria-hidden />}
        <span>{buttonText ?? label}</span>
        <input
          id={inputId}
          type="file"
          accept={policy.allowedExtensions.join(',')}
          aria-label={label}
          disabled={disabled || busy}
          onChange={handleChange}
          className="sr-only"
        />
      </label>

      {helperText !== undefined ? (
        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">{helperText}</p>
      ) : (
        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          Accepted: {policy.allowedExtensions.join(', ')} · Max {maxMb} MB
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
};
