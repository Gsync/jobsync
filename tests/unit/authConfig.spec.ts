import { NextRequest } from "next/server";
import { authConfig } from "@/auth.config";

const authorized = (request: NextRequest, loggedIn = true) =>
  authConfig.callbacks.authorized({
    auth: loggedIn ? ({ user: { id: "u1" } } as never) : null,
    request,
  });

describe("authConfig authorized", () => {
  const target = "http://jobsync.lan:3737/api/backup/import";

  it("refuses a signed-in cross-origin POST to an API route with 403", async () => {
    const request = new NextRequest(target, {
      method: "POST",
      headers: { origin: "http://jobsync.lan:8080", host: "jobsync.lan:3737" },
    });

    const result = await authorized(request);

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(403);
  });

  it("allows a signed-in same-origin POST", async () => {
    const request = new NextRequest(target, {
      method: "POST",
      headers: { origin: "http://jobsync.lan:3737", host: "jobsync.lan:3737" },
    });

    expect(await authorized(request)).toBe(true);
  });
});
