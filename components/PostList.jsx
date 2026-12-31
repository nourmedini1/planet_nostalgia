"use client";

import { useState } from "react";
import RetroNav from "./RetroNav";
import RetroSidebar from "./RetroSidebar";

// juste pour le test
const demo = [
  { id: 1, user: "MOON8CHOXO", text: "Does anyone knows the episode where dexter made didi a slime monster ?", image: "/posts/dexter.jpg", liked: true, reposted: true },
  { id: 2, user: "RetroFan", text: "Which cartoon opening is the best one ever?", liked: true, reposted: false },
  { id: 3, user: "PixelArtist", text: "I just finished a fan art of Gumball!", liked: false, reposted: true },
];

const postListStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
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
  .btn, .post {
    border: 3px solid var(--ink);
    box-shadow: 4px 4px 0 var(--ink);
  }
  .btn {
    font: 1.1rem Chewy, cursive;
    background: #ffe45c;
    color: var(--ink);
    border-radius: 16px;
    padding: 7px 18px;
    text-align: center;
    text-decoration: none;
    cursor: pointer;
    transition: transform .12s;
  }
  .btn:hover {
    background: #ff7eb6;
    transform: translateY(-3px) rotate(-2deg);
  }
  .on {
    background: #3ed6c4;
  }
  .body {
    display: flex;
    flex-wrap: wrap;
    gap: 32px;
    margin-top: 28px;
  }
  .feed {
    flex: 1;
    min-width: 260px;
    max-width: 620px;
    display: flex;
    flex-direction: column;
    gap: 28px;
  }
  .page h1 {
    font: 3.5rem Chewy, cursive;
    margin: 0;
    color: #ff7eb6;
    -webkit-text-stroke: 3px var(--ink);
    paint-order: stroke fill;
    animation: pop .5s;
  }
  .post {
    background: #fff;
    border-radius: 22px;
    padding: 18px;
    animation: pop .4s;
  }
  .post img {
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
  @keyframes pop {
    from {
      transform: scale(.7);
      opacity: 0;
    }
  }
`;

export default function PostList({ type }) {
  const [posts, setPosts] = useState(demo);
  const isLiked = type === "liked";
  const key = isLiked ? "liked" : "reposted";
  const shown = posts.filter((p) => p[key]);

  const remove = (id) => setPosts(posts.map((p) => (p.id === id ? { ...p, [key]: false } : p)));

  return (
    <div className="page">
      <style>{postListStyles}</style>
       <RetroNav mode="app" />

      <div className="body">
          <RetroSidebar />

        <main className="feed">
          <h1>{isLiked ? "Liked Posts" : "Reposts"}</h1>
          {shown.map((p) => (
            <article className="post" key={p.id}>
              <b>👤 {p.user}</b>
              {p.image && <img src={p.image} alt="Picture of the post" />}
              <p className="text">{p.text}</p>
              <button className="btn on" onClick={() => remove(p.id)}>{isLiked ? "♡ Unlike" : "↳↰ Undo repost"}</button>
            </article>
          ))}
          {shown.length === 0 && <p>Nothing here yet.</p>}
        </main>
      </div>
    </div>
  );
}