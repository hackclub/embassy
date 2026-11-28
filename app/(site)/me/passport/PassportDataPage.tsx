import Image from "next/image";
import { buildMrz } from "./mrz";
import { formatPassportDate, type PassportData } from "./passportData";

const defaultPhoto = "/passportPhoto.png";

function Field({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className: string;
}) {
  return (
    <div className={`absolute ${className}`}>
      <div className="font-polysans text-[1.55cqw] font-semibold uppercase leading-none text-[#1c1a7a]">
        {label}
      </div>
      <div className="mt-[0.6cqw] whitespace-nowrap font-departure text-[2.55cqw] uppercase leading-none text-[#14122e]">
        {value}
      </div>
    </div>
  );
}

export default function PassportDataPage({ data }: { data: PassportData }) {
  const [mrzLineOne, mrzLineTwo] = buildMrz(data);
  const dash = "--";

  return (
    <div
      className="relative aspect-[1416/996] w-full overflow-hidden rounded-sm shadow-md [container-type:inline-size]"
      role="img"
      aria-label="sample passport data page from the Republic of Hackers"
    >
      <Image
        src="/passportBackground.png"
        alt=""
        fill
        sizes="(min-width: 640px) 450px, 100vw"
        className="pointer-events-none object-cover"
      />
      <Image
        src="/hackClubFlag.png"
        alt="Hack Club"
        width={69}
        height={24}
        className="absolute left-[3.4%] top-[3.5%] h-auto w-[14.8%]"
      />
      <h2 className="absolute inset-x-0 top-[6.3%] text-center font-pixel-hackers text-[4.3cqw] uppercase leading-none text-[#2b1fd6]">
        Republic of Hackers
      </h2>

      <div className="absolute left-[6.4%] top-[23.4%] w-[24.2%] text-center font-polysans text-[1.8cqw] font-bold uppercase leading-none tracking-[0.18em] text-[#6a3fc4]">
        Passport
      </div>
      <div className="absolute left-[6.4%] top-[28%] h-[41.5%] w-[24.2%] overflow-hidden">
        <Image
          src={data.photoUrl ?? defaultPhoto}
          alt=""
          fill
          sizes="120px"
          className="object-cover"
        />
      </div>

      <Field
        label="Type"
        value={data.type || dash}
        className="left-[35.7%] top-[18.9%]"
      />
      <Field
        label="Code"
        value={data.code || dash}
        className="left-[51.7%] top-[18.9%]"
      />
      <Field
        label="Slack ID"
        value={data.slackId || dash}
        className="left-[68.4%] top-[18.9%]"
      />
      <Field
        label="Username"
        value={data.username || dash}
        className="left-[35.7%] top-[29.2%]"
      />
      <Field
        label="Nationality"
        value={data.nationality || dash}
        className="left-[35.7%] top-[38.9%]"
      />
      <Field
        label="Date of birth"
        value={formatPassportDate(data.dateOfBirth)}
        className="left-[35.7%] top-[48.5%]"
      />
      <Field
        label="Date of issue"
        value={formatPassportDate(data.dateOfIssue)}
        className="left-[35.7%] top-[58.1%]"
      />
      <Field
        label="Issuing office"
        value={data.issuingOffice || dash}
        className="right-[6.2%] top-[58.1%] text-right"
      />
      <Field
        label="Date of expiry"
        value={formatPassportDate(data.dateOfExpiry)}
        className="left-[35.7%] top-[67.8%]"
      />
      <Field
        label="Authority"
        value={data.authority || dash}
        className="right-[6.2%] top-[67.8%] text-right"
      />

      <div className="absolute inset-x-[3.5%] top-[85.5%] whitespace-nowrap font-departure text-[2.3cqw] leading-[1.9] tracking-[0.72cqw] text-[#2c1f9c]/80">
        <div>{mrzLineOne}</div>
        <div>{mrzLineTwo}</div>
      </div>
    </div>
  );
}
