"use client";
import { useState } from "react";
import { signOutOtherSessions } from "@/actions/security.actions";
import { toastSuccess } from "@/lib/toast";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../ui/card";
import SignInAgainNotice from "./SignInAgainNotice";

export default function SignOutOthersCard() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setPending(true);
    let result;
    try {
      result = await signOutOtherSessions({ currentPassword });
    } catch {
      setError("Could not confirm whether other sessions were signed out. Try again.");
      return;
    } finally {
      setPending(false);
    }
    if (!result.success) {
      setError(result.message);
      return;
    }
    setCurrentPassword("");
    if (!result.data.sessionRefreshed) {
      setSignedOut(true);
      return;
    }
    toastSuccess("Other sessions were signed out.");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Sign out other sessions</CardTitle>
        <CardDescription>
          Signs out every other browser and device. This one stays signed in.
          Access tokens keep working.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {signedOut ? (
          <SignInAgainNotice message="Other sessions were signed out. Sign in again." />
        ) : (
          <form method="POST" onSubmit={submit} className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="sign-out-current-password">Current password</Label>
              <Input
                id="sign-out-current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            {error && <p className="text-sm text-red-500">{error}</p>}
            <Button type="submit" variant="outline" disabled={pending || !currentPassword}>
              Sign out other sessions
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
