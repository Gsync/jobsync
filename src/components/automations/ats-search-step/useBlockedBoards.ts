"use client";

import { useEffect, useMemo, useState } from "react";
import { getBlockedBoardTokens } from "@/actions/company.actions";
import type { JobBoard, LeverCompany } from "@/models/automation.model";

export function useBlockedBoards(provider: JobBoard, boards: LeverCompany[]) {
  const key = JSON.stringify(boards.map(({ name, token }) => ({ name, token })));
  const request = useMemo(() => ({
    provider,
    boards: JSON.parse(key) as Pick<LeverCompany, "name" | "token">[],
  }), [provider, key]);
  const [response, setResponse] = useState<{
    request: typeof request;
    reasons: Record<string, string>;
  }>();

  useEffect(() => {
    if (!request.boards.length) return;
    let cancelled = false;
    getBlockedBoardTokens(request.provider, request.boards)
      .catch(() => null)
      .then((result) => {
        if (!cancelled) {
          setResponse({ request, reasons: result?.success ? result.data : {} });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [request]);

  const current = response?.request === request ? response : undefined;
  return { reasons: current?.reasons ?? {}, checking: boards.length > 0 && !current };
}
