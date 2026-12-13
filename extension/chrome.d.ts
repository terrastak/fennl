// The few Chrome extension APIs the Fennl extension uses (phase E5), typed by hand rather than
// adding a package for them. See developer.chrome.com/docs/extensions/reference.

declare namespace chrome {
  namespace storage {
    interface StorageArea {
      get(keys: string | string[]): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
    }
    const local: StorageArea;
    /** Kept until the browser closes; only the extension's own pages can read it. */
    const session: StorageArea;
  }
  namespace tabs {
    interface Tab {
      id?: number;
      url?: string;
    }
    function create(properties: { url: string; active?: boolean }): Promise<Tab>;
    function remove(tabId: number): Promise<void>;
    function get(tabId: number): Promise<Tab & { status?: string }>;
    const onUpdated: {
      addListener(listener: (tabId: number, change: { status?: string }) => void): void;
      removeListener(listener: (tabId: number, change: { status?: string }) => void): void;
    };
    function update(tabId: number, properties: { url: string }): Promise<Tab>;
    function query(query: {
      active?: boolean;
      currentWindow?: boolean;
      url?: string;
    }): Promise<Tab[]>;
  }
  namespace scripting {
    interface InjectionResult<T> {
      result?: T;
    }
    function executeScript<T>(injection: {
      target: { tabId: number };
      func: () => T;
    }): Promise<InjectionResult<Awaited<T>>[]>;
    function executeScript(injection: {
      target: { tabId: number };
      files: string[];
    }): Promise<InjectionResult<unknown>[]>;
  }
  /** The toolbar button (U60): whether it's pinned. Chrome 91+, Edge, Firefox 116+; not Safari. */
  namespace action {
    const getUserSettings: (() => Promise<{ isOnToolbar: boolean }>) | undefined;
  }
  namespace permissions {
    interface Permissions {
      origins?: string[];
    }
    function contains(permissions: Permissions): Promise<boolean>;
    function request(permissions: Permissions): Promise<boolean>;
  }
  namespace alarms {
    interface Alarm {
      name: string;
    }
    function create(
      name: string,
      info: { delayInMinutes?: number; periodInMinutes?: number },
    ): Promise<void>;
    function get(name: string): Promise<Alarm | undefined>;
    const onAlarm: { addListener(listener: (alarm: Alarm) => void): void };
  }
  /** Right-click menu items (Chrome's contextMenus; Firefox and Safari take the same calls). */
  namespace contextMenus {
    interface OnClickData {
      menuItemId: string | number;
      linkUrl?: string;
    }
    function create(properties: { id: string; title: string; contexts: string[] }): void;
    function removeAll(): Promise<void>;
    const onClicked: { addListener(listener: (info: OnClickData) => void): void };
  }
  namespace runtime {
    interface MessageSender {
      tab?: tabs.Tab;
      url?: string;
    }
    /** Undefined once this copy of a script is cut off from the extension (switched off, updated). */
    const id: string | undefined;
    function getManifest(): { version: string };
    /** The page opened when the extension is removed (Chrome, Edge, Firefox; Safari ignores it). */
    const setUninstallURL: ((url: string) => Promise<void>) | undefined;
    function getURL(path: string): string;
    function sendMessage(message: unknown): Promise<unknown>;
    /** Returning true keeps `sendResponse` open for an answer given later. */
    const onMessage: {
      addListener(
        listener: (
          message: unknown,
          sender: MessageSender,
          sendResponse: (response: unknown) => void,
        ) => boolean | undefined,
      ): void;
    };
    /** Checks for a newer version now (Chrome may answer "throttled" after several checks). */
    function requestUpdateCheck(): Promise<{
      status: "update_available" | "no_update" | "throttled";
      version?: string;
    }>;
    /** Restarts the extension, into a newer version if one was found. */
    function reload(): void;
    const onInstalled: {
      addListener(listener: (details: { reason: "install" | "update" | string }) => void): void;
    };
    const onStartup: { addListener(listener: () => void): void };
  }
}

/** Fennl's address (https://beta.fennl.app), set when the extension is built. */
declare const __FENNL_ORIGIN__: string;

/**
 * True only in the browser tests' build: the panel, opened as a tab, may be told which tab to
 * import (?target=), and the extension can read any page without the toolbar click.
 */
declare const __FENNL_TEST__: boolean;
