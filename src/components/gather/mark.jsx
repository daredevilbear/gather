export default function GatherMark({ className }) {
  return (
    <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden="true">
      <rect width="48" height="48" rx="12" fill="#173c38" />
      <path
        d="M35 15C32 11 28 9 23 9C14 9 8 15 8 24C8 33 14 39 23 39C29 39 34 36 37 32V24H25"
        stroke="#b8ebce"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M37 24H25" stroke="#e0f3b3" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}
