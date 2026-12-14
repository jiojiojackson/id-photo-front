import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};

export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(145deg, #1a8cff 0%, #005ec4 100%)",
        }}
      >
        <svg width="118" height="118" viewBox="0 0 64 64" fill="none">
          <rect
            x="13"
            y="10"
            width="38"
            height="44"
            rx="8"
            fill="rgba(255,255,255,0.18)"
            stroke="rgba(255,255,255,0.92)"
            strokeWidth="2.4"
          />
          <circle cx="32" cy="25" r="7.4" fill="#ffffff" />
          <path d="M19.5 47c1.2-6.9 6.1-11.2 12.5-11.2S43.3 40.1 44.5 47H19.5Z" fill="#ffffff" />
          <path
            d="M8 16v-4a4 4 0 0 1 4-4h4M48 8h4a4 4 0 0 1 4 4v4M56 48v4a4 4 0 0 1-4 4h-4M16 56h-4a4 4 0 0 1-4-4v-4"
            stroke="rgba(255,255,255,0.75)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      </div>
    ),
    {
      ...size,
    },
  );
}
