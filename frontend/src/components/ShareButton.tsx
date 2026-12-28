import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { api } from "@/api";
import { ConfirmDialog, PromptDialog } from "@/components/ui";

export function ShareButton({ runId }: { runId: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);

  const shareQ = useQuery({
    queryKey: ["run-share", runId],
    queryFn: () => api.getRunShare(runId),
  });
  const createMut = useMutation({
    mutationFn: () => api.createRunShare(runId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["run-share", runId] }),
  });
  const revokeMut = useMutation({
    mutationFn: () => api.revokeRunShare(runId),
    onSuccess: () => {
      setRevokeOpen(false);
      qc.invalidateQueries({ queryKey: ["run-share", runId] });
    },
  });

  const slug = shareQ.data?.share_slug;
  const publicUrl = slug
    ? `${window.location.origin}/r/runs/${slug}`
    : null;

  async function copy() {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setFallbackUrl(publicUrl);
    }
  }

  if (!slug) {
    return (
      <button
        type="button"
        onClick={() => createMut.mutate()}
        disabled={createMut.isPending}
        title={t("runs.shareHelp")}
      >
        {createMut.isPending ? t("common.loading") : t("runs.shareCreate")}
      </button>
    );
  }

  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <input
        type="text"
        readOnly
        value={publicUrl ?? ""}
        style={{ width: 260, fontFamily: "var(--font-mono)", fontSize: 11.5 }}
        onFocus={(e) => e.currentTarget.select()}
      />
      <button type="button" onClick={() => void copy()}>
        {copied ? t("runs.shareCopied") : t("runs.shareCopy")}
      </button>
      <button
        type="button"
        onClick={() => setRevokeOpen(true)}
        disabled={revokeMut.isPending}
        className="btn-danger"
      >
        {t("runs.shareRevoke")}
      </button>

      <ConfirmDialog
        open={revokeOpen}
        title={t("runs.shareRevoke")}
        description={t("runs.shareRevokeConfirm")}
        confirmLabel={t("runs.shareRevoke")}
        cancelLabel={t("common.cancel")}
        danger
        pending={revokeMut.isPending}
        onConfirm={() => revokeMut.mutate()}
        onCancel={() => setRevokeOpen(false)}
      />

      <PromptDialog
        open={fallbackUrl !== null}
        title={t("runs.shareCopy")}
        description={t("runs.shareCopyFallback")}
        defaultValue={fallbackUrl ?? ""}
        readOnly
        confirmLabel={t("extra.ok")}
        cancelLabel={t("extra.close")}
        onSubmit={() => setFallbackUrl(null)}
        onCancel={() => setFallbackUrl(null)}
      />
    </div>
  );
}
