export function AnvilLogo({
  size = 28,
  mono = false,
  framed = true,
}: {
  size?: number;
  mono?: boolean;
  framed?: boolean;
}) {
  const accent = mono ? "currentColor" : "var(--accent)";
  const body = mono ? "currentColor" : "var(--fg)";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ flexShrink: 0, display: "block" }}
    >
      {framed && !mono && (
        <rect
          x="0.75"
          y="0.75"
          width="30.5"
          height="30.5"
          rx="5.5"
          fill="var(--bg-elev)"
          stroke="var(--border-strong)"
          strokeWidth="1.2"
        />
      )}
      <path
        d="M5 10.5H26.5V13.8L22.5 14.5C21 15 20 16.5 20 18.2V20H24V23.5H8V20H12V18C12 16.2 10.8 14.8 9 14.2L5 12.6V10.5Z"
        fill={body}
      />
      <rect x="6.5" y="8" width="19" height="2" rx="0.6" fill={accent} />
    </svg>
  );
}
