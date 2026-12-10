import {
  ChevronRight,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
} from "lucide-react";
import { useRef, useState } from "react";
import type { CSSProperties, MouseEvent, PointerEvent, ReactNode } from "react";
import { Modal } from "../common/Modal";
import { usePreference } from "../common/preferences";
import { pages } from "./navigation";
import type { Page } from "./navigation";

const minWidth = 188;
const maxWidth = 296;
const sanitizeWidth = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(minWidth, Math.min(maxWidth, Math.round(value)))
    : 220;

function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className="brand" aria-label="CareerSync">
      <svg viewBox="0 0 30 30" width="30" height="30" aria-hidden="true">
        <rect width="30" height="30" rx="7" fill="currentColor" />
        <path
          fill="none"
          stroke="var(--canvas)"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.65"
          d="M21 10a7 7 0 1 0 0 10M17.5 15h4m-2-2v4"
        />
        <circle cx="10.6" cy="15" r="1.15" fill="var(--canvas)" />
      </svg>
      {!collapsed && (
        <span>
          CareerSync<small>JOB SEARCH WORKSPACE</small>
        </span>
      )}
    </div>
  );
}

function Navigation({
  page,
  navigate,
  collapsed = false,
}: {
  page: Page;
  navigate: (page: Page) => void;
  collapsed?: boolean;
}) {
  function select(event: MouseEvent<HTMLAnchorElement>, next: Page) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    navigate(next);
  }
  const group = (items: (typeof pages)[number][]) =>
    items.map(({ id, name, Icon }) => (
      <a
        key={id}
        href={`#${id}`}
        title={collapsed ? name : undefined}
        aria-label={name}
        aria-current={page === id ? "page" : undefined}
        onClick={(event) => select(event, id)}
      >
        <Icon size={17} strokeWidth={1.65} aria-hidden="true" />
        {!collapsed && <span>{name}</span>}
      </a>
    ));
  return (
    <nav aria-label="Primary navigation" className="rail-nav">
      <div>
        {!collapsed && <p>WORKSPACE</p>}
        {group(pages.slice(0, 5))}
      </div>
      <div>
        {!collapsed && <p>SETTINGS</p>}
        {group(pages.slice(5))}
      </div>
    </nav>
  );
}

export function Shell({
  page,
  navigate,
  search,
  create,
  children,
  feedback,
}: {
  page: Page;
  navigate: (page: Page) => void;
  search: () => void;
  create: () => void;
  children: ReactNode;
  feedback: { message: string; error: boolean; seq: number };
}) {
  const [collapsed, setCollapsed] = usePreference(
    "rail-collapsed-v1",
    false,
    (value) => value === true,
  );
  const [width, setWidth] = usePreference("rail-width-v1", 220, sanitizeWidth);
  const [preview, setPreview] = useState<number | null>(null);
  const [mobile, setMobile] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const current = pages.find((item) => item.id === page)!;
  function restoreMenu() {
    setMobile(false);
    requestAnimationFrame(() => menu.current?.focus());
  }
  function calculate(event: PointerEvent) {
    return drag.current
      ? sanitizeWidth(drag.current.width + event.clientX - drag.current.x)
      : width;
  }
  return (
    <div
      className={`shell ${collapsed ? "collapsed" : ""}`}
      style={
        {
          "--rail-width": `${collapsed ? 60 : (preview ?? width)}px`,
        } as CSSProperties
      }
    >
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        Skip to content
      </a>
      <aside className="rail" aria-label="Desktop sidebar">
        <Brand collapsed={collapsed} />
        <Navigation page={page} navigate={navigate} collapsed={collapsed} />
        <div className="rail-footer">
          <span className="demo-indicator" aria-hidden="true" />
          {collapsed ? (
            <span className="sr-only">Fictional demo</span>
          ) : (
            <span>
              <strong>Fictional demo</strong>
              <small>Local only · Phase 0</small>
            </span>
          )}
        </div>
        {!collapsed && (
          <div
            className="rail-resizer"
            role="separator"
            tabIndex={0}
            aria-label="Resize sidebar"
            aria-orientation="vertical"
            aria-valuemin={minWidth}
            aria-valuemax={maxWidth}
            aria-valuenow={preview ?? width}
            onKeyDown={(event) => {
              const next =
                event.key === "ArrowLeft"
                  ? width - 12
                  : event.key === "ArrowRight"
                    ? width + 12
                    : event.key === "Home"
                      ? minWidth
                      : event.key === "End"
                        ? maxWidth
                        : null;
              if (next !== null) {
                event.preventDefault();
                setWidth(next);
              }
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              drag.current = { x: event.clientX, width };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (drag.current) setPreview(calculate(event));
            }}
            onPointerUp={(event) => {
              if (drag.current) setWidth(calculate(event));
              drag.current = null;
              setPreview(null);
            }}
            onPointerCancel={() => {
              drag.current = null;
              setPreview(null);
            }}
          />
        )}
      </aside>
      <div className="shell-content">
        <header className="utility-bar">
          <button
            type="button"
            className="icon-button desktop-toggle"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
          </button>
          <button
            type="button"
            className="icon-button mobile-toggle"
            ref={menu}
            aria-label="Open navigation"
            aria-haspopup="dialog"
            aria-expanded={mobile}
            onClick={() => setMobile(true)}
          >
            <Menu size={20} />
          </button>
          <div className="breadcrumbs" aria-label="Current location">
            <span>Workspace</span>
            <ChevronRight size={13} aria-hidden="true" />
            <strong>{current.name}</strong>
          </div>
          <span className="mobile-demo" title="Fictional demo">
            Demo
          </span>
          <div className="utility-actions">
            <button
              type="button"
              id="search-trigger"
              className="button search-trigger"
              aria-label="Search"
              aria-keyshortcuts="Control+K Meta+K"
              onClick={search}
            >
              <Search size={16} aria-hidden="true" />
              <span>Search</span>
              <kbd>Ctrl K</kbd>
            </button>
            <button
              type="button"
              className="button primary new-trigger"
              onClick={create}
            >
              <Plus size={16} aria-hidden="true" />
              <span>New application</span>
            </button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          {children}
        </main>
      </div>
      <div
        className="feedback"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {feedback.message && (
          <span
            key={feedback.seq}
            className={feedback.error ? "feedback-error" : ""}
          >
            {feedback.message}
          </span>
        )}
      </div>
      {mobile && (
        <Modal
          title="Navigation"
          description="CareerSync · Fictional demo"
          close={restoreMenu}
          kind="mobile-drawer"
          closeLabel="Close navigation"
        >
          <Navigation
            page={page}
            navigate={(next) => {
              navigate(next);
              if (next === page) restoreMenu();
              else setMobile(false);
            }}
          />
        </Modal>
      )}
    </div>
  );
}
