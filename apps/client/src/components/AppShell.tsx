import { useEffect } from "react";
import { Outlet, useLocation } from "react-router";
import { startRealtime, stopRealtime } from "../ws/connection.js";
import { BottomNav } from "./BottomNav.js";
import { NewsPrompt } from "./NewsPrompt.js";
import { Sidebar } from "./Sidebar.js";

export const AppShell = () => {
  const { pathname } = useLocation();
  const wide = pathname.startsWith("/chats");

  useEffect(() => {
    startRealtime();
    return () => {
      stopRealtime();
    };
  }, []);

  return (
    <div className={["shell", wide ? "shell-wide" : null].filter(Boolean).join(" ")}>
      <Sidebar />
      <main className="shell-main">
        <Outlet />
      </main>
      <NewsPrompt />
      <BottomNav />
    </div>
  );
};
