"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const sidebarStyles = `
  .pn-side-menu {
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: 170px;
    flex-shrink: 0;
  }
  .pn-role-badge {
    text-align: center;
    border: 3px solid #2b1b5a;
    border-radius: 20px;
    padding: 6px 12px;
    font-family: 'Chewy', cursive;
    font-size: 1.15rem;
    box-shadow: 3px 3px 0 #2b1b5a;
    user-select: none;
    letter-spacing: 0.5px;
    text-transform: capitalize;
  }
  .pn-role-badge.guest {
    background: #d4d4db;
    color: #2b1b5a;
  }
  .pn-role-badge.user {
    background: #3ed6c4;
    color: #2b1b5a;
  }
  .pn-role-badge.artist {
    background: #ff7eb6;
    color: #ffffff;
    -webkit-text-stroke: 0.5px #2b1b5a;
  }
  .pn-side-btn {
    display: inline-block;
    text-align: center;
    text-decoration: none;
    color: #2b1b5a;
    background: #ffe45c;
    border: 3px solid #2b1b5a;
    border-radius: 16px;
    padding: 9px 14px;
    box-shadow: 4px 4px 0 #2b1b5a;
    cursor: pointer;
    font-family: 'Chewy', cursive;
    font-size: 1.15rem;
    transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
    user-select: none;
  }
  .pn-side-btn:nth-child(odd) {
    transform: rotate(-1.5deg);
  }
  .pn-side-btn:nth-child(even) {
    transform: rotate(1.5deg);
  }
  .pn-side-btn:hover {
    background: #ff7eb6;
    transform: translate(-2px, -3px) rotate(-2.5deg) scale(1.02);
    box-shadow: 6px 7px 0 #2b1b5a;
  }
  .pn-side-btn.active {
    background: #ff7eb6;
    box-shadow: 6px 6px 0 #2b1b5a;
    transform: scale(1.04) rotate(0deg);
  }
`;

const GUEST_ITEMS = [
  { label: "Watchlist", href: "/login" },
  { label: "AI Agent", href: "/quiz" },
  { label: "Random suggestions", href: "/random" }
];

const USER_ITEMS = [
  { label: "Profile", href: "/profile" },
  { label: "Watchlist", href: "/watchlist" },
  { label: "Posts", href: "/posts" },
  { label: "AI Agent", href: "/quiz" },
  { label: "Random suggestions", href: "/random" },
{ label: "Reposts", href: "/reposts" },
  { label: "Liked Posts", href: "/liked" },
];

const ARTIST_ITEMS = [
  { label: "Profile", href: "/profile" },
  { label: "Posts", href: "/posts" },
  { label: "Saved Posts", href: "/library" },
  { label: "Watchlist", href: "/watchlist" },
  { label: "Reposts", href: "/library" },
  { label: "Archived work", href: "/works" },
  { label: "AI Agent", href: "/quiz" },
  { label: "Random suggestions", href: "/random" },
  { label: "Dashboard", href: "/dashboard" },
  { label: "Reposts", href: "/reposts" },
  { label: "Liked Posts", href: "/liked" },
];

export default function RetroSidebar() {
  const pathname = usePathname();
  const [role, setRole] = useState(null); // null = guest, "user", or "artist"
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const savedRole = localStorage.getItem("planet_nostalgia_role");
    setRole(savedRole);
    setMounted(true);
  }, [pathname]);

  const activeRole = role === "artist" || role === "user" ? role : "guest";

  const navItems =
    activeRole === "artist"
      ? ARTIST_ITEMS
      : activeRole === "user"
      ? USER_ITEMS
      : GUEST_ITEMS;

  return (
    <>
      <style>{sidebarStyles}</style>
      <aside className="pn-side-menu" aria-label="Nostalgia Navigation">
        {mounted && (
          <div className={`pn-role-badge ${activeRole}`}>
            Role: {activeRole}
          </div>
        )}

        {navItems.map((item) => {
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.label}
              href={item.href}
              className={`pn-side-btn ${isActive ? "active" : ""}`}
            >
              {item.label}
            </Link>
          );
        })}
      </aside>
    </>
  );
}