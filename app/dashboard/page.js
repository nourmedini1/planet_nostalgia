"use client";

import { useState } from "react";
import Link from "next/link";
import RetroNav from "../../components/RetroNav";
import RetroSidebar from "../../components/RetroSidebar";



//just to test ts 
const firstWorks = [
  { id: 1, title: "Alien Stage s1", img: "/works/alien-stage-s1.jpg", likes: 1, comments: 2, reposts: 1, reviews: ["Beautiful colors!", "I love the characters.", "Can't wait for more."] },
];

const css = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .page { --ink: #2b1b5a; box-sizing: border-box; min-height: 100vh; padding: 24px; color: var(--ink); font-family: Fredoka, sans-serif;
    background: #fbf5e0 radial-gradient(#f3dfa0 18%, transparent 20%); background-size: 28px 28px; }
  .btn, .stat, .card { border: 3px solid var(--ink); box-shadow: 4px 4px 0 var(--ink); }
  .btn { font: 1.1rem Chewy, cursive; background: #ffe45c; color: var(--ink); border-radius: 16px; padding: 7px 18px; text-align: center; text-decoration: none; cursor: pointer; transition: transform .12s; }
  .btn:hover { transform: translateY(-3px) rotate(-2deg); }
  .pink { background: #ffa6aa; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 20px; background: #2e3085; color: #fff; border-radius: 22px; padding: 12px 18px; font-family: Chewy, cursive; }
  .push { margin-left: auto; color: #fff; text-decoration: none; }
  .body { display: flex; flex-wrap: wrap; gap: 32px; margin-top: 28px; }
  .side { display: flex; flex-direction: column; gap: 14px; width: 160px; }
  .main { flex: 1; min-width: 260px; }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 20px; }
  .stat { background: #ffe45c; border-radius: 34px; padding: 18px; text-align: center; font: 1.2rem Chewy, cursive; animation: pop .5s; }
  .stat span { display: block; font-size: 2rem; }
  .page h2 { font-family: Chewy, cursive; }
  .grid { display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
  .card { width: 220px; display: flex; flex-direction: column; align-items: center; gap: 10px; background: #fff; border-radius: 22px; padding: 16px; }
  .card img { width: 100%; aspect-ratio: 2/3; object-fit: cover; background: #ddd; border-radius: 12px; }
  .card ul { margin: 0; padding-left: 18px; }
  @keyframes pop { from { transform: scale(.6); opacity: 0; } }
`;

export default function Dashboard() {
  const [works, setWorks] = useState(firstWorks);
  const [openId, setOpenId] = useState(null);

  // Adds up one number (likes, comments...) across all works
  const total = (key) => works.reduce((sum, w) => sum + w[key], 0);

  const stats = [
    ["♡ ", "Total likes", total("likes")],
    ["🗪", "Total comments", total("comments")],
    ["↳↰", "Total reposts", total("reposts")],
    ["✔", "Posted works", works.length],
  ];

  return (
    <div className="page">
      
      <style>{css}</style>
       <RetroNav mode="app" />
     

      <div className="body">
         <RetroSidebar />

        <main className="main">
          <div className="stats">
            {stats.map(([icon, label, value]) => (
              <div className="stat" key={label}>{label}: {value}<span>{icon}</span></div>
            ))}
          </div>

          <h2>Posted Works :</h2>
          <div className="grid">
            {works.map((w) => (
              <div className="card" key={w.id}>
                <img src={w.img} alt={w.title} />
                <b>{w.title}</b>
                <div>likes: {w.likes} · comments: {w.comments} · reviews: {w.reviews.length}</div>
                <button className="btn" onClick={() => setOpenId(openId === w.id ? null : w.id)}>
                  {openId === w.id ? "Hide Reviews" : "Check Reviews"}
                </button>
                {openId === w.id && <ul>{w.reviews.map((r) => <li key={r}>{r}</li>)}</ul>}
                <button className="btn pink" onClick={() => setWorks(works.filter((x) => x.id !== w.id))}>Unpost</button>
              </div>
            ))}
          </div>
          {works.length === 0 && <p>No posted works yet.</p>}
        </main>
      </div>
    </div>
  );
}