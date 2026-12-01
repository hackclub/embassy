import { MetalFinish, cardClass, notificationMetal } from "./cardFinish";

export default function MeNotice({
  title,
  text,
  alert = false,
}: {
  title: string;
  text: string;
  alert?: boolean;
}) {
  return (
    <div className={`${cardClass} mb-6`} role={alert ? "alert" : "status"}>
      <MetalFinish layers={notificationMetal} />
      <p
        className={`font-pixel-hackers text-lg leading-tight ${alert ? "text-govuk-red" : ""}`}
      >
        {title}
      </p>
      <p className="mt-1 text-sm">{text}</p>
    </div>
  );
}
