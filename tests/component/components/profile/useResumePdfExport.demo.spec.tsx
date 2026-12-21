import { act, renderHook } from "@testing-library/react";
import { useResumePdfExport } from "@/components/profile/resume-container/useResumePdfExport";
import { triggerDownload } from "@/components/pdf-export/download";
import { DemoProvider } from "@/context/DemoContext";
import { toastSuccess } from "@/lib/toast";
import { defaultResumeExportSettings } from "@/models/resumeExport.model";
import type { Resume } from "@/models/profile.model";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/components/pdf-export/download", () => ({ triggerDownload: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));

const resume: Resume = {
  id: "r1",
  title: "Engineer Resume",
  ContactInfo: {
    resumeId: "r1",
    createdAt: new Date(),
    updatedAt: new Date(),
    firstName: "Ada",
    lastName: "Lovelace",
    headline: "Engineer",
  },
};
const prepared = { blob: new Blob(["PDF"], { type: "application/pdf" }), filename: "resume.pdf" };
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("useResumePdfExport", () => {
  it.each([undefined, "existing-file"])("downloads only in demo mode (FileId: %s)", async (FileId) => {
    const { result } = renderHook(() => useResumePdfExport({ ...resume, FileId }), {
      wrapper: ({ children }) => <DemoProvider enabled>{children}</DemoProvider>,
    });
    await act(() => result.current.handleExportPdf(defaultResumeExportSettings, prepared));

    expect(result.current.showAttachConfirm).toBe(false);
    expect(triggerDownload).toHaveBeenCalledExactlyOnceWith(prepared.blob, prepared.filename);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toastSuccess).toHaveBeenCalledWith("Saved to your Downloads folder.", "PDF exported");
  });

  it("downloads and attaches a PDF outside demo mode", async () => {
    const { result } = renderHook(() => useResumePdfExport(resume));
    await act(() => result.current.handleExportPdf(defaultResumeExportSettings, prepared));

    expect(triggerDownload).toHaveBeenCalledExactlyOnceWith(prepared.blob, prepared.filename);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/profile/resume", {
      method: "POST",
      body: expect.any(FormData),
    });
    const body = fetchMock.mock.calls[0][1].body as FormData;
    expect(body.get("id")).toBe("r1");
    expect(body.get("title")).toBe("Engineer Resume");
    expect(body.get("file")).toMatchObject({ name: "resume.pdf", type: "application/pdf" });
    expect(toastSuccess).toHaveBeenCalledWith("Saved to Downloads and attached to this resume.", "PDF exported");
  });
});
