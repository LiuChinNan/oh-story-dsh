import { defineStore } from "@deepseek-ai/dsh-client-store";
import { DEFAULT_WORKBENCH_MODE, type UndispatchedCall, type WorkbenchMode } from "./file-activity.js";
import { applyUpdate, type FileBuffer, type Update, type WorkbenchMemory } from "./workbench-memory.js";

export const NO_UNDISPATCHED_CALLS: readonly UndispatchedCall[] = [];

export function createWorkbenchStore() {
  return defineStore({
    init: (): WorkbenchMemory => ({
      buffers: {},
      workbenchPreference: undefined,
      editorMode: "preview",
      storyPane: "studio",
      storyFilesOpen: false,
      storySidebarCollapsed: false,
      storyView: "overview",
      expanded: {},
      selected: undefined,
      workbench: DEFAULT_WORKBENCH_MODE,
      settledMutation: undefined,
      hydrated: false
    }),
    actions: {
      restore: (draft, memory: WorkbenchMemory | undefined) => {
        if (memory !== undefined) {
          Object.assign(draft, memory);
          // A save in flight belonged to the dropped instance; its completion never lands here.
          draft.buffers = Object.fromEntries(Object.entries(memory.buffers).map(([path, buffer]) => [path, { ...buffer, saving: undefined }]));
        }
        draft.hydrated = true;
      },
      setSettledMutation: (draft, value: string | undefined) => {
        draft.settledMutation = value;
      },
      setBuffers: (draft, update: Update<Record<string, FileBuffer>>) => {
        draft.buffers = applyUpdate(draft.buffers, update);
      },
      setWorkbenchPreference: (draft, update: Update<WorkbenchMemory["workbenchPreference"]>) => {
        draft.workbenchPreference = applyUpdate(draft.workbenchPreference, update);
      },
      setEditorMode: (draft, update: Update<WorkbenchMemory["editorMode"]>) => {
        draft.editorMode = applyUpdate(draft.editorMode, update);
      },
      setStoryPane: (draft, pane: WorkbenchMemory["storyPane"]) => { draft.storyPane = pane; },
      setStoryFilesOpen: (draft, open: boolean) => { draft.storyFilesOpen = open; },
      setStorySidebarCollapsed: (draft, collapsed: boolean) => { draft.storySidebarCollapsed = collapsed; },
      setStoryView: (draft, view: WorkbenchMemory["storyView"]) => { draft.storyView = view; },
      setExpanded: (draft, update: Update<Record<string, boolean>>) => {
        draft.expanded = applyUpdate(draft.expanded, update);
      },
      setSelected: (draft, update: Update<string | undefined>) => {
        draft.selected = applyUpdate(draft.selected, update);
      },
      setWorkbench: (draft, update: Update<WorkbenchMode>) => {
        draft.workbench = applyUpdate(draft.workbench, update);
      },
    }
  });
}
