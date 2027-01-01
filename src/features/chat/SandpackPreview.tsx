// Sandpack-powered editor + live preview, gated behind VITE_USE_SANDPACK.
// When the flag is off, the existing iframe-based preview path is used unchanged.
import {
  SandpackProvider,
  SandpackCodeEditor,
  SandpackPreview as SandpackPreviewComponent,
  useSandpack,
} from "@codesandbox/sandpack-react";
import { useEffect, useMemo, useRef } from "react";
import type { SiteFile } from "../../utils/site-project";

export interface SandpackPreviewProps {
  files: SiteFile[];
  activeFile: string;
  onFileChange: (path: string, content: string) => void;
  template?: "static" | "react";
  readOnly?: boolean;
}

/** Inner component rendered inside SandpackProvider so useSandpack() has context. */
function SandpackInner({
  files,
  onFileChange,
  readOnly,
}: {
  files: SiteFile[];
  onFileChange: (path: string, content: string) => void;
  readOnly?: boolean;
}) {
  const { sandpack } = useSandpack();
  const isPropUpdate = useRef(false);
  const lastSyncedFiles = useRef<Record<string, string>>({});

  // Remember what we last sent to Sandpack, so we only sync back genuine
  // user edits from the Sandpack editor (not our own prop-driven updates).
  useEffect(() => {
    const sent: Record<string, string> = {};
    files.forEach((f) => {
      sent["/" + f.path] = f.content;
    });
    lastSyncedFiles.current = sent;
  }, [files]);

  // Sync user edits from Sandpack back to our file model.
  useEffect(() => {
    if (isPropUpdate.current) {
      isPropUpdate.current = false;
      return;
    }

    const currentFiles: Record<string, string> = {};
    for (const [path, file] of Object.entries(sandpack.files)) {
      currentFiles[path] =
        typeof file === "string" ? file : (file as { code?: string }).code ?? "";
    }

    const lastSent = lastSyncedFiles.current;
    const changes: Array<[string, string]> = [];
    for (const [path, content] of Object.entries(currentFiles)) {
      if (lastSent[path] !== content) {
        changes.push([path, content]);
      }
    }

    if (changes.length > 0) {
      for (const [path, content] of changes) {
        const ourPath = path.startsWith("/") ? path.slice(1) : path;
        onFileChange(ourPath, content);
      }
      lastSyncedFiles.current = currentFiles;
    }
  }, [sandpack.files, files, onFileChange]);

  // Mark prop-driven updates so the sync effect above skips them.
  useEffect(() => {
    isPropUpdate.current = true;
  }, [files]);

  return (
    <div className="flex flex-col h-full w-full bg-surface">
      <SandpackCodeEditor
        showLineNumbers
        showInlineErrors
        readOnly={readOnly}
      />
      <div className="flex-1">
        <SandpackPreviewComponent />
      </div>
    </div>
  );
}

export function SandpackPreview({
  files,
  activeFile,
  onFileChange,
  template = "static",
  readOnly = false,
}: SandpackPreviewProps) {
  const sandpackFiles = useMemo(() => {
    const mapped: Record<string, string | { code: string }> = {};
    files.forEach((f) => {
      mapped["/" + f.path] = { code: f.content };
    });
    return mapped;
  }, [files]);

  return (
    <SandpackProvider
      files={sandpackFiles}
      template={template}
      options={{
        activeFile: "/" + activeFile,
        autorun: true,
        autoReload: true,
      }}
      theme="dark"
    >
      <SandpackInner files={files} onFileChange={onFileChange} readOnly={readOnly} />
    </SandpackProvider>
  );
}
