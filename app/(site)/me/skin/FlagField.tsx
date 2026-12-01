const rowCount = 26;
const flagsPerRow = 18;
const rows = Array.from({ length: rowCount }, (_, rowIndex) => rowIndex);
const columns = Array.from({ length: flagsPerRow }, (_, columnIndex) => columnIndex);

export default function FlagField() {
  return (
    <div
      aria-hidden="true"
      className="absolute -inset-[25%] flex -rotate-12 flex-col gap-10 opacity-40 mix-blend-multiply dark:opacity-[0.07] dark:mix-blend-screen"
      style={{ filter: "sepia(1) hue-rotate(215deg) saturate(3)" }}
    >
      {rows.map((rowIndex) => (
        <div
          key={rowIndex}
          className="flex shrink-0 gap-16"
          style={{ marginLeft: rowIndex % 2 ? 0 : 66 }}
        >
          {columns.map((columnIndex) => (
            // eslint-disable-next-line @next/next/no-img-element -- hundreds of tiny decorative tiles, next/image adds nothing
            <img
              key={columnIndex}
              src="/hackClubFlag.png"
              alt=""
              width={69}
              height={24}
              className="shrink-0"
              style={{ transform: `rotate(${(columnIndex + rowIndex) % 3 === 0 ? -6 : 4}deg)` }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
