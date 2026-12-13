import { useEffect, useMemo, useState } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { RepositoryBundle } from '../../../data/repositories/types';
import { REFERENCE_WEBSITE_CONTENT } from '../../../data/referenceContent';
import { CapabilityError, type Capability } from '../../../domain/roles';
import type { AuditLogItem, MediaAsset, User, WebsiteContentConfig } from '../../../types';
import {
  CMS_PUBLISHED_QUERY_KEY,
  CMS_STATE_QUERY_KEY,
  fetchCmsState,
  fetchPublishedCms,
  persistCmsDraft,
  persistCmsPublish,
  persistMediaCreate,
  persistMediaRemove,
  persistMediaReplace,
} from '../api/cmsApi';
import {
  addToLibrary,
  changedPaths,
  decideDelete,
  mergeWithBundledAssets,
  publishDraft,
  replaceAsset,
  restoreRevision,
  summarizeChanges,
  unresolvedSlots,
  validateContentDocument,
  validateUpload,
  type ContentRevision,
  type UploadInput,
} from '../domain/cmsHelpers';

export interface UseCmsFeatureOptions {
  repositories: RepositoryBundle;
  queryClient: QueryClient;
  providerActive: boolean;
  currentUser: User | null;
  readInitialDraft: () => WebsiteContentConfig;
  readInitialPublished: () => WebsiteContentConfig;
  readInitialRevisions: () => ContentRevision[];
  readInitialMedia: () => MediaAsset[];
  persistLocalDraft: (doc: WebsiteContentConfig) => void;
  persistLocalPublished: (doc: WebsiteContentConfig) => void;
  persistLocalRevisions: (revs: ContentRevision[]) => void;
  persistLocalMedia: (assets: MediaAsset[]) => void;
  guard: (capability: Capability, target?: { id?: string; committeeId?: string }) => void;
  logAction: (action: string, targetType: AuditLogItem['targetType'], targetId: string, details: string) => void;
}

export function useCmsFeature({
  repositories,
  queryClient,
  providerActive,
  currentUser,
  readInitialDraft,
  readInitialPublished,
  readInitialRevisions,
  readInitialMedia,
  persistLocalDraft,
  persistLocalPublished,
  persistLocalRevisions,
  persistLocalMedia,
  guard,
  logAction,
}: UseCmsFeatureOptions) {
  const [websiteContent, setWebsiteContent] = useState<WebsiteContentConfig>(readInitialDraft);
  const [publishedContent, setPublishedContent] = useState<WebsiteContentConfig>(readInitialPublished);
  const [contentRevisions, setContentRevisions] = useState<ContentRevision[]>(readInitialRevisions);
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>(readInitialMedia);

  useEffect(() => {
    persistLocalDraft(websiteContent);
  }, [websiteContent, persistLocalDraft]);
  useEffect(() => {
    persistLocalPublished(publishedContent);
  }, [publishedContent, persistLocalPublished]);
  useEffect(() => {
    persistLocalRevisions(contentRevisions);
  }, [contentRevisions, persistLocalRevisions]);
  useEffect(() => {
    persistLocalMedia(mediaAssets);
  }, [mediaAssets, persistLocalMedia]);

  // Public visitors on `/` load published copy from Postgres when Supabase is configured.
  const publishedQuery = useQuery({
    queryKey: CMS_PUBLISHED_QUERY_KEY,
    queryFn: () => fetchPublishedCms(repositories.cms),
    enabled: repositories.mode === 'provider',
  });

  useEffect(() => {
    if (repositories.mode === 'provider' && publishedQuery.data) {
      setPublishedContent(publishedQuery.data);
      if (!providerActive) {
        setWebsiteContent(publishedQuery.data);
      }
    }
  }, [repositories.mode, publishedQuery.data, providerActive]);

  const cmsStateQuery = useQuery({
    queryKey: CMS_STATE_QUERY_KEY,
    queryFn: () => fetchCmsState(repositories.cms),
    enabled: providerActive,
  });

  useEffect(() => {
    if (providerActive && cmsStateQuery.data) {
      if (cmsStateQuery.data.published) setPublishedContent(cmsStateQuery.data.published);
      if (cmsStateQuery.data.draft) setWebsiteContent(cmsStateQuery.data.draft);
      if (cmsStateQuery.data.revisions.length > 0) setContentRevisions(cmsStateQuery.data.revisions);
      setMediaAssets(cmsStateQuery.data.media);
    }
  }, [providerActive, cmsStateQuery.data]);

  const mediaLibrary: MediaAsset[] = useMemo(() => mergeWithBundledAssets(mediaAssets), [mediaAssets]);
  const assetIsHeld = (assetId: string) => mediaLibrary.some((asset) => asset.id === assetId);
  const unpublishedChanges = changedPaths(publishedContent, websiteContent);

  const updateWebsiteContent = (updates: Partial<WebsiteContentConfig>) => {
    guard('cms.settings.global');
    const { doc, notes, recognized } = validateContentDocument({ ...websiteContent, ...updates });
    if (!recognized) return;
    setWebsiteContent(doc);
    persistCmsDraft(repositories.cms, queryClient, repositories.mode === 'provider', doc, currentUser?.id);
    if (notes.length > 0) {
      logAction(
        `Saved Website Content Draft (${notes.length} field(s) refused)`,
        'cms',
        'website_config',
        `Modified public page content in this browser. Refused: ${notes.join(' ')}`,
      );
      return;
    }
    logAction('Saved Website Content Draft', 'cms', 'website_config', 'Modified public page content in this browser');
  };

  const publishWebsiteContent = (label = '') => {
    guard('cms.content.publish');
    if (!currentUser) throw new CapabilityError('cms.content.publish');
    const outcome = publishDraft({
      draft: websiteContent,
      published: publishedContent,
      revisions: contentRevisions,
      actor: { id: currentUser.id, name: currentUser.name },
      label,
      now: new Date().toISOString(),
      id: `rev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    });
    if (!outcome.ok) throw new Error(outcome.refusal);
    setPublishedContent(outcome.published);
    setContentRevisions(outcome.revisions);
    persistCmsPublish(
      repositories.cms,
      queryClient,
      repositories.mode === 'provider',
      outcome.published,
      outcome.revision,
      currentUser.id,
      (savedRev) =>
        setContentRevisions((prev) => prev.map((r) => (r.id === outcome.revision.id ? savedRev : r))),
    );
    const unresolved = unresolvedSlots(outcome.published, assetIsHeld);
    const detail = `Live page updated: ${summarizeChanges(outcome.revision.changes)}`;
    logAction(
      'Published Website Content',
      'cms',
      'website_config',
      unresolved.length > 0
        ? `${detail}. ${unresolved.length} slot(s) name a picture this device does not hold and will show the asset shipped with the build: ${unresolved.join(', ')}.`
        : detail,
    );
    return { revision: outcome.revision, notes: outcome.notes, unresolvedSlots: unresolved };
  };

  const discardWebsiteDraft = () => {
    guard('cms.settings.global');
    const pending = changedPaths(publishedContent, websiteContent);
    if (pending.length === 0) return { discarded: 0 };
    setWebsiteContent(publishedContent);
    persistCmsDraft(
      repositories.cms,
      queryClient,
      repositories.mode === 'provider',
      publishedContent,
      currentUser?.id,
    );
    logAction(
      'Discarded Website Draft',
      'cms',
      'website_config',
      `Dropped ${pending.length} unpublished field(s): ${summarizeChanges(pending)}`,
    );
    return { discarded: pending.length };
  };

  const restoreContentRevision = (revisionId: string) => {
    guard('cms.content.publish');
    if (!currentUser) throw new CapabilityError('cms.content.publish');
    const outcome = restoreRevision({
      revisions: contentRevisions,
      published: publishedContent,
      revisionId,
      actor: { id: currentUser.id, name: currentUser.name },
      now: new Date().toISOString(),
      id: `rev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    });
    if (!outcome.ok) throw new Error(outcome.refusal);
    setPublishedContent(outcome.published);
    setContentRevisions(outcome.revisions);
    persistCmsPublish(
      repositories.cms,
      queryClient,
      repositories.mode === 'provider',
      outcome.published,
      outcome.revision,
      currentUser.id,
      (savedRev) =>
        setContentRevisions((prev) => prev.map((r) => (r.id === outcome.revision.id ? savedRev : r))),
    );
    logAction(
      'Restored Website Revision',
      'cms',
      'website_config',
      `Rolled the live page back to revision ${revisionId}. Recorded as ${outcome.revision.id}.`,
    );
    return {
      revision: outcome.revision,
      notes: outcome.notes,
      unresolvedSlots: unresolvedSlots(outcome.published, assetIsHeld),
    };
  };

  const addMediaAsset = (input: UploadInput, details: { id: string; src: string; addedAt?: string }) => {
    guard('cms.media.manage');
    const accepted = validateUpload(input);
    if (!accepted.ok) throw new Error(accepted.message);
    const added = addToLibrary(mediaAssets, accepted, {
      id: details.id,
      src: details.src,
      addedAt: details.addedAt ?? new Date().toISOString(),
    });
    if (added.refusal) throw new Error(added.refusal);
    setMediaAssets(added.library);
    const createdAsset = added.asset!;
    persistMediaCreate(
      repositories.cms,
      queryClient,
      repositories.mode === 'provider',
      createdAsset,
      currentUser?.id,
      (savedAsset) => setMediaAssets((prev) => prev.map((a) => (a.id === createdAsset.id ? savedAsset : a))),
    );
    logAction(
      'Added Media Asset',
      'cms',
      createdAsset.id,
      `Filed ${createdAsset.name} in the media library.`,
    );
    return createdAsset;
  };

  const replaceMediaAsset = (assetId: string, input: UploadInput, src: string) => {
    guard('cms.media.manage');
    const accepted = validateUpload(input);
    if (!accepted.ok) throw new Error(accepted.message);
    const replaced = replaceAsset(mediaAssets, assetId, accepted, src);
    if (replaced.refusal) throw new Error(replaced.refusal);
    setMediaAssets(replaced.library);
    const updatedAsset = replaced.library.find((asset) => asset.id === assetId)!;
    persistMediaReplace(repositories.cms, queryClient, repositories.mode === 'provider', assetId, updatedAsset);
    logAction(
      'Replaced Media Asset',
      'cms',
      assetId,
      `Replaced the picture behind ${assetId} in place. Slots that use it were not changed.`,
    );
    return updatedAsset;
  };

  const deleteMediaAsset = (assetId: string) => {
    guard('cms.media.manage');
    const asset = mediaAssets.find((entry) => entry.id === assetId);
    if (!asset) throw new Error('That asset is not in this device library, so there is nothing to delete.');
    const decision = decideDelete(asset, [publishedContent, websiteContent]);
    if (!decision.allowed) throw new Error(decision.reasons.join(' '));
    setMediaAssets(mediaAssets.filter((entry) => entry.id !== assetId));
    persistMediaRemove(repositories.cms, queryClient, repositories.mode === 'provider', assetId);
    logAction('Deleted Media Asset', 'cms', assetId, `Removed ${asset.name} from the media library. No slot pointed at it.`);
  };

  const setImageSlot = (slotId: string, assetId: string | null) => {
    guard('cms.settings.global');
    const images = { ...(websiteContent.images ?? {}) };
    if (assetId === null) delete images[slotId];
    else {
      const asset = mediaLibrary.find((entry) => entry.id === assetId);
      if (!asset) throw new Error('That picture is not in the library on this device, so a slot cannot be pointed at it.');
      images[slotId] = {
        assetId,
        ...(asset.alt === '' ? {} : { alt: asset.alt }),
        ...(asset.caption ? { caption: asset.caption } : {}),
      };
    }
    updateWebsiteContent({ images });
  };

  const resetCmsToReference = () => {
    setWebsiteContent(REFERENCE_WEBSITE_CONTENT);
    setPublishedContent(REFERENCE_WEBSITE_CONTENT);
    setContentRevisions([]);
    setMediaAssets([]);
  };

  return {
    websiteContent,
    setWebsiteContent,
    publishedContent,
    setPublishedContent,
    contentRevisions,
    setContentRevisions,
    mediaAssets,
    setMediaAssets,
    mediaLibrary,
    unpublishedChanges,
    updateWebsiteContent,
    publishWebsiteContent,
    discardWebsiteDraft,
    restoreContentRevision,
    addMediaAsset,
    replaceMediaAsset,
    deleteMediaAsset,
    setImageSlot,
    resetCmsToReference,
  };
}
