import type { ReactNode } from "react";

export interface SupportedProviderInfo {
  readonly id: string;
  readonly name: string;
  readonly logoUrl: string;
  readonly mark: ReactNode;
}

const PROVIDER_LOGOS: Readonly<Record<string, string>> = {
  reducto: "/logos/reducto.svg",
  google: "/logos/google.svg",
  azure: "/logos/azure.svg",
  aws: "/logos/aws.svg",
  openai: "/logos/openai.svg",
  mistral: "/logos/mistral.svg",
  llamaparse: "/logos/llamaparse.svg",
  databricks: "/logos/databricks.svg",
  datalab: "/logos/datalab.png",
  extend: "/logos/extend.png",
  cohere: "/logos/cohere.svg",
};

const logoNode = (id: string, size = 16): ReactNode => {
  const src = PROVIDER_LOGOS[id];
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      style={{ width: size, height: size, objectFit: "contain", display: "block" }}
      loading="lazy"
      decoding="async"
    />
  );
};

export const SUPPORTED_PROVIDERS: ReadonlyArray<SupportedProviderInfo> = [
  { id: "reducto", name: "Reducto", logoUrl: "/logos/reducto.svg", mark: logoNode("reducto") },
  { id: "google", name: "Google", logoUrl: "/logos/google.svg", mark: logoNode("google") },
  { id: "azure", name: "Azure", logoUrl: "/logos/azure.svg", mark: logoNode("azure") },
  { id: "aws", name: "AWS Textract", logoUrl: "/logos/aws.svg", mark: logoNode("aws") },
  { id: "openai", name: "OpenAI", logoUrl: "/logos/openai.svg", mark: logoNode("openai") },
  { id: "mistral", name: "Mistral", logoUrl: "/logos/mistral.svg", mark: logoNode("mistral") },
  { id: "llamaparse", name: "LlamaParse", logoUrl: "/logos/llamaparse.svg", mark: logoNode("llamaparse") },
  { id: "databricks", name: "Databricks", logoUrl: "/logos/databricks.svg", mark: logoNode("databricks") },
  { id: "datalab", name: "Datalab", logoUrl: "/logos/datalab.png", mark: logoNode("datalab") },
  { id: "extend", name: "Extend", logoUrl: "/logos/extend.png", mark: logoNode("extend") },
  { id: "cohere", name: "Cohere", logoUrl: "/logos/cohere.svg", mark: logoNode("cohere") },
];

export function resolveProviderKey(providerOrModel: string): string {
  const s = providerOrModel.toLowerCase();
  if (s.includes("reducto")) return "reducto";
  if (s.includes("google") || s.includes("gemini")) return "google";
  if (s.includes("azure") || s.includes("microsoft")) return "azure";
  if (s.includes("aws") || s.includes("textract") || s.includes("amazon")) return "aws";
  if (s.includes("openai") || s.includes("gpt")) return "openai";
  if (s.includes("mistral")) return "mistral";
  if (s.includes("llama")) return "llamaparse";
  if (s.includes("databricks")) return "databricks";
  if (s.includes("datalab")) return "datalab";
  if (s.includes("extend")) return "extend";
  if (s.includes("cohere")) return "cohere";
  return "";
}

export function getProviderLogoUrl(providerOrModel: string): string | null {
  const key = resolveProviderKey(providerOrModel);
  return key ? (PROVIDER_LOGOS[key] ?? null) : null;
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
  const src = key ? PROVIDER_LOGOS[key] : undefined;
  if (!src) {
    return (
      <span
        className={className}
        aria-hidden="true"
        style={{
          width: size,
          height: size,
          borderRadius: 4,
          background: "#e5e7eb",
          color: "#4b5563",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: Math.max(9, Math.round(size * 0.58)),
          fontWeight: 700,
          flexShrink: 0,
        }}
      >
        {(provider[0] ?? "?").toUpperCase()}
      </span>
    );
  }
  return (
    <span
      className={className}
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        style={{ width: size, height: size, objectFit: "contain", display: "block" }}
        loading="lazy"
        decoding="async"
      />
    </span>
  );
};
