import { upgradeContentDocument, validateContentDocument } from '../../../domain/cms';
import {
  changedPaths,
  normalizeRevisionList,
  publishDraft,
  restoreRevision,
  summarizeChanges,
  unresolvedSlots,
  type ContentRevision,
} from '../../../domain/publishing';
import {
  addToLibrary,
  bundledAssets,
  decideDelete,
  normalizeAssetList,
  replaceAsset,
  validateUpload,
  type UploadInput,
} from '../../../domain/media';
import type { MediaAsset } from '../../../types';

export {
  upgradeContentDocument,
  validateContentDocument,
  changedPaths,
  normalizeRevisionList,
  publishDraft,
  restoreRevision,
  summarizeChanges,
  unresolvedSlots,
  addToLibrary,
  bundledAssets,
  decideDelete,
  normalizeAssetList,
  replaceAsset,
  validateUpload,
  type ContentRevision,
  type UploadInput,
};

export function mergeWithBundledAssets(libraryAssets: MediaAsset[]): MediaAsset[] {
  return [...bundledAssets(), ...libraryAssets];
}
