"use client";

import Link from "next/link";

const navStyles = `
  .pn-nav-bar {
    position: relative;
    z-index: 10;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
    background: #2e3085;
    color: #ffffff;
    border: 4px solid #2b1b5a;
    border-radius: 22px;
    box-shadow: 6px 6px 0 #2b1b5a;
    padding: 10px 20px;
    box-sizing: border-box;
  }
  .pn-nav-brand {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    color: #ffffff;
    text-decoration: none;
    font-family: 'Chewy', cursive;
    font-size: 1.5rem;
    letter-spacing: 0.5px;
  }
  .pn-nav-brand .asterisk {
    display: inline-block;
    color: #ffe45c;
    animation: pnSpin 10s linear infinite;
  }
  .pn-nav-push {
    margin-left: auto;
    color: #ffffff;
    text-decoration: none;
    font-family: 'Chewy', cursive;
    font-size: 1.3rem;
    transition: color 0.15s ease;
  }
  .pn-nav-push:hover {
    color: #ffe45c;
  }
  .pn-nav-btn {
    display: inline-block;
    text-align: center;
    text-decoration: none;
    color: #2b1b5a;
    background: #ffe45c;
    border: 3px solid #2b1b5a;
    border-radius: 16px;
    padding: 8px 20px;
    box-shadow: 4px 4px 0 #2b1b5a;
    cursor: pointer;
    font-family: 'Chewy', cursive;
    font-size: 1.15rem;
    transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
  }
  .pn-nav-btn:hover {
    background: #ff7eb6;
    transform: translate(-2px, -3px) rotate(-1.5deg);
    box-shadow: 6px 7px 0 #2b1b5a;
  }
  .pn-nav-btn:active {
    transform: translate(2px, 2px);
    box-shadow: 2px 2px 0 #2b1b5a;
  }
  @keyframes pnSpin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
`;

export default function RetroNav({ mode = "app", hideHome = false }) {
  return (
    <>
      <style>{navStyles}</style>
      <header className="pn-nav-bar">
        <Link href="/" className="pn-nav-brand">
          <span className="asterisk">✻</span>
          <span>Planet Nostalgia</span>
        </Link>
        
        {!hideHome && (
          <Link href="/" className="pn-nav-btn">
            Home
          </Link>
        )}

        <Link href="/library" className="pn-nav-push">
          Library
        </Link>

        {mode === "app" && (
          <Link href="/logout" className="pn-nav-btn">
            Log out
          </Link>
        )}

        {mode === "logged-out" && (
          <Link href="/login" className="pn-nav-btn">
            Log in
          </Link>
        )}
      </header>
    </>
  );
}
