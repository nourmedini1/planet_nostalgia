"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import RetroNav from "../../components/RetroNav";
import RetroSidebar from "../../components/RetroSidebar";
import { SHOWS, getWatchlist, removeFromWatchlist } from "../../components/shows";


const watchlistStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .pn-watchlist-page {
    --ink: #2b1b5a;
    --pn-cream: #fbf5e0;
    --pn-yellow: #ffe45c;
    --pn-pink: #ffa6aa;
    --pn-hotpink: #ff7eb6;
    --pn-pill-gray: #dad9df;
    min-height: 100vh;
    padding: 20px 28px 48px;
    background-color: var(--pn-cream);
    background-image: radial-gradient(#f3dfa0 18%, transparent 20%);
    background-size: 28px 28px;
    color: var(--ink);
    font-family: 'Fredoka', sans-serif;
    box-sizing: border-box;
  }
  .pn-watchlist-body {
    display: flex;
    gap: 36px;
    margin-top: 28px;
  }
  .pn-watchlist-main {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .pn-watchlist-header {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
    margin-bottom: 24px;
  }
  .pn-watchlist-title {
    font-family: 'Chewy', cursive;
    font-size: 4.4rem;
    margin: 0;
    color: var(--ink);
    letter-spacing: 1px;
  }
  .pn-watchlist-search-icon {
    font-size: 2.2rem;
    user-select: none;
    transform: translateY(2px);
  }
  .pn-watchlist-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 34px;
    justify-content: center;
    width: 100%;
    max-width: 960px;
  }
  .pn-watch-item-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }
  .pn-watch-pill {
    background: var(--pn-pill-gray);
    border: 3.5px solid var(--ink);
    border-radius: 30px;
    padding: 6px 28px;
    font-family: 'Chewy', cursive;
    font-size: 1.6rem;
    box-shadow: 4px 4px 0 var(--ink);
    color: var(--ink);
    text-align: center;
  }
  .pn-watch-poster-link {
    display: block;
    text-decoration: none;
    transition: transform 0.18s ease;
  }
  .pn-watch-poster-link:hover {
    transform: scale(1.04) rotate(-1deg);
  }
  .pn-watch-poster-img {
    width: 215px;
    height: 295px;
    object-fit: cover;
    border-radius: 18px;
    border: 4px solid var(--ink);
    box-shadow: 6px 6px 0 var(--ink);
    background: #ffffff;
    display: block;
  }
  .pn-watch-delete-btn {
    display: inline-block;
    text-align: center;
    border: 3.5px solid var(--ink);
    border-radius: 16px;
    background: var(--pn-pink);
    color: var(--ink);
    min-width: 140px;
    padding: 8px 18px;
    box-shadow: 4px 4px 0 var(--ink);
    cursor: pointer;
    font-family: 'Chewy', cursive;
    font-size: 1.25rem;
    transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
  }
  .pn-watch-delete-btn:hover {
    background: #ff5277;
    transform: translate(-2px, -3px) rotate(-1.5deg);
    box-shadow: 6px 7px 0 var(--ink);
  }
  .pn-watch-delete-btn:active {
    transform: translate(2px, 2px);
    box-shadow: 2px 2px 0 var(--ink);
  }
  .pn-watch-empty-box {
    background: #ffffff;
    border: 4px solid var(--ink);
    padding: 34px 28px;
    border-radius: 28px;
    box-shadow: 6px 6px 0 var(--ink);
    text-align: center;
    max-width: 520px;
    margin-top: 24px;
  }
  .pn-watch-empty-box h2 {
    font-family: 'Chewy', cursive;
    font-size: 2.2rem;
    margin: 0 0 10px;
  }
`;

export default function WatchlistPage() {
  const [savedSlugs, setSavedSlugs] = useState([]);
  
  useEffect(() => {
  const role = localStorage.getItem("planet_nostalgia_role");
  if (!role) {
    window.location.href = "/login";
  }
}, []);

  function handleDelete(slug) {
    removeFromWatchlist(slug);
    setSavedSlugs((prev) => prev.filter((s) => s !== slug));
  }

  const showsInWatchlist = SHOWS.filter((show) => savedSlugs.includes(show.slug));

  return (
    <div className="pn-watchlist-page">
      <style>{watchlistStyles}</style>
      <RetroNav mode="app" />

      <div className="pn-watchlist-body">
        <RetroSidebar />

        <main className="pn-watchlist-main">
          <div className="pn-watchlist-header">
            <h1 className="pn-watchlist-title">Watchlist</h1>
            <span className="pn-watchlist-search-icon" aria-label="Search icon">🔍</span>
          </div>

          {showsInWatchlist.length === 0 ? (
            <div className="pn-watch-empty-box">
              <h2>Watchlist is all cleared!</h2>
              <p>Pick some golden cartoons from the library or roll for random suggestions.</p>
              <div style={{ display: "flex", gap: "12px", justifyContent: "center", marginTop: "18px" }}>
                <Link href="/library" className="pn-watch-delete-btn" style={{ background: "#ffe45c" }}>
                  Browse Library
                </Link>
                <Link href="/random" className="pn-watch-delete-btn" style={{ background: "#3ed6c4" }}>
                  Random Picks
                </Link>
              </div>
            </div>
          ) : (
            <div className="pn-watchlist-grid">
              {showsInWatchlist.map((show) => (
                <div key={show.slug} className="pn-watch-item-card">
                  <span className="pn-watch-pill">{show.title}</span>

                  <Link href={`/library/${show.slug}`} className="pn-watch-poster-link">
                    <img
                      src={`/posters/${show.slug}.jpg`}
                      onError={(e) => {
                        e.currentTarget.src =
                          "https://placehold.co/300x420/ffe45c/2b1b5a?text=" +
                          encodeURIComponent(show.title);
                      }}
                      alt={show.title}
                      className="pn-watch-poster-img"
                    />
                  </Link>

                  <button
                    type="button"
                    className="pn-watch-delete-btn"
                    onClick={() => handleDelete(show.slug)}
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}