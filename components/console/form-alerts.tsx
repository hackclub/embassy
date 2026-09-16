import { AlertCircleIcon, CheckCircle2Icon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";

export default function FormAlerts({
  error,
  ok,
}: {
  error?: string;
  ok?: string;
}) {
  return (
    <>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertCircleIcon />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {ok && (
        <Alert className="border-emerald-200 bg-emerald-50 text-emerald-950">
          <CheckCircle2Icon className="text-emerald-600" />
          <AlertDescription className="font-medium">{ok}</AlertDescription>
        </Alert>
      )}
    </>
  );
}
