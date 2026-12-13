import type { QueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '../../../data/queryClient';
import type { CmsPersistedState, CmsRepository } from '../../../data/repositories/types';
import type { ContentRevision } from '../../../domain/publishing';
import type { MediaAsset, WebsiteContentConfig } from '../../../types';

export const CMS_STATE_QUERY_KEY = QUERY_KEYS.cmsState;
export const CMS_PUBLISHED_QUERY_KEY = QUERY_KEYS.cmsPublished;

export function fetchCmsState(repo: CmsRepository): Promise<CmsPersistedState> {
  return repo.loadState();
}

export function fetchPublishedCms(repo: CmsRepository): Promise<WebsiteContentConfig | null> {
  return repo.loadPublished();
}

export function invalidateCmsQueries(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: CMS_STATE_QUERY_KEY });
  void queryClient.invalidateQueries({ queryKey: CMS_PUBLISHED_QUERY_KEY });
}

export function persistCmsDraft(
  repo: CmsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  doc: WebsiteContentConfig,
  actorId?: string,
): void {
  if (!providerMode) return;
  void repo.saveDraft(doc, actorId).catch(() => {
    invalidateCmsQueries(queryClient);
  });
}

export function persistCmsPublish(
  repo: CmsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  published: WebsiteContentConfig,
  revision: ContentRevision,
  actorId: string,
  onProviderSaved: (savedRevision: ContentRevision) => void,
): void {
  if (!providerMode) return;
  void repo
    .publish(published, revision, actorId)
    .then((savedRevision) => {
      onProviderSaved(savedRevision);
      invalidateCmsQueries(queryClient);
    })
    .catch(() => {
      invalidateCmsQueries(queryClient);
    });
}

export function persistMediaCreate(
  repo: CmsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  asset: MediaAsset,
  actorId: string | undefined,
  onProviderSaved: (saved: MediaAsset) => void,
): void {
  if (!providerMode) return;
  void repo
    .saveMediaAsset(asset, actorId)
    .then((saved) => {
      onProviderSaved(saved);
      invalidateCmsQueries(queryClient);
    })
    .catch(() => {
      invalidateCmsQueries(queryClient);
    });
}

export function persistMediaReplace(
  repo: CmsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  assetId: string,
  next: MediaAsset,
): void {
  if (!providerMode) return;
  void repo.replaceMediaAsset(assetId, next).catch(() => {
    invalidateCmsQueries(queryClient);
  });
}

export function persistMediaRemove(
  repo: CmsRepository,
  queryClient: QueryClient,
  providerMode: boolean,
  assetId: string,
): void {
  if (!providerMode) return;
  void repo.removeMediaAsset(assetId).catch(() => {
    invalidateCmsQueries(queryClient);
  });
}
