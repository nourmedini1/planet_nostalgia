"use client";

import { useState } from "react";
import Link from "next/link";

import RetroNav from "../../components/RetroNav";
import RetroSidebar from "../../components/RetroSidebar";

const firstWorks = [
  { id: 1, title: "Alien Stage s2", img: "/works/alien-stage-s2.jpg", posted: true },
  { id: 2, title: "Alien Stage s1", img: "/works/alien-stage-s1.jpg", posted: false },
];

const css = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .page { --ink: #2b1b5a; box-sizing: border-box; min-height: 100vh; padding: 24px; color: var(--ink); font-family: Fredoka, sans-serif;
    background: #fbf5e0 radial-gradient(#f3dfa0 18%, transparent 20%); background-size: 28px 28px; }
  .btn, .card, .page input[type=text] { border: 3px solid var(--ink); box-shadow: 4px 4px 0 var(--ink); }
  .btn { font: 1.1rem Chewy, cursive; background: #ffe45c; color: var(--ink); border-radius: 16px; padding: 7px 18px; text-align: center; text-decoration: none; cursor: pointer; transition: transform .12s; }

  .btn:hover {
  background: #ff7eb6;
  transform: translateY(-3px) rotate(-2deg);
}
  .on { background: #3ed6c4; }
  .pink { background: #ffa6aa; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 20px; background: #2e3085; color: #fff; border-radius: 22px; padding: 12px 18px; font-family: Chewy, cursive; }
  .push { margin-left: auto; color: #fff; text-decoration: none; }
  .body { display: flex; flex-wrap: wrap; gap: 32px; margin-top: 28px; }
  .side { display: flex; flex-direction: column; gap: 14px; width: 160px; }
  .main { flex: 1; min-width: 260px; }
  .page h1 { text-align: center; font: 3.2rem Chewy, cursive; margin: 0 0 16px; animation: pop .5s; }
  .tabs { display: flex; flex-wrap: wrap; justify-content: space-around; gap: 14px; padding-bottom: 16px; border-bottom: 3px solid var(--ink); }
  .form { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 18px; }
  .page input[type=text] { border-radius: 30px; padding: 8px 14px; font: inherit; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 24px; margin-top: 24px; }
  .card { display: flex; flex-direction: column; align-items: center; gap: 12px; background: #fff; border-radius: 22px; padding: 16px; animation: pop .4s; }
  .card img { width: 100%; aspect-ratio: 2/3; object-fit: cover; background: #ddd; border-radius: 12px; }
  @keyframes pop { from { transform: scale(.6); opacity: 0; } }
`;

export default function Works() {
  const [works, setWorks] = useState(firstWorks);
  const [showPosted, setShowPosted] = useState(true);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState(null);

  const shown = works.filter((w) => w.posted === showPosted);

  function addWork(e) {
    e.preventDefault();
    if (!title.trim() || !file) return;
    setWorks([...works, { id: Date.now(), title: title.trim(), img: URL.createObjectURL(file), posted: false}]);
    setShowPosted(false);
    setAdding(false);
    setTitle("");
    setFile(null);
  }


  const move = (id) => setWorks(works.map((w) => (w.id === id ? { ...w, posted: !w.posted } : w)));

  return (
    <div className="page">
      <style>{css}</style>
     <RetroNav mode="app" />

      <div className="body">
        <RetroSidebar />

        <main className="main">
          <h1 key={String(showPosted)}>{showPosted ? "Posted work" : "Archived work"}</h1>
          <div className="tabs">
            <button className={showPosted ? "btn on" : "btn"} onClick={() => setShowPosted(true)}>Posted Works</button>
            <button className={showPosted ? "btn" : "btn on"} onClick={() => setShowPosted(false)}>Archived Work</button>
            <button className="btn" onClick={() => setAdding(!adding)}>➕ Add a work</button>
          </div>

          {adding && (
            <form className="form" onSubmit={addWork}>
              <input type="text" aria-label="Title" placeholder="Title of your work" value={title} onChange={(e) => setTitle(e.target.value)} />
              <label className="btn">
                {file ? "Picture chosen ✓" : "Choose picture"}
                <input type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files[0] || null)} />
              </label>
              <button className="btn">Add</button>
            </form>
          )}

          <div className="grid">
            {shown.map((w) => (
              <div className="card" key={w.id}>
                <img src={w.img} alt={w.title} />
                <b>{w.title}</b>
                <button className={w.posted ? "btn pink" : "btn on"} onClick={() => move(w.id)}>{w.posted ? "Unpost" : "Post"}</button>
              </div>
            ))}
          </div>
          {shown.length === 0 && <p>Nothing here yet.</p>}
        </main>
      </div>
    </div>
  );
}