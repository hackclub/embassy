// rows of the up arrow, in art pixels; down is the same upside down
const rows = [[2], [1, 2, 3], [0, 1, 2, 3, 4]];

export default function Move({ by }: { by: number }) {
  if (!by) return null;
  const up = by > 0;
  const places = Math.abs(by);
  return (
    <span
      className={`flex items-center gap-[3px] whitespace-nowrap font-departure text-[11px] leading-none ${
        up ? "text-govuk-green-dark" : "text-govuk-red"
      }`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 5 3"
        width="10"
        height="6"
        fill="currentColor"
        shapeRendering="crispEdges"
      >
        {(up ? rows : [...rows].reverse()).map((row, y) =>
          row.map((x) => (
            <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" />
          )),
        )}
      </svg>
      <span aria-hidden="true">{places}</span>
      <span className="sr-only">
        {up ? "up" : "down"} {places} {places === 1 ? "place" : "places"} since
        yesterday
      </span>
    </span>
  );
}
