import { useState } from "react";
import { Icon } from "../ax/Icon.tsx";
import { Dialog } from "../Dialog.tsx";

interface SubmitModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export const SubmitModal = ({ open, onClose }: SubmitModalProps) => {
  const [sourceUrl, setSourceUrl] = useState("");
  const [fileName, setFileName] = useState("");
  const [story, setStory] = useState("");
  const [challenges, setChallenges] = useState("");
  const [attribution, setAttribution] = useState("");
  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState(true);
  const [submitted, setSubmitted] = useState(false);

  if (!open) return null;

  const buildMailto = () => {
    const lines = [
      `Document link or file: ${sourceUrl || fileName || "(attach PDF to this email)"}`,
      `Story behind this document: ${story}`,
      `What makes it hard to parse: ${challenges}`,
      attribution ? `Attribution (name / social handle): ${attribution}` : "",
      email ? `Reply email: ${email}` : "",
      `Public feature permission confirmed: ${permission ? "Yes" : "No"}`,
    ].filter(Boolean);
    const subject = encodeURIComponent("Submit an Esoteric PDF to ParseJudge");
    const body = encodeURIComponent(lines.join("\n\n"));
    return `mailto:srivibha@reducto.ai?subject=${subject}&body=${body}`;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
  };

  const resetAndClose = () => {
    setSubmitted(false);
    onClose();
  };

  return (
    <Dialog onClose={resetAndClose} title="Submit an Esoteric PDF">
      {submitted ? (
        <div className="es-form">
          <p className="es-pending-text">
            Your nomination is ready to send. Click below to open your email client with the details prefilled (and attach your
            PDF if you chose a local file).
          </p>
          <p className="es-form-note">
            Every community submission is reviewed before publication and never enters the standard 2,000-page benchmark
            automatically.
          </p>
          <div className="es-form-actions">
            <button type="button" className="es-btn-secondary" onClick={() => setSubmitted(false)}>
              Edit details
            </button>
            <a className="es-btn-primary" href={buildMailto()} onClick={resetAndClose}>
              Send via email
              <Icon name="arrow-right" />
            </a>
          </div>
        </div>
      ) : (
        <form className="es-form" onSubmit={handleSubmit}>
          <p className="es-form-note">
            Nominate a strange, archival, or notoriously tricky document for the public Esoteric Collection. Personal email
            addresses are welcome.
          </p>

          <div className="es-field">
            <label htmlFor="es-sub-url">Public PDF URL</label>
            <input
              id="es-sub-url"
              type="url"
              placeholder="https://example.org/strange-document.pdf"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
            />
          </div>

          <div className="es-field">
            <label htmlFor="es-sub-file">Or pick a local PDF file (attached when you send)</label>
            <input
              id="es-sub-file"
              type="file"
              accept=".pdf,image/*"
              onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")}
            />
          </div>

          <div className="es-field">
            <label htmlFor="es-sub-story">What is the story behind this document?</label>
            <textarea
              id="es-sub-story"
              required
              placeholder="A 1963 government report, a 400-page toaster manual, an unusually dramatic logo redesign..."
              value={story}
              onChange={(e) => setStory(e.target.value)}
            />
          </div>

          <div className="es-field">
            <label htmlFor="es-sub-challenges">What makes it difficult to parse?</label>
            <textarea
              id="es-sub-challenges"
              placeholder="Rotated labels, cursive annotations, multi-column scans, wild diagrams..."
              value={challenges}
              onChange={(e) => setChallenges(e.target.value)}
            />
          </div>

          <div className="es-field">
            <label htmlFor="es-sub-attr">Your name or social handle (optional, for attribution)</label>
            <input
              id="es-sub-attr"
              type="text"
              placeholder="@handle or Name"
              value={attribution}
              onChange={(e) => setAttribution(e.target.value)}
            />
          </div>

          <div className="es-field">
            <label htmlFor="es-sub-email">Email (optional, personal emails welcome)</label>
            <input
              id="es-sub-email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <label className="es-checkbox-row">
            <input type="checkbox" required checked={permission} onChange={(e) => setPermission(e.target.checked)} />
            <span>
              This document is public or I have permission to feature it publicly in the ParseJudge Esoteric Collection.
            </span>
          </label>

          <p className="es-form-note">
            Reviewed by the ParseJudge team before publication. Community nominations stay separate from the standard 2,000-page
            dataset.
          </p>

          <div className="es-form-actions">
            <button type="button" className="es-btn-secondary" onClick={resetAndClose}>
              Cancel
            </button>
            <button type="submit" className="es-btn-primary">
              Prepare submission
              <Icon name="arrow-right" />
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
};
