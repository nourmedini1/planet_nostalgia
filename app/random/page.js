"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import RetroNav from "../../components/RetroNav";
import RetroSidebar from "../../components/RetroSidebar";
import {
  SHOWS,
  addToWatchlist,
  removeFromWatchlist,
  isInWatchlist,
} from "../../components/shows";

// Pick a deterministic cartoon based on today's date
function getDailyShowIndex() {
  const today = new Date();
  const dayKey =
    today.getFullYear() * 10000 +
    (today.getMonth() + 1) * 100 +
    today.getDate();
  return dayKey % SHOWS.length;
}




const randomStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .pn-random-page {
    --ink: #2b1b5a;
    --pn-cream: #fbf5e0;
    --pn-yellow: #ffe45c;
    --pn-pink: #ffa6aa;
    --pn-hotpink: #ff7eb6;
    --pn-spotlight-gray: #dad9df;
    min-height: 100vh;
    padding: 20px 28px 48px;
    background-color: var(--pn-cream);
    background-image: radial-gradient(#f3dfa0 18%, transparent 20%);
    background-size: 28px 28px;
    color: var(--ink);
    font-family: 'Fredoka', sans-serif;
    box-sizing: border-box;
  }
  .pn-random-body {
    display: flex;
    gap: 36px;
    margin-top: 28px;
  }
  .pn-random-main {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .pn-random-title {
    font-family: 'Chewy', cursive;
    font-size: 4.2rem;
    margin: 0 0 18px;
    color: var(--ink);
    text-align: center;
  }
  .pn-spotlight-box {
    box-sizing: border-box;
    width: 100%;
    max-width: 760px;
    background: var(--pn-spotlight-gray);
    border: 4px solid var(--ink);
    border-radius: 34px;
    box-shadow: 6px 6px 0 var(--ink);
    padding: 26px 30px;
    display: flex;
    gap: 32px;
    align-items: center;
  }
  .pn-spotlight-poster {
    width: 210px;
    height: 260px;
    object-fit: cover;
    border-radius: 20px;
    border: 3.5px solid var(--ink);
    box-shadow: 4px 4px 0 var(--ink);
    background: #ffffff;
    flex-shrink: 0;
  }
  .pn-spotlight-content {
    flex: 1;
    display: flex;
    flex-direction: column;
  }
  .pn-spotlight-show-name {
    font-family: 'Chewy', cursive;
    font-size: 2.8rem;
    margin: 0 0 10px;
    color: #920f0f;
    -webkit-text-stroke: 1px #440000;
  }
  .pn-spotlight-quote {
    font-family: 'Chewy', cursive;
    font-size: 1.85rem;
    line-height: 1.35;
    margin: 0 0 18px;
    color: var(--ink);
  }
  .pn-spotlight-controls {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
  }
  .pn-random-btn {
    display: inline-block;
    text-align: center;
    text-decoration: none;
    color: var(--ink);
    background: var(--pn-yellow);
    border: 3px solid var(--ink);
    border-radius: 16px;
    padding: 8px 18px;
    box-shadow: 4px 4px 0 var(--ink);
    cursor: pointer;
    font-family: 'Chewy', cursive;
    font-size: 1.15rem;
    transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
  }
  .pn-random-btn:hover {
    background: var(--pn-hotpink);
    transform: translate(-2px, -3px) rotate(-1.5deg);
    box-shadow: 6px 7px 0 var(--ink);
  }
  .pn-random-btn:active {
    transform: translate(2px, 2px);
    box-shadow: 2px 2px 0 var(--ink);
  }
  .pn-random-divider {
    width: 100%;
    max-width: 760px;
    height: 3px;
    background: var(--ink);
    margin: 32px 0 24px;
  }
  .pn-impress-btn {
    background: var(--pn-pink);
    font-size: 2.3rem;
    padding: 16px 36px;
    border-radius: 22px;
    line-height: 1.25;
    margin-bottom: 26px;
    border: 4px solid var(--ink);
    box-shadow: 5px 5px 0 var(--ink);
  }
  .pn-impress-btn:hover {
    background: var(--pn-hotpink);
  }
  .pn-suggestion-pill {
    box-sizing: border-box;
    width: 100%;
    max-width: 620px;
    background: var(--pn-spotlight-gray);
    border: 4px solid var(--ink);
    border-radius: 999px;
    padding: 18px 30px;
    font-family: 'Fredoka', sans-serif;
    font-size: 1.35rem;
    font-weight: 600;
    box-shadow: 5px 5px 0 var(--ink);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .pn-pill-link {
    color: var(--ink);
    text-decoration: underline;
    font-family: 'Chewy', cursive;
    font-size: 1.4rem;
  }
`;


export default function RandomPage() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [dailyIndex] = useState(() => getDailyShowIndex());
  const dailyShow = SHOWS[dailyIndex] || SHOWS[0];

  const [inWatchlist, setInWatchlist] = useState(false);
  const [suggestionIndex, setSuggestionIndex] = useState(null);

  const suggestedShow =
    suggestionIndex !== null ? SHOWS[suggestionIndex] : null;

  // Sync login state and watchlist state from localStorage after mount & on focus
  useEffect(() => {
    const syncState = () => {
      const role = localStorage.getItem("planet_nostalgia_role");
      const username = localStorage.getItem("planet_nostalgia_username");
      setIsLoggedIn(Boolean(role || username));
      setInWatchlist(isInWatchlist(dailyShow.slug));
    };

    syncState();
    window.addEventListener("focus", syncState);
    return () => window.removeEventListener("focus", syncState);
  }, [dailyShow.slug]);

  function rollRandom() {
    let nextIndex = Math.floor(Math.random() * SHOWS.length);
    if (SHOWS.length > 1 && nextIndex === suggestionIndex) {
      nextIndex = (nextIndex + 1) % SHOWS.length;
    }
    setSuggestionIndex(nextIndex);
  }

  function handleWatchlistToggle() {
    if (inWatchlist) {
      removeFromWatchlist(dailyShow.slug);
      setInWatchlist(false);
    } else {
      addToWatchlist(dailyShow.slug);
      setInWatchlist(true);
    }
  }

  return (
    <div className="pn-random-page">
      <style>{randomStyles}</style>
      <RetroNav mode={isLoggedIn ? "app" : "logged-out"} />

      <div className="pn-random-body">
        <RetroSidebar />

        <main className="pn-random-main">
          <h1 className="pn-random-title">Cartoon of the day</h1>

          <div className="pn-spotlight-box">
            <img
              src={`/posters/${dailyShow.slug}.jpg`}
              onError={(e) => {
                e.currentTarget.src =
                  "https://placehold.co/300x420/ffe45c/2b1b5a?text=" +
                  encodeURIComponent(dailyShow.title);
              }}
              alt={dailyShow.title}
              className="pn-spotlight-poster"
            />

            <div className="pn-spotlight-content">
              <h2 className="pn-spotlight-show-name">{dailyShow.title}</h2>
              <p className="pn-spotlight-quote">"{dailyShow.quote}"</p>

              <div className="pn-spotlight-controls">
                <Link href={`/library/${dailyShow.slug}`} className="pn-random-btn">
                  Show Details
                </Link>
                <button
                  type="button"
                  className="pn-random-btn"
                  onClick={handleWatchlistToggle}
                  style={{ background: inWatchlist ? "#3ed6c4" : "#ffe45c" }}
                >
                  {inWatchlist ? "✓ In Watchlist" : "+ Add to Watchlist"}
                </button>
              </div>
            </div>
          </div>

          <div className="pn-random-divider" />

          <button
            type="button"
            className="pn-random-btn pn-impress-btn"
            onClick={rollRandom}
          >
            Press to be<br />impressed
          </button>

          {suggestedShow && (
            <div className="pn-suggestion-pill">
              <span>Suggestion : {suggestedShow.title}</span>
              <Link href={`/library/${suggestedShow.slug}`} className="pn-pill-link">
                Explore ➔
              </Link>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
