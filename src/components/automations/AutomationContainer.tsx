"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { ResponsiveCardHeader } from "@/components/ResponsiveCardHeader";
import { Button } from "@/components/ui/button";
import { Plus, RefreshCw } from "lucide-react";
import { toastError } from "@/lib/toast";
import { getAutomationsList } from "@/actions/automation.actions";
import type { AutomationWithResume } from "@/models/automation.model";
import { AutomationList } from "./AutomationList";
import { AutomationWizard } from "./AutomationWizard";
import Loading from "@/components/Loading";

interface Resume {
  id: string;
  title: string;
  sectionCount: number;
}

interface AutomationContainerProps {
  resumes: Resume[];
}

export function AutomationContainer({ resumes }: AutomationContainerProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [automations, setAutomations] = useState<AutomationWithResume[]>([]);
  const [loading, setLoading] = useState(true);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editAutomation, setEditAutomation] =
    useState<AutomationWithResume | null>(null);
  const [cloneFrom, setCloneFrom] = useState<AutomationWithResume | null>(null);
  const [deepLinkHandled, setDeepLinkHandled] = useState(false);

  const applyAutomations = useCallback(
    (result: Awaited<ReturnType<typeof getAutomationsList>>) => {
      if (result.success && result.data) {
        setAutomations(result.data);
      } else {
        toastError(result.message || "Failed to load automations");
      }
      setLoading(false);
    },
    [],
  );

  const loadAutomations = useCallback(async () => {
    setLoading(true);
    applyAutomations(await getAutomationsList());
  }, [applyAutomations]);

  // loading starts true, so the mount load needs no setState of its own.
  useEffect(() => {
    getAutomationsList().then(applyAutomations);
  }, [applyAutomations]);

  const deepLinked = searchParams.get("add-automation") === "true";
  if (deepLinked && !deepLinkHandled) {
    setDeepLinkHandled(true);
    setWizardOpen(true);
  }
  useEffect(() => {
    if (!deepLinked) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete("add-automation");
    const newPath = params.toString()
      ? `?${params.toString()}`
      : window.location.pathname;
    router.replace(newPath);
  }, [deepLinked, router, searchParams]);

  const handleEdit = (automation: AutomationWithResume) => {
    setCloneFrom(null);
    setEditAutomation(automation);
    setWizardOpen(true);
  };

  const handleClone = (automation: AutomationWithResume) => {
    setEditAutomation(null);
    setCloneFrom(automation);
    setWizardOpen(true);
  };

  const handleWizardClose = (open: boolean) => {
    setWizardOpen(open);
    if (!open) {
      setEditAutomation(null);
      setCloneFrom(null);
    }
  };

  const handleSuccess = () => {
    loadAutomations();
  };

  return (
    <>
      <Card>
        <ResponsiveCardHeader>
          <CardTitle>Automations</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="icon" onClick={loadAutomations} aria-label="Refresh">
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button variant="outline" onClick={() => setWizardOpen(true)}>
              <Plus className="h-4 w-4 mr-2" />
              Create Automation
            </Button>
          </div>
        </ResponsiveCardHeader>
        <CardContent>
          {loading ? (
            <Loading />
          ) : (
            <AutomationList
              automations={automations}
              onEdit={handleEdit}
              onClone={handleClone}
              onRefresh={loadAutomations}
            />
          )}
        </CardContent>
      </Card>

      <AutomationWizard
        open={wizardOpen}
        onOpenChange={handleWizardClose}
        resumes={resumes}
        automations={automations}
        onSuccess={handleSuccess}
        editAutomation={editAutomation}
        cloneFrom={cloneFrom}
      />
    </>
  );
}
