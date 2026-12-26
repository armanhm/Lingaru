import { useState, useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { getDocuments, uploadDocument, deleteDocument } from "../api/documents";
import { useToast } from "../contexts/ToastContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { Button, GLASS_FOCUS, Input, cx } from "../components/ui";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LibraryHeader } from "../components/patterns/library";
import { SETTINGS_FIELD, SettingsGroup, SettingsRow } from "../components/patterns/settings";
import { serverText } from "../lib/serverText";

// The file field's own button, drawn as a glass control.
const FILE_INPUT = cx(
  "block w-full min-w-0 rounded-md text-small text-fg cursor-pointer",
  "file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-full file:border file:border-(--glass-edge)",
  "file:bg-(--sheet-fill) file:px-4 file:text-body file:font-medium file:text-fg",
  GLASS_FOCUS,
);

function statusOf(doc) {
  if (!doc.processed) return "processing";
  return doc.processing_error ? "error" : "indexed";
}

function DocumentCard({ doc, onDelete, showToast }) {
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState(false);
  const status = statusOf(doc);

  const handleDelete = async () => {
    if (!window.confirm(t("documents.confirmDelete", { title: doc.title }))) return;
    setDeleting(true);
    try {
      await deleteDocument(doc.id);
      onDelete(doc.id);
      showToast(t("documents.deleted"), "success");
    } catch {
      showToast(t("documents.deleteFailed"), "error");
      setDeleting(false);
    }
  };

  const pages = doc.page_count ? t("documents.pages", { count: doc.page_count }) : t("documents.pagesUnknown");

  return (
    <article className="glass flex h-full min-w-0 flex-col gap-3 rounded-panel p-5">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="m-0 text-body font-semibold text-fg [overflow-wrap:anywhere]">{doc.title}</h2>
          <p className="m-0 mt-0.5 text-small text-fg-2">
            {String(doc.file_type || "").toUpperCase()} · {pages}
          </p>
        </div>
        <p className={cx("m-0 shrink-0 text-small font-medium", status === "error" ? "text-err" : "text-fg-2")}>
          {t(`documents.status.${status}`)}
        </p>
      </div>

      {doc.processing_error && (
        <p className="m-0 text-small text-err [overflow-wrap:anywhere]">{serverText(doc.processing_error) || t("documents.processingFailed")}</p>
      )}

      <div className="mt-auto flex items-center justify-between gap-3 text-small text-fg-2">
        <span>{t("documents.chunks", { count: doc.chunk_count || 0 })}</span>
        <Button variant="quiet" size="sm" loading={deleting} onClick={handleDelete}>
          {t("documents.delete")}
        </Button>
      </div>
    </article>
  );
}

export default function Documents() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [documents, setDocuments] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [title, setTitle] = useState("");
  const [error, setError] = useState(null);
  const fileInputRef = useRef(null);
  const titleRef = useRef(null);
  const messageRef = useRef(null);
  const ids = useId();
  const titleId = `${ids}-title`;
  const fileId = `${ids}-file`;
  const formatsId = `${ids}-formats`;

  useEffect(() => {
    let live = true;
    getDocuments()
      .then((res) => {
        if (live) setDocuments(res.data.results || []);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: documents !== null, titleRef, messageRef });

  const retry = () => {
    markRetry();
    setFailed(false);
    setDocuments(null);
    setAttempt((a) => a + 1);
  };

  const handleUpload = async () => {
    const file = fileInputRef.current?.files?.[0];
    if (!file) return;
    if (!title.trim()) {
      setError(t("documents.needTitle"));
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const res = await uploadDocument(file, title.trim());
      setDocuments((prev) => [res.data, ...(prev ?? [])]);
      setTitle("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      showToast(t("documents.uploaded"), "success");
    } catch (err) {
      setError(serverText(err.response?.data?.file) || serverText(err.response?.data?.detail) || t("documents.uploadFailed"));
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = (id) => {
    setDocuments((prev) => prev.filter((d) => d.id !== id));
  };

  let list;
  if (failed) {
    list = <PageState kind="error" message={t("documents.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (documents === null) {
    list = <PageState kind="loading" message={t("documents.loading")} />;
  } else if (documents.length === 0) {
    list = <PageState kind="empty" message={t("documents.empty")} />;
  } else {
    // A long list whose cards vary a lot (an error message makes one much
    // taller): the cards of a row share its height (the grid stretches
    // them), rows keep their own.
    list = (
      <ul
        role="list"
        aria-label={t("documents.listLabel")}
        className="m-0 grid list-none grid-cols-1 items-stretch gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3"
      >
        {documents.map((doc) => (
          <li key={doc.id} className="flex min-w-0 flex-col">
            <DocumentCard doc={doc} onDelete={handleDelete} showToast={showToast} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("shell.places.read")}
        title={t("documents.title")}
        line={t("documents.subtitle")}
        titleRef={titleRef}
      />

      <SettingsGroup level={2} title={t("documents.uploadTitle")}>
        <SettingsRow
          label={t("documents.titleLabel")}
          htmlFor={titleId}
          control={
            <Input
              id={titleId}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("documents.titlePlaceholder")}
              className={SETTINGS_FIELD}
            />
          }
        />
        <SettingsRow
          label={t("documents.fileLabel")}
          htmlFor={fileId}
          hint={<span id={formatsId}>{t("documents.formats")}</span>}
          control={
            <input
              id={fileId}
              type="file"
              ref={fileInputRef}
              accept=".pdf,.txt"
              aria-describedby={formatsId}
              className={FILE_INPUT}
            />
          }
        />
        <div className="py-3.5">
          <Button onClick={handleUpload} loading={uploading}>
            {t("documents.upload")}
          </Button>
          {error && (
            <p role="alert" className="m-0 mt-3 text-body text-err">
              {error}
            </p>
          )}
        </div>
      </SettingsGroup>

      {list}
    </div>
  );
}
