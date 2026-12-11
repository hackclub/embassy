import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { personaCopy } from "../../../personaCopy";
import { shareHighlights, shareImageSize } from "../../../shareText";
import { loadShared } from "../loadShared";

const lime = "#CDF564";
const navy = "#1E3264";
const ink = "#1A1A1A";
const pink = "#F037A5";

// a missing font file falls back to the built-in font instead of failing the embed
function loadFont(fileName: string) {
  return readFile(join(process.cwd(), "app/fonts", fileName)).catch(() => null);
}

const displayFont = loadFont("antonRegular.ttf");
const bodyFont = loadFont("openRundeBold.woff");

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const shared = await loadShared(code);
  if (!shared) return new Response("not found", { status: 404 });

  const { stats, ownerName } = shared;
  const highlights = shareHighlights(stats).slice(0, 4);
  const [displayData, bodyData] = await Promise.all([displayFont, bodyFont]);
  const display = displayData ? "Anton" : undefined;
  const fonts = [
    ...(displayData ? [{ name: "Anton", data: displayData, weight: 400 as const, style: "normal" as const }] : []),
    ...(bodyData ? [{ name: "Open Runde", data: bodyData, weight: 700 as const, style: "normal" as const }] : [])
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          backgroundColor: navy,
          padding: 40,
          fontFamily: bodyData ? "Open Runde" : undefined,
          fontWeight: 700
        }}
      >
        <div
          style={{
            position: "absolute",
            right: -120,
            top: -120,
            width: 420,
            height: 420,
            borderRadius: 999,
            backgroundColor: pink,
            display: "flex"
          }}
        />
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            backgroundColor: lime,
            color: ink,
            borderRadius: 28,
            padding: "40px 52px"
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontFamily: display, fontSize: 64, lineHeight: 1, textTransform: "uppercase" }}>
                my 2026 wrapped
              </div>
              <div style={{ display: "flex", fontSize: 28, marginTop: 8 }}>{ownerName ?? "a maker"}</div>
            </div>
            {stats.topPercent !== null && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 150,
                  height: 150,
                  borderRadius: 999,
                  backgroundColor: ink,
                  color: lime,
                  fontFamily: display,
                  fontSize: 44,
                  lineHeight: 1,
                  textAlign: "center"
                }}
              >
                {`TOP ${stats.topPercent}%`}
              </div>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 26 }}>maker persona</div>
            <div style={{ display: "flex", fontFamily: display, fontSize: 132, lineHeight: 0.9, textTransform: "uppercase" }}>
              {personaCopy[stats.persona].title}
            </div>
          </div>

          <div style={{ display: "flex", gap: 36 }}>
            {highlights.map((highlight) => (
              <div key={highlight.label} style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", fontSize: 20, textTransform: "uppercase", letterSpacing: 1 }}>
                  {highlight.label}
                </div>
                <div style={{ display: "flex", fontFamily: display, fontSize: 72, lineHeight: 1 }}>{highlight.value}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    {
      ...shareImageSize,
      fonts: fonts.length > 0 ? fonts : undefined,
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" }
    }
  );
}
