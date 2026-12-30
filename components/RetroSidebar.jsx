"use client";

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

const NAV_ITEMS = [
  { label: "Profil", href: "/profile" },
  { label: "Posts", href: "/library" },
  { label: "Saved Postes", href: "/library" },
  { label: "Watchlist", href: "/watchlist" },
  { label: "Reposts", href: "/library" },
  { label: "AI Agent", href: "/quiz" },
  { label: "Random suggestions", href: "/random" }
];

export default function RetroSidebar() {
  const pathname = usePathname();

  return (
    <>
      <style>{sidebarStyles}</style>
      <aside className="pn-side-menu" aria-label="Nostalgia Navigation">
        {NAV_ITEMS.map((item) => {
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
