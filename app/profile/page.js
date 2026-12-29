"use client";

import { useState } from "react";
import Link from "next/link";

const menu = ["Profil", "Posts", "Saved Postes", "Watchlist", "Reposts", "Archived work", "Dashboard", "Stories", "AI Agent", "Random suggestions"];

const css = `
 @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
body { margin: 0; }

.profile {
  --ink: #2b1b5a;
  --pn-cream: #fbf5e0;
  --pn-navy: #2e3085;
  --pn-yellow: #ffe45c;
  --pn-pink: #ff7eb6;
  --pn-soft-pink: #ffa6aa;
  color-scheme: light;
  box-sizing: border-box;
  min-height: 100vh;
  padding: 20px 28px 48px;
  background-color: var(--pn-cream);
  background-image: radial-gradient(#f3dfa0 18%, transparent 20%);
  background-size: 28px 28px;
  color: var(--ink);
  font-family: "Fredoka", sans-serif;
}

.profile button,
.profile input,
.btn,
.profile h1,
.brand {
  font-family: "Chewy", cursive;
  letter-spacing: 0.5px;
}
.btn {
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
  transition: transform 0.14s ease, box-shadow 0.14s ease, background 0.14s ease;
}
.btn:hover, .btn:focus-visible {
  background: var(--pn-pink);
  transform: translate(-2px, -3px) rotate(-2deg);
  box-shadow: 6px 7px 0 var(--ink);
  outline: none;
}
.btn:active {
  transform: translate(3px, 3px);
  box-shadow: 1px 1px 0 var(--ink);
}
.pink { background: var(--pn-soft-pink); }

.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
  background: var(--pn-navy);
  color: #fff;
  border: 4px solid var(--ink);
  border-radius: 22px;
  box-shadow: 6px 6px 0 var(--ink);
  padding: 10px 18px;
}
.push { margin-left: auto; color: var(--pn-yellow); text-decoration: none; font-family: "Chewy", cursive; font-size: 1.25rem; }

.side { display: flex; flex-direction: column; gap: 14px; width: 165px; }
.side .btn:nth-child(odd) { transform: rotate(-1.5deg); }
.side .btn:nth-child(even) { transform: rotate(1.5deg); }
.side .btn:hover { transform: translate(-2px, -3px) rotate(-3deg) scale(1.03); }
.main h1 {
  font-size: 3.6rem;
  margin: 0 0 16px;
  color: var(--pn-pink);
  -webkit-text-stroke: 3px var(--ink);
  paint-order: stroke fill;
  text-shadow: 4px 4px 0 var(--ink);
  transform: rotate(-3deg);
  animation: softPop 0.65s cubic-bezier(0.3, 1.8, 0.5, 1) both;
}

.main input[type="text"],
.main input[type="email"],
.main input[type="password"] {
  box-sizing: border-box;
  width: 100%;
  max-width: 380px;
  text-align: center;
  padding: 10px 16px;
  background: #fff;
  color: var(--ink);
  font-family: "Fredoka", sans-serif;
  font-weight: 600;
  font-size: 1rem;
  border: 3px solid var(--ink);
  border-radius: 30px;
  box-shadow: 4px 4px 0 var(--ink);
  transition: transform 0.16s ease, background 0.16s ease, box-shadow 0.16s ease;
}
.main input::placeholder { color: #7c5c99; }
.main input:focus {
  outline: none;
  transform: translateY(-2px);
  background: #fffbe0;
  box-shadow: 6px 6px 0 var(--ink);
}

.avatar {
  width: 136px;
  height: 136px;
  border-radius: 50%;
  border: 4px solid var(--ink);
  background: var(--pn-pink);
  box-shadow: 6px 6px 0 var(--ink);
  object-fit: cover;
  display: grid;
  place-items: center;
  animation: gentleFloat 5s ease-in-out infinite;
}
  .body { display: flex; flex-wrap: wrap; gap: 32px; margin-top: 32px; }
.main { flex: 1; min-width: 260px; display: flex; flex-direction: column; align-items: center; gap: 14px; }
.right { display: flex; flex-direction: column; align-items: center; gap: 16px; }
.spin { display: inline-block; animation: spin 8s linear infinite; }
@keyframes spin { to { rotate: 360deg; } }
@keyframes softPop { from { transform: scale(.3); opacity: 0; } }
@keyframes gentleFloat { 50% { transform: translateY(-10px); } }
`;

export default function Profile() {
  const [photo, setPhoto] = useState(null);
  const [message, setMessage] = useState("");

  function upload(e) {
    const file = e.target.files[0];
    if (file) setPhoto(URL.createObjectURL(file));
  }

  return (
    <div className="profile">
      <style>{css}</style>

      <header className="bar">
        <span><span className="spin">✻</span> Planet Nostalgia</span>
        <Link href="/" className="btn">Home</Link>
        <Link href="/library" className="push">Library</Link>
        <Link href="/logout" className="btn">Log out</Link>
      </header>

      <div className="body">
        <aside className="side">
          {menu.map((item) => (
            <button key={item} className="btn">{item}</button>
          ))}
        </aside>

        <main className="main">
          <h1>Profil</h1>
          <input type="text" placeholder="Change username" />
          <input type="email" placeholder="Change email" />
          <input type="password" placeholder="Change password" />
          <button className="btn" onClick={() => setMessage("Yay! Changes were Saved succesfully")}>Save Changes</button>
          <button className="btn pink" onClick={() => setMessage("To another Time !")}>Delete Account</button>
          <p aria-live="polite">{message}</p>
        </main>

        <div className="right">
          {photo ? (
  <img src={photo} alt="Your avatar" className="avatar" />
) : (
  <img src="/5423321.png" alt="Default profile icon" className="avatar" />
)}
          <label className="btn">
            Upload
            <input type="file" accept="image/*" onChange={upload} hidden />
          </label>
        </div>
      </div>
    </div>
  );
}
