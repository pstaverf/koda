import { MessageCircle, Settings, UserRound, Users } from "lucide-react";
import { useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { paths } from "../routes.js";
import { strings } from "../strings.js";

const items = [
  { to: paths.chats, label: strings.nav.chats, icon: MessageCircle },
  { to: paths.profile, label: strings.nav.profile, icon: UserRound },
  { to: paths.friends, label: strings.nav.friends, icon: Users },
  { to: paths.settings, label: strings.nav.settings, icon: Settings }
];

const NAV_PADDING = 6;
const DRAG_THRESHOLD = 5;

const isActivePath = (to: string, pathname: string): boolean => {
  if (to === paths.chats) return pathname.startsWith(paths.chats);
  if (to === paths.profile) return pathname === paths.profile || pathname.startsWith("/users/");
  return pathname === to;
};

type DragState = {
  pointerId: number;
  startX: number;
  moved: boolean;
  index: number;
};

export const BottomNav = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const navRef = useRef<HTMLElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);
  const [pressed, setPressed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [hoverIndex, setHoverIndex] = useState(-1);

  const activeIndex = Math.max(0, items.findIndex((item) => isActivePath(item.to, pathname)));

  const geometry = () => {
    const nav = navRef.current;
    if (nav === null) return null;
    const rect = nav.getBoundingClientRect();
    const inner = rect.width - NAV_PADDING * 2;
    return { left: rect.left + NAV_PADDING, inner, width: inner / items.length };
  };

  const indexAt = (clientX: number): number => {
    const geo = geometry();
    if (geo === null) return 0;
    const index = Math.floor((clientX - geo.left) / geo.width);
    return Math.max(0, Math.min(items.length - 1, index));
  };

  const moveLens = (clientX: number) => {
    const nav = navRef.current;
    const geo = geometry();
    if (nav === null || geo === null) return;
    const offset = Math.max(0, Math.min(geo.inner - geo.width, clientX - geo.left - geo.width / 2));
    nav.style.setProperty("--lens-x", `${offset}px`);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    setPressed(true);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      moved: false,
      index: indexAt(event.clientX)
    };
    try {
      navRef.current?.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is best-effort */
    }
  };

  const resetPointerState = () => {
    dragRef.current = null;
    setPressed(false);
    setDragging(false);
    setHoverIndex(-1);
    navRef.current?.style.removeProperty("--lens-x");
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    if (!drag.moved) {
      if (Math.abs(event.clientX - drag.startX) < DRAG_THRESHOLD) return;
      drag.moved = true;
      setDragging(true);
      try {
        navRef.current?.setPointerCapture(event.pointerId);
      } catch {
        /* pointer capture is best-effort */
      }
    }
    moveLens(event.clientX);
    const index = indexAt(event.clientX);
    if (index !== drag.index) {
      drag.index = index;
      setHoverIndex(index);
    } else if (hoverIndex === -1) {
      setHoverIndex(index);
    }
    if (event.cancelable) event.preventDefault();
  };

  const finishDrag = (event: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setPressed(false);
    setDragging(false);
    setHoverIndex(-1);
    try {
      navRef.current?.releasePointerCapture(drag.pointerId);
    } catch {
      /* pointer capture is best-effort */
    }
    if (!drag.moved) return;
    navRef.current?.style.removeProperty("--lens-x");
    if (!cancelled) {
      const target = items[indexAt(event.clientX)];
      if (target !== undefined) navigate(target.to);
    }
    suppressClickRef.current = true;
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 120);
  };

  return (
    <nav
      ref={navRef}
      className={[
        "bottom-nav",
        pressed ? "is-pressed" : null,
        dragging ? "is-dragging" : null
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label={strings.nav.label}
      style={{ "--nav-i": activeIndex } as CSSProperties}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(event) => finishDrag(event, false)}
      onPointerCancel={(event) => finishDrag(event, true)}
      onLostPointerCapture={() => {
        if (dragRef.current !== null) resetPointerState();
      }}
    >
      <span className="nav-lens" aria-hidden="true" />
      {items.map((item, index) => {
        const active = index === activeIndex;
        const highlighted = index === hoverIndex;
        return (
          <button
            key={item.to}
            type="button"
            className={["nav-item", active ? "is-active" : null, highlighted ? "is-hovered" : null]
              .filter(Boolean)
              .join(" ")}
            aria-current={active ? "page" : undefined}
            onClick={() => {
              if (suppressClickRef.current) return;
              navigate(item.to);
            }}
          >
            <span className="nav-item-icon">
              <item.icon size={23} strokeWidth={1.8} fill={active ? "currentColor" : "none"} aria-hidden="true" />
            </span>
            <span className="nav-item-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
