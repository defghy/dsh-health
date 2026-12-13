async function chooseFiles(options?: OpenFilePickerOptions): Promise<File[]> {
  const handles = await window.showOpenFilePicker(options)
  return Promise.all(handles.map(handle => handle.getFile()))
}

async function chooseDir(): Promise<File[]> {
  if (typeof window.showDirectoryPicker !== 'function') {
    throw new DOMException('Directory picker is unavailable', 'NotSupportedError')
  }
  const directory = await window.showDirectoryPicker({ mode: 'read' })
  const files: File[] = []
  await collectFiles(directory, files)
  return files
}

/** 递归读取目录及子目录中的文件。 */
async function collectFiles(directory: FileSystemDirectoryHandle, files: File[]): Promise<void> {
  for await (const entry of directory.values()) {
    if (entry.kind === 'directory') {
      await collectFiles(entry, files)
    } else {
      files.push(await entry.getFile())
    }
  }
}

export function useMedFiles() {
  return { chooseFiles, chooseDir }
}
