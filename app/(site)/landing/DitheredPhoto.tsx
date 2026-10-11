export default function DitheredPhoto({
  src,
  alt,
}: {
  src: string;
  alt: string;
}) {
  return (
    <span className="dphoto">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="dphoto__layer dphoto__layer--color"
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="dphoto__layer dphoto__layer--bw"
        src={src}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
      />
    </span>
  );
}
