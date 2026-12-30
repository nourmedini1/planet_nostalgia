"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import RetroNav from "../../components/RetroNav";
import RetroSidebar from "../../components/RetroSidebar";

const quizStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .pn-quiz-page {
    --ink: #2b1b5a;
    --pn-cream: #fbf5e0;
    --pn-yellow: #ffe45c;
    --pn-pink: #ff7eb6;
    --pn-card-gray: #d4d4db;
    --pn-pill-blue: #9ee6ff;
    --pn-input-gray: #bcb9c6;
    min-height: 100vh;
    padding: 20px 28px 48px;
    background-color: var(--pn-cream);
    background-image: radial-gradient(#f3dfa0 18%, transparent 20%);
    background-size: 28px 28px;
    color: var(--ink);
    font-family: 'Fredoka', sans-serif;
    box-sizing: border-box;
  }
  .pn-quiz-body {
    display: flex;
    gap: 36px;
    margin-top: 28px;
  }
  .pn-quiz-main {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .pn-quiz-title {
    font-family: 'Chewy', cursive;
    font-size: 3.9rem;
    margin: 0 0 18px;
    color: var(--ink);
    text-align: center;
    line-height: 1.15;
    max-width: 820px;
  }
  .pn-quiz-panel {
    box-sizing: border-box;
    width: 100%;
    max-width: 820px;
    background: var(--pn-card-gray);
    border: 4px solid var(--ink);
    box-shadow: 6px 6px 0 var(--ink);
    padding: 34px 38px;
    display: flex;
    flex-direction: column;
    gap: 22px;
    align-items: center;
  }
  .pn-question-card {
    box-sizing: border-box;
    width: 100%;
    background: var(--pn-input-gray);
    border: 3.5px solid var(--ink);
    border-radius: 36px;
    box-shadow: 4px 4px 0 var(--ink);
    padding: 22px 28px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .pn-question-label {
    font-family: 'Fredoka', sans-serif;
    font-size: 1.75rem;
    font-weight: 600;
    color: var(--ink);
    margin: 0;
  }
  .pn-answer-input {
    width: 100%;
    box-sizing: border-box;
    background: #ffffff;
    border: 3px solid var(--ink);
    border-radius: 20px;
    padding: 10px 18px;
    font-family: 'Fredoka', sans-serif;
    font-size: 1.15rem;
    font-weight: 600;
    color: var(--ink);
    outline: none;
    box-shadow: 3px 3px 0 var(--ink);
  }
  .pn-answer-input:focus {
    background: #fffdf0;
  }
  .pn-generate-btn {
    display: inline-block;
    text-align: center;
    border: 3.5px solid var(--ink);
    border-radius: 18px;
    background: var(--pn-pill-blue);
    color: var(--ink);
    padding: 10px 42px;
    box-shadow: 5px 5px 0 var(--ink);
    cursor: pointer;
    font-family: 'Chewy', cursive;
    font-size: 2.1rem;
    transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
    margin-top: 10px;
  }
  .pn-generate-btn:hover {
    background: var(--pn-pink);
    transform: translate(-2px, -3px) rotate(-1.5deg);
    box-shadow: 7px 8px 0 var(--ink);
  }
  .pn-generate-btn:active {
    transform: translate(2px, 2px);
    box-shadow: 2px 2px 0 var(--ink);
  }
  .pn-warning-note {
    font-family: 'Fredoka', sans-serif;
    font-weight: 600;
    color: #920f0f;
    margin: 0;
  }
`;

export default function QuizPage() {
  const router = useRouter();
  const [favoriteColor, setFavoriteColor] = useState("");
  const [hobby, setHobby] = useState("");
  const [favoriteFood, setFavoriteFood] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  function handleGenerate(e) {
    e.preventDefault();
    if (!favoriteColor.trim() || !hobby.trim() || !favoriteFood.trim()) {
      setErrorMsg("Please answer all 3 questions so the AI can craft your persona!");
      return;
    }

    const payload = {
      favoriteColor: favoriteColor.trim(),
      hobby: hobby.trim(),
      favoriteFood: favoriteFood.trim(),
      generatedAt: new Date().toISOString()
    };

    if (typeof window !== "undefined") {
      localStorage.setItem("pn_nostalgia_persona_answers", JSON.stringify(payload));
    }

    router.push("/persona");
  }

  return (
    <div className="pn-quiz-page">
      <style>{quizStyles}</style>
      <RetroNav mode="app" />

      <div className="pn-quiz-body">
        <RetroSidebar />

        <main className="pn-quiz-main">
          <h1 className="pn-quiz-title">
            Answer questions to generate your Nostalgia Persona
          </h1>

          <form className="pn-quiz-panel" onSubmit={handleGenerate}>
            <div className="pn-question-card">
              <label htmlFor="fav-color" className="pn-question-label">
                What is your favorite color ?
              </label>
              <input
                id="fav-color"
                type="text"
                className="pn-answer-input"
                placeholder="e.g. Electric Orange, Neon Purple..."
                value={favoriteColor}
                onChange={(e) => setFavoriteColor(e.target.value)}
              />
            </div>

            <div className="pn-question-card">
              <label htmlFor="hobby" className="pn-question-label">
                What is your hobby?
              </label>
              <input
                id="hobby"
                type="text"
                className="pn-answer-input"
                placeholder="e.g. Reading comic books, inventing gadgets..."
                value={hobby}
                onChange={(e) => setHobby(e.target.value)}
              />
            </div>

            <div className="pn-question-card">
              <label htmlFor="fav-food" className="pn-question-label">
                What is your favorite food ?
              </label>
              <input
                id="fav-food"
                type="text"
                className="pn-answer-input"
                placeholder="e.g. Frosty Freezy Freezes, Pizza bagels..."
                value={favoriteFood}
                onChange={(e) => setFavoriteFood(e.target.value)}
              />
            </div>

            {errorMsg && <p className="pn-warning-note">{errorMsg}</p>}

            <button type="submit" className="pn-generate-btn">
              Generate
            </button>
          </form>
        </main>
      </div>
    </div>
  );
}