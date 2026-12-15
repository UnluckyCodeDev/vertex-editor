async function getProjectDir(projectId: string, create = true) {
  const root = await navigator.storage.getDirectory();
  const projectsDir = await root.getDirectoryHandle('projects', { create });
  return projectsDir.getDirectoryHandle(projectId, { create });
}

export async function saveMediaFile(
  projectId: string,
  assetId: string,
  file: Blob
): Promise<string> {
  const dir = await getProjectDir(projectId, true);
  const fileName = `${assetId}.bin`;
  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(file);
  await writable.close();
  return `${projectId}/${fileName}`;
}

export async function loadMediaFile(
  projectId: string,
  assetId: string
): Promise<File> {
  const dir = await getProjectDir(projectId, false);
  const fileHandle = await dir.getFileHandle(`${assetId}.bin`, { create: false });
  return fileHandle.getFile();
}

export async function deleteProjectMediaDir(projectId: string): Promise<void> {
  try {
    const root = await navigator.storage.getDirectory();
    const projectsDir = await root.getDirectoryHandle('projects', { create: false });
    await projectsDir.removeEntry(projectId, { recursive: true });
  } catch {
    // Directory may not exist if no media was uploaded yet
  }
}