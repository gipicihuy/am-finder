import { Fragment } from "react";
import { TikTokLogo, YouTubeLogo } from "@/components/PlatformLogos";

/** Ganti kata "TikTok" / "YouTube" di dalam kalimat dengan logo + nama. */
function withPlatformLogos(text: string) {
  return text.split(/(TikTok|YouTube)/).map((part, i) => {
    if (part === "TikTok" || part === "YouTube") {
      return (
        <span className="how-platform" key={i}>
          {part === "TikTok" ? <TikTokLogo /> : <YouTubeLogo />}
          {part}
        </span>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/** Blok "Step by step" yang dipakai di tab Link dan tab Cari Preset. */
export function HowSteps({
  title,
  steps,
  platformLogos = false,
}: {
  title: string;
  steps: string[];
  /** Tampilkan logo TikTok/YouTube inline di dalam teks langkah. */
  platformLogos?: boolean;
}) {
  return (
    <section className="how" data-nosnippet>
      <h2 className="how-title">{title}</h2>
      <ol className="how-list">
        {steps.map((step, index) => (
          <li key={step}>
            <span className="how-num" aria-hidden="true">
              {index + 1}
            </span>
            <span>{platformLogos ? withPlatformLogos(step) : step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
