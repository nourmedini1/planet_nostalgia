"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import RetroNav from "./RetroNav";
import RetroSidebar from "./RetroSidebar";
import { SHOWS } from "./shows";

const filters = {
  Genre: ["Comedy", "Action", "Fantasy", "Sci-Fi", "Surreal"],
  Studio: ["Cartoon Network", "Nickelodeon", "Warner Bros. Animation"],
  Country: ["USA", "France", "Japan", "UK / USA"],
  Language: ["French", "English", "Arabic"]
};

const homeStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .pn-home-page {
    --ink: #2b1b5a;
    box-sizing: border-box;
    min-height: 100vh;
    padding: 24px;
    color: var(--ink);
    font-family: 'Fredoka', sans-serif;
    background: #fbf5e0 radial-gradient(#f3dfa0 18%, transparent 20%);
    background-size: 28px 28px;
  }
  .pn-home-body {
    display: flex;
    flex-wrap: wrap;
    gap: 32px;
    margin-top: 28px;
  }
  .pn-home-main {
    flex: 1;
    min-width: 280px;
  }
  .pn-home-main h1 {
    font-family: 'Chewy', cursive;
    font-size: 4rem;
    margin: 0 0 16px;
    color: #ff7eb6;
    -webkit-text-stroke: 3px var(--ink);
    paint-order: stroke fill;
    text-shadow: 4px 4px 0 var(--ink);
    animation: popBounce .7s cubic-bezier(.3, 1.8, .5, 1);
  }
  .pn-search-input {
    box-sizing: border-box;
    width: 100%;
    padding: 12px 22px;
    border-radius: 50px;
    font: 600 1.05rem 'Fredoka', sans-serif;
    border: 3px solid var(--ink);
    box-shadow: 4px 4px 0 var(--ink);
    background: #ffffff;
    outline: none;
    color: var(--ink);
  }
  .pn-search-input:focus {
    background: #fffdf0;
    box-shadow: 6px 6px 0 var(--ink);
  }
  .pn-filter-box {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 14px;
    margin: 22px 0 28px;
    padding: 20px;
    background: #3ed6c4;
    border: 3px solid var(--ink);
    border-radius: 26px;
    box-shadow: 4px 4px 0 var(--ink);
  }
  .pn-filter-select {
    background: #ffe45c;
    color: var(--ink);
    border: 3px solid var(--ink);
    border-radius: 30px;
    padding: 8px 16px;
    font-family: 'Chewy', cursive;
    font-size: 1.15rem;
    box-shadow: 3px 3px 0 var(--ink);
    outline: none;
    cursor: pointer;
  }
  .pn-cards-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 28px;
  }
  .pn-show-card-link {
    text-decoration: none;
    color: inherit;
    display: block;
  }
  .pn-show-card {
    text-align: center;
    transform: rotate(-2deg);
    transition: transform 0.2s ease, filter 0.2s ease;
  }
  .pn-show-card:nth-child(even) {
    transform: rotate(2deg);
  }
  .pn-show-card:hover {
    transform: scale(1.07) rotate(0deg);
  }
  .pn-show-card img {
    box-sizing: border-box;
    width: 100%;
    aspect-ratio: 2/3;
    object-fit: cover;
    background: #dedede;
    border: 4px solid var(--ink);
    border-radius: 18px;
    box-shadow: 6px 6px 0 var(--ink);
    display: block;
  }
  .pn-show-card-label {
    display: inline-block;
    margin-top: 10px;
    padding: 4px 14px;
    background: #ffe45c;
    border: 3px solid var(--ink);
    border-radius: 30px;
    font-family: 'Chewy', cursive;
    font-size: 1.05rem;
    box-shadow: 3px 3px 0 var(--ink);
    color: var(--ink);
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @keyframes popBounce {
    from { transform: scale(.3) rotate(-15deg); opacity: 0; }
    to { transform: scale(1) rotate(0deg); opacity: 1; }
  }
`;

export default function Home({ start = "Welcome back!" }) {
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  useEffect(() => {
    const role = localStorage.getItem("planet_nostalgia_role");
    const username = localStorage.getItem("planet_nostalgia_username");
    setIsLoggedIn(Boolean(role || username));
  }, []);

  const [query, setQuery] = useState("");
  const [selectedGenre, setSelectedGenre] = useState("All");
  const [selectedStudio, setSelectedStudio] = useState("All");
  const [selectedCountry, setSelectedCountry] = useState("All");
  const [selectedLanguage, setSelectedLanguage] = useState("All");

  const filteredShows = SHOWS.filter((show) => {
    const matchesQuery =
      show.title.toLowerCase().includes(query.toLowerCase()) ||
      show.synopsis.toLowerCase().includes(query.toLowerCase());
    const matchesGenre = selectedGenre === "All" || show.genres.includes(selectedGenre);
    const matchesStudio = selectedStudio === "All" || show.studio === selectedStudio;
    const matchesCountry = selectedCountry === "All" || show.country === selectedCountry;
    const matchesLang = selectedLanguage === "All" || show.languages.includes(selectedLanguage);
    return matchesQuery && matchesGenre && matchesStudio && matchesCountry && matchesLang;
  });

  return (
    <div className="pn-home-page">
      <style>{homeStyles}</style>
      <RetroNav mode={isLoggedIn ? "app" : "logged-out"} />

      <div className="pn-home-body">
        <RetroSidebar />

        <main className="pn-home-main">
          <h1>{start}</h1>

          <input
            className="pn-search-input"
            aria-label="Search a show"
            placeholder="Let us help you find your next watch !"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          <div className="pn-filter-box">
            <select
              className="pn-filter-select"
              value={selectedGenre}
              onChange={(e) => setSelectedGenre(e.target.value)}
              aria-label="Genre Filter"
            >
              <option value="All">All Genres</option>
              {filters.Genre.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>

            <select
              className="pn-filter-select"
              value={selectedStudio}
              onChange={(e) => setSelectedStudio(e.target.value)}
              aria-label="Studio Filter"
            >
              <option value="All">All Studios</option>
              {filters.Studio.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <select
              className="pn-filter-select"
              value={selectedCountry}
              onChange={(e) => setSelectedCountry(e.target.value)}
              aria-label="Country Filter"
            >
              <option value="All">All Countries</option>
              {filters.Country.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            <select
              className="pn-filter-select"
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value)}
              aria-label="Language Filter"
            >
              <option value="All">All Languages</option>
              {filters.Language.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>

          <div className="pn-cards-grid">
            {filteredShows.map((show) => (
              <Link
                key={show.slug}
                href={`/library/${show.slug}`}
                className="pn-show-card-link"
              >
                <div className="pn-show-card">
                  <img
                    src={`/posters/${show.slug}.jpg`}
                    onError={(e) => {
                      e.currentTarget.src =
                        "https://placehold.co/300x420/ffe45c/2b1b5a?text=" +
                        encodeURIComponent(show.title);
                    }}
                    alt={show.title}
                  />
                  <span className="pn-show-card-label">{show.title}</span>
                </div>
              </Link>
            ))}
          </div>

          {filteredShows.length === 0 && (
            <p
              style={{
                fontFamily: "Chewy, cursive",
                fontSize: "1.4rem",
                textAlign: "center",
                marginTop: "32px"
              }}
            >
              No show found matching those filters. Try clearing a filter or searching another title!
            </p>
          )}
        </main>
      </div>
    </div>
  );
}