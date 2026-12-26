"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useWorkspaceStore } from "@/lib/store/workspace-store";

export function ConflictModal() {
  const conflictOpen = useWorkspaceStore((state) => state.conflictOpen);
  const closeConflict = useWorkspaceStore((state) => state.closeConflict);
  const reloadWorkspace = useWorkspaceStore((state) => state.reloadWorkspace);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    if (!conflictOpen) setReloading(false);
  }, [conflictOpen]);

  async function handleReload() {
    if (reloading) return;
    setReloading(true);
    try {
      await reloadWorkspace();
    } finally {
      setReloading(false);
    }
  }

  return (
    <Modal
      open={conflictOpen}
      onClose={closeConflict}
      dismissible={false}
      hideClose
      size="sm"
      title="Workflow updated elsewhere"
      description="This workflow changed in another tab or window. Reload to get the latest version before editing."
      footer={
        <Button
          variant="primary"
          size="md"
          data-autofocus
          loading={reloading}
          onClick={handleReload}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Reload
        </Button>
      }
    />
  );
}
