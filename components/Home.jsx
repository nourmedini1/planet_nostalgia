"use client";

import { useState } from "react";
import Link from "next/link";

const menu = ["Profil", "Posts", "Saved Postes", "Watchlist", "Reposts", "AI Agent", "Random suggestions"];

const filters = {
  Genre: ["Comedy", "Action", "Fantasy"],
  Studio: ["Cartoon Network", "Nickelodeon"],
  Country: ["USA", "France", "Japan"],
  Language: ["French", "English", "Arabic", "Chinese", "Japanese"],
};

// Images go in public/posters/
const shows = [
  ["Dexter s1", "dexter"], ["Gumball s1", "gumball"], ["Adventure Time s1", "adventure-time"], ["Strawberry Shortcake s1", "strawberry"],
  ["Danny Phantom s1", "danny-phantom"], ["Xiaolin Showdown s1", "xiaolin"], ["Chowder s1", "chowder"], ["Flapjack s1", "flapjack"],
];

const css = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .page { --ink: #2b1b5a; box-sizing: border-box; min-height: 100vh; padding: 24px; color: var(--ink); font-family: Fredoka, sans-serif;
    background: #fbf5e0 radial-gradient(#f3dfa0 18%, transparent 20%); background-size: 28px 28px; }
  .btn, .box, .page input, .page select { border: 3px solid var(--ink); box-shadow: 4px 4px 0 var(--ink); }
  .btn, .page select, .page h1, .brand, .label { font-family: Chewy, cursive; font-size: 1.15rem; letter-spacing: .5px; }
  .btn { background: #ffe45c; color: var(--ink); border-radius: 16px; padding: 8px 20px; text-align: center; text-decoration: none; cursor: pointer; transition: transform .12s; }
  .btn:hover { background: #ff7eb6; transform: translate(-2px, -3px) rotate(-3deg); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 20px; background: #2e3085; color: #fff; border-radius: 22px; padding: 12px 18px; }
  .push { margin-left: auto; color: #fff; text-decoration: none; }
  .body { display: flex; flex-wrap: wrap; gap: 32px; margin-top: 28px; }
  .side { display: flex; flex-direction: column; gap: 14px; width: 160px; }
  .main { flex: 1; min-width: 260px; }
  .page h1 { font-size: 4rem; margin: 0 0 16px; color: #ff7eb6; -webkit-text-stroke: 3px var(--ink); paint-order: stroke fill; text-shadow: 4px 4px 0 var(--ink); animation: pop .7s cubic-bezier(.3, 1.8, .5, 1); }
  .search { box-sizing: border-box; width: 100%; padding: 12px 20px; border-radius: 50px; font: 600 1rem Fredoka, sans-serif; }
  .box { display: flex; flex-wrap: wrap; justify-content: center; gap: 14px; margin: 22px 0; padding: 20px; background: #3ed6c4; border-radius: 26px; }
  .page select { background: #ffe45c; color: var(--ink); border-radius: 30px; padding: 6px 14px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 28px; }
  .card { text-align: center; transform: rotate(-2deg); transition: transform .2s; }
  .card:nth-child(even) { transform: rotate(2deg); }
  .card:hover { transform: scale(1.07); }
  .card img { box-sizing: border-box; width: 100%; aspect-ratio: 2/3; object-fit: cover; background: #ccc; border: 4px solid var(--ink); border-radius: 18px; box-shadow: 6px 6px 0 var(--ink); }
  .label { display: inline-block; margin-top: 8px; padding: 2px 14px; background: #ffe45c; border: 3px solid var(--ink); border-radius: 30px; }
  @keyframes pop { from { transform: scale(.3) rotate(-15deg); opacity: 0; } }
`;

export default function Home({ start = "Welcome back!" }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(start);
  const results = shows.filter(([title]) => title.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="page">
      <style>{css}</style>

      <header className="bar">
        <span className="brand">✻ planet Nostalgia</span>
        <Link href="/" className="btn">Home</Link>
        <Link href="/library" className="push brand">Library</Link>
        <Link href="/logout" className="btn">Log out</Link>
      </header>

      <div className="body">
        <aside className="side">
          {menu.map((item) => (
            <button key={item} className="btn" onClick={() => item === "Profil" ? (window.location.href = "/profile") : setPage(item)}>{item}</button>
          ))}
        </aside>

        <main className="main">
          <h1 key={page}>{page}</h1>
          <input className="search" aria-label="Search a show" placeholder="Let us help you find your next watch !" value={query} onChange={(e) => setQuery(e.target.value)} />

          <div className="box">
            {Object.entries(filters).map(([name, options]) => (
              <select key={name} aria-label={name}>
                <option>{name}</option>
                {options.map((o) => <option key={o}>{o}</option>)}
              </select>
            ))}
          </div>

          <div className="grid">
            {results.map(([title, file]) => (
              <div className="card" key={file}>
                <img src={`/posters/${file}.jpg`} alt={title} />
                <span className="label">{title}</span>
              </div>
            ))}
          </div>
          {results.length === 0 && <p>No show found. Try another title.</p>}
        </main>
      </div>
    </div>
  );
}