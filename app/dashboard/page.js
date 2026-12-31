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
  /* Base & Page Layout */
body {
  margin: 0;
}

.page {
  --ink: #2b1b5a;
  box-sizing: border-box;
  min-height: 100vh;
  padding: 24px;
  color: var(--ink);
  font-family: Fredoka, sans-serif;
  background: #fbf5e0 radial-gradient(#f3dfa0 18%, transparent 20%);
  background-size: 28px 28px;
}

/* Shared Border & Shadow */
.btn,
.page input,
.post {
  border: 3px solid var(--ink);
  box-shadow: 4px 4px 0 var(--ink);
}

/* Buttons */
.btn {
  font: 1.1rem Chewy, cursive;
  background: #ffe45c;
  color: var(--ink);
  border-radius: 16px;
  padding: 7px 18px;
  text-align: center;
  text-decoration: none;
  cursor: pointer;
  transition: transform 0.12s;
}

.btn:hover {
  background: #ff7eb6;
  transform: translateY(-3px) rotate(-2deg);
}

.btn.on {
  background: #3ed6c4;
  animation: pop 0.3s;
}

/* Top Navigation Bar */
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 20px;
  background: #2e3085;
  color: #fff;
  border-radius: 22px;
  padding: 12px 18px;
  font-family: Chewy, cursive;
}

.push {
  margin-left: auto;
  color: #fff;
  text-decoration: none;
}

/* Main Content Columns */
.body {
  display: flex;
  flex-wrap: wrap;
  gap: 32px;
  margin-top: 28px;
}

.side {
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 160px;
}

.feed {
  flex: 1;
  min-width: 260px;
  max-width: 620px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 24px;
  flex: 1;
  min-width: 200px;
}

/* Posts & Inputs */
.post {
  background: #fff;
  border-radius: 22px;
  padding: 18px;
  animation: pop 0.4s;
}

.post img,
.post video {
  display: block;
  max-width: 100%;
  margin: 12px auto;
  border-radius: 14px;
}

.text {
  background: #e4e0f5;
  border-radius: 24px;
  padding: 14px 20px;
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}

.page input {
  flex: 1;
  min-width: 140px;
  border-radius: 30px;
  padding: 8px 14px;
  font: inherit;
}

/* Comments & Replies */
.comment {
  margin-top: 12px;
}

.reply {
  margin: 6px 0 0 28px;
  border-left: 3px solid #ff7eb6;
  padding-left: 10px;
}

.small {
  background: none;
  border: 0;
  color: #2e3085;
  font-weight: 600;
  cursor: pointer;
}

/* Sticky Panda */
.panda {
  position: sticky;
  top: 24px;
  width: 100%;
  max-width: 320px;
  animation: float 4s ease-in-out infinite;
}

/* Animations */
@keyframes pop {
  from {
    transform: scale(0.85);
  }
}

@keyframes float {
  50% {
    transform: translateY(-12px);
  }
}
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