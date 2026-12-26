"use client";

import { createContext, useContext } from "react";
import type { Tone } from "@/lib/tone";

const ToneContext = createContext<Tone>("fun");

export function ToneProvider({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <ToneContext value={tone}>{children}</ToneContext>;
}

/** 目前活動是否為專業風格（研討會） */
export const useIsPro = () => useContext(ToneContext) === "pro";
