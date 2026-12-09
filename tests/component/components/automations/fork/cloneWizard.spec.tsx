// Fork addition: Clone opens the wizard filled from an automation and saves a new one.
import { act, renderHook } from "@testing-library/react";
import { useWizardForm } from "@/components/automations/automation-wizard/useWizardForm";
import { createAutomation, updateAutomation } from "@/actions/automation.actions";
import type { AutomationWithResume } from "@/models/automation.model";

vi.mock("@/actions/automation.actions", () => ({ createAutomation: vi.fn(), updateAutomation: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));

const source: AutomationWithResume = {
  id: "a1", userId: "u1", name: "India office · Lever", jobBoard: "lever", keywords: "program manager", location: "India",
  sourceConfig: JSON.stringify({ lever: { companies: [{ name: "Acme", token: "acme" }], locations: ["Pune", "India"], strictLocation: true } }),
  resumeId: "00000000-0000-4000-8000-000000000001", matchThreshold: 70, scheduleHour: 8, scheduleMinute: 0,
  nextRunAt: null, lastRunAt: null, status: "active", createdAt: new Date("2026-12-01"), updatedAt: new Date("2026-12-01"),
  resume: { id: "00000000-0000-4000-8000-000000000001", title: "TPM" },
};
const other = { ...source, id: "a2", name: "Other", scheduleHour: 8, scheduleMinute: 20 };

describe("Clone automation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("copies every setting, renames it and moves it to the next free run time", () => {
    const { result } = renderHook(() =>
      useWizardForm({ open: true, onOpenChange: vi.fn(), automations: [source, other], onSuccess: vi.fn(), cloneFrom: source }));
    const v = result.current.form.getValues();
    expect(v.name).toBe("India office · Lever (copy)");
    expect([v.scheduleHour, v.scheduleMinute]).toEqual([8, 40]);
    expect(v).toMatchObject({ jobBoard: "lever", keywords: "program manager", location: "India", matchThreshold: 70, resumeId: source.resumeId });
    expect(v.sourceConfig?.lever?.companies).toEqual([{ name: "Acme", token: "acme" }]);
    expect(v.sourceConfig?.lever?.locations).toEqual(["Pune", "India"]);
    expect(result.current.takenSlots.has("8:0")).toBe(true);
  });

  it("saves the clone as a new automation, not an update of the original", async () => {
    vi.mocked(createAutomation).mockResolvedValue({ success: true, data: { ...source, id: "a3" } });
    const onSuccess = vi.fn();
    const { result } = renderHook(() =>
      useWizardForm({ open: true, onOpenChange: vi.fn(), automations: [source], onSuccess, cloneFrom: source }));
    await act(() => result.current.onSubmit(result.current.form.getValues()));
    expect(createAutomation).toHaveBeenCalledWith(expect.objectContaining({ name: "India office · Lever (copy)", scheduleMinute: 20 }));
    expect(updateAutomation).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ id: "a3" }));
  });

  it("blocks a run time another automation already uses", () => {
    const { result } = renderHook(() =>
      useWizardForm({ open: true, onOpenChange: vi.fn(), automations: [source, other], onSuccess: vi.fn(), cloneFrom: source }));
    act(() => { result.current.form.setValue("scheduleHour", 8); result.current.form.setValue("scheduleMinute", 20); });
    for (let i = 0; i < 4; i++) act(() => result.current.nextStep());
    expect(result.current.step).toBe(4);
    act(() => result.current.nextStep());
    expect(result.current.step).toBe(4);
    expect(result.current.form.getFieldState("scheduleHour").error?.message).toContain("08:20");
  });
});
