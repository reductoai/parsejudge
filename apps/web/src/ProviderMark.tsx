import type { ReactNode } from "react";

export interface SupportedProviderInfo {
  readonly id: string;
  readonly name: string;
  readonly mark: ReactNode;
}

const MARKS: Readonly<Record<string, ReactNode>> = {
  reducto: (
    <svg viewBox="0 0 400 400" fill="none" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M85.3434 70.7805H314.657V240.307L226.44 329.219H85.3434V70.7805ZM107.796 93.2319H292.205V204.487H206.493V306.767H107.801L107.796 93.2319Z"
        fill="#5B0F5C"
      />
    </svg>
  ),
  google: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.5Z"
        fill="#4285F4"
      />
      <path
        d="M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10.22 10.22 0 0 0 12 22Z"
        fill="#34A853"
      />
      <path
        d="M6.28 13.74A6.14 6.14 0 0 1 5.96 12c0-.61.11-1.2.32-1.74V7.62H2.87A10.22 10.22 0 0 0 1.8 12c0 1.65.4 3.21 1.07 4.38l3.41-2.64Z"
        fill="#FBBC05"
      />
      <path
        d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.76 2 12 2A10.22 10.22 0 0 0 2.87 7.62l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05Z"
        fill="#EA4335"
      />
    </svg>
  ),
  azure: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="9.2" height="9.2" fill="#F25022" />
      <rect x="12.8" y="2" width="9.2" height="9.2" fill="#7FBA00" />
      <rect x="2" y="12.8" width="9.2" height="9.2" fill="#00A4EF" />
      <rect x="12.8" y="12.8" width="9.2" height="9.2" fill="#FFB900" />
    </svg>
  ),
  aws: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 15.5c4.5 3.1 10.7 3.1 15.3.2" stroke="#FF9900" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M17.2 14.5l2.7.5-.7 2.6" stroke="#FF9900" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7.5 11.5V6.8l4.5-2.2 4.5 2.2v4.7" stroke="#232F3E" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M7.5 6.8l4.5 2.2 4.5-2.2" stroke="#232F3E" strokeWidth="1.6" />
    </svg>
  ),
  openai: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" stroke="#111827" strokeWidth="1.8" />
      <path d="M12 3.5v17M4.6 7.8l14.8 8.4M19.4 7.8L4.6 16.2" stroke="#111827" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="12" cy="12" r="2.6" fill="#fff" stroke="#111827" strokeWidth="1.5" />
    </svg>
  ),
  mistral: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="4" width="3.5" height="3.2" fill="#FFD800" />
      <rect x="17.5" y="4" width="3.5" height="3.2" fill="#FFD800" />
      <rect x="3" y="7.8" width="7" height="3.2" fill="#FFAF00" />
      <rect x="14" y="7.8" width="7" height="3.2" fill="#FFAF00" />
      <rect x="3" y="11.6" width="18" height="3.2" fill="#FF8205" />
      <rect x="3" y="15.4" width="3.5" height="3.2" fill="#FA500F" />
      <rect x="10.25" y="15.4" width="3.5" height="3.2" fill="#FA500F" />
      <rect x="17.5" y="15.4" width="3.5" height="3.2" fill="#FA500F" />
    </svg>
  ),
  llamaparse: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#18181B" />
      <path
        d="M8.5 17V9.5c0-1.2.9-2.2 2-2.2h1.2l1.1-2.1 1.4 2.1h1.3c1.1 0 2 .9 2 2V17"
        stroke="#C084FC"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="11" cy="11.5" r="1" fill="#F472B6" />
      <circle cx="14.5" cy="11.5" r="1" fill="#60A5FA" />
    </svg>
  ),
  databricks: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3L3 8l9 5 9-5-9-5Z" stroke="#FF3621" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M3 12.2l9 5 9-5" stroke="#FF3621" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 16.4l9 5 9-5" stroke="#FF3621" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  datalab: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9.5 4h5M10.5 4v5.2L5.5 18.5a1.5 1.5 0 0 0 1.3 2.2h10.4a1.5 1.5 0 0 0 1.3-2.2l-5-9.3V4"
        stroke="#111827"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M7.6 15.5h8.8" stroke="#111827" strokeWidth="1.5" />
    </svg>
  ),
  extend: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3.5L4.5 7.8v8.4L12 20.5l7.5-4.3V7.8L12 3.5Z" stroke="#111827" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M4.5 12h15" stroke="#111827" strokeWidth="1.5" />
    </svg>
  ),
  cohere: (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="6" width="12" height="5.5" rx="2.75" fill="#39594D" />
      <rect x="9" y="12.5" width="12" height="5.5" rx="2.75" fill="#D18EE2" />
      <circle cx="18.5" cy="8.75" r="2.75" fill="#FF7759" />
    </svg>
  ),
};

export const SUPPORTED_PROVIDERS: ReadonlyArray<SupportedProviderInfo> = [
  { id: "reducto", name: "Reducto", mark: MARKS.reducto },
  { id: "google", name: "Google", mark: MARKS.google },
  { id: "azure", name: "Azure", mark: MARKS.azure },
  { id: "aws", name: "AWS Textract", mark: MARKS.aws },
  { id: "openai", name: "OpenAI", mark: MARKS.openai },
  { id: "mistral", name: "Mistral", mark: MARKS.mistral },
  { id: "llamaparse", name: "LlamaParse", mark: MARKS.llamaparse },
  { id: "databricks", name: "Databricks", mark: MARKS.databricks },
  { id: "datalab", name: "Datalab", mark: MARKS.datalab },
  { id: "extend", name: "Extend", mark: MARKS.extend },
  { id: "cohere", name: "Cohere", mark: MARKS.cohere },
];

export function resolveProviderKey(providerOrModel: string): string {
  const s = providerOrModel.toLowerCase();
  if (s.includes("reducto")) return "reducto";
  if (s.includes("google") || s.includes("gemini")) return "google";
  if (s.includes("azure") || s.includes("microsoft")) return "azure";
  if (s.includes("aws") || s.includes("textract")) return "aws";
  if (s.includes("openai") || s.includes("gpt")) return "openai";
  if (s.includes("mistral")) return "mistral";
  if (s.includes("llama")) return "llamaparse";
  if (s.includes("databricks")) return "databricks";
  if (s.includes("datalab")) return "datalab";
  if (s.includes("extend")) return "extend";
  if (s.includes("cohere")) return "cohere";
  return "";
}

export const ProviderMark = ({
  provider,
  size = 16,
  className,
}: {
  readonly provider: string;
  readonly size?: number;
  readonly className?: string;
}) => {
  const key = resolveProviderKey(provider);
  const mark = MARKS[key];
  if (!mark) return null;
  return (
    <span
      className={className ? `pj-prov-mark ${className}` : "pj-prov-mark"}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        flexShrink: 0,
      }}
    >
      {mark}
    </span>
  );
};
