export function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className="brand" aria-label="CareerSync">
      <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
        <path fill="currentColor" d="M2 8.5 16 1l7 3.8L9 12.3v7.4l-7-3.8Z" />
        <path
          fill="currentColor"
          d="m30 16.1-7 3.8v-7.6L9 19.9 2 16.1v7.4L16 31l14-7.5Z"
        />
      </svg>
      {!collapsed && <span>CareerSync</span>}
    </div>
  );
}
