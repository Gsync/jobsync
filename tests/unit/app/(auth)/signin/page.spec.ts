import { redirect } from "next/navigation";
import Signin from "@/app/(auth)/signin/page";
import { getInstanceState } from "@/lib/instance/policy";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/components/auth/AuthCard", () => ({ default: () => null }));
vi.mock("@/lib/instance/policy", () => ({ getInstanceState: vi.fn() }));

it("redirects a sign-in request to setup on an unclaimed installation", async () => {
  vi.mocked(getInstanceState).mockResolvedValue({
    setupPending: true,
    registration: { open: false, forcedClosed: false },
  });

  await expect(Signin()).rejects.toThrow("NEXT_REDIRECT");
  expect(redirect).toHaveBeenCalledExactlyOnceWith("/setup");
});

it.each([false, true])("keeps sign-in available after upgrade with registration open=%s", async (open) => {
  vi.mocked(getInstanceState).mockResolvedValue({
    setupPending: false,
    registration: { open, forcedClosed: false },
  });

  const page = await Signin();
  expect(page.props).toMatchObject({ mode: "signin", registrationOpen: open });
  expect(redirect).not.toHaveBeenCalled();
});
