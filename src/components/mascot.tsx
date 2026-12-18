"use client";

import { useEffect, useRef, useState } from "react";

export type MascotState = "idle" | "reading" | "extracting" | "thinking" | "success" | "error";

type MascotProps = {
  state: MascotState;
  message?: string;
};

const defaultMessages: Record<MascotState, string> = {
  idle: "Выберите новость — я помогу с рутиной.",
  reading: "Обновляю ленты…",
  extracting: "Загружаю полный текст…",
  thinking: "Готовлю черновик…",
  success: "Готово. Проверьте результат.",
  error: "Не удалось выполнить запрос.",
};

export default function Mascot({ state, message }: MascotProps) {
  const [hidden, setHidden] = useState(false);
  const [bubbleOpen, setBubbleOpen] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const text = message || defaultMessages[state];

  useEffect(() => {
    setHidden(window.localStorage.getItem("yaminion-mascot-hidden") === "true");
  }, []);

  useEffect(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (state === "idle") return;
    setBubbleOpen(true);
    hideTimer.current = setTimeout(() => setBubbleOpen(false), state === "error" ? 5200 : 3600);
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [state, message]);

  function toggleBubble() {
    const next = !bubbleOpen;
    setBubbleOpen(next);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (next) hideTimer.current = setTimeout(() => setBubbleOpen(false), 4200);
  }

  function showMascot() {
    window.localStorage.removeItem("yaminion-mascot-hidden");
    setHidden(false);
  }

  function hideMascot() {
    window.localStorage.setItem("yaminion-mascot-hidden", "true");
    setHidden(true);
    setBubbleOpen(false);
  }

  if (hidden) {
    return (
      <button className="mascot-reopen" onClick={showMascot} aria-label="Показать маскота YaMinion" title="Показать помощника">
        <span aria-hidden="true">Y</span>
      </button>
    );
  }

  return (
    <aside className={`mascot-dock mascot-state-${state}`} aria-label="Помощник YaMinion">
      {bubbleOpen && (
        <div className={`mascot-bubble ${state === "error" ? "mascot-bubble-error" : ""}`} role={state === "error" ? "alert" : "status"}>
          <span>{text}</span>
        </div>
      )}
      <button
        className="mascot-character"
        onClick={toggleBubble}
        aria-label={bubbleOpen ? "Скрыть подсказку помощника" : "Показать подсказку помощника"}
        aria-expanded={bubbleOpen}
        title="Помощник YaMinion"
      >
        <svg viewBox="0 0 88 88" aria-hidden="true" focusable="false">
          <ellipse cx="43" cy="79" rx="23" ry="4" className="mascot-shadow" />
          <path d="M24 34c0-13 8-22 20-22s20 9 20 22v26c0 12-8 19-20 19S24 72 24 60V34Z" className="mascot-body" />
          <path d="M25 38c-7 3-11 8-12 15 0 3 2 5 5 4l9-6m36-13c7 3 11 8 12 15 0 3-2 5-5 4l-9-6" className="mascot-arms" />
          <path d="M31 23c4-5 8-7 13-7s10 2 14 7" className="mascot-cap" />
          <circle cx="37" cy="43" r="7.3" className="mascot-eye" />
          <circle cx="54" cy="43" r="7.3" className="mascot-eye" />
          <g className="mascot-pupils">
            <circle cx="39" cy="44" r="3.25" className="mascot-pupil" />
            <circle cx="56" cy="44" r="3.25" className="mascot-pupil" />
            <circle cx="40" cy="42.5" r="1.1" className="mascot-glint" />
            <circle cx="57" cy="42.5" r="1.1" className="mascot-glint" />
          </g>
          <path d="M41 56c2 2 5 2 8 0" className="mascot-mouth" />
          <path d="M29 66c4 4 9 6 15 6s11-2 15-6" className="mascot-belly-line" />
          <circle cx="43" cy="10" r="3" className="mascot-antenna" />
          <path d="M67 23l2.2 4.4 4.8 1-4.8 1.1-2.2 4.3-1.2-4.3-4.8-1.1 4.8-1L67 23Z" className="mascot-spark" />
        </svg>
      </button>
      <button className="mascot-dismiss" onClick={hideMascot} aria-label="Скрыть маскота" title="Скрыть помощника">×</button>
    </aside>
  );
}
