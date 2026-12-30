"use client";

import { useState } from "react";
import Link from "next/link";
import RetroNav from "../../components/RetroNav";

const signupStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .pn-signup-container {
    --ink: #2b1b5a;
    --pn-cream: #fbf5e0;
    --pn-yellow: #ffe45c;
    --pn-pink: #ff7eb6;
    --pn-soft-pink: #ffa6aa;
    min-height: 100vh;
    padding: 20px 28px;
    background-color: var(--pn-cream);
    background-image: radial-gradient(#f3dfa0 18%, transparent 20%);
    background-size: 28px 28px;
    color: var(--ink);
    font-family: 'Fredoka', sans-serif;
    box-sizing: border-box;
  }
  .pn-signup-center {
    display: flex;
    justify-content: center;
    align-items: center;
    min-height: calc(100vh - 120px);
    padding: 24px 0;
  }
  .pn-signup-card {
    box-sizing: border-box;
    width: 100%;
    max-width: 580px;
    min-height: 580px;
    background: #fffdf8;
    border: 4px solid var(--ink);
    border-radius: 42px;
    box-shadow: 8px 8px 0 var(--ink);
    padding: 44px 38px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    position: relative;
  }
  .pn-signup-heading {
    font-family: 'Chewy', cursive;
    font-size: 3.8rem;
    margin: 0 0 10px;
    color: var(--ink);
    letter-spacing: 1px;
    text-align: center;
  }
  .pn-signup-fields {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }
  .pn-signup-input-wrap {
    position: relative;
    width: 100%;
    max-width: 380px;
  }
  .pn-signup-input {
    width: 100%;
    box-sizing: border-box;
    border: 3.5px solid var(--ink);
    border-radius: 26px;
    padding: 12px 20px;
    font-family: 'Fredoka', sans-serif;
    font-size: 1rem;
    font-weight: 600;
    color: var(--ink);
    box-shadow: 4px 4px 0 var(--ink);
    outline: none;
    background: #ffffff;
    transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
  }
  .pn-signup-input:focus {
    background: #fffdf0;
    transform: translateY(-2px);
    box-shadow: 6px 6px 0 var(--ink);
  }
  .pn-eye-btn {
    position: absolute;
    right: 16px;
    top: 50%;
    transform: translateY(-50%);
    background: transparent;
    border: none;
    cursor: pointer;
    font-size: 1.4rem;
    color: var(--ink);
    padding: 0;
    user-select: none;
  }
  .pn-role-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    justify-content: center;
    margin-top: 8px;
  }
  .pn-role-btn {
    display: inline-block;
    text-align: center;
    text-decoration: none;
    color: var(--ink);
    background: var(--pn-yellow);
    border: 3.5px solid var(--ink);
    border-radius: 18px;
    padding: 10px 22px;
    box-shadow: 4px 4px 0 var(--ink);
    cursor: pointer;
    font-family: 'Chewy', cursive;
    font-size: 1.25rem;
    transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
  }
  .pn-role-btn:hover {
    background: var(--pn-pink);
    transform: translate(-2px, -3px) rotate(-1.5deg);
    box-shadow: 6px 7px 0 var(--ink);
  }
  .pn-role-btn:active {
    transform: translate(2px, 2px);
    box-shadow: 2px 2px 0 var(--ink);
  }
  .pn-switch-link {
    color: #432b85;
    font-family: 'Fredoka', sans-serif;
    font-size: 1.05rem;
    font-weight: 600;
    text-decoration: none;
    margin-top: 12px;
  }
  .pn-switch-link:hover {
    text-decoration: underline;
  }
  .pn-status-msg {
    font-family: 'Fredoka', sans-serif;
    font-weight: 600;
    margin: 4px 0 0;
    color: #2b1b5a;
    text-align: center;
  }
`;

export default function SignupPage() {
  const [username, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  function handleRegister(role) {
    if (!username.trim() || !email.trim() || !password.trim()) {
      setStatusMessage("Please enter your username, email, and password first!");
      return;
    }
    if (!email.includes("@")) {
      setStatusMessage("Please enter a valid email address.");
      return;
    }
    if (password.length < 4) {
      setStatusMessage("Password should be at least 4 characters.");
      return;
    }

    if (typeof window !== "undefined") {
      localStorage.setItem("planet_nostalgia_username", username.trim());
      localStorage.setItem("planet_nostalgia_email", email.trim());
      localStorage.setItem("planet_nostalgia_role", role);
    }

    if (role === "artist") {
      setStatusMessage("Registered as an artist! Redirecting to payment page...");
      setTimeout(() => {
        window.location.href = "/payment";
      }, 600);
    } else {
      setStatusMessage("Success! Registered as a user. Redirecting to library...");
      setTimeout(() => {
        window.location.href = "/library";
      }, 600);
    }
  }

  return (
    <div className="pn-signup-container">
      <style>{signupStyles}</style>
      <RetroNav mode="auth-signup" />

      <main className="pn-signup-center">
        <div className="pn-signup-card">
          <h1 className="pn-signup-heading">Sign up</h1>

          <div className="pn-signup-fields">
            <div className="pn-signup-input-wrap">
              <input
                type="text"
                className="pn-signup-input"
                placeholder="Username"
                value={username}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>

            <div className="pn-signup-input-wrap">
              <input
                type="email"
                className="pn-signup-input"
                placeholder="Email Address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="pn-signup-input-wrap">
              <input
                type={showPassword ? "text" : "password"}
                className="pn-signup-input"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="pn-eye-btn"
                aria-label="Toggle password visibility"
                onClick={() => setShowPassword(!showPassword)}
              >
                👁
              </button>
            </div>

            {statusMessage && <p className="pn-status-msg">{statusMessage}</p>}
          </div>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%" }}>
            <div className="pn-role-actions">
              <button
                type="button"
                className="pn-role-btn"
                onClick={() => handleRegister("user")}
              >
                Sign up as a user
              </button>

              <button
                type="button"
                className="pn-role-btn"
                onClick={() => handleRegister("artist")}
              >
                Sign up as an artist
              </button>
            </div>

            <Link href="/login" className="pn-switch-link">
              Already have an account? log in
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
