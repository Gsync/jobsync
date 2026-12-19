import "server-only";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { CurrentUser } from "@/models/user.model";

// auth() reads headers(), which Next leaves stale after an action sets a
// cookie; cookies() is updated, so a just-refreshed session stays valid
async function readSession() {
  const cookie = (await cookies()).toString();
  const request = { headers: new Headers({ cookie }) };
  // The response only collects Set-Cookie headers; RSC can't send them
  const response = { headers: new Headers() };
  return auth(request as never, response as never);
}

export const getCurrentUser = async () => {
  const session = await readSession();
  if (!session?.user?.id) return null;
  const user: CurrentUser = {
    id: session.user.id,
    name: session.user.name ?? "",
    email: session.user.email ?? "",
  };
  return user;
};
