import { journalImages } from "./logFormat";

export default function JournalPastImages({
  content,
  imageUrls = [],
}: {
  content: string;
  imageUrls?: string[];
}) {
  const images = journalImages(content, imageUrls);
  if (images.length === 0) return null;

  return (
    <ul className="jrnl-past-images" role="list">
      {images.map((image) => (
        <li key={image.url}>
          <a href={image.url} target="_blank" rel="noopener noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image.url} alt={image.alt} loading="lazy" />
          </a>
        </li>
      ))}
    </ul>
  );
}
