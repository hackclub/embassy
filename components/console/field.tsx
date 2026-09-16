import { Label } from "@/components/ui/label";

export default function Field({
  label,
  htmlFor,
  description,
  optional,
  children,
  className = "",
}: {
  label: string;
  htmlFor?: string;
  description?: string;
  optional?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <Label htmlFor={htmlFor}>
        {label}
        {optional && (
          <span className="font-normal text-muted-foreground">
            {" "}(optional)
          </span>
        )}
      </Label>
      {children}
      {description && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
    </div>
  );
}
