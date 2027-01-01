// Sandpack-powered editor + live preview, gated behind VITE_USE_SANDPACK.
// When the flag is off, the existing iframe-based preview path is used unchanged.
import { SandpackProvider, CodeEditor, Preview, useSandpack } from "@codesandbox/sandpack-react";
import { useEffect, useMemo, useRef } from "react";
import type { SiteFile } from "../../utils/site-project";

export interface SandpackPreviewProps {
  files: SiteFile[];
  activeFile: string;
  onFileChange: (path: string, content: string) => void;
  template?: "static" | "react";
  readOnly?: boolean;
}

export function SandpackPreview({
  files,
  activeFile,
  onFileChange,
  template = "static",
  readOnly = false,
}: SandpackPreviewProps) {
  const { sandpack } = useSandpack();
  // Set to true when our `files` prop changes so we don't sync our own
  // updates back out of Sandpack (prevents update loops).
  const isPropUpdate = useRef(false);
  const lastSyncedFiles = useRef<Record<string, string>>({});

  const sandpackFiles = useMemo(() => {
    const mapped: Record<string, string | { code: string }> = {};
    files.forEach((f) => {
      mapped["/" + f.path] = { code: f.content };
    });
    return mapped;
  }, [files]);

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
    <SandpackProvider
      files={sandpackFiles}
      template={template}
      options={{
        activeFile: "/" + activeFile,
        autorun: true,
        autoReload: true,
        readOnly,
        showTabs: false,
        showLineNumbers: true,
        showInlineErrors: true,
        showConsole: false,
        showConsoleButton: false,
        showRefreshButton: false,
        wrapContent: false,
        resizablePanels: false,
        layout: "preview",
      }}
      theme="dark"
    >
      <div className="flex flex-col h-full w-full bg-surface">
        <CodeEditor />
        <Preview className="flex-1" />
      </div>
    </SandpackProvider>
  );
}
