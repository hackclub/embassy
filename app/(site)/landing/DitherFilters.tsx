export default function DitherFilters() {
  return (
    <svg
      className="ph-dither-defs"
      width="0"
      height="0"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <filter
          id="ph-dither-bw"
          x="-20%"
          y="-20%"
          width="140%"
          height="140%"
          colorInterpolationFilters="sRGB"
        >
          <feColorMatrix in="SourceGraphic" type="saturate" values="0" result="g0" />
          <feComponentTransfer in="g0" result="gray">
            <feFuncR type="linear" slope="0.72" intercept="0.16" />
            <feFuncG type="linear" slope="0.72" intercept="0.16" />
            <feFuncB type="linear" slope="0.72" intercept="0.16" />
          </feComponentTransfer>
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.68"
            numOctaves={2}
            seed={4}
            stitchTiles="stitch"
            result="nz"
          />
          <feColorMatrix
            in="nz"
            type="matrix"
            values="0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1"
            result="noise"
          />
          <feComposite
            in="gray"
            in2="noise"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="0.7"
            k4="-0.35"
            result="sum"
          />
          <feComponentTransfer in="sum" result="bw">
            <feFuncR type="discrete" tableValues="0 1" />
            <feFuncG type="discrete" tableValues="0 1" />
            <feFuncB type="discrete" tableValues="0 1" />
          </feComponentTransfer>
          <feComposite in="bw" in2="SourceGraphic" operator="in" />
        </filter>

        <filter
          id="ph-dither-color"
          x="-20%"
          y="-20%"
          width="140%"
          height="140%"
          colorInterpolationFilters="sRGB"
        >
          <feColorMatrix in="SourceGraphic" type="saturate" values="1.7" result="sat" />
          <feComponentTransfer in="sat" result="graded">
            <feFuncR type="gamma" amplitude="1" exponent="0.82" offset="0" />
            <feFuncG type="gamma" amplitude="1" exponent="0.82" offset="0" />
            <feFuncB type="gamma" amplitude="1" exponent="0.82" offset="0" />
          </feComponentTransfer>
          <feColorMatrix in="SourceGraphic" type="saturate" values="0" result="g0" />
          <feComponentTransfer in="g0" result="gray">
            <feFuncR type="gamma" amplitude="1" exponent="0.62" offset="0.02" />
            <feFuncG type="gamma" amplitude="1" exponent="0.62" offset="0.02" />
            <feFuncB type="gamma" amplitude="1" exponent="0.62" offset="0.02" />
          </feComponentTransfer>
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.68"
            numOctaves={2}
            seed={23}
            stitchTiles="stitch"
            result="nz"
          />
          <feColorMatrix
            in="nz"
            type="matrix"
            values="0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1"
            result="noise"
          />
          <feComposite
            in="gray"
            in2="noise"
            operator="arithmetic"
            k1="0"
            k2="1"
            k3="0.7"
            k4="-0.3"
            result="sum"
          />
          <feComponentTransfer in="sum" result="maskRGB">
            <feFuncR type="discrete" tableValues="0 1" />
            <feFuncG type="discrete" tableValues="0 1" />
            <feFuncB type="discrete" tableValues="0 1" />
            <feFuncA type="linear" slope="0" intercept="1" />
          </feComponentTransfer>
          <feComposite
            in="graded"
            in2="maskRGB"
            operator="arithmetic"
            k1="1"
            k2="0"
            k3="0"
            k4="0"
          />
        </filter>
      </defs>
    </svg>
  );
}
