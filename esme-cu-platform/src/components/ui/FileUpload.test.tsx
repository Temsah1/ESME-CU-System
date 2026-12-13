// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FileUpload } from './FileUpload';
import { BUCKET_POLICIES, validateBucketUpload } from '../../domain/uploads';

const PNG_HEAD = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);
const PDF_HEAD = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0, 0, 0, 0, 0, 0, 0, 0]);

describe('bucket upload domain policies', () => {
  it('rejects disallowed extensions, SVGs, and oversized files per bucket', () => {
    expect(
      validateBucketUpload('media', { name: 'logo.svg', type: 'image/svg+xml', size: 1024 }).ok
    ).toBe(false);
    expect(
      validateBucketUpload('media', { name: 'huge.png', type: 'image/png', size: BUCKET_POLICIES.media.maxBytes + 1 }).ok
    ).toBe(false);
    expect(
      validateBucketUpload('recruitment-cv', { name: 'cv.png', type: 'image/png', size: 1024 }).ok
    ).toBe(false);
    expect(
      validateBucketUpload('task-attachments', {
        name: 'archive.exe',
        type: 'application/x-msdownload',
        size: 1024,
      }).ok
    ).toBe(false);
    expect(
      validateBucketUpload('task-attachments', {
        name: 'report.pdf',
        type: 'application/pdf',
        size: BUCKET_POLICIES['task-attachments'].maxBytes + 1,
      }).ok
    ).toBe(false);
  });

  it('accepts valid files within MIME, signature, and byte caps', () => {
    expect(
      validateBucketUpload('media', { name: 'photo.png', type: 'image/png', size: 2048, head: PNG_HEAD }).ok
    ).toBe(true);
    expect(
      validateBucketUpload('task-attachments', { name: 'report.pdf', type: 'application/pdf', size: 4096, head: PDF_HEAD }).ok
    ).toBe(true);
    expect(
      validateBucketUpload('recruitment-cv', { name: 'resume.pdf', type: 'application/pdf', size: 4096, head: PDF_HEAD }).ok
    ).toBe(true);
  });
});

describe('FileUpload reusable component', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('rejects disallowed MIME/file types in UI and displays an accessible alert', async () => {
    const onUploaded = vi.fn();
    render(
      <FileUpload
        bucket="recruitment-cv"
        label="Upload CV"
        onUploaded={onUploaded}
      />
    );

    const input = screen.getByLabelText('Upload CV');
    const badFile = new File([new Uint8Array([1, 2, 3, 4])], 'malware.exe', {
      type: 'application/x-msdownload',
    });

    await userEvent.upload(input, badFile, { applyAccept: false });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/supports only/i);
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it('rejects oversized files in UI without calling upload', async () => {
    const onUploaded = vi.fn();
    render(
      <FileUpload
        bucket="recruitment-cv"
        label="Upload CV"
        onUploaded={onUploaded}
      />
    );

    const input = screen.getByLabelText('Upload CV');
    const oversized = new File([PDF_HEAD], 'big_cv.pdf', { type: 'application/pdf' });
    Object.defineProperty(oversized, 'size', { value: BUCKET_POLICIES['recruitment-cv'].maxBytes + 1024 });

    await userEvent.upload(input, oversized);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/exceeds the 5 MB limit/i);
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it('accepts valid files and emits upload result', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:mock/cv.pdf');
    const onUploaded = vi.fn();
    render(
      <FileUpload
        bucket="recruitment-cv"
        pathSegments={['applicant_1']}
        label="Upload CV"
        onUploaded={onUploaded}
      />
    );

    const input = screen.getByLabelText('Upload CV');
    const validCv = new File([PDF_HEAD], 'candidate_cv.pdf', { type: 'application/pdf' });

    await userEvent.upload(input, validCv);

    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(onUploaded.mock.calls[0][0]).toMatchObject({
      bucket: 'recruitment-cv',
      name: 'candidate_cv.pdf',
      mime: 'application/pdf',
      storageMode: 'local',
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
