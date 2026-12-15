import JSZip from 'jszip';
import type { VideoProject } from '../types/project';
import { loadMediaFile, saveMediaFile } from './opfs';
import { saveProject } from './db';

export async function exportRawProjectBundle(project: VideoProject): Promise<void> {
  const zip = new JSZip();
  zip.file('project.json', JSON.stringify(project, null, 2));

  const mediaFolder = zip.folder('media');
  if (mediaFolder) {
    for (const asset of project.assets) {
      const file = await loadMediaFile(project.id, asset.id);
      mediaFolder.file(`${asset.id}.bin`, file);
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const safeName = project.name.replace(/[^a-z0-9-_]+/gi, '_') || 'project';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.vproj`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importRawProjectBundle(file: File): Promise<VideoProject> {
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('project.json');
  if (!manifestFile) {
    throw new Error('Invalid .vproj archive: missing project.json');
  }

  const parsed = JSON.parse(await manifestFile.async('text')) as VideoProject;
  const newProjectId = crypto.randomUUID();
  const assetIdMap = new Map<string, string>();
  const restoredAssets = [];

  for (const asset of parsed.assets) {
    const newAssetId = crypto.randomUUID();
    assetIdMap.set(asset.id, newAssetId);
    const mediaEntry = zip.file(`media/${asset.id}.bin`);
    if (mediaEntry) {
      const mediaBlob = await mediaEntry.async('blob');
      const opfsPath = await saveMediaFile(newProjectId, newAssetId, mediaBlob);
      restoredAssets.push({ ...asset, id: newAssetId, opfsPath });
    }
  }

  const importedProject: VideoProject = {
    ...parsed,
    id: newProjectId,
    name: `${parsed.name} (Imported)`,
    updatedAt: Date.now(),
    assets: restoredAssets,
    clips: parsed.clips.map((clip) => ({
      ...clip,
      id: crypto.randomUUID(),
      assetId: assetIdMap.get(clip.assetId) ?? clip.assetId,
    })),
  };

  return saveProject(importedProject);
}