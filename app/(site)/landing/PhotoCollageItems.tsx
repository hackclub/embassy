import DitheredPhoto from "./DitheredPhoto";

interface CollagePiece {
  piece: string;
  kind: "photo" | "card";
  src: string;
  alt: string;
  title: string;
  desc: string;
}

const PIECES: CollagePiece[] = [
  {
    piece: "photo-collage__piece--1",
    kind: "photo",
    src: "/hero_photo1.webp",
    alt: "Passport",
    title: "Passport",
    desc: "A real Hack Club Passport, mailed to your door",
  },
  {
    piece: "photo-collage__piece--2",
    kind: "photo",
    src: "/hero_photo4.webp",
    alt: "The ID",
    title: "The ID",
    desc: "Tap in at Hack Club events with Attend",
  },
  {
    piece: "photo-collage__piece--3",
    kind: "card",
    src: "/passport.png",
    alt: "Get yours",
    title: "Get yours",
    desc: "Three steps from an idea to a card in your wallet",
  },
  {
    piece: "photo-collage__piece--4",
    kind: "photo",
    src: "/slack.png",
    alt: "Slack community",
    title: "Slack community",
    desc: "Get help and share what you've made",
  },
  {
    piece: "photo-collage__piece--5",
    kind: "photo",
    src: "/hero_photo10.webp",
    alt: "Build together",
    title: "Build together",
    desc: "Spend 7 hours building something identity-related",
  },
  {
    piece: "photo-collage__piece--6",
    kind: "photo",
    src: "/hero_photo12.webp",
    alt: "Keep building",
    title: "Keep building",
    desc: "Anything identity-related — IDs, auth, NFC, whatever excites you",
  },
  {
    piece: "photo-collage__piece--7",
    kind: "photo",
    src: "/hero_photo3.webp",
    alt: "Ship it",
    title: "Ship it",
    desc: "Submit from your Embassy profile when you're done",
  },
];

export default function PhotoCollageItems() {
  return (
    <>
      {PIECES.map((item) => (
        <div
          key={item.src}
          data-caption-title={item.title}
          data-caption-desc={item.desc}
          className={`photo-collage__piece ${item.piece} ${
            item.kind === "photo"
              ? "photo-collage__piece--photo"
              : "photo-collage__card photo-collage__card--blog"
          }`}
        >
          {item.kind === "photo" ? (
            <DitheredPhoto src={item.src} alt={item.alt} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.src} alt={item.alt} loading="lazy" />
          )}
        </div>
      ))}
    </>
  );
}
