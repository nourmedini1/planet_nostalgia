"use client";

import { useState } from "react";
import { Lottie } from "lottie-react";
import RetroNav from "../components/RetroNav";
import stars from "../components/stars.json";
import snoopy from "../components/snoopy.json";

const css = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .logged-out {
    --mx: 50%;
    --my: 40%;
    color-scheme: light;
    position: relative;
    overflow: hidden;
    box-sizing: border-box;
    min-height: 100vh;
    padding: 16px 28px;
    background-color: #fbf5e0;
    background-image:
      radial-gradient(circle at var(--mx) var(--my), #ff7eb638 0%, transparent 30%),
      radial-gradient(#f3dfa0 18%, transparent 20%);
    background-size: 100% 100%, 28px 28px;
    background-position:
      0 0,
      calc((var(--mx) - 50%) * -0.25) calc((var(--my) - 50%) * -0.25);
    transition: background-position 0.18s ease-out;
    color: #2b1b5a;
    font-family: Fredoka, sans-serif;
  }
  .center {
    position: relative;
    z-index: 2;
    max-width: 720px;
    margin: 48px auto 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 28px;
  }
  .search-wrap {
    position: relative;
    width: 100%;
    max-width: 520px;
  }
  .search-icon {
    position: absolute;
    left: 16px;
    top: 50%;
    transform: translateY(-50%);
    color: #34358a;
    pointer-events: none;
  }
  .search-input {
    box-sizing: border-box;
    width: 100%;
    padding: 12px 20px 12px 44px;
    background: #fff;
    color: #2b1b5a;
    border: 3px solid #2b1b5a;
    border-radius: 30px;
    box-shadow: 5px 5px 0 #2b1b5a;
    font: 600 1rem Fredoka, sans-serif;
    transition: transform .25s ease, background .25s ease;
  }
  .search-input:focus {
    outline: none;
    transform: translateY(-2px);
    background: #fff0f6;
  }
  .cloud-box {
    max-width: 500px;
    padding: 46px 44px;
    background: #3ed6c4;
    border: 4px solid #2b1b5a;
    border-radius: 999px;
    box-shadow: 5px 5px 0 #2b1b5a;
    text-align: center;
    animation: gentleFloat 5s ease-in-out infinite;
  }
  .cloud-box p {
    margin: 0;
    font-family: Chewy, cursive;
    font-size: 1.55rem;
    line-height: 1.35;
    color: #2b1b5a;
  }
  .note {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
    color: #2e3085;
  }
  .side-lottie {
    position: fixed;
    bottom: 20px;
    z-index: 1;
    width: 170px;
    pointer-events: none;
    animation: gentleFloat 5s ease-in-out infinite;
  }
  .side-lottie.left { left: 24px; }
  .side-lottie.right { right: 24px; transform: scaleX(-1); }
  @media (max-width: 768px) {
    .side-lottie { display: none; }
  }
  @keyframes gentleFloat { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
  .snoopy-walker {
    position: fixed;
    bottom: 8px;
    left: 0;
    width: 110px;
    z-index: 2;
    pointer-events: none;
    animation: snoopyWalk 10s linear infinite;
  }
  @keyframes snoopyWalk {
    0% { transform: translateX(-110px) scaleX(1); }
    48% { transform: translateX(100vw) scaleX(1); }
    50% { transform: translateX(100vw) scaleX(-1); }
    98% { transform: translateX(-110px) scaleX(-1); }
    100% { transform: translateX(-110px) scaleX(1); }
  }
`;

export default function LandingPage() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [pointer, setPointer] = useState({ x: 50, y: 40 });

  function handleSearch(e) {
    e.preventDefault();
    if (!query.trim()) {
      setStatus("Type a cartoon title to search!");
      return;
    }
    setStatus(`Showing public results for "${query.trim()}" (demo).`);
  }

  function handleMouseMove(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100));
    setPointer({ x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) });
  }

  return (
    <div
      className="logged-out"
      onMouseMove={handleMouseMove}
      style={{ "--mx": `${pointer.x}%`, "--my": `${pointer.y}%` }}
    >
      <style>{css}</style>

      <RetroNav mode="logged-out" hideHome />

      <main className="center">
        <form className="search-wrap" onSubmit={handleSearch}>
          <span className="search-icon" aria-hidden="true">🔍</span>
          <input
            type="text"
            className="search-input"
            placeholder="Let us help you find your next watch !"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </form>

        <section className="cloud-box" aria-label="About Planet Nostalgia">
          <p>
            Your time machine for classic cartoons. Post your retro art, debate your favorite episodes, and connect with fellow animation fans.
          </p>
        </section>

        {status && <p className="note" aria-live="polite">{status}</p>}
      </main>

      <div className="side-lottie left" aria-hidden="true">
        <Lottie src={stars} loop autoplay style={{ width: "100%" }} />
      </div>

      <div className="side-lottie right" aria-hidden="true">
        <Lottie src={stars} loop autoplay style={{ width: "100%" }} />
      </div>

      <div className="snoopy-walker" aria-hidden="true">
        <Lottie src={snoopy} loop autoplay style={{ width: "100%" }} />
      </div>
    </div>
  );
}
