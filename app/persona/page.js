"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import RetroNav from "../../components/RetroNav";
import RetroSidebar from "../../components/RetroSidebar";
import { addToWatchlist } from "../../components/shows";

const personaStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .pn-persona-page {
    --ink: #2b1b5a;
    --pn-cream: #fbf5e0;
    --pn-yellow: #ffe45c;
    --pn-pink: #ff7eb6;
    --pn-soft-pink: #ffa6aa;
    --pn-card-gray: #d4d4db;
    --pn-chum-green: #2bb34b;
    min-height: 100vh;
    padding: 20px 28px 48px;
    background-color: var(--pn-cream);
    background-image: radial-gradient(#f3dfa0 18%, transparent 20%);
    background-size: 28px 28px;
    color: var(--ink);
    font-family: 'Fredoka', sans-serif;
    box-sizing: border-box;
  }
  .pn-persona-body {
    display: flex;
    gap: 36px;
    margin-top: 28px;
  }
  .pn-persona-main {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .pn-persona-heading {
    font-family: 'Chewy', cursive;
    font-size: 4.8rem;
    margin: 0 0 16px;
    color: var(--ink);
    letter-spacing: 1px;
    text-align: center;
  }
  .pn-persona-frame {
    box-sizing: border-box;
    width: 100%;
    max-width: 860px;
    background: var(--pn-card-gray);
    border: 4px solid var(--ink);
    box-shadow: 6px 6px 0 var(--ink);
    padding: 34px 38px;
    display: flex;
    gap: 28px;
    align-items: center;
    position: relative;
  }
  .pn-persona-avatar-wrap {
    width: 280px;
    flex-shrink: 0;
    display: flex;
    justify-content: center;
    align-items: center;
  }
  .pn-persona-avatar {
    width: 100%;
    max-width: 270px;
    height: auto;
    object-fit: contain;
    filter: drop-shadow(4px 4px 0 #2b1b5a);
  }
  .pn-persona-details {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .pn-persona-title {
    font-family: 'Chewy', cursive;
    font-size: 2.7rem;
    line-height: 1.25;
    margin: 0 0 4px;
    color: var(--pn-chum-green);
    -webkit-text-stroke: 1px #0e6423;
  }
  .pn-persona-bio {
    font-family: 'Fredoka', sans-serif;
    font-size: 1.3rem;
    line-height: 1.5;
    margin: 0;
    color: var(--ink);
    font-weight: 500;
  }
  .pn-persona-bio strong {
    font-weight: 700;
  }
  .pn-persona-actions {
    display: flex;
    gap: 14px;
    flex-wrap: wrap;
    margin-top: 10px;
  }
  .pn-persona-btn {
    display: inline-block;
    text-align: center;
    text-decoration: none;
    color: var(--ink);
    background: var(--pn-yellow);
    border: 3.5px solid var(--ink);
    border-radius: 16px;
    padding: 8px 20px;
    box-shadow: 4px 4px 0 var(--ink);
    cursor: pointer;
    font-family: 'Chewy', cursive;
    font-size: 1.15rem;
    transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
  }
  .pn-persona-btn:hover {
    background: var(--pn-pink);
    transform: translate(-2px, -3px) rotate(-1.5deg);
    box-shadow: 6px 7px 0 var(--ink);
  }
  .pn-persona-btn:active {
    transform: translate(2px, 2px);
    box-shadow: 2px 2px 0 var(--ink);
  }
  .pn-banner-saved {
    font-family: 'Fredoka', sans-serif;
    font-weight: 600;
    color: #0b6826;
    margin: 4px 0 0;
  }
`;

export default function PersonaPage() {
  const [answers, setAnswers] = useState(null);
  const [saveNote, setSaveNote] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("pn_nostalgia_persona_answers");
      if (stored) {
        try {
          setAnswers(JSON.parse(stored));
        } catch (e) {
          setAnswers(null);
        }
      }
    }
  }, []);

  function handleSaveToProfile() {
    if (typeof window !== "undefined") {
      localStorage.setItem("pn_user_persona_title", "Chum Chum");
    }
    addToWatchlist("danny-phantom");
    setSaveNote("Saved to your profile and added Danny Phantom to your Watchlist!");
  }

  return (
    <div className="pn-persona-page">
      <style>{personaStyles}</style>
      <RetroNav mode="app" />

      <div className="pn-persona-body">
        <RetroSidebar />

        <main className="pn-persona-main">
          <h1 className="pn-persona-heading">You are ...</h1>

          <div className="pn-persona-frame">
            <div className="pn-persona-avatar-wrap">
              <img
                src="/posters/chum-chum.png"
                onError={(e) => {
                  e.currentTarget.src =
                    "https://placehold.co/320x360/ffe45c/2b1b5a?text=Chum+Chum";
                }}
                alt="Chum Chum"
                className="pn-persona-avatar"
              />
            </div>

            <div className="pn-persona-details">
              <h2 className="pn-persona-title">
                Chum Chum in Fanboy & Chum Chum
              </h2>

              <p className="pn-persona-bio">
                You are sweet, loyal, optimistic, and easygoing like <strong>Chum Chum</strong>.
                Compared to Fanboy, you are generally a bit calmer and more emotionally
                grounded, though you can still be gullible, awkward, or prone to occasional
                meltdowns and jealousy.
              </p>

              <p className="pn-persona-bio">
                <strong>Chum Chum and you</strong> like going on adventures, read comic books,
                and drinking <strong>Frosty Freezy Freezes (slushies)</strong>.
                {answers?.favoriteFood && (
                  <span> Especially when paired with your favorite treat: <em>{answers.favoriteFood}</em>!</span>
                )}
              </p>

              <div className="pn-persona-actions">
                <button
                  type="button"
                  className="pn-persona-btn"
                  onClick={handleSaveToProfile}
                >
                  Save Persona to Profile
                </button>

                <Link href="/library/danny-phantom" className="pn-persona-btn">
                  View Buddy Show
                </Link>

                <Link
                  href="/quiz"
                  className="pn-persona-btn"
                  style={{ background: "#3ed6c4" }}
                >
                  Retake Quiz
                </Link>
              </div>

              {saveNote && <p className="pn-banner-saved">{saveNote}</p>}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}