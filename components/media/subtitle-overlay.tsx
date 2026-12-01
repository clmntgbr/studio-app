"use client"

import { cn } from "@/lib/utils"
import {
  activeWordIndex,
  findCueAt,
  type SubtitleCue,
} from "@/lib/watch/subtitle-cues"
import { useEffect, useState } from "react"

export type SubtitleLook = {
  fontFamily: string
  fontSize: number
  baseColor: string
  highlightColor: string
  outlineColor: string
  outlineSize: number
  uppercase: boolean
  verticalPercent: number
}

export const DEFAULT_SUBTITLE_LOOK: SubtitleLook = {
  fontFamily: "DejaVu Sans",
  fontSize: 64,
  baseColor: "#FFFFFF",
  highlightColor: "#FFE600",
  outlineColor: "#000000",
  outlineSize: 3,
  uppercase: true,
  verticalPercent: 88,
}

type Props = {
  video: HTMLVideoElement | null
  cues: SubtitleCue[]
  look?: Partial<SubtitleLook>
  className?: string
  compact?: boolean
}

type Frame = {
  cue: SubtitleCue
  active: number
}

function outlineShadow(color: string, size: number) {
  const s = Math.max(0, Math.min(8, size))
  if (s <= 0) return `1px 2px 3px rgba(0,0,0,0.45)`
  const px = Math.max(1, Math.round(s * 0.45))
  const ring: string[] = []
  for (let x = -px; x <= px; x++) {
    for (let y = -px; y <= px; y++) {
      if (x === 0 && y === 0) continue
      if (x * x + y * y > px * px + 1) continue
      ring.push(`${x}px ${y}px 0 ${color}`)
    }
  }
  ring.push(`1px 2px 3px rgba(0,0,0,0.45)`)
  return ring.join(", ")
}

/** Karaoke overlay — look mirrors burn-in ASS style. */
export function SubtitleOverlay({
  video,
  cues,
  look: lookProp,
  className,
  compact,
}: Props) {
  const look = { ...DEFAULT_SUBTITLE_LOOK, ...lookProp }
  const [frame, setFrame] = useState<Frame | null>(null)

  useEffect(() => {
    if (!video || cues.length === 0) {
      setFrame(null)
      return
    }

    const update = () => {
      const ms = Math.round(video.currentTime * 1000)
      const cue = findCueAt(cues, ms)
      if (!cue) {
        setFrame(null)
        return
      }
      setFrame({ cue, active: activeWordIndex(cue, ms) })
    }

    update()
    video.addEventListener("timeupdate", update)
    video.addEventListener("seeked", update)
    video.addEventListener("play", update)
    return () => {
      video.removeEventListener("timeupdate", update)
      video.removeEventListener("seeked", update)
      video.removeEventListener("play", update)
    }
  }, [video, cues])

  if (!frame) return null

  const { cue, active } = frame
  // Match ASS {\an5\pos(x, PlayResY * p/100)}: center of the line at p% from top.
  const topPct = Math.max(0, Math.min(100, look.verticalPercent))
  // ASS Fontsize is in PlayResY units (default 1080). Scale with container height.
  const fontCqh = (look.fontSize / 1080) * 100
  const outlineCqh = (Math.max(0, look.outlineSize) / 1080) * 100

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-0 z-10 flex justify-center px-2",
        className
      )}
      style={{
        top: `${topPct}%`,
        transform: "translateY(-50%)",
      }}
      aria-live="polite"
    >
      <p
        className={cn(
          "max-w-[94%] text-center font-normal tracking-normal",
          look.uppercase && "uppercase"
        )}
        style={{
          fontFamily: `"${look.fontFamily}", "Helvetica Neue", Arial, sans-serif`,
          fontSize: compact
            ? `max(9px, ${fontCqh}cqh)`
            : `max(12px, ${fontCqh}cqh)`,
          lineHeight: 1.2,
          // Approximate ASS Outline thickness in container height units.
          textShadow: outlineShadow(
            look.outlineColor,
            Math.max(1, Math.round((outlineCqh / 100) * (compact ? 180 : 360)))
          ),
        }}
      >
        {cue.words.map((w, i) => {
          const isActive = i === active
          return (
            <span key={`${w.startMs}-${i}`}>
              {i > 0 ? " " : null}
              <span
                className={cn(
                  "inline-block transition-transform duration-75",
                  isActive && "scale-[1.06]"
                )}
                style={{
                  color: isActive ? look.highlightColor : look.baseColor,
                }}
              >
                {w.text}
              </span>
            </span>
          )
        })}
      </p>
    </div>
  )
}
