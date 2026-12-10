import type {
  EditorGroup,
  EditorTabEntry,
  RecentWorkspaceItem,
  WorkbenchState,
  WorkspaceProfile,
  WorkspaceRootFolder,
} from '../types/editor';

const WORKBENCH_KEY = 'return.local.workbench.v4';

export const DEFAULT_PROFILES: WorkspaceProfile[] = [
  {
    id: 'profile-default',
    name: 'Default',
    keymapMode: 'standard',
    fontSize: 14,
    monolithMode: false,
    centeredLayout: false,
    wordWrap: false,
    minimap: true,
  },
  {
    id: 'profile-rust-systems',
    name: 'Rust Systems',
    keymapMode: 'vim',
    fontSize: 13,
    monolithMode: false,
    centeredLayout: false,
    wordWrap: false,
    minimap: true,
  },
  {
    id: 'profile-monolith-focus',
    name: 'Monolith Editorial',
    keymapMode: 'standard',
    fontSize: 15,
    monolithMode: true,
    centeredLayout: true,
    wordWrap: true,
    minimap: false,
  },
];

export const DEFAULT_ROOTS: WorkspaceRootFolder[] = [
  { id: 'root-main', name: 'return-workspace', prefix: '' },
];

export const DEFAULT_RECENT_WORKSPACES: RecentWorkspaceItem[] = [
  {
    id: 'ws-return',
    name: 'return (Rust + Tauri v2)',
    roots: ['return-workspace'],
    lastOpened: Date.now(),
    trusted: true,
  },
  {
    id: 'ws-sandbox',
    name: 'local-notes-sandbox',
    roots: ['notes', 'scripts'],
    lastOpened: Date.now() - 86_400_000,
    trusted: false,
  },
];

export function createDefaultWorkbenchState(initialFileIds: string[]): WorkbenchState {
  const initialTabs: EditorTabEntry[] = initialFileIds.slice(0, 3).map((id) => ({
    id,
    pinned: false,
    preview: false,
  }));

  return {
    monolithMode: false,
    centeredLayout: false,
    showMenuBar: true,
    showActivityBar: true,
    primarySidebarOpen: true,
    primaryActivity: 'explorer',
    secondarySidebarOpen: false,
    secondaryView: 'outline',
    panelPosition: 'bottom',
    gridLayout: 'single',
    groups: [
      {
        id: 'group-1',
        tabs: initialTabs,
        activeTabId: initialTabs[0]?.id ?? '__special__:welcome',
      },
    ],
    activeGroupId: 'group-1',
    workspaceTrusted: true,
    workspaceRoots: DEFAULT_ROOTS,
    activeProfileId: DEFAULT_PROFILES[0].id,
    profiles: DEFAULT_PROFILES,
    recentWorkspaces: DEFAULT_RECENT_WORKSPACES,
    completedWalkthroughSteps: ['step-theme'],
  };
}

export function loadLocalWorkbenchState(validFileIds: string[]): WorkbenchState {
  const fallback = createDefaultWorkbenchState(validFileIds);
  try {
    const raw = localStorage.getItem(WORKBENCH_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<WorkbenchState>;
    const validSet = new Set(validFileIds);

    const sanitizedGroups: EditorGroup[] = (parsed.groups ?? fallback.groups)
      .map((g) => {
        const tabs = (g.tabs ?? []).filter(
          (t) => t.id.startsWith('__special__:') || validSet.has(t.id)
        );
        const activeTabId =
          g.activeTabId &&
          (g.activeTabId.startsWith('__special__:') || validSet.has(g.activeTabId))
            ? g.activeTabId
            : tabs[0]?.id ?? null;
        return { id: g.id, tabs, activeTabId };
      })
      .filter((g) => Boolean(g.id));

    if (sanitizedGroups.length === 0) {
      sanitizedGroups.push(...fallback.groups);
    }
    if (sanitizedGroups.every((g) => g.tabs.length === 0) && validFileIds.length > 0) {
      sanitizedGroups[0].tabs = [{ id: validFileIds[0], pinned: false, preview: false }];
      sanitizedGroups[0].activeTabId = validFileIds[0];
    }

    const activeGroupId = sanitizedGroups.some((g) => g.id === parsed.activeGroupId)
      ? (parsed.activeGroupId as string)
      : sanitizedGroups[0].id;

    return {
      ...fallback,
      ...parsed,
      groups: sanitizedGroups,
      activeGroupId,
      profiles:
        parsed.profiles && parsed.profiles.length > 0 ? parsed.profiles : DEFAULT_PROFILES,
      workspaceRoots:
        parsed.workspaceRoots && parsed.workspaceRoots.length > 0
          ? parsed.workspaceRoots
          : DEFAULT_ROOTS,
      recentWorkspaces:
        parsed.recentWorkspaces && parsed.recentWorkspaces.length > 0
          ? parsed.recentWorkspaces
          : DEFAULT_RECENT_WORKSPACES,
    };
  } catch {
    return fallback;
  }
}

export function persistLocalWorkbenchState(state: WorkbenchState): void {
  try {
    localStorage.setItem(WORKBENCH_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Pure helper implementing VS Code preview/pinned tab insertion inside an editor group.
 */
export function openTabInGroup(
  group: EditorGroup,
  tabId: string,
  preview: boolean
): EditorGroup {
  const existing = group.tabs.find((t) => t.id === tabId);
  if (existing) {
    return {
      ...group,
      tabs: group.tabs.map((t) =>
        t.id === tabId ? { ...t, preview: preview ? t.preview : false } : t
      ),
      activeTabId: tabId,
    };
  }

  if (preview) {
    const previewIdx = group.tabs.findIndex((t) => t.preview && !t.pinned);
    if (previewIdx >= 0) {
      const nextTabs = [...group.tabs];
      nextTabs[previewIdx] = { id: tabId, pinned: false, preview: true };
      return { ...group, tabs: nextTabs, activeTabId: tabId };
    }
  }

  return {
    ...group,
    tabs: [...group.tabs, { id: tabId, pinned: false, preview }],
    activeTabId: tabId,
  };
}

export function togglePinTabInGroup(group: EditorGroup, tabId: string): EditorGroup {
  const target = group.tabs.find((t) => t.id === tabId);
  if (!target) return group;
  const toggled: EditorTabEntry = {
    ...target,
    pinned: !target.pinned,
    preview: target.pinned ? target.preview : false,
  };
  const rest = group.tabs.filter((t) => t.id !== tabId);
  const pinned = rest.filter((t) => t.pinned);
  const unpinned = rest.filter((t) => !t.pinned);
  const nextTabs = toggled.pinned ? [...pinned, toggled, ...unpinned] : [...pinned, toggled, ...unpinned];
  return { ...group, tabs: nextTabs };
}

export function closeTabInGroup(
  group: EditorGroup,
  tabId: string,
  forcePinned = false
): EditorGroup {
  const target = group.tabs.find((t) => t.id === tabId);
  if (!target) return group;
  if (target.pinned && !forcePinned) return group;
  const idx = group.tabs.findIndex((t) => t.id === tabId);
  const nextTabs = group.tabs.filter((t) => t.id !== tabId);
  let nextActive = group.activeTabId;
  if (group.activeTabId === tabId) {
    nextActive = nextTabs.length > 0 ? nextTabs[Math.min(idx, nextTabs.length - 1)].id : null;
  }
  return { ...group, tabs: nextTabs, activeTabId: nextActive };
}
