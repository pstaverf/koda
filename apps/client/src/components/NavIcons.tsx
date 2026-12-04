type NavIconProps = {
  kind: "chats" | "profile" | "friends" | "settings";
  active: boolean;
};

const common = {
  width: 24,
  height: 24,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true
};

export const NavIcon = ({ kind, active }: NavIconProps) => {
  if (kind === "chats") {
    return (
      <svg {...common} className={active ? "nav-icon is-live" : "nav-icon"}>
        <path className="nav-icon-fill" d="M4.6 6.4h14.8a1.4 1.4 0 0 1 1.4 1.4v8.1a1.4 1.4 0 0 1-1.4 1.4H9.4L5 20.4v-3.1H4.6a1.4 1.4 0 0 1-1.4-1.4V7.8a1.4 1.4 0 0 1 1.4-1.4Z" />
        <path className="nav-icon-line" d="M8.4 10.5h7.2M8.4 13.6h4.6" />
        <circle className="nav-icon-dot" cx="17.2" cy="5.6" r="2.4" />
      </svg>
    );
  }
  if (kind === "profile") {
    return (
      <svg {...common} className={active ? "nav-icon is-live" : "nav-icon"}>
        <circle className="nav-icon-fill" cx="12" cy="8.4" r="3.9" />
        <path className="nav-icon-line" d="M4.9 20c.6-3.6 3.5-5.9 7.1-5.9s6.5 2.3 7.1 5.9" />
      </svg>
    );
  }
  if (kind === "friends") {
    return (
      <svg {...common} className={active ? "nav-icon is-live" : "nav-icon"}>
        <circle className="nav-icon-fill" cx="9.2" cy="9" r="3.4" />
        <path className="nav-icon-line" d="M3.2 19.4c.5-3.1 2.9-5.1 6-5.1s5.5 2 6 5.1" />
        <path className="nav-icon-line nav-icon-second" d="M15.4 6.2a3.1 3.1 0 0 1 0 5.9M17.2 14.8c2 .5 3.4 2.1 3.8 4.3" />
      </svg>
    );
  }
  return (
    <svg {...common} className={active ? "nav-icon is-live" : "nav-icon"}>
      <path className="nav-icon-line" d="M4 7.4h16M4 12h16M4 16.6h16" />
      <circle className="nav-icon-dot" cx="9" cy="7.4" r="2.1" />
      <circle className="nav-icon-dot" cx="15.4" cy="12" r="2.1" />
      <circle className="nav-icon-dot" cx="8.2" cy="16.6" r="2.1" />
    </svg>
  );
};
