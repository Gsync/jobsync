import { Alert, AlertDescription } from "@/components/ui/alert";
import { DEMO_UNAVAILABLE_MESSAGE } from "@/lib/demo/mode";

export function DemoUnavailable() {
  return (
    <Alert>
      <AlertDescription>{DEMO_UNAVAILABLE_MESSAGE}</AlertDescription>
    </Alert>
  );
}
